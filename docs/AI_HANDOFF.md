# AI Handoff — Текущее состояние, на чём остановились, что дальше

Документ для любого ИИ-ассистента на любом компьютере: прочитав его вместе с [`AGENTS.md`](../AGENTS.md), можно продолжать работу без дополнительных объяснений от пользователя.

## 1. Статус (обновлено 2026-12-31)
**Основная ветка `main` (3D WebGL2 `Three.js` + Draco `.glb` + кастомные Tripo `H2.5` модели, 1-й этаж):**
- **Актуальная версия на `main`:** динамичная **60 FPS 3D WebGL2 реалтайм action-RPG (`Three.js` `0.188.0`, 1-й этаж `112×86`)**, единый режим «Настоящая» (`'true'`), гуашевые 512×512 PBR-текстуры, `stylizedShader.ts` (3-ступенчатая светотень, индиго-тени, Fresnel rim), `stylizedPost.ts` (`RavenswatchInkPass`: контурная тушь + 8-точечный контактный AO без HLSL `X3595`), единый splat-ландшафт без сетки `1×1`, диорамный cutaway домов, **16 Draco `.glb`-моделей (`1 540.8 KB` / `1.5 MB` в `public/assets/models/` + декодеры в `public/assets/draco/`)**, `gltfLoader.ts` (`StylizedGltfBank` + `DRACOLoader` + `AnimationMixer`), исправленный баг сохранения `3×` HP при `rtApplyCoreCommand`, встроенный SVG-favicon и `F3`-оверлей FPS/draw calls/tris/geo/tex/lights.
- **Что именно подключено в 3D (этапы `a560396` → `cc7e4c5` → текущий коммит):**
  1. **6 домов деревни (`src/render3d/town3d.ts`):**
     - `east_tavern` → **`ai_tavern.glb`** (`321.0 KB`, кастомная модель **Tripo Studio `H2.5`**, 1K WebP PBR + Draco, `22 073` грани, `rotY = -Math.PI * 0.5`, шейдер `glb-ai-window-glow-v1` для тёплого свечения окон, cutaway сохранён).
     - `nw_watch` → `house_3.glb`, `sw_bakery` → `house_2.glb`, `se_apothecary` → `house_1.glb`, `sw_guildhall` → `house_1.glb` (`roofTint: 0x3b4d78`), `se_smithy` → `house_blacksmith.glb` (CC0 Quaternius, Draco). На крышах — мировой шейдер скруглённой черепицы вдоль реального ската **`glb-roof-shingles-v2`**; на плоских стенах — процедурный шейдер штукатурки/кладки/древесины/сырости **`glb-facade-painterly-v1`**.
     - Рыночные прилавки и крытая повозка осознанно оставлены процедурными (CC0 `market_stand.glb`/`cart.glb` выглядят беднее и пустыми).
     - Дерево `(19, 79)` у южного края кузницы в `environment.ts` заменено визуально на низкий куст (коллизия и карта не тронуты).
  2. **Герой Искатель (`src/render3d/heroRig3d.ts`):**
     - Для мужского пола (`gender === 'male'`) подключается кастомная **`ai_hero_seeker.glb`** (`360.8 KB`, Tripo `H2.5` → Blender `4.5.10 LTS` децимация `294k → 14.7k` граней, 1K WebP + Draco, скелет `HeroArmature` с детерминированным скинингом и 3 NLA-клипами: **`Idle`, `Run`, `Attack`**). Оружие и щит отслеживают кости **`Hand.R` / `Hand.L`**.
     - Для женского пола (`gender === 'female'`) пока остаётся процедурный риг (до следующей волны генерации).
  3. **Обычные крысы (`src/render3d/enemies3d.ts`):**
     - Все 5 обычных архетипов (`big_rat`, `mature_rat`, `plague_rat`, `armored_rat`, `alpha_rat`) используют скелетную **`rat.glb`** (`267.1 KB`, CC0 Quaternius, **31 кость, 6 анимаций**: `RatArmature|Rat_Idle`, `Rat_Walk`, `Rat_Run`, `Rat_Jump`, `Rat_Attack`, `Rat_Death`) через `SkeletonUtils.clone` + `AnimationMixer`. Поверх скелета сохранены все визуальные отличия архетипов (оттенок меха, глаза на кости `Head`, гнойники чумной, броня+осколки панцирной, гребень вожака). **Пользователь подтвердил: анимации обычных крыс отличные.**
  4. **Босс «Гигантская крыса» (`src/render3d/enemies3d.ts`):**
     - Подключена кастомная скульптурная **`ai_rat_boss.glb`** (`223.7 KB`, Tripo `H2.5`, `16 808` граней, 1K WebP + Draco, шейдер `glb-ai-boss-embers-v1` подсвечивает огненные трещины на боках).
     - **⚠️ ИЗВЕСТНАЯ ПРОБЛЕМА №1 (ПРИОРИТЕТ СЛЕДУЮЩЕЙ СЕССИИ):** `ai_rat_boss.glb` экспортирована **БЕЗ скелета и БЕЗ анимаций** — сейчас крутится только прыжок/наклон/дыхание всего меша целиком (`isBossAiGlb` ветка в `enemies3d.ts`), поэтому **пользователь отметил, что анимация босса выглядит статично и плохо** по сравнению с живыми скелетными обычными крысами (`rat.glb`). Подробный план фикса — в разделе **«4. Следующие шаги»**.
  5. **Оптимизация FPS (Google Chrome D3D11, `NVIDIA GeForce GTX 1060 5GB`, `1280×800`):**
     - Уменьшены сегменты деревьев/камней, радиус `isExposedSolid` `2→1`, дистанция culling врагов/NPC `<=28m`, слияние статических мешей домов, убран `castShadow` с мелких деталей героя (`radius < 0.12`), NPC, жителей, рынка и повозки.
     - Динамика замеров (площадь, `F3` HUD):
       | Этап | FPS (`F3` HUD) | Calls | Tris | Geo | Ошибки / WebGL / 4xx |
       |---|---:|---:|---:|---:|---:|
       | База 3D (`a560396`) | 46–52 (19.2–21.8 ms) | 1 428 | 1 276 464 | 974 | 0 |
       | Пилот `.glb` + тени (`cc7e4c5`) | 60.0 (ср. 57.4) | 884–885 | 833 439 | 699 | 0 (`457/457`) |
       | + 3 AI-модели (текущий) | **60.0 (16.7 ms, ср. 58.0–59.4, p95 16.8 ms)** | **799** *(пещера: 648–729)* | **864 020** | **695** | **0 (`373/373`, `glError: 0`)** |
