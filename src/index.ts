// Приём сообщений от Telegram через webhook (вместо бесконечного цикла getUpdates).
//
// Нужен один секрет Worker: BOT_TOKEN (добавляется в dash.cloudflare.com, в коде его нет).
// Адреса:
//   GET  /         проверка, что Worker жив и секрет добавлен
//   GET  /setup    один раз подключает webhook: «присылай сообщения сюда»
//   POST /webhook  сюда Telegram присылает сообщения

import { DurableObject, env } from "cloudflare:workers";
import { createBot, type Msg } from "./bot.ts";

// Один объект на каждый чат. Все сообщения чата попадают в один и тот же объект,
// поэтому /ask может дождаться следующего сообщения через Promise.withResolvers.
export class ChatSession extends DurableObject {
	// Сюда сообщения попадают только после проверки, что BOT_TOKEN добавлен (см. fetch ниже).
	#handle = createBot(env.BOT_TOKEN?.trim() ?? "", env.CITY_KV, this.ctx.storage);

	onMessage(msg: Msg): Promise<void> {
		return this.#handle(msg);
	}
}

// Пароль webhook. Telegram присылает его в заголовке, поэтому чужие запросы отсеиваются.
// Он вычисляется из токена: второй секрет добавлять не нужно, а восстановить токен по паролю нельзя.
async function webhookSecret(token: string): Promise<string> {
	const encoder = new TextEncoder();
	const key = await crypto.subtle.importKey(
		"raw",
		encoder.encode(token),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);
	const signature = await crypto.subtle.sign("HMAC", key, encoder.encode("rus-bot webhook"));
	return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join(
		"",
	);
}

async function isFromTelegram(request: Request, token: string): Promise<boolean> {
	const received = request.headers.get("X-Telegram-Bot-Api-Secret-Token");
	if (!received) return false;
	const encoder = new TextEncoder();
	const expected = encoder.encode(await webhookSecret(token));
	const actual = encoder.encode(received);
	return (
		actual.byteLength === expected.byteLength && crypto.subtle.timingSafeEqual(actual, expected)
	);
}

// Адрес webhook всегда берётся из адреса самого Worker, подставить чужой нельзя.
// Поэтому повторное открытие /setup безвредно: настройка останется той же.
async function setup(token: string, origin: string): Promise<Response> {
	const url = `${origin}/webhook`;
	let result: { ok: boolean; description?: string };
	try {
		const response = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				url,
				secret_token: await webhookSecret(token),
				allowed_updates: ["message"],
			}),
		});
		result = await response.json();
	} catch {
		// Текст ошибки не показываем: в нём может оказаться адрес с токеном.
		return text("Нет связи с Telegram. Попробуйте ещё раз.", 502);
	}
	if (!result.ok) {
		return text(
			`Telegram отказал: ${result.description ?? "без объяснения"}. Проверьте BOT_TOKEN.`,
			502,
		);
	}
	return text(`Webhook подключён: ${url}\nНапишите боту /start`);
}

function text(body: string, status = 200): Response {
	return new Response(body, {
		status,
		headers: { "Content-Type": "text/plain; charset=utf-8" },
	});
}

export default {
	async fetch(request, _env, ctx) {
		const { pathname, origin } = new URL(request.url);
		const token = env.BOT_TOKEN?.trim(); // trim: на случай пробела, скопированного вместе с токеном

		if (request.method === "GET" && pathname === "/") {
			return text(
				token
					? "rus-bot работает. Секрет BOT_TOKEN добавлен."
					: "rus-bot работает. Секрет BOT_TOKEN ещё не добавлен.",
			);
		}
		const isSetup = request.method === "GET" && pathname === "/setup";
		const isWebhook = request.method === "POST" && pathname === "/webhook";
		if (!isSetup && !isWebhook) return text("Not found", 404);
		if (!token) return text("Секрет BOT_TOKEN ещё не добавлен.", 503);
		if (isSetup) return setup(token, origin);

		if (!(await isFromTelegram(request, token))) return text("Unauthorized", 401);

		const update = await request.json<{ message?: Msg }>();
		const msg = update.message;
		if (msg) {
			// Отвечаем Telegram сразу, а команду выполняем после ответа.
			// Иначе Telegram не прислал бы следующее сообщение, пока /ask ждёт.
			const sessions = env.CHAT as unknown as DurableObjectNamespace<ChatSession>;
			const chat = sessions.getByName(String(msg.chat.id));
			ctx.waitUntil(Promise.resolve(chat.onMessage(msg)));
		}
		return text("ok");
	},
} satisfies ExportedHandler;
