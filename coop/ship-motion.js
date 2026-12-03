import { SNAPSHOT_INTERVAL_MS } from './protocol.js';

// These poses are used only to draw ships, projectiles, and aim-lock outlines.
const RESET_GAP_MS = 100;
const MAX_BLEND_DISTANCE = 180;
const AIM_PREVIEW_MS = 200;

function allowsAimPreview(ship) {
    return ship && !ship.isDead && !ship.isEliminated && !ship.lockedAimTarget;
}

function isContinuousShip(previous, ship) {
    return previous && ship && previous.roomId === ship.roomId
        && previous.presentationWarp === ship.presentationWarp && previous.deaths === ship.deaths
        && !previous.isDead && !ship.isDead && !previous.isEliminated && !ship.isEliminated
        && Math.hypot(ship.x - previous.x, ship.y - previous.y) <= MAX_BLEND_DISTANCE;
}

export function createCoopShipMotion() {
    const blends = new WeakMap();
    let aimPreview;

    function pose(ship, now = performance.now()) {
        if (!ship) return ship;
        const blend = blends.get(ship);
        const preview = aimPreview && aimPreview.id === ship.id && allowsAimPreview(ship) && now < aimPreview.until;
        const rotation = preview ? aimPreview.rotation : ship.rotation;
        const mix = blend ? Math.min(1, Math.max(0, (now - blend.start) / blend.duration)) : 1;
        if (mix === 1) return preview ? { x: ship.x, y: ship.y, rotation } : ship;
        return {
            x: blend.x + (ship.x - blend.x) * mix,
            y: blend.y + (ship.y - blend.y) * mix,
            rotation: preview || blend.positionOnly ? rotation : blend.rotation + blend.turn * mix
        };
    }

    function blendTo(entity, previous, gap, now, positionOnly = false) {
        const from = pose(previous, now);
        if (positionOnly && from.x === entity.x && from.y === entity.y) return;
        const angle = entity.rotation - from.rotation;
        blends.set(entity, {
            x: from.x, y: from.y, rotation: from.rotation,
            turn: Math.atan2(Math.sin(angle), Math.cos(angle)), start: now,
            positionOnly, duration: Math.max(SNAPSHOT_INTERVAL_MS, Math.min(gap, 50))
        });
    }

    return {
        pose,
        update(previousShips, ships, local, gap, now) {
            if (gap > RESET_GAP_MS) {
                aimPreview = undefined;
                return;
            }
            const previousById = new Map(previousShips.map(ship => [ship.id, ship]));
            if (aimPreview && (!allowsAimPreview(local) || local.id !== aimPreview.id
                || !isContinuousShip(previousById.get(local.id), local))) aimPreview = undefined;
            for (const ship of ships) {
                const previous = previousById.get(ship.id);
                if (isContinuousShip(previous, ship)) blendTo(ship, previous, gap, now, ship === local);
            }
        },
        updateProjectiles(previousProjectiles, projectiles, gap, now) {
            if (gap > RESET_GAP_MS) return;
            const previousById = new Map(previousProjectiles.map(projectile => [projectile.id, projectile]));
            for (const projectile of projectiles) {
                if (projectile.isTentacle || projectile.isOrbital || projectile.isDecoy
                    || projectile.isUtilityEventHorizon || projectile.hasDetonated || projectile.isRemoved) continue;
                const previous = previousById.get(projectile.id);
                if (!previous || previous.roomId !== projectile.roomId
                    || previous.hasDetonated || previous.isRemoved) continue;
                blendTo(projectile, previous, gap, now);
            }
        },
        previewAim(ship, heading, now = performance.now()) {
            if (!allowsAimPreview(ship)) return;
            aimPreview = { id: ship.id, rotation: heading + Math.PI / 2, until: now + AIM_PREVIEW_MS };
        },
        clearAim() { aimPreview = undefined; }
    };
}