- **Резервные ветки и теги (на GitHub):**
  - **`backup/arpg-2d-floor1`** / тег **`v0.6-arpg-2d-floor1`** (`f7a1182`) — полный снимок 2D реалтайм-версии до 3D-перехода.
  - **`backup/floors-1-5`** / тег **`v0.5-floors-1-5`** (`bb4e509`) — архив классической пошаговой пиксель-арт версии (этажи 1–5, `91/91` тестов).
- **Инструментарий и пайплайн генерации 3D (для любого ИИ без контекста чата):**
  - **Blender `4.5.10 LTS` portable** (без прав админа; локально стоит в `%LOCALAPPDATA%\Programs\Blender\blender-4.5.10-windows-x64\blender.exe`), скрипт пайплайна закоммичен в **[`tools/blender/process_ai3d_glbs.py`](../tools/blender/process_ai3d_glbs.py)**.
  - **Tripo Studio (`https://studio.tripo3d.ai`, Free план):**
    - `H3.5 New` (`70` кредитов) — **экспорт `.glb` закрыт платной подпиской**, не использовать на Free!
    - **`H2.5`** (`40` кредитов, 4K PBR, `Удалить освещение` ON) — **БЕСПЛАТНЫЙ экспорт `.glb` (до 15 экспортов/мес)**.
    - Состояние аккаунта на `2026-12-31`: **`10` кредитов осталось**, **`12 / 15` бесплатных экспортов `H2.5` осталось** (сброс `200` кредитов в следующем месяце).
    - Авто-риг в Tripo стоит `20` кредитов (не запускали, чтобы хватило на 3 модели; для героя риг сделан бесплатно в Blender).
  - **HuggingFace Spaces (резервный тест):** `microsoft/TRELLIS.2` и `tencent/Hunyuan3D-2.1` (`Gen Textured Shape`) требуют ZeroGPU длительностью `270–360s` (блок без HF PRO); `Hunyuan3D-2.1` `Gen Shape` (только белая геометрия без текстур) работает 2 раза бесплатно без логина.
  - **Экспортный инвентарь `public/assets/models/` (`16` файлов, `1 540.8 KB` всего):**
    - Кастомные AI (Tripo `H2.5` → Blender `1K WebP q82 + Draco lvl 6`): `ai_hero_seeker.glb` (`360.8 KB`, rigged), `ai_tavern.glb` (`321.0 KB`), `ai_rat_boss.glb` (`223.7 KB`, **unrigged — TODO!**).
    - CC0 Quaternius (Draco): `rat.glb` (`267.1 KB`, rigged 31 кость / 6 клипов), `house_1.glb` (`50.9 KB`), `house_2.glb` (`60.0 KB`), `house_3.glb` (`36.0 KB`), `house_4.glb` (`24.9 KB`), `house_inn.glb` (`52.9 KB`), `house_blacksmith.glb` (`62.4 KB`), `market_stand.glb` (`13.2 KB`), `well.glb` (`20.5 KB`), `cart.glb` (`18.8 KB`), `barrel.glb` (`13.4 KB`), `crate.glb` (`6.9 KB`), `chest.glb` (`8.3 KB`). *(Последние 5 и `house_4.glb` / `house_inn.glb` лежат как резерв — `well`/`barrel`/`crate`/`chest` ещё не подключены в `environment.ts`.)*
  - **⚠️ Нюансы исходников:** в `tools/blender/process_ai3d_glbs.py` для `boss` старая проверка `high_z_avg_x` печатала `-0.133` и до и после переворота (обязательно проверить ориентацию головы визуально рендером в Blender с `+X` маркером перед ригом!).
  - **`public/assets/draco/`:** `draco_decoder.js`, `draco_decoder.wasm`, `draco_wasm_wrapper.js` (подключаются `gltfLoader.ts` через `import.meta.env.BASE_URL + 'assets/draco/'`).
