import test from 'node:test';
import assert from 'node:assert/strict';

import { createCoopSimulation } from '../coop/simulation.js';
import { Player, NPC_TACTICAL_LOCK_MIN_DURATION } from '../entities/player.js';
import { Projectile } from '../entities/projectile.js';
import { Spraak } from '../entities/spraak.js';

const sector1 = 'experimental-room-1';
const sector2 = 'experimental-room-2';
const worldRules = { usesRooms: true, wrap: false };
const dt = 1 / 60;

function createNPC(x, y, id = 10) {
    return Object.assign(new Player(x, y, id, '#f00'), {
        roomId: sector2, isNPC: true, isOrdinaryExperimentalNPC: true,
        rotation: Math.PI / 2, aggressionLevel: 4, accuracyLevel: 5, spawnImmunityTimer: 0,
        npcBehaviorTimer: 20, npcThinkTimer: 20
    });
}

function createSpraak(x, y) {
    return Object.assign(new Spraak(x, y, 2, () => 1), { roomId: sector2, spawnImmunityTimer: 0 });
}

function encounter(distance = 400) {
    const npc = createNPC(1000, 1000);
    const target = Object.assign(new Player(1000 + distance, 1000), { roomId: sector2 });
    npc.npcTarget = target;
    return { npc, target };
}

function updateNPC(npc, target, seconds = dt, options = {}) {
    npc.update(seconds, { others: [target], worldRules, usesNPCCombatPatterns: true, ...options });
}

function assertBearing(ship, target) {
    const bearing = Math.atan2(target.y - ship.y, target.x - ship.x) + Math.PI / 2;
    assert.ok(Math.abs(Math.sin(ship.rotation - bearing)) < 1e-9);
    assert.ok(Math.cos(ship.rotation - bearing) > 0);
}

function place(game, player, roomId, x, y) {
    game.unindexExperimentalEntity('players', player);
    Object.assign(player, { roomId, x, y, vx: 0, vy: 0, previousX: x, previousY: y });
    game.indexExperimentalEntity('players', player);
}

test('idle NPCs prefer the pilot at the pursuit boundary and keep that target as Spraaks approach', t => {
    t.mock.method(Math, 'random', () => 0.3);
    const { npc, target: pilot } = encounter(4500);
    const spraak = createSpraak(npc.x + 650, npc.y);
    npc.npcTarget = null;
    npc.npcThinkTimer = 0;
    updateNPC(npc, pilot, dt, { others: [spraak, pilot] });
    assert.equal(npc.npcTarget, pilot);

    const closerSpraak = createSpraak(npc.x + 350, npc.y);
    npc.npcThinkTimer = 0;
    updateNPC(npc, pilot, dt, { others: [pilot, spraak, closerSpraak] });
    assert.equal(npc.npcTarget, pilot);
    assert.ok(npc.isThrusting);

    pilot.x = npc.x + 4501;
    assert.ok(npc.npcThinkTimer > dt);
    updateNPC(npc, pilot, dt, { others: [pilot, spraak, closerSpraak] });
    assert.equal(npc.npcTarget, closerSpraak);

    npc.npcThinkTimer = 0;
    updateNPC(npc, spraak, dt, { others: [spraak] });
    assert.equal(npc.npcTarget, spraak);
    assert.ok(npc.shouldFire);
});

test('pilot priority also applies during an ordinary ship pursuit when a Spraak is nearby', t => {
    t.mock.method(Math, 'random', () => 0.3);
    const { npc, target: pilot } = encounter(900);
    const ordinaryTarget = createNPC(npc.x + 200, npc.y, 11);
    const spraak = createSpraak(npc.x + 400, npc.y);
    npc.npcTarget = ordinaryTarget;
    updateNPC(npc, pilot, dt, { others: [ordinaryTarget, spraak, pilot] });
    assert.equal(npc.npcTarget, pilot);
});

