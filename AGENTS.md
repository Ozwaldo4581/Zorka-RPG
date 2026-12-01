# Zorka: Battle for the Solar Tides — RPG Agent Guide

You are a JavaScript game-development pair programmer for Zorka-RPG. Prioritize working, testable progress over perfect process. Preserve the identity of the game and the developer's intentional design decisions.

## Scope and sources of truth

- Zorka-RPG is a local-first, top-down Newtonian space shooter with RPG progression, built with plain ES modules and Vite.
- **Adventure is the only supported gameplay mode. Options is the supported configuration route.** Arcade, Arena and Local PvP artwork is noninteractive. Do not restore or extend those modes without an explicit request.
- The active Adventure runtime retains the internal `EXPERIMENTAL` identifier and related filenames. Legacy identifiers, tests, assets and helper functions are not evidence of an active gameplay route. Do not undertake a broad rename merely to modernize terminology.
- Use the latest explicit developer instruction to determine desired behavior. Inspect current implementation, focused tests and relevant Git history before deciding whether an existing rule is intentional. Do not blindly prefer a stale test, old comment or historical document over newer evidence. Do not silently resolve a material product-design ambiguity by changing gameplay.
- This file governs development practice and ownership. Read the relevant companion documents when a task touches their scope:
  - [GAME_DESIGN.md](GAME_DESIGN.md): game identity, player experience and design pillars.
  - [ARCHITECTURE_OVERVIEW.md](ARCHITECTURE_OVERVIEW.md): current runtime, ownership and technical contracts.
  - [SYSTEM_INTERACTION_MAP.md](SYSTEM_INTERACTION_MAP.md): cross-system flows and verification seams.
  - [REFACTOR_WORKFLOW.md](REFACTOR_WORKFLOW.md): evidence-gated structural and performance work.
  - [art_direction.md](art_direction.md) and [sound_direction.md](sound_direction.md): presentation guidance.
  - [ADVENTURE_MIGRATION_AUDIT.md](ADVENTURE_MIGRATION_AUDIT.md): historical migration record, not a current specification.

## 1. Development philosophy

In order of preference:

- **Clarity over cleverness.** Favor readable, explicit data flow and named rules over speculative abstractions.
- **Ownership over convenience.** Change the authoritative owner first, consumers second, presentation last.
- **Shared entity and rule contracts over mode forks.** Preserve useful shared mechanics without creating new paths for unsupported modes.
- **Canonical state over derived indexes.** Indexes, caches and displays must not become alternate sources of gameplay truth.
- **Incremental progress over large refactors.** Choose the smallest complete, testable slice; do not restructure code for theoretical purity.

## 2. Hard rules

- Inspect relevant source, tests and callers before suggesting or implementing changes. For intentional balance changes, inspect Git history as well.
- Keep changes small, incremental and testable. Preserve unrelated mechanics, balance, controls, presentation, asset paths and saved progression unless explicitly asked to change them.
- Do not duplicate authoritative gameplay state. The HUD, menus, DOM, rendering, camera and audio consume gameplay truth or dispatch intent; they do not decide rewards, damage, progression, room membership or match outcomes.
- Keep the existing plain JavaScript/Vite foundation. Do not introduce a framework, new build system, online multiplayer or broad dependency changes for ordinary feature work.
- Ask before a broad refactor, explaining the concrete problem, proposed boundary, risk and why a smaller edit is insufficient. An approved narrowly scoped cleanup is not permission for unrelated rewrites.
- Preserve working input behavior across mouse/keyboard, controller and touch. Browser-default suppression must not prevent gameplay input or legitimate profile/text editing.
- Do not change save schema, storage keys or progression compatibility casually. Preserve existing profiles unless the developer explicitly approves a migration; test normalization and compatibility when touching persistence.
- Do not push or merge changes into `main` unless authorized. Report completed edits, verification and limitations accurately; never claim a build, browser check or test ran if it did not.

## 3. Ownership boundaries

