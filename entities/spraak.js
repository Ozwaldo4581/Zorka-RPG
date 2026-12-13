import { Player, getVibrationRenderOffset } from './player.js';
import { SPRAAK_ENTITY_TYPE } from './entity_types.js';
import {
    getDirectionalForce, getEmergencyBrakeForce, slideVelocity, sweptCircleContactTime, updateNewtonian
} from '../physics.js';

export { SPRAAK_ENTITY_TYPE } from './entity_types.js';
export const SPRAAK_SIZE_MULTIPLIER = 1;
export const SPRAAK_SPAWN_CHANCE = 0.33;
export const SPRAAK_AGGRESSIVE_CHANCE = 0.8;
export const SPRAAK_CONTACT_DAMAGE = 3;
export const SPRAAK_ACQUISITION_RANGE = 700;
export const SPRAAK_GIVE_UP_RANGE = 1000;
export const SPRAAK_HOOK_RANGE = 240;
export const SPRAAK_DASH_DURATION = 0.22;
export const SPRAAK_CHARGE_DURATION = 1.15;
export const SPRAAK_PURSUIT_FORCE_MULTIPLIER = 1.2;
export const SPRAAK_DASH_FORCE_MULTIPLIER = 24;
export const SPRAAK_DASH_SPEED_MULTIPLIER = 10;

const DEFENSIVE_THREAT_RANGE = 600;
const DEFENSIVE_THREAT_INTERVAL = 0.25;
const DEFENSIVE_COVER_RANGE = 1100;
const DEFENSIVE_COVER_INTERVAL = 1.2;
const DEFENSIVE_COVER_PREFERENCE = 120;
const DEFENSIVE_ORBIT_CLEARANCE = 85;
const DEFENSIVE_ORBIT_STEP = 0.6;
const DEFENSIVE_FLEE_BLEND_RANGE = 300;
const DEFENSIVE_AVOID_MARGIN = 65;
const DEFENSIVE_LOOK_AHEAD = 0.85;
const DEFENSIVE_STEERING_RESPONSE = 0.55;
const DEFENSIVE_CONTACT_MARGIN = 0.1;
const DEFENSIVE_CONTACT_PASSES = 4;

export const SPRAAK_DISPOSITION = Object.freeze({ AGGRESSIVE: 'AGGRESSIVE', DEFENSIVE: 'DEFENSIVE' });

export const SPRAAK_STATE = Object.freeze({
    ROAM: 'ASTEROID_ROAM', EVADE: 'EVADE', PURSUE: 'PURSUE', HOOK: 'HOOK_ORBIT',
    BRAKE: 'EMERGENCY_BRAKE', CHARGE: 'CHARGE', DASH: 'DASH', RETURN: 'RETURN'
});

export class Spraak extends Player {
    constructor(x, y, level = 1, random = Math.random) {
        super(x, y, 0, '#ffffff');
        this.entityType = SPRAAK_ENTITY_TYPE;
        this.isNPC = true;
        this.isOrdinaryExperimentalNPC = false;
        this.noRespawn = true;
        this.name = 'Spraak';
        this.radius *= SPRAAK_SIZE_MULTIPLIER;
        this.level = Math.max(1, Math.floor(Number(level) || 1));
        this.maxHP = this.level + 1;
        this.currentHP = this.maxHP;
        this.maxShieldCharges = 0;
        this.baselineMaxShieldCharges = 0;
        this.shieldCharges = 0;
        this.hasForcefield = false;
        this.state = SPRAAK_STATE.ROAM;
        this.disposition = random() < SPRAAK_AGGRESSIVE_CHANCE
            ? SPRAAK_DISPOSITION.AGGRESSIVE : SPRAAK_DISPOSITION.DEFENSIVE;
        this.target = null;
        this.clusterAnchor = null;
        this.defensiveThreat = null;
        this.defensiveThreatTimer = 0;
        this.defensiveCoverTimer = 0;
        this.stateTimer = 0;
        this.orbitDuration = 0;
        this.dashDirection = { x: 0, y: -1 };
        this.random = random;
    }

