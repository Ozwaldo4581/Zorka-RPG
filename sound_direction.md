# Zorka-RPG — Sound Direction

Preserve the original sound philosophy while respecting the RPG's current layered gameplay music and audio feedback. This is creative direction, not an instruction to replace existing music or change mixer values.

## Mood and energy

- Ambient space: low-energy atmospheric drones with subtle electronic pulses, calm but slightly tense.
- Combat should communicate danger and escalation through the existing gameplay music layers, without making music responsible for combat state.
- Preserve the established retro/space music and current title/gameplay presentation unless the developer requests a different direction.

## Core sound effects

| Sound | Established direction |
| --- | --- |
| `laser_fire` | Short, sharp, high-frequency energy pulse |
| `explosion` | Heavy low-frequency crunch with dissipating sizzle |
| Thrust | Gentle procedural noise/hum during thrust (original design preference; inspect actual current implementation before changing playback) |
| Shield/hull impacts | Distinguishable feedback using the existing impact assets and authoritative damage events |
| Death | Existing death feedback tied to confirmed outcome |

Different weapon families and special abilities may have intentional sound differences. Preserve distinct cues, playback balance and the relationship between feedback and confirmed gameplay events.

## Current runtime constraints

`audio_manager.js` manages audio assets, unlocking, playback, mixing and fades. `Game` owns combat state and confirmed damage/death; Player owns HP and shields. Current music includes layered gameplay music and drums, plus a critical-health layer. Existing tests describe combat activation from confirmed human/NPC damage (including shield-only damage), expiry and intensity derived from the primary player, and critical-health feedback following authoritative HP at the 25% threshold. Do not use audio state to decide damage, rewards, HP or encounter progression.

Music loops where intended; browser audio unlock follows the existing user-interaction path. Keep spatial playback and area filtering consistent with the active world and camera rules. Stop/fade/reset music through established lifecycle paths when changing screens or rebuilding the world; avoid duplicate loops or lingering playback after death. Preserve current asset URLs and verify actual sound availability before removing any legacy entries.

For audio changes, inspect `audio_manager.js`, relevant Game events and `test/combat-music.test.js`. Verify browser playback after interaction, combat entry/expiry, critical health, death and return to play. No new tracks, audio engine or mixer values are implied by this document.
