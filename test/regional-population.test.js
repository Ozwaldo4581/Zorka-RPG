import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { WebSocket } from 'ws';
import { VERSION } from '../coop/protocol.js';
import { createCoopSimulation } from '../coop/simulation.js';
import { createCoopTransport } from '../coop/transport.js';
import { Player } from '../entities/player.js';
import { Spraak } from '../entities/spraak.js';
import { Game, ORDINARY_NPC_RESPAWN_MS } from '../game.js';
import { circleThickSegmentContact } from '../physics.js';

const dt = 1 / 60;
const sector = number => `experimental-room-${number}`;
const ordinary = (game, roomId) => game.getExperimentalAreaEntities(roomId, 'players')
    .filter(player => game.isLivingOrdinaryExperimentalRoomEnemy(player, roomId));

function defeat(game, target) {
    target.spawnImmunityTimer = 0;
    target.shieldCharges = 0;
    return game.resolvePlayerDamage(target, target.currentHP);
}

function relocate(game, player, roomId) {
    game.unindexExperimentalEntity('players', player);
    const { left, right, top, bottom } = game.getExperimentalRoom(roomId).bounds;
    Object.assign(player, { roomId, x: (left + right) / 2, y: (top + bottom) / 2, vx: 0, vy: 0 });
    game.indexExperimentalEntity('players', player);
}

test('shared regional targets and levels are independent of character level, saved rounds and pilot count', t => {
    t.mock.method(Math, 'random', () => 0.75);
    const solo = new Game(null, { headless: true });
    solo.startExperimentalMode({ level: 45, encounterLevel: 80, newGamePlusCycle: 3 });
    const session = createCoopSimulation();
    for (let id = 1; id <= 4; id++) session.admit(id);
    const { game } = session;
    for (const pilot of game.players.filter(player => !player.isNPC)) {
        relocate(game, pilot, sector(8));
    }
    session.step(dt, new Map());

    const expected = [0, 3, 5, 7, 9, 11, 13, 15, 0];
    for (const world of [solo, game]) {
        const counts = expected.map((count, index) => {
            const roomNumber = index + 1;
            const room = world.getExperimentalRoom(sector(roomNumber));
            const enemies = ordinary(world, room.id);
            assert.equal(room.npcCount, count);
            assert.equal(room.npcLevel, count ? roomNumber : null);
            assert.ok(enemies.every(enemy => enemy.level === roomNumber));
            assert.equal(world.spawnOrdinaryExperimentalRoomNPCs(room.id, 99), 0);
            return enemies.length;
        });
        assert.deepEqual(counts, expected);
        assert.equal(counts.reduce((total, count) => total + count, 0), 63);
    }
});

test('one confirmed death creates one deadline and an inactive sector replaces only due losses', t => {
    t.mock.method(Math, 'random', () => 0.75);
    let now = 1000;
    const game = new Game(null, { headless: true, now: () => now });
    game.startExperimentalMode();
    const roomId = sector(3);
    const [first, second, dormant] = ordinary(game, roomId);
    const special = new Spraak(first.x, first.y, 3);
    const specter = new Player(second.x, second.y, 900);
    specter.isNPC = true;
    specter.isOrdinaryExperimentalNPC = true;
    specter.configureSpecterLifetime(() => 0.5);
    for (const entity of [special, specter]) {
        entity.roomId = roomId;
        game.players.push(entity);
        game.indexExperimentalEntity('players', entity);
    }
    const { respawnDeadlines } = game.getExperimentalEncounterState(roomId);
    assert.equal(defeat(game, first).died, true);
    assert.equal(game.resolveExperimentalOrdinaryNPCDeath(first), false);
    assert.deepEqual(respawnDeadlines, [now + ORDINARY_NPC_RESPAWN_MS]);
    now += 1000;
    assert.equal(defeat(game, second).died, true);
    assert.equal(defeat(game, special).died, true);
    assert.equal(defeat(game, specter).died, true);
    assert.deepEqual(respawnDeadlines, [31000, 32000]);
    const point = [dormant.x, dormant.y];
    now = 30999;
    game.update(dt);
    assert.equal(ordinary(game, roomId).length, 3);
    assert.equal(game.getExperimentalActiveAreaIds().has(roomId), false);
    now += 1;
    game.update(dt);
    assert.equal(ordinary(game, roomId).length, 4);
    assert.deepEqual([dormant.x, dormant.y], point);
    assert.deepEqual(respawnDeadlines, [32000]);
    relocate(game, game.getHumanPlayer(), roomId);
    game.update(dt);
    assert.equal(ordinary(game, roomId).length, 4, 'entering early does not refill the sector');
    now = 32000;
    game.update(dt);
    assert.equal(ordinary(game, roomId).length, 5);
    assert.deepEqual(respawnDeadlines, []);
    assert.ok(ordinary(game, roomId).every(npc => npc.level === 3));
});

test('expired deadlines keep their original time if valid spawn positions are temporarily unavailable', t => {
    t.mock.method(Math, 'random', () => 0.75);
    let now = 0;
    const game = new Game(null, { headless: true, now: () => now });
    game.startExperimentalMode();
    const roomId = sector(2);
    defeat(game, ordinary(game, roomId)[0]);
    const spawn = t.mock.method(Game.prototype, 'findExperimentalSpawn', () => null);
    now = ORDINARY_NPC_RESPAWN_MS;
    game.reconcileExperimentalNPCRespawns();
    assert.equal(ordinary(game, roomId).length, 2);
    assert.deepEqual(game.getExperimentalEncounterState(roomId).respawnDeadlines, [now]);
    spawn.mock.restore();
    game.reconcileExperimentalNPCRespawns();
    assert.equal(ordinary(game, roomId).length, 3);
    assert.deepEqual(game.getExperimentalEncounterState(roomId).respawnDeadlines, []);
});

