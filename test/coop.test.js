import assert from 'node:assert/strict';
import { on, once } from 'node:events';
import { performance } from 'node:perf_hooks';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { Asteroid } from '../entities/asteroid.js';
import { Player } from '../entities/player.js';
import { Projectile } from '../entities/projectile.js';
import { Game, PLAYER_COLORS, RPG_DEBRIS_SCRAP_VALUE } from '../game.js';
import { createCoopSimulation } from '../coop/simulation.js';
import { applyAdventureView, playAdventureEvent, startAdventureView } from '../coop/presentation.js';
import { createCoopShipMotion } from '../coop/ship-motion.js';
import { createCoopTransport } from '../coop/transport.js';
import { RECONNECT_MS, validInput, VERSION } from '../coop/protocol.js';
import { unpackAdventureSnapshot } from '../coop/snapshot-codec.js';
import { HUD } from '../ui/hud.js';
import { ADVENTURE_SHOP, EXPERIMENTAL_SHORTCUT_ID } from '../world/experimental_rooms.js';

const dt = 1 / 60;

const neutralInput = {
    type: 'input', seq: 0, forward: 0, strafe: 0, trigger: 0, controller: false, touch: false,
    hook: false, aim: null, controllerAim: null, distance: 0, axes: 'ABSOLUTE', fire: false, magnet: false,
    cancelBrake: false, mouseLock: null
};

function assertAngle(actual, expected) {
    const delta = actual - expected;
    assert.ok(Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta))) < 1e-9,
        `expected angle ${expected}, got ${actual}`);
}

function placeInArea(game, pilot, roomId, x, y) {
    game.unindexExperimentalEntity('players', pilot);
    Object.assign(pilot, { roomId, x, y });
    game.indexExperimentalEntity('players', pilot);
}

test('recipient snapshots prefetch at open entrances and remove entities after departing', () => {
    const simulation = createCoopSimulation();
    simulation.admit(1);
    simulation.admit(2);
    const { game } = simulation;
    const [pilot, guest] = game.players.filter(player => !player.isNPC);
    const sector1 = 'experimental-room-1';
    const sector2 = 'experimental-room-2';
    const hallway = 'experimental-hallway-1-2';
    placeInArea(game, guest, sector2, 4800, 9900);
    game.createExplosion(4800, 9900, 20, sector2);
    game.playSpatialEvent('laser_fire', 4800, 9900, sector2);

    const start = simulation.snapshot(1);
    const guestFrame = simulation.snapshot(2);
    assert.deepEqual(start.areaIds, [sector1]);
    assert.equal(start.players.some(player => player.pilot === 2), false);
    assert.deepEqual(start.events, []);
    assert.equal(start.eventCursor, guestFrame.eventCursor);
    assert.equal(guestFrame.events.at(-1).roomId, sector2);
    const guestId = guestFrame.pilot;
    game.onCoopPresentationEvent({ type: 'damage', combat: true, attacker: pilot.id, roomId: sector2 });
    assert.equal(simulation.snapshot(1).events.at(-1).attacker, pilot.id);

    placeInArea(game, pilot, hallway, 4800, 8700);
    const near = simulation.snapshot(1);
    assert.deepEqual(near.areaIds, [hallway, sector2]);
    assert.equal(near.players.find(player => player.pilot === 2).id, guestId);
    assert.equal(near.vfx.length, 1);
    const view = new Game(null, { headless: true });
    startAdventureView(view);
    applyAdventureView(view, near);
    assert.deepEqual(view.getExperimentalActiveAreaIds(), new Set([hallway, sector2]));

    placeInArea(game, pilot, sector1, 4800, 5375);
    const departed = simulation.snapshot(1);
    assert.deepEqual(departed.areaIds, [sector1, hallway]);
    applyAdventureView(view, departed);
    assert.equal(view.players.some(player => player.id === guestId), false);
    assert.equal(view.experimentalAreaIndexes.get(sector2).players.size, 0);
    assert.equal(view.vfx.length, 0);
    assert.equal(simulation.snapshot(2).pilot, guestId);
});

test('co-op draws tactical indicators from the pilot’s room and only the owner on the world map', () => {
    const simulation = createCoopSimulation();
    for (const id of [1, 2, 3]) simulation.admit(id);
    const { game } = simulation;
    const [owner, wingmate, scout] = game.players.filter(player => !player.isNPC);
    const [ownerColor, wingmateColor, scoutColor] = PLAYER_COLORS;
    owner.color = ownerColor;
    wingmate.color = wingmateColor;
    scout.color = scoutColor;
    const roomId = owner.roomId;
    const hallway = 'experimental-hallway-1-2';
    placeInArea(game, owner, roomId, 4800, 5375);
    placeInArea(game, scout, hallway, 4800, 5750);
    game.spawnAsteroid('small', 3700, 4900, roomId);
    game.spawnSpaceDebris(roomId, { x: 4300, y: 4900 });

    const frame = JSON.parse(JSON.stringify(simulation.snapshot(1)));
    assert.ok(frame.players.some(player => player.pilot === 3 && player.roomId === hallway));

    const canvasRecorder = () => ({
        colors: [],
        clearRect() {}, save() {}, restore() {}, fillRect() {}, strokeRect() {}, rect() {}, clip() {},
        moveTo() {}, lineTo() {}, stroke() {},
        beginPath() { this.hasMarker = false; },
        arc() { this.hasMarker = true; },
        fill() { if (this.hasMarker) this.colors.push(this.fillStyle); }
    });
    const view = new Game(null, { headless: true });
    startAdventureView(view);
    applyAdventureView(view, frame);
    Object.assign(view, {
        assets: {}, ctx: canvasRecorder(), hudPointerType: 'mouse',
        worldMapCanvas: { hidden: false, width: 1366, height: 768 }, worldMapContext: canvasRecorder(),
        hud: Object.assign(new HUD(), { drawScoreboard() {}, drawPowerUpMeter() {}, drawXPBar() {}, drawSpeedMeter() {} }),
        drawSingleScreen() {}, drawExperimentalMessages() {}
    });
    view.drawCoopFrame(0);

    assert.ok(view.ctx.colors.includes(ownerColor), 'local pilot');
    assert.ok(view.ctx.colors.includes(wingmateColor), 'current-room pilot');
    assert.ok(view.ctx.colors.includes('#444'), 'current-room asteroid');
    assert.ok(view.ctx.colors.includes('#888'), 'current-room hazard');
    assert.ok(!view.ctx.colors.includes(scoutColor), 'prefetched adjacent-room pilot stays off the minimap');
    assert.deepEqual(view.worldMapContext.colors, [ownerColor]);
});

test('a relevant projectile keeps its owner identity after the owner leaves and expires', () => {
    const simulation = createCoopSimulation();
    simulation.admit(1);
    simulation.admit(2);
    const { game } = simulation;
    const [pilot, guest] = game.players.filter(player => !player.isNPC);
    const shot = Object.assign(new Projectile(pilot.x + 100, pilot.y, 1, 0), {
        owner: guest, roomId: pilot.roomId
    });
    game.addProjectile(shot);
    const first = simulation.snapshot(1);
    const ownerId = first.projectiles[0].owner;
    assert.equal(first.players.some(player => player.id === ownerId), true);
    placeInArea(game, guest, 'experimental-room-2', 4800, 9900);
    simulation.expire(2);
    const frame = simulation.snapshot(1);
    assert.equal(frame.projectiles[0].id, first.projectiles[0].id);
    assert.equal(frame.projectiles[0].owner, ownerId);
    assert.equal(frame.players.some(player => player.id === ownerId), false);
    assert.equal(frame.references.find(owner => owner.id === ownerId).roomId, guest.roomId);

    const view = new Game(null, { headless: true });
    startAdventureView(view);
    applyAdventureView(view, frame);
    assert.equal(view.projectiles[0].owner.id, ownerId);
    assert.equal(view.experimentalAreaIndexes.get(guest.roomId).players.size, 0);
});

