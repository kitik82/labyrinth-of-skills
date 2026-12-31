# AGENTS.md — Инструкции для ИИ-разработчиков проекта «Лабиринт Навыков»

Этот файл автоматически читается ИИ-агентами (Antigravity, Codex, Cursor, Claude Code и др.), чтобы продолжать работу над проектом с любого компьютера без повторных объяснений.

Перед любыми правками также прочитайте:
- [`docs/AI_HANDOFF.md`](docs/AI_HANDOFF.md) — **текущее состояние, что сделано, на чём остановились, следующие шаги**, пайплайн ассетов, план масштабирования.
- [`docs/THREEJS_3D_PLAN.md`](docs/THREEJS_3D_PLAN.md) — **подробный план перехода 1-го этажа на объёмный 3D-рендер (`Three.js` / WebGL2)** с волнами параллельных агентов, критериями приёмки и промптом для запуска.
- [`docs/GDD.md`](docs/GDD.md) — подробный дизайн-документ (механики 1-го этажа и общие системы).

## 1. Обзор проекта и стиль работы
- **Название:** «Лабиринт Навыков»
- **Основная ветка `main`:** динамичная **60 FPS 3D WebGL2 реалтайм action-RPG (`Three.js` `0.188.0`)** с иллюстративной стилизацией (гуашевая светотень, контурная тушь `RavenswatchInkPass`, контактный AO, органичный splat-ландшафт без сетки `1×1`, диорамный cutaway домов, **16 Draco `.glb`-моделей `1.7 MB` в `public/assets/models/`**: 6 домов Quaternius с процедурным шейдером черепицы/фасадов, скелетная `rat.glb` с 6 анимациями и 3 кастомные скульптурные **Tripo Studio `H2.5` 1K WebP+Draco** модели: `ai_hero_seeker.glb` с `Idle/Run/Attack`, `ai_tavern.glb`, **`ai_rat_boss.glb` со скелетным четвероногим ригом (22 кости, KD-tree веса, 6 клипов `Boss_Idle/Walk/Run/Charge/Attack/Death`)**), `F3`-счётчик FPS/draw calls, **только 1-й этаж (`112×86`)**, **единый режим «Настоящая» (`'true'`)**, **HD готическо-обсидиановый UI** и симметричный Paper-Doll инвентарь.
- **Архив прошлых версий:** 2D реалтайм action-RPG — ветка **`backup/arpg-2d-floor1`** / тег **`v0.6-arpg-2d-floor1`** (`f7a1182`); классическая пошаговая пиксель-арт версия (**этажи 1–5**, `91/91` тестов) — ветка **`backup/floors-1-5`** и тег **`v0.5-floors-1-5`** (`bb4e509`) (см. [`docs/AI_HANDOFF.md`](docs/AI_HANDOFF.md)).
- **Язык общения с пользователем:** русский, кратко.
- **Рабочий процесс:** для крупных новых фич, новых этажей или заметных развилок сначала кратко опиши план/варианты и дождись подтверждения, затем реализуй и проверяй.
- **Репозиторий:** `https://github.com/kitik82/labyrinth-of-skills` (приватный). Онлайн-сборка (`main`): `https://kitik82.github.io/labyrinth-of-skills/`.

