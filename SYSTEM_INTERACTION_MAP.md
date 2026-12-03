# Zorka-RPG — System Interaction Map

Active runtime reference; read with [ARCHITECTURE_OVERVIEW.md](ARCHITECTURE_OVERVIEW.md). Arrows below describe data/intent flow, not permission to add duplicate state. Legacy `EXPERIMENTAL` identifiers refer to Adventure.

## Startup and screen flow

`index.html` module entry → `main.js` window load → `new Game('game-container')` → `Game.start()` → assets/splash → main menu → Adventure profile selection → Adventure, or Options.

Arcade, Arena and Local PvP artwork is noninteractive. Do not wire old routes back in simply because old handlers/tests remain. Profile selection/create/play/delete actions are Game-owned; storage goes through `ExperimentalProfileStore`.

## Input → movement and weapons

Keyboard/mouse, controller and touch → Game input coordination → normalized Player intent → `Player.update()` / movement and aim → stateless physics and world constraints → canonical position/velocity → camera, HUD, audio and rendering.

Held primary intent → `Game.handleFire()` → `Player.fire()` → Player-owned eligibility/clip/timer → canonical projectile insertion → `Projectile` flight → area-aware wall/collision checks → authoritative Game outcome. Manual E Missile intent → Game missile dispatch → `Player.fireMissile()` → independent unlock/ammo/shot/reload eligibility → projectile insertion. Manual reload routes to the requested living human's eligible channels. Projectile homing reads the owning player's valid lock; Missile fallback remains projectile-owned. HUD reads ammo and timers, not a separate timer system.

On blur, visibility change, modal transition or death, use existing input/lock reset paths as applicable. For browser-default suppression, preserve the original events for game handlers; do not accidentally prevent text editing or install duplicate global listeners.

## World → areas → entities

`world/experimental_rooms.js` immutable geometry/roles → Game initializes Sector 1 and four terminal Sector 0 areas → spawn/setup → canonical entity arrays → derived area/spatial indexes → candidate queries → collision/render/minimap/audio consumers.

The human can traverse a connected entrance in either direction; terminal dead ends have no onward destination. Area/collision-category rules determine what may cross. Update authoritative membership before derived indexes; do not add duplicate geometry in presentation.