    fire() { return null; }
    fireMissile() { return null; }
    updateShieldRecharge() {}
    resolveNPCLevelUps() {}

    isValidTarget(target, ships) {
        return target && target !== this && target.entityType !== SPRAAK_ENTITY_TYPE
            && !target.isDead && !target.isEliminated && (!ships || ships.includes(target))
            && target.roomId === this.roomId;
    }

    selectTarget(ships, range, requireTargetable = false) {
        let nearest = null;
        let nearestDistance = range;
        for (const ship of ships) {
            if (!this.isValidTarget(ship) || (requireTargetable && ship.isTargetable?.() === false)) continue;
            const distance = Math.hypot(ship.x - this.x, ship.y - this.y);
            if (distance < nearestDistance) {
                nearest = ship;
                nearestDistance = distance;
            }
        }
        return nearest;
    }

    provoke(attacker, ships) {
        if (this.disposition !== SPRAAK_DISPOSITION.DEFENSIVE || !attacker || attacker === this
            || attacker.entityType === SPRAAK_ENTITY_TYPE) return;
        this.disposition = SPRAAK_DISPOSITION.AGGRESSIVE;
        this.defensiveThreat = null;
        this.clearTarget(SPRAAK_STATE.ROAM);
        if (this.isValidTarget(attacker, ships) && attacker.isTargetable?.() !== false
            && Math.hypot(attacker.x - this.x, attacker.y - this.y) <= SPRAAK_GIVE_UP_RANGE) {
            this.target = attacker;
            this.state = SPRAAK_STATE.PURSUE;
        }
    }

    isDefensiveCover(asteroid) {
        return asteroid?.size === 'large' && !asteroid.isDestroyed && asteroid.roomId === this.roomId
            && (asteroid.x - this.x) ** 2 + (asteroid.y - this.y) ** 2 <= DEFENSIVE_COVER_RANGE ** 2;
    }

    chooseDefensiveCover(asteroids, away) {
        let best = null;
        let bestScore = DEFENSIVE_COVER_RANGE;
        for (const asteroid of asteroids) {
            if (!this.isDefensiveCover(asteroid)) continue;
            const dx = asteroid.x - this.x;
            const dy = asteroid.y - this.y;
            const escapeProgress = dx * away.x + dy * away.y;
            if (escapeProgress < -asteroid.radius) continue;
            const score = Math.hypot(dx, dy) - escapeProgress * 0.45
                - (asteroid === this.clusterAnchor ? DEFENSIVE_COVER_PREFERENCE : 0);
            if (score >= bestScore) continue;
            best = asteroid;
            bestScore = score;
        }
        return best;
    }

