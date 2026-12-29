# Лабиринт Навыков

Пошаговая тактическая dark-medieval pixel-art RPG с архитектурой на **100 вручную выверенных этажей**. Сейчас полностью реализован и проходим расширенный **1-й этаж `112×86`** (36 предметов, 23 навыка, 8 типов монстров, 35 unit-тестов) с общим онлайн-лидербордом и живым чатом на **Cloudflare Workers + D1 + Durable Objects** (с локальным fallback).

**Онлайн-сборка (`main`):** https://kitik82.github.io/labyrinth-of-skills/

> Для ИИ-ассистентов и продолжения разработки с другого компьютера: [`AGENTS.md`](AGENTS.md) → [`docs/AI_HANDOFF.md`](docs/AI_HANDOFF.md) (что сделано и на чём остановились) → [`docs/GDD.md`](docs/GDD.md).

## Быстрый старт

Требуется **Node.js 20+**.

```bash
git clone https://github.com/kitik82/labyrinth-of-skills.git
cd labyrinth-of-skills
npm install
npm run dev
```

## Команды

| Команда | Описание |
|---|---|
| `npm run dev` | Dev-сервер Vite |
| `npm run build` | Проверка типов + продакшн-сборка |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Unit-тесты (`vitest run`) |
| `npm run validate` | Zod-схемы и BFS-связность карты |
| `npm run sim` | Симулятор баланса |
| `npm run assets:refine` | Спрайты и портреты из `raw-assets/` |
| `npm run assets:tiles` | Тайлсет и пропсы |
| `npm run assets:heroes` | Комплекты героя (4 × 2 пола): спрайты, портреты, маски |

*(В Windows PowerShell используйте `npm.cmd`.)*

## Управление
- **WASD / стрелки** — шаг и атака; **клик по дальней клетке** — авто-шаг по кратчайшему пути (останавливается при враге, луте, уроне)
- **`E`** — взаимодействие (NPC, сундуки, записки, закрыть/открыть дверь) • **`B`** — блок • **`G`** — Толчок/Таран щитом
- **`F`** — наблюдение • **`Q`** — смена оружия • **`Пробел`** — пропуск хода • **`1–3`** — активные навыки
- **`I`** рюкзак • **`K`** навыки • **`C`** статус • **`N`** чат • **`L`** лидерборд • **`H`** помощь • **`Esc`** закрыть

## Структура
```text
├── AGENTS.md / CLAUDE.md     # Правила и входная точка для ИИ-агентов
├── docs/                     # GDD.md (дизайн), AI_HANDOFF.md (статус и следующие шаги)
├── raw-assets/               # Исходные спрайты и портреты
├── public/assets/            # Готовые тайлы, спрайты, портреты, ui/title_bg.jpg
├── src/
│   ├── core/                 # Детерминированное ядро (engine, combat, ai, world, narrative: chronicles/leaderboard/onlineApi/shop/community)
│   ├── content/              # Этаж 1, предметы, навыки, монстры, NPC, диалоги
│   ├── render/               # Ассеты, перекраска героя, Canvas-рендерер
│   ├── audio/                # Web Audio
│   ├── store/                # Zustand + IndexedDB + синхронизация с Cloudflare API
│   └── ui/                   # Экраны, HUD, модальные окна
├── worker/                   # Cloudflare Worker + D1 (лидерборд) + SQLite DO (WebSocket-чат)
├── tools/                    # Генераторы ассетов, валидатор, симулятор
└── tests/                    # Vitest
```
