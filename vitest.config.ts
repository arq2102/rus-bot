import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vite-plus";

export default defineConfig({
	plugins: [
		cloudflareTest({
			config: true,
			// Выдуманное значение только для тестов.
			miniflare: { bindings: { BOT_TOKEN: "1:test-token" } },
		}),
	],
});