- **[`docs/THREEJS_3D_PLAN.md`](THREEJS_3D_PLAN.md)** — исходный архитектурный план выполненного 3D-перехода.

**Проверки на `main`:**
- `typecheck` — **0 ошибок**
- `validate` — **ALL PASSED** (69 предметов, 32 навыка, 33 монстра, 14 титулов, 11 рецептов, 395 декоративных тайлов на 1-м этаже)
- `test` — **101/101 passed** (`tests/realtime.test.ts`: **10/10** + `tests/core.test.ts`: **91/91**)
- `build` — успешно (`vendor-three` `730.00 kB` / `186.56 kB` gzip; `index` `529.05 kB` / `158.30 kB` gzip; Draco wasm эмитятся в `dist/assets/`)
- **Реальный Google Chrome CDP (`1280×800`, GTX 1060)** — **60.0 FPS, 0 ошибок консоли, 0 предупреждений WebGL/HLSL, 0 `404`**.

**Живой Cloudflare-бэкенд (Вариант В — только облако):**
- URL: `https://labyrinth-of-skills-api.labyrinth-of-skills.workers.dev` (`accountId`: `5c7dce8b0976911fb5e593773b7efa12`).
- Worker: `labyrinth-of-skills-api` (**`MAX_ALLOWED_FLOOR=6`** задеплоен и проверен вживую).
- D1: `labyrinth-of-skills-db` (`aa7cd19c-490d-4883-b8de-b09eda14dfa3`, `eeur`, таблицы `leaderboard`, `rate_limits`).
- Durable Object (SQLite): `ChatRoomDO` (`CHAT_ROOM`, WebSocket Hibernation API, до 200 сообщений, антиспам 5 msg / 10s).
- CORS: `https://kitik82.github.io`, `http://localhost:5173`, `http://127.0.0.1:5173`.
- GitHub Pages (`main`): https://kitik82.github.io/labyrinth-of-skills/ (автодеплой из `main` с `VITE_API_URL`).