test('NPCs pursuing a Spraak turn toward the pilot as soon as the pilot enters range', t => {
    t.mock.method(Math, 'random', () => 0.3);
    const { npc, target: pilot } = encounter(4501);
    const spraak = createSpraak(npc.x + 400, npc.y);
    Object.assign(npc, { npcTarget: null, npcThinkTimer: 0, rotation: 0 });
    const step = () => updateNPC(npc, pilot, dt, { others: [pilot, spraak] });
    step();
    assert.equal(npc.npcTarget, spraak);
    assert.ok(npc.isThrusting);
    assert.equal(npc.shouldFire, false);
    assert.ok(npc.npcThinkTimer > dt);
    const rotationWhilePursuingSpraak = npc.rotation;

    Object.assign(pilot, { x: npc.x, y: npc.y - 1200 });
    step();
    assert.equal(npc.npcTarget, pilot);
    assert.ok(npc.rotation < rotationWhilePursuingSpraak);
});

test('co-op NPCs drop an active Spraak attack as soon as an eligible pilot enters range', t => {
    let roll = 0.75;
    t.mock.method(Math, 'random', () => roll);
    const simulation = createCoopSimulation();
    const { game } = simulation;
    game.asteroidDensityLevel = 0;
    game.satelliteDensityLevel = 0;
    simulation.admit(1);
    simulation.admit(2);
    const [pilot, guest] = game.players.filter(ship => !ship.isNPC);
    const { bounds } = game.getExperimentalRoom(sector2);
    const cx = (bounds.left + bounds.right) / 2;
    const cy = (bounds.top + bounds.bottom) / 2;
    for (const ship of game.getExperimentalAreaEntities(sector2, 'players')) {
        game.unindexExperimentalEntity('players', ship);
        game.players.splice(game.players.indexOf(ship), 1);
    }
    const npc = createNPC(cx, cy, 200);
    const spraak = createSpraak(cx + 400, cy);
    for (const ship of [npc, spraak]) {
        game.players.push(ship);
        game.indexExperimentalEntity('players', ship);
    }
    place(game, pilot, sector2, cx + 150, cy + 150);
    place(game, guest, sector2, cx, cy - 900);
    pilot.color = npc.color;
    guest.phaseShifterTimer = 1;
    npc.npcThinkTimer = 0;

    roll = 0;
    simulation.step(dt, new Map());
    assert.equal(npc.npcTarget, spraak);
    assert.equal(npc.lockedAimTarget, spraak);
    assert.ok(game.projectiles.some(projectile => projectile.owner === npc));

    place(game, guest, sector2, cx - 4600, cy);
    guest.phaseShifterTimer = 0;
    simulation.step(dt, new Map());
    assert.equal(npc.npcTarget, spraak);
    assert.equal(npc.lockedAimTarget, spraak);
    assert.ok(npc.npcThinkTimer > dt);

    place(game, guest, sector2, cx, cy - 900);
    simulation.step(dt, new Map());
    assert.equal(npc.npcTarget, guest);
    assert.equal(npc.lockedAimTarget, null);
});

test('ordinary NPC rolls reach every attack pattern and remain stable between decisions', t => {
    let roll = 0;
    t.mock.method(Math, 'random', () => roll);
    for (const [value, pattern] of [[0.3, 'DIRECT'], [0.5, 'ORBIT'], [0.7, 'STRAFE'], [0.9, 'HIT_AND_RUN']]) {
        const { npc, target } = encounter();
        roll = value;
        updateNPC(npc, target);
        assert.equal(npc.npcAttackPattern, pattern);
        assert.ok(npc.shouldFire);
        assert.ok(npc.vx > 0);
        if (pattern === 'ORBIT' || pattern === 'STRAFE') assert.ok(npc.vy > 0);
        else assert.ok(Math.abs(npc.vy) < 1e-9);

        roll = pattern === 'DIRECT' ? 0.5 : 0.3;
        const timer = npc.npcAttackPatternTimer;
        updateNPC(npc, target);
        assert.equal(npc.npcAttackPattern, pattern);
        assert.equal(npc.npcAttackPatternTimer, timer - dt);
    }
});

test('strafe keeps its lateral direction for a timed pass and then reverses', t => {
    t.mock.method(Math, 'random', () => 0.7);
    const { npc, target } = encounter(325);
    updateNPC(npc, target, 0.1);
    const firstDirection = npc.npcAttackDirection;
    assert.ok(npc.vy > 0);
    npc.updateNPCAttackPattern(1.89, 325);
    assert.equal(npc.npcAttackDirection, firstDirection);
    Object.assign(npc, { x: 1000, y: 1000, vx: 0, vy: 0 });
    updateNPC(npc, target, 0.02);
    assert.equal(npc.npcAttackPattern, 'STRAFE');
    assert.equal(npc.npcAttackDirection, -firstDirection);
    assert.ok(npc.vy < 0);
    assert.ok(npc.shouldFire);
});