test('maximum density co-op snapshots fit a populated shared sector without sending NPC inventories', t => {
    t.mock.method(Math, 'random', () => 0.25);
    const simulation = createCoopSimulation();
    const { game } = simulation;
    game.asteroidDensityLevel = 5;
    const roomId = 'experimental-room-8';
    for (let id = 1; id <= 4; id++) {
        simulation.admit(id);
        placeInArea(game, game.players.find(player => player.id === -id), roomId, 18400, 2700);
    }
    const owner = game.getHumanPlayer();
    owner.unlockedShortcutIds = new Set(Object.values(EXPERIMENTAL_SHORTCUT_ID));
    for (let index = 0; index < 100; index++) {
        game.addProjectile(Object.assign(new Projectile(18000 + index * 8, 2700, 1, 0), { owner, roomId }));
    }
    const frame = simulation.snapshot(1);
    assert.deepEqual(frame.unlockedShortcutIds, Object.values(EXPERIMENTAL_SHORTCUT_ID));
    assert.equal(frame.players.filter(player => player.pilot).length, 4);
    assert.equal(frame.players.filter(player => player.isNPC && player.entityType !== 'SPRAAK').length, 15);
    assert.ok(frame.players.filter(player => player.entityType === 'SPRAAK').length > 150);
    assert.equal(frame.projectiles.length, 100);
    assert.ok(frame.players.filter(player => player.isNPC).every(player => !Object.hasOwn(player, 'weaponPurchaseTiers')));
    assert.ok(Buffer.byteLength(JSON.stringify({ type: 'snapshot', tick: 1, world: frame })) < 128 * 1024);
});

test('dense combat sends a lossless compact snapshot within the unchanged wire limit', async t => {
    t.mock.method(Math, 'random', () => 0.25);
    const simulation = createCoopSimulation();
    const { game } = simulation;
    const sector8 = 'experimental-room-8';
    game.asteroidDensityLevel = 5;
    for (let id = 1; id <= 4; id++) {
        simulation.admit(id);
        placeInArea(game, game.players.find(player => player.id === -id), sector8, 18400, 2700);
    }
    const owner = game.getHumanPlayer();
    const target = game.getExperimentalAreaEntities(sector8, 'players').find(player => player.isNPC);
    owner.lockedAimTarget = target;
    for (let index = 0; index < 150; index++) {
        game.addProjectile(Object.assign(new Projectile(18000 + index * 8, 2700, 1, 0), {
            owner, roomId: sector8, isMissile: index === 0
        }));
    }
    // Fragmentation, debris and shots coexist late in a max-density fight.
    game.spawnDebrisBurst(18000, 2700, sector8, 280);
    game.createFloatingText('+10 Scrap', owner.x, owner.y, owner.color, sector8);
    const expected = JSON.parse(JSON.stringify(simulation.snapshot(1)));
    assert.ok(Buffer.byteLength(JSON.stringify(expected)) > 128 * 1024);

    const origin = 'http://localhost:5173';
    const host = createCoopTransport({
        port: 0, origins: new Set([origin]),
        simulation: { admit() {}, expire() {}, step() {}, snapshot: simulation.snapshot }
    });
    t.after(() => host.close());
    await once(host.server, 'listening');
    const socket = new WebSocket(`ws://127.0.0.1:${host.server.address().port}`, { origin });
    await once(socket, 'open');
    const first = once(socket, 'message');
    socket.send(JSON.stringify({ type: 'join', version: VERSION, code: host.roomCode, claim: host.hostClaim }));
    const [packet] = await first;
    const frame = JSON.parse(packet);
    assert.equal(frame.type, 'admitted');
    assert.equal(frame.compact, true);
    assert.ok(packet.length < 128 * 1024);
    const decoded = unpackAdventureSnapshot(frame.world);
    assert.deepEqual(decoded, expected);

    const view = new Game(null, { headless: true });
    startAdventureView(view);
    const pilot = applyAdventureView(view, decoded);
    assert.equal(pilot.lockedAimTarget.name, target.name);
    assert.equal(view.projectiles[0].owner, pilot);
    assert.equal(view.projectiles[0].isMissile, true);
    assert.equal(view.vfx.at(-1).text, '+10 Scrap');
});

test('only unacknowledged relevant combat events repeat on the wire', { timeout: 5000 }, async t => {
    const simulation = createCoopSimulation();
    const origin = 'http://localhost:5173';
    const room = createCoopTransport({
        port: 0, origins: new Set([origin]), simulation: { ...simulation, step() {} }
    });
    t.after(() => room.close());
    await once(room.server, 'listening');
    const socket = new WebSocket(`ws://127.0.0.1:${room.server.address().port}`, { origin });
    await once(socket, 'open');
    const messages = on(socket, 'message', { signal: t.signal });
    t.after(() => messages.return());
    const next = async () => JSON.parse((await messages.next()).value[0]);
    const ack = frame => socket.send(JSON.stringify({ type: 'ack', tick: frame.tick }));
    const push = name => simulation.game.onCoopPresentationEvent({
        type: 'spatial', name, roomId: 'experimental-room-1', x: 100, y: 100
    });
    push('historical');
    socket.send(JSON.stringify({ type: 'join', version: VERSION, code: room.roomCode, claim: room.hostClaim }));
    const admission = await next();
    assert.equal(admission.type, 'admitted');
    assert.deepEqual(admission.world.events, []);
    ack(admission);
    let frame;
    do {
        frame = await next();
        ack(frame);
    } while (frame.world.events.length);
    push('first');
    do { frame = await next(); } while (!frame.world.events.some(event => event.name === 'first'));
    assert.deepEqual(frame.world.events.map(event => event.name), ['first']);
    const repeated = await next();
    assert.deepEqual(repeated.world.events.map(event => event.name), ['first']);
    ack(repeated);
    push('next');
    do { frame = await next(); } while (frame.world.events.some(event => event.name === 'first')
        || !frame.world.events.some(event => event.name === 'next'));
    assert.deepEqual(frame.world.events.map(event => event.name), ['next']);
    assert.equal(frame.world.eventCursor, admission.world.eventCursor + 2);
});

function addCombatTarget(game) {
    const pilot = game.getHumanPlayer();
    const hostileColor = PLAYER_COLORS.find(color => color !== pilot.color);
    const target = new Player(pilot.x + 350, pilot.y, 99, hostileColor);
    Object.assign(target, { isNPC: true, isOrdinaryExperimentalNPC: true, roomId: pilot.roomId });
    target.initializeNPCLevel(1);
    game.configurePlayerShields(target);
    game.players.push(target);
    game.indexExperimentalEntity('players', target);
    return target;
}

test('co-op shop validates all purchases while simulation and the other pilot keep moving', t => {
    t.mock.method(Math, 'random', () => 0.75);
    const session = createCoopSimulation();
    session.admit(1);
    session.admit(2);
    const { game } = session;
    const [buyer, guest] = game.players.filter(player => !player.isNPC);
    buyer.scrap = guest.scrap = 1100;
    Object.assign(buyer, { x: ADVENTURE_SHOP.x, y: ADVENTURE_SHOP.y, spawnImmunityTimer: 0 });
    const orbit = game.asteroids[0].orbit;
    const phase = orbit.phase;
    const guestX = guest.x;
    const startingHeading = buyer.rotation;
    const startingAmmo = buyer.clipRounds;
    const satellite = game.hazards[0];
    Object.assign(satellite, { x: buyer.x, y: buyer.y, vx: 0, vy: 0 });
    const health = buyer.currentHP + buyer.shieldCharges;
    assert.equal(session.snapshot(1).shopAvailable, true);
    assert.equal(session.snapshot(2).shopAvailable, false);

    const obsoleteBrakePurchase = 'utility:Emergency Break';
    assert.equal(validInput({ ...neutralInput, action: obsoleteBrakePurchase, shopOpen: true }), true);
    const purchaseActions = [obsoleteBrakePurchase, 'weapon:Antigun', 'select:Antigun', 'utility:Boost', 'modify:shield']
        .map(value => ({ value }));
    session.step(dt, new Map([
        [1, { shopOpen: true, forward: -1, fire: true, aim: 1, axes: 'ABSOLUTE',
            actions: [...purchaseActions, { value: 'ability:Space' }, { value: 'fire-press' }] }],
        [2, { strafe: 1, aim: 0, axes: 'ABSOLUTE', actions: purchaseActions }]
    ]));
    assert.deepEqual([buyer.scrap, buyer.equippedPrimaryGun, buyer.ownsUtility('Boost'), buyer.shipUpgrades.shield],
        [0, 'Antigun', true, 1]);
    assert.equal(Boolean(buyer.purchasedUtilities['Emergency Break']), false);
    assert.deepEqual([guest.scrap, guest.equippedPrimaryGun, guest.ownsUtility('Boost'), guest.shipUpgrades.shield],
        [1100, 'Ballistic', false, 0]);
    assert.ok(guest.x > guestX);
    assert.equal(buyer.isThrusting, false);
    assert.equal(buyer.rotation, startingHeading);
    assert.equal(buyer.clipRounds, startingAmmo);
    assert.equal(buyer.boostTimer, 0);
    assert.notEqual(orbit.phase, phase);
    assert.ok(buyer.currentHP + buyer.shieldCharges < health + 1);
});

