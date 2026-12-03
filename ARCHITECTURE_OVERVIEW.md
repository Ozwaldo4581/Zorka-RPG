# Zorka-RPG — Architecture Overview

Technical reference for the completed Open World Integration branch. See [AGENTS.md](AGENTS.md) for development rules, [GAME_DESIGN.md](GAME_DESIGN.md) for gameplay intent, and [Open World Acceptance](OPEN_WORLD_ACCEPTANCE.md) for verification evidence.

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

The bounded world uses the active geometry from [original Zorka at `b51cfe2`](https://github.com/Ozwaldo4581/Zorka/tree/b51cfe2c3ce68912a4173848fa8eb280f8b7680a). It contains nine 9600 × 5400 sectors, eight normal hallways, three shortcut hallways, and 22 entrances. Solo, the co-op host, and its browser view use the same factory in `world/experimental_rooms.js`. Room indexes and the minimap derive from those areas. Normal crossings depend on physical clearance and collision category.

`Player.unlockedShortcutIds` owns shortcut access. Game evaluates a living pilot's position in the opposite sector after swept collision, using the original 80-unit approach margin on top of the normal doorway margin. The ends use the same immutable geometry for everyone. Both ends show the route’s original colored barrier until that pilot approaches from the far sector. Once open, both ends admit the ship and participate in the regular adjacent-area rules. NPC, projectile and hazard restrictions still apply. Phase Shifter continues to pass ordinary walls and is blocked by a closed shortcut's perimeter. The world view and minimap use the receiving pilot's access.

The starter sector has the existing top-right and bottom-left asteroid orbits and satellites. Sector definitions set ordinary NPC counts and levels. Sectors 2–8 hold 3, 5, 7, 9, 11, 13, and 15 ordinary ships at their sector levels. Sectors 1 and 9 have zero ordinary ships. Sectors 1–8 use the existing RPG density options and asteroid lifecycle. When a wide orbit cannot clear cover, Game places a smaller orbit in that field. Each large asteroid spawn and confirmed destruction independently rolls a 33% chance of a Spraak at that asteroid's sector level.

Game removes a confirmed ordinary death from the canonical collection and area index, then schedules one replacement in that sector after 30 seconds on a monotonic clock. It checks due deadlines independently of active-area physics. A due replacement waits if a safe spawn is temporarily unavailable. Admission and sector entry do not refill populations. Spraaks, Specters, and encounter NPCs do not occupy ordinary slots.

Sector 9 uses the original centered `BSG5.png` artwork, cover, and seven anchors. Each defender is a fixed-position RPG NPC with aggression 1, level 20, and the original 29-capsule loadout budget (level 20 plus sector 9). Standard level-20 NPC initialization still budgets 17. Shared RPG damage, AI, and reward paths resolve the fight. The confirmed final defender death removes the last canonical entity, sends local feedback, and schedules one five-minute world deadline. World maintenance restores all seven together, including with no co-op connections. If a live ship overlaps an anchor when due, the formation restores as soon as the anchor is clear. The original deadline stays due. Sector-aware snapshots carry the ordinary ship, projectile, effect, and reference records plus a defender flag and sector-scoped defeat feedback.

## 4. Movement, input and combat

Player and stateless physics implement Newtonian flight. For both keyboard and gamepad, the default Absolute setting applies thrust along world axes. Newtonian (internally `RELATIVE`) applies thrust relative to the ship’s current facing. Both settings apply with or without a target lock. A valid lock controls ship facing. Manual aim controls facing when unlocked. Human/NPC movement coefficients are 1.0/0.8 before other applicable modifiers. Game coordinates keyboard/mouse, gamepad and touch input and owns target eligibility. Player uses the validated target and the world’s displacement rules to resolve rotation before thrust and weapon emission. It keeps its last facing within two world units of the target. Adventure refreshes locked facing after movement, contacts and area updates. W thrusts, S counter-thrusts/brakes, mouse aims, left mouse fires; E fires the unlocked manual Missile channel. In Adventure, the standard Xbox layout uses LT for directional lock acquisition, RT for primary fire, RB for held Scrap Magnet, LB for Emergency Brake, X for Missile, Y for held Beam Hook, and B for Boost. D-pad Up activates Phase Shifter, Left activates Jacob’s Ladder and Right activates Black Hole. At 65% LT, Game begins checking the current aim each gameplay update until it finds a valid target. Player holds that target as the right stick moves and allows one successful acquisition per hold, even if validation later clears the target. At or below 25% LT, Player clears the search or lock and rearms acquisition. Mouse and touch aim-point acquisition prioritizes direct hits, then the closest eligible target center within a 192 CSS-pixel margin beyond its radius. Game converts the margin using canvas scale and camera zoom. Touch uses independent movement and aim/fire pointers, with UI actions taking priority where appropriate. Clear held input and lock state through the established blur, visibility and lifecycle paths.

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

The shop is a circle of radius 450 at (2400, 1350) in Sector 1. It uses a cyan world marker and a square on the minimap. Use **Space**, controller **A**, or **Open Shop** in range. Both modes use the Adventure shop overlay with Weapons, Utilities, and Ship Modifications tabs. It closes when the pilot leaves range or dies. The shopper's flight and utility input is suppressed while world updates, momentum, and damage continue.

Game validates the pilot's position, available Scrap, and offer eligibility at transaction time. Co-op advertises range from the host and submits an intention to buy or equip. The browser renders eligibility from the latest Player snapshot and the shared rules. Only the host commits co-op transactions. Weapons selection is free and requires ownership for purchased primaries. Missile remains an independent weapon channel. Player owns tiers, equipment, utilities, and modifications.

Scrap Magnet uses a held 360-degree radius of **13 collision-diameter ship lengths** (`Player.getScrapMagnetRange()`: `radius * 2 * 13`), 650 units for radius 25. This is a range definition, not rendered sprite length. Player owns Scrap Magnet as a starter ability. Hold **Tab** to attract Scrap in all directions while using primary fire. Game caps the resulting debris speed at **500 units per second** after applying attraction and steering. Normal pickup still collects the Scrap. Releasing **Tab** stops the attraction and leaves debris drifting with its capped momentum.

## 6. Death, special enemies and persistence

Game guards confirmed death so it occurs once. Human death captures pre-death Scrap in `pendingSpecterRecoveryScrap`, clears carried Scrap before saving, and starts the personal two-second respawn. Both modes retain the current world, including its entities and pending replacements. Respawn restores the pilot at (4800, 2700) in Sector 1 and applies the existing materialization and spawn protection. The respawn Specter receives the captured value as `specterRecoveryScrap`, consuming the pending value; a newly spawned respawn Specter replaces the previous one. A confirmed rewarded kill of that Specter creates `floor(preDeathScrap * 0.1)` debris, irrespective of the player's later balance. Other Specters use the human's Scrap at kill time. Specters have finite lifetimes (45–75 seconds), grant no XP, do not fulfill ordinary NPC population and must not duplicate rewards on repeated cleanup. Expiration is not a rewarded kill. See commit [`155f604`](https://github.com/Ozwaldo4581/Zorka-RPG/commit/155f604). Spraaks have separate identity, movement/charge behavior and reward rules, not ordinary encounter replacement.

Profile storage is local (`ExperimentalProfileStore`), with five named slots, schema v2, maximum name length 20 and an existing v1 storage compatibility path. Player supplies progression snapshots including XP/level, upgrade counts, deaths, Scrap, weapon purchases, utilities, equipped primary, ship modifications and shortcut IDs. Game saves a confirmed shortcut unlock to the selected slot immediately. Missing shortcut lists load as empty and stored IDs are filtered to the three known routes and deduplicated. Legacy encounter levels and the NG+ field remain readable. Personal respawn resets temporary life effects while retaining purchased equipment and shortcut access. World entities are created at match startup.

## 7. Presentation, build and assets

Camera, HUD and audio read current gameplay state; the DOM exposes controls and displays eligibility. Game owns combat-music state derived from confirmed damage and player condition; audio manages playback/fades, not combat outcomes. Critical health feedback follows authoritative HP. Keep asset URLs stable unless intentionally migrating them; static assets are under `public/assets/`, referenced through `assets/...` URLs. Preserve notebook menu presentation and existing combat assets.

`package.json` declares Vite and the `dev`, `build`, `preview` scripts; `vite.config.mjs` uses relative base `./`. Standard verification is `node --test` plus `npm run build`, followed by relevant browser checks in dev and preview. Do not infer successful packaging solely from a development launch.

Game surfaces handle browser-default interactions while editable elements retain native behavior. The production startup test covers the context-menu boundary. External Rosebud scripts and optional `ProgressLogger` calls remain checkout dependencies for a separate maintenance review.

## 8. Release verification

The milestone verification records automated tests, production Chromium, and sustained loopback WebSockets with simulated latency and jitter. Physical devices and an internet-tunnel playtest are separate coverage. [Open World Acceptance](OPEN_WORLD_ACCEPTANCE.md)

## Private Adventure co-op playtest

The co-op host runs the existing Adventure `Game.update()` at 60 Hz in Node. The host owns rooms, encounter state, projectiles, damage, rewards and purchases. The active areas are the union of living pilots' rooms and relevant neighbors at open hallway entrances. A pilot joining after all seats expire enters the existing host world. Pilots use fresh progression and session memory, independent of the solo profile store.

Co-op lasers use the pilots' host-side camera bounds for visibility, and Event Horizon uses its owner's bounds. Human weapon contacts and locks exclude allies. Confirmed deaths retain the solo two-second respawn timer, protection, Scrap loss and recovery formula. A co-op death leaves the shared world intact and replaces only the deceased pilot's previous recovery Specter. Ordinary Specter drops use the human killer's Scrap. An NPC-credited ordinary Specter kill has no human Scrap balance to use.

The host targets 30 snapshots per second per connection. Cumulative acknowledgements release a window of up to four snapshots and 256 KiB in flight, including the admission snapshot. The host skips sends when that window or the socket backs up and sends current state when capacity returns. The browser drives Adventure’s renderer and local-pilot HUD from presentation snapshots, using the existing camera, room geometry, and entity draw methods. WebSocket protocol v7 uses a monotonically increasing host tick. The host may send a losslessly packed representation for larger frames. The browser decodes that representation before applying its normal presentation snapshot. The host includes the receiving pilot’s shortcut IDs once per snapshot and sends shortcut feedback only to that pilot. The existing seat credential resumes the same Player and their access. Every frame replaces the recipient's relevant areas, including the adjacent area on approach to a normal entrance or a shortcut the recipient has opened. The client removes entities and index entries that leave its view. Entity IDs remain stable across exits and returns. Off-area or expired owners and other referenced objects are sent only as small reference records and stay outside rendered collections. The transport keeps its 128 KiB per-frame limit. Slow connections receive the latest relevant state when capacity returns. Active effects carry host positions and remaining life. Sound events are filtered to relevant areas or personal combat involvement. Cumulative acknowledgements tell the host which event cursor each browser already processed. Events beyond that cursor can repeat until acknowledged, and the browser filters repeat playback. While every pilot is disconnected, the host services ordinary NPC and BBG deadlines without running flight, physics, or AI. The host owns both target locks and ship rotation. The browser blends remote ship and ordinary projectile draw poses by snapshot ID. It previews local mouse aim while unlocked and uses the host’s rotation while locked. A confirmed lock or a pose discontinuity discards the cached preview. Projectile membership and impact effects use the latest snapshot immediately. The co-op camera and local pilot share one blended position during each draw. Room changes, respawns, teleports, and large discontinuities snap to the latest host position. The snapshot camera is restored outside the draw pass, and these poses never update gameplay or authoritative firing. The browser runs the draw and music lifecycles with gameplay updates disabled. See [Co-op playtest setup](COOP_PLAYTEST.md).
