// Секрет из dash.cloudflare.com. Знак ? означает: сразу после первой публикации его ещё нет.
declare namespace Cloudflare {
	interface Env {
		BOT_TOKEN?: string;
	}
}
