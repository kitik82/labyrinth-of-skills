# Cloudflare Backend (`labyrinth-of-skills-api`)

Общий онлайн-лидерборд (Cloudflare D1) и живой чат (SQLite Durable Object с WebSocket Hibernation API).

## Что внутри
- `schema.sql` — таблицы D1 `leaderboard` (уникальный регистронезависимый `name_key`, сохранение только максимального `max_floor`) и `rate_limits` (лимиты по SHA-256 хешу IP без сохранения сырых IP).
- `src/index.ts` — HTTP API + `ChatRoomDO`:
  - `GET /api/health`
  - `GET /api/leaderboard?limit=50`
  - `POST /api/leaderboard` (`{ name, maxFloor, difficulty }`)
  - `GET /api/chat?limit=80`
  - `POST /api/chat` (`{ author, text, day, turn }`)
  - `GET /ws/chat` (WebSocket Hibernation API)
- `cloudflare.config.ts` — конфигурация для `cf` CLI.

## Деплой (через `cf` CLI)
```bash
npm install --global cf
cf auth login
# Создать D1 БД (один раз):
# cf d1 create labyrinth-of-skills-db
# Применить схему:
# cf d1 raw --database-id <DATABASE_ID> --file ./schema.sql
# Подставить <ACCOUNT_ID> и <DATABASE_ID> в cloudflare.config.ts, затем:
cf deploy
```

После деплоя укажите URL воркера в GitHub Actions repository variable **`VITE_API_URL`** (например, `https://labyrinth-of-skills-api.<subdomain>.workers.dev`). Локально можно задать его в `.env.local`. Без `VITE_API_URL` клиент автоматически работает в локальном офлайн-режиме (IndexedDB).
