// Логика бота из bot-mini: по одной простой команде на каждый вариант Promise (помечены знаком ★).
// Функция createBot получает токен и KV для памяти и возвращает обработчик сообщений.

export interface Msg {
	chat: { id: number };
	text?: string;
}

// Настройки чата. В KV лежат в виде JSON, ключ — id чата.
export interface ChatSettings {
	city: string;
}

const NO_CITY = "Напиши /city и свой город";

// interface проверяется только при проверке кода, а в KV во время работы может лежать что угодно.
// Возвращает настройки, если запись им соответствует, иначе null.
function parseSettings(raw: string | null): ChatSettings | null {
	if (raw === null) return null; // записи нет
	let data: unknown;
	try {
		data = JSON.parse(raw);
	} catch {
		return null; // это не JSON
	}
	if (typeof data !== "object" || data === null || !("city" in data)) return null;
	const { city } = data;
	if (typeof city !== "string" || !city.trim()) return null;
	return { city: city.trim() };
}

interface Iss {
	latitude: number;
	longitude: number;
	altitude: number;
	velocity: number;
}

const WEATHER =
	"https://api.open-meteo.com/v1/forecast?latitude=43.24&longitude=76.89&current=temperature_2m"; // погода в Алматы
const RATES = "https://open.er-api.com/v6/latest/USD"; // курсы валют относительно доллара
const CAT = "https://catfact.ninja/fact"; // факт про кошек
const BROKEN = "https://this-domain-does-not-exist.invalid/"; // нарочно сломанный адрес
const ISS_URL = "https://api.wheretheiss.at/v1/satellites/25544"; // где летит МКС

// ★ async/await: async-функция всегда возвращает Promise.
async function getJson<T>(url: string, body?: object): Promise<T> {
	const res = await fetch(
		url,
		body && {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(body),
		},
	);
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
	return (await res.json()) as T;
}

// ★ new Promise: сами создаём обещание, resolve — кнопка «готово».
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// Проверка сайта: ответил — вернёт его имя, нет — ошибку.
const ping = (url: string) => getJson(url).then(() => new URL(url).host);

// Кнопки внизу экрана: [надпись, команда]. Один внутренний список — один ряд.
const BUTTON_ROWS: [string, string][][] = [
	[
		["🛒 Всё сразу", "/all"],
		["📋 Отчёт", "/settled"],
	],
	[
		["🏁 Гонка", "/race"],
		["🥇 Первый успешный", "/any"],
	],
	[
		["🔗 Цепочка", "/chain"],
		["🛰 Где МКС", "/iss"],
	],
	[
		["🙋 Спросить имя", "/ask"],
		["🌤 Погода в городе", "/weather"],
	],
];
const keyboard = {
	keyboard: BUTTON_ROWS.map((row) => row.map(([text]) => ({ text }))),
	resize_keyboard: true,
	is_persistent: true,
};
const buttonToCommand = new Map(BUTTON_ROWS.flat());

