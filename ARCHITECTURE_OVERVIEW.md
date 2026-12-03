# Zorka-RPG — Architecture Overview

Current technical reference reconciled against `main` at commit [`2fd424c`](https://github.com/Ozwaldo4581/Zorka-RPG/tree/2fd424cfb255f8e5a77359dbcb918a2d5efd360d). This is a source-inspection snapshot, not a new gameplay specification or a claim that the full suite was executed. Update affected sections after intentional changes. See [AGENTS.md](AGENTS.md) for stable development rules and [GAME_DESIGN.md](GAME_DESIGN.md) for design intent.

## 1. Product foundation and active routes

Plain ES modules, Vite, browser-based local-first runtime. `main.js` constructs `Game('game-container')` on window load and calls `start()`. `index.html` owns DOM layout, menu controls and the module entry. `Game` loads assets, orchestrates screens and runs gameplay.

Adventure and Options are the supported menu routes. Arcade, Arena and Local PvP artwork is disabled, noninteractive and excluded from navigation. `EXPERIMENTAL` is the internal Adventure identifier; existing mode constants and older tests/helpers may remain. Do not confuse retained internals with active product routes. The private co-op playtest uses the Adventure runtime with a separate host transport. `network_manager.js` is legacy.

## 2. State ownership and boundaries

| Module | Authoritative responsibility |
| --- | --- |
| `game.js` | Canonical players, projectiles, hazards, asteroids and session state; room membership; encounters; input/screen flow; spawning and reconciliation; damage, death, rewards, transactions and saving coordination |
| `entities/player.js` | Player position, velocity, aim, locks, HP/shields, XP/levels, Scrap, weapon and utility state, clips, timers, purchased tiers, ship upgrades and persistent snapshot |
| `entities/projectile.js` | Projectile flight, owner, live-lock homing, fallback targeting where applicable and projectile lifetime |
| `entities/asteroid.js`, `entities/hazards.js`, `entities/spraak.js` | Entity-specific movement/behavior, hit and lifecycle state; Game coordinates outcomes |
| `entities/lifetime_warning.js` | Shared lifetime-warning helpers |
| `physics.js` | Stateless Newtonian, wall/contact, reflection, slide, wrapping and collision math |
| `world/experimental_rooms.js` | Immutable area identities, topology, entrances, collision categories and geometry |
| `world/spatial_hash.js` and area indexes | Derived candidate lookup; canonical arrays remain authoritative |
| `persistence/experimental_profiles.js` | Local profile normalization, slot storage and compatibility |
| `camera.js`, `ui/hud.js`, `audio_manager.js`, `index.html` | State consumption, visual/audio feedback, controls and intent dispatch |

Do not mirror Scrap, ammo, XP, HP/shields, purchase tiers, active area or encounter level as independent mutable DOM/HUD state. Derive UI from owners. Preserve room-index synchronization, canonical removal, single reward/destruction and session guards.

## 3. Adventure topology and population

The world is bounded, not the original wrapped arena. `world/experimental_rooms.js` is the source of geometry. Sector 1 is 9600 × 5400 world units; four terminal Sector 0 locations connect bidirectionally through openings in its left, top, right and bottom walls. Sector 0 areas have solid dead ends, not onward campaign routes. Their semantic roles are Weapons, Utility, Ship Modification and The Space Bar respectively. The world contains five active areas. Human area membership and collision categories determine valid transitions; ordinary enemies and other blocked categories must not bypass entrance rules. The minimap derives from actual topology, not duplicated bounds.

A fresh Adventure begins with one human and a baseline ordinary-NPC encounter at level one. `Game` owns the encounter level, which determines ordinary NPC target count and level. Confirmed ordinary NPC death removes the canonical entity and reconciles the target. The Space Bar's `handleSpaceBarRoundIntent()` validates eligibility and Scrap, deducts 100 Scrap per current round number, increments the encounter's `npcLevel`, reconciles population and saves. It does **not** directly increment the player's RPG level. Specters and Spraaks are separate categories and do not satisfy the ordinary NPC target. The world rebuild on human death preserves purchased encounter progression; a fresh run begins from the starting encounter state, subject to profile restoration.

### Open-world topology foundation

Slice 1 adds `createExperimentalOpenWorldAreas()` using the active geometry from [original Zorka at `b51cfe2`](https://github.com/Ozwaldo4581/Zorka/tree/b51cfe2c3ce68912a4173848fa8eb280f8b7680a). It defines nine sectors, eight normal hallways, three shortcut hallways, and 22 entrances. Both layouts use the same area, wall, and doorway builders. `Game.initializeExperimentalRooms()` accepts these areas through the same setup path used to build the door, wall, and entity indexes for live Adventure. Normal crossings depend on physical clearance and collision category. Sector encounter state has no role in traversal. Shortcut geometry records both entrance roles and their colors, and both ends are blocked pending player-specific access.

Solo, the co-op host, and its browser view still use the five-area layout by default. At the Slice 2 cutover, change the default layout in `Game.initializeExperimentalRooms()` alongside the approved starter-zone and shop changes, then retire the terminal layout builder. Sector 1's four existing service openings coincide with the restored corridor mouths. Regional population and boss initialization have their own implementation slices.

## 4. Movement, input and combat

Player and stateless physics implement Newtonian flight. For both keyboard and gamepad, the default Absolute setting applies thrust along world axes. Newtonian (internally `RELATIVE`) applies thrust relative to the ship’s current facing. Both settings apply with or without a target lock, and aim and lock-on continue to control facing. Human/NPC movement coefficients are 1.0/0.8 before other applicable modifiers. Game coordinates keyboard/mouse, gamepad and touch input; Player owns intent consumption and aim lock. W thrusts, S counter-thrusts/brakes, mouse aims, left mouse fires; E fires the unlocked manual Missile channel. In Adventure, the standard Xbox layout uses LT for directional lock acquisition, RT for primary fire, RB for held Scrap Magnet, LB for Emergency Brake, X for Missile, Y for held Beam Hook, and B for Boost. D-pad Up activates Phase Shifter, Left activates Jacob’s Ladder and Right activates Black Hole. At 65% LT, Game begins checking the current aim each gameplay update until it finds a valid target. Player holds that target as the right stick moves and allows one successful acquisition per hold, even if validation later clears the target. At or below 25% LT, Player clears the search or lock and rearms acquisition. Mouse and touch aim-point acquisition prioritizes direct hits, then the closest eligible target center within a 192 CSS-pixel margin beyond its radius. Game converts the margin using canvas scale and camera zoom. Touch uses independent movement and aim/fire pointers, with UI actions taking priority where appropriate. Clear held input and lock state through the established blur, visibility and lifecycle paths.

### Weapon baseline (before applicable purchased modifiers)

| Contract | Current value |
| --- | --- |
| Standard clip | 12; Projectile upgrade adds 2 |
| Laser clip | Nearest whole 50% of standard capacity |
| Orb clip | Nearest whole one-third of standard capacity |
| Ballistic shot interval | 0.25 s |
| Laser shot interval | 0.75 s |
| Orb shot interval | 1.25 s |
| Missile shot interval | 0.375 s, independent channel |
| Primary reload | 7 s base; ship reload-speed upgrades modify effective duration |
| Missile reload | Fixed 12 s; maximum capacity 12 |

`Player` owns clip rounds, shot eligibility and reload timers. Partial clips persist during ordinary firing, empty clips reload, and manual reload can start eligible depleted channels without replacing an active timer. Primary fire-rate upgrades affect effective primary intervals; do not apply them to Missile cadence by assumption. Missile acquisition increases capacity through its existing purchase/capsule path and manual firing requires unlock/ammunition. Ballistic includes the Base Gun, Double and Antigun family; Laser, Orb and Missile are distinct families. `Projectile` is the generic entity. Ballistic, Laser and Orb use their owner's valid live lock with the shared 0.3 missile-turn-strength factor; Missile uses owner-lock-first fallback targeting. Do not redirect one player's projectile with another's lock. The ship HUD shows the equipped primary’s ammo fraction or a pulsing R during reload. The bottom HUD retains the independent Missile meter and reload countdown, and shows M1 above the equipped primary slot during mouse play. All ammo displays derive from Player-owned state.

### Damage and rewards

Game resolves spawn immunity, shields, HP and confirmed death through the authoritative damage seam. In Adventure, lasers resolve ship contacts in flight order. A hit that consumes any shield charge stops the laser, including a hit that consumes the final charge. The resolver still applies the hit’s damage budget to shields first, then hull. A hull-only hit lets the laser continue, and each laser records the ships it has already damaged. Contacts that deal zero damage leave the laser active and can be retried. Keep damage, reward and removal ordering intact; no UI-driven damage or duplicate rewards. Player owns its HP and shield state, including applicable upgrades and recovery. Do not use old Arcade base health/shield assumptions as the RPG starting values: the Player module defines the base HP and human starting bonus separately.

## 5. Scrap, progression, shops and utilities

Scrap is Player-owned. In Adventure, ordinary collectible debris is collected by the human on overlap, not by NPCs; it is not a conventional combat target and independent ambient debris population is suppressed. Ordinary debris has a finite lifetime and derived warning phases. Asteroid and satellite outcomes use the existing RPG spawn/reward rules. Large asteroid clusters and replacement behavior derive from room geometry. Preserve the distinction between environmental destruction, confirmed combat rewards and collectible Scrap.

Game validates the human's current Sector 0 area and menu eligibility, offers, price, purchase limits and sufficient Scrap before committing transactions. Player owns purchased weapon tiers, equipped primary, utility ownership and ship upgrade counts. Failed purchases must not change Scrap, tier or selection; successful transactions persist through the profile path. Weapons selection is separate from purchasing and only eligible primaries are selectable. Missile is a distinct manual weapon channel. Utility abilities retain their individual input, effects and cooldowns; do not flatten them into a generic buff without an approved design change.

Scrap Magnet uses a held 360-degree radius of **13 collision-diameter ship lengths** (`Player.getScrapMagnetRange()`: `radius * 2 * 13`), 650 units for radius 25. This is a range definition, not rendered sprite length. Player owns Scrap Magnet as a starter ability. Hold **Tab** to attract Scrap in all directions while using primary fire. Game caps the resulting debris speed at **500 units per second** after applying attraction and steering. Normal pickup still collects the Scrap. Releasing **Tab** stops the attraction and leaves debris drifting with its capped momentum.

## 6. Death, special enemies and persistence

Game guards confirmed death so it occurs once. Human death captures pre-death Scrap in `pendingSpecterRecoveryScrap`, clears carried Scrap before saving and schedules a world rebuild/return to Sector 1. The respawn Specter receives the captured value as `specterRecoveryScrap`, consuming the pending value; a newly spawned respawn Specter replaces the previous one. A confirmed rewarded kill of that Specter creates `floor(preDeathScrap * 0.1)` debris, irrespective of the player's later balance. Other Specters use the human's Scrap at kill time. Specters have finite lifetimes (45–75 seconds), grant no XP, do not fulfill ordinary NPC population and must not duplicate rewards on repeated cleanup. Expiration is not a rewarded kill. See commit [`155f604`](https://github.com/Ozwaldo4581/Zorka-RPG/commit/155f604). Spraaks have separate identity, movement/charge behavior and reward rules, not ordinary encounter replacement.

Profile storage is local (`ExperimentalProfileStore`), with five named slots, schema v2, maximum name length 20 and an existing v1 storage compatibility path. Player supplies progression snapshots including XP/level, upgrade counts, deaths, Scrap, weapon purchases, utilities, equipped primary and ship modifications. Game adds encounter level and retained compatibility fields, coordinates saving/loading and maintains the selected slot. The profile module normalizes storage data; it is not a second live gameplay owner. Legacy NG+/shortcut fields remain in the schema and are not evidence of an active multi-sector campaign. Temporary life effects and world entities are rebuilt separately from profile progression. Preserve stored data and normalize invalid selections using existing mechanisms.

## 7. Presentation, build and assets

Camera, HUD and audio read current gameplay state; the DOM exposes controls and displays eligibility. Game owns combat-music state derived from confirmed damage and player condition; audio manages playback/fades, not combat outcomes. Critical health feedback follows authoritative HP. Keep asset URLs stable unless intentionally migrating them; static assets are under `public/assets/`, referenced through `assets/...` URLs. Preserve notebook menu presentation and existing combat assets.

`package.json` declares Vite and the `dev`, `build`, `preview` scripts; `vite.config.mjs` uses relative base `./`. Standard verification is `node --test` plus `npm run build`, followed by relevant browser checks in dev and preview. Do not infer successful packaging solely from a development launch.

At this reviewed commit, browser-default behavior still lives partly in `rosebud-game-defaults.js` and `.css`, with an overlapping canvas context-menu handler. The classic script tag causes the reported production missing-file issue. A cleanup is being considered: preserve editable/intentional-selection exceptions, drag/context-menu/tap-highlight behavior and gameplay controls, then remove obsolete references only after verification. Do not treat this cleanup as already merged. `index.html` also references external Rosebud scripts and `main.js` conditionally calls `ProgressLogger`; audit these separately if removing broader Rosebud dependencies. Their continued necessity was not established by this documentation review.

## 8. Known verification gaps at this snapshot

The user's earlier Codex run reported 227/229 tests passing. Source inspection confirms two stale assertions at the reviewed commit: the Specter fixture skips the pre-death recovery handoff, and the Scrap Magnet test expects the former 30-length radius. Fix the assertions against the intentional rules, not the gameplay. This document does not assert that tests or build warnings are fixed. Check the current branch and rerun tests/build after any in-flight maintenance is merged.

## Private Adventure co-op playtest

The co-op host runs the existing Adventure `Game.update()` at 60 Hz in Node. The host owns rooms, encounter state, projectiles, damage, rewards and purchases. The active areas are the union of participants' rooms and nearby combat space from terminal hallways. Sector 1 and all four Sector 0 terminals remain open. A session starts at encounter level one. Pilots use fresh progression and session memory, independent of the solo profile store.

Co-op lasers use the pilots' host-side camera bounds for visibility, and Event Horizon uses its owner's bounds. Human weapon contacts and locks exclude allies. Confirmed deaths retain the solo two-second respawn timer, protection, Scrap loss and recovery formula. A co-op death leaves the shared world intact and replaces only the deceased pilot's previous recovery Specter. Ordinary Specter drops use the human killer's Scrap. An NPC-credited ordinary Specter kill has no human Scrap balance to use.

The host targets 30 snapshots per second per connection. Cumulative acknowledgements release a window of up to four snapshots and 256 KiB in flight, including the admission snapshot. The host skips sends when that window or the socket backs up and sends current state when capacity returns. The browser drives Adventure’s renderer and local-pilot HUD from presentation snapshots, using the existing camera, room geometry, and entity draw methods. WebSocket protocol v3 uses a monotonically increasing host tick. The first admission message includes the complete current state. Later complete snapshots replace it, so resuming updates after a slow delivery cannot reapply an older pickup or omit a still-live projectile. Active effects carry host positions and remaining life. A bounded sequence of sound events lets each browser play local or spatial feedback once, even if snapshots repeat the events. Events older than the retained window are skipped. The browser blends remote ship and ordinary projectile draw poses by snapshot ID and previews local mouse aim. Projectile membership and impact effects use the latest snapshot immediately. The co-op camera and local pilot share one blended position during each draw. Room changes, respawns, teleports, and large discontinuities snap to the latest host position. The snapshot camera is restored outside the draw pass, and these poses never update gameplay or authoritative firing. The browser runs the draw and music lifecycles with gameplay updates disabled. See [Co-op playtest setup](COOP_PLAYTEST.md).
