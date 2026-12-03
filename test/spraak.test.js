import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, GAME_MODE, SPRAAK_ASSET_PATH, getSpraakXPReward } from '../game.js';
import { Asteroid } from '../entities/asteroid.js';
import { Player } from '../entities/player.js';
import { createCoopSimulation } from '../coop/simulation.js';
import {
    Spraak, SPRAAK_CHARGE_DURATION, SPRAAK_DASH_DURATION, SPRAAK_DASH_FORCE_MULTIPLIER,
    SPRAAK_DISPOSITION, SPRAAK_ENTITY_TYPE, SPRAAK_PURSUIT_FORCE_MULTIPLIER, SPRAAK_SIZE_MULTIPLIER,
    SPRAAK_DASH_SPEED_MULTIPLIER, SPRAAK_STATE
} from '../entities/spraak.js';

test('Spraak has explicit identity, player-relative size, level HP, no shields, and no guns', () => {
    assert.equal(SPRAAK_ASSET_PATH, 'assets/spraak_wings_middle_256.png');
    const player = new Player(0, 0);
    for (const level of [1, 2, 5]) {
        const spraak = new Spraak(0, 0, level);
        assert.equal(spraak.entityType, SPRAAK_ENTITY_TYPE);
        assert.equal(spraak.radius, player.radius * SPRAAK_SIZE_MULTIPLIER);
        assert.equal(spraak.radius, player.radius);
        assert.equal(spraak.maxHP, level + 1);
        assert.equal(spraak.currentHP, level + 1);
        assert.deepEqual([spraak.maxShieldCharges, spraak.shieldCharges], [0, 0]);
        assert.equal(spraak.fire(), null);
        assert.equal(spraak.fireMissile(), null);
    }
});

function spawnGame(...rolls) {
    const game = {
        players: [], asteroids: [], experimentalRooms: [{ id: 'sector-1', spraakLevel: 1 }],
        gameState: GAME_MODE.EXPERIMENTAL,
        experimentalEntityAreas: null,
        experimentalEncounterStates: new Map([['sector-1', { npcLevel: 2 }]])
    };
    game.spawnSpraak = Game.prototype.spawnSpraak;
    game.rollSpraakSpawn = Game.prototype.rollSpraakSpawn;
    const asteroid = new Asteroid(400, 500, 'large');
    asteroid.roomId = 'sector-1';
    let draws = 0;
    const result = game.rollSpraakSpawn(asteroid, () => rolls[draws++]);
    return { game, asteroid, result, draws };
}

test('Large Asteroid Spraak rolls are deterministic and anchored safely', () => {
    const passing = spawnGame(0.3299, 0, 0.33);
    assert.ok(passing.result instanceof Spraak);
    assert.equal(passing.game.players.length, 1);
    assert.ok(Math.hypot(passing.result.x - 400, passing.result.y - 500)
        > passing.asteroid.radius + passing.result.radius);
    assert.equal(passing.result.level, 1);
    assert.equal(passing.result.disposition, SPRAAK_DISPOSITION.DEFENSIVE);
    assert.equal(passing.draws, 3);
    const aggressive = spawnGame(0.32, 0, 0.3299);
    assert.equal(aggressive.result.disposition, SPRAAK_DISPOSITION.AGGRESSIVE);
    assert.equal(aggressive.draws, 3);
    const blocked = spawnGame(0.33);
    assert.equal(blocked.result, null);
    assert.equal(blocked.draws, 1);
    const medium = new Asteroid(0, 0, 'medium');
    assert.equal(Game.prototype.rollSpraakSpawn.call({ players: [] }, medium, () => 0), null);
});