    getDefensiveForce(dt, ships, asteroids) {
        this.defensiveThreatTimer -= dt;
        if (this.defensiveThreatTimer <= 0 || (this.defensiveThreat && !this.isValidTarget(this.defensiveThreat))) {
            const threat = this.selectTarget(ships, DEFENSIVE_THREAT_RANGE, true);
            if (threat !== this.defensiveThreat) this.defensiveCoverTimer = 0;
            this.defensiveThreat = threat;
            this.defensiveThreatTimer = DEFENSIVE_THREAT_INTERVAL;
        }
        const threat = this.defensiveThreat;
        this.state = threat ? SPRAAK_STATE.EVADE : SPRAAK_STATE.ROAM;
        const away = threat ? getDirectionalForce(threat, this, 1) : { x: 0, y: 0 };
        this.defensiveCoverTimer -= dt;
        if (this.defensiveCoverTimer <= 0 || (this.clusterAnchor && !this.isDefensiveCover(this.clusterAnchor))) {
            this.clusterAnchor = this.chooseDefensiveCover(asteroids, away);
            this.defensiveCoverTimer = DEFENSIVE_COVER_INTERVAL;
        }

        const anchor = this.clusterAnchor;
        let direction = away;
        if (anchor) {
            const offset = Math.atan2(this.y - anchor.y, this.x - anchor.x) + DEFENSIVE_ORBIT_STEP;
            const radius = anchor.radius + this.radius + DEFENSIVE_ORBIT_CLEARANCE;
            direction = getDirectionalForce(this, {
                x: anchor.x + Math.cos(offset) * radius,
                y: anchor.y + Math.sin(offset) * radius
            }, 1);
            if (threat) {
                const fleeWeight = Math.max(0, 1 - Math.hypot(threat.x - this.x, threat.y - this.y)
                    / DEFENSIVE_FLEE_BLEND_RANGE);
                if (fleeWeight > 0) {
                    const approach = Math.min(0, direction.x * away.x + direction.y * away.y);
                    direction.x += away.x * (fleeWeight - approach);
                    direction.y += away.y * (fleeWeight - approach);
                }
            }
        }

        // Look ahead along existing momentum, then steer around the body while braking toward the new heading.
        let avoiding = false;
        for (const asteroid of asteroids) {
            if (asteroid.isDestroyed || asteroid.roomId !== this.roomId) continue;
            const dx = this.x - asteroid.x;
            const dy = this.y - asteroid.y;
            const clearance = asteroid.radius + this.radius + DEFENSIVE_AVOID_MARGIN;
            const orbit = asteroid.orbit;
            if (orbit) {
                const angularSpeed = Math.abs(orbit.angularSpeed);
                if (Math.abs(dx) > clearance + (Math.abs(this.vx) + orbit.radiusX * angularSpeed) * DEFENSIVE_LOOK_AHEAD
                    || Math.abs(dy) > clearance + (Math.abs(this.vy) + orbit.radiusY * angularSpeed) * DEFENSIVE_LOOK_AHEAD) continue;
            }
            const rockVx = orbit ? -Math.sin(orbit.phase) * orbit.radiusX * orbit.angularSpeed : (asteroid.vx ?? 0);
            const rockVy = orbit ? Math.cos(orbit.phase) * orbit.radiusY * orbit.angularSpeed : (asteroid.vy ?? 0);
            const relativeVx = this.vx - rockVx;
            const relativeVy = this.vy - rockVy;
            if (Math.abs(dx) > clearance + Math.abs(relativeVx) * DEFENSIVE_LOOK_AHEAD
                || Math.abs(dy) > clearance + Math.abs(relativeVy) * DEFENSIVE_LOOK_AHEAD) continue;
            const speedSquared = relativeVx ** 2 + relativeVy ** 2;
            const nearestTime = speedSquared > 0
                ? Math.max(0, Math.min(DEFENSIVE_LOOK_AHEAD, -(dx * relativeVx + dy * relativeVy) / speedSquared)) : 0;
            const separation = Math.hypot(dx + relativeVx * nearestTime, dy + relativeVy * nearestTime);
            if (separation >= clearance) continue;
            const distance = Math.hypot(dx, dy);
            const nx = distance > 0 ? dx / distance : Math.sin(this.rotation);
            const ny = distance > 0 ? dy / distance : -Math.cos(this.rotation);
            const urgency = Math.min(2, (clearance - separation) / DEFENSIVE_AVOID_MARGIN * 2);
            const side = direction.x * -ny + direction.y * nx < -0.15 ? -1 : 1;
            direction.x += urgency * (nx - ny * side * 0.65);
            direction.y += urgency * (ny + nx * side * 0.65);
            avoiding = true;
        }
        if (!anchor && !threat && !avoiding) return { x: 0, y: 0 };

        const heading = Math.hypot(direction.x, direction.y) || 1;
        const speed = this.getNormalShipSpeedCap() * (threat ? 0.9 : 0.55);
        const fx = (direction.x / heading * speed - this.vx) / DEFENSIVE_STEERING_RESPONSE;
        const fy = (direction.y / heading * speed - this.vy) / DEFENSIVE_STEERING_RESPONSE;
        const forceCap = this.getEffectiveThrust() * (threat || avoiding ? 0.8 : 0.45);
        const scale = Math.min(1, forceCap / (Math.hypot(fx, fy) || 1));
        if (direction.x || direction.y) this.rotation = Math.atan2(direction.y, direction.x) + Math.PI / 2;
        return { x: fx * scale, y: fy * scale };
    }

