import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { WebSocket } from 'ws';
import { applyAdventureView, playAdventureEvent, startAdventureView } from '../coop/presentation.js';
import { RECONNECT_MS, VERSION } from '../coop/protocol.js';
import { createCoopSimulation } from '../coop/simulation.js';
import { createCoopTransport } from '../coop/transport.js';
import { Satellite } from '../entities/hazards.js';
import { Player } from '../entities/player.js';
import { Projectile } from '../entities/projectile.js';
import { BBG_RESPAWN_MS, Game, getNPCCapsuleRewardCount, ORDINARY_NPC_RESPAWN_MS } from '../game.js';
import { circleThickSegmentContact } from '../physics.js';
import { SECTOR_9_BBG_ENCOUNTER } from '../world/experimental_rooms.js';

const sector9 = 'experimental-room-9';
const sector1 = 'experimental-room-1';
const dt = 1 / 60;
const anchors = [
    [18404, 10950], [17796, 11808], [19012, 11810], [18406, 12164],
    [17780, 12532], [19026, 12532], [18402, 12988]
];
const defenders = game => game.players.filter(player => player.isSector9BBGEncounterNPC);

function place(game, pilot, roomId, x, y) {
    game.unindexExperimentalEntity('players', pilot);
    Object.assign(pilot, { roomId, x, y, previousX: x, previousY: y, vx: 0, vy: 0 });
    game.indexExperimentalEntity('players', pilot);
}

function destroy(game, target, owner) {
    target.spawnImmunityTimer = 0;
    return game.resolvePlayerDamage(target, target.currentHP + target.shieldCharges, owner);
}

test('Sector 9 matches the original BBG positions, fixed combat behavior and budget', t => {
    t.mock.method(Math, 'random', () => 0.75);
    const appliedBudgets = new Map();
    const applyBudget = Player.prototype.applyNPCCapsuleBudget;
    t.mock.method(Player.prototype, 'applyNPCCapsuleBudget', function (budget, random) {
        appliedBudgets.set(this, budget);
        return applyBudget.call(this, budget, random);
    });
    const game = new Game(null, { headless: true });
    game.startExperimentalMode({ level: 45, encounterLevel: 99, newGamePlusCycle: 5 });
    const room = game.getExperimentalRoom(sector9);
    assert.deepEqual(defenders(game).map(ship => [ship.x, ship.y]), anchors);
    assert.equal(game.getExperimentalEncounterState(sector9), null);
    assert.equal(game.spawnOrdinaryExperimentalRoomNPCs(sector9), 0);
    assert.equal(game.spawnSector9BBGEncounter(), false);
    const standard = Object.assign(new Player(0, 0), { isNPC: true });
    standard.initializeNPCLevel(20, () => 0.75);
    assert.equal(appliedBudgets.get(standard), 17);
    for (const [index, ship] of defenders(game).entries()) {
        assert.equal(ship.sector9BBGAnchorId, SECTOR_9_BBG_ENCOUNTER.anchors[index].id);
        assert.equal(appliedBudgets.get(ship), 49);
        assert.equal(ship.level, 40);
        assert.equal(ship.pendingLevelUps, 0);
        assert.equal(ship.currentHP, ship.maxHP);
        assert.equal(ship.aggressionLevel, 1);
        assert.equal(ship.npcAlwaysAggressive, true);
        assert.ok(ship.isNPC && ship.isFixedPositionNPC && ship.noRespawn);
        assert.ok(room.walls.every(wall => !circleThickSegmentContact(ship, wall, room.wallCollisionThickness)));
    }

    const pilot = game.getHumanPlayer();
    const [top, other] = defenders(game);
    assert.equal(game.canDamagePlayerTarget(top, other), false);
    assert.equal(game.canDamagePlayerTarget(top, null), false);
    assert.equal(game.isHostileTarget(top, other), false);
    const update = t.mock.method(top, 'update');
    game.update(dt);
    assert.equal(update.mock.callCount(), 0, 'dormant Sector 9 skips AI');
    place(game, pilot, sector9, 18404, 10250);
    for (let frame = 0; frame < 90; frame++) game.update(dt);
    assert.ok(update.mock.callCount() > 0);
    assert.equal(top.npcTarget, pilot);
    assert.ok(game.projectiles.some(projectile => projectile.owner === top && projectile.roomId === sector9));
    assert.deepEqual(defenders(game).map(ship => [ship.x, ship.y]), anchors);
});

