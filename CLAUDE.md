# CLAUDE.md

Read [`AGENTS.md`](AGENTS.md), [`docs/AI_HANDOFF.md`](docs/AI_HANDOFF.md), and [`docs/GDD.md`](docs/GDD.md) before making any changes to this repository. `docs/AI_HANDOFF.md` contains what is done, where we stopped, and the next steps.

Non-negotiable rules (details in `AGENTS.md`):
- **`main` (active primary branch)** uses the **Ravenswatch-style real-time action concept** for **Floor 1 ONLY** in **single mode «Настоящая» (`'true'`)** (`src/core/realtime/`, `src/render/realtimeRenderer.ts`, `src/realtime/controller.ts`, `src/ui/RealtimeHud.tsx`). The previous classic turn-based pixel-art Floors 1–5 version is preserved on **`backup/floors-1-5`** and tag **`v0.5-floors-1-5`** (`bb4e509`).
- No player-facing meta-references (Stoneshard / novel / chapters / demo / Ravenswatch / «Обычная»).
- Never show total skill counts (`X/Y`) or "missed skills" lists (`Упущено:`).
- Hero look = 4 outfits × 2 genders, sprites face 3/4 right (flipped cleanly left when aiming left in real-time), mask-based recolor only, armor never changes appearance; `ranger_female` portrait is unhooded matching her sprite.
- All 15 `weapon_*.png` grips are pixel-measured and anchored with an articulated sleeve/bracer/fist arm rig (zero floating weapons) — preserve exact grip coords in `realtimeRenderer.ts` and `heroSprite.ts`.
- Pure deterministic `src/core/` (including `src/core/realtime/` — no React/DOM/Canvas; PRNG from `src/core/engine/rng.ts`).
- Cyrillic fonts: `Ruslan Display` (`h1` logo only, `font-weight: 400`), `Ponomar` (epigraph ≥18–19px), `Alegreya Sans` (all UI, HUD, dialogues, modals).
- UI style on `main`: smooth HD dark-obsidian glass + antique-brass bevels + symmetrical 4×4 Paper-Doll inventory (`belt` horizontal below pedestal).
- `MAX_ALLOWED_FLOOR=6` is configured in `worker/` and deployed on Cloudflare Workers.
- Note temporary flag `TEMP_REWIND_ON_DEATH = true` in `src/core/engine/engine.ts` (switch back to `false` to restore strict permadeath when requested).
- Run `typecheck`, `validate`, `test` (100/100: 9 realtime + 91 core), `build` before committing; answer the user in Russian.