## 2. Неизменяемые правила дизайна (НЕ ЛОМАТЬ!)
1. **Никаких мета-упоминаний в видимом интерфейсе.** В UI запрещено упоминать: `Stoneshard`, `ранобэ`, `главы 1–16`, `Поднятие уровня с помощью навыков`, `Демо`, `Ravenswatch`, `Обычная` (на `main` существует **только один путь: «Настоящая»**).
2. **Никаких счётчиков и спойлеров навыков.** НИКОГДА не показывать общее число навыков (`2/11`, `X/20`) и списки упущенных навыков (`Упущено:`). Количество навыков — загадка игры. Допустимо показывать только количество уже открытых (без знаменателя) и `Источников освоено: N`.
3. **Канон — лишь фундамент.** Это наша уникальная игра: новые враги (`Чумная`, `Панцирная`, `Вожак стаи`), ловушки, крылья карты и механики приветствуются.
4. **Стиль веток:** `main` — **HD готическо-обсидиановый UI** (матовое стекло + антикварная латунь + сглаженные тени/свет/эффекты) поверх тёмно-средневековой карты 1-го этажа (реалтайм action-RPG); `backup/floors-1-5` (`v0.5-floors-1-5`, `bb4e509`) — сохранённая пошаговая пиксель-арт версия этажей 1–5; `feat/manhwa-*`, `feat/style-switcher` — архив.
5. **Вид героя и оружие (`src/render/heroSprite.ts`, `src/render/realtimeRenderer.ts`):**
   - 4 комплекта одежды (`wanderer`, `mercenary`, `ranger`, `acolyte`) × 2 пола (`male`, `female`) = 8 спрайтов `64×96` + 8 портретов `128×128` + 2 атласа масок (`hero_outfits_masks.png`, `portrait_hero_masks.png`; R=одежда, G=волосы, B=кожа, чёрный=не красить).
   - Спрайты исходно смотрят 3/4 вправо (в реалтайм-бою зеркалятся при прицеле влево), все портреты — 3/4 влево. Портрет **`ranger_female`** — **без капюшона** (совпадает со спрайтом).
   - Перекраска только по маскам. **Броня НЕ меняет внешность героя** (только статы); оружие и щиты видны.
   - **Никакого висящего оружия!** Все 15 `weapon_*.png` имеют пиксельно измеренные `gripX`/`gripY` и собственные углы (`staff`/`wand` почти вертикальные `-1.28 / -1.32 rad`). Оружие всегда прикреплено к плечу героя рукавом/локтем/наручем/кулаком; `unarmed` использует кулаки; на пьедестале `HeroSpritePreview` масштаб `0.64–0.72×`, хват сбоку справа с запасом ширины без обрезания кончика.
6. **Главное меню (`src/ui/TitleScreen.tsx`):** безрамочный «кинотитр» поверх иллюстрации `public/assets/ui/title_bg.jpg` + мерцание факелов/искры + параллакс; вертикальное текстовое меню без коробок, справа сверху `?` (`HelpModal`), подзаголовок `Динамичный спуск · 1-й этаж`. В модале **Шаг 2 «Новый спуск»** на `main` **нет выбора сложности** — только эмблема `Путь: Настоящая` (`data-testid="diff-true"`). На мобилке (`<900px`) фокус фона `69% 38%`.
   - Шрифты: **`Ruslan Display`** — **строго только** на логотипе `h1` (`font-weight: 400`); **`Ponomar`** — не ниже `18–19px` (один короткий эпиграф, `max-width: 345px` с мягким ореолом); **`Alegreya Sans`** — **все** пункты меню, кнопки, HUD, табы, **текст диалогов**, описания и модалки. Никогда не возвращать `Tiny5`/`Press Start 2P`/`Inter`/`Philosopher`/`Cormorant`.
7. **Чат:** обычный чат, без текстов вида «вы пишете в пустоту». Работает онлайн через Cloudflare Durable Object (`ChatRoomDO`, WebSocket Hibernation + HTTP fallback); при отсутствии `VITE_API_URL` или сети — локально.
8. **Лидерборд (`src/core/narrative/leaderboard.ts`, `onlineApi.ts`):** имя + максимальный этаж; один ник — одна запись (без учёта регистра/пробелов); хранится максимум; сортировка по этажу, затем по давности. Засчитываемый этаж: `1` при смерти на 1-м, `2` при прохождении 1-го. Если игрок остался с ником по умолчанию `Искатель`, в конце забега спрашиваем ник; отказ/выход в меню → запись под «Искатель». Хранится в общей БД Cloudflare D1 с локальным кэшем/fallback (IndexedDB).
9. **Permadeath:** при смерти сбрасывается весь прогресс забега; остаются только «Хроники» (макс. этаж, попытки, смерти, открытые знания, `lastDeathPos`), профиль внешности и лидерборд.

