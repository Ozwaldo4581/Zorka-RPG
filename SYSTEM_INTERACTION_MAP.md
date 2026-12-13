# Zorka-RPG — System Interaction Map

Active runtime reference; read with [ARCHITECTURE_OVERVIEW.md](ARCHITECTURE_OVERVIEW.md). Arrows below describe data/intent flow, not permission to add duplicate state. Legacy `EXPERIMENTAL` identifiers refer to Adventure.

## Startup and screen flow

`index.html` module entry → `main.js` window load → `new Game('game-container')` → `Game.start()` → assets/splash → main menu → Adventure profile selection → Adventure, or Options.

Arcade, Arena and Local PvP artwork is noninteractive. Do not wire old routes back in simply because old handlers/tests remain. Profile selection/create/play/delete actions are Game-owned; storage goes through `ExperimentalProfileStore`.

## Input → movement and weapons

Keyboard/mouse, the assigned controller and touch → Game input coordination → `pilot-input.js` selects movement and manual aim independently, combines held actions, and collects new presses by action → normalized Player intent → `Player.update()` → stateless physics and world constraints → canonical position/velocity → camera, HUD, audio and rendering.

Ordered lock requests → Player enters the requesting source’s search phase → Game tests the current cursor point for mouse or the current aim direction for LT and validates eligible targets → Player stores the acquired target and its source. The search repeats while its phase is `SEARCHING`. Confirmed target destruction → Player clears the target and resumes the existing sweep on the next update if the owning button is still held. Releasing that button clears its lock or search. Other target invalidation or a canceled search requires that source’s button to be released before a new search. A successful competing request can replace a lock, and a miss preserves it. The validated target controls facing before direction-relative thrust and weapon emission. When unlocked, Player uses the resolved manual aim. Absolute thrust uses world axes. Adventure refreshes the locked bearing after contacts and area updates.

Human Player’s search phases or active Beam Hook use → shared ship renderer derives the visibility of one nose-mounted laser sight using the displayed ship pose and color. A held Beam Hook can show the sight before attachment.

Combined held primary intent → `Game.handleFire()` → `Player.fire()` → Player-owned eligibility/clip/timer → canonical projectile insertion → `Projectile` flight → area-aware wall/collision checks → authoritative Game outcome. A collected E or X press requests the Missile channel once per update through `Player.fireMissile()` and its independent unlock, ammo, shot and reload checks. Manual reload routes to the requested living human’s eligible channels. Projectile homing reads the owning player’s valid lock, and Missile fallback remains projectile-owned. HUD reads Player’s ammo and timers.

Pause, blocking modal and shop transitions, blur, visibility loss, death and session changes clear stale gameplay input and locks for the affected pilot. Controller loss clears the assigned controller’s input and owned lock while keyboard and mouse remain available. Resets track held controls for rearm before a new gameplay press. Editable fields keep native editing and navigation. The informational world map preserves flight, aim locks and held utility intent.

## World → areas → entities

`world/experimental_rooms.js` → Game initializes the nine sectors and connecting hallways → sector populations enter canonical arrays → derived wall and area indexes → collision, world rendering, navigation maps, and audio queries.

Normal entrances admit human pilots after physical clearance at any character level. Ordinary NPCs, projectiles, and hazards retain their collision filtering. Regional asteroid and satellite populations use the existing RPG density and replacement rules. Large asteroid spawn or destruction can spawn a Spraak at the sector's level. The Spraak rolls its own disposition and uses local asteroid candidates for cover. After asteroids move, defensive Spraaks slide along large asteroid contacts in active sectors. A confirmed ordinary NPC death removes its canonical entity and adds one deadline for that sector. Initial ordinary spawns and replacements use the same pilot-color sampling rule. Due deadlines are serviced independently of the active-area set. The host bypasses presentation-only dialogue updates.

Pilot approaches the far entrance in Sector 4, 6 or 8 → authoritative Game grants the corresponding shortcut ID on that Player → per-pilot swept collision, area membership and snapshot relevance use the grant → the pilot's world view and maps reflect their access. Solo saves the grant to the active profile. In co-op, the snapshot carries only the receiving pilot's shortcut list and any associated feedback is addressed to that pilot. Resuming a seat reuses its existing Player. A fresh seat starts with an empty shortcut list.

