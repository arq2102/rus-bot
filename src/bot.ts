// Логика бота из bot-mini: по одной простой команде на каждый вариант Promise (помечены знаком ★).
// Функция createBot получает токен и KV для памяти и возвращает обработчик сообщений.

export interface Msg {
	chat: { id: number };
	text?: string;
}

export type Currency = "USD" | "KZT";

// Настройки чата. Знак ? означает: поле может быть ещё не заполнено.
// city лежит в KV (JSON, ключ — id чата), остальные поля — в хранилище Durable Object этого чата.
export interface ChatSettings {
	city?: string;
	country?: string;
	age?: number;
	address?: string;
	maritalStatus?: string;
	profession?: string;
	currency?: Currency;
}

const NO_CITY = "Напиши /city и свой город";
const NO_AGE = "Напиши /age и свой возраст числом от 1 до 120";
const NO_CURRENCY = "Напиши /currency USD или /currency KZT";
const NOT_SET = "не указано";
const MAX_LENGTH = 100;
const TOO_LONG = `Слишком длинно: не больше ${MAX_LENGTH} символов`;

// Текстовые поля устроены одинаково, поэтому описаны списком.
const TEXT_FIELDS = [
	{
		command: "/country",
		key: "country",
		label: "Страна",
		hint: "Напиши /country и свою страну",
	},
	{
		command: "/address",
		key: "address",
		label: "Адрес",
		hint: "Напиши /address и свой адрес или район",
	},
	{
		command: "/family",
		key: "maritalStatus",
		label: "Семейное положение",
		hint: "Напиши /family и своё семейное положение",
	},
	{ command: "/job", key: "profession", label: "Профессия", hint: "Напиши /job и свою профессию" },
] as const;

// Цена биткоина. Ключ не нужен, но CoinGecko требует ссылку на себя.
const BTC = "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd,kzt";
const BTC_SOURCE = "Data provided by CoinGecko: https://www.coingecko.com";

const START_TEXT = `Привет! Я учебный бот про Promise. Нажимайте кнопки внизу 👇
Или напишите название любого города — пришлю погоду.

Профиль (необязательно):
/city Астана
/country Казахстан
/age 25
/address район
/family семейное положение
/job профессия
/currency KZT

/weather — погода в вашем городе
/btc — цена биткоина
/profile — что я о вас сохранил
/forget — удалить всё

Бот сохраняет то, что вы укажете в профиле. Владелец бота может это видеть.`;

// interface проверяется только при проверке кода, а в KV во время работы может лежать что угодно.
// Возвращает настройки, если запись им соответствует, иначе null.
function parseSettings(raw: string | null): { city: string } | null {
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
	[
		["👤 Профиль", "/profile"],
		["₿ Биткоин", "/btc"],
	],
];
const keyboard = {
	keyboard: BUTTON_ROWS.map((row) => row.map(([text]) => ({ text }))),
	resize_keyboard: true,
	is_persistent: true,
};
const buttonToCommand = new Map(BUTTON_ROWS.flat());

export function createBot(token: string, memory: KVNamespace, storage: DurableObjectStorage) {
	const API = `https://api.telegram.org/bot${token}`;
	const tg = (method: string, params: object) => getJson(`${API}/${method}`, params);
	const say = (chat_id: number, text: string, extra: object = {}) =>
		tg("sendMessage", { chat_id, text, ...extra });
	// Токен не должен попасть ни в чат, ни в логи, даже внутри текста ошибки.
	const safeText = (error: unknown) => String(error).replaceAll(token, "***");

	// Кэш МКС и список ожидания живут, пока жив объект чата (см. index.ts).
	// Настройки чата переживают перезапуск: город в KV, остальное в storage.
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

	type Command = (chat: number, arg: string) => Promise<unknown>;

	// Для каждого текстового поля делаем команду «проверить и сохранить».
	const textCommands = Object.fromEntries(
		TEXT_FIELDS.map(({ command, key, label, hint }): [string, Command] => [
			command,
			async (chat, value) => {
				if (!value) return say(chat, hint);
				if (value.length > MAX_LENGTH) return say(chat, TOO_LONG);
				// У каждого поля свой ключ, поэтому одно поле не затирает другое.
				await storage.put(key, value);
				return say(chat, `Запомнил. ${label}: ${value}`);
			},
		]),
	);

	// Собираем настройки из двух хранилищ в один объект.
	async function readSettings(chat: number): Promise<ChatSettings> {
		const [raw, stored] = await Promise.all([
			memory.get(String(chat)),
			storage.get(["country", "age", "address", "maritalStatus", "profession", "currency"]),
		]);
		return { ...(Object.fromEntries(stored) as ChatSettings), city: parseSettings(raw)?.city };
	}

	// arg — всё, что написано после команды: у «/city Астана» это «Астана».
	const commands: Record<string, Command> = {
		...textCommands,

		"/start": (chat) => say(chat, START_TEXT, { reply_markup: keyboard }),

		"/age": async (chat, value) => {
			// Из Telegram приходит текст: проверяем, что это целое число в разумных пределах.
			const age = /^\d{1,3}$/.test(value) ? Number(value) : 0;
			if (age < 1 || age > 120) return say(chat, NO_AGE);
			await storage.put("age", age);
			return say(chat, `Запомнил. Возраст: ${age}`);
		},

		"/currency": async (chat, value) => {
			const currency = value.toUpperCase();
			if (currency !== "USD" && currency !== "KZT") return say(chat, NO_CURRENCY);
			await storage.put("currency", currency);
			return say(chat, `Запомнил. Валюта: ${currency}`);
		},

		"/profile": async (chat) => {
			const s = await readSettings(chat);
			const lines = [
				`Город: ${s.city ?? NOT_SET}`,
				`Страна: ${s.country ?? NOT_SET}`,
				`Возраст: ${s.age ?? NOT_SET}`,
				`Адрес: ${s.address ?? NOT_SET}`,
				`Семейное положение: ${s.maritalStatus ?? NOT_SET}`,
				`Профессия: ${s.profession ?? NOT_SET}`,
				`Валюта: ${s.currency ?? NOT_SET}`,
			];
			return say(chat, `Ваш профиль:\n${lines.join("\n")}`);
		},

		"/forget": async (chat) => {
			await Promise.all([memory.delete(String(chat)), storage.deleteAll()]);
			return say(chat, "Удалил все ваши настройки.");
		},

		// Цену не храним: она меняется, поэтому спрашиваем в момент команды.
		"/btc": async (chat) => {
			const currency = (await storage.get<Currency>("currency")) ?? "USD";
			// Ответ кэшируется на 2 минуты: у CoinGecko без ключа очень маленький лимит запросов.
			const res = await fetch(BTC, {
				headers: { "User-Agent": "telegram-bot" },
				cf: { cacheTtlByStatus: { "200-299": 120, "300-599": 0 } },
			});
			const data = res.ok ? await res.json<{ bitcoin?: { usd?: number; kzt?: number } }>() : null;
			const price = data?.bitcoin?.[currency === "KZT" ? "kzt" : "usd"];
			if (price === undefined) {
				return say(chat, "Не получилось узнать цену. Попробуйте через минуту.");
			}
			return say(
				chat,
				`₿ Биткоин: ${new Intl.NumberFormat("ru-RU").format(price)} ${currency}\n${BTC_SOURCE}`,
				{ link_preview_options: { is_disabled: true } },
			);
		},

		// Запоминаем город чата в KV.
		"/city": async (chat, city) => {
			if (!city) return say(chat, NO_CITY);
			if (city.length > MAX_LENGTH) return say(chat, TOO_LONG);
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
