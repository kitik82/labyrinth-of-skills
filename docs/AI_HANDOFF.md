# AI Handoff — Текущее состояние, на чём остановились, что дальше

Документ для любого ИИ-ассистента на любом компьютере: прочитав его вместе с [`AGENTS.md`](../AGENTS.md), можно продолжать работу без дополнительных объяснений от пользователя.

## 1. Статус
Актуальная `main` включает **1-й, 2-й, 3-й, 4-й и 5-й этажи**, 9-й слот экипировки «Пояс», временный откат времени ко входу на этаж при смерти (`TEMP_REWIND_ON_DEATH = true`), полный аудит/полировку этажей 1–5, а также **Cloudflare Worker (`MAX_ALLOWED_FLOOR=6`) + D1 + Durable Object (`ChatRoomDO`)**.

Проверки:
- `typecheck` — **0 ошибок**
- `validate` — **ALL PASSED** (69 предметов, 32 навыка, 33 монстра, 14 титулов, 11 рецептов; F1: 31 спавн, 12 ориентиров, 9 дверей, 8 крыльев; F2: 22 спавна, 8 ориентиров, 14 дверей; F3: 27 спавнов, 9 ориентиров, 9 дверей; F4: 15 спавнов, 11 ориентиров, 9 дверей; F5: 17 спавнов, 13 ориентиров, 9 обрамлённых дверей, **честная дуэль 1v1 с Вождём Латраном и 0 обходов мимо `door_boss`**, `5 war_drum / 22 smoke_cloud / 40 plague_pool / 1 lever_off`, запечатанная `f5_secret_chapel` с 1 `orc_echo_bearer`, 563 декоративных тайла)
- `test` — **91/91 passed** (`tests/core.test.ts`)
- `sim` — F1 `oil_bomber` 100%; F2 `lakiratas_awakened` (`495 HP / 50 ATK / 10 DEF`) — `NORMAL 6/100 (6%)`, **`TRUE 1/100 (1%)`**; F3 `hobgoblin_squad` 100%, `goblin_lord` — `NORMAL 25/25`, `TRUE 24/25 (96%)`; F4 `orc_squad` — `NORMAL/TRUE 25/25 (100%, 19 х.)`, `orc_warrior_boss` — `NORMAL 23/25 (92%, 44 х.)`, `TRUE` с обычным китом `14/25 (56%, 39 х.)`, `TRUE` апекс `23/25 (92%, 30 х.)`; F5 `f5_squad` — `NORMAL/TRUE 25/25 (100%)`, `echo_duel` — `NORMAL/TRUE 25/25 (18 х.)`, `orc_chief_latran` — **`NORMAL 22/25 (88%, 54 х.)`**, **`TRUE` обычный кит `13/25 (52%, 49 х.)`**, **`TRUE` апекс `25/25 (100%, 23 х.)`**
- `build` — успешно **без предупреждений** (5 JS-чанков, 2.58s)
- Живой браузер-QA (`1440×900` и `390×844`) — **0 ошибок консоли, 0 `404`**, **24/24 новых PNG 5-го этажа HTTP `200`**, 9-слотовая экипировка ровная на десктопе и мобилке.

**Живой Cloudflare-бэкенд (Вариант В — только облако):**
- URL: `https://labyrinth-of-skills-api.labyrinth-of-skills.workers.dev` (`accountId`: `5c7dce8b0976911fb5e593773b7efa12`).
- Worker: `labyrinth-of-skills-api` (**`MAX_ALLOWED_FLOOR=6`** задеплоен и проверен вживую).
- D1: `labyrinth-of-skills-db` (`aa7cd19c-490d-4883-b8de-b09eda14dfa3`, `eeur`, таблицы `leaderboard`, `rate_limits`).
- Durable Object (SQLite): `ChatRoomDO` (`CHAT_ROOM`, WebSocket Hibernation API, до 200 сообщений, антиспам 5 msg / 10s).
- CORS: `https://kitik82.github.io`, `http://localhost:5173`, `http://127.0.0.1:5173`.
- GitHub Pages: https://kitik82.github.io/labyrinth-of-skills/ (автодеплой из `main` с `VITE_API_URL`).

