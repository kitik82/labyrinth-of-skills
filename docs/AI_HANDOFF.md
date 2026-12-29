# AI Handoff — Текущее состояние, на чём остановились, что дальше

Документ для любого ИИ-ассистента на любом компьютере: прочитав его вместе с `AGENTS.md`, можно продолжать работу без дополнительных объяснений от пользователя.

## 1. Статус
Актуальная `main` включает всё перечисленное ниже (последний проверенный коммит на GitHub: `03f0404722dcdced7df0d09a4e7fa45a2d240caa`, плюс этот документационный коммит).

Проверки: `typecheck` — 0 ошибок; `validate` — 36 предметов, 23 навыка, 8 монстров, 12 ориентиров, 9 дверей, 8 крыльев, 31 спавн; `test` — **32/32**; `build` — успешно (`dist/assets/index-DzNUGp3l.js`, 624.31 kB). GitHub Pages: https://kitik82.github.io/labyrinth-of-skills/ — автодеплой `52540177266` / `52540288009` завершился `success` с прокинутой переменной `VITE_API_URL`.

**Живой Cloudflare-бэкенд (Вариант В — только облако):**
- URL: `https://labyrinth-of-skills-api.labyrinth-of-skills.workers.dev` (поддомен `labyrinth-of-skills`, `accountId`: `5c7dce8b0976911fb5e593773b7efa12`).
- Worker: `labyrinth-of-skills-api` (`compatibility_date: 2026-12-29`, `observability.logs` + `observability.traces` включены).
- D1: `labyrinth-of-skills-db` (`aa7cd19c-490d-4883-b8de-b09eda14dfa3`, `eeur`, таблицы `leaderboard`, `rate_limits`; проверен live smoke-тестами, очищен до `0` строк).
- Durable Object (SQLite): `ChatRoomDO` (`CHAT_ROOM`, WebSocket Hibernation API, хранит до 200 сообщений, антиспам 5 msg / 10s).
- CORS: `https://kitik82.github.io`, `http://localhost:5173`, `http://127.0.0.1:5173`; `MAX_ALLOWED_FLOOR=2`.
- GitHub Actions repo variable: `VITE_API_URL` = `https://labyrinth-of-skills-api.labyrinth-of-skills.workers.dev`.

## 2. Что сделано (хронологически важное)
**База:** 1-й этаж `112×86`: деревня, внешние коридоры и лавка гнома, восточные кладовые + секретный коридор стрел, длинный коридор + Источник жизни (+Айнцхар в «Настоящей»), сырые норы, крылья A/B, зал босса и лестница вниз. Режимы «Обычная»/«Настоящая». Permadeath, Save&Quit, «Хроники».

**Бой и персонажи:**
- Анимации ударов кулаком/ногой без оружия.
- Гном признаёт крысу, убитую до испытания; лавка открывается за один клик.
- Сломанный человек: ветка `rude` (молчать / извиниться → снаряжение; огрызнуться → избиение до 30 HP / 80% боли, без вещей).
- 5 видов крыс с отличающимися спрайтами и анимированными «подсказками»: большая, матёрая, чумная, панцирная, вожак. Уникальные трофеи: ядовитая железа, хитиновая пластина, клык вожака.
- Толчок/Таран `[G]` (в ловушки, масло, стены), закрываемые двери.
- Босс: разбег в колонну → оглушение; обвал при <50% HP; Берсерк при <20%.
- 3 новых «спящих» навыка: Слух подземелий, Привычка к темноте, Упрямство безоружного.
- 5 записок павших Искателей; маркер места прошлой смерти.

**Внешность героя:** редактор персонажа (имя, пол, комплект одежды, цвета одежды/кожи/волос, предпросмотр с оружием) сохраняется между сессиями. 4 комплекта × 2 пола, все спрайты 3/4 вправо; перекраска по маскам; броня не меняет вид. Генератор: `npm run assets:heroes`.

**UI/UX:** главное меню на иллюстрации `title_bg.jpg`; чат без «пустоты»; убраны счётчики навыков; журнал новыми сверху; памятка «Как играть»; авто-шаг A\*; предпросмотр пути/линии выстрела; карточка врага; сравнение экипировки; сердцебиение при низком HP; эффекты блока/толчка/оглушения.

**Лидерборд и баланс 1-го этажа:**
- `src/core/narrative/leaderboard.ts` + `LeaderboardModal`/`EndRunLeaderboardSection` в `src/ui/Modals.tsx` + кнопки в меню/HUD (`[L]`). Правила — в `AGENTS.md` §2.8.
- Баланс босса и полировка (`1b5d50e`): окно `off_balance` повышено с `1` до `2` ходов (не съедается `tickStatuses`; контратака по боссу снимает `off_balance`, кроме паралича), запрещён телеграф+удар за один ход, добавлен `blockScale` (снижение травм/боли/кровотечения в блоке щитом), бегство `boss_add_*` при смерти босса, яд на оружии работает и на стрелах, границы `SHOVE` (сейф-зоны/арена босса), прозрачность открытых `door_wood`/`door_iron`, русские статусы на hover-карточке врага, индикаторы баффов в `HudPanels.tsx`, `lastDeathPos` в `schemas.ts`. После правок `npm run sim` на «Настоящей» сложности: `tower_shield` `1/30 → 30/30` (AvgTurns 71 → 31), `status_tactician` `17/30 → 30/30`, `oil_bomber` `28/30 → 29/30`, `iyrak_hybrid` `30/30`.
- Экономика огня: `fire_bomb` подорожала с `60G` до `260G` (продажа `85G`, запас у Гнома `6 → 3`), `oil_flask` — с `40G` до `95G` (продажа `30G`, запас `8 → 4`), чтобы исключить быстрый спидран этажа через дешёвые бомбы.

