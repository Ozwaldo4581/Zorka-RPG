# Zorka: Battle for the Solar Tides — RPG Game Design

This document describes the enduring design philosophy and current direction of the RPG fork. It is not a roadmap of unapproved features. Exact tuning values and implementation contracts live in [ARCHITECTURE_OVERVIEW.md](ARCHITECTURE_OVERVIEW.md) and the owning source/tests.

## Identity

Zorka-RPG is a top-down Newtonian space shooter with persistent character/ship progression. Its defining qualities are intuitive flight, momentum, tactical cover, risk/reward progression and readable escalation. Adventure is the sole supported gameplay mode; this is not the original Arcade one-life wave-survival game or a multiplayer arena product.

## Design pillars

### Flight is a skill

Movement has inertia. Absolute thrust uses world axes. Newtonian thrust follows the ship’s current facing. Counter-thrust and braking are meaningful decisions. Players should learn spacing, angles, momentum and aim instead of fighting the controls. Preserve clear feedback and responsive input across supported input devices. Abilities may deliberately modify the flight rules, but should do so explicitly rather than undermining the shared physical model.

Keyboard, mouse and the assigned controller are available together in Adventure. A pilot can fly with the controller and aim with the mouse, or fly with WASD and aim with the right stick. Movement, manual aim and action inputs each follow their own rules so a change of aiming device leaves the rest of the controls available.

Every pilot starts with Emergency Brake. Press **Q** or Xbox **LB** to slow the ship. The Utility Store omits Emergency Brake.

### Combat is tactical and readable

Danger comes from enemy ships, hazards and lethal asteroid cover. Positioning, shields, HP recovery, owner-specific aim locks, ammunition and reloads should remain understandable. A valid lock turns the ship toward its target as both move. Manual aim resumes when the lock clears. Weapon families have distinct behavior and cadence; firing and reload restrictions must communicate meaningful choices. Feedback should distinguish hits, shield loss, damage, destruction and rewards without obscuring action.

Hold right mouse or LT to sweep for an eligible target in solo or co-op. A successful lock stays on its target as the pilot moves their aim. If the target is destroyed while its lock button is held, the sweep resumes and can acquire another eligible target. Releasing the lock button ends the sweep. Other target loss requires releasing the button before starting another sweep. A faint, ship-colored sight shows the ship’s heading while searching or holding the Beam Hook control after purchase, including before the hook attaches.

### Progression gives combat a purpose

XP, level upgrades, weapon purchases, utility unlocks and ship modifications give the player reasons to improve and return to combat. Scrap is a separate Player-owned economy: collect it, decide how to spend it, and manage the risk of losing it on death. Do not collapse XP, Scrap, purchase tiers or encounter difficulty into one interchangeable progression number. Preserve distinct ownership and communicate costs and outcomes clearly.

### Risk, recovery and continuity

Death has a meaningful cost, but Adventure is not a one-life Arcade run. The player returns to Sector 1, retaining established persistent progression while losing carried Scrap. The respawn Specter creates a limited recovery opportunity based on Scrap held before death. Its reward is not a refund of all lost Scrap. Temporary combat state and persistent progression must remain distinct.

### Exploration and regional difficulty

Adventure spans nine sectors connected by physical hallways. The normal route is open to pilots at any character level. Pilots open the Blue, Green and Magenta shortcuts to Sector 1 by approaching the entrances in Sectors 4, 6 and 8 respectively. Each unlock lets that pilot use the shortcut in either direction and persists with their Adventure save or co-op pilot session.

The HUD minimap provides tactical awareness in the pilot's current room or hallway. It shows navigation geometry, eligible ships, asteroids, and active hazards. During flight, toggle the world map with keyboard **M** or controller **D-pad Down** while continuing to fly and fight. The world map shows discovered navigation geometry and only the local pilot's position marker. It reveals rooms and hallways as that pilot physically enters them, beginning in Sector 1. Room discovery survives death and persists with the solo profile or a resumed co-op seat.

Sector 1 provides the starter asteroid fields and level-one Spraaks. Most Spraaks seek asteroid cover when threatened. A damaging attack makes a defensive Spraak aggressive for the rest of its life and can draw its first retaliation. Some Spraaks are aggressive from the start. Regional Spraaks use sector level.

Sectors 2–8 increase ordinary ship population and level by sector. Hostile ships can approach directly, orbit, strafe, or break away and return. They sometimes use a brief target lock. An ordinary ship that matches a pilot’s color is friendly to that pilot. Both are protected from each other’s locks and weapon damage. Ordinary ships hostile to the pilot ignore one another, even if their colors differ. A same-color ally and a hostile ordinary ship can fight each other. Ordinary ships return 30 seconds after destruction, even when no pilot is nearby.

Sector 9 contains the original BBG artwork, cover, and seven fixed level-40 defenders. They keep engaging eligible pilots of any color and can use temporary target locks. All pilots share the same formation. Each defeated defender pays the normal RPG combat rewards. The last defender starts a five-minute cooldown, then the entire formation returns at its original anchors. If a ship overlaps an anchor when restoration is due, the formation returns once the anchor clears. Players can keep exploring and fighting while the cooldown runs.

## Current Adventure loop

1. Enter Adventure with a local profile and launch from the center of Sector 1.
2. Break asteroids for Scrap, fight Spraaks for XP, and apply available level upgrades.
3. Fly northwest to the Sector 1 shop for weapons, utilities, and ship modifications. Ships keep their momentum while shopping, and hazards can still cause damage.
4. Follow the south hallway to Sector 2 and explore the remaining sectors. Return to Sector 1 to shop.
5. On death, return to Sector 1 with established progression and a recovery Specter that offers a portion of the lost Scrap. Regional enemies, asteroid fields, and pending replacements remain in the current world.

## Design guardrails

- Preserve intentionally different roles for Ballistic, Laser, Orb, Missile and the other available weapons. Do not homogenize them for implementation convenience.
- Treat utility abilities as distinct tools with meaningful activation, duration and restrictions. Changes to range, damage, cadence, price or cooldown are balance changes, not incidental cleanup.
- Keep profile continuity, purchased progression and transient life state separate. Do not silently change what is lost or retained on death.
- Preserve the current presentation identity: notebook/school-desk menu artwork and a cold, dangerous sci-fi combat world, with readable combat and progression feedback. See [art_direction.md](art_direction.md) and [sound_direction.md](sound_direction.md).
- Favor clear rules that players can learn, transparent purchase eligibility and predictable consequences. Menus should express current gameplay state, not invent it.

## Changes to the design

The developer decides new gameplay goals, major world expansion, progression redesign and presentation changes. A coding task may implement an approved design change; it should update relevant technical contracts and tests, not silently revise these pillars. If a current mechanic appears inconsistent with this philosophy, investigate its history and present the concrete decision rather than rewriting it automatically.

## Private Adventure co-op playtest

Up to four allied pilots share one Adventure world and start with fresh session-only progression. Pilots can fly in different sectors while others shop or fight. Each keeps their own room discoveries and map controls. Weapon attacks cannot hurt allied pilots. Kill credit goes to the credited pilot and each pickup can be collected once. A pilot who dies loses their own Scrap and receives their own respawn and recovery Specter while the shared world continues.

Each pilot’s color determines their own relationship with ordinary ships. Two ordinary ships can fight if at least one participating pilot is friendly with one and hostile to the other. Two ships hostile to every participating pilot ignore each other. Pilots count toward these relationships across sectors, through respawn, and while holding a reserved seat after disconnecting.
