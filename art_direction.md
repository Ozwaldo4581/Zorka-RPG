# Zorka-RPG — Art Direction

This document preserves the original art direction while acknowledging the existing RPG presentation. It guides future art tasks; it does not authorize replacing assets or redesigning screens without a request.

## Style and mood

- Combat world: polished sci-fi, semi-realistic with high contrast; cold, vast and dangerous space.
- Palette: deep blacks, blues and purples for space; metallic grays for asteroids; vibrant cyan/orange for ship lights and projectiles.
- Preserve top-down perspective and clearly readable silhouettes, threat cues and gameplay feedback.
- Existing menu identity: school-desk/notebook presentation, hand-drawn Sharpie title and menu artwork. Preserve that established visual contrast with the sci-fi gameplay world. Do not redesign it into a generic arcade menu.

## Key asset guidance

| Asset | Established direction |
| --- | --- |
| `player_ship` | Sleek triangular sci-fi ship, top-down, facing forward (up) in source art |
| `asteroid` | Detailed craggy dark-gray space rocks, sharp edges |
| `projectile` | Elongated glowing cyan energy bolt for the original projectile asset |
| `space_background` | Subtle nebula, distant starfield, deep dark-blue tones |
| `explosion_vfx` | Circular orange-red burst with a white-hot center |
| Notebook/menu artwork | Preserve existing notebook, school-desk and hand-drawn graphic treatment |

Existing ships, projectile families, special enemies and effects may deliberately depart from the base asset descriptions. Inspect actual source and assets before changing them; preserve distinctive identities rather than applying the generic baseline to every variant.

## Production and gameplay constraints

- Maintain top-down perspective for game objects and transparent backgrounds for sprites that require compositing.
- Keep the established widescreen background composition (16:9 guidance), while preserving current camera and responsive layout behavior.
- Keep existing `assets/...` URLs stable; static assets reside in `public/assets/`. Preserve dimensions, orientation and transparency where runtime placement or effects depend on them.
- Do not infer collision size or damage from painted sprite size; gameplay values belong to authoritative entity/world systems.
- Preserve legibility of aim-lock feedback, shields, health, ammunition, reload, rewards, minimap and menu interactions. Visual feedback should consume gameplay state, not create it.
- Arcade, Arena and Local PvP menu graphics remain presentation-only. Their presence is not a request to enable them.

For new visual work, inspect `index.html`, `ui/hud.js`, rendering code and the current assets before proposing changes. Test relevant screens and gameplay after replacing artwork. No new aesthetic direction beyond the existing source guidance and observed presentation is assumed here.