**Временный режим отката при смерти:**
- В `src/core/engine/engine.ts` активен флаг **`TEMP_REWIND_ON_DEATH = true`**. На экране смерти отображается кнопка **«Откатить время к входу на N-й этаж»**, возвращающая все навыки, характеристики, золото, экипировку и предметы (снимок хранится в IndexedDB `floor_entry_snapshot`). Чтобы вернуть строгий permadeath — переключить флаг в `false`.

## 2. Активная концепция на `main` — Реалтайм 1-й этаж
- **Headless 60 FPS ядро (`src/core/realtime/`):**
  - `types.ts` — типы сущностей, телеграфов (`cone`/`circle`/`line`/`ring`/`ainshar_beam`), снарядов, следов ударов, шлейфов, пулов, ловушек, интерактивов и буферов ввода.
  - `collision.ts` — круговое скольжение вдоль стен (axis-separated), LOS-рейкаст, проверки попадания в конус/линию/кольцо.
  - `ai.ts` — патруль, мягкое разделение стаи, телеграфы и уникальное поведение всех 5 крыс (`big_rat`, `mature_rat`, `plague_rat` плевок кислотой с лужей, `armored_rat` **фронтальный панцирь 120°** с пробитием `ПКМ`, `alpha_rat` вой стаи + двойной выпад) и многофазного **`giant_rat_boss`** (`boss_charge` об колонну → `PILLAR_STUN`, `tail_slam`, `<50% HP` обвал + подкрепления, `<20% HP` Берсерк).
  - `engine.ts` — переиспользует весь мир 1-го этажа (`createNewGame`), диалоги, лавку гнома `(26, 57)`, Сломанного человека, Источник жизни, луч испытания Айнцхара (`Shift`/`F`), коридор стрел `1→5→9→15`, бочки с маслом, рычаги, обезвреживание ловушек удержанием `[E]`, буферизацию ввода **`0.15s`**, отмену замаха в **рывок (`SPACE`)** / **парирование (`SHIFT`)**, `hitstop`, автоподбор лута и финал только на **1-м этаже** (`stairs_down` → `floorCleared = true`).
  - **Единый режим «Настоящая»:** `createRealtimeGame`, `startNewRun`, `continueSavedRun` и `rewindToFloorStart` принудительно используют `'true'`; переключатель «Обычная / Настоящая» полностью удалён из UI.
- **60 FPS рендерер и точный риг оружия (`src/render/realtimeRenderer.ts`, `src/render/heroSprite.ts`):**
  - Точные пиксельно измеренные хваты всех **15 `weapon_*.png`** (вкл. почти вертикальные `staff`/`wand` `-1.28 / -1.32 rad`), прикрепление от плеча (`bodyY - 27*s`) через рукав, согнутый локоть, кожаный наруч и кулак прямо на рукояти; на пьедестале `HeroSpritePreview` масштаб `0.64–0.72×`, хват справа снаружи корпуса с запасом ширины без обрезания.
  - 3-фазные анимации (`anticipation → smear → settle`), анимированная тетива лука с наложенной стрелой, орбитальные искры на посохах, настоящий щит при блоке/парировании, отдельные кулаки/пинок для `unarmed`, постоянные следы крови/копоти (лимит 80), пылевые кольца рывка, затухающие хвосты HP, камера с look-ahead и микро-отдачей, лайтмап `multiply` + `screen`-ореолы, прицел и обсидиановая плашка `[E]` (скрывает имя и `!` NPC).
  - **Аудит и полировка текстур 1-го этажа:** органичное сглаживание краёв травы/тропинки/брусчатки, верное покрытие под фонарями, ветровые доски/угловые балки домиков, чистые углы заборов, мягкие берега пруда Источника жизни, раскрытые створки дверей, тёмный портал пещеры и выровненные контактные тени.
