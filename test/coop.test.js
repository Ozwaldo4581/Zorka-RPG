import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { Game, RPG_DEBRIS_SCRAP_VALUE } from '../game.js';
import { createCoopSimulation } from '../coop/simulation.js';
import { applyAdventureView, startAdventureView } from '../coop/presentation.js';
import { createCoopTransport } from '../coop/transport.js';
import { VERSION } from '../coop/protocol.js';

const dt = 1 / 60;

test('headless solo and co-op preserve combat rewards and personal respawn timing', t => {
    assert.equal(globalThis.window, undefined);
    assert.equal(globalThis.document, undefined);
    t.mock.method(Math, 'random', () => 0.75);
    const solo = new Game(null, { headless: true });
    solo.startExperimentalMode();
    const coop = createCoopSimulation();
    coop.admit(1);

    const movement = [];
    for (const game of [solo, coop.game]) {
        const pilot = game.players.find(player => !player.isNPC);
        const enemy = game.players.find(player => player.isNPC);
        const originalAsteroid = game.asteroids[0];
        const initialX = pilot.x;
        pilot.spawnImmunityTimer = 0;
        if (game === solo) {
            pilot.controlMode = 'KEYBOARD';
            game.movementAxisMode = 'RELATIVE';
            game.keys.KeyW = true;
            game.mouse.x = 1200;
            game.mouse.y = 540;
            game.mouse.clicked = true;
            game.update(dt);
            game.keys.KeyW = false;
            game.mouse.clicked = false;
        } else {
            coop.step(dt, new Map([[1, { forward: -1, aim: 0, fire: true, axes: 'RELATIVE' }]]));
        }
        assert.ok(pilot.x > initialX);
        assert.equal(pilot.clipRounds, 11);
        assert.ok(pilot.shotTimer > 0);
        movement.push([pilot.x - initialX, pilot.vx, pilot.shotTimer]);
        const shot = game.projectiles.find(projectile => projectile.owner === pilot);
        assert.ok(shot);

        enemy.x = initialX + 350;
        enemy.y = pilot.y;
        enemy.spawnImmunityTimer = 0;
        const first = game.resolvePlayerDamage(enemy, 1, pilot);
        assert.equal(first.shieldsConsumed, 1);
        assert.equal(first.hpLost, 0);
        enemy.shieldCharges = 0;
        enemy.currentHP = 1;
        shot.x = enemy.x;
        shot.y = enemy.y;
        game.checkCollisions();
        assert.equal(enemy.isDead, true);
        assert.equal(pilot.totalXP, 100);
        assert.equal(game.players.includes(enemy), false);
        const debris = game.hazards.find(hazard => hazard.isDebris);
        assert.ok(debris);
        pilot.x = debris.x;
        pilot.y = debris.y;
        game.checkCollisions();
        assert.equal(pilot.scrap, 10 * RPG_DEBRIS_SCRAP_VALUE);
        assert.equal(game.hazards.includes(debris), false);

        pilot.scrap = 120;
        pilot.spawnImmunityTimer = 0;
        game.resolvePlayerDamage(pilot, 100, game.players.find(player => player.isNPC));
        assert.equal(pilot.isDead, true);
        assert.equal(pilot.scrap, 0);
        assert.equal(pilot.respawnTimer, 2);
        const step = () => game === solo ? game.update(dt) : coop.step(dt, new Map());
        for (let i = 0; i < 119; i++) step();
        assert.equal(pilot.isDead, true);
        step();
        step();
        assert.equal(pilot.isDead, false);
        assert.equal(pilot.totalXP, 100);
        assert.equal(game.players.find(player => player.isExperimentalSpawnSpecter).specterRecoveryScrap, 120);
        assert.equal(game.asteroids.includes(originalAsteroid), game === coop.game);
    }
    assert.deepEqual(movement[0], movement[1]);
});

test('host claim, four seats, resume takeover, late snapshot and shutdown', async t => {
    const origin = 'http://localhost:5173';
    const session = createCoopTransport({
        port: 0, origins: new Set([origin]), simulation: createCoopSimulation()
    });
    t.after(() => session.close());
    await once(session.server, 'listening');
    const endpoint = `ws://127.0.0.1:${session.server.address().port}`;
    async function join(overrides = {}) {
        const socket = new WebSocket(endpoint, { origin });
        await once(socket, 'open');
        const response = once(socket, 'message');
        socket.send(JSON.stringify({ type: 'join', version: VERSION, code: session.roomCode, ...overrides }));
        return { socket, result: JSON.parse((await response)[0]) };
    }
    assert.equal((await join()).result.reason, 'host-not-ready');
    const host = await join({ claim: session.hostClaim });
    assert.equal(host.result.type, 'admitted');
    const candidates = await Promise.all([join(), join(), join(), join()]);
    assert.equal(candidates.filter(({ result }) => result.type === 'admitted').length, 3);
    assert.equal(candidates.filter(({ result }) => result.reason === 'room-full').length, 1);
    assert.equal((await join({ version: VERSION + 1 })).result.reason, 'incompatible-build');
    const hostClosed = once(host.socket, 'close');
    const resumed = await join({ resume: host.result.resume });
    assert.equal(resumed.result.id, host.result.id);
    assert.equal(resumed.result.world.pilot, host.result.world.pilot);
    assert.equal(resumed.result.world.players.filter(player => player.pilot).length, 4);
    await hostClosed;
    let slowSnapshots = 0;
    resumed.socket.on('message', packet => {
        if (JSON.parse(packet).type === 'snapshot') slowSnapshots++;
    });
    const fast = candidates.find(({ result }) => result.type === 'admitted');
    let latestTick = fast.result.tick;
    for (let i = 0; i < 3; i++) {
        const next = once(fast.socket, 'message');
        fast.socket.send(JSON.stringify({ type: 'ack', tick: latestTick }));
        latestTick = JSON.parse((await next)[0]).tick;
    }
    assert.equal(slowSnapshots, 0);
    assert.ok(latestTick > resumed.result.tick);
    const recovered = once(resumed.socket, 'message');
    resumed.socket.send(JSON.stringify({ type: 'ack', tick: resumed.result.tick }));
    assert.ok(JSON.parse((await recovered)[0]).tick >= latestTick);
    const ended = once(resumed.socket, 'close');
    await session.close();
    assert.equal((await ended)[0], 1001);
});

