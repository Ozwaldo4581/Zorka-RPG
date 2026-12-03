import test from 'node:test';
import assert from 'node:assert/strict';
import { Player } from '../entities/player.js';
import { Spraak, SPRAAK_ENTITY_TYPE } from '../entities/spraak.js';
import { Game, GAME_MODE, EXPERIMENTAL_ROOM_WIDTH, EXPERIMENTAL_ROOM_HEIGHT } from '../game.js';
import { HUD } from '../ui/hud.js';
import { createCoopSimulation } from '../coop/simulation.js';
import { ExperimentalProfileStore, LEGACY_PROFILE_STORAGE_KEY } from '../persistence/experimental_profiles.js';
import { ADVENTURE_SHOP, createExperimentalOpenWorldAreas } from '../world/experimental_rooms.js';

test('live solo and co-op start at the center of the restored world with both starter asteroid fields', t => {
    t.mock.method(Math, 'random', () => 0.25);
    const solo = new Game(null, { headless: true });
    solo.startExperimentalMode();
    const coop = createCoopSimulation();
    coop.admit(1);
    for (const game of [solo, coop.game]) {
        const pilot = game.getHumanPlayer();
        assert.deepEqual([pilot.roomId, pilot.x, pilot.y], [ADVENTURE_SHOP.roomId, 4800, 2700]);
        assert.equal(game.experimentalRooms.length, 20);
        assert.equal(game.experimentalDoors.length, 22);
        assert.equal(game.experimentalRooms.some(area => area.id.startsWith('experimental-sector-0-')), false);
        assert.equal(game.players.some(player => player.isNPC && !(player instanceof Spraak)), false);
        assert.equal(game.getExperimentalEncounterState(pilot.roomId), null);
        assert.deepEqual(new Set(game.asteroids.map(asteroid => asteroid.orbit.clusterId)), new Set(['bottom-left', 'top-right']));
        assert.ok(game.asteroids.every(asteroid => asteroid.roomId === pilot.roomId));
        assert.ok(game.players.filter(player => player instanceof Spraak).every(spraak => spraak.level === 1));
        assert.ok(game.players.some(player => player instanceof Spraak));
    }
});

test('starter asteroid spawn and destruction still roll independently for level-one Spraaks and splitting', t => {
    const game = new Game(null, { headless: true });
    t.mock.method(Math, 'random', () => 0.32);
    const timers = [];
    t.mock.method(globalThis, 'setTimeout', callback => { timers.push(callback); });
    game.startExperimentalMode({ name: 'Veteran', level: 9, encounterLevel: 32, newGamePlusCycle: 3 });
    const pilot = game.getHumanPlayer();
    const countSpraaks = () => game.players.filter(player => player instanceof Spraak).length;
    const initial = countSpraaks();
    const asteroid = game.asteroids[0];
    const clusterId = asteroid.orbit.clusterId;
    asteroid.hits = asteroid.maxHits - 1;
    game.hitTarget(asteroid, pilot);
    assert.equal(countSpraaks(), initial + 1);
    assert.equal(game.asteroids.filter(asteroid => asteroid.size === 'medium').length, 3);
    assert.equal(game.asteroids.includes(asteroid), false);
    assert.equal(timers.length, 1);
    timers[0]();
    assert.equal(countSpraaks(), initial + 2);
    assert.equal(game.asteroids.at(-1).orbit.clusterId, clusterId);
    assert.ok(game.players.filter(player => player instanceof Spraak).every(spraak => spraak.level === 1));
});

test('legacy profile loads and saves RPG progression while its old encounter level stays inert', t => {
    t.mock.method(Math, 'random', () => 0.75);
    const legacy = { name: 'Veteran', level: 5, totalXP: 2000, scrap: 1400, deaths: 2,
        encounterLevel: 89, equippedPrimaryGun: 'Laser', weaponPurchaseTiers: { Laser: 1 },
        purchasedUtilities: { Boost: true }, shipUpgrades: { hullProtection: 1 },
        unlockedShortcutIds: ['sector-1-to-4'] };
    const storage = new Map([[LEGACY_PROFILE_STORAGE_KEY, JSON.stringify({ slots: [legacy] })]]);
    const store = new ExperimentalProfileStore({
        getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value)
    });
    const game = new Game(null, { headless: true });
    game.experimentalProfiles = store;
    game.selectedExperimentalProfileSlot = 0;
    game.startExperimentalMode(store.getProfile(0));
    const pilot = game.getHumanPlayer();
    assert.deepEqual([pilot.level, pilot.totalXP, pilot.scrap, pilot.deaths], [5, 2000, 1400, 2]);
    assert.equal(pilot.equippedPrimaryGun, 'Laser');
    assert.equal(pilot.getWeaponPurchaseTier('Laser'), 1);
    assert.equal(pilot.ownsUtility('Boost'), true);
    assert.equal(pilot.shipUpgrades.hullProtection, 1);
    assert.equal(game.experimentalEncounterStates.size, 0);
    assert.equal(game.players.some(player => player.isNPC), false);
    assert.equal(game.saveExperimentalProfile(pilot), true);
    assert.equal(store.getProfile(0).encounterLevel, 89);
    assert.deepEqual(store.getProfile(0).unlockedShortcutIds, legacy.unlockedShortcutIds);
});