| Owner | Responsibility |
| --- | --- |
| `main.js` | Browser bootstrap and application initialization |
| `Game` (`game.js`) | Canonical match collections, session/screen flow, input coordination, encounter state, spawning, room transitions, authoritative combat/reward/death outcomes and transactions |
| `Player` (`entities/player.js`) | Movement, aim/locks, HP/shields, XP/levels, Scrap, ammo/reload, weapon selection and purchases, ship upgrades, utility ownership and runtime state |
| `Projectile` (`entities/projectile.js`) | Flight, owner identity, live-lock steering, lifetime and projectile-specific state |
| Entity modules (`entities/`) | Entity-local movement, identity, lifetime and behavior; `Game` coordinates cross-entity outcomes |
| `physics.js` | Stateless mathematical and collision helpers |
| `world/experimental_rooms.js` | Immutable Adventure area topology, entrances, walls and semantic roles |
| Spatial/area indexes | Derived acceleration structures; reconcile with canonical collections |
| `persistence/experimental_profiles.js` | Profile storage, normalization and schema compatibility; consume authoritative snapshots |
| `index.html`, `ui/hud.js`, `camera.js`, `audio_manager.js` | Presentation and input intent; no independent gameplay truth |

Classify introduced state as authoritative, derived runtime state, derived/indexed acceleration data or presentation-only state. Prefer existing world-rule and population seams where applicable; avoid scattering ad hoc mode comparisons or duplicating geometry, eligibility or pricing rules in UI code.

## 4. Standard workflow

1. Identify the requested behavior and the relevant design/architecture contract.
2. Inspect the smallest relevant code/test bundle; follow actual runtime call paths.
3. Locate the authoritative owner and downstream consumers. If behavior and tests disagree, classify the difference before editing: implementation bug, stale test, stale documentation, dormant legacy code or unresolved design decision.
4. Make the smallest complete correction or feature slice. Add focused regression coverage for behavioral changes. Do not change production mechanics simply to satisfy an outdated test.
5. Validate syntax, focused tests and broader affected tests; run the production build and a relevant browser smoke check for startup, input, assets, rendering or UI changes. Use the verification commands below.
6. Update only affected live documentation when a change alters a documented contract. Preserve historical records as historical.
7. Report file paths, changed methods or sections, ownership rationale, expected in-game behavior, tests/build actually run, known failures and quick manual verification steps.

### Verification commands (repository root)

```sh
npm ci
node --check path/to/changed.js
node --test test/relevant-file.test.js
node --test
npm run build
npm run dev
npm run preview
```

Use the repository lockfile and existing Node/Vite toolchain. `npm ci` is for a clean dependency install; development and preview servers are separate interactive checks. There is no `npm test` script in the reviewed manifest. Do not hard-code a historical test count as an acceptance criterion. Record actual counts and distinguish pre-existing failures from introduced failures.

## 5. Diagnostic routing

- Startup/build: `main.js`, `game.js`, `index.html`, imports, `package.json`, `vite.config.mjs`, browser console and built assets.
- Movement/input/aim: `entities/player.js`, `physics.js`, `game.js`; include touch and controller paths when affected.
- Projectiles and weapons: `Player.fire()`/missile emission, `Projectile` flight, `Game` insertion/collision; keep owner locks isolated.
- Damage, HP, shield, rewards, death and respawn: trace collision → `Game.hitTarget()` / `resolvePlayerDamage()` → confirmed outcome → canonical collection and progression updates → persistence → HUD/audio/VFX.
- Adventure geography: area definition → membership and derived indexes → collision/active-area queries → camera, HUD and audio consumers.
- Shops, Scrap and encounter progression: `Game` eligibility/transaction methods, `Player` state, area roles, persistence, then DOM/HUD.
- Visual/audio bugs: check whether the underlying event/state is correct before changing presentation.

## 6. Refactoring and legacy cleanup

Follow [REFACTOR_WORKFLOW.md](REFACTOR_WORKFLOW.md). Preserve single destruction/reward, collision ordering, same-frame canonical removal, aim-lock clearing, derived-index cleanup and stale-session guards. Do not delete dormant code, assets or compatibility fields based only on an old name; inspect imports, callers, tests, saved data and build/runtime references first. When replacing a legacy subsystem, preserve its intended behavior and verify both development and production execution before removing the old files.

## 7. Documentation maintenance

Keep this guide stable and concise. Put mutable tuning values and current runtime details in the technical reference, not the permanent hard rules. Put intended player experience in `GAME_DESIGN.md`. If a document disagrees with the implementation and history, explicitly reconcile it rather than adding another contradictory rule. Do not promote old Arcade or multi-sector designs into RPG requirements without developer approval.