test('allied shots, shared pickup and simultaneous deaths resolve independently', t => {
    t.mock.method(Math, 'random', () => 0.75);
    const simulation = createCoopSimulation();
    const { game } = simulation;
    for (let id = 1; id <= 4; id++) simulation.admit(id);
    const pilots = game.players.filter(player => !player.isNPC);
    const [first, second] = pilots;
    const npc = game.players.find(player => player.isNPC);
    assert.equal(game.isValidAimLockTarget(first, second), false);
    assert.equal(game.isHostileTarget(first, second), false);
    const satellite = game.hazards.find(hazard => hazard.isSatellite);
    assert.ok(satellite);
    assert.equal(game.isHostileTarget(satellite, second), true);
    second.spawnImmunityTimer = 0;
    assert.deepEqual(game.resolvePlayerDamage(second, 100, first), {
        died: false, hpLost: 0, shieldsConsumed: 0
    });

    const [pickup] = game.spawnDebrisBurst(first.x, first.y, first.roomId);
    game.checkCollisions();
    assert.equal(game.hazards.includes(pickup), false);
    assert.equal(pilots.reduce((total, player) => total + player.scrap, 0), RPG_DEBRIS_SCRAP_VALUE);

    for (const [index, pilot] of pilots.entries()) {
        pilot.scrap = (index + 1) * 100;
        pilot.spawnImmunityTimer = 0;
        game.resolvePlayerDamage(pilot, 100, npc);
        assert.equal(pilot.isDead, true);
    }
    for (let i = 0; i < 121; i++) simulation.step(dt, new Map());
    assert.ok(pilots.every(pilot => !pilot.isDead && pilot.scrap === 0));
    const recoveries = () => game.players.filter(player => player.isExperimentalSpawnSpecter);
    assert.equal(recoveries().length, 4);
    assert.equal(recoveries().find(specter => specter.recoveryPilotId === first.id).specterRecoveryScrap, 100);
    const secondRecovery = recoveries().find(specter => specter.recoveryPilotId === second.id);
    first.resetTransientLifeState();
    first.experimentalRespawnPhaseTimer = 0;
    first.spawnImmunityTimer = 0;
    first.scrap = 210;
    game.resolvePlayerDamage(first, 100, npc);
    for (let i = 0; i < 121; i++) simulation.step(dt, new Map());
    assert.equal(recoveries().length, 4);
    assert.ok(recoveries().includes(secondRecovery));
    assert.equal(recoveries().find(specter => specter.recoveryPilotId === first.id).specterRecoveryScrap, 210);
});

test('an expired shooter keeps projectile credit after another pilot takes the seat', t => {
    t.mock.method(Math, 'random', () => 0.75);
    const simulation = createCoopSimulation();
    simulation.admit(1);
    simulation.admit(2);
    const { game } = simulation;
    const shooter = game.players.find(player => player.id === -1);
    const npc = game.players.find(player => player.isNPC);
    shooter.spawnImmunityTimer = 0;
    game.handleFire(shooter.id);
    const shot = game.projectiles.find(projectile => projectile.owner === shooter);
    assert.ok(shot);
    simulation.expire(1);
    simulation.admit(3);
    assert.ok(game.projectiles.includes(shot));
    assert.equal(game.resolveExperimentalHumanKillCredit(npc, shot), shooter);
    npc.spawnImmunityTimer = 0;
    npc.currentHP = 1;
    npc.shieldCharges = 0;
    shot.x = npc.x;
    shot.y = npc.y;
    game.checkCollisions();
    assert.equal(npc.isDead, true);
    assert.equal(shooter.totalXP, 100);
    assert.equal(game.players.find(player => player.id === -3).totalXP, 0);
});

test('Adventure presentation hydrates the receiving pilot, locks, status and host effects', () => {
    const simulation = createCoopSimulation();
    simulation.admit(1);
    simulation.admit(2);
    const host = simulation.game;
    const local = host.players.find(player => player.id === -2);
    const enemy = host.players.find(player => player.isNPC);
    local.lockedAimTarget = enemy;
    local.clipRounds = 3;
    local.scrap = 25;
    host.createExplosion(enemy.x, enemy.y, 20, enemy.roomId);
    host.playSpatialEvent('laser_fire', local.x, local.y, local.roomId);
    const frame = JSON.parse(JSON.stringify(simulation.snapshot(2)));

    const view = new Game(null, { headless: true });
    startAdventureView(view);
    const pilot = applyAdventureView(view, frame);

    assert.equal(view.players[0], pilot);
    assert.equal(pilot.pilot, 2);
    assert.equal(pilot.getPrimaryAmmoState().ammo, 3);
    assert.equal(pilot.scrap, 25);
    assert.equal(pilot.lockedAimTarget, view.players.find(player => player.isNPC));
    assert.equal(view.camera.x, local.x);
    assert.equal(typeof view.vfx[0].draw, 'function');
    assert.equal(frame.events.at(-1).name, 'laser_fire');
    assert.equal(simulation.snapshot(2).events.at(-1).sequence, frame.events.at(-1).sequence);
    assert.equal(view.isInGameplayState(), false);
});