test('solo shop suppresses flight inputs while asteroid orbits and hazard damage continue', t => {
    t.mock.method(Math, 'random', () => 0.75);
    const game = new Game(null, { headless: true });
    game.startExperimentalMode();
    const pilot = game.getHumanPlayer();
    Object.assign(pilot, { x: ADVENTURE_SHOP.x, y: ADVENTURE_SHOP.y, spawnImmunityTimer: 0 });
    const satellite = game.hazards[0];
    Object.assign(satellite, { x: pilot.x, y: pilot.y, vx: 0, vy: 0 });
    const orbit = game.asteroids[0].orbit;
    const phase = orbit.phase;
    const health = pilot.currentHP + pilot.shieldCharges;
    const ammo = pilot.clipRounds;
    game.isShopMenuOpen = true;
    game.keys.KeyW = true;
    game.mouse.clicked = true;
    game.update(1 / 60);
    assert.notEqual(orbit.phase, phase);
    assert.ok(pilot.currentHP + pilot.shieldCharges < health);
    assert.equal(pilot.isThrusting, false);
    assert.equal(pilot.clipRounds, ammo);
    assert.equal(pilot.spawnImmunityTimer, 0);
});

test('Adventure NPC death reconciles the canonical population to one', () => {
  const human = new Player(100, 100, 1);
  const npc = new Player(200, 200, 2); npc.isNPC = true; npc.isOrdinaryExperimentalNPC = true; npc.roomId = 'experimental-room-1';
  const game = {
    gameState: GAME_MODE.EXPERIMENTAL, players: [human, npc], experimentalAreaIndexes: new Map(),
    experimentalRooms: [{ id: npc.roomId, roomNumber: 1 }],
    experimentalEncounterStates: new Map([[npc.roomId, { npcLevel: 1 }]]),
    spawnOrdinaryExperimentalRoomNPCs(roomId, placed, count) { const replacement = new Player(300, 300, 3); replacement.isNPC = true; replacement.isOrdinaryExperimentalNPC = true; replacement.roomId = roomId; this.players.push(replacement); return [replacement]; }
  };
  game.experimentalAreaIndexes.set(npc.roomId, { players: new Set([npc]) });
  Game.prototype.resolveExperimentalOrdinaryNPCDeath.call(game, npc);
  assert.equal(game.players.filter(player => player.isNPC && !player.isDead).length, 1);
});

test('Adventure minimap uses an undistorted full-world projection', () => {
  const [room] = createExperimentalOpenWorldAreas(EXPERIMENTAL_ROOM_WIDTH, EXPERIMENTAL_ROOM_HEIGHT);
  const owner = { id: 1, x: 4800, y: 2700, roomId: room.id };
  const nearby = { id: 2, x: owner.x + 960, y: owner.y + 540, roomId: room.id };
  const distant = { id: 3, x: room.bounds.right - 1, y: owner.y, roomId: room.id };
  const arcs = [];
  const ctx = {
    fillStyle: '', strokeStyle: '', lineWidth: 0,
    fillRect() {}, strokeRect() {}, save() {}, restore() {}, rect() {}, clip() {},
    beginPath() {}, stroke() {}, fill() {}, moveTo() {}, lineTo() {},
    arc(x, y, radius) { arcs.push({ x, y, radius }); }
  };

  HUD.prototype.drawMinimap.call({}, ctx, [owner, nearby, distant], [], {}, false, {
    usesRooms: true, owner, rooms: [room], hazards: []
  });

  assert.equal(arcs.length, 3, 'every marker in the game world is visible');
  assert.equal((arcs[1].x - arcs[0].x) / 960, (arcs[1].y - arcs[0].y) / 540,
    'one uniform projection scale preserves geometry');
  assert.deepEqual([owner.x, owner.y, nearby.x, nearby.y, distant.x, distant.y],
    [4800, 2700, 5760, 3240, room.bounds.right - 1, 2700]);
});

test('Adventure minimap excludes Spraaks without changing canonical players', () => {
  const [room] = createExperimentalOpenWorldAreas(EXPERIMENTAL_ROOM_WIDTH, EXPERIMENTAL_ROOM_HEIGHT);
  const human = { id: 1, x: 4800, y: 2700, roomId: room.id, color: '#00ffff' };
  const npc = { id: 2, x: 5000, y: 2700, roomId: room.id, color: '#ff00ff', isNPC: true };
  const spraak = {
    id: 0, x: 5200, y: 2700, roomId: room.id, color: '#ffffff', isNPC: true,
    entityType: SPRAAK_ENTITY_TYPE
  };
  const canonicalPlayers = [human, npc, spraak];
  const markerColors = [];
  const ctx = {
    fillStyle: '', strokeStyle: '', lineWidth: 0,
    fillRect() {}, strokeRect() {}, save() {}, restore() {}, rect() {}, clip() {},
    beginPath() {}, stroke() {}, moveTo() {}, lineTo() {}, arc() {},
    fill() { markerColors.push(this.fillStyle); }
  };

  HUD.prototype.drawMinimap.call({}, ctx, canonicalPlayers, [], {}, false, {
    usesRooms: true, owner: human, rooms: [room], hazards: []
  });

  assert.deepEqual(markerColors, [human.color, npc.color]);
  assert.equal(canonicalPlayers.includes(spraak), true, 'Spraak remains in the canonical source collection');
  assert.equal(canonicalPlayers.length, 3);
});
