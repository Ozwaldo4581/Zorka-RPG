# Adventure-to-Shared Migration Audit — Historical Record

> **Historical reference only.** The inventory below records an earlier migration comparison in Zorka's history. It is not the current Zorka-RPG runtime contract. In particular, its migration actions and former test counts must not be interpreted as instructions to remove Adventure, restore Arcade/PvP, or reintroduce a nine-room campaign. For current scope and behavior, use [AGENTS.md](AGENTS.md), [GAME_DESIGN.md](GAME_DESIGN.md), [ARCHITECTURE_OVERVIEW.md](ARCHITECTURE_OVERVIEW.md) and [SYSTEM_INTERACTION_MAP.md](SYSTEM_INTERACTION_MAP.md).
>
> The RPG now supports Adventure and Options, with Sector 1 and four terminal Sector 0 locations. Retained identifiers and historical tests do not establish additional playable modes. The original comparison is retained below to preserve historical decisions and migration evidence.

## Original migration inventory

This inventory records the pre-migration comparison used for the Zorka RPG fork. “Adventure” refers to the former `EXPERIMENTAL` campaign runtime.

| Behavior | Adventure before migration | Arcade before migration | Local PvP before migration | Owner | Classification | Migration action | Coverage |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Newtonian movement | Shared Player/physics path plus bounded world rules; input axes were absolute | Shared Player/physics path, wrapped | Shared Player/physics path, wrapped | `Player`, stateless `physics.js` | Shared mechanic; topology is campaign-only | Promote aim-relative force in Player; use human 1.0 and NPC 0.8; retain wrapped standard topology | `controller-aim-lock`, `rpg-shared-mechanics` |
| Aim lock | Player-owned live lock, room-filtered in Adventure | Player-owned live lock | Per-player live lock | `Player`, validation coordinated by `Game` | Shared lock; room filter campaign-only | Retain owner lock and standard target validation; do not migrate rooms | `controller-aim-lock`, missile tests |
| HP, shields, damage ordering | Shared shield-first Game damage seam; campaign added materialization/profile rules | Shared shield-first seam and one-life Arcade outcome | Shared shield-first seam and respawn | `Player` state, `Game` outcomes | Shared core; campaign materialization/profile behavior campaign-only | Keep existing shared core; do not migrate campaign respawn/profile state | health, shield, leveling tests |
| Capsules and level progression | Shared Player capsule/upgrade paths with persistent campaign profile additions | Shared paths; transformations disabled | Shared paths; transformations enabled | `Player` | Shared core; profiles/NG+ campaign-only | Keep shared capsule/level contracts; remove campaign route/tests | capsule and leveling tests |
| Primary projectiles | Shared Player emission and Projectile flight; Adventure added room walls | Continuous burst fire with no clip | Continuous burst fire with no clip | `Player` ammunition/emission, `Projectile` flight, `Game` insertion | Shared mechanic; walls campaign-only | Add Player-owned 12/+2 clip and 7-second empty reload; derive Laser/Orb capacities | `rpg-shared-mechanics`, projectile tests |
| Missiles | Automatic primary-shot cadence; live owner lock then missile fallback | Same | Same per entity | `Player` unlock/cooldown, `Projectile` flight, `Game` insertion | Shared mechanic | Remove automatic cadence; add Player manual cooldown and Game intent dispatch; E for keyboard P1 | missile tests |
| Standard homing | Ballistic standard shots | Ballistic standard shots | Ballistic standard shots | `Projectile`, reading Player lock | Shared mechanic | Add live owner-lock steering at 0.3 missile rate without fallback | `rpg-shared-mechanics` |
| NPC combat | Shared Player NPC steering/targeting; Adventure added room-local candidates and Specters | Shared global candidates and Arcade level waves | Shared global candidates | `Player` intent, `Game` candidates | Ordinary NPC foundation shared; room/Specter behavior campaign-only | Apply shared 0.8 coefficient; retain Arcade/PvP standard candidates | movement, leveling tests |
| Death, rewards, collision | Shared authoritative Game seams; Adventure added encounter credit, doors, world-loop respawn | Shared rewards with Arcade one-life game over | Shared rewards and respawn | `Game` | Shared core; encounter/door/profile outcomes campaign-only | Retain shared core and mode-specific Arcade/PvP outcomes; retire Adventure tests/routes | health, rewards, projectile tests |
| World population/topology | Nine rooms, hallways, walls, local indexes and per-room populations | Standard wrapped arena and unchanged Arcade defaults | Standard wrapped arena | `Game`, former world modules | Adventure-only | Do not migrate | build and Arcade composition tests |
| Campaign profile/NG+ | Five profiles, shortcuts, sector progression, victory flow | None | None | Former Adventure runtime/persistence | Adventure-only | Remove launch/UI dispatch and active imports; retain no shared dependency | reference/build checks |

## Original baseline and decision record

The pre-change baseline was `node --test`: 264 passing tests. Repository scripts expose Vite build/dev commands but no separate inspection package, so `rg`, `node --check`, `node --test`, and `npm run build` are the available inspection/static/focused/full validation tools.

Whole-number Orb capacity uses nearest-integer rounding. The literal requested multiplier `0.33333` evaluates to `3.99996` at the base capacity; flooring would violate the required base Orb capacity of 4. Nearest rounding preserves that acceptance value and applies consistently to upgrades.
