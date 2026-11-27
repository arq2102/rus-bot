import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "rus-bot",
		compatibilityDate: "2026-11-23",
		entrypoint,
		// Настройки логов должны совпадать с панелью Cloudflare. Иначе cf deploy в Workers Builds
		// останавливается, чтобы не изменить настройки, включённые в панели.
		observability: {
			logs: { enabled: true },
			issues: { enabled: false },
		},
		exports: {
			ChatSession: exports.durableObject({ storage: "sqlite" }),
		},
		env: {
			// Секрет BOT_TOKEN добавляется в dash.cloudflare.com. Здесь он не объявлен:
			// иначе cf не даст впервые опубликовать Worker без него. Тип описан в src/env.d.ts.
			CHAT: bindings.durableObject({ worker: "rus-bot", exportName: "ChatSession" }),
			// KV namespace my-bot-memory: здесь бот хранит город каждого чата. id не является секретом.
			CITY_KV: bindings.kv({ id: "48c82f06cfe9412f86b01c700e7d684a" }),
		},
	},
});
