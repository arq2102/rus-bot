// Логика бота из bot-mini: по одной простой команде на каждый вариант Promise (помечены знаком ★).
// Функция createBot получает токен и KV для памяти и возвращает обработчик сообщений.

import { CITIES, LANGUAGE_NAMES, TEXTS, type Lang, type Texts } from "./texts.ts";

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
	language?: Lang;
}

const MAX_LENGTH = 100;

// Текстовые поля устроены одинаково, поэтому описаны списком.
const TEXT_FIELDS = [
	{ command: "/country", key: "country" },
	{ command: "/address", key: "address" },
	{ command: "/family", key: "maritalStatus" },
	{ command: "/job", key: "profession" },
] as const;

// Готовые варианты ответа на вопрос бота. Надписи зависят от языка.
function formOptions(command: keyof Texts["questions"], lang: Lang): string[] {
	switch (command) {
		case "/city":
			return CITIES.map((city) => city.names[lang]);
		case "/age":
			return ["18", "20", "25", "30", "40", "50"];
		case "/currency":
			return ["USD", "KZT"];
		case "/language":
			return Object.values(LANGUAGE_NAMES);
		default:
			return TEXTS[lang].options[command];
	}
}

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

type Button = keyof Texts["buttons"];

// Кнопки внизу экрана заданы командами. Один внутренний список — один ряд.
const BUTTON_ROWS: Button[][] = [
	["/all", "/settled"],
	["/race", "/any"],
	["/chain", "/iss"],
	["/ask", "/weather"],
	["/profile", "/language"],
];
// Меню профиля появляется вместо главного после кнопки «👤 Профиль».
const PROFILE_ROWS: Button[][] = [
	["/city", "/country"],
	["/age", "/address"],
	["/family", "/job"],
	["/currency", "/forget_ask"],
	["/menu"],
];

// Цвета кнопок (Bot API 9.4): primary — синяя, success — зелёная, danger — красная.
// Старые версии Telegram цвет просто не показывают.
type Style = "primary" | "success" | "danger";

// Кнопки команд синие, кроме перечисленных здесь. Готовые варианты ответа зелёные.
const BUTTON_STYLES: Partial<Record<Button, Style>> = {
	"/weather": "success",
	"/forget_ask": "danger",
	"/forget": "danger",
	"/menu": "danger",
	"/cancel": "danger",
};

interface KeyboardButton {
	text: string;
	style: Style;
}

// Клавиатура Telegram из рядов кнопок.
const toKeyboard = (rows: KeyboardButton[][]) => ({
	keyboard: rows,
	resize_keyboard: true,
	is_persistent: true,
});

