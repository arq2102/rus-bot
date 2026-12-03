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
const NO_AGE = "Возраст — целое число от 1 до 120. Выберите или напишите ещё раз";
const NO_CURRENCY = "Выберите USD или KZT";
const NOT_SET = "не указано";
const MAX_LENGTH = 100;
const TOO_LONG = `Слишком длинно: не больше ${MAX_LENGTH} символов`;

// Текстовые поля устроены одинаково, поэтому описаны списком.
const TEXT_FIELDS = [
	{ command: "/country", key: "country", label: "Страна" },
	{ command: "/address", key: "address", label: "Адрес" },
	{ command: "/family", key: "maritalStatus", label: "Семейное положение" },
	{ command: "/job", key: "profession", label: "Профессия" },
] as const;

// Поля, которые можно заполнить кнопками: вопрос бота и готовые варианты ответа.
const FORM: Record<string, { question: string; options: string[] }> = {
	"/city": {
		question: "Выберите город или напишите свой",
		options: ["Астана", "Алматы", "Шымкент", "Караганда"],
	},
	"/country": {
		question: "Выберите страну или напишите свою",
		options: ["Казахстан", "Россия", "Узбекистан", "Кыргызстан"],
	},
	"/age": {
		question: "Выберите возраст или напишите свой",
		options: ["18", "20", "25", "30", "40", "50"],
	},
	"/address": {
		question: "Выберите район или напишите свой",
		options: ["Центр", "Север", "Юг", "Восток", "Запад"],
	},
	"/family": {
		question: "Выберите семейное положение или напишите своё",
		options: ["Холост / не замужем", "Женат / замужем", "В разводе", "Вдовец / вдова"],
	},
	"/job": {
		question: "Выберите профессию или напишите свою",
		options: ["Учитель", "Врач", "Программист", "Инженер", "Водитель", "Студент"],
	},
	"/currency": { question: "Выберите валюту", options: ["USD", "KZT"] },
};

// Цена биткоина. Основной источник — CoinGecko, запасной — CoinPaprika.
// Ключи не нужны, но оба требуют ссылку на себя.
const COINGECKO = "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd,kzt";
const COINGECKO_SOURCE = "Data provided by CoinGecko: https://www.coingecko.com";
const COINPAPRIKA = "https://api.coinpaprika.com/v1/tickers/btc-bitcoin?quotes=USD";
const COINPAPRIKA_SOURCE = "Data provided by CoinPaprika: https://coinpaprika.com";
// У CoinPaprika нет тенге: пересчитываем по курсу, и этот источник тоже нужно называть.
const KZT_SOURCE =
	"Тенге пересчитаны по курсу: Rates By Exchange Rate API https://www.exchangerate-api.com";

