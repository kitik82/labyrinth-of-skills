# CLAUDE.md

Read [`AGENTS.md`](AGENTS.md), [`docs/AI_HANDOFF.md`](docs/AI_HANDOFF.md), and [`docs/GDD.md`](docs/GDD.md) before making any changes to this repository. `docs/AI_HANDOFF.md` contains what is done, where we stopped, and the next steps.

Non-negotiable rules (details in `AGENTS.md`): no player-facing meta-references (Stoneshard / novel / chapters / demo); never show total skill counts or "missed skills" lists; hero look = 4 outfits × 2 genders, all sprites face 3/4 right, mask-based recolor only, armor never changes appearance; pure deterministic `src/core/`; Cyrillic fonts `Ruslan Display` (`h1` logo only) + `Ponomar` (epigraph ≥19px) + `Alegreya Sans` (all UI); work only on Floor 1 until the user says otherwise; run `typecheck`, `validate`, `test`, `build` before committing; answer the user in Russian.
