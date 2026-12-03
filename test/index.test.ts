// Telegram и внешние сайты подменены: тесты не ходят в интернет. KV в тестах локальная.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

interface Sent {
	chat_id: number;
	text: string;
	reply_markup?: { keyboard: unknown[] };
}

interface Webhook {
	url: string;
	secret_token: string;
}

let sent: Sent[] = [];
let webhooks: Webhook[] = [];
let requested: string[] = [];
let btcDown = false;

beforeEach(() => {
	btcDown = false;
	sent = [];
	webhooks = [];
	requested = [];
	vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
		const url = new URL(input);
		if (url.host === "api.telegram.org") {
			const body: unknown = JSON.parse(init?.body as string);
			if (url.pathname.endsWith("/setWebhook")) webhooks.push(body as Webhook);
			else sent.push(body as Sent);
			return Response.json({ ok: true, result: {} });
		}
		requested.push(url.host);
		if (url.host === "geocoding-api.open-meteo.com") {
			const name = url.searchParams.get("name");
			return Response.json({ results: [{ name, latitude: 1, longitude: 2 }] });
		}
		if (url.host === "api.open-meteo.com") {
			return Response.json({ current: { temperature_2m: 5 } });
		}
		if (url.host === "open.er-api.com") return Response.json({ rates: { KZT: 460 } });
		if (url.host === "api.coingecko.com" && !btcDown) {
			return Response.json({ bitcoin: { usd: 54000, kzt: 24700000 } });
		}
		return new Response("down", { status: 503 });
	});
});

afterEach(() => {
	vi.unstubAllGlobals();
});

// Подключаем webhook, как это сделал бы пользователь, и берём пароль, который получил бы Telegram.
async function connect(): Promise<string> {
	await SELF.fetch("https://example.com/setup");
	return webhooks.at(-1)?.secret_token ?? "";
}

async function webhook(chat: number, text: string, secret?: string): Promise<Response> {
	return SELF.fetch("https://example.com/webhook", {
		method: "POST",
		headers: { "X-Telegram-Bot-Api-Secret-Token": secret ?? (await connect()) },
		body: JSON.stringify({ update_id: 1, message: { chat: { id: chat }, text } }),
	});
}

const texts = (chat: number) => sent.filter((m) => m.chat_id === chat).map((m) => m.text);

it("connects the webhook to its own address without exposing the token", async () => {
	const response = await SELF.fetch("https://example.com/setup?url=https://evil.example/");
	const body = await response.text();
	expect(response.status).toBe(200);
	expect(webhooks[0]?.url).toBe("https://example.com/webhook");
	expect(webhooks[0]?.secret_token).toMatch(/^[0-9a-f]{64}$/);
	expect(body).not.toContain("test-token");
	expect(body).not.toContain(webhooks[0]?.secret_token);
});

it("rejects requests without the correct secret", async () => {
	expect((await webhook(1, "/start", "wrong")).status).toBe(401);
	expect(sent).toEqual([]);
});

it("answers /start with the keyboard", async () => {
	expect((await webhook(2, "/start")).status).toBe(200);
	await vi.waitFor(() => expect(sent).toHaveLength(1));
	expect(sent[0]?.reply_markup?.keyboard).toHaveLength(5);
});

it("handles the /all button with Promise.all", async () => {
	await webhook(3, "🛒 Всё сразу");
	await vi.waitFor(() => expect(texts(3)).toEqual(["Алматы 5 °C, 1 USD = 460 KZT"]));
	expect(requested.sort()).toEqual(["api.open-meteo.com", "open.er-api.com"]);
});

it("keeps /ask waiting for the next webhook request of the same chat", async () => {
	await webhook(4, "/ask");
	await vi.waitFor(() => expect(texts(4)).toEqual(["Как вас зовут? (10 секунд)"]));
	await webhook(4, "Алия");
	await vi.waitFor(() => expect(texts(4)).toContain("Привет, Алия! 👋"));
	// Имя ушло ожидающему /ask, а не в поиск города.
	expect(requested).toEqual([]);
});

it("saves the city to KV as ChatSettings JSON under the chat id", async () => {
	await webhook(10, "/city Астана");
	await vi.waitFor(() => expect(texts(10)).toEqual(["Запомнил город: Астана"]));
	expect(await env.CITY_KV.get("10")).toBe('{"city":"Астана"}');
});

it("shows the weather for the city saved by each chat", async () => {
	await webhook(11, "/city Астана");
	await webhook(12, "/city@rus_bot   Нью Йорк  ");
	await vi.waitFor(() => expect([...texts(11), ...texts(12)]).toHaveLength(2));
	await webhook(11, "/weather");
	await webhook(12, "🌤 Погода в городе");
	await vi.waitFor(() => expect(texts(11)).toContain("Астана: 5 °C"));
	await vi.waitFor(() => expect(texts(12)).toContain("Нью Йорк: 5 °C"));
});

const hint = "Напиши /city и свой город";

