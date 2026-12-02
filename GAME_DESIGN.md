# Zorka: Battle for the Solar Tides — RPG Game Design

This document describes the enduring design philosophy and current direction of the RPG fork. It is not a roadmap of unapproved features. Exact tuning values and implementation contracts live in [ARCHITECTURE_OVERVIEW.md](ARCHITECTURE_OVERVIEW.md) and the owning source/tests.

## Identity

Zorka-RPG is a top-down Newtonian space shooter with persistent character/ship progression. Its defining qualities are intuitive flight, momentum, tactical cover, risk/reward progression and readable escalation. Adventure is the sole supported gameplay mode; this is not the original Arcade one-life wave-survival game or a multiplayer arena product.

## Design pillars

### Flight is a skill

Movement has inertia. Thrust is aim-relative; counter-thrust and braking are meaningful decisions. Players should learn spacing, angles, momentum and aim instead of fighting the controls. Preserve clear feedback and responsive input across supported input devices. Abilities may deliberately modify the flight rules, but should do so explicitly rather than undermining the shared physical model.

### Combat is tactical and readable

Danger comes from enemy ships, hazards and lethal asteroid cover. Positioning, shields, HP recovery, owner-specific aim locks, ammunition and reloads should remain understandable. Weapon families have distinct behavior and cadence; firing and reload restrictions must communicate meaningful choices. Feedback should distinguish hits, shield loss, damage, destruction and rewards without obscuring action.

### Progression gives combat a purpose

XP, level upgrades, weapon purchases, utility unlocks and ship modifications give the player reasons to improve and return to combat. Scrap is a separate Player-owned economy: collect it, decide how to spend it, and manage the risk of losing it on death. Do not collapse XP, Scrap, purchase tiers or encounter difficulty into one interchangeable progression number. Preserve distinct ownership and communicate costs and outcomes clearly.

### Risk, recovery and continuity

Death has a meaningful cost, but Adventure is not a one-life Arcade run. The player returns to Sector 1, retaining established persistent progression while losing carried Scrap. The respawn Specter creates a limited recovery opportunity based on Scrap held before death. Its reward is not a refund of all lost Scrap. Temporary combat state and persistent progression must remain distinct.

### Escalation is deliberate

The current world centers on Sector 1 and four connected terminal Sector 0 locations. The player may voluntarily spend Scrap at The Space Bar to raise encounter difficulty. Ordinary enemy level/population responds to this encounter state, independently of the human's own RPG level. Special enemies such as Specters and Spraaks do not count toward ordinary encounter population. Do not substitute automatic Arcade waves for this system.

## Current Adventure loop

1. Enter Adventure using a local profile.
2. Fly through Sector 1, engage ships and hazards, and collect Scrap.
3. Earn XP and apply available level upgrades; manage weapons, reloads, HP and shields.
4. Travel to a connected Sector 0 location for purchases or encounter escalation.
5. Return to combat with the resulting progression and loadout.
6. On death, rebuild run-scoped world state, preserve established profile progression and return to Sector 1; the respawn Specter offers limited Scrap recovery.

| Location | Player purpose |
| --- | --- |
| Sector 1 | Combat, hazard navigation, Scrap collection and progression |
| Sector 0 — Weapons (left) | Weapon purchases and eligible primary selection |
| Sector 0 — Utility (above) | Purchase distinct utility abilities |
| Sector 0 — Ship Modification (right) | Purchase ship improvements |
| Sector 0 — The Space Bar (below) | Buy A Round to increase encounter difficulty |

These are physical locations in the current world, not a nine-sector campaign or a commitment to future world size. Additional sectors, modes, narrative systems and multiplayer are not implied by dormant code or historical documentation.

## Design guardrails

- Preserve intentionally different roles for Ballistic, Laser, Orb, Missile and the other available weapons. Do not homogenize them for implementation convenience.
- Treat utility abilities as distinct tools with meaningful activation, duration and restrictions. Changes to range, damage, cadence, price or cooldown are balance changes, not incidental cleanup.
- Keep profile continuity, purchased progression and transient life state separate. Do not silently change what is lost or retained on death.
- Preserve the current presentation identity: notebook/school-desk menu artwork and a cold, dangerous sci-fi combat world, with readable combat and progression feedback. See [art_direction.md](art_direction.md) and [sound_direction.md](sound_direction.md).
- Favor clear rules that players can learn, transparent purchase eligibility and predictable consequences. Menus should express current gameplay state, not invent it.

## Changes to the design

The developer decides new gameplay goals, major world expansion, progression redesign and presentation changes. A coding task may implement an approved design change; it should update relevant technical contracts and tests, not silently revise these pillars. If a current mechanic appears inconsistent with this philosophy, investigate its history and present the concrete decision rather than rewriting it automatically.

## Private Adventure co-op playtest

Up to four allied pilots share one Adventure encounter. They start with fresh session-only progression and one level-one ordinary enemy. The four Sector 0 services remain available, including The Space Bar's paid encounter escalation. Enemy tuning and reward values follow Adventure. Weapon attacks cannot hurt allied pilots. Kill credit goes to the credited pilot and each pickup can be collected once. A pilot who dies loses their own Scrap and receives their own respawn and recovery Specter while the shared fight continues.