export function createBot(token: string, memory: KVNamespace) {
	const API = `https://api.telegram.org/bot${token}`;
	const tg = (method: string, params: object) => getJson(`${API}/${method}`, params);
	const say = (chat_id: number, text: string, extra: object = {}) =>
		tg("sendMessage", { chat_id, text, ...extra });
	// Токен не должен попасть ни в чат, ни в логи, даже внутри текста ошибки.
	const safeText = (error: unknown) => String(error).replaceAll(token, "***");

	// Кэш МКС и список ожидания живут, пока жив объект чата (см. index.ts). Город хранится в KV.
	const waiting = new Map<number, (text: string) => void>();
	let issCache: { time: number; promise: Promise<Iss> } | null = null;

	function issNow(): Promise<Iss> {
		// ★ Promise.resolve: свежий (до 5 секунд) запрос отдаём из памяти.
		if (issCache && Date.now() - issCache.time < 5000) return Promise.resolve(issCache.promise);

		const promise = getJson<Iss>(ISS_URL).then((data) =>
			// ★ Promise.reject: сами решаем, что ответ плохой. Это и есть «матрешка».
			typeof data.latitude === "number"
				? data
				: Promise.reject(new Error("МКС прислала странный ответ")),
		);
		issCache = { time: Date.now(), promise };
		promise.catch(() => {
			issCache = null;
		});
		return promise;
	}

	// arg — всё, что написано после команды: у «/city Астана» это «Астана».
	const commands: Record<string, (chat: number, arg: string) => Promise<unknown>> = {
		"/start": (chat) =>
			say(
				chat,
				"Привет! Я учебный бот про Promise. Нажимайте кнопки внизу 👇\nЗапомнить город: /city Астана\nПогода в нём: /weather\nИли напишите название любого города — пришлю погоду.",
				{ reply_markup: keyboard },
			),

		// Запоминаем город чата в KV.
		"/city": async (chat, city) => {
			if (!city) return say(chat, NO_CITY);
			const settings: ChatSettings = { city };
			await memory.put(String(chat), JSON.stringify(settings));
			return say(chat, `Запомнил город: ${city}`);
		},

		// Погода в городе, который чат сохранил через /city.
		"/weather": async (chat) => {
			// Читаем как текст и проверяем сами. Сбой самой KV сюда не прячем: бот покажет ошибку.
			const settings = parseSettings(await memory.get(String(chat)));
			if (!settings) return say(chat, NO_CITY);
			return cityWeather(chat, settings.city);
		},

		// ★ Promise.all: все запросы сразу, ждём все. Упал один — упало всё.
		"/all": async (chat) => {
			const [w, r] = await Promise.all([
				getJson<{ current: { temperature_2m: number } }>(WEATHER),
				getJson<{ rates: Record<string, number> }>(RATES),
			]);
			await say(chat, `Алматы ${w.current.temperature_2m} °C, 1 USD = ${r.rates["KZT"]} KZT`);
		},

		// ★ Promise.allSettled: ждём всех, в конце отчёт по каждому.
		"/settled": async (chat) => {
			const results = await Promise.allSettled([ping(WEATHER), ping(RATES), ping(BROKEN)]);
			const lines = results.map((r) =>
				r.status === "fulfilled" ? `✅ ${r.value}` : `❌ ${safeText(r.reason)}`,
			);
			await say(chat, lines.join("\n"));
		},

		// ★ Promise.race: побеждает первый закончивший (успехом или ошибкой).
		"/race": async (chat) => {
			const winner = await Promise.race([ping(WEATHER), ping(RATES), ping(CAT)]);
			await say(chat, `Быстрее всех: ${winner}`);
		},

		// ★ Promise.any: побеждает первый успешный.
		"/any": async (chat) => {
			const winner = await Promise.any([ping(BROKEN), ping(RATES)]);
			await say(chat, `Первым успешно ответил: ${winner}`);
		},

		// ★ Цепочка .then → .catch → .finally.
		"/chain": (chat) =>
			getJson<{ fact: string }>(CAT)
				.then((data) => data.fact)
				.catch(() => "Кот сегодня недоступен 🐱")
				.then((text) => say(chat, text))
				.finally(() => console.log("цепочка завершена")),

		// Два запроса по очереди: второму нужны координаты из первого.
		"/iss": async (chat) => {
			const iss = await issNow();
			const under = await getJson<{ country_code: string }>(
				`https://api.wheretheiss.at/v1/coordinates/${iss.latitude},${iss.longitude}`,
			);
			const where =
				under.country_code === "??"
					? "над океаном 🌊"
					: `над страной с кодом ${under.country_code}`;
			await say(
				chat,
				`🛰 МКС сейчас ${where}\nШирота ${iss.latitude.toFixed(2)}, долгота ${iss.longitude.toFixed(2)}\n` +
					`Высота ${Math.round(iss.altitude)} км, скорость ${Math.round(iss.velocity)} км/ч`,
			);
		},

		// ★ Promise.withResolvers: «кнопку готово» нажмёт handle(), когда человек ответит.
		"/ask": async (chat) => {
			await say(chat, "Как вас зовут? (10 секунд)");
			const { promise, resolve } = Promise.withResolvers<string>();
			waiting.set(chat, resolve);
			const name = await Promise.race([promise, sleep(10_000).then(() => null)]);
			// Повторный /ask мог заменить ожидание: чужое не удаляем.
			if (waiting.get(chat) === resolve) waiting.delete(chat);
			await say(chat, name ? `Привет, ${name}! 👋` : "Не дождался 😴");
		},
	};

	// Погода по названию города. Сюда же попадает всё, что не команда.
	async function cityWeather(chat: number, city: string): Promise<void> {
		const geo = await getJson<{
			results?: { name: string; latitude: number; longitude: number }[];
		}>(
			`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=ru`,
		);
		const place = geo.results?.[0];
		if (!place) return void (await say(chat, `Не нашёл город «${city}»`));
		const w = await getJson<{ current: { temperature_2m: number } }>(
			`https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m`,
		);
		await say(chat, `${place.name}: ${w.current.temperature_2m} °C`);
	}

	// Разбор входящего сообщения. Promise завершается, когда бот закончил отвечать.
	return async function handle(msg: Msg): Promise<void> {
		const chat = msg.chat.id;
		const text = msg.text?.trim();
		if (!text) return;

		const input = buttonToCommand.get(text) ?? text;
		// Делим «/city Астана» на команду и остальное. «@имя_бота» (так пишут в группах) отбрасываем.
		const parts = /^(\/\w+)(?:@\w+)?(?:\s+(.*))?$/s.exec(input);
		const name = parts?.[1] ?? input;
		const arg = parts?.[2]?.trim() ?? "";

		const waiter = waiting.get(chat);
		if (waiter && !name.startsWith("/")) return waiter(text);

		const command = Object.hasOwn(commands, name) ? commands[name] : undefined;
		// ★ Promise.try: любой сбой превращается в отклонённый Promise, и один .catch ловит всё.
		await Promise.try(() => (command ? command(chat, arg) : cityWeather(chat, text)))
			.catch((error: unknown) => say(chat, `⚠️ ${safeText(error)}`))
			.catch((error: unknown) => console.log("не удалось ответить:", safeText(error)));
	};
}