**Временный режим отката при смерти:**
- В `src/core/engine/engine.ts` активен флаг **`TEMP_REWIND_ON_DEATH = true`**. На экране смерти отображается кнопка **«Откатить время к входу на N-й этаж»**, возвращающая все навыки, характеристики, золото, экипировку и предметы (снимок хранится в IndexedDB `floor_entry_snapshot`). Чтобы вернуть строгий permadeath — переключить флаг в `false`.

## 2. Что реализовано по этажам
### Этаж 1 — «Деревня и Крысиные катакомбы» (`112×86`, `src/content/floors/floor01.ts`)
- Стартовая деревня (Сломанный человек с веткой `rude`, манекен, терминал чата, колодец), внешние коридоры и лавка гнома (`lost_king_dwarf` в `(26, 57)` — остаётся в лавке и после босса), восточные кладовые + секретный коридор стрел (плиты 1–4 → `Посох пламени`), длинный коридор + **Источник жизни** (142 тайла травы, 0 песка, Айнцхар в «Настоящей»), сырые норы с фреской Левиненоф, крылья A/B с 4 типами ловушек (`spike_trap`, `poison_vent`, `flame_jet`, `snare_trap`) и плитами `96..99`, 5 видов крыс (`большая`, `матёрая`, `чумная`, `панцирная`, `вожак`), двустворчатая красная дверь → Гигантская крыса (обвал <50% HP, Берсерк <20% HP, штрафы за обгар и отступление из зала) → лестница на 2-й этаж.
- `SHOVE` / `[G]` полностью удалён по итогам плейтеста. Работают закрываемые двери, бочки с маслом, рычаги, обезвреживание ловушек (`DISARM_TRAP` / `[E]` + `trap_disarm`), уничтожение предметов (`DESTROY_ITEM`), 5 записок павших, маркер прошлой смерти (`lastDeathPos`).

### Этаж 2 — «Рудники Охры и Осквернённый склеп» (`116×88`, `src/content/floors/floor02.ts`)
- 8 секторов, 22 спавна, 14 обрамлённых дверей (12 одиночных закрытых обычных + двойная `door_boss`), без призрака Погребённого.
- Тактический ИИ гоблинов (`src/core/ai/goblinAI.ts`): `skirmisher`, `shield`, `spear`, `archer` (`bow_aim`), `drummer` (`horn_call`), босс-дуэт (`goblin_shaman` + `goblin_guard`).
- Пленный Кузнец в `goblin_warrens` + 5 фиксированных рецептов (`src/content/recipes.ts`, `BlacksmithCraftModal`).
- **Алтарь Лакиратаса:** выбор `trial_normal` / `trial_awakened` (`495 HP / 50 ATK / 10 DEF`, `TRUE 1/100 (1%)`), бегство навсегда запечатывает алтарь и оставляет `1 HP`; награда за Пробуждённого — `lakiratas_relic_sword` (`[R]` `crimson_cleave`) и титул `lakiratas_champion`.
- Тайный чертог с рунной последовательностью `21 → 22 → 23` → `Жезл случайных духов` (`[R]` `random_spirit_attack`).