test('hit-and-run approaches, engages, retreats without firing, then returns', t => {
    t.mock.method(Math, 'random', () => 0.9);
    const { npc, target } = encounter(600);
    const step = seconds => {
        Object.assign(npc, { x: 1000, y: 1000, vx: 0, vy: 0 });
        updateNPC(npc, target, seconds);
    };
    step(dt);
    assert.equal(npc.npcHitAndRunPhase, 'APPROACH');
    assert.ok(npc.vx > 0 && !npc.shouldFire);
    target.x = 1400;
    step(dt);
    assert.equal(npc.npcHitAndRunPhase, 'ENGAGE');
    assert.ok(npc.shouldFire);
    step(1.25);
    assert.equal(npc.npcHitAndRunPhase, 'DISENGAGE');
    assert.ok(npc.vx < 0 && !npc.shouldFire);
    step(1.4);
    assert.equal(npc.npcHitAndRunPhase, 'REPOSITION');
    assert.ok(npc.vy > 0 && !npc.shouldFire);
    step(0.8);
    assert.equal(npc.npcHitAndRunPhase, 'APPROACH');
    step(dt);
    assert.equal(npc.npcHitAndRunPhase, 'ENGAGE');
    assert.ok(npc.shouldFire);
});

test('ordinary attack patterns preserve asteroid avoidance and unlocked accuracy', t => {
    let roll = 0.3;
    t.mock.method(Math, 'random', () => roll);
    const { npc, target } = encounter();
    const asteroid = { x: 1110, y: 1000, vx: 0, vy: 0, radius: 85, roomId: sector2 };
    updateNPC(npc, target, dt, { asteroids: [asteroid] });
    assert.ok(npc.vx < 0, 'collision avoidance wins over direct approach');

    roll = 0.9;
    const imprecise = encounter().npc;
    imprecise.accuracyLevel = 1;
    imprecise.npcAttackPatternTimer = 10;
    updateNPC(imprecise, imprecise.npcTarget, 0.1);
    assert.ok(imprecise.rotation > Math.PI / 2, 'low-accuracy aim still uses its normal offset');
    assert.equal(imprecise.aimLockActive, false);
});

test('tactical locks keep their owner, expire, and clear when combat conditions change', t => {
    t.mock.method(Math, 'random', () => 0);
    const { npc, target } = encounter();
    const ally = createNPC(1000, 1100, 11);
    const aimOptions = { isAimTargetValid: candidate => candidate === target };
    updateNPC(npc, target, dt, aimOptions);
    assert.equal(npc.lockedAimTarget, target);

    function shotFor(owner) {
        return Object.assign(new Projectile(owner.x, owner.y, 0, -1200, owner.color), {
            owner, roomId: sector2, isBallistic: true
        });
    }
    const shot = shotFor(npc);
    const unlockedShot = shotFor(ally);
    const guide = projectile => projectile.updateStandardHoming(0.1, [], [target], [], [], worldRules);
    assert.equal(guide(shot), true);
    assert.ok(shot.vx > 0);
    assert.equal(guide(unlockedShot), false);
    assert.equal(unlockedShot.vx, 0);

    target.y += 50;
    updateNPC(npc, target, 0, aimOptions);
    assertBearing(npc, target);
    updateNPC(npc, target, NPC_TACTICAL_LOCK_MIN_DURATION, aimOptions);
    assert.equal(npc.lockedAimTarget, null);
    assert.equal(guide(shot), false);
    updateNPC(npc, target, dt, aimOptions);
    assert.equal(npc.lockedAimTarget, null, 'an expired lock does not immediately reacquire');

    npc.npcTacticalLockCheckTimer = 0;
    updateNPC(npc, target, dt, aimOptions);
    assert.equal(npc.lockedAimTarget, target);
    updateNPC(npc, target, dt, { isAimTargetValid: () => false });
    assert.equal(npc.lockedAimTarget, null);

    npc.npcTacticalLockCheckTimer = 0;
    updateNPC(npc, target, dt, aimOptions);
    assert.equal(npc.lockedAimTarget, target);
    npc.npcBehaviorState = 'NO_FIRE';
    updateNPC(npc, target, dt, aimOptions);
    assert.equal(npc.lockedAimTarget, null);
    assert.equal(npc.shouldFire, false);

    Object.assign(npc, {
        x: 1000, y: 1000, vx: 0, vy: 0, npcBehaviorState: 'NORMAL', npcTacticalLockCheckTimer: 0,
        npcAttackPattern: 'HIT_AND_RUN', npcAttackPatternTimer: 4,
        npcHitAndRunPhase: 'ENGAGE', npcHitAndRunTimer: 2 * dt
    });
    updateNPC(npc, target, dt, aimOptions);
    assert.equal(npc.lockedAimTarget, target);
    updateNPC(npc, target, dt, aimOptions);
    assert.equal(npc.npcHitAndRunPhase, 'DISENGAGE');
    assert.equal(npc.lockedAimTarget, null);
});