test('fixed BBG defenders use temporary locks and engage human pilots of any color', t => {
    const random = t.mock.method(Math, 'random', () => 0.75);
    const game = new Game(null, { headless: true });
    game.startExperimentalMode();
    const pilot = game.getHumanPlayer();
    const [top] = defenders(game);
    pilot.color = top.color;
    top.spawnImmunityTimer = 0;
    pilot.spawnImmunityTimer = 0;
    place(game, pilot, sector9, 18454, 10250);

    const pilotHit = game.resolvePlayerDamage(pilot, 1, top);
    const defenderHit = game.resolvePlayerDamage(top, 1, pilot);
    assert.equal(pilotHit.hpLost + pilotHit.shieldsConsumed, 1);
    assert.equal(defenderHit.hpLost + defenderHit.shieldsConsumed, 1);
    assert.equal(game.isValidAimLockTarget(pilot, top), true);

    pilot.spawnImmunityTimer = 100;
    random.mock.mockImplementation(() => 0);
    for (let frame = 0; frame < 360 && !top.lockedAimTarget; frame++) {
        top.npcBehaviorTimer = 0;
        game.update(dt);
        assert.equal(top.npcBehaviorState, 'NORMAL');
    }
    assert.equal(top.lockedAimTarget, pilot);
    assert.ok(Math.abs(top.rotation - (Math.atan2(pilot.y - top.y, pilot.x - top.x) + Math.PI / 2)) < 1e-6);
    assert.deepEqual([top.x, top.y, top.vx, top.vy], [...anchors[0], 0, 0]);

    random.mock.mockImplementation(() => 0.75);
    for (let frame = 0; frame < 360 && top.aimLockActive; frame++) game.update(dt);
    assert.equal(top.lockedAimTarget, null);
    assert.equal(top.npcTarget, pilot);

    const satellite = Object.assign(new Satellite(18300, 10700), { roomId: sector9, vx: 0, vy: 0 });
    game.hazards.push(satellite);
    game.indexExperimentalEntity('hazards', satellite);
    pilot.phaseShifterTimer = 6;
    top.npcThinkTimer = 0;
    game.update(dt);
    assert.equal(top.npcTarget, null);
    assert.equal(top.shouldFire, false);
});

test('BBG artwork is drawn on the original centered footprint only in Sector 9', () => {
    const game = new Game(null, { headless: true });
    game.initializeExperimentalRooms();
    const art = {};
    game.assets = { bbgScenery: art };
    const draws = [];
    const ctx = {
        save() {}, restore() {},
        drawImage(...args) { draws.push([this.globalAlpha, ...args]); }
    };
    const centers = [];
    const camera = { apply(context, x, y) { assert.equal(context, ctx); centers.push([x, y]); } };
    game.drawExperimentalScenery(ctx, camera, { currentArea: game.getExperimentalRoom(sector1) });
    assert.deepEqual(draws, []);
    game.drawExperimentalScenery(ctx, camera, { currentArea: game.getExperimentalRoom(sector9) });
    assert.deepEqual(centers, [[18400, 12100]]);
    assert.deepEqual(draws, [[0.9, art, -1024, -1536, 2048, 3072]]);
});