Sector 9 world initialization → one formation of seven fixed level-40 defenders with a 49-capsule budget each → consistent engagement of eligible humans and occasional Player-owned locks → existing combat and reward resolution → confirmed deaths remove ships and clear aim locks → final removal records a five-minute deadline and emits sector-scoped feedback → world maintenance restores the formation at its original anchors. BBG restoration uses the same monotonic clock and maintenance entry point as ordinary respawns. It also runs while Sector 9 is inactive or all co-op connections are closed.

## Room entry → personal discovery → navigation maps

Starter spawn or authoritative pilot room entry → Game records the canonical area ID on that pilot's Player → solo profile or recipient co-op snapshot carries the history → the shared renderer reads discovery and shortcut access to select world map geometry and draws the local pilot as its only entity indicator.

Canonical room membership → HUD minimap selects the current room or hallway → the shared projection draws static navigation geometry and the local ship, other eligible ships, asteroids, and live hazards assigned to that area. Solo reads Game's collections. Co-op reads the collections hydrated from the recipient snapshot.

**M** or **D-pad Down** on a gameplay press edge → local presentation toggles the centered world map. The overlay has no input capture. Solo and co-op keep flying and updating discovery with the overlay closed or open. D-pad Down continues to navigate menus where it already had a binding.

## Combat → progression and feedback

Collision or valid attack → `Game.hitTarget()` / `resolvePlayerDamage()` → spawn protection/shield/HP outcome → confirmed death if eligible → clear invalid aim locks, resolve reward exactly once and remove or schedule respawn → reconcile canonical state and indexes → persistent progression snapshot as appropriate → VFX/HUD/audio.

Game compares ordinary NPCs to each human by ship color. An ordinary NPC pair can fight when at least one pilot matches exactly one NPC’s color. In co-op, Game uses all pilots on the retained host roster, including pilots in other rooms, pilots awaiting respawn, and disconnected pilots with reserved seats. Target acquisition and lock revalidation apply the faction rule alongside live target checks. Owned attacks pass through ships protected by the faction rule. Damage resolves the originating combat participant before applying the relationship to direct hits or explosions. Eligible shield or hull damage to a surviving defensive Spraak reports the combat participant to the Spraak, which permanently changes its disposition and retaliates when the attacker is still a valid target.

Area-local ship candidates → Game validates hostile targets → Player gives an in-range human pilot priority over Spraaks and chooses NPC movement and any temporary lock → Game revalidates lock eligibility and refreshes facing for weapon emission → the projectile tracks its own owner's live lock. Co-op snapshots carry existing target and rotation fields.

Confirmed damage drives combat music state; player health drives critical feedback. Presentation reads results and cannot award XP, change HP or determine death. Environmental destruction, ordinary NPC rewards, Specter rewards and Spraak rewards are separate paths. Scrap debris collection is a human-overlap pickup → Player Scrap, not a damage or aim-lock event. Lifetime expiration removes entities/index entries without a combat reward.

## Economy → purchases → progression

Pilot in the Sector 1 shop radius → open the shared overlay → choose a tab and submit an action → Game verifies position, eligibility, and Scrap → update Player progression → save the solo profile or project the new state in the co-op snapshot. The world continues to advance while the overlay consumes the shopper's controls.

Emergency Brake is a starting ability through `Player.ownsUtility()`. The HUD uses that query for fresh and restored pilots. A **Q** or Xbox **LB** press enters the shared action path once per update, then Player applies braking until the existing stop or reset condition. The Utility Store omits Emergency Brake and Game rejects purchase requests for it. Legacy purchase data remains available to progression snapshots.

Utility input → Game/Player eligibility and intent → ability-specific Player state and Game interaction with targets and world as required → derived feedback. Keep cooldowns and ownership consistent through death. **Tab** or Xbox **RB** holds Scrap Magnet while Game redirects eligible debris within Player’s 13-length range, then normal pickup handles collection. **1** or Xbox **Y** holds Beam Hook against the current aim lock. Either input maintains its action when the other is released. Primary fire remains available alongside the utilities. Menus and editable fields retain normal Tab navigation.

## Human death → recovery → persistence

Confirmed human death → Game captures pre-death Scrap into `pendingSpecterRecoveryScrap` → clears Player Scrap → saves personal progression → resets personal transient state while preserving the world → return to Sector 1 → spawn one respawn Specter with `specterRecoveryScrap` → clear pending value.