// То, что может оказаться в KV вместо ChatSettings.
it.each([
	[101, "не JSON", "Астана"],
	[102, "нет поля city", '{"town":"Астана"}'],
	[103, "null", "null"],
	[104, "строка вместо объекта", '"Астана"'],
	[105, "число вместо объекта", "5"],
	[106, "массив", "[]"],
	[107, "city не строка", '{"city":5}'],
	[108, "пустой city", '{"city":""}'],
	[109, "city из пробелов", '{"city":"   "}'],
])("chat %i: replies with the hint when KV holds bad data (%s)", async (chat, _case, stored) => {
	await env.CITY_KV.put(String(chat), stored);
	await webhook(chat, "/weather");
	await vi.waitFor(() => expect(texts(chat)).toEqual([hint]));
	// Погоду не ищем, а запись сами не меняем.
	expect(requested).toEqual([]);
	expect(await env.CITY_KV.get(String(chat))).toBe(stored);
});

it("accepts extra fields, and /city repairs a bad record", async () => {
	await env.CITY_KV.put("110", '{"city":"Астана","extra":1}');
	await webhook(110, "/weather");
	await vi.waitFor(() => expect(texts(110)).toEqual(["Астана: 5 °C"]));

	await env.CITY_KV.put("111", "не JSON");
	await webhook(111, "/city Астана");
	await vi.waitFor(() => expect(texts(111)).toEqual(["Запомнил город: Астана"]));
	await webhook(111, "/weather");
	await vi.waitFor(() => expect(texts(111)).toContain("Астана: 5 °C"));
});

it("asks to set a city when there is none", async () => {
	await webhook(13, "/weather");
	await vi.waitFor(() => expect(texts(13)).toEqual([hint]));
	await webhook(13, "/city");
	await vi.waitFor(() => expect(texts(13)).toEqual([hint, hint]));
	expect(await env.CITY_KV.get("13")).toBeNull();
	expect(requested).toEqual([]);
});

// Отправляет сообщение и ждёт ответ бота на него.
async function ask(chat: number, text: string): Promise<string> {
	const before = texts(chat).length;
	await webhook(chat, text);
	await vi.waitFor(() => expect(texts(chat).length).toBeGreaterThan(before));
	return texts(chat).at(-1) ?? "";
}

const profile = (values: string[]) =>
	["Город", "Страна", "Возраст", "Адрес", "Семейное положение", "Профессия", "Валюта"].reduce(
		(text, label, i) => `${text}\n${label}: ${values[i]}`,
		"Ваш профиль:",
	);
const empty = profile(Array<string>(7).fill("не указано"));

it("saves every profile field and shows them without erasing each other", async () => {
	expect(await ask(200, "/city Астана")).toBe("Запомнил город: Астана");
	expect(await ask(200, "/country Казахстан")).toBe("Запомнил. Страна: Казахстан");
	await ask(200, "/age 25");
	await ask(200, "/address Центр");
	await ask(200, "/family холост");
	await ask(200, "/job учитель");
	await ask(200, "/currency kzt");
	expect(await ask(200, "👤 Профиль")).toBe(
		profile(["Астана", "Казахстан", "25", "Центр", "холост", "учитель", "KZT"]),
	);
	// В KV по-прежнему только город.
	expect(await env.CITY_KV.get("200")).toBe('{"city":"Астана"}');
	// Другой чат чужих данных не видит.
	expect(await ask(201, "/profile")).toBe(empty);
});

it("does not save invalid values", async () => {
	const ageHint = "Напиши /age и свой возраст числом от 1 до 120";
	for (const bad of ["/age", "/age abc", "/age 0", "/age 121", "/age 2.5", "/age -5"]) {
		expect(await ask(202, bad)).toBe(ageHint);
	}
	expect(await ask(202, "/currency EUR")).toBe("Напиши /currency USD или /currency KZT");
	expect(await ask(202, "/country")).toBe("Напиши /country и свою страну");
	const long = "я".repeat(101);
	for (const command of ["/job", "/city"]) {
		expect(await ask(202, `${command} ${long}`)).toBe("Слишком длинно: не больше 100 символов");
	}
	expect(await ask(202, "/profile")).toBe(empty);
});

it("deletes everything on /forget", async () => {
	await ask(203, "/city Астана");
	await ask(203, "/age 30");
	expect(await ask(203, "/forget")).toBe("Удалил все ваши настройки.");
	expect(await env.CITY_KV.get("203")).toBeNull();
	expect(await ask(203, "/profile")).toBe(empty);
});

it("shows the bitcoin price in the chosen currency with the source", async () => {
	const source = "Data provided by CoinGecko: https://www.coingecko.com";
	expect(await ask(204, "/btc")).toBe(`₿ Биткоин: 54 000 USD\n${source}`);
	await ask(204, "/currency KZT");
	expect(await ask(204, "₿ Биткоин")).toBe(`₿ Биткоин: 24 700 000 KZT\n${source}`);
});

it("says so when the price is unavailable", async () => {
	btcDown = true;
	expect(await ask(205, "/btc")).toBe("Не получилось узнать цену. Попробуйте через минуту.");
});

it("reports a failed command to the chat", async () => {
	await webhook(5, "/chain");
	await vi.waitFor(() => expect(texts(5)).toEqual(["Кот сегодня недоступен 🐱"]));
	await webhook(5, "/iss");
	await vi.waitFor(() => expect(texts(5)).toContain("⚠️ Error: HTTP 503"));
});