## 3. Ключевые механики 1-го этажа (покрыты `tests/core.test.ts`)
- **Energy/TU ядро:** действие = `100 TU` (ЛОВ ускоряет до `65`, травма ноги `+35`).
- **6-зонная анатомия**, кровотечение, боль; **инвентарь 20 слотов** + **9 слотов экипировки** (включая «Пояс» с универсальным `+АТК` для обоих режимов; `beltQuick` подписан «Запасное оружие [Q]»); **Техника Айрак** суммирует АТК только с надетых слотов (без двойного счёта пояса).
- **Ментальная усталость** (Источник её не снимает, только «Отдых»).
- **69 предметов, 32 навыка** (включая сопротивления 2-го этажа `magic_resistance`, `mental_resistance`, реликвийные `random_spirit_attack`, `crimson_cleave`, `heavy_sweep` на кнопке `[R]`, активные `mighty_strike`, `tactical_step`, пассивный `warlord_instinct`), **33 монстра**, **11 фиксированных рецептов кузницы**, **14 титулов** (вкл. `lakiratas_champion`, `king_slayer`, `ash_conqueror`, `balthazar_chosen`, `stronghold_breaker`, `curse_warden`), **101 unit-тест** (`91` core + `10` realtime).
- **Временный откат при смерти:** в `src/core/engine/engine.ts` сейчас включён флаг **`TEMP_REWIND_ON_DEATH = true`** (при смерти доступна кнопка «Откатить время к входу на N-й этаж» со всеми навыками, характеристиками, золотом и предметами; снимок хранится в IndexedDB `floor_entry_snapshot`). Для возврата строгого permadeath переключить флаг в `false`.
- **Этаж 2 (`src/content/floors/floor02.ts`, `src/core/ai/goblinAI.ts`):** бесшовный переход `enterFloor()`, реестр `src/content/floors/index.ts`, **без призрака Погребённого**, пленный Кузнец в середине этажа (`goblin_warrens`), Алтарь Лакиратаса (выбор `trial_normal` / `trial_awakened`, Пробуждённый `495 HP / 50 ATK / 10 DEF` — `TRUE 1/100 (1%)`, бегство → вечное запечатывание и ровно `1 HP`, награда — `lakiratas_relic_sword` с `crimson_cleave` и `lakiratas_champion`), босс-дуэт (`goblin_shaman` + `goblin_guard`), миазмы/жаровни, тайный чертог с `Жезлом случайных духов`, кнопка навыка оружия `[R]` (панель `[1][2][3]` не расширяется).
- **Этаж 3 (`src/content/floors/floor03.ts`, `116×88`):** «Бастион Хобгоблинов и Залы Знамени» — 9 секторов, разрушаемые `war_banner`/`dread_totem` (`30 HP`), скрытный `goblin_assassin`, `hobgoblin_crusher`, `goblin_mage` и **3-фазный босс `goblin_lord`** (`460 HP / 38 ATK / 8 DEF / speedTu: 78`, награда — `goblin_lord_glaive` и титул `king_slayer` с `+15%` урона по боссам).
- **Этаж 4 (`src/content/floors/floor04.ts`, `src/core/ai/orcAI.ts`, `116×88`):** «Пепельные Чертоги Орков» — 10 секторов (`f4_entry_camp` с гномом и спасённым кузнецом, `f4_ash_gallery`, `f4_balthazar_arena`, `f4_guard_hall`, `f4_ember_hearth`, `f4_mid_camp`, `f4_warlord_gate`, скрытая `f4_secret_sanctum` за 3 потухшими очагами без подсказки на стене → `heavy_greatsword` + `+1 СИЛ/+1 ЛОВ`, `f4_boss_arena` без обхода, лестница на 5-й этаж); орки (`orc_swordsman`, `orc_spearman` с `hopCooldown=4`, `orc_brawler`, `orc_elite`), **Железная стойка** (`orc_guard` + рипост), `choking_ash` (пассивная `breathless` режет вдвое, активная даёт 100% иммунитет), `ember_bed` (отбрасывание с `fireSource: 'trap'` без штрафа наград босса), **Алтарь Бальтазара** (открытие `+1 ИНТ / +2 MP` + 3-волновое испытание → `fighting_spirit_belt`; в «Настоящей» доступна Клятва без зелий → титул `balthazar_chosen`), **честная дуэль 1v1 с 3-фазным `orc_warrior_boss`** (`640 HP / 44 ATK / 10 DEF`, без миньонов, Фаза II угли/пепел/обезоруживание, Фаза III Берсерк; чистая победа → `ashen_wrist_guard` и титул `ash_conqueror`). Также исправлены `counter` (срыв телеграфа ближнего удара без пермастана Берсерка), `sustained_combat` (`-35%` стоимости выносливости) и снижение огня масла от `ashen_wrist_guard` (`0.5×`).
- **Этаж 5 (`src/content/floors/floor05.ts`, `src/core/ai/floor5AI.ts`, `116×88`):** «Орочья Твердыня: Кровавое Плато Вождя» — 10 секторов (`f5_entry_camp` с гномом `shop_f5`/`f5_lore` и спасённым кузнецом на 3 новых рецепта, `f5_outer_palisade`, `f5_blood_sanctum`, `f5_drum_courtyard`, `f5_mid_camp`, `f5_war_bastion` с рычагом обхода, `f5_plateau_gate`, скрытая `f5_secret_chapel` за разорванным знаменем + 2 треснувшими барабанами без утечки стены → 1v1 `orc_echo_bearer` → `balthazar_herald` с бонусом преемственности 4-го этажа и `warlord_instinct`, `f5_blood_plateau` строго 1v1 без обхода, запечатанная `floor6_stairs`); враги `orc_shieldbearer` (фаланга `shield_brace`), `orc_javelineer` (`smoke_cloud` блокирует LOS и снаряды), `orc_blood_shaman` (`war_curse`, `blood_hex`, `plague_pool`), `orc_berserker`, `orc_honor_guard`, **3-стоечный `orc_chief_latran`** (разрушаемая `blood_brazier`, `axe_throw`, `siege_leap`, `blood_pact_bolt`, Кровавая жатва только от незаблокированных ударов; чистая победа → `baltas_earring` в `ring1`, титул `stronghold_breaker`, `warlord_instinct`); активированы `threshold_of_death` (ранние предупреждения о ловушках/засадах) и `discernment` (детальный осмотр врага с уязвимостями); навык `tactical_step` (`50 TU`, срыв `snared`, таргетинг соседней клетки). В `worker/` выставлен **`MAX_ALLOWED_FLOOR=6`**.
- **Уникальные трофеи крыс:** `plague_gland` (яд на оружие, 8 ходов), `chitin_plate` (+1 ЗАЩ, максимум +2), `alpha_fang` (кольцо +1 АТК, +5 HP).
- **Двери и интерактив:** `SHOVE`/`[G]` удалён по итогам плейтеста; работают закрываемые/открываемые двери (`door_iron`, `door_wood` через `[E]`), запертые `door_shortcut` (открываются рычагом `lever_off`), разрушаемые `goblin_barricade`, взрывающиеся `oil_barrel` и обезвреживание ловушек (`DISARM_TRAP` / `[E]` + `trap_disarm`).
- **Босс «Гигантская крыса»:** телеграф разбега по прямой — удар о колонну оглушает (−14 HP, паралич); при `<50% HP` разовый обвал (2 завала + крыса-подкрепление); при `<20% HP` Берсерк (иммунитет к параличу в «Настоящей»). После гибели босса выжившие `boss_add_*` убегают. Окно `off_balance` — `2` хода; активный блок щитом снижает травмы/боль (`blockScale`). Яд на оружии действует и на стрелы игрока; открытые `door_wood`/`door_iron` прозрачны для обзора.
- **Записки павших** (`noteTitle/noteText` у тайлов, 5 штук), маркер места прошлой смерти (`ChroniclesStats.lastDeathPos`).
- **Ловушки:** нажимные плиты со стрелами, `spike_trap`, `poison_vent`, `flame_jet`, `snare_trap`.
- **Диалоги:** Сломанный человек (ветка `rude` → молчать/извиниться → снаряжение; огрызнуться → избиение до 30 HP/80% боли, без снаряжения); Гном (признаёт убитую до испытания крысу, лавка открывается за один клик).
- **Бой без оружия:** анимации удара кулаком/пинка.
- **UX:** клик по дальней изученной клетке — авто-шаг A\* (`findPlayerPath`, стоп при враге/луте/записке/уроне), пунктир пути и луч линии видимости (`traceLineOfSight`) при прицеливании, карточка врага при наведении, сравнение экипировки (`+X/−X`), журнал событий новыми сверху, стартовая памятка `HelpModal`, сердцебиение при HP<28% или боли≥70%, VFX блока/толчка/оглушения.