test('both large asteroid lifecycle events independently roll for a Spraak', t => {
    t.mock.method(globalThis, 'setTimeout', () => null);
    const game = new Game(null, { headless: true });
    game.gameState = GAME_MODE.EXPERIMENTAL;
    game.initializeExperimentalRooms();
    const roomId = 'experimental-room-1';
    const random = t.mock.method(Math, 'random', () => 0.32);
    const passing = game.spawnAsteroid('large', 4000, 2000, roomId);
    assert.equal(game.players.length, 1);
    random.mock.mockImplementation(() => 0.33);
    const blocked = game.spawnAsteroid('large', 5600, 2000, roomId);
    assert.equal(game.players.length, 1);
    passing.hits = passing.maxHits - 1;
    game.hitTarget(passing);
    assert.equal(game.players.length, 1);
    random.mock.mockImplementation(() => 0.32);
    blocked.hits = blocked.maxHits - 1;
    game.hitTarget(blocked);
    assert.equal(game.players.length, 2);
    assert.equal(game.players.at(-1).clusterAnchor, blocked);
});

test('a defensive spawn prefers a clear side of its asteroid without another random draw', () => {
    const game = new Game(null, { headless: true });
    game.gameState = GAME_MODE.EXPERIMENTAL;
    game.initializeExperimentalRooms();
    const roomId = 'experimental-room-1';
    const anchor = Object.assign(new Asteroid(4800, 2700, 'large'), { roomId });
    const neighbor = Object.assign(new Asteroid(4960, 2700, 'large'), { roomId });
    game.asteroids = [anchor, neighbor];
    for (const asteroid of game.asteroids) game.indexExperimentalEntity('asteroids', asteroid);
    const draws = [0, 0.8];
    const spraak = game.spawnSpraak(anchor, null, () => draws.shift());
    assert.equal(spraak.disposition, SPRAAK_DISPOSITION.DEFENSIVE);
    assert.equal(draws.length, 0);
    assert.ok(Math.hypot(spraak.x - neighbor.x, spraak.y - neighbor.y) >= spraak.radius + neighbor.radius);
    assert.ok(Math.abs(Math.hypot(spraak.x - anchor.x, spraak.y - anchor.y) - 160) < 1e-9);
});

test('Spraak behavior transitions through pursuit, hook, brake, charge, and a doubled divebomb', () => {
    let draws = 0;
    const spraak = new Spraak(0, 0, 1, () => draws++ === 0 ? 0.3 : 0.5);
    spraak.roomId = 'sector-1';
    const target = new Player(500, 0);
    target.roomId = 'sector-1';
    const options = { others: [spraak, target], asteroids: [], worldRules: { wrap: false } };
    spraak.update(0.01, options);
    assert.equal(spraak.state, SPRAAK_STATE.PURSUE);
    target.x = 100;
    spraak.update(0.01, options);
    assert.equal(spraak.state, SPRAAK_STATE.HOOK);
    assert.equal(spraak.orbitDuration, 4);
    const chosenDuration = spraak.orbitDuration;
    spraak.update(1, options);
    assert.equal(spraak.orbitDuration, chosenDuration);
    spraak.update(3, options);
    assert.equal(spraak.state, SPRAAK_STATE.BRAKE);
    target.x = spraak.x + 100;
    target.y = spraak.y;
    spraak.vx = 0;
    spraak.vy = 0;
    spraak.update(0.01, options);
    assert.equal(spraak.state, SPRAAK_STATE.CHARGE);
    assert.equal(spraak.stateTimer, SPRAAK_CHARGE_DURATION);
    spraak.update(0.5, options);
    assert.equal(spraak.state, SPRAAK_STATE.CHARGE);
    assert.equal(spraak.stateTimer, SPRAAK_CHARGE_DURATION - 0.5);
    spraak.update(SPRAAK_CHARGE_DURATION - 0.51, options);
    assert.equal(spraak.state, SPRAAK_STATE.CHARGE);
    assert.ok(spraak.stateTimer > 0);
    spraak.update(spraak.stateTimer, options);
    assert.equal(spraak.state, SPRAAK_STATE.DASH);
    assert.equal(spraak.stateTimer, SPRAAK_DASH_DURATION);
    assert.equal(SPRAAK_DASH_DURATION, 0.75);
    assert.equal(SPRAAK_DASH_FORCE_MULTIPLIER, 24);
    assert.equal(SPRAAK_DASH_SPEED_MULTIPLIER, 10);
    assert.equal(SPRAAK_PURSUIT_FORCE_MULTIPLIER, 0.8);
    assert.ok(spraak.dashDirection.x > 0);
    assert.ok(SPRAAK_DASH_FORCE_MULTIPLIER > SPRAAK_PURSUIT_FORCE_MULTIPLIER * 10);
    assert.equal(spraak.rotation, Math.PI / 2);
    const velocityBefore = spraak.vx;
    spraak.update(0.05, options);
    assert.ok(spraak.vx - velocityBefore > spraak.getEffectiveThrust() * SPRAAK_PURSUIT_FORCE_MULTIPLIER * 0.05);
});