    findDefensiveAsteroidContact(asteroids) {
        let first = null;
        for (const asteroid of asteroids) {
            if (asteroid.isDestroyed || asteroid.roomId !== this.roomId || asteroid.size !== 'large') continue;
            const rockStartX = asteroid.previousX ?? asteroid.x;
            const rockStartY = asteroid.previousY ?? asteroid.y;
            const fromX = this.previousX - rockStartX;
            const fromY = this.previousY - rockStartY;
            const toX = this.x - asteroid.x;
            const toY = this.y - asteroid.y;
            const radius = this.radius + asteroid.radius;
            if (Math.min(fromX, toX) > radius || Math.max(fromX, toX) < -radius
                || Math.min(fromY, toY) > radius || Math.max(fromY, toY) < -radius) continue;

            // In the asteroid's frame both circles move as a single relative sweep against the origin.
            const time = sweptCircleContactTime({ x: fromX, y: fromY }, { x: toX, y: toY, radius: this.radius },
                { x: 0, y: 0, radius: asteroid.radius });
            if (time === null || (first && time > first.time)) continue;
            let nx = fromX + (toX - fromX) * time;
            let ny = fromY + (toY - fromY) * time;
            if (time === 0 && nx ** 2 + ny ** 2 < radius ** 2 && nx * toX + ny * toY >= 0) {
                // Leave an existing overlap along the ship's current side when it hasn't crossed the center.
                nx = toX;
                ny = toY;
            }
            const distance = Math.hypot(nx, ny);
            const normal = distance > 0
                ? { x: nx / distance, y: ny / distance }
                : { x: Math.sin(this.rotation), y: -Math.cos(this.rotation) };
            const push = radius - (toX * normal.x + toY * normal.y);
            if (push <= 0 || (first && time === first.time && push <= first.push)) continue;
            first = { asteroid, time, normal, push, dx: asteroid.x - rockStartX, dy: asteroid.y - rockStartY };
        }
        return first;
    }

    resolveDefensiveAsteroidContacts(asteroids, dt) {
        let moved = false;
        let previousContact = null;
        let deflectedBetweenRocks = false;
        for (let pass = 0; pass < DEFENSIVE_CONTACT_PASSES; pass++) {
            const contact = this.findDefensiveAsteroidContact(asteroids);
            if (!contact) break;
            const { normal, push } = contact;
            const previousNormal = previousContact?.normal;
            if (dt > 0 && !deflectedBetweenRocks && previousContact && previousContact.asteroid !== contact.asteroid
                && previousNormal.x * normal.x + previousNormal.y * normal.y < -0.75
                && Math.hypot(this.x - contact.asteroid.x, this.y - contact.asteroid.y) < this.radius + contact.asteroid.radius) {
                // Opposing contacts can undo each other's correction when moving rocks pinch a ship.
                // Follow the gap by at most a normal frame's travel before rechecking both bodies.
                const axis = getDirectionalForce(previousContact.asteroid, contact.asteroid, 1);
                const side = Math.sign((this.x - contact.asteroid.x) * -axis.y
                    + (this.y - contact.asteroid.y) * axis.x) || 1;
                const travel = side * Math.min(this.radius / 2, this.getNormalShipSpeedCap() * dt);
                this.x -= axis.y * travel;
                this.y += axis.x * travel;
                deflectedBetweenRocks = true;
                continue;
            }
            this.x += normal.x * (push + DEFENSIVE_CONTACT_MARGIN);
            this.y += normal.y * (push + DEFENSIVE_CONTACT_MARGIN);
            const rockVx = dt > 0 ? contact.dx / dt : 0;
            const rockVy = dt > 0 ? contact.dy / dt : 0;
            const relative = { vx: this.vx - rockVx, vy: this.vy - rockVy };
            slideVelocity(relative, normal);
            this.vx = relative.vx + rockVx;
            this.vy = relative.vy + rockVy;
            moved = true;
            previousContact = contact;
        }
        return moved;
    }