### Этаж 3 — «Бастион Хобгоблинов и Залы Знамени» (`116×88`, `src/content/floors/floor03.ts`)
- 9 секторов: `f3_entry_camp` (гном-торговец), `f3_barbican`, опциональный `f3_trap_gauntlet`, скрытый `f3_secret_armory` (**без визуальных подсказок и без утечки фаски стены**; внутри `citadel_plate_vest`, `warden_talisman`, `calming_tonic ×2`), `f3_barracks` (рычаг обхода в `f3_slag_forge` — без обхода мимо `door_boss`), безопасный привал `f3_mid_camp`, шлаковые кузни `f3_slag_forge` с предбанником жаровен, тронный зал `f3_throne_hall` и запечатанная лестница `floor4_stairs` (засчитывает `4` этаж в лидерборде).
- Враги: скрытный `goblin_assassin` (`assassin_ambush`), `hobgoblin_crusher` (`crusher_slam` 3×3), `goblin_mage` (`arcane_cast`/`rune_blast`) и **3-фазный `goblin_lord`** (`460 HP / 38 ATK / 8 DEF / speedTu: 78`, `bombWardActive: true`, старт строго 1v1; `summonedPhase2` гарантирует `lord_warcry` и призыв 2 убийц из `iron_grate_floor`; на `≤30% HP` ярость `speedFactor: 0.80` и `lord_execution`). Награда за чистую победу: `goblin_lord_glaive`, титул `king_slayer` (`+1 АТК`, `+10 HP`, `+15%` урона по боссам) и зелья характеристик.
- Тактические объекты: разрушаемые `war_banner` (`+3` урона врагам рядом) и `dread_totem` (DC 56 / `+8%` усталости разума раз в 3 хода) — `30 HP`, ломаются ударом/стрелами/огнём/маслом (без двойного удара бомбой), при разрушении удаляют свой `MapLight`, дают `off_balance` врагам в радиусе 5 и `-10%` усталости.
- Pass 2 телеграфы для всех 4 атак 3-го этажа, `forge`/`banner` ореолы, hover-карточки пропсов, цвета миникарты, секторальные эмбиенты.

### Этаж 4 — «Пепельные Чертоги Орков» (`116×88`, `src/content/floors/floor04.ts`, `src/core/ai/orcAI.ts`)
- 10 секторов: `f4_entry_camp` (гном с репликами `shop_f4`/`f4_lore` и спасённый кузнец + наковальня с 3 орочьими рецептами), `f4_ash_gallery`, `f4_balthazar_arena` (обнаружение `+1 ИНТ / +2 MP` + 3-волновое испытание Бальтазара → `fighting_spirit_belt`; в «Настоящей» Клятва без зелий → титул `balthazar_chosen`), `f4_guard_hall` (рычаг срезки → `f4_warlord_gate`), `f4_ember_hearth`, `f4_mid_camp`, `f4_warlord_gate`, скрытая `f4_secret_sanctum` (открывается после зажжения 3 потухших очагов — без визуальной утечки `secret_wall` до решения; внутри `heavy_greatsword` с `[R]` `heavy_sweep` и `+3 АТК` двуручного хвата + стела `+1 СИЛ / +1 ЛОВ`), `f4_boss_arena` (честная 1v1 дуэль без обхода) и запечатанная `floor5_stairs` (`maxFloor: 5`).
- Враги: `orc_swordsman`, `orc_spearman` (`hopCooldown=4`), `orc_brawler` (захват оружия → `disarmed` + костолом), `orc_elite` (широкий замах + пепельный топот) и **3-фазный `orc_warrior_boss`** (`640 HP / 44 ATK / 10 DEF`, `bombWardActive: true`, Фаза II угли/пепел/навершие, Фаза III Берсерк с иммунитетом к параличу в «Настоящей»; чистая победа → `ashen_wrist_guard` `-50%` огня/углей и титул `ash_conqueror`).
- Механики: **9-й слот экипировки `belt`** (универсальный `+АТК` для обоих режимов, не дублируется Айраком), `orc_guard` (+8 ЗАЩ, -50% урона, рипост) и слом стойки через `mighty_strike` / `heavy_sweep` / `heavy_greatsword` / `unarmed_grit`; `choking_ash` (пассивная `breathless` режет расход вдвое, активная даёт 100% иммунитет); `ember_bed` (отбрасывание с `fireSource: 'trap'` без штрафа наград босса); `ashen_salve` (`curesBurn`); фикс `counter`, `-35%` выносливости у `sustained_combat` и `0.5×` урона от огня масла с `ashen_wrist_guard`; 16 новых PNG (`tools/generate-floor4-sprites.ts`).