const START_TEXT = `Привет! Я учебный бот про Promise. Нажимайте кнопки внизу 👇

👤 Профиль — заполнить данные о себе кнопками (необязательно)
🌤 Погода в городе — погода в вашем городе
₿ Биткоин — цена биткоина

Или напишите название любого города — пришлю погоду.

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

// Запрос для цены биткоина. При отказе возвращает null и пишет причину в логи Cloudflare.
async function getPriceData<T>(url: string): Promise<T | null> {
	const { host } = new URL(url);
	try {
		// Успешный ответ кэшируется на 2 минуты: у источников без ключа маленький лимит запросов.
		const res = await fetch(url, {
			headers: { "User-Agent": "telegram-bot" },
			cf: { cacheTtlByStatus: { "200-299": 120, "300-599": 0 } },
		});
		if (res.ok) return await res.json<T>();
		console.log(`цена: ${host} ответил HTTP ${res.status}`);
	} catch (error) {
		console.log(`цена: ${host} не ответил: ${String(error)}`);
	}
	return null;
}

interface Price {
	value: number;
	source: string;
}

async function fromCoinGecko(currency: Currency): Promise<Price | null> {
	const data = await getPriceData<{ bitcoin?: { usd?: number; kzt?: number } }>(COINGECKO);
	const value = data?.bitcoin?.[currency === "KZT" ? "kzt" : "usd"];
	return value === undefined ? null : { value, source: COINGECKO_SOURCE };
}

async function fromCoinPaprika(currency: Currency): Promise<Price | null> {
	const data = await getPriceData<{ quotes?: { USD?: { price?: number } } }>(COINPAPRIKA);
	const usd = data?.quotes?.USD?.price;
	if (usd === undefined) return null;
	if (currency === "USD") return { value: usd, source: COINPAPRIKA_SOURCE };
	const kzt = (await getPriceData<{ rates?: { KZT?: number } }>(RATES))?.rates?.KZT;
	if (kzt === undefined) return null;
	return { value: Math.round(usd * kzt), source: `${COINPAPRIKA_SOURCE}\n${KZT_SOURCE}` };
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
// Меню профиля появляется вместо главного после кнопки «👤 Профиль».
const PROFILE_ROWS: [string, string][][] = [
	[
		["🏙 Город", "/city"],
		["🌍 Страна", "/country"],
	],
	[
		["🎂 Возраст", "/age"],
		["🏠 Адрес", "/address"],
	],
	[
		["💍 Семейное положение", "/family"],
		["💼 Профессия", "/job"],
	],
	[
		["💱 Валюта", "/currency"],
		["🗑 Удалить всё", "/forget_ask"],
	],
	[["⬅️ Назад", "/menu"]],
];
const CANCEL = "❌ Отмена";
const CONFIRM = "✅ Да, удалить";

// Клавиатура Telegram из рядов с надписями.
const toKeyboard = (rows: string[][]) => ({
	keyboard: rows.map((row) => row.map((text) => ({ text }))),
	resize_keyboard: true,
	is_persistent: true,
});
const labels = (rows: [string, string][][]) => rows.map((row) => row.map(([text]) => text));
const keyboard = toKeyboard(labels(BUTTON_ROWS));
const profileKeyboard = toKeyboard(labels(PROFILE_ROWS));
const confirmKeyboard = toKeyboard([[CONFIRM, CANCEL]]);
// Готовые варианты по два в ряд и «Отмена» внизу.
const optionsKeyboard = (options: string[]) =>
	toKeyboard([
		...Array.from({ length: Math.ceil(options.length / 2) }, (_, i) =>
			options.slice(i * 2, i * 2 + 2),
		),
		[CANCEL],
	]);

// Нажатие кнопки присылает её надпись: переводим надпись в команду.
const buttonToCommand = new Map<string, string>([
	...BUTTON_ROWS.flat(),
	...PROFILE_ROWS.flat(),
	[CANCEL, "/cancel"],
	[CONFIRM, "/forget"],
]);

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

	// Значение принято: бот больше не ждёт ответа и снова показывает меню профиля.
	async function done(chat: number, message: string): Promise<unknown> {
		await storage.delete("pending");
		return say(chat, message, { reply_markup: profileKeyboard });
	}

	// Для каждого текстового поля делаем команду «проверить и сохранить».
	// Пустое значение сюда не попадает: вместо этого бот задаёт вопрос (см. route ниже).
	const textCommands = Object.fromEntries(
		TEXT_FIELDS.map(({ command, key, label }): [string, Command] => [
			command,
			async (chat, value) => {
				if (value.length > MAX_LENGTH) return say(chat, TOO_LONG);
				// У каждого поля свой ключ, поэтому одно поле не затирает другое.
				await storage.put(key, value);
				return done(chat, `Запомнил. ${label}: ${value}`);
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
			return done(chat, `Запомнил. Возраст: ${age}`);
		},

		"/currency": async (chat, value) => {
			const currency = value.toUpperCase();
			if (currency !== "USD" && currency !== "KZT") return say(chat, NO_CURRENCY);
			await storage.put("currency", currency);
			return done(chat, `Запомнил. Валюта: ${currency}`);
		},

		"/menu": (chat) => say(chat, "Главное меню", { reply_markup: keyboard }),
		// Сам вопрос уже отменён в route: любая другая команда его отменяет.
		"/cancel": (chat) => say(chat, "Отменил.", { reply_markup: profileKeyboard }),
		"/forget_ask": (chat) =>
			say(chat, "Удалить все ваши настройки?", { reply_markup: confirmKeyboard }),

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
			return say(chat, `Ваш профиль:\n${lines.join("\n")}`, { reply_markup: profileKeyboard });
		},

		"/forget": async (chat) => {
			await Promise.all([memory.delete(String(chat)), storage.deleteAll()]);
			return say(chat, "Удалил все ваши настройки.", { reply_markup: profileKeyboard });
		},

		// Цену не храним: она меняется, поэтому спрашиваем в момент команды.
		"/btc": async (chat) => {
			const currency = (await storage.get<Currency>("currency")) ?? "USD";
			// Запасной источник спрашиваем, только если основной не дал цену.
			const price = (await fromCoinGecko(currency)) ?? (await fromCoinPaprika(currency));
			if (!price) return say(chat, "Не получилось узнать цену. Попробуйте через минуту.");
			const value = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(
				price.value,
			);
			return say(chat, `₿ Биткоин: ${value} ${currency}\n${price.source}`, {
				link_preview_options: { is_disabled: true },
			});
		},

		// Запоминаем город чата в KV.
		"/city": async (chat, city) => {
			if (city.length > MAX_LENGTH) return say(chat, TOO_LONG);
			const settings: ChatSettings = { city };
			await memory.put(String(chat), JSON.stringify(settings));
			return done(chat, `Запомнил город: ${city}`);
		},

		// Погода в городе, который чат сохранил через /city.
		"/weather": async (chat) => {
			// Читаем как текст и проверяем сами. Сбой самой KV сюда не прячем: бот покажет ошибку.
			const settings = parseSettings(await memory.get(String(chat)));
			// Показываем меню профиля, чтобы кнопка «🏙 Город» была под рукой.
			if (!settings) return say(chat, NO_CITY, { reply_markup: profileKeyboard });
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

		// ★ Promise.try: любой сбой превращается в отклонённый Promise, и один .catch ловит всё.
		await Promise.try(() => route(chat, text, name, arg))
			.catch((error: unknown) => say(chat, `⚠️ ${safeText(error)}`))
			.catch((error: unknown) => console.log("не удалось ответить:", safeText(error)));
	};

	// Решает, что делать с сообщением.
	async function route(chat: number, text: string, name: string, arg: string): Promise<unknown> {
		const isCommand = name.startsWith("/");
		// pending — команда, на вопрос которой бот ждёт ответ. Лежит в storage, чтобы не потеряться.
		const pending = await storage.get<string>("pending");
		const isAnswer = pending !== undefined && !isCommand;

		if (!isAnswer) {
			const waiter = waiting.get(chat);
			if (waiter && !isCommand) return waiter(text);
			if (pending) await storage.delete("pending"); // другая команда отменяет вопрос
		}

		// Ответ на вопрос превращаем в команду со значением: «Астана» → /city Астана.
		const field = isAnswer ? pending : name;
		const value = isAnswer ? text : arg;

		const form = Object.hasOwn(FORM, field) ? FORM[field] : undefined;
		if (form) {
			// Пока значение не принято, бот ждёт его (done стирает pending).
			await storage.put("pending", field);
			if (!value) {
				return say(chat, form.question, { reply_markup: optionsKeyboard(form.options) });
			}
		}

		const command = Object.hasOwn(commands, field) ? commands[field] : undefined;
		return command ? command(chat, value) : cityWeather(chat, text);
	}
}
