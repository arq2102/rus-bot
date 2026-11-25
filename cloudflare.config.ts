import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "rus-bot",
		compatibilityDate: "2026-11-23",
		entrypoint,
		exports: {
			ChatSession: exports.durableObject({ storage: "sqlite" }),
		},
		env: {
			// Секрет BOT_TOKEN добавляется в dash.cloudflare.com. Здесь он не объявлен:
			// иначе cf не даст впервые опубликовать Worker без него. Тип описан в src/env.d.ts.
			CHAT: bindings.durableObject({ worker: "rus-bot", exportName: "ChatSession" }),
		},
	},
});