test('co-op protocol validates independent lock directions and preserves movement limits', () => {
    const input = { ...neutralInput, shopOpen: true };
    assert.equal(validInput({ ...input, action: 'utility:Boost' }), true);
    assert.equal(validInput({ ...input, action: 'round' }), false);
    assert.equal(validInput({ ...input, shopOpen: 'true' }), false);
    assert.equal(validInput({ ...input, cancelBrake: undefined }), false);
    assert.equal(validInput({ ...input, forward: 1.01 }), false);
    assert.equal(validInput({ ...input, strafe: -1.01 }), false);
    assert.equal(validInput({ ...input, distance: 4097 }), false);
    assert.equal(validInput({ ...input, aim: Math.PI + 0.01 }), false);
    assert.equal(validInput({ ...input, controllerAim: NaN }), false);
    assert.equal(validInput({ ...input, mouseLock: { aim: -Math.PI, distance: 4096 } }), true);
    assert.equal(validInput({ ...input, mouseLock: { aim: 0, distance: 0 } }), true);
    for (const mouseLock of [
        undefined, true, [], {}, { aim: Infinity, distance: 0 }, { aim: 0, distance: -1 },
        { aim: 0, distance: 4097 }, { aim: 0, distance: '350' }
    ]) assert.equal(validInput({ ...input, mouseLock }), false);
    assert.equal(validInput({ ...input, action: 'lock', lockAim: Math.PI, distance: 350 }), true);
    assert.equal(validInput({ ...input, action: 'lock', lockAim: null }), false);
    assert.equal(validInput({ ...input, action: 'lock' }), false);
    assert.equal(validInput({ ...input, action: 'lt-press', lockAim: null }), false);
    assert.equal(validInput({ ...input, action: 'lt-press', lockAim: null, controller: true }), true);
    assert.equal(validInput({ ...input, action: 'lt-press', lockAim: -Math.PI, controller: true, trigger: 0.5 }), true);
    assert.equal(validInput({ ...input, action: 'lt-press', lockAim: Infinity, controller: true }), false);
    assert.equal(validInput({ ...input, action: 'lt-release', lockAim: 0 }), false);
    assert.equal(validInput({ ...input, action: 'controller-lost' }), true);
    assert.equal(validInput({ ...input, action: 'reset' }), true);
});

test('co-op transport keeps ordered lock edges and reset drops only unprocessed flight', { timeout: 5000 }, async t => {
    let clock = 0;
    t.mock.method(performance, 'now', () => clock);
    const origin = 'http://localhost:5173';
    let didStep;
    const session = createCoopTransport({
        port: 0, origins: new Set([origin]),
        simulation: {
            admit() {}, expire() {}, snapshot() { return { eventCursor: 0 }; },
            step(_dt, inputs) { didStep?.(inputs.get(1)); }
        }
    });
    t.after(() => session.close());
    await once(session.server, 'listening');
    const socket = new WebSocket(`ws://127.0.0.1:${session.server.address().port}`, { origin });
    await once(socket, 'open');
    const admitted = once(socket, 'message');
    socket.send(JSON.stringify({ type: 'join', version: VERSION, code: session.roomCode, claim: session.hostClaim }));
    assert.equal(JSON.parse((await admitted)[0]).type, 'admitted');
    const [hostSocket] = session.server.clients;
    let seq = 0;
    async function sendBatch(...packets) {
        const lastSeq = seq + packets.length - 1;
        const received = new Promise(resolve => {
            function onPacket(data) {
                if (JSON.parse(data).seq !== lastSeq) return;
                hostSocket.off('message', onPacket);
                resolve();
            }
            hostSocket.on('message', onPacket);
        });
        for (const input of packets) socket.send(JSON.stringify({ ...neutralInput, ...input, seq: seq++ }));
        await received;
        const step = new Promise(resolve => { didStep = resolve; });
        clock += 17;
        return step;
    }

    const ordered = await sendBatch({ action: 'lt-release', controller: true, trigger: 0.25 },
        { action: 'lt-press', lockAim: Math.PI / 2, controller: true, trigger: 0.7 },
        { action: 'lock', lockAim: Math.PI, distance: 750, aim: -Math.PI / 2,
            mouseLock: { aim: Math.PI, distance: 750 } },
        { aim: 0.2, controller: true, trigger: 0.7, controllerAim: -Math.PI / 2,
            mouseLock: { aim: 1.4, distance: 650 } });
    assert.equal(ordered.aim, 0.2);
    assert.equal(ordered.controllerAim, -Math.PI / 2);
    assert.equal(ordered.controller, true);
    assert.deepEqual(ordered.mouseLock, { aim: 1.4, distance: 650 });
    assert.deepEqual(ordered.actions, [{ value: 'lt-release' }, { value: 'lt-press', lockAim: Math.PI / 2 },
        { value: 'lock', lockAim: Math.PI, distance: 750 }]);

    const released = await sendBatch({ action: 'lock', lockAim: 0, distance: 750 },
        { action: 'lt-press', lockAim: null, controller: true, trigger: 0.7 },
        { action: 'missile' }, { action: 'unlock' }, { action: 'lt-release', controller: true, trigger: 0.25 });
    assert.deepEqual(released.actions, [{ value: 'missile' }, { value: 'unlock' }, { value: 'lt-release' }]);
    assert.equal(released.mouseLock, null);
    const disconnected = await sendBatch({ action: 'lt-press', lockAim: 1, controller: true, trigger: 0.7 },
        { action: 'lock', lockAim: 2, distance: 500 }, { action: 'controller-lost' });
    assert.deepEqual(disconnected.actions, [{ value: 'lock', lockAim: 2, distance: 500 }, { value: 'controller-lost' }]);

    const reset = await sendBatch({ action: 'ability:Space' }, { action: 'utility:Boost', shopOpen: true },
        { action: 'reset', forward: -1, aim: 1, controllerAim: 0, controller: true, trigger: 1,
            cancelBrake: true, fire: true, hook: true, magnet: true, mouseLock: { aim: 1, distance: 350 } });
    assert.deepEqual(reset.actions, [{ value: 'utility:Boost' }, { value: 'reset' }]);
    assert.deepEqual([reset.forward, reset.aim, reset.controllerAim, reset.trigger,
        reset.cancelBrake, reset.fire, reset.hook, reset.magnet], [0, null, null, 0, false, false, false, false]);
    assert.equal(reset.controller, true);
    assert.equal(reset.mouseLock, null);
});

test('co-op preserves the initialized world when the final seat expires', () => {
    const session = createCoopSimulation();
    const { game } = session;
    game.asteroidDensityLevel = 0;
    game.satelliteDensityLevel = 0;
    session.admit(1);
    const areas = game.experimentalRooms;
    session.expire(1);
    assert.equal(game.players.filter(player => !player.isNPC).length, 0);
    session.admit(2);
    assert.equal(game.experimentalRooms, areas);
    assert.equal(game.getHumanPlayer().id, -2);
});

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
        const enemy = addCombatTarget(game);
        const originalAsteroid = game.asteroids[0];
        const initialX = pilot.x;
        const initialRounds = pilot.clipRounds;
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
        assert.equal(pilot.clipRounds, initialRounds - 1);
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
        game.resolvePlayerDamage(pilot, 100, enemy);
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
        assert.equal(game.asteroids.includes(originalAsteroid), true);
    }
    assert.deepEqual(movement[0], movement[1]);
});

