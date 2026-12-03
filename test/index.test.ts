// Telegram и внешние сайты подменены: тесты не ходят в интернет. KV в тестах локальная.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { CITIES, LANGUAGE_NAMES, TEXTS } from "../src/texts.ts";

interface Sent {
	chat_id: number;
	text: string;
	reply_markup?: { keyboard: { text: string; style?: string }[][] };
}

interface Webhook {
	url: string;
	secret_token: string;
}

let sent: Sent[] = [];
let webhooks: Webhook[] = [];
let requested: string[] = [];

beforeEach(() => {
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
	// /city без названия задаёт вопрос с готовыми вариантами и ничего не сохраняет.
	await webhook(13, "/city");
	await vi.waitFor(() => expect(texts(13)).toEqual([hint, "Выберите город или напишите свой"]));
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
	const ageHint = "Возраст — целое число от 1 до 120. Выберите или напишите ещё раз";
	for (const bad of ["/age abc", "/age 0", "/age 121", "/age 2.5", "/age -5"]) {
		expect(await ask(202, bad)).toBe(ageHint);
	}
	expect(await ask(202, "/currency EUR")).toBe("Выберите USD или KZT");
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

// Надписи кнопок в последнем ответе бота этому чату.
const buttons = (chat: number) =>
	sent
		.filter((m) => m.chat_id === chat)
		.at(-1)
		?.reply_markup?.keyboard.flat()
		.map((button) => button.text) ?? [];

it("fills the profile with ready-made buttons only", async () => {
	await ask(300, "👤 Профиль");
	expect(buttons(300)).toContain("🏙 Город");

	expect(await ask(300, "🏙 Город")).toBe("Выберите город или напишите свой");
	expect(buttons(300)).toEqual(["Астана", "Алматы", "Шымкент", "Караганда", "❌ Отмена"]);
	expect(await ask(300, "Алматы")).toBe("Запомнил город: Алматы");
	// После ответа возвращается меню профиля.
	expect(buttons(300)).toContain("🌍 Страна");

	for (const [field, option] of [
		["🌍 Страна", "Казахстан"],
		["🎂 Возраст", "25"],
		["🏠 Адрес", "Центр"],
		["💍 Семейное положение", "Холост / не замужем"],
		["💼 Профессия", "Учитель"],
		["💱 Валюта", "KZT"],
	] as const) {
		await ask(300, field);
		expect(buttons(300)).toContain(option);
		await ask(300, option);
	}
	expect(await ask(300, "👤 Профиль")).toBe(
		profile(["Алматы", "Казахстан", "25", "Центр", "Холост / не замужем", "Учитель", "KZT"]),
	);
	expect(requested).toEqual([]);

	await ask(300, "⬅️ Назад");
	expect(buttons(300)).toContain("🛒 Всё сразу");
});

it("accepts a typed answer and keeps asking after a wrong one", async () => {
	await ask(301, "🎂 Возраст");
	expect(await ask(301, "много")).toContain("Возраст — целое число");
	expect(await ask(301, "33")).toBe("Запомнил. Возраст: 33");
	await ask(301, "💼 Профессия");
	expect(await ask(301, "Пилот")).toBe("Запомнил. Профессия: Пилот");
	// Вопрос закрыт: обычный текст снова означает город для погоды.
	expect(await ask(301, "Париж")).toBe("Париж: 5 °C");
});

it("cancels the question on «Отмена» or another button", async () => {
	await ask(302, "💼 Профессия");
	expect(await ask(302, "❌ Отмена")).toBe("Отменил.");
	expect(await ask(302, "Париж")).toBe("Париж: 5 °C");

	await ask(302, "🌍 Страна");
	await ask(302, "👤 Профиль");
	expect(await ask(302, "Париж")).toBe("Париж: 5 °C");
	expect(await ask(302, "/profile")).toBe(empty);
});

it("asks for confirmation before deleting everything", async () => {
	await ask(303, "/age 30");
	expect(await ask(303, "🗑 Удалить всё")).toBe("Удалить все ваши настройки?");
	expect(buttons(303)).toEqual(["✅ Да, удалить", "❌ Отмена"]);
	await ask(303, "❌ Отмена");
	expect(await ask(303, "/profile")).toContain("Возраст: 30");

	await ask(303, "🗑 Удалить всё");
	expect(await ask(303, "✅ Да, удалить")).toBe("Удалил все ваши настройки.");
	expect(await ask(303, "/profile")).toBe(empty);
});

it("reports a failed command to the chat", async () => {
	await webhook(5, "/chain");
	await vi.waitFor(() => expect(texts(5)).toEqual(["Кот сегодня недоступен 🐱"]));
	await webhook(5, "/iss");
	await vi.waitFor(() => expect(texts(5)).toContain("⚠️ Error: HTTP 503"));
});

it.each(["kk", "en", "zh"] as const)("speaks %s after the language button", async (lang) => {
	const t = TEXTS[lang];
	const chat = { kk: 400, en: 401, zh: 402 }[lang];
	expect(await ask(chat, "🌐 Язык")).toBe("Выберите язык");
	expect(buttons(chat)).toEqual([...Object.values(LANGUAGE_NAMES), "❌ Отмена"]);
	expect(await ask(chat, LANGUAGE_NAMES[lang])).toBe(t.languageSet);
	expect(buttons(chat)).toContain(t.buttons["/profile"]);
	expect(buttons(chat)).toContain(t.buttons["/language"]);

	expect(await ask(chat, t.buttons["/city"])).toBe(t.questions["/city"]);
	const city = CITIES[0]!.names[lang];
	expect(buttons(chat)).toContain(city);
	expect(await ask(chat, city)).toBe(t.savedCity(city));
	expect(await ask(chat, t.buttons["/weather"])).toBe(`${city}: 5 °C`);
	// Город с кнопки не ищем по названию: координаты уже известны.
	expect(requested).toEqual(["api.open-meteo.com"]);

	expect(await ask(chat, t.buttons["/profile"])).toContain(`${t.profileTitle}
`);
});

it("remembers the language, even after deleting the settings", async () => {
	await ask(403, "/language en");
	await ask(403, "/age 30");
	// Старая русская кнопка тоже работает, а ответ — на выбранном языке.
	expect(await ask(403, "👤 Профиль")).toContain("Age: 30");
	expect(await ask(403, "🗑 Delete everything")).toBe("Delete all your settings?");
	expect(await ask(403, "✅ Yes, delete")).toBe("All your settings are deleted.");
	expect(await ask(403, "/profile")).toContain("Age: not set");
	// Другой чат по-прежнему на русском.
	expect(await ask(404, "/profile")).toBe(empty);
});

it("asks again when the language is unknown", async () => {
	await ask(405, "🌐 Язык");
	expect(await ask(405, "Deutsch")).toBe("Выберите язык из списка");
	expect(await ask(405, "中文")).toBe(TEXTS.zh.languageSet);
});

it("never uses one button label for two commands", () => {
	const commands = new Map<string, string>();
	for (const t of Object.values(TEXTS)) {
		for (const [command, label] of Object.entries(t.buttons)) {
			expect(commands.get(label) ?? command).toBe(command);
			commands.set(label, command);
		}
	}
	// Готовый вариант ответа не должен совпасть с надписью кнопки.
	for (const t of Object.values(TEXTS)) {
		for (const option of Object.values(t.options).flat()) expect(commands.has(option)).toBe(false);
	}
});

// Кнопки в последнем ответе бота этому чату: надпись → цвет.
const colors = (chat: number) =>
	Object.fromEntries(
		sent
			.filter((m) => m.chat_id === chat)
			.at(-1)
			?.reply_markup?.keyboard.flat()
			.map((b) => [b.text, b.style]) ?? [],
	);

// Сколько кнопок показано и есть ли среди них без цвета.
const uncolored = (chat: number) => Object.values(colors(chat)).filter((style) => !style);

it("colors every button", async () => {
	await ask(500, "/start");
	expect(uncolored(500)).toEqual([]);
	expect(colors(500)).toMatchObject({
		"🛒 Всё сразу": "primary",
		"🌤 Погода в городе": "success",
		"👤 Профиль": "primary",
	});

	await ask(500, "👤 Профиль");
	expect(uncolored(500)).toEqual([]);
	expect(colors(500)).toMatchObject({
		"🏙 Город": "primary",
		"🗑 Удалить всё": "danger",
		"⬅️ Назад": "danger",
	});

	await ask(500, "🏙 Город");
	expect(colors(500)).toEqual({
		Астана: "success",
		Алматы: "success",
		Шымкент: "success",
		Караганда: "success",
		"❌ Отмена": "danger",
	});

	await ask(500, "🗑 Удалить всё");
	expect(colors(500)).toEqual({ "✅ Да, удалить": "danger", "❌ Отмена": "danger" });
	// Цвет зависит от команды, а не от языка.
	await ask(500, "/language en");
	expect(colors(500)["👤 Profile"]).toBe("primary");
});