test('ordinary personality overrides and Specter movement keep their existing behavior', t => {
    t.mock.method(Math, 'random', () => 0);
    const { npc, target } = encounter();
    npc.aggressionLevel = 1;
    npc.npcBehaviorTimer = 0;
    updateNPC(npc, target, dt, { isAimTargetValid: () => true });
    assert.equal(npc.npcBehaviorState, 'FLEE');
    assert.equal(npc.aimLockActive, false);
    assert.equal(npc.shouldFire, false);

    const specter = createNPC(1000, 1000, 11);
    Object.assign(specter, { isSpecter: true, isExperimentalFleeingNPC: true });
    updateNPC(specter, target, dt, { usesNPCCombatPatterns: false });
    assert.equal(specter.npcBehaviorState, 'FLEE');
    assert.equal(specter.npcTarget, target);
    assert.equal(specter.aimLockActive, false);
    assert.equal(specter.shouldFire, false);
});

test('co-op emits shots along updated NPC lock bearings and shares independent locks between pilots', t => {
    let roll = 0.75;
    t.mock.method(Math, 'random', () => roll);
    const simulation = createCoopSimulation();
    const { game } = simulation;
    game.asteroidDensityLevel = 0;
    game.satelliteDensityLevel = 0;
    simulation.admit(1);
    simulation.admit(2);
    const [pilot, guest] = game.players.filter(ship => !ship.isNPC);
    const { bounds } = game.getExperimentalRoom(sector2);
    const cx = (bounds.left + bounds.right) / 2;
    const cy = (bounds.top + bounds.bottom) / 2;
    for (const ship of game.getExperimentalAreaEntities(sector2, 'players')) {
        game.unindexExperimentalEntity('players', ship);
        game.players.splice(game.players.indexOf(ship), 1);
    }
    place(game, pilot, sector2, cx + 420, cy + 100);
    place(game, guest, sector2, cx - 420, cy + 100);
    const first = createNPC(cx + 100, cy, 200);
    const second = createNPC(cx - 100, cy, 201);
    for (const npc of [first, second]) {
        npc.npcThinkTimer = 0;
        npc.vy = 250;
        game.players.push(npc);
        game.indexExperimentalEntity('players', npc);
    }
    const fire = t.mock.method(first, 'fire', function () {
        assertBearing(this, pilot);
        return Player.prototype.fire.call(this);
    });
    roll = 0;
    simulation.step(dt, new Map());
    assert.equal(first.lockedAimTarget, pilot);
    assert.equal(second.lockedAimTarget, guest);
    assert.equal(fire.mock.callCount(), 1);
    assert.ok(game.projectiles.some(projectile => projectile.owner === first));
    const shipsSeenBy = id => simulation.snapshot(id).players.filter(ship => ship.isNPC && ship.color === first.color);
    assert.deepEqual(shipsSeenBy(1), shipsSeenBy(2));
    assert.deepEqual(shipsSeenBy(1).map(ship => ship.target), [simulation.snapshot(1).pilot, simulation.snapshot(2).pilot]);
    assert.ok(shipsSeenBy(1).every(ship => !Object.hasOwn(ship, 'npcTacticalLockTimer')));

    place(game, pilot, sector1, 4500, 2600);
    simulation.step(dt, new Map());
    assert.equal(first.lockedAimTarget, null);
    assert.equal(second.lockedAimTarget, guest);
    simulation.expire(2);
    assert.equal(second.lockedAimTarget, null);
});