test('co-op transport services due NPC timers with no connected pilots and preserves the world on admission', async t => {
    let now = 0;
    const origin = 'http://localhost:5173';
    const simulation = createCoopSimulation({ now: () => now });
    const transport = createCoopTransport({ port: 0, origins: new Set([origin]), simulation });
    t.after(() => transport.close());
    await once(transport.server, 'listening');
    const endpoint = `ws://127.0.0.1:${transport.server.address().port}`;
    async function join(claim) {
        const socket = new WebSocket(endpoint, { origin });
        await once(socket, 'open');
        const response = once(socket, 'message');
        socket.send(JSON.stringify({ type: 'join', version: VERSION, code: transport.roomCode, claim }));
        const [data] = await response;
        assert.equal(JSON.parse(data).type, 'admitted');
        return socket;
    }
    const socket = await join(transport.hostClaim);
    const { game } = simulation;
    const areas = game.experimentalRooms;
    const roomId = sector(7);
    const [victim, survivor] = ordinary(game, roomId);
    defeat(game, victim);
    const closed = once(socket, 'close');
    socket.close();
    await closed;

    now = ORDINARY_NPC_RESPAWN_MS - 1;
    await delay(40);
    assert.equal(ordinary(game, roomId).length, 12);
    now++;
    for (let attempt = 0; attempt < 20 && ordinary(game, roomId).length === 12; attempt++) await delay(20);
    assert.equal(ordinary(game, roomId).length, 13);
    const guest = await join();
    assert.equal(game.experimentalRooms, areas);
    assert.ok(ordinary(game, roomId).includes(survivor));
    assert.equal(ordinary(game, roomId).length, 13);
    guest.close();
});

test('regional asteroid orbits clear cover and both Spraak triggers use the asteroid sector', t => {
    const random = t.mock.method(Math, 'random', () => 0.75);
    const game = new Game(null, { headless: true });
    game.startExperimentalMode();
    for (let number = 2; number <= 8; number++) {
        const room = game.getExperimentalRoom(sector(number));
        const asteroids = game.getExperimentalAreaEntities(room.id, 'asteroids');
        assert.equal(asteroids.length, game.getExperimentalRoomPopulation(room.id).desired.asteroids);
        for (const { orbit, radius } of asteroids) {
            for (let step = 0; step < 48; step++) {
                const phase = step * Math.PI / 24;
                const sample = { x: orbit.centerX + Math.cos(phase) * orbit.radiusX,
                    y: orbit.centerY + Math.sin(phase) * orbit.radiusY, radius };
                assert.ok(room.walls.every(wall => !circleThickSegmentContact(sample, wall, room.wallCollisionThickness)), room.id);
                assert.ok(room.spawnExclusionRegions.every(box =>
                    sample.x + radius < box.left || sample.x - radius > box.right
                    || sample.y + radius < box.top || sample.y - radius > box.bottom), room.id);
            }
        }
    }
    const roomId = sector(8);
    random.mock.mockImplementation(() => 0.32);
    const asteroid = game.spawnRpgLargeAsteroid('top-right', roomId);
    const fromSpawn = game.players.at(-1);
    assert.ok(fromSpawn instanceof Spraak);
    assert.deepEqual([fromSpawn.roomId, fromSpawn.level], [roomId, 8]);
    t.mock.method(globalThis, 'setTimeout', () => null);
    asteroid.hits = asteroid.maxHits - 1;
    game.hitTarget(asteroid, game.getHumanPlayer());
    const fromDestruction = game.players.at(-1);
    assert.ok(fromDestruction instanceof Spraak);
    assert.notEqual(fromDestruction, fromSpawn);
    assert.deepEqual([fromDestruction.roomId, fromDestruction.level], [roomId, 8]);
    assert.equal(ordinary(game, roomId).length, 15);
});

test('solo death keeps the living world, pending NPC timers and personal recovery', t => {
    t.mock.method(Math, 'random', () => 0.75);
    let now = 200;
    const game = new Game(null, { headless: true, now: () => now });
    game.startExperimentalMode({ scrap: 500, level: 7, totalXP: 2200, purchasedUtilities: { Boost: true } });
    const pilot = game.getHumanPlayer();
    const roomId = sector(2);
    const [victim, survivor] = ordinary(game, roomId);
    defeat(game, victim);
    const rooms = game.experimentalRooms;
    const asteroid = game.asteroids[0];
    relocate(game, pilot, roomId);
    assert.equal(defeat(game, pilot).died, true);
    assert.equal(pilot.scrap, 0);
    assert.equal(pilot.respawnTimer, 2);
    for (let tick = 0; tick < 121; tick++) game.update(dt);
    assert.equal(pilot.roomId, sector(1));
    assert.deepEqual([pilot.x, pilot.y, pilot.level, pilot.totalXP], [4800, 2700, 7, 2200]);
    assert.equal(pilot.ownsUtility('Boost'), true);
    assert.equal(game.experimentalRooms, rooms);
    assert.ok(game.asteroids.includes(asteroid));
    assert.ok(ordinary(game, roomId).includes(survivor));
    assert.equal(game.players.find(player => player.isExperimentalSpawnSpecter).specterRecoveryScrap, 500);
    assert.deepEqual(game.getExperimentalEncounterState(roomId).respawnDeadlines, [30200]);
    now = 30200;
    game.update(dt);
    assert.equal(ordinary(game, roomId).length, 3);
});