The prepared nine-sector layout goes through the same area initialization. Normal entrances admit human pilots after physical clearance at any character level. Ordinary NPCs, projectiles, and hazards retain the current collision rules. The host bypasses presentation-only dialogue updates, so hallway traversal has no dependency on browser scenery assets. See [the topology cutover notes](ARCHITECTURE_OVERVIEW.md#open-world-topology-foundation).

Encounter state (`Game`) → desired ordinary NPC count/level → ordinary NPC spawn/reconciliation → canonical players and indexes. Confirmed ordinary NPC death → canonical removal → reconcile target. Specters and Spraaks are special categories, excluded from ordinary population; preserve their own lifetime/behavior and reward rules.

## Combat → progression and feedback

Collision or valid attack → `Game.hitTarget()` / `resolvePlayerDamage()` → spawn protection/shield/HP outcome → confirmed death if eligible → clear invalid aim locks, resolve reward exactly once and remove or schedule respawn → reconcile canonical state and indexes → persistent progression snapshot as appropriate → VFX/HUD/audio.

Confirmed damage drives combat music state; player health drives critical feedback. Presentation reads results and cannot award XP, change HP or determine death. Environmental destruction, ordinary NPC rewards, Specter rewards and Spraak rewards are separate paths. Scrap debris collection is a human-overlap pickup → Player Scrap, not a damage or aim-lock event. Lifetime expiration removes entities/index entries without a combat reward.

## Economy → purchases → encounter escalation

Human room membership + semantic area role → Game interaction intent (Space in the current keyboard route) → eligible modal and offer → verify area, ownership/tier/cap and Scrap → atomic commit → Player-owned purchase/equipment/utility state → profile save → menu/HUD refresh.

The Space Bar is a special transaction: `handleSpaceBarRoundIntent()` spends 100 Scrap times the current Game-owned encounter `npcLevel`, then increments that level, reconciles ordinary population and saves. The menu price and the numeral behind the Space Bar prompt both derive from that encounter. It does not directly grant a Player RPG level. Weapons, Utility and Ship Modification purchases mutate the corresponding Player-owned progression state. Failed transactions do not mutate gameplay state. Free primary selection is distinct from a paid weapon purchase.

Utility input → Game/Player eligibility and intent → ability-specific Player state and Game interaction with targets/world as required → derived feedback. Keep cooldowns and ownership consistent through death; for Scrap Magnet, holding **Tab** during gameplay sets Player’s held intent. Game redirects eligible debris within Player’s 13-length range while primary fire remains available, then normal pickup handles collection. Standard Xbox **RB** holds the same intent, and **Y** holds Beam Hook against the current aim lock. The held inputs clear on release. Menus take priority over controller utility input. Menus and editable fields retain normal Tab navigation.

## Human death → recovery → persistence

Confirmed human death → Game captures pre-death Scrap into `pendingSpecterRecoveryScrap` → clears Player Scrap → saves authoritative progression/encounter snapshot → resets transient life/world state → return to Sector 1 → spawn one respawn Specter with `specterRecoveryScrap` → clear pending value.

Rewarded respawn Specter kill → `floor(specterRecoveryScrap * 0.1)` debris at death position; other Specters derive the same fraction from current human Scrap. No Specter XP and no duplicate reward. Expiration/removal follows canonical/index cleanup rather than the rewarded kill path.

Game coordinates `Player.getPersistentProgressionSnapshot()` plus encounter and compatibility fields → `ExperimentalProfileStore` normalization/localStorage. Loading reverses the flow: stored snapshot → normalize → Player applies owned progression and Game restores encounter state → rebuild runtime world. No DOM-derived save state; no transient entity/index serialization as a second world owner.

## Verification seams

| Flow | Focused test references (under `test/`) |
| --- | --- |
| Startup/profile controls | `startup-runtime.test.js`, `rpg-save-toast-damage.test.js` |
| Topology and ordinary population | `adventure-single-sector.test.js`, `open-world-topology.test.js`, `spatial-hash.test.js` |
| Movement, touch and aim locks | `rpg-shared-mechanics.test.js`, `touch-controls.test.js`, `controller-aim-lock.test.js` |
| Weapon cadence, ammo and missile outcomes | `rpg-shared-mechanics.test.js`, `ammo-hud.test.js`, `missile-cadence-speed.test.js`, `missile-chain-reactions.test.js` |
| Economy and persistence | `sector-0-shop.test.js`, `rpg-scrap-orbits.test.js`, `rpg-save-toast-damage.test.js` |
| Specter/Spraak lifecycle | `specter-lifetime-population.test.js`, `spraak.test.js` |
| Utility state and range | `utility-abilities.test.js` |
| Audio and damage feedback | `combat-music.test.js`, `player-health.test.js`, `progression-feedback.test.js` |

Test filenames may retain historical terminology. Inspect actual assertions and history; a file name is not an active mode contract. Run broader tests when changing shared seams and exercise the relevant Adventure browser path in development and production when input, UI or assets change.

## Private co-op authority

Browser control intent → `coop/transport.js` validates admission, connection ownership and input → `coop/simulation.js` supplies input to Adventure's canonical `Game.update()` → authoritative collision, rewards, room and respawn state → complete tick-numbered snapshot → browser tactical view and personal HUD.

A resume credential follows its original pilot through a 30-second seat reservation. Expired seats free capacity and remove their ship and camera. In-flight shots retain the original owner object and award XP to it when eligible. Expired pilot progression becomes inaccessible after their final surviving references are gone. Existing recovery Specters retain ordinary pickup eligibility and expire on simulation time. With no connected pilot the host clears the step accumulator. Wall-clock seat expiry continues.