test('Spraak charge vibration is state-derived and never changes world position', () => {
    const spraak = new Spraak(12, 34);
    assert.deepEqual(spraak.getChargeRenderOffset(10), { x: 0, y: 0 });
    spraak.state = SPRAAK_STATE.CHARGE;
    assert.notDeepEqual(spraak.getChargeRenderOffset(10), { x: 0, y: 0 });
    assert.notDeepEqual(spraak.getChargeRenderOffset(10), spraak.getChargeRenderOffset(20));
    assert.deepEqual([spraak.x, spraak.y], [12, 34]);
    spraak.state = SPRAAK_STATE.DASH;
    assert.deepEqual(spraak.getChargeRenderOffset(20), { x: 0, y: 0 });
    assert.deepEqual([spraak.x, spraak.y], [12, 34]);
});

test('Spraak cancels its charge when its target becomes invalid', () => {
    const spraak = new Spraak(0, 0, 1, () => 0.1);
    const target = new Player(100, 0);
    Object.assign(spraak, { roomId: 'sector-1', target, state: SPRAAK_STATE.CHARGE,
        stateTimer: SPRAAK_CHARGE_DURATION });
    target.roomId = 'sector-1';
    target.isDead = true;
    spraak.update(0.1, { others: [spraak, target], asteroids: [], worldRules: { wrap: false } });
    assert.equal(spraak.target, null);
    assert.equal(spraak.state, SPRAAK_STATE.ROAM);
    assert.deepEqual(spraak.getChargeRenderOffset(10), { x: 0, y: 0 });
});

test('Spraak rendering has no target pointer while retaining hook state', () => {
    const spraak = new Spraak(0, 0);
    spraak.state = SPRAAK_STATE.HOOK;
    spraak.target = { x: 100, y: 0 };
    let strokes = 0;
    const fills = [];
    const ctx = {
        save() {}, restore() {}, rotate() {}, drawImage() {}, fillText() {},
        fillRect(...args) { fills.push({ style: this.fillStyle, args }); },
        strokeRect() {}, translate() {}, scale() {},
        stroke() { strokes++; }
    };
    spraak.currentHP = 1;
    const hpBefore = spraak.currentHP;
    spraak.draw(ctx, { spraak: {} }, { apply() {} });
    assert.equal(strokes, 0);
    assert.ok(spraak.target);
    assert.equal(spraak.currentHP, hpBefore);
    assert.equal(fills.filter(fill => fill.style === 'rgba(46, 214, 103, 1)').length, 1);
    assert.equal(fills.filter(fill => fill.style === 'rgba(46, 214, 103, 0.18)').length, 1);

    fills.length = 0;
    spraak.isDead = true;
    spraak.draw(ctx, { spraak: {} }, { apply() {} });
    assert.equal(fills.length, 0);
});

