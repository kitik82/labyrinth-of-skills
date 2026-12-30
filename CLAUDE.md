# CLAUDE.md

Read [`AGENTS.md`](AGENTS.md), [`docs/AI_HANDOFF.md`](docs/AI_HANDOFF.md), and [`docs/GDD.md`](docs/GDD.md) before making any changes to this repository. `docs/AI_HANDOFF.md` contains what is done, where we stopped, and the next steps.

Non-negotiable rules (details in `AGENTS.md`):
- No player-facing meta-references (Stoneshard / novel / chapters / demo).
- Never show total skill counts (`X/Y`) or "missed skills" lists (`Упущено:`).
- Hero look = 4 outfits × 2 genders, all sprites face 3/4 right, mask-based recolor only, armor never changes appearance.
- Pure deterministic `src/core/` (no React/DOM/Canvas; PRNG from `src/core/engine/rng.ts`).
- Cyrillic fonts: `Ruslan Display` (`h1` logo only), `Ponomar` (epigraph ≥18–19px), `Alegreya Sans` (all UI).
- Floors 1–4 are live and tested; do NOT plan Floor 5 until the user asks.
- Note `MAX_ALLOWED_FLOOR=5` is updated in `worker/` source (Cloudflare Worker needs redeploy before live leaderboard accepts `maxFloor: 5`).
- Note temporary flag `TEMP_REWIND_ON_DEATH = true` in `src/core/engine/engine.ts` (switch back to `false` to restore strict permadeath when requested).
- Run `typecheck`, `validate`, `test`, `build` before committing; answer the user in Russian.
