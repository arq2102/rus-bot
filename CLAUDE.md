# rus-bot

Учебный Telegram-бот про Promise на Cloudflare Workers. Общаться с пользователем на русском.
Перенесён из `Desktop\4 урок\src\bot-mini.ts` (исходник не менялся).

- Адрес: https://rus-bot.arq2102.workers.dev
- Единственный секрет: `BOT_TOKEN`. Пользователь добавляет его сам в dash.cloudflare.com (Workers & Pages → `rus-bot` → Settings → Variables and Secrets).

## Устройство

- `src/index.ts`: `GET /` проверка; `GET /setup` подключает webhook на собственный адрес; `POST /webhook` проверяет секретный заголовок, отвечает сразу и передаёт сообщение в Durable Object `ChatSession` (по одному на чат). Пароль webhook вычисляется из `BOT_TOKEN` через HMAC.
- `src/bot.ts`: команды бота. `/ask` ждёт следующий webhook того же чата через `Promise.withResolvers`.
- Настройки чата описаны в `interface ChatSettings` (все поля необязательные). Хранятся в двух местах:
  - `city`: KV namespace `my-bot-memory`, привязка `CITY_KV` (id задан в `cloudflare.config.ts`, это не секрет). Ключ — id чата, значение — JSON `{"city": "…"}`.
  - `country`, `age`, `address`, `maritalStatus`, `profession`, `currency`: постоянное хранилище Durable Object этого чата, у каждого поля свой ключ.
- Команды профиля: `/country`, `/age` (1–120), `/address`, `/family`, `/job`, `/currency` (USD или KZT), `/profile`, `/forget` (удаляет из обоих хранилищ). Тексты не длиннее 100 символов.
- `/btc`: цена из CoinGecko без ключа (по умолчанию USD), кэш 2 минуты. В ответе обязательна ссылка на CoinGecko. Лимит без ключа маленький и общий по IP; для коммерческого использования условия проверить.
- Адрес и семейное положение — личные данные: значения не выводить в логи, для проверки использовать выдуманные.
- `/city <город>` сохраняет город (без проверки названия), `/weather` и кнопка «🌤 Погода в городе» показывают погоду в нём. Обычный текст показывает погоду, но не запоминается. Нет города — ответ «Напиши /city и свой город».
- Данным из KV не доверять: `parseSettings` в `src/bot.ts` проверяет JSON и непустую строку `city`. Если запись не подходит, ответ — «Напиши /city и свой город», запись не меняется. Сбой самой KV не маскируется.
- KV не гарантирует мгновенного обновления: новое значение иногда видно не сразу (около минуты и дольше).
- `test/index.test.ts`: тесты с подменой Telegram и внешних сайтов; KV в тестах локальная.

## Публикация

- Workers Builds: push в `main` публикует бота. Build command: `npm run check && npm test`, deploy command: `npx cf deploy`. Вручную не деплоить.
- Настройки Worker держать в `cloudflare.config.ts`. После изменений в панели сборка может остановиться с `differs from the remote configuration`; `--force` — только с согласия пользователя.

## Правила

- Токен бота не читать, не выводить и не записывать в файлы проекта.
- Проверки: `npm run check`, `npx vp test --run`.
- После смены токена снова открыть `/setup`.
- Пока подключён webhook, локальный бот на `getUpdates` (`npm run bot:mini`) не работает.