test('confirmed BBG defeats award standard RPG rewards and only the final destruction starts the cooldown', t => {
    t.mock.method(Math, 'random', () => 0.75);
    let now = 1000;
    const game = new Game(null, { headless: true, now: () => now });
    game.startExperimentalMode();
    const pilot = game.getHumanPlayer();
    place(game, pilot, sector9, 18400, 10300);
    const original = defenders(game);
    const [first, ...rest] = original;
    game.resolveSector9BBGDefenderDeath(first);
    assert.deepEqual(defenders(game), original);
    const otherSector = game.getExperimentalRoom('experimental-room-2');
    const [regionalNPC] = game.getExperimentalAreaEntities(otherSector.id, 'players').filter(p => p.isOrdinaryExperimentalNPC);
    destroy(game, regionalNPC);
    pilot.lockedAimTarget = first;
    assert.equal(destroy(game, first, pilot).died, true);
    assert.equal(game.players.includes(first), false);
    assert.equal(game.getExperimentalAreaEntities(sector9, 'players').includes(first), false);
    assert.equal(pilot.lockedAimTarget, null);
    assert.equal(pilot.totalXP, 4000);
    assert.equal(pilot.totalCapsulesGained, getNPCCapsuleRewardCount(40));
    assert.equal(game.hazards.filter(hazard => hazard.roomId === sector9 && hazard.isDebris).length, 10);
    assert.equal(destroy(game, first, pilot), undefined);
    assert.equal(game.sector9BBGEncounter.respawnAt, null);
    place(game, pilot, sector1, 4400, 2600);
    now += ORDINARY_NPC_RESPAWN_MS + 1;
    game.update(dt);
    assert.deepEqual(defenders(game), rest);
    assert.equal(game.getExperimentalAreaEntities(otherSector.id, 'players').filter(p => p.isOrdinaryExperimentalNPC).length, 3);

    place(game, pilot, sector9, 18400, 10300);
    // Resolve all remaining shots in one collision pass to exercise removal
    // while the same update still has other defenders to process.
    const shots = rest.map(ship => {
        ship.currentHP = 1;
        ship.shieldCharges = 0;
        ship.spawnImmunityTimer = 0;
        const shot = Object.assign(new Projectile(ship.x, ship.y, 0, 0), { owner: pilot, roomId: sector9, damage: 1 });
        return game.addProjectile(shot);
    });
    game.checkCollisions({ projectiles: shots, asteroids: [], hazards: [] });
    assert.equal(defenders(game).length, 0);
    assert.equal(pilot.totalXP, 7 * 4000);
    assert.equal(pilot.totalCapsulesGained, 7 * getNPCCapsuleRewardCount(40));
    assert.equal(game.sector9BBGEncounter.respawnAt, now + BBG_RESPAWN_MS);
    assert.match(game.experimentalObjectiveMessage.lines[0], /^BBG defeated/);
    assert.equal(game.victoryFadeActive, false);
    assert.equal(game.victoryScreenActive, false);
    const deadline = game.sector9BBGEncounter.respawnAt;
    game.confirmPlayerDeath(rest.at(-1), pilot);
    assert.equal(game.sector9BBGEncounter.respawnAt, deadline);

    const xp = pilot.totalXP;
    const unrelatedAsteroid = game.asteroids[0];
    pilot.scrap = 90;
    assert.equal(destroy(game, pilot).died, true);
    for (let frame = 0; frame < 125; frame++) game.update(dt);
    assert.equal(pilot.isDead, false);
    assert.equal(pilot.roomId, sector1);
    assert.equal(pilot.scrap, 0);
    assert.equal(pilot.totalXP, xp);
    assert.ok(game.players.some(player => player.isExperimentalSpawnSpecter && player.specterRecoveryScrap === 90));
    assert.ok(game.asteroids.includes(unrelatedAsteroid));
    now = deadline - 1;
    game.update(dt);
    assert.equal(defenders(game).length, 0);
    now++;
    game.update(dt);
    assert.deepEqual(defenders(game).map(ship => [ship.x, ship.y]), anchors);
    assert.ok(defenders(game).every(ship => !original.includes(ship) && ship.level === 40 && ship.npcAlwaysAggressive));
    assert.ok(defenders(game).every(ship => ship.currentHP === ship.maxHP));
    assert.equal(game.sector9BBGEncounter.respawnAt, null);
    const restored = defenders(game);
    game.update(dt);
    assert.deepEqual(defenders(game), restored);
});