test('host claim, four seats, resume takeover, late snapshot and shutdown', { timeout: 5000 }, async t => {
    const origin = 'http://localhost:5173';
    const session = createCoopTransport({
        port: 0, origins: new Set([origin]), simulation: createCoopSimulation()
    });
    t.after(() => session.close());
    await once(session.server, 'listening');
    const endpoint = `ws://127.0.0.1:${session.server.address().port}`;
    async function join(overrides = {}, observe = null) {
        const socket = new WebSocket(endpoint, { origin });
        if (observe) socket.on('message', observe);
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
    assert.equal((await join({ version: VERSION - 1 })).result.reason, 'incompatible-build');
    assert.equal((await join({ version: VERSION + 1 })).result.reason, 'incompatible-build');
    const hostClosed = once(host.socket, 'close');
    const slow = [];
    const windowFilled = Promise.withResolvers();
    const resumed = await join({ resume: host.result.resume }, packet => {
        const message = JSON.parse(packet);
        if (message.type === 'snapshot') {
            slow.push(message.tick);
            if (slow.length === 3) windowFilled.resolve();
        }
    });
    assert.equal(resumed.result.id, host.result.id);
    assert.equal(resumed.result.world.pilot, host.result.world.pilot);
    assert.equal(resumed.result.world.players.filter(player => player.pilot).length, 4);
    await hostClosed;
    const fast = await join({ resume: candidates.find(({ result }) => result.type === 'admitted').result.resume });
    await windowFilled.promise;
    const lastUnacknowledgedTick = slow.at(-1);
    const fastFrames = on(fast.socket, 'message', { signal: t.signal });
    fast.socket.send(JSON.stringify({ type: 'ack', tick: fast.result.tick }));
    // The fast pilot proves that the host continues sending new world states
    // while the slow pilot's window is full.
    for await (const [packet] of fastFrames) {
        const message = JSON.parse(packet);
        assert.equal(message.type, 'snapshot');
        fast.socket.send(JSON.stringify({ type: 'ack', tick: message.tick }));
        if (message.tick >= lastUnacknowledgedTick + 6) break;
    }
    assert.equal(slow.length, 3, 'admission counts toward the four-frame window');

    // Acknowledge the newest received frame. The skipped world states should
    // never be sent once the receiver opens its window.
    const recovered = once(resumed.socket, 'message');
    resumed.socket.send(JSON.stringify({ type: 'ack', tick: slow.at(-1) }));
    const latest = JSON.parse((await recovered)[0]);
    assert.equal(latest.type, 'snapshot');
    assert.ok(latest.tick > slow[2] + 2);

    const ended = once(resumed.socket, 'close');
    await session.close();
    assert.equal((await ended)[0], 1001);
});

test('co-op input timeout and last-pilot disconnect clear locks before resume', { timeout: 5000 }, async t => {
    const origin = 'http://localhost:5173';
    const simulation = createCoopSimulation();
    const session = createCoopTransport({ port: 0, origins: new Set([origin]), simulation });
    t.after(() => session.close());
    await once(session.server, 'listening');
    const join = async credentials => {
        const socket = new WebSocket(`ws://127.0.0.1:${session.server.address().port}`, { origin });
        await once(socket, 'open');
        const first = once(socket, 'message');
        socket.send(JSON.stringify({ type: 'join', code: session.roomCode, version: VERSION, ...credentials }));
        return { socket, admitted: JSON.parse((await first)[0]) };
    };
    const { socket, admitted } = await join({ claim: session.hostClaim });
    const read = frame => (frame.compact ? unpackAdventureSnapshot(frame.world) : frame.world)
        .players.find(pilot => pilot.pilot === admitted.id);
    const waitForLock = async active => {
        for await (const [packet] of on(socket, 'message', { signal: t.signal })) {
            const frame = JSON.parse(packet);
            socket.send(JSON.stringify({ type: 'ack', tick: frame.tick }));
            if (Boolean(read(frame).target) === active) return;
        }
    };
    const pilot = simulation.game.getHumanPlayer();
    const target = addCombatTarget(simulation.game);
    pilot.purchasedUtilities['Scrap Magnet'] = true;
    pilot.purchasedUtilities['Beam Hook'] = true;
    const sendLock = seq => socket.send(JSON.stringify({ ...neutralInput, seq, action: 'lock',
        aim: 0, lockAim: 0, distance: 350, mouseLock: { aim: 0, distance: 350 }, hook: true, magnet: true }));
    socket.send(JSON.stringify({ type: 'ack', tick: admitted.tick }));
    sendLock(0);
    await waitForLock(true);
    assert.equal(pilot.lockedAimTarget, target);
    assert.equal(pilot.scrapMagnetActive, true);
    assert.equal(pilot.beamHookTarget, target);
    await waitForLock(false);
    assert.equal(pilot.lockedAimTarget, null);
    assert.equal(pilot.scrapMagnetActive, false);
    assert.equal(pilot.beamHookTarget, null);

    sendLock(1);
    await waitForLock(true);
    const disconnected = once([...session.server.clients][0], 'close');
    socket.close();
    await disconnected;
    assert.equal(pilot.lockedAimTarget, null);
    assert.equal(pilot.scrapMagnetActive, false);
    assert.equal(pilot.beamHookTarget, null);
    const resumed = await join({ resume: admitted.resume });
    assert.equal(resumed.admitted.id, admitted.id);
    assert.equal(read(resumed.admitted).target, undefined);
});

test('two co-op pilots at the same shortcut receive their own access, feedback and area handoffs', () => {
    const simulation = createCoopSimulation();
    simulation.admit(1);
    simulation.admit(2);
    const { game } = simulation;
    const [pilot, guest] = game.players.filter(player => !player.isNPC);
    const blue = EXPERIMENTAL_SHORTCUT_ID.SECTOR_1_TO_4;
    const hallway = game.experimentalRooms.find(area => area.shortcut?.id === blue).id;
    const sector1 = 'experimental-room-1';
    const sector4 = 'experimental-room-4';
    const source = game.experimentalDoors.find(door => door.shortcutId === blue && door.shortcutRole === 'LOCKED_SOURCE');
    const step = (count = 1) => { for (let i = 0; i < count; i++) simulation.step(dt, new Map()); };
    const takeView = id => {
        const frame = JSON.parse(JSON.stringify(simulation.snapshot(id)));
        const view = new Game(null, { headless: true });
        startAdventureView(view);
        const owner = applyAdventureView(view, frame);
        for (const event of frame.events.filter(event => event.type === 'shortcut')) playAdventureEvent(view, event, owner);
        return { frame, view, owner };
    };
    placeInArea(game, pilot, sector4, -4075, 2700);
    step();
    assert.deepEqual([...pilot.unlockedShortcutIds], [blue]);
    assert.equal(guest.unlockedShortcutIds.size, 0);
    placeInArea(game, pilot, sector1, 45, 2600);
    placeInArea(game, guest, sector1, 45, 2800);
    step();

    const first = takeView(1);
    const second = takeView(2);
    assert.deepEqual(first.frame.unlockedShortcutIds, [blue]);
    assert.deepEqual(second.frame.unlockedShortcutIds, []);
    assert.ok(first.frame.players.every(record => !Object.hasOwn(record, 'unlockedShortcutIds')));
    assert.equal(first.frame.areaIds.includes(hallway), true);
    assert.equal(second.frame.areaIds.includes(hallway), false);
    assert.equal(first.view.getExperimentalLockedShortcutDoors().some(door => door.id === source.id), false);
    assert.equal(second.view.getExperimentalLockedShortcutDoors().some(door => door.id === source.id), true);
    assert.deepEqual(first.view.experimentalObjectiveMessage.lines, ['Shortcut to Sector 1 opened.']);
    assert.deepEqual(second.view.experimentalObjectiveMessage.lines, ['Door opens from other side']);
    assert.equal(second.frame.events.some(event => event.type === 'shortcut' && event.pilot === pilot.id), false);
    Object.assign(second.owner, { roomId: sector4, x: -4075, y: 2700 });
    second.view.updateExperimentalShortcutInteraction(second.owner);
    assert.equal(second.owner.unlockedShortcutIds.size, 0);

    // Both ships charge the same opening, with the locked guest following.
    // Host input may include unknown properties, but the host owns position and progression.
    Object.assign(pilot, { x: 45, y: 2700, vx: -800, vy: 0 });
    Object.assign(guest, { x: 125, y: 2700, vx: -800, vy: 0 });
    const forged = { ...neutralInput, strafe: -1, aim: 0, cancelBrake: true,
        roomId: sector4, x: -4075, y: 2700, unlockedShortcutIds: [blue] };
    assert.ok(validInput(forged));
    for (let i = 0; i < 14; i++) simulation.step(dt, new Map([[-guest.id, forged]]));
    assert.equal(pilot.roomId, hallway);
    assert.equal(guest.roomId, sector1);
    assert.ok(guest.x > 0);
    assert.equal(simulation.snapshot(2).players.some(record => record.pilot === 1), false);
    assert.equal(simulation.snapshot(1).pilot, first.frame.pilot);
    assert.equal(simulation.snapshot(1).players.find(record => record.pilot === 2).id, second.frame.pilot);
    assert.ok(game.getExperimentalActiveAreaIds().has(hallway));

    placeInArea(game, pilot, hallway, -3970, 2700);
    pilot.vx = -500;
    step(13);
    assert.equal(pilot.roomId, sector4);
    const arrived = simulation.snapshot(1);
    assert.equal(arrived.pilot, first.frame.pilot);
    assert.ok(arrived.players.some(record => record.isNPC && record.roomId === sector4));
    assert.equal(arrived.players.some(record => record.pilot === 2), false);
    const owner = applyAdventureView(first.view, arrived);
    assert.equal(owner.roomId, sector4);
    assert.ok(first.view.players.every(player => player.pilot !== 2));
});

test('shortcut progress survives death and WebSocket resume, with fresh progression on a new seat', async t => {
    const origin = 'http://localhost:5173';
    const simulation = createCoopSimulation();
    const session = createCoopTransport({ port: 0, origins: new Set([origin]), simulation });
    t.after(() => session.close());
    await once(session.server, 'listening');
    const endpoint = `ws://127.0.0.1:${session.server.address().port}`;
    async function join(overrides = {}) {
        const socket = new WebSocket(endpoint, { origin });
        await once(socket, 'open');
        const response = once(socket, 'message');
        socket.send(JSON.stringify({ type: 'join', version: VERSION, code: session.roomCode, ...overrides }));
        const [packet] = await response;
        const admission = JSON.parse(packet);
        assert.equal(admission.type, 'admitted');
        return { socket, admission };
    }
    const host = await join({ claim: session.hostClaim });
    const guest = await join();
    const pilot = simulation.game.players.find(player => player.id === -guest.admission.id);
    const sector6 = 'experimental-room-6';
    const green = EXPERIMENTAL_SHORTCUT_ID.SECTOR_1_TO_6;
    placeInArea(simulation.game, pilot, sector6, 4800, -4060);
    simulation.step(dt, new Map());
    assert.deepEqual([...pilot.unlockedShortcutIds], [green]);
    pilot.currentHP = 0;
    simulation.game.confirmPlayerDeath(pilot);
    for (let i = 0; i < 122; i++) simulation.step(dt, new Map());
    assert.equal(pilot.isDead, false);
    assert.equal(pilot.roomId, 'experimental-room-1');

    const closed = once(guest.socket, 'close');
    guest.socket.close();
    await closed;
    const resumed = await join({ resume: guest.admission.resume });
    assert.equal(resumed.admission.id, guest.admission.id);
    assert.equal(resumed.admission.world.pilot, guest.admission.world.pilot);
    assert.deepEqual(resumed.admission.world.unlockedShortcutIds, [green]);
    const resumedView = new Game(null, { headless: true });
    startAdventureView(resumedView);
    const resumedPilot = applyAdventureView(resumedView, resumed.admission.world);
    assert.equal(resumedPilot.ownsUtility('Emergency Break'), true);
    assert.equal(resumedPilot.emergencyBrakeActive, false);
    const fresh = await join();
    assert.deepEqual(fresh.admission.world.unlockedShortcutIds, []);
    simulation.expire(fresh.admission.id);
    assert.deepEqual(simulation.snapshot(guest.admission.id).unlockedShortcutIds, [green]);
    assert.deepEqual(simulation.snapshot(host.admission.id).unlockedShortcutIds, []);
});

test('ordinary NPC opposition uses all retained co-op colors until a seat expires', { timeout: 5000 }, async t => {
    const origin = 'http://localhost:5173';
    const simulation = createCoopSimulation();
    const { game } = simulation;
    // Keep the network lifecycle active while holding this combat fixture still.
    t.mock.method(simulation, 'step', () => {});
    let now = Date.now();
    t.mock.method(Date, 'now', () => now);
    const session = createCoopTransport({ port: 0, origins: new Set([origin]), simulation });
    t.after(() => session.close());
    await once(session.server, 'listening');
    const endpoint = `ws://127.0.0.1:${session.server.address().port}`;
    async function join(credentials = {}) {
        const connection = once(session.server, 'connection');
        const socket = new WebSocket(endpoint, { origin });
        await once(socket, 'open');
        const response = once(socket, 'message');
        socket.send(JSON.stringify({ type: 'join', code: session.roomCode, version: VERSION, ...credentials }));
        const admission = JSON.parse((await response)[0]);
        assert.equal(admission.type, 'admitted');
        return { socket, serverSocket: (await connection)[0], admission };
    }
    async function disconnect({ socket, serverSocket }) {
        const closed = once(serverSocket, 'close');
        socket.close();
        await closed;
    }

    const host = await join({ claim: session.hostClaim });
    const first = game.getHumanPlayer();
    const [guestColor, hostColor, hostileColor, otherHostileColor] = PLAYER_COLORS;
    first.color = hostColor;
    const ships = [guestColor, hostileColor, otherHostileColor, hostColor].map((color, index) => {
        const ship = Object.assign(new Player(first.x + 350 + index * 80, first.y, 100 + index, color), {
            name: `Faction test ship ${index}`, isNPC: true, isOrdinaryExperimentalNPC: true,
            spawnImmunityTimer: 0, roomId: first.roomId
        });
        game.players.push(ship);
        game.indexExperimentalEntity('players', ship);
        return ship;
    });
    const [guestAlly, hostile, otherHostile, hostAlly] = ships;
    const assertPair = (one, two, eligible) => {
        for (const [owner, target] of [[one, two], [two, one]]) {
            assert.equal(game.isHostileTarget(owner, target), eligible);
            assert.equal(game.canDamagePlayerTarget(target, { owner }), eligible);
        }
    };
    assertPair(guestAlly, hostile, false);
    assertPair(hostAlly, hostile, true);

    const guest = await join();
    const second = game.players.find(player => player.id === -guest.admission.id);
    assert.equal(second.color, guestColor);
    assertPair(guestAlly, hostile, true);
    assertPair(guestAlly, hostAlly, true);
    assertPair(hostile, otherHostile, false);
    assertPair(guestAlly, first, true);
    assertPair(guestAlly, second, false);
    assertPair(first, second, false);

    guestAlly.npcTarget = hostile;
    guestAlly.beginAimLock(hostile);
    guestAlly.npcTacticalLockTimer = 1;
    guestAlly.shouldFire = true;
    for (const connection of [host, guest]) {
        const { players } = simulation.snapshot(connection.admission.id);
        assert.equal(players.find(ship => ship.name === guestAlly.name).target,
            players.find(ship => ship.name === hostile.name).id);
    }
    placeInArea(game, second, 'experimental-room-2', 4800, 9900);
    assertPair(guestAlly, hostile, true);
    second.currentHP = 0;
    game.confirmPlayerDeath(second);
    assert.equal(second.isDead, true);
    assertPair(guestAlly, hostile, true);

    await disconnect(guest);
    assert.ok(game.players.includes(second));
    assertPair(guestAlly, hostile, true);
    const resumed = await join({ resume: guest.admission.resume });
    assert.equal(resumed.admission.id, guest.admission.id);
    assertPair(guestAlly, hostile, true);
    game.respawnPlayer(second);
    assert.equal(second.isDead, false);
    assert.equal(second.color, guestColor);
    assertPair(guestAlly, hostile, true);
    await disconnect(resumed);
    now += RECONNECT_MS;
    await join({ resume: host.admission.resume });
    assert.equal(game.players.includes(second), false);
    assertPair(guestAlly, hostile, false);
    assertPair(hostAlly, hostile, true);
    assert.equal(guestAlly.npcTarget, null);
    assert.equal(guestAlly.lockedAimTarget, null);
    assert.equal(guestAlly.shouldFire, false);
    assert.deepEqual(ships.map(ship => ship.color), [guestColor, hostileColor, otherHostileColor, hostColor]);
});

test('allied shots, shared pickup and simultaneous deaths resolve independently', t => {
    t.mock.method(Math, 'random', () => 0.75);
    const simulation = createCoopSimulation();
    const { game } = simulation;
    for (let id = 1; id <= 4; id++) simulation.admit(id);
    const pilots = game.players.filter(player => !player.isNPC);
    const [first, second] = pilots;
    const npc = addCombatTarget(game);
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
    const npc = addCombatTarget(game);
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
    const enemy = addCombatTarget(host);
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
    assert.equal(pilot.lockedAimTarget, view.players.find(player => player.id === frame.players.find(player => player.pilot === 2).target));
    assert.equal(view.camera.x, local.x);
    assert.equal(typeof view.vfx[0].draw, 'function');
    assert.equal(frame.events.at(-1).name, 'laser_fire');
    assert.equal(simulation.snapshot(2).events.at(-1).sequence, frame.events.at(-1).sequence);
    assert.equal(view.isInGameplayState(), false);
});

test('fresh co-op pilots brake through host input and the HUD reflects their active state', () => {
    const simulation = createCoopSimulation();
    simulation.admit(1);
    const pilot = simulation.game.getHumanPlayer();
    const view = new Game(null, { headless: true });
    view.audio = { startGameplayMusic() {}, stopGameplayMusic() {} };
    startAdventureView(view);
    const hud = new HUD();
    const brakeId = 'Emergency Break';
    const snapshot = () => JSON.parse(JSON.stringify(simulation.snapshot(1)));
    const assertBrakeHud = (frame, active) => {
        const displayedPilot = applyAdventureView(view, frame);
        assert.equal(displayedPilot.ownsUtility(brakeId), true);
        assert.deepEqual(hud.getUtilityBoxes(displayedPilot).map(box => box.utilityId), [brakeId, 'Scrap Magnet']);
        assert.equal(hud.getUtilityStatus(displayedPilot, brakeId).active, active);
    };
    assertBrakeHud(snapshot(), false);
    pilot.vx = 250;
    simulation.step(dt, new Map([[1, { ...neutralInput, actions: [{ value: 'ability:KeyQ' }] }]]));
    assert.ok(pilot.vx > 0 && pilot.vx < 250);
    assert.equal(pilot.emergencyBrakeActive, true);
    for (const purchases of [undefined, {}, { [brakeId]: false }, { [brakeId]: true }]) {
        const frame = snapshot();
        const local = frame.players.find(record => record.id === frame.pilot);
        local.purchasedUtilities = purchases;
        assertBrakeHud(frame, true);
    }

    pilot.currentHP = 0;
    simulation.game.confirmPlayerDeath(pilot);
    assert.equal(pilot.emergencyBrakeActive, false);
    assert.equal(hud.getUtilityStatus(applyAdventureView(view, snapshot()), brakeId).active, false);
    for (let i = 0; i < 122; i++) simulation.step(dt, new Map());
    assert.equal(pilot.isDead, false);
    assertBrakeHud(snapshot(), false);
});

test('co-op mouse and controller pilots face independent host locks and fire from the corrected headings', () => {
    const simulation = createCoopSimulation();
    simulation.admit(1);
    simulation.admit(2);
    const { game } = simulation;
    const [mouse, controller] = game.players.filter(player => !player.isNPC);
    controller.x += 500;
    const addTarget = (pilot, dx, dy) => {
        const target = new Asteroid(pilot.x + dx, pilot.y + dy, 'small');
        Object.assign(target, { roomId: pilot.roomId, vx: 0, vy: 0 });
        game.asteroids.push(target);
        game.indexExperimentalEntity('asteroids', target);
        return target;
    };
    const mouseTarget = addTarget(mouse, -400, 0);
    const controllerTarget = addTarget(controller, 0, -350);
    const step = (first, second) => simulation.step(dt, new Map([[1, first], [2, second]]));
    const controllerIntent = { controller: true, trigger: 1, aim: -Math.PI / 2, controllerAim: -Math.PI / 2 };
    const press = { value: 'lt-press', lockAim: controllerIntent.controllerAim };
    const release = { value: 'lt-release' };
    step({ aim: 0 }, { ...controllerIntent, trigger: 0 });
    step({ aim: 0, actions: [{ value: 'lock', lockAim: Math.PI, distance: 400 }] }, { ...controllerIntent, actions: [press] });
    assert.equal(mouse.lockedAimTarget, mouseTarget);
    assert.equal(controller.lockedAimTarget, controllerTarget);
    assertAngle(mouse.rotation, -Math.PI / 2);
    assertAngle(controller.rotation, 0);

    mouseTarget.vy = 90;
    controllerTarget.vx = 120;
    mouse.spawnImmunityTimer = controller.spawnImmunityTimer = 0;
    mouse.activeGun = 'Antigun';
    controller.missileLevel = controller.missileAmmo = 1;
    const launches = [];
    for (const pilot of [mouse, controller]) {
        const fire = pilot.fire.bind(pilot);
        pilot.fire = () => {
            const shots = fire();
            for (const shot of shots || []) {
                assert.equal(shot.owner, pilot);
                launches.push({ pilot, rotation: Math.atan2(shot.vy, shot.vx) + Math.PI / 2,
                    muzzle: Math.atan2(shot.y - pilot.y, shot.x - pilot.x) + Math.PI / 2 });
            }
            return shots;
        };
    }
    let missileHeading;
    const fireMissile = controller.fireMissile.bind(controller);
    controller.fireMissile = () => {
        const [missile] = fireMissile();
        assert.equal(missile.owner, controller);
        missileHeading = Math.atan2(missile.vy, missile.vx) + Math.PI / 2;
        return [missile];
    };
    step({ aim: 0, fire: true }, { ...controllerIntent, aim: Math.PI / 2, fire: true, actions: [{ value: 'missile' }] });
    assert.equal(launches.length, 3);
    assert.deepEqual(launches.map(launch => launch.pilot), [mouse, mouse, controller]);
    for (const [index, expected] of [-Math.PI / 2, Math.PI / 2, 0].entries()) {
        assertAngle(launches[index].rotation, expected);
        assertAngle(launches[index].muzzle, expected);
    }
    assertAngle(missileHeading, 0);
    assert.equal(controller.missileAmmo, 0);
    assert.equal(controller.missileReloadTimer, 12);
    game.removeProjectile(game.projectiles.find(shot => shot.owner === controller && shot.isMissile));
    const view = new Game(null, { headless: true });
    startAdventureView(view);
    for (const id of [1, 2]) {
        applyAdventureView(view, simulation.snapshot(id));
        for (const pilot of [mouse, controller]) {
            const ship = view.players.find(candidate => candidate.pilot === -pilot.id);
            assertAngle(ship.rotation, pilot.rotation);
            assertAngle(ship.rotation, Math.atan2(ship.lockedAimTarget.y - ship.y, ship.lockedAimTarget.x - ship.x) + Math.PI / 2);
        }
    }

    step({ aim: 0, actions: [{ value: 'unlock' }] }, { ...controllerIntent, aim: Math.PI / 2 });
    assert.equal(mouse.lockedAimTarget, null);
    assertAngle(mouse.rotation, Math.PI / 2);
    assert.equal(controller.lockedAimTarget, controllerTarget);
    step({ aim: 0 }, { ...controllerIntent, trigger: 0.25, aim: Math.PI, actions: [release] });
    assert.equal(controller.lockedAimTarget, null);
    assertAngle(controller.rotation, -Math.PI / 2);

    step({ aim: 0 }, { ...controllerIntent, actions: [press] });
    assert.equal(controller.lockedAimTarget, controllerTarget);
    step({ aim: 0 }, { controller: false, aim: 0, actions: [{ value: 'controller-lost' }] });
    assert.equal(controller.lockedAimTarget, null);
    assertAngle(controller.rotation, Math.PI / 2);
    step({ aim: 0 }, controllerIntent);
    assert.equal(controller.lockedAimTarget, null, 'a reconnect with LT held requires a release');
});

test('co-op resolves ordered requests using each lock source and isolates controller loss', t => {
    const simulation = createCoopSimulation();
    simulation.admit(1);
    simulation.admit(2);
    const { game } = simulation;
    const [pilot, guest] = game.players.filter(player => !player.isNPC);
    function target(dx, dy) {
        const asteroid = Object.assign(new Asteroid(pilot.x + dx, pilot.y + dy, 'small'), {
            roomId: pilot.roomId, vx: 0, vy: 0
        });
        game.asteroids.push(asteroid);
        game.indexExperimentalEntity('asteroids', asteroid);
        return asteroid;
    }
    const west = target(-600, 0);
    const north = target(0, -600);
    t.mock.method(game, 'getAimLockCandidates', () => [west, north].map((entity, stableIndex) => ({
        entity, stableIndex, tiePriority: 0
    })));
    const mouseLock = { value: 'lock', lockAim: Math.PI, distance: 600 };
    const mouseMiss = { value: 'lock', lockAim: Math.PI / 2, distance: 900 };
    const ltLock = { value: 'lt-press', lockAim: -Math.PI / 2 };
    const ltMiss = { value: 'lt-press', lockAim: Math.PI / 2 };
    const ltRelease = { value: 'lt-release' };
    const mouseRelease = { value: 'unlock' };
    const westHold = { aim: mouseLock.lockAim, distance: mouseLock.distance };
    const missHold = { aim: mouseMiss.lockAim, distance: mouseMiss.distance };
    const controllerHeld = { controller: true, trigger: 0.65, aim: 0, controllerAim: Math.PI / 2, mouseLock: westHold };
    const step = (first, second = { mouseLock: westHold }) => simulation.step(dt, new Map([[1, first], [2, second]]));

    step({ controller: true, trigger: 0, mouseLock: null }, { mouseLock: westHold, actions: [mouseLock] });
    step({ ...controllerHeld, actions: [ltLock, mouseLock] });
    assert.equal(pilot.lockedAimTarget, west, 'later successful mouse request wins');
    assert.equal(pilot.aimLockSource, 'mouse');
    step({ ...controllerHeld, controllerAim: -Math.PI / 2 });
    assert.equal(pilot.lockedAimTarget, west, 'older held LT cannot reclaim after takeover');

    step({ ...controllerHeld, trigger: 0.25, actions: [ltRelease] });
    assert.equal(pilot.lockedAimTarget, west, 'LT release preserves the mouse-owned lock');
    step({ ...controllerHeld, actions: [ltMiss] });
    assert.equal(pilot.lockedAimTarget, west, 'LT initial miss preserves the valid mouse lock');
    step({ ...controllerHeld, controllerAim: -Math.PI / 2 });
    assert.equal(pilot.lockedAimTarget, north, 'deliberate later search success transfers the lock');

    step({ ...controllerHeld, mouseLock: missHold, actions: [mouseRelease, mouseMiss] });
    assert.equal(pilot.lockedAimTarget, north, 'RMB release and a new miss preserve the LT lock');
    step({ ...controllerHeld, actions: [mouseRelease, ltRelease, mouseLock, ltLock] });
    assert.equal(pilot.lockedAimTarget, north, 'a later LT request uses its captured direction');
    assert.equal(pilot.aimLockSource, 'controller');

    step({ aim: 0, strafe: 1, axes: 'ABSOLUTE', mouseLock: null,
        actions: [mouseRelease, { value: 'controller-lost' }] });
    assert.equal(pilot.lockedAimTarget, null);
    assert.ok(pilot.vx > 0, 'controller loss preserves new keyboard thrust');
    assert.equal(guest.lockedAimTarget, west);
    assert.equal(guest.aimLockSource, 'mouse');
    step({ ...controllerHeld, mouseLock: null, controllerAim: -Math.PI / 2 });
    assert.equal(pilot.lockedAimTarget, null, 'reconnecting with an already held LT requires release');

    step({ ...controllerHeld, mouseLock: null, actions: [ltRelease, ltMiss] });
    assert.equal(pilot.controllerAimLockPhase, 'SEARCHING');
    step({ ...controllerHeld, controllerAim: -Math.PI / 2, actions: [mouseLock] });
    assert.equal(pilot.lockedAimTarget, west, 'a successful mouse request cancels the older LT search');
    step({ ...controllerHeld, controllerAim: -Math.PI / 2 });
    assert.equal(pilot.lockedAimTarget, west);
    step({ aim: 0, mouseLock: westHold, actions: [{ value: 'controller-lost' }] });
    assert.equal(pilot.lockedAimTarget, west, 'controller loss preserves its pilot’s mouse-owned lock');
});

test('co-op applies each movement axis once using the host-confirmed heading', t => {
    t.mock.method(Math, 'random', () => 0.75);
    const simulation = createCoopSimulation();
    simulation.admit(1);
    simulation.admit(2);
    const { game } = simulation;
    const [absolute, relative] = game.players.filter(player => !player.isNPC);
    relative.x += 1000;
    const target = Object.assign(new Asteroid(relative.x - 450, relative.y, 'small'), {
        roomId: relative.roomId, vx: 0, vy: 0
    });
    game.asteroids.push(target);
    game.indexExperimentalEntity('asteroids', target);
    t.mock.method(game, 'getAimLockCandidates', () => [{ entity: target, stableIndex: 0, tiePriority: 0 }]);
    const lockWest = { value: 'lock', lockAim: Math.PI, distance: 450 };
    const movement = { aim: 0, forward: -0.75, cancelBrake: false };
    simulation.step(dt, new Map([
        [1, { ...movement, axes: 'ABSOLUTE' }],
        [2, { ...movement, axes: 'RELATIVE', actions: [lockWest] }]
    ]));
    assert.equal(relative.lockedAimTarget, target);
    assert.equal(absolute.vx, 0);
    assert.ok(absolute.vy < 0);
    assert.ok(Math.abs(relative.vx - absolute.vy) < 1e-9);
    assert.ok(Math.abs(relative.vy) < 1e-9);
});

test('co-op deduplicates queued presses within one simulation update', t => {
    const simulation = createCoopSimulation();
    simulation.admit(1);
    const { game } = simulation;
    const pilot = game.getHumanPlayer();
    pilot.spawnImmunityTimer = 0;
    pilot.missileLevel = pilot.missileAmmo = 1;
    const ability = t.mock.method(game, 'activateUtilityIntent', () => {});
    const missile = t.mock.method(game, 'handleMissileFire');
    const primary = t.mock.method(game, 'handleFire');
    const presses = ['ability:Space', 'ability:Space', 'ability:KeyQ', 'ability:KeyQ', 'missile', 'missile',
        'fire-press', 'fire-press'].map(value => ({ value }));
    simulation.step(dt, new Map([[1, { aim: 0, actions: presses, fire: true }]]));
    assert.deepEqual(ability.mock.calls.map(call => call.arguments), [[pilot, 'Space'], [pilot, 'KeyQ']]);
    assert.equal(missile.mock.callCount(), 1);
    assert.equal(primary.mock.callCount(), 1);
    simulation.step(dt, new Map([[1, { aim: 0, actions: [{ value: 'ability:Space' }] }]]));
    assert.equal(ability.mock.callCount(), 3, 'a distinct later press still dispatches');
});

test('co-op draw poses smooth remote motion and preview local aim without changing snapshots', () => {
    const motion = createCoopShipMotion();
    const local = { id: 1, x: 0, y: 0, rotation: 0, roomId: 'sector1' };
    const peer = { id: 2, x: 0, y: 0, rotation: Math.PI - 0.1, roomId: 'sector1' };
    const nextPeer = { ...peer, x: 24, rotation: -Math.PI + 0.1 };
    motion.update([local, peer], [local, nextPeer], local, 40, 100);
    const halfway = motion.pose(nextPeer, 120);
    assert.equal(halfway.x, 12);
    assert.ok(Math.abs(halfway.rotation - Math.PI) < 1e-10);
    assert.equal(nextPeer.x, 24);
    assert.equal(motion.pose(nextPeer, 141), nextPeer);

    const transferred = { ...nextPeer, roomId: 'sector0', x: 25 };
    motion.update([nextPeer], [transferred], local, 33, 142);
    assert.equal(motion.pose(transferred, 145), transferred);

    const afterStall = { ...nextPeer, x: 42 };
    motion.update([nextPeer], [afterStall], local, 150, 300);
    assert.equal(motion.pose(afterStall, 310), afterStall);

    motion.previewAim(local, 0, 100);
    assert.equal(motion.pose(local, 101).rotation, Math.PI / 2);
    assert.equal(local.rotation, 0);
    assert.equal(motion.pose(local, 301), local);
    motion.clearAim();
    assert.equal(motion.pose(local, 101), local);
});

test('host lock snapshots reject manual previews and discard cached previews across lock and lifecycle changes', () => {
    const motion = createCoopShipMotion();
    const first = { id: 1, x: 0, y: 0, rotation: 0, roomId: 'sector1' };
    const locked = { ...first, x: 10, rotation: 1, lockedAimTarget: { id: 2 } };
    const released = { ...first, x: 20, rotation: 2 };

    motion.previewAim(first, 0, 100);
    assertAngle(motion.pose(first, 101).rotation, Math.PI / 2);
    assertAngle(motion.pose(locked, 103).rotation, locked.rotation);
    motion.update([first], [locked], locked, 33, 110);
    motion.previewAim(locked, Math.PI, 115);
    const pose = motion.pose(locked, 120);
    assertAngle(pose.rotation, locked.rotation);
    assert.ok(pose.x > first.x && pose.x < locked.x, 'lock preserves local position smoothing');

    motion.update([locked], [released], released, 33, 143);
    assertAngle(motion.pose(released, 145).rotation, released.rotation);
    motion.previewAim(released, 0, 146);
    assertAngle(motion.pose(released, 147).rotation, Math.PI / 2);

    for (const [incoming, gap] of [
        [{ ...released, isDead: true }, 33], [{ ...released, deaths: 1 }, 33],
        [{ ...released, roomId: 'hallway' }, 33], [{ ...released, presentationWarp: 1 }, 33],
        [{ ...released, x: 500 }, 33], [{ ...released }, 150], [{ ...released, id: 3 }, 33]
    ]) {
        motion.previewAim(released, 0, 149);
        motion.update([released], [incoming], incoming, gap, 150);
        assertAngle(motion.pose({ ...incoming, id: first.id, isDead: false }, 151).rotation, incoming.rotation);
    }
});

test('large co-op snapshots stop at the byte cap and resume with fresh state', async t => {
    const origin = 'http://localhost:5173';
    let step = 0;
    const world = 'x'.repeat(110 * 1024);
    const room = createCoopTransport({
        port: 0, origins: new Set([origin]), simulation: {
            admit() {}, expire() {}, step() { step++; },
            snapshot() { return { step, world }; }
        }
    });
    t.after(() => room.close());
    await once(room.server, 'listening');
    const socket = new WebSocket(`ws://127.0.0.1:${room.server.address().port}`, { origin });
    await once(socket, 'open');
    const received = [];
    socket.on('message', packet => received.push(JSON.parse(packet)));
    socket.send(JSON.stringify({ type: 'join', version: VERSION, code: room.roomCode, claim: room.hostClaim }));
    await once(socket, 'message');
    await once(socket, 'message');
    await new Promise(resolve => setTimeout(resolve, 120));
    assert.equal(received.length, 2, 'three 110 KiB frames would exceed 256 KiB');
    const latestStep = step;
    const next = once(socket, 'message');
    socket.send(JSON.stringify({ type: 'ack', tick: received[1].tick }));
    assert.ok(JSON.parse((await next)[0]).world.step > latestStep);
});

test('an oversized frame still fails the 128 KiB limit when packing cannot reduce it', async t => {
    const origin = 'http://localhost:5173';
    const world = { payload: 'x'.repeat(128 * 1024) };
    const room = createCoopTransport({
        port: 0, origins: new Set([origin]), simulation: {
            admit() {}, expire() {}, step() {}, snapshot: () => world
        }
    });
    t.after(() => room.close());
    await once(room.server, 'listening');
    const socket = new WebSocket(`ws://127.0.0.1:${room.server.address().port}`, { origin });
    await once(socket, 'open');
    const response = once(socket, 'message');
    const closed = once(socket, 'close');
    socket.send(JSON.stringify({ type: 'join', version: VERSION, code: room.roomCode, claim: room.hostClaim }));
    assert.deepEqual(JSON.parse((await response)[0]), { type: 'rejected', reason: 'snapshot-too-large' });
    assert.equal((await closed)[0], 1008);
});

test('projectile draw poses blend by snapshot ID and skip new or detonated shots', () => {
    const motion = createCoopShipMotion();
    const primary = { id: 10, x: 0, y: 0, rotation: 0, roomId: 'sector1' };
    const missile = { id: 11, x: 0, y: 10, rotation: 0, roomId: 'sector1', isMissile: true };
    const nextPrimary = { ...primary, x: 40 };
    const nextMissile = { ...missile, x: 48, rotation: Math.PI / 2 };
    const newShot = { ...primary, id: 12, x: 100 };
    motion.updateProjectiles([primary, missile], [nextMissile, nextPrimary, newShot], 40, 100);

    assert.equal(motion.pose(nextPrimary, 120).x, 20);
    assert.deepEqual(motion.pose(nextMissile, 120), { x: 24, y: 10, rotation: Math.PI / 4 });
    assert.equal(nextMissile.x, 48);
    assert.equal(motion.pose(newShot, 120), newShot);

    const detonated = { ...nextMissile, hasDetonated: true };
    motion.updateProjectiles([nextMissile, nextPrimary], [detonated], 33, 133);
    assert.equal(motion.pose(detonated, 140), detonated);
    const afterGap = { ...nextPrimary, x: 220 };
    motion.updateProjectiles([nextPrimary], [afterGap], 125, 258);
    assert.equal(motion.pose(afterGap, 265), afterGap);
});

test('co-op camera shares the local draw pose and snaps across presentation discontinuities', () => {
    const motion = createCoopShipMotion();
    const first = { id: 1, roomId: 'sector1', x: 100, y: 200, rotation: 0, presentationWarp: 0 };
    const next = { ...first, x: 120, rotation: 1 };
    motion.update([first], [next], next, 40, 100);
    motion.previewAim(next, 0, 105);
    const camera = { follow(pose) { this.x = pose.x; this.y = pose.y; } };
    const view = {
        players: [next], camera, coopShipPose: motion.pose,
        draw() {
            assert.deepEqual(this.coopLocalDrawPose, { x: 110, y: 200, rotation: Math.PI / 2 });
            assert.equal(camera.x, this.coopLocalDrawPose.x);
            assert.equal(camera.y, this.coopLocalDrawPose.y);
        }
    };
    Game.prototype.drawCoopFrame.call(view, 120);
    assert.equal(camera.x, 120);
    assert.equal(view.coopLocalDrawPose, null);

    motion.clearAim();
    const movedRoom = { ...next, x: 125, roomId: 'sector0' };
    const respawn = { ...next, x: 128, deaths: 1 };
    const teleport = { ...next, x: 133, presentationWarp: 1 };
    for (const incoming of [movedRoom, respawn, teleport]) {
        motion.update([next], [incoming], incoming, 33, 140);
        assert.equal(motion.pose(incoming, 145), incoming);
    }
});