test('confirmed Spraak rewards are 25 XP per level with no debris or capsules', () => {
    for (const [level, expectedXP] of [[1, 25], [3, 75]]) {
        const spraak = new Spraak(0, 0, level);
        const killer = { capsules: 0, addCapsule() { this.capsules++; } };
        const rewards = [];
        const game = { awardXP(owner, amount, source) { rewards.push({ owner, amount, source }); } };
        assert.equal(getSpraakXPReward(spraak), expectedXP);
        assert.equal(Game.prototype.resolveSpraakKillReward.call(game, spraak, killer), expectedXP);
        assert.deepEqual(rewards, [{ owner: killer, amount: expectedXP, source: spraak }]);
        assert.equal(killer.capsules, 0);
        assert.equal('spawnDebrisBurst' in game, false);
    }
});

test('ordinary NPC XP and capsule formulas remain unchanged', () => {
    const npc = new Player(0, 0);
    npc.isNPC = true;
    npc.resetLevelProgress();
    npc.initializeNPCLevel(3, () => 0);
    assert.equal(Game.prototype.getNPCXPReward.call({}, npc), 300);
    assert.equal(npc.maxHP, 8);
});

test('Spraak remains outside ordinary Adventure population classification', () => {
    const spraak = new Spraak(0, 0, 8);
    spraak.roomId = 'sector-1';
    const game = { gameState: GAME_MODE.EXPERIMENTAL };
    assert.equal(Game.prototype.isLivingOrdinaryExperimentalRoomEnemy.call(game, spraak, 'sector-1'), false);
});

test('roaming Spraaks retain the first nearest eligible asteroid in a distance tie', () => {
    const spraak = Object.assign(new Spraak(0, 0, 1, () => 0.1), { roomId: 'home' });
    const at = (x, roomId, isDestroyed = false) => ({ x, y: 0, radius: 20, roomId, isDestroyed });
    const first = at(20, 'home');
    const asteroids = [at(40, 'home'), at(1, 'away'), at(2, 'home', true), first, at(-20, 'home')];
    spraak.update(1 / 60, { asteroids, worldRules: { wrap: false } });
    assert.equal(spraak.clusterAnchor, first);
});

test('defensive Spraaks seek local large asteroid cover and fly around the bodies', () => {
    let draws = 0;
    const roomId = 'home';
    const spraak = Object.assign(new Spraak(50, 100, 1, () => { draws++; return 0.8; }), { roomId });
    const threat = Object.assign(new Player(-350, 100), { roomId });
    const rock = (x, y, size, area = roomId) => Object.assign(new Asteroid(x, y, size), {
        roomId: area, vx: 0, vy: 0
    });
    const cover = rock(115, 245, 'large');
    const backup = rock(400, 0, 'large');
    const farAway = rock(660, 230, 'large');
    const invalid = [rock(53, 100, 'large', 'away'), Object.assign(rock(54, 100, 'large'), { isDestroyed: true })];
    const other = rock(100, 0, 'medium');
    const field = [cover, backup, farAway, other, ...invalid];
    const options = { others: [spraak, threat], asteroids: field, worldRules: { wrap: false } };
    spraak.update(1 / 60, options);
    assert.equal(Spraak.prototype.isDefensiveCover.call(spraak, other), false);
    assert.equal(spraak.clusterAnchor, cover);
    assert.equal(spraak.state, SPRAAK_STATE.EVADE);
    assert.ok(spraak.vx > 0);
    const start = { x: spraak.x, y: spraak.y };

    for (let step = 0; step < 180; step++) {
        spraak.update(1 / 60, options);
        assert.ok([SPRAAK_STATE.ROAM, SPRAAK_STATE.EVADE].includes(spraak.state));
        assert.equal(spraak.target, null);
        for (const asteroid of [cover, backup, farAway, other]) {
            assert.ok(Math.hypot(spraak.x - asteroid.x, spraak.y - asteroid.y) >= spraak.radius + asteroid.radius);
        }
    }
    assert.ok(Math.hypot(spraak.x - start.x, spraak.y - start.y) > 100);
    assert.equal(draws, 1);
    spraak.clusterAnchor.isDestroyed = true;
    const previous = spraak.clusterAnchor;
    spraak.update(1 / 60, options);
    assert.ok([cover, backup, farAway].includes(spraak.clusterAnchor));
    assert.notEqual(spraak.clusterAnchor, previous);
});