test('the complete encounter waits for an occupied fixed anchor to clear after the original deadline', () => {
    let now = 10;
    const game = new Game(null, { headless: true, now: () => now });
    game.startExperimentalMode();
    const pilot = game.getHumanPlayer();
    place(game, pilot, sector9, ...anchors[0]);
    for (const ship of defenders(game)) destroy(game, ship, pilot);
    const due = game.sector9BBGEncounter.respawnAt;
    now = due;
    game.update(dt);
    assert.equal(defenders(game).length, 0);
    assert.deepEqual([pilot.x, pilot.y], anchors[0]);
    assert.equal(game.sector9BBGEncounter.respawnAt, due);
    place(game, pilot, sector9, 18300, 10350);
    game.update(dt);
    assert.deepEqual(defenders(game).map(ship => [ship.x, ship.y]), anchors);
});

test('co-op snapshots share BBG health, stable defender identities and scoped effects through defeat and restoration', () => {
    let now = 1;
    const simulation = createCoopSimulation({ now: () => now });
    simulation.admit(1);
    simulation.admit(2);
    simulation.admit(3);
    const { game } = simulation;
    const [pilot, guest, distant] = game.players.filter(player => !player.isNPC);
    place(game, pilot, sector9, 18325, 10300);
    place(game, guest, sector9, 18500, 10300);
    const visible = id => simulation.snapshot(id).players.filter(record => record.isSector9BBGEncounterNPC);
    assert.equal(visible(3).length, 0);
    const starting = visible(1);
    assert.equal(starting.length, 7);
    assert.ok(starting.every(defender => defender.level === 40));
    assert.deepEqual(visible(2), starting);
    const [target, survivor] = defenders(game);
    target.spawnImmunityTimer = 0;
    game.resolvePlayerDamage(target, 2, pilot);
    assert.deepEqual(visible(1), visible(2));
    assert.equal(visible(1)[0].shieldCharges, starting[0].shieldCharges - 2);
    pilot.lockedAimTarget = target;
    const shot = Object.assign(new Projectile(18404, 10800, 0, -300), { owner: target, roomId: sector9 });
    game.addProjectile(shot);

    const view = new Game(null, { headless: true });
    startAdventureView(view);
    const updateView = () => applyAdventureView(view, JSON.parse(JSON.stringify(simulation.snapshot(1))));
    assert.equal(updateView().lockedAimTarget.id, starting[0].id);
    assert.equal(view.projectiles[0].owner.id, starting[0].id);
    destroy(game, target, guest);
    const pilotView = updateView();
    assert.equal(pilotView.lockedAimTarget, null);
    assert.equal(view.projectiles[0].owner.id, starting[0].id);
    assert.ok(view.projectiles[0].owner.isDead);
    assert.ok(!view.players.some(player => player.id === starting[0].id));
    assert.equal(guest.totalXP, 4000);
    assert.equal(pilot.totalXP, 0);
    assert.ok(simulation.snapshot(1).vfx.some(effect => effect.roomId === sector9));
    assert.ok(simulation.snapshot(3).vfx.every(effect => effect.roomId !== sector9));

    place(game, guest, sector1, 4500, 2600);
    assert.equal(destroy(game, pilot).died, true);
    for (let frame = 0; frame < 125; frame++) simulation.step(dt, new Map());
    assert.equal(pilot.roomId, sector1);
    assert.equal(pilot.isDead, false);
    now += BBG_RESPAWN_MS + 1;
    simulation.step(dt, new Map());
    assert.equal(visible(1).length, 0);
    assert.equal(defenders(game).length, 6);
    place(game, guest, sector9, 18500, 10300);
    assert.equal(visible(2)[0].id, starting[1].id);
    assert.equal(visible(2)[0].currentHP, survivor.currentHP);
    for (const ship of defenders(game)) destroy(game, ship, guest);
    const event = simulation.snapshot(2).events.find(event => event.type === 'bbg-defeated');
    assert.equal(event.roomId, sector9);
    assert.equal(simulation.snapshot(2).events.filter(event => event.type === 'bbg-defeated').length, 1);
    assert.ok(simulation.snapshot(3).events.every(event => event.type !== 'bbg-defeated'));
    const guestView = applyAdventureView(view, simulation.snapshot(2));
    playAdventureEvent(view, event, guestView);
    assert.match(view.experimentalObjectiveMessage.lines[0], /^BBG defeated/);
    assert.ok(!view.players.some(player => player.isSector9BBGEncounterNPC));
    assert.equal(distant.roomId, sector1);

    now = game.sector9BBGEncounter.respawnAt;
    simulation.maintainWorld();
    assert.equal(visible(2).length, 7);
    assert.ok(visible(2).every(defender => defender.level === 40));
    assert.ok(visible(2).every(defender => !starting.some(old => old.id === defender.id)));
    assert.equal(visible(1).length, 0);
});