## 4. Графика, шрифты, звук
- Спрайты/портреты: `raw-assets/` → `tools/pixel-refinery.ts` → `public/assets/`. Тайлы: `tools/generate-tileset.ts`. Герои: `tools/generate-hero-outfits.ts`.
- Рендерер: offscreen-лайтмап (`multiply`) + `screen`-ореолы, частицы, дуги ударов.
- Шрифты (только с полной кириллицей): **`Ruslan Display`** (каменная плита — **строго только** логотип `h1`, `font-weight: 400` без искусственного bold), **`Ponomar`** (один короткий эпиграф, не ниже `18–19px`, без italic) + **`Alegreya Sans`** (пункты меню, кнопки, табы, описания и компактный UI). Никогда не возвращать `Tiny5`/`Press Start 2P`/`Inter`/`Philosopher`/`Cormorant`.
- Звук: процедурный Web Audio (`src/audio/soundEngine.ts`), без внешних файлов.

## 5. Архитектура и инженерные правила
- `src/core/` (включая **`src/core/realtime/`**) — 100% headless, детерминированное ядро (без React/DOM/Canvas; PRNG из `src/core/engine/rng.ts`).
- `src/realtime/controller.ts` — контроллер ПК-ввода (`WASD`, мышь, буферизация, сброс залипаний на `blur`/`visibilitychange`/`pagehide`/паузе).
- `src/content/` — данные этажей, предметов, навыков, монстров, NPC (валидируются Zod, `src/core/schemas.ts`).
- `src/render3d/` (`ThreeRealtimeRenderer.ts`, `gltfLoader.ts`, `stylizedShader.ts`, `stylizedPost.ts`, `textures.ts`, `environment.ts`, `town3d.ts`, `heroRig3d.ts`, `weapons3d.ts`, `enemies3d.ts`, `npcs3d.ts`, `vfx3d.ts`, `hudOverlay2d.ts`, `types.ts`) — основной **3D WebGL2 (`Three.js`)** рендерер 1-го этажа + прозрачный 2D-оверлей проекций; ассеты `public/assets/models/*.glb` (`16` Draco-файлов, `1.7 MB`) + декодеры `public/assets/draco/`; пайплайн оптимизации/риггинга в **`tools/blender/process_ai3d_glbs.py`** и **`tools/blender/rig_boss_rat.py`**.
- `src/render/` (`heroSprite.ts`, `assets.ts`, архивный `realtimeRenderer.ts`, `renderer.ts`), `src/store/` (Zustand + IndexedDB), `src/ui/` (`RealtimeHud.tsx`, HD `Modals.tsx`), `src/audio/`.
- **Резервная копия и ветки:** прошлая классическая пошаговая пиксель-арт версия этажей 1–5 сохранена в **`backup/floors-1-5`** и теге **`v0.5-floors-1-5`** (`bb4e509`); **основная ветка `main`** (автодеплой на GitHub Pages) — реалтайм action-RPG 1-го этажа (`feat/action-arpg-floor1` влита в `main`).
- **CI/деплой и бэкенд:** `.github/workflows/deploy-pages.yml` на push в `main` гоняет `typecheck → validate → test → build` (с `VITE_API_URL` из repo variables) и публикует в `gh-pages`. Онлайн-бэкенд в `worker/` (Cloudflare Worker `labyrinth-of-skills-api` + D1 `labyrinth-of-skills-db` + SQLite Durable Object `ChatRoomDO`); публичный URL — `https://labyrinth-of-skills-api.labyrinth-of-skills.workers.dev`. Пути ассетов — через `import.meta.env.BASE_URL`.
- **Процессы:** тесты без watch (`vitest run`); не убивать процессы по имени, только свои PID; на Windows PowerShell 5.1 — `npm.cmd`, разделитель `;` (не `&&`).
- **Пуш в GitHub:** прямой `git push` на этой машине падает с `schannel: SEC_E_UNTRUSTED_ROOT`; коммит делается локально, а отправка — через GitHub REST API (`gh api`, линейный fast-forward коммит, `force: false`). TLS не отключать, токены не печатать.
- **Генерация изображений:** `image-generator` имеет квоты/лимиты мощностей (бывают HTTP 429 и 503 `UNAVAILABLE`). При ошибке не повторять бесконечно — вернуться к оффлайн-пайплайнам.

## 6. Команды
| Команда | Назначение |
|---|---|
| `npm run dev` | Dev-сервер Vite (`http://127.0.0.1:5173/`) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run validate` | Zod + BFS-достижимость всех ключевых точек |
| `npm test` | `vitest run` |
| `npm run sim` | Симулятор баланса |
| `npm run build` | `tsc --noEmit && vite build` |
| `npm run assets:refine` | Спрайты/портреты из `raw-assets/` |
| `npm run assets:tiles` | Процедурный тайлсет |
| `npm run assets:heroes` | 4 комплекта × 2 пола: спрайты, портреты, маски (`QA_OUT_DIR` опционально) |
| `npm run assets:floor2` | Спрайты и портреты 2-го этажа |
| `npm run assets:floor3` | Спрайты и оружие 3-го этажа |
| `npm run assets:floor4` | Спрайты орков, оружие и тайлы 4-го этажа |
| `npm run assets:floor5` | Спрайты, снаряды, тайлы и портрет 5-го этажа |

Перед коммитом обязательно: `typecheck`, `validate`, `test`, `build`.