test('defensive Spraaks flee without cover and coast when undisturbed', () => {
    const roomId = 'home';
    const spraak = Object.assign(new Spraak(50, 50, 1, () => 0.8), { roomId });
    const threat = Object.assign(new Player(450, 50), { roomId });
    const options = { others: [spraak, threat], worldRules: { wrap: false } };
    spraak.update(0.1, options);
    assert.equal(spraak.clusterAnchor, null);
    assert.ok(spraak.vx < 0);
    assert.equal(spraak.vy, 0);
    threat.roomId = 'away';
    const speed = spraak.vx;
    spraak.update(0.1, options);
    assert.equal(spraak.state, SPRAAK_STATE.ROAM);
    assert.equal(spraak.vx, speed);
});

test('defensive steering predicts orbit motion using the orbit instead of initial asteroid velocity', () => {
    const roomId = 'home';
    const spraak = Object.assign(new Spraak(0, 0, 1, () => 0.8), { roomId, defensiveCoverTimer: 1 });
    const asteroid = Object.assign(new Asteroid(0, 0, 'large'), { roomId, vx: -800, vy: 0 });
    asteroid.configureOrbit({ centerX: 0, centerY: 0, radiusX: 240, radiusY: 150, phase: 0, angularSpeed: 0.5 });
    assert.deepEqual(spraak.getDefensiveForce(1 / 60, [], [asteroid]), { x: 0, y: 0 });
});

test('defensive Spraaks slide on swept asteroid contact and retain tangential momentum', () => {
    const roomId = 'home';
    const spraak = Object.assign(new Spraak(250, 0, 1, () => 0.8), {
        roomId, previousX: -200, previousY: 0, vx: 450, vy: 75
    });
    const asteroid = Object.assign(new Asteroid(50, 0, 'large'), { roomId, previousX: 0, previousY: 0 });
    assert.equal(spraak.resolveDefensiveAsteroidContacts([asteroid], 1), true);
    assert.ok(spraak.x < asteroid.x - asteroid.radius - spraak.radius);
    assert.equal(spraak.y, 0);
    assert.equal(spraak.vx, 50);
    assert.equal(spraak.vy, 75);
});

test('opposing rock contacts move a defensive Spraak out along the gap', () => {
    const roomId = 'home';
    const spraak = Object.assign(new Spraak(0, 0, 1, () => 0.8), { roomId });
    const rocks = [-80, 80].map(x => Object.assign(new Asteroid(x, 0, 'large'), { roomId }));
    for (let step = 0; step < 3; step++) {
        spraak.previousX = spraak.x;
        spraak.previousY = spraak.y;
        spraak.resolveDefensiveAsteroidContacts(rocks, 1 / 60);
        assert.ok(spraak.x > rocks[0].x && spraak.x < rocks[1].x);
    }
    for (const rock of rocks) {
        assert.ok(Math.hypot(spraak.x - rock.x, spraak.y - rock.y) >= spraak.radius + rock.radius);
    }
});

