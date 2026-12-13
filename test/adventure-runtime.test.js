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
        const starterPlayers = game.getExperimentalAreaEntities(pilot.roomId, 'players');
        assert.equal(starterPlayers.some(player => player.isNPC && !(player instanceof Spraak)), false);
        assert.equal(game.getExperimentalEncounterState(pilot.roomId), null);
        assert.deepEqual(new Set(game.asteroids.map(asteroid => asteroid.orbit.clusterId)), new Set(['bottom-left', 'top-right']));
        assert.ok(starterPlayers.filter(player => player instanceof Spraak).every(spraak => spraak.level === 1));
        assert.ok(starterPlayers.some(player => player instanceof Spraak));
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
    assert.ok(game.getExperimentalAreaEntities(pilot.roomId, 'players')
        .filter(player => player instanceof Spraak).every(spraak => spraak.level === 1));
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
    assert.equal(game.getExperimentalEncounterState(pilot.roomId), null);
    const regionalNPCs = game.players.filter(player => player.isOrdinaryExperimentalNPC);
    assert.equal(regionalNPCs.length, 63);
    assert.ok(regionalNPCs.every(player => player.level === game.getExperimentalRoom(player.roomId).npcLevel));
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

test('Adventure minimap projects the pilot position proportionally within the current room', () => {
  const [room] = createExperimentalOpenWorldAreas(EXPERIMENTAL_ROOM_WIDTH, EXPERIMENTAL_ROOM_HEIGHT);
  const owner = { id: 1, x: 4800, y: 2700, roomId: room.id };
  const arcs = [];
  const ctx = {
    fillStyle: '', strokeStyle: '', lineWidth: 0,
    fillRect() {}, strokeRect() {}, save() {}, restore() {}, rect() {}, clip() {},
    beginPath() {}, stroke() {}, fill() {}, moveTo() {}, lineTo() {},
    arc(x, y, radius) { arcs.push({ x, y, radius }); }
  };

  const draw = () => HUD.prototype.drawMinimap.call({}, ctx, [owner], [], {}, false, {
    usesRooms: true, owner, rooms: [room], hazards: []
  });
  draw();
  assert.deepEqual(arcs, [{ x: 1740, y: 970, radius: 4 }]);
  owner.x += 960;
  owner.y += 540;
  draw();

  const horizontalScale = (arcs[1].x - arcs[0].x) / 960;
  const verticalScale = (arcs[1].y - arcs[0].y) / 540;
  assert.ok(horizontalScale > 0);
  assert.ok(Math.abs(horizontalScale - verticalScale) < 1e-10,
    'one uniform projection scale preserves geometry');
});

test('Adventure minimap excludes enemies, other pilots and hazards without changing canonical entities', () => {
  const [room] = createExperimentalOpenWorldAreas(EXPERIMENTAL_ROOM_WIDTH, EXPERIMENTAL_ROOM_HEIGHT);
  const human = { id: 1, x: 4800, y: 2700, roomId: room.id, color: '#00ffff' };
  const npc = { id: 2, x: 5000, y: 2700, roomId: room.id, color: '#ff00ff', isNPC: true };
  const spraak = {
    id: 0, x: 5200, y: 2700, roomId: room.id, color: '#ffffff', isNPC: true,
    entityType: SPRAAK_ENTITY_TYPE
  };
  const otherPilot = { id: 3, x: 5400, y: 2700, roomId: room.id, color: '#99ff00' };
  const canonicalPlayers = [human, npc, spraak, otherPilot];
  const hazards = [{ x: 4800, y: 2400, roomId: room.id }];
  const asteroids = [{ x: 4800, y: 2000, radius: 100, roomId: room.id }];
  const markerColors = [];
  const ctx = {
    fillStyle: '', strokeStyle: '', lineWidth: 0,
    fillRect() {}, strokeRect() {}, save() {}, restore() {}, rect() {}, clip() {},
    beginPath() {}, stroke() {}, moveTo() {}, lineTo() {}, arc() {},
    fill() { markerColors.push(this.fillStyle); }
  };

  HUD.prototype.drawMinimap.call({}, ctx, canonicalPlayers, asteroids, {}, false, {
    usesRooms: true, owner: human, rooms: [room], hazards
  });

  assert.deepEqual(markerColors, [human.color]);
  assert.deepEqual(canonicalPlayers, [human, npc, spraak, otherPilot]);
  assert.equal(hazards.length, 1);
  assert.equal(asteroids.length, 1);
});
