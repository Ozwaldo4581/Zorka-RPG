import { SNAPSHOT_INTERVAL_MS } from './protocol.js';

// These poses are used only to draw ships and their aim-lock outlines.
const RESET_GAP_MS = 100;
const MAX_BLEND_DISTANCE = 180;
const AIM_PREVIEW_MS = 200;

export function createCoopShipMotion() {
    const blends = new WeakMap();
    let aimPreview;

    function pose(ship, now = performance.now()) {
        if (!ship) return ship;
        const blend = blends.get(ship);
        if (!blend) {
            if (aimPreview?.id === ship.id && !ship.isDead && now < aimPreview.until) {
                return { x: ship.x, y: ship.y, rotation: aimPreview.rotation };
            }
            return ship;
        }
        const mix = Math.min(1, Math.max(0, (now - blend.start) / blend.duration));
        if (mix === 1) return ship;
        return {
            x: blend.x + (ship.x - blend.x) * mix,
            y: blend.y + (ship.y - blend.y) * mix,
            rotation: blend.rotation + blend.turn * mix
        };
    }

    return {
        pose,
        update(previousShips, ships, local, gap, now) {
            if (gap > RESET_GAP_MS) return;
            const previousById = new Map(previousShips.map(ship => [ship.id, ship]));
            for (const ship of ships) {
                const previous = previousById.get(ship.id);
                if (ship === local || !previous || previous.roomId !== ship.roomId
                    || previous.isDead || ship.isDead || previous.isEliminated || ship.isEliminated
                    || Math.hypot(ship.x - previous.x, ship.y - previous.y) > MAX_BLEND_DISTANCE) continue;

                const from = pose(previous, now);
                const angle = ship.rotation - from.rotation;
                blends.set(ship, {
                    x: from.x, y: from.y, rotation: from.rotation,
                    turn: Math.atan2(Math.sin(angle), Math.cos(angle)), start: now,
                    duration: Math.max(SNAPSHOT_INTERVAL_MS, Math.min(gap, 50))
                });
            }
        },
        previewAim(ship, heading, now = performance.now()) {
            if (!ship || ship.isDead) return;
            aimPreview = { id: ship.id, rotation: heading + Math.PI / 2, until: now + AIM_PREVIEW_MS };
        },
        clearAim() { aimPreview = undefined; }
    };
}
