import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, GAME_MODE, SPRAAK_ASSET_PATH, getSpraakXPReward } from '../game.js';
import { Asteroid } from '../entities/asteroid.js';
import { Player } from '../entities/player.js';
import {
    Spraak, SPRAAK_CHARGE_DURATION, SPRAAK_DASH_DURATION, SPRAAK_DASH_FORCE_MULTIPLIER,
    SPRAAK_ENTITY_TYPE, SPRAAK_PURSUIT_FORCE_MULTIPLIER, SPRAAK_SIZE_MULTIPLIER,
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

function spawnGame(randomValue) {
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
    return { game, asteroid, result: Game.prototype.rollSpraakSpawn.call(game, asteroid, () => randomValue) };
}

test('Large Asteroid Spraak rolls are deterministic and anchored safely', () => {
    const passing = spawnGame(0);
    assert.ok(passing.result instanceof Spraak);
    assert.equal(passing.game.players.length, 1);
    assert.ok(Math.hypot(passing.result.x - 400, passing.result.y - 500)
        > passing.asteroid.radius + passing.result.radius);
    assert.equal(passing.result.level, 1);
    assert.equal(spawnGame(0.5).result, null);
    const medium = new Asteroid(0, 0, 'medium');
    assert.equal(Game.prototype.rollSpraakSpawn.call({ players: [] }, medium, () => 0), null);
});

test('Spraak behavior transitions through pursuit, hook, brake, charge, and a doubled divebomb', () => {
    const spraak = new Spraak(0, 0, 1, () => 0.5);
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
    const spraak = new Spraak(0, 0);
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
    const spraak = Object.assign(new Spraak(0, 0, 1), { roomId: 'home' });
    const at = (x, roomId, isDestroyed = false) => ({ x, y: 0, radius: 20, roomId, isDestroyed });
    const first = at(20, 'home');
    const asteroids = [at(40, 'home'), at(1, 'away'), at(2, 'home', true), first, at(-20, 'home')];
    spraak.update(1 / 60, { asteroids, worldRules: { wrap: false } });
    assert.equal(spraak.clusterAnchor, first);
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