- **Экшен-звук (`src/audio/soundEngine.ts`):** добавлены **15 процедурных SFX** (`dash_whoosh`, `parry_clang`, `combo_1..3`, `heavy_slam`, `boss_charge_warn`, `pillar_crash`, `rat_spit`, `guard_break`, `stamina_low`, `perfect_dodge`, `ainshar_charge`, `hit_crit`, `interact_chime`).
- **Контроллер ввода и HD готическо-обсидиановый UI:**
  - `src/realtime/controller.ts` — layout-independent `e.code`, подавление `contextmenu`, сброс всех клавиш при `blur`/`visibilitychange`/`pagehide`/паузе.
  - `src/styles.css`, `src/ui/RealtimeHud.tsx`, `src/ui/TitleScreen.tsx` — матовое обсидиановое стекло с антикварной латунью, радиальные SVG-кулдауны, хвосты урона на HP/боссе, центровка цифр `HP/MP/ST`, кристаллы рывка, `ЛКМ Меч`/`Лук`/`Посох`/`Кулаки`, `Журнал` над панелью действий (`0` пересечений), шеврон на миникарте и незарезанный заголовок «Стартовая деревня», эпиграф `max-width: 345px` с мягким ореолом.
  - `src/ui/Modals.tsx`, `src/ui/CharacterCreationModal.tsx`, `src/ui/SkillIcon.tsx` — **симметричный Paper-Doll `InventoryModal` (`4×4` + горизонтальный `Пояс` под пьедесталом)**, спрайты в `5×4` сетке с 2-строчными подписями, легенда `Расходн.`, дельты статов даже для пустого слота, сброс выделения при `Надеть`, 2-клик защита `Уничтожить`, читаемый `Alegreya Sans` в `DialogueModal`, `role="dialog"` на `CharacterCreationModal`/`DialogueModal`/`DeathModal`, **портрет `ranger_female` без капюшона** (`128×128 RGBA`).

## 3. Архивная база — Пошаговые этажи 1–5 (`backup/floors-1-5` / `v0.5-floors-1-5`)
*(Ниже — кратко о сохранённой прошлой пошаговой пиксель-арт версии на `bb4e509`; данные этажей 2–5 остаются в репозитории и покрыты `core.test.ts`.)*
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

## 4. Следующие шаги (по порядку приоритета)
1. **🔥 ПРИОРИТЕТ №1 — Скелетный риг и живые анимации босса `ai_rat_boss.glb`:**
   - Сейчас `ai_rat_boss.glb` (223.7 KB) — **статичный меш без костей** (`isBossAiGlb` двигает только весь меш целиком). Обычные крысы (`rat.glb`, 31 кость, 6 клипов) уже выглядят отлично и нравятся пользователю — **босс должен стать не хуже**.
   - **Вариант А (бесплатно прямо сейчас в Blender `4.5.10 LTS`):** импортировать `ai_rat_boss.glb` (или исходный 305k меш при наличии), сначала отрендерить вид сверху/сбоку и убедиться, что морда строго на `+X` (исправить старый баг проверки `high_z_avg_x`), затем построить четвероногий скелет (`Hips`, `Torso`, `Chest`, `Neck`, `Head`, `Jaw`, 4× `Thigh/Shin/Paw`, `Tail1..5`), назначить детерминированные веса с жёстким разделением L/R/Front/Back (как в `build_hero_rigged` в `tools/blender/process_ai3d_glbs.py`), записать 6 NLA-клипов (`Idle`, `Walk`, `Run`, `Charge`/`Jump`, `Attack`, `Death`) и переэкспортировать `1K WebP + Draco` в `public/assets/models/ai_rat_boss.glb`. После чего в `src/render3d/enemies3d.ts` перевести `isBossAiGlb` на `SkeletonUtils.clone` + `AnimationMixer` (с кроссфейдами по `e.state`).
   - **Вариант Б (альтернатива при сбросе кредитов Tripo):** прогнать **Auto-Rig (`20` кредитов, quadruped)** на `tripo_h25_giant_rat_boss.glb`, или временно откатить босса на масштабированный скелетный `rat.glb` с усиленными рогами/трещинами/бронёй (пользователь предпочёл живую анимацию статичной скульптуре!).
2. **Визуальная подгонка уже подключённых AI-моделей:**
   - Проверить в игре поворот `east_tavern` (`ai_tavern.glb`, сейчас `rotY: -Math.PI * 0.5`) и точность хвата оружия/щита в `Hand.R`/`Hand.L` у `ai_hero_seeker.glb` во время `Run` и `Attack` (при необходимости подкрутить локальные оффсеты/углы в `src/render3d/heroRig3d.ts`).
   - Сгладить переход стыка на плечах/локтях у `ai_hero_seeker.glb` в `Attack` (или добавить `Walk`/`Dash`/`Block` клипы).
