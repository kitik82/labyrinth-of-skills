# CLAUDE.md

Read [`AGENTS.md`](AGENTS.md), [`docs/AI_HANDOFF.md`](docs/AI_HANDOFF.md), and [`docs/GDD.md`](docs/GDD.md) before making any changes to this repository. `docs/AI_HANDOFF.md` contains what is done, where we stopped, and the next steps.

Non-negotiable rules (details in `AGENTS.md`):
- **`main` (active primary branch)** uses the **3D WebGL2 real-time action-RPG (`Three.js` `0.188.0`)** renderer (`src/render3d/`, `src/core/realtime/`, `src/realtime/controller.ts`, `src/ui/RealtimeHud.tsx`) with Draco `.glb` models (`public/assets/models/`, `tools/blender/process_ai3d_glbs.py`, `tools/blender/rig_boss_rat.py`) for **Floor 1 ONLY** in **single mode «Настоящая» (`'true'`)**. The 2D real-time snapshot is on `backup/arpg-2d-floor1` (`v0.6-arpg-2d-floor1`), and the classic turn-based pixel-art Floors 1–5 version is on **`backup/floors-1-5`** / **`v0.5-floors-1-5`** (`bb4e509`).
- Both regular rats (`rat.glb`, 31 bones, 6 clips) and the Giant Rat Boss (`ai_rat_boss.glb`, 22 bones, KD-tree seam-locked weights, 6 clips `Boss_Idle/Walk/Run/Charge/Attack/Death`, native `+X` facing) now use skeletal `AnimationMixer` playback via `SkeletonUtils.clone`. See `docs/AI_HANDOFF.md` for full Blender/Tripo details and next steps.
- No player-facing meta-references (Stoneshard / novel / chapters / demo / Ravenswatch / «Обычная»).
- Never show total skill counts (`X/Y`) or "missed skills" lists (`Упущено:`).
- Hero look = 4 outfits × 2 genders, sprites face 3/4 right (flipped cleanly left when aiming left in real-time), mask-based recolor only, armor never changes appearance; `ranger_female` portrait is unhooded matching her sprite.
- All 15 `weapon_*.png` grips are pixel-measured and anchored with an articulated sleeve/bracer/fist arm rig (zero floating weapons) — preserve exact grip coords in `realtimeRenderer.ts` and `heroSprite.ts`.
- Pure deterministic `src/core/` (including `src/core/realtime/` — no React/DOM/Canvas; PRNG from `src/core/engine/rng.ts`).
- Cyrillic fonts: `Ruslan Display` (`h1` logo only, `font-weight: 400`), `Ponomar` (epigraph ≥18–19px), `Alegreya Sans` (all UI, HUD, dialogues, modals).
- UI style on `main`: smooth HD dark-obsidian glass + antique-brass bevels + symmetrical 4×4 Paper-Doll inventory (`belt` horizontal below pedestal).
- `MAX_ALLOWED_FLOOR=6` is configured in `worker/` and deployed on Cloudflare Workers.
- Note temporary flag `TEMP_REWIND_ON_DEATH = true` in `src/core/engine/engine.ts` (switch back to `false` to restore strict permadeath when requested).
- Run `typecheck`, `validate`, `test` (101/101: 10 realtime + 91 core), `build` before committing; answer the user in Russian.