### Этаж 5 — «Орочья Твердыня: Кровавое Плато Вождя» (`116×88`, `src/content/floors/floor05.ts`, `src/core/ai/floor5AI.ts`)
- 10 секторов: `f5_entry_camp` (гном `shop_f5`/`f5_lore`, спасённый кузнец и наковальня с 3 новыми рецептами), `f5_outer_palisade`, `f5_blood_sanctum`, `f5_drum_courtyard`, `f5_mid_camp`, `f5_war_bastion` (рычаг обхода → `door_shortcut`), `f5_plateau_gate`, скрытая `f5_secret_chapel` (открывается после чтения разорванного знамени + разрушения 2 треснувших барабанов; стена без подсказок и утечек → 1v1 `orc_echo_bearer` `560 HP / 46 ATK / 12 DEF` → `balthazar_herald` с наградой преемственности 4-го этажа и `warlord_instinct`), `f5_blood_plateau` (строго 1v1 без обхода и без выталкивания за `door_boss`) и запечатанная `floor6_stairs` (`maxFloor: 6`).
- Враги: `orc_shieldbearer` (фаланга `shield_brace` с очисткой при смерти), `orc_javelineer` (`smoke_cloud` режет LOS и останавливает летящие снаряды), `orc_blood_shaman` (`war_curse`, `blood_hex`, `plague_pool` не затирает записки), `orc_berserker` (кровавое безумие, self-bleed до `>=1 HP`), `orc_honor_guard`, **3-стоечный `orc_chief_latran`** (разрушаемая `blood_brazier`, `axe_throw`, однотайловый `siege_leap`, `blood_pact_bolt`, Кровавая жатва только от незаблокированных ударов — `+8 HP` Обычная / `+10 HP` Настоящая; чистая победа → `baltas_earring` в `ring1`, титул `stronghold_breaker`, `warlord_instinct`).
- Системы и аудит: активированы **`threshold_of_death`** (ранние предупреждения о ловушках/засадах) и **`discernment`** (подробный осмотр врага с уязвимостями); новый навык **`tactical_step`** (`50 TU`, срыв `snared`, таргетинг, запрет пересечения запечатанной лестницы); `bomb`/масло/`fireball` бьют по `war_drum` и `blood_brazier`; `StatusModal` и `renderEquipDelta` показывают `СОПР. МАГ`; `shield_brace` виден на canvas; исправлен `mighty_strike` на орках 5-го этажа и `endurance`/`threshold_of_death` против Кровавой жатвы. 24 новых PNG (`tools/generate-floor5-sprites.ts`, включая 128×128 портрет `portrait_balthazar_herald.png`).