    enterHook(random = this.random) {
        this.state = SPRAAK_STATE.HOOK;
        this.orbitDuration = 2 + random() * 4;
        this.stateTimer = this.orbitDuration;
        this.beamHookTarget = this.target;
        this.beamHookDistance = Math.hypot(this.target.x - this.x, this.target.y - this.y);
    }

    clearTarget(nextState = SPRAAK_STATE.RETURN) {
        this.target = null;
        this.beamHookTarget = null;
        this.beamHookDistance = 0;
        this.state = nextState;
    }

    getChargeRenderOffset(now = Date.now()) {
        return this.state === SPRAAK_STATE.CHARGE
            ? getVibrationRenderOffset(now)
            : { x: 0, y: 0 };
    }

    update(dt, { others = [], asteroids = [], worldRules = null } = {}) {
        if (this.isDead || this.isEliminated) return;
        this.updateDamagePulses(dt);
        this.updateHPRecharge(dt);
        if (this.spawnImmunityTimer > 0) this.spawnImmunityTimer = Math.max(0, this.spawnImmunityTimer - dt);
        if (this.disposition === SPRAAK_DISPOSITION.DEFENSIVE) {
            this.move(dt, this.getDefensiveForce(dt, others, asteroids), worldRules);
            return;
        }

        if (this.target && (!this.isValidTarget(this.target, others)
            || Math.hypot(this.target.x - this.x, this.target.y - this.y) > SPRAAK_GIVE_UP_RANGE)) {
            this.clearTarget();
        }
        if (!this.target && this.state !== SPRAAK_STATE.RETURN) {
            this.target = this.selectTarget(others, SPRAAK_ACQUISITION_RANGE);
            if (this.target) this.state = SPRAAK_STATE.PURSUE;
        }

        let fx = 0;
        let fy = 0;
        const steer = (x, y, strength = SPRAAK_PURSUIT_FORCE_MULTIPLIER) => {
            const dx = x - this.x;
            const dy = y - this.y;
            this.rotation = Math.atan2(dy, dx) + Math.PI / 2;
            const force = getDirectionalForce(this, { x, y }, this.getEffectiveThrust() * strength);
            fx = force.x;
            fy = force.y;
        };

        if (this.state === SPRAAK_STATE.PURSUE && this.target) {
            const distance = Math.hypot(this.target.x - this.x, this.target.y - this.y);
            if (distance <= SPRAAK_HOOK_RANGE) this.enterHook();
            else steer(this.target.x, this.target.y);
        } else if (this.state === SPRAAK_STATE.HOOK && this.target) {
            this.stateTimer = Math.max(0, this.stateTimer - dt);
            const angle = Math.atan2(this.y - this.target.y, this.x - this.target.x) + Math.PI / 2;
            const desiredRadius = Math.max(100, this.beamHookDistance);
            steer(this.target.x + Math.cos(angle) * desiredRadius,
                this.target.y + Math.sin(angle) * desiredRadius, 0.65);
            if (this.stateTimer === 0) {
                this.beamHookTarget = null;
                this.state = SPRAAK_STATE.BRAKE;
                this.stateTimer = 0.45;
            }
        } else if (this.state === SPRAAK_STATE.BRAKE) {
            this.stateTimer = Math.max(0, this.stateTimer - dt);
            const brake = getEmergencyBrakeForce(this, this.getEffectiveThrust(), dt);
            if (brake.stopped || this.stateTimer === 0) {
                this.vx = 0;
                this.vy = 0;
                this.state = SPRAAK_STATE.CHARGE;
                this.stateTimer = SPRAAK_CHARGE_DURATION;
            } else {
                fx = brake.x;
                fy = brake.y;
            }
        } else if (this.state === SPRAAK_STATE.CHARGE && this.target) {
            this.vx = 0;
            this.vy = 0;
            this.stateTimer = Math.max(0, this.stateTimer - dt);
            if (this.stateTimer === 0) {
                const dx = this.target.x - this.x;
                const dy = this.target.y - this.y;
                const distance = Math.hypot(dx, dy) || 1;
                this.dashDirection = { x: dx / distance, y: dy / distance };
                this.rotation = Math.atan2(this.dashDirection.y, this.dashDirection.x) + Math.PI / 2;
                this.state = SPRAAK_STATE.DASH;
                this.stateTimer = SPRAAK_DASH_DURATION;
            }
        } else if (this.state === SPRAAK_STATE.DASH) {
            this.stateTimer = Math.max(0, this.stateTimer - dt);
            fx = this.dashDirection.x * this.getEffectiveThrust() * SPRAAK_DASH_FORCE_MULTIPLIER;
            fy = this.dashDirection.y * this.getEffectiveThrust() * SPRAAK_DASH_FORCE_MULTIPLIER;
            this.rotation = Math.atan2(this.dashDirection.y, this.dashDirection.x) + Math.PI / 2;
            if (this.stateTimer === 0) this.state = this.target ? SPRAAK_STATE.PURSUE : SPRAAK_STATE.RETURN;
        } else {
            let anchor = null;
            let closestDistance = Infinity;
            for (const asteroid of asteroids) {
                if (asteroid.isDestroyed || asteroid.roomId !== this.roomId) continue;
                const distance = Math.hypot(asteroid.x - this.x, asteroid.y - this.y);
                if (distance >= closestDistance) continue;
                anchor = asteroid;
                closestDistance = distance;
            }
            if (anchor) this.clusterAnchor = anchor;
            if (this.clusterAnchor && !this.clusterAnchor.isDestroyed) {
                const angle = Math.atan2(this.y - this.clusterAnchor.y, this.x - this.clusterAnchor.x) + 0.45;
                steer(this.clusterAnchor.x + Math.cos(angle) * (this.clusterAnchor.radius + 130),
                    this.clusterAnchor.y + Math.sin(angle) * (this.clusterAnchor.radius + 130), 0.45);
            }
            this.target = this.selectTarget(others, SPRAAK_ACQUISITION_RANGE);
            this.state = this.target ? SPRAAK_STATE.PURSUE : SPRAAK_STATE.ROAM;
        }
        this.move(dt, { x: fx, y: fy }, worldRules);
    }

    move(dt, force, worldRules) {
        this.isThrusting = force.x !== 0 || force.y !== 0;
        updateNewtonian(this, dt, force, worldRules);
        const cap = this.state === SPRAAK_STATE.DASH
            ? this.getNormalShipSpeedCap() * SPRAAK_DASH_SPEED_MULTIPLIER
            : this.getNormalShipSpeedCap();
        const speed = Math.hypot(this.vx, this.vy);
        if (speed > cap) {
            this.vx = this.vx / speed * cap;
            this.vy = this.vy / speed * cap;
        }
    }

    draw(ctx, assets, camera) {
        if (this.isDead || this.isEliminated) return;
        ctx.save();
        camera.apply(ctx, this.x, this.y);
        this.drawShipHealthBar(ctx, { showShields: false });
        const chargeOffset = this.getChargeRenderOffset();
        ctx.translate(chargeOffset.x, chargeOffset.y);
        ctx.rotate(this.rotation);
        const size = this.radius * 3.6;
        if (assets.spraak) ctx.drawImage(assets.spraak, -size / 2, -size / 2, size, size);
        ctx.restore();
    }
}