**Онлайн-бэкенд Cloudflare (`9e4c77c`, `03f0404`):**
- `worker/` (`schema.sql`, `src/index.ts`, `cloudflare.config.ts`, `README.md`) — D1 лидерборд + SQLite Durable Object `ChatRoomDO` (WebSocket Hibernation + HTTP fallback, SHA-256 хеш IP для rate-limit, CORS, структурные логи).
- `src/core/narrative/onlineApi.ts`, обновлённые `gameStore.ts`, `Modals.tsx` (`LeaderboardModal` со статусом/кнопкой «Обновить», `CommunityModal` с живым WebSocket, переподключением, закрытием сокета при закрытии модалки, выравниванием своих/чужих сообщений) и `deploy-pages.yml` (`VITE_API_URL`). Без `VITE_API_URL` и в офлайне работает локальный fallback.

## 3. На чём остановились
Работа ведётся **только над 1-м этажом**. Баланс 1-го этажа поправлен, облачный бэкенд Cloudflare (лидерборд + живой чат) задеплоен, проверен live-запросами и выкачен на GitHub Pages (`52540177266` / `52540288009`).

## 4. Следующие шаги (по согласованию с пользователем)
1. **Живая проверка на GitHub Pages** (`https://kitik82.github.io/labyrinth-of-skills/`): убедиться, что `[L]` (Лидерборд) и `[N]` (Общий чат) показывают `• Онлайн`, синхронизируются между двумя вкладками/устройствами.
2. **Настоящие портреты** для 7 комплектов героя (кроме «Путник, мужской») через генерацию изображений: референс — `raw-assets/portrait_hero.png`, направление 3/4 влево; затем положить в `raw-assets/` и подключить в `tools/generate-hero-outfits.ts` (сейчас портреты собираются программно). Аналогично можно перегенерировать спрайты `hero_ranger_female` и `hero_acolyte_male` (сейчас — пересадка головы внутри серии). *(Примечание на 2026-12-29: квота 429 уже не возвращалась, но `gemini-nano-banana-3` отвечал HTTP `503 UNAVAILABLE` — нет свободных мощностей; проверить позже.)*
3. **Визуальный QA в браузере** по секторам (яркость лайтмапа, декор), проверка широких разрешений.
4. **Проектирование 2-го этажа** — только после явной команды пользователя и согласования дизайна.

## 5. Ключевые файлы
- Типы/схемы: `src/core/types/index.ts`, `src/core/schemas.ts`.
- Ядро: `src/core/engine/engine.ts` (`dispatch`, бой, SHOVE, двери, записки), `src/core/ai/ratAI.ts` (патруль, телеграфы, босс), `src/core/combat/*` (анатомия, инвентарь, статы, статусы), `src/core/world/{grid,fov,pathfinding,trajectory}.ts`, `src/core/progression/*`, `src/core/narrative/{chronicles,leaderboard,onlineApi,shop,community}.ts`.
- Бэкенд: `worker/{schema.sql,cloudflare.config.ts,README.md}`, `worker/src/index.ts`.
- Контент: `src/content/{items,skills,monsters,npcs,difficulty,palette}.ts`, `src/content/floors/floor01.ts`.
- Рендер: `src/render/{assets,heroSprite,renderer}.ts`. Звук: `src/audio/soundEngine.ts`. Стор: `src/store/gameStore.ts`.
- UI: `src/ui/{TitleScreen,CharacterCreationModal,HudPanels,Modals,SkillIcon}.tsx`, `src/App.tsx`.
- Инструменты: `tools/{pixel-refinery,generate-tileset,generate-hero-outfits,validate-content,simulate-balance}.ts`.
- Тесты: `tests/core.test.ts`.

## 6. Как масштабировать до этажей 2–100 (когда придёт время)
1. Реестр этажей `src/content/floors/index.ts` с единым интерфейсом `{ id, width, height, build(difficulty), landmarks }`.
2. Переход по `stairs_down` после победы над боссом с сохранением уровня, инвентаря, навыков, титулов.
3. Новые биомы: `TileKind` в типах + `tileDefaults()` в `grid.ts` + генерация тайлов + предзагрузка в `assets.ts` + амбиент в рендерере.
4. Идея дизайна: каждый этаж имеет уникальную угрозу, где «бесполезные» навыки 1-го этажа становятся ключевыми (токсичный воздух → Задержка дыхания и т.п.); модульная сборка залов для масштаба.
5. Не ломать Permadeath и правила из `AGENTS.md`.