Rewarded respawn Specter kill → `floor(specterRecoveryScrap * 0.1)` debris at death position; other Specters derive the same fraction from current human Scrap. No Specter XP and no duplicate reward. Expiration/removal follows canonical/index cleanup rather than the rewarded kill path.

Game coordinates `Player.getPersistentProgressionSnapshot()` plus legacy compatibility fields → `ExperimentalProfileStore` normalization/localStorage. Loading reverses the flow: stored snapshot → normalize → Player applies owned progression → initialize runtime world. Legacy encounter levels round-trip as save data. World entities and indexes belong to the active session.

## Verification seams

| Flow | Focused test references (under `test/`) |
| --- | --- |
| Startup/profile controls | `startup-runtime.test.js`, `rpg-save-toast-damage.test.js` |
| Topology and ordinary population | `adventure-runtime.test.js`, `open-world-topology.test.js`, `regional-population.test.js`, `spatial-hash.test.js` |
| Personal shortcut access, presentation and resume | `open-world-topology.test.js`, `coop.test.js` |
| Navigation map projection and controls | `navigation-map-rendering.test.js`, `navigation-map-input.test.js` |
| Room discovery, save compatibility and co-op seat resume | `navigation-map-discovery.test.js`, `coop.test.js` |
| BBG anchors, scaling, rewards, cooldown and co-op synchronization | `bbg-encounter.test.js` |
| Movement, touch and aim locks | `pilot-input.test.js`, `movement-axis-option.test.js`, `rpg-shared-mechanics.test.js`, `touch-controls.test.js`, `controller-aim-lock.test.js`, `mouse-aim-lock.test.js` |
| Co-op mixed input collection, lock edges and presentation | `coop-client.test.js`, `coop.test.js` |
| Laser sight visibility and shared drawing | `aim-laser.test.js` |
| Ordinary NPC attack patterns, temporary locks and faction combat | `npc-combat.test.js`, `enemy-factions.test.js`, `coop.test.js` |
| Weapon cadence, ammo and missile outcomes | `rpg-shared-mechanics.test.js`, `ammo-hud.test.js`, `missile-cadence-speed.test.js`, `missile-chain-reactions.test.js` |
| Economy and persistence | `adventure-shop.test.js`, `rpg-scrap-orbits.test.js`, `rpg-save-toast-damage.test.js` |
| Specter/Spraak lifecycle | `specter-lifetime-population.test.js`, `spraak.test.js` |
| Utility state and range | `utility-abilities.test.js` |
| Audio and damage feedback | `combat-music.test.js`, `player-health.test.js`, `progression-feedback.test.js` |

Test filenames may retain historical terminology. Inspect actual assertions and history; a file name is not an active mode contract. Run broader tests when changing shared seams and exercise the relevant Adventure browser path in development and production when input, UI or assets change.

## Private co-op authority

Browser resolved intent, independent held cursor sample and source-specific lock edges → `coop/transport.js` validates admission, connection ownership and input and retains the order of queued actions → `coop/simulation.js` supplies each pilot’s input to Adventure’s canonical `Game.update()` → authoritative locks, ship rotation, collision, rewards, room and respawn state → tick-numbered snapshot scoped to the recipient → browser tactical view and personal HUD. Hydrated locks suppress local manual aim previews. Hydrated human search phases and Beam Hook use drive each pilot’s sight. An input timeout or connection loss clears the affected pilot’s transient input and locks.

Large relevant snapshots → protocol v10 shares common record fields and repeated strings when that encoding fits fewer bytes → browser expands the records before applying the snapshot. A cumulative acknowledgement also releases presentation events through the acknowledged frame’s event cursor. The transport retains its four-frame, 256 KiB in-flight window and 128 KiB per-frame limit.

The recipient snapshot carries `world.discoveredRoomIds` for the local pilot. A resume credential follows its original pilot and discovery history through a 30-second seat reservation. Expired seats free capacity and remove their ship and camera. In-flight shots retain the original owner object and award XP to it when eligible. Expired pilot progression becomes inaccessible after their final surviving references are gone. Existing recovery Specters retain ordinary pickup eligibility and expire on simulation time. With no connected pilot the host clears the physics step accumulator. Seat expiry, ordinary NPC respawns and the BBG deadline continue. The client replaces its local view on each snapshot and hydrates off-area entity references without adding them to render indexes.