// Нажатие кнопки присылает её надпись: переводим надпись в команду.
// Берём надписи всех языков: на экране могла остаться клавиатура прежнего языка.
const buttonToCommand = new Map<string, string>(
	Object.values(TEXTS).flatMap((texts) =>
		Object.entries(texts.buttons).map(([command, label]): [string, string] => [label, command]),
	),
);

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

	// Язык этого чата. Читается из storage перед каждым сообщением (см. handle).
	let lang: Lang = "ru";
	let t: Texts = TEXTS[lang];
	function useLanguage(next: Lang): void {
		lang = next;
		t = TEXTS[next];
	}

	// Кнопка команды: надпись на языке чата и цвет.
	const button = (command: Button): KeyboardButton => ({
		text: t.buttons[command],
		style: BUTTON_STYLES[command] ?? "primary",
	});
	const buttons = (rows: Button[][]) => rows.map((row) => row.map(button));
	const mainKeyboard = () => toKeyboard(buttons(BUTTON_ROWS));
	const profileKeyboard = () => toKeyboard(buttons(PROFILE_ROWS));
	const confirmKeyboard = () => toKeyboard(buttons([["/forget", "/cancel"]]));
	// Готовые варианты по два в ряд и «Отмена» внизу.
	const optionsKeyboard = (options: string[]) =>
		toKeyboard([
			...Array.from({ length: Math.ceil(options.length / 2) }, (_, i) =>
				options.slice(i * 2, i * 2 + 2).map((text): KeyboardButton => ({ text, style: "success" })),
			),
			[button("/cancel")],
		]);

	function issNow(): Promise<Iss> {
		// ★ Promise.resolve: свежий (до 5 секунд) запрос отдаём из памяти.
		if (issCache && Date.now() - issCache.time < 5000) return Promise.resolve(issCache.promise);

		const promise = getJson<Iss>(ISS_URL).then((data) =>
			// ★ Promise.reject: сами решаем, что ответ плохой. Это и есть «матрешка».
			typeof data.latitude === "number" ? data : Promise.reject(new Error(t.issStrange)),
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
		return say(chat, message, { reply_markup: profileKeyboard() });
	}

	// Для каждого текстового поля делаем команду «проверить и сохранить».
	// Пустое значение сюда не попадает: вместо этого бот задаёт вопрос (см. route ниже).
	const textCommands = Object.fromEntries(
		TEXT_FIELDS.map(({ command, key }): [string, Command] => [
			command,
			async (chat, value) => {
				if (value.length > MAX_LENGTH) return say(chat, t.tooLong(MAX_LENGTH));
				// У каждого поля свой ключ, поэтому одно поле не затирает другое.
				await storage.put(key, value);
				return done(chat, t.saved(t.fields[key], value));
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

		"/start": (chat) => say(chat, t.start, { reply_markup: mainKeyboard() }),

		"/language": async (chat, value) => {
			// Принимаем название языка («English») или его код («en»).
			const wanted = value.toLowerCase();
			const found = Object.entries(LANGUAGE_NAMES).find(
				([code, title]) => code === wanted || title.toLowerCase() === wanted,
			);
			if (!found) return say(chat, t.noLanguage);
			const next = found[0] as Lang;
			await storage.put("language", next);
			await storage.delete("pending");
			useLanguage(next);
			return say(chat, t.languageSet, { reply_markup: mainKeyboard() });
		},

		"/age": async (chat, value) => {
			// Из Telegram приходит текст: проверяем, что это целое число в разумных пределах.
			const age = /^\d{1,3}$/.test(value) ? Number(value) : 0;
			if (age < 1 || age > 120) return say(chat, t.noAge);
			await storage.put("age", age);
			return done(chat, t.saved(t.fields.age, age));
		},

		"/currency": async (chat, value) => {
			const currency = value.toUpperCase();
			if (currency !== "USD" && currency !== "KZT") return say(chat, t.noCurrency);
			await storage.put("currency", currency);
			return done(chat, t.saved(t.fields.currency, currency));
		},

		"/menu": (chat) => say(chat, t.mainMenu, { reply_markup: mainKeyboard() }),
		// Сам вопрос уже отменён в route: любая другая команда его отменяет.
		"/cancel": (chat) => say(chat, t.cancelled, { reply_markup: profileKeyboard() }),
		"/forget_ask": (chat) => say(chat, t.askForget, { reply_markup: confirmKeyboard() }),

		"/profile": async (chat) => {
			const s = await readSettings(chat);
			const keys = Object.keys(t.fields) as (keyof Texts["fields"])[];
			const lines = keys.map((key) => `${t.fields[key]}: ${s[key] ?? t.notSet}`);
			return say(chat, `${t.profileTitle}\n${lines.join("\n")}`, {
				reply_markup: profileKeyboard(),
			});
		},

		"/forget": async (chat) => {
			await Promise.all([memory.delete(String(chat)), storage.deleteAll()]);
			// Язык — не личные данные: оставляем, чтобы бот не переключился сам.
			await storage.put("language", lang);
			return say(chat, t.forgot, { reply_markup: profileKeyboard() });
		},

		// Запоминаем город чата в KV.
		"/city": async (chat, city) => {
			if (city.length > MAX_LENGTH) return say(chat, t.tooLong(MAX_LENGTH));
			const settings: ChatSettings = { city };
			await memory.put(String(chat), JSON.stringify(settings));
			return done(chat, t.savedCity(city));
		},

		// Погода в городе, который чат сохранил через /city.
		"/weather": async (chat) => {
			// Читаем как текст и проверяем сами. Сбой самой KV сюда не прячем: бот покажет ошибку.
			const settings = parseSettings(await memory.get(String(chat)));
			// Показываем меню профиля, чтобы кнопка «🏙 Город» была под рукой.
			if (!settings) return say(chat, t.noCity, { reply_markup: profileKeyboard() });
			return cityWeather(chat, settings.city);
		},

		// ★ Promise.all: все запросы сразу, ждём все. Упал один — упало всё.
		"/all": async (chat) => {
			const [w, r] = await Promise.all([
				getJson<{ current: { temperature_2m: number } }>(WEATHER),
				getJson<{ rates: Record<string, number> }>(RATES),
			]);
			await say(chat, `${t.almaty} ${w.current.temperature_2m} °C, 1 USD = ${r.rates["KZT"]} KZT`);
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
			await say(chat, t.fastest(winner));
		},

		// ★ Promise.any: побеждает первый успешный.
		"/any": async (chat) => {
			const winner = await Promise.any([ping(BROKEN), ping(RATES)]);
			await say(chat, t.firstSuccess(winner));
		},

		// ★ Цепочка .then → .catch → .finally.
		"/chain": (chat) =>
			getJson<{ fact: string }>(CAT)
				.then((data) => data.fact)
				.catch(() => t.catDown)
				.then((text) => say(chat, text))
				.finally(() => console.log("цепочка завершена")),

		// Два запроса по очереди: второму нужны координаты из первого.
		"/iss": async (chat) => {
			const iss = await issNow();
			const under = await getJson<{ country_code: string }>(
				`https://api.wheretheiss.at/v1/coordinates/${iss.latitude},${iss.longitude}`,
			);
			const where = under.country_code === "??" ? t.overOcean : t.overCountry(under.country_code);
			await say(
				chat,
				t.iss(
					where,
					iss.latitude.toFixed(2),
					iss.longitude.toFixed(2),
					Math.round(iss.altitude),
					Math.round(iss.velocity),
				),
			);
		},

		// ★ Promise.withResolvers: «кнопку готово» нажмёт handle(), когда человек ответит.
		"/ask": async (chat) => {
			await say(chat, t.askName);
			const { promise, resolve } = Promise.withResolvers<string>();
			waiting.set(chat, resolve);
			const name = await Promise.race([promise, sleep(10_000).then(() => null)]);
			// Повторный /ask мог заменить ожидание: чужое не удаляем.
			if (waiting.get(chat) === resolve) waiting.delete(chat);
			await say(chat, name ? t.hello(name) : t.noAnswer);
		},
	};

	// Город с готовой кнопки (на любом языке) берём из списка, остальные ищем по названию.
	async function findPlace(city: string) {
		const wanted = city.toLowerCase();
		const known = CITIES.find((item) =>
			Object.values(item.names).some((title) => title.toLowerCase() === wanted),
		);
		if (known) return { ...known, name: known.names[lang] };
		const geo = await getJson<{
			results?: { name: string; latitude: number; longitude: number }[];
		}>(
			`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=${lang}`,
		);
		return geo.results?.[0];
	}

	// Погода по названию города. Сюда же попадает всё, что не команда.
	async function cityWeather(chat: number, city: string): Promise<void> {
		const place = await findPlace(city);
		if (!place) return void (await say(chat, t.cityNotFound(city)));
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
		await Promise.try(async () => {
			useLanguage((await storage.get<Lang>("language")) ?? "ru");
			return route(chat, text, name, arg);
		})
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

		if (Object.hasOwn(t.questions, field)) {
			const form = field as keyof Texts["questions"];
			// Пока значение не принято, бот ждёт его (done стирает pending).
			await storage.put("pending", form);
			if (!value) {
				return say(chat, t.questions[form], {
					reply_markup: optionsKeyboard(formOptions(form, lang)),
				});
			}
		}

		const command = Object.hasOwn(commands, field) ? commands[field] : undefined;
		return command ? command(chat, value) : cityWeather(chat, text);
	}
}