## 3. Полировка, UI, звук и последние чистки
- **UI/UX:** безрамочное главное меню (`TitleScreen.tsx`, `title_bg.jpg`, SVG-линейка, шаг 2 `NewRunModal`); шрифты `Ruslan Display` (`h1` только) + `Ponomar` (эпиграф) + `Alegreya Sans` (UI). Глобальный `Escape` работает и на экране заголовка; блокировки хоткеев поверх диалогов/ковки/победы; сдвиг hover-карточки врага под HP босса; `[Q]` с `ellipsis`; одноколоночные адаптивные сетки модалок на мобилке (`390×844`), скролл в `DialogueModal`/`DeathModal`; расширенные тач-кнопки (`[R]`, лук, `Отдых`, `[Q]`, `Ждать`, `B`, `F`, `I`, `K`).
- **Рендер/звук/навыки:** `isMonsterHiddenFromPlayer` устраняет утечки скрытых ассасинов в hover/A\*/авто-шаге/Pass 2/HP-баре; визуалы `lakiratas_relic_sword`, `mine_shield`, `goblin_buckler` и оружия 2–3 этажей в превью; `ainshar_flash`; звуки `deflect`/`eat`; 4 SVG-иконки (`trap_disarm`, `dungeon_hearing`, `dark_adaptation`, `unarmed_grit`).
- **Механики ядра:** `finalizeStoreTurn` общий для `sendCommand` и `shootBow`; очистка `game`/`floorEntrySnapshot` в `returnToTitle`; `rage_potion` (`+4 АТК`, `+35%` боли); тики кровотечения монстров и горения игрока; `shield_brace` (`+4 ЗАЩ`); пропуск хода при `paralysis`; штраф обзора в темноте; 3×3 AoE `fire_bomb` без масла + проверка дальности/LOS/FOV; `giveItemOrDrop` при полном рюкзаке; `computeItemSellPrice` единый для `ShopModal` и `SHOP_SELL`; `Iyrak` считает активное оружие; `syncStaffSkill` синхронизирует все 3 оружейных навыка.
- **Чистка структуры:** удалены устаревший `docs/FLOOR02_PLAN.md`, 7 неиспользуемых PNG тайлов (`*_cap.png`, `house_wall_face.png`, `house_roof_ridge.png`) и 2 неиспользуемых flash-спрайта (`broken_man_flash.png`, `dwarf_king_flash.png`); убраны захардкоженные локальные пути из `tools/generate-hero-outfits.ts` (теперь через `QA_OUT_DIR`); обновлены `package.json`, `README.md`, `CLAUDE.md`, `AGENTS.md`, `docs/GDD.md`.

## 4. Следующие шаги (по согласованию с пользователем)
1. **Тестирование этажей 1–5 на GitHub Pages** (`https://kitik82.github.io/labyrinth-of-skills/`), в том числе с временным откатом `TEMP_REWIND_ON_DEATH = true`.
2. Когда пользователь скажет — **вернуть строгий permadeath** (`TEMP_REWIND_ON_DEATH = false`).
3. **Планирование 6-го этажа** — только по запросу пользователя (сейчас `floor6_stairs` запечатан).

## 5. Ключевые файлы
- Типы/схемы: `src/core/types/index.ts`, `src/core/schemas.ts`, `vite.config.ts`, `package.json`.
- Ядро: `src/core/engine/engine.ts` (`dispatch`, `TEMP_REWIND_ON_DEATH`, бой, ловушки, знамёна/тотемы/барабаны/жаровня, дым/чума, пепел/угли, испытания Бальтазара, бочки, баррикады, рычаги, двери), `src/core/ai/{ratAI,goblinAI,orcAI,floor5AI}.ts`, `src/core/combat/{anatomy,inventory,stats,statuses}.ts`, `src/core/world/{grid,fov,pathfinding,trajectory}.ts`, `src/core/progression/{leveling,skillEngine,telemetry}.ts`, `src/core/narrative/{chronicles,leaderboard,onlineApi,shop,community}.ts`.
- Бэкенд: `worker/{schema.sql,cloudflare.config.ts,README.md,src/index.ts}` (`MAX_ALLOWED_FLOOR=6`).
- Контент: `src/content/{items,skills,monsters,npcs,recipes,difficulty,palette,community}.ts`, `src/content/floors/{index,floor01,floor02,floor03,floor04,floor05}.ts`.
- Рендер/звук/стор: `src/render/{assets,heroSprite,renderer}.ts`, `src/audio/soundEngine.ts`, `src/store/gameStore.ts`.
- UI: `src/ui/{TitleScreen,CharacterCreationModal,HudPanels,Modals,SkillIcon}.tsx`, `src/App.tsx`, `src/styles.css`.
- Инструменты: `tools/{pixel-refinery,generate-tileset,generate-hero-outfits,generate-floor2-sprites,generate-floor3-sprites,generate-floor4-sprites,generate-floor5-sprites,validate-content,simulate-balance}.ts`.
- Тесты: `tests/core.test.ts` (91 тест).