test('a real co-op transport keeps the BBG deadline and reconciles it with every connection closed', async t => {
    let now = 100;
    let wallNow = Date.now();
    t.mock.method(Date, 'now', () => wallNow);
    const origin = 'http://localhost:5173';
    const simulation = createCoopSimulation({ now: () => now });
    const host = createCoopTransport({ port: 0, origins: new Set([origin]), simulation });
    t.after(() => host.close());
    await once(host.server, 'listening');
    const endpoint = `ws://127.0.0.1:${host.server.address().port}`;
    async function join(credentials) {
        const socket = new WebSocket(endpoint, { origin });
        await once(socket, 'open');
        const response = once(socket, 'message');
        socket.send(JSON.stringify({ type: 'join', version: VERSION, code: host.roomCode, ...credentials }));
        const [packet] = await response;
        const admitted = JSON.parse(packet);
        assert.equal(admitted.type, 'admitted');
        return { socket, admitted };
    }
    async function disconnect(socket) {
        const closed = once(socket, 'close');
        socket.close();
        await closed;
    }
    const first = await join({ claim: host.hostClaim });
    const { game } = simulation;
    const pilot = game.getHumanPlayer();
    const [destroyed, survivor] = defenders(game);
    place(game, pilot, sector9, 18300, 10300);
    destroy(game, destroyed, pilot);
    await disconnect(first.socket);
    const resumed = await join({ resume: first.admitted.resume });
    assert.equal(resumed.admitted.world.pilot, first.admitted.world.pilot);
    assert.equal(resumed.admitted.world.players.filter(record => record.isSector9BBGEncounterNPC).length, 6);
    assert.ok(defenders(game).includes(survivor));
    for (const ship of defenders(game)) destroy(game, ship, pilot);
    const due = game.sector9BBGEncounter.respawnAt;
    await disconnect(resumed.socket);
    const step = t.mock.method(simulation, 'step');
    wallNow += RECONNECT_MS + 1;
    now = due - 1;
    await delay(40);
    assert.equal(defenders(game).length, 0);
    assert.equal(game.sector9BBGEncounter.respawnAt, due);
    assert.equal(game.getHumanPlayer(), null);
    now++;
    for (let attempt = 0; attempt < 30 && defenders(game).length === 0; attempt++) await delay(20);
    assert.equal(step.mock.callCount(), 0);
    const restored = defenders(game);
    assert.deepEqual(restored.map(ship => [ship.x, ship.y]), anchors);
    const again = await join();
    assert.notEqual(again.admitted.id, first.admitted.id);
    place(game, game.getHumanPlayer(), sector9, 18300, 10300);
    assert.equal(simulation.snapshot(again.admitted.id).players.filter(record => record.isSector9BBGEncounterNPC).length, 7);
    assert.deepEqual(defenders(game), restored);
    await disconnect(again.socket);
});