3. **Следующая волна AI-моделей (после сброса `200` бесплатных кредитов Tripo Studio `H2.5`, по `40` кр./шт.):**
   - Кузница (`house_blacksmith`), пекарня (`house_2`), аптека (`house_1`), женский образ героя (`gender === 'female'`), кастомная базовая крыса (опционально — сейчас `rat.glb` уже хвалят!).
4. **Опционально — подключение резервных CC0 `.glb` пропсов (`well.glb`, `barrel.glb`, `crate.glb`, `chest.glb`)** в `environment.ts` (только если визуально превосходят текущие процедурные модели!) и дальнейшее снижение `draw calls` с `~799` ниже `~400`.
5. **Оптимизация чанка `ui-modals` (`622 kB`)** — ленивый импорт вкладок `Modals.tsx`.
6. **Возврат строгого permadeath**, когда пользователь скажет — переключить `TEMP_REWIND_ON_DEATH = false` в `src/core/engine/engine.ts`.

## 5. Ключевые файлы
- **План 3D-перехода:** `docs/THREEJS_3D_PLAN.md`.
- **3D WebGL2 рендерер (`main`):** `src/render3d/{ThreeRealtimeRenderer,gltfLoader,stylizedShader,stylizedPost,textures,environment,town3d,heroRig3d,weapons3d,enemies3d,npcs3d,vfx3d,hudOverlay2d,types}.ts`.
- **3D-ассеты и пайплайн:** `public/assets/models/*.glb` (`16` Draco-файлов, `1.5 MB`), `public/assets/draco/{draco_decoder.js,draco_decoder.wasm,draco_wasm_wrapper.js}`, **`tools/blender/process_ai3d_glbs.py`**.
- **Реалтайм-ядро (`main`):** `src/core/realtime/{types,collision,ai,engine,index}.ts`, контроллер `src/realtime/controller.ts`.
- **Типы/схемы:** `src/core/types/index.ts`, `src/core/schemas.ts`, `vite.config.ts`, `package.json`.
- **Базовое/пошаговое ядро и общие модули:** `src/core/engine/engine.ts` (`dispatch`, `TEMP_REWIND_ON_DEATH`), `src/core/ai/{ratAI,goblinAI,orcAI,floor5AI}.ts`, `src/core/combat/{anatomy,inventory,stats,statuses}.ts`, `src/core/world/{grid,fov,pathfinding,trajectory}.ts`, `src/core/progression/{leveling,skillEngine,telemetry}.ts`, `src/core/narrative/{chronicles,leaderboard,onlineApi,shop,community}.ts`.
- **Бэкенд:** `worker/{schema.sql,cloudflare.config.ts,README.md,src/index.ts}` (`MAX_ALLOWED_FLOOR=6`).
- **Контент:** `src/content/{items,skills,monsters,npcs,recipes,difficulty,palette,community}.ts`, `src/content/floors/{index,floor01,floor02,floor03,floor04,floor05}.ts`.
- **Архивный 2D-рендер/звук/стор:** `src/render/{assets,heroSprite,enemySprites,townLife,realtimeRenderer,renderer}.ts`, `src/audio/soundEngine.ts`, `src/store/gameStore.ts`.
- **UI:** `src/ui/{TitleScreen,CharacterCreationModal,RealtimeHud,HudPanels,Modals,SkillIcon}.tsx`, `src/App.tsx`, `src/styles.css`.
- **Инструменты:** `tools/{pixel-refinery,generate-tileset,generate-hero-outfits,generate-floor2-sprites,generate-floor3-sprites,generate-floor4-sprites,generate-floor5-sprites,validate-content,simulate-balance}.ts`, `tools/blender/process_ai3d_glbs.py`.
- **Тесты:** `tests/realtime.test.ts` (10 тестов) + `tests/core.test.ts` (91 тест) = **101 тест**.
- **Пуш на GitHub (Windows):** прямой `git push` на этой машине падает с `schannel: SEC_E_UNTRUSTED_ROOT` — отправлять линейным fast-forward через GitHub REST API (`gh api`, `force: false`).