test('Adventure resolves orbiting asteroid sweeps only for defensive Spraaks in active sectors', () => {
    const game = new Game(null, { headless: true });
    game.gameState = GAME_MODE.EXPERIMENTAL;
    game.initializeExperimentalRooms();
    const roomId = 'experimental-room-1';
    const inactiveRoom = 'experimental-room-2';
    const pilot = Object.assign(new Player(6000, 2800, 1), { roomId });
    const defensive = Object.assign(new Spraak(4800, 2700, 4, () => 0.8), { roomId, id: 3 });
    const aggressive = Object.assign(new Spraak(4800, 2700, 4, () => 0.1), { roomId, id: 4 });
    const inactive = Object.assign(new Spraak(4500, 12000, 4, () => 0.8), { roomId: inactiveRoom, id: 5 });
    const asteroid = Object.assign(new Asteroid(0, 0, 'large'), { roomId });
    asteroid.configureOrbit({ centerX: 4800, centerY: 2700, radiusX: 300, radiusY: 0,
        phase: Math.PI, angularSpeed: Math.PI });
    defensive.getDefensiveForce = () => ({ x: 0, y: 0 });
    aggressive.update = () => {};
    game.asteroids = [asteroid];
    game.indexExperimentalEntity('asteroids', asteroid);
    game.players = [pilot, defensive, aggressive, inactive];
    for (const ship of game.players) game.indexExperimentalEntity('players', ship);

    game.update(1);

    assert.equal(asteroid.x, 5100);
    assert.ok(defensive.x > asteroid.x + asteroid.radius + defensive.radius);
    assert.equal(defensive.vx, 600);
    assert.equal(defensive.currentHP, defensive.maxHP);
    assert.equal(aggressive.x, 4800);
    assert.equal(inactive.x, 4500);
    assert.equal(inactive.previousX, undefined);
});

test('confirmed owned hull damage provokes a defensive Spraak only once', () => {
    const game = new Game(null, { headless: true });
    game.gameState = GAME_MODE.EXPERIMENTAL;
    game.initializeExperimentalRooms();
    const roomId = 'experimental-room-1';
    const spraak = Object.assign(new Spraak(4800, 2700, 6, () => 0.8), { roomId });
    const attacker = Object.assign(new Player(5200, 2700, 1), { roomId });
    const nearby = Object.assign(new Player(5100, 2700, 2), { roomId });
    game.players = [attacker, nearby, spraak];
    for (const player of game.players) game.indexExperimentalEntity('players', player);

    spraak.spawnImmunityTimer = 0.5;
    assert.equal(game.resolvePlayerDamage(spraak, 1, attacker), undefined);
    spraak.spawnImmunityTimer = 0;
    assert.equal(game.resolvePlayerDamage(spraak, 0, attacker).hpLost, 0);
    assert.equal(game.resolvePlayerDamage(spraak, 1, new Asteroid(4800, 2700, 'medium')).hpLost, 1);
    assert.equal(spraak.disposition, SPRAAK_DISPOSITION.DEFENSIVE);

    assert.equal(game.resolvePlayerDamage(spraak, 1, { owner: { owner: attacker } }).hpLost, 1);
    assert.equal(spraak.disposition, SPRAAK_DISPOSITION.AGGRESSIVE);
    assert.equal(spraak.target, attacker);
    assert.equal(spraak.state, SPRAAK_STATE.PURSUE);
    game.resolvePlayerDamage(spraak, 1, nearby);
    assert.equal(spraak.target, attacker);

    game.unindexExperimentalEntity('players', attacker);
    game.unindexExperimentalEntity('players', nearby);
    attacker.roomId = nearby.roomId = 'experimental-room-2';
    game.indexExperimentalEntity('players', attacker);
    game.indexExperimentalEntity('players', nearby);
    const before = { x: spraak.x, y: spraak.y };
    game.update(1 / 60);
    assert.deepEqual({ x: spraak.x, y: spraak.y }, before);
    assert.equal(spraak.disposition, SPRAAK_DISPOSITION.AGGRESSIVE);
    game.unindexExperimentalEntity('players', nearby);
    nearby.roomId = roomId;
    game.indexExperimentalEntity('players', nearby);
    game.update(1 / 60);
    assert.equal(spraak.target, nearby);
    assert.equal(spraak.disposition, SPRAAK_DISPOSITION.AGGRESSIVE);
});

test('provocation without an eligible retaliation target falls back to ordinary acquisition', () => {
    const game = new Game(null, { headless: true });
    const roomId = 'experimental-room-1';
    const spraak = Object.assign(new Spraak(100, 200, 4, () => 0.8), { roomId, spawnImmunityTimer: 0 });
    const nearby = Object.assign(new Player(500, 200, 1), { roomId });
    const expiredOwner = Object.assign(new Player(200, 200, 2), { roomId });
    game.players = [spraak, nearby];
    game.resolvePlayerDamage(spraak, 1, { owner: expiredOwner });
    assert.equal(spraak.disposition, SPRAAK_DISPOSITION.AGGRESSIVE);
    assert.equal(spraak.target, null);
    spraak.update(1 / 60, { others: game.players, worldRules: { wrap: false } });
    assert.equal(spraak.target, nearby);
    assert.equal(spraak.state, SPRAAK_STATE.PURSUE);
});

test('a confirmed attack absorbed by a Spraak shield still provokes it', () => {
    const game = new Game(null, { headless: true });
    const roomId = 'experimental-room-1';
    const spraak = Object.assign(new Spraak(100, 200, 4, () => 0.8), { roomId, spawnImmunityTimer: 0 });
    const attacker = Object.assign(new Player(500, 200, 1), { roomId });
    game.players = [spraak, attacker];
    spraak.applyShieldUpgrade();
    assert.deepEqual(game.resolvePlayerDamage(spraak, 1, attacker), { shieldsConsumed: 1, hpLost: 0, died: false });
    assert.equal(spraak.disposition, SPRAAK_DISPOSITION.AGGRESSIVE);
    assert.equal(spraak.target, attacker);
});

test('two co-op recipients observe the same Spraak evasion and retaliation', t => {
    t.mock.method(Math, 'random', () => 0.8);
    const session = createCoopSimulation();
    session.admit(1);
    session.admit(2);
    const { game } = session;
    const [pilot, guest] = game.players.filter(player => !player.isNPC);
    const { roomId } = pilot;
    const spraak = Object.assign(new Spraak(pilot.x + 400, pilot.y, 4, () => 0.8), {
        roomId, id: 1000, spawnImmunityTimer: 0
    });
    game.players.push(spraak);
    game.indexExperimentalEntity('players', spraak);
    const record = pilotId => session.snapshot(pilotId).players.find(ship => ship.entityType === SPRAAK_ENTITY_TYPE);
    const originX = spraak.x;
    session.step(1 / 60, new Map());
    const evading = record(1);
    assert.deepEqual(record(2), evading);
    assert.equal(evading.state, SPRAAK_STATE.EVADE);
    assert.ok(evading.x > originX);
    assert.equal(Object.hasOwn(evading, 'disposition'), false);

    game.resolvePlayerDamage(spraak, 1, guest);
    session.step(1 / 60, new Map());
    const pursuing = record(1);
    assert.deepEqual(record(2), pursuing);
    assert.equal(pursuing.state, SPRAAK_STATE.PURSUE);
    assert.equal(pursuing.currentHP, 4);
    assert.equal(spraak.target, guest);
});

test('Spraak overlap damages ships only while its Adventure sector is active', () => {
    const game = new Game(null, { headless: true });
    game.gameState = GAME_MODE.EXPERIMENTAL;
    game.initializeExperimentalRooms();
    const starter = 'experimental-room-1';
    const distant = 'experimental-room-2';
    const pilot = Object.assign(new Player(4800, 2700), { roomId: starter });
    const spraak = Object.assign(new Spraak(4700, 12000, 2), { roomId: distant });
    const ship = Object.assign(new Player(4700, 12000, 2), { isNPC: true, roomId: distant, spawnImmunityTimer: 0 });
    ship.restoreShieldCharges(0);
    game.players = [pilot, spraak, ship];
    for (const player of game.players) game.indexExperimentalEntity('players', player);
    const hp = ship.currentHP;
    game.update(1 / 60);
    assert.equal(ship.currentHP, hp);

    game.unindexExperimentalEntity('players', pilot);
    Object.assign(pilot, { roomId: distant, x: 7200, y: 12000 });
    game.indexExperimentalEntity('players', pilot);
    game.update(1 / 60);
    assert.ok(ship.currentHP < hp);
});
