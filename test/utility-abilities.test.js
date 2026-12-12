import test from 'node:test';
import assert from 'node:assert/strict';

import { Player } from '../entities/player.js';
import { Projectile } from '../entities/projectile.js';
import { SpaceDebris } from '../entities/hazards.js';
import { Camera } from '../camera.js';
import { Game, GAME_MODE } from '../game.js';
import { ExperimentalProfileStore } from '../persistence/experimental_profiles.js';
import { createPilotInput, KEYBOARD_PILOT_ACTIONS } from '../pilot-input.js';
import { WORLD_WIDTH } from '../world_config.js';

const own = (player, utility) => {
    assert.equal(player.purchaseUtility(utility), true);
    return player;
};

test('Boost triples max speed, restores exact pre-Boost speed, and enforces twelve-second cooldown', () => {
    const player = own(new Player(0, 0), 'Boost');
    player.vx = 123;
    assert.equal(player.activateBoost(), true);
    assert.equal(Math.hypot(player.vx, player.vy), player.getNormalShipSpeedCap() * 3);
    assert.equal(player.activateBoost(), false);
    player.updateUtilityTimers(1);
    assert.ok(Math.abs(Math.hypot(player.vx, player.vy) - 123) < 1e-9);
    player.updateUtilityTimers(11);
    assert.equal(player.activateBoost(), true);
});

test('innate Emergency Brake uses acceleration over time and stops without reversing', () => {
    const player = new Player(0, 0);
    player.vx = 1000;
    assert.equal(player.activateEmergencyBrake(), true);
    player.update(0.25, { worldRules: { wrap: false } });
    assert.equal(player.vx, 600);
    player.update(0.5, { worldRules: { wrap: false } });
    assert.deepEqual([player.vx, player.vy, player.emergencyBrakeActive], [0, 0, false]);
    player.vx = 100;
    assert.equal(player.activateEmergencyBrake(), true);
});

test('Scrap Magnet attracts nearby Scrap in all directions while Game dispatches primary fire', () => {
    const player = new Player(0, 0);
    player.scrapMagnetActive = true;
    const range = player.radius * 2 * 13;
    assert.equal(player.getScrapMagnetRange(), range);
    const insideAhead = new SpaceDebris(range - 1, 0);
    const insideBeside = new SpaceDebris(0, -(range - 1));
    const outsideRange = new SpaceDebris(-(range + 1), 0);
    for (const debris of [insideAhead, insideBeside, outsideRange]) Object.assign(debris, { vx: 0, vy: 0 });
    const game = {
        gameState: GAME_MODE.EXPERIMENTAL, hazards: [insideAhead, insideBeside, outsideRange],
        players: [player], projectiles: [], experimentalRooms: [], audio: {}, getActiveCameras: () => []
    };
    assert.equal(Game.prototype.applyScrapMagnet.call(game, player, 0.1), 2);
    assert.ok(insideAhead.vx < 0);
    assert.ok(insideBeside.vy > 0);
    assert.deepEqual([outsideRange.vx, outsideRange.vy], [0, 0]);
    Game.prototype.handleFire.call(game, player.id);
    assert.equal(game.projectiles.length, 0);
    player.spawnImmunityTimer = 0;
    const ammo = player.getPrimaryAmmoState().ammo;
    Game.prototype.handleFire.call(game, player.id);
    assert.equal(game.projectiles.length, 1);
    assert.equal(player.getPrimaryAmmoState().ammo, ammo - 1);
});

test('Scrap Magnet homing is finite, capped, and strengthens monotonically toward pickup', () => {
    const player = new Player(0, 0);
    const range = player.getScrapMagnetRange();
    const strengths = [range, range / 2, range / 5, player.radius + 36, 0]
        .map(distance => player.getScrapMagnetHomingStrength(distance));
    assert.equal(strengths[0], 0.5);
    assert.ok(strengths[1] > strengths[0]);
    assert.ok(strengths[2] > strengths[1]);
    assert.equal(strengths.at(-1), 40);
    assert.ok(strengths.every(Number.isFinite));
    assert.ok(strengths.every((strength, index) => index === 0 || strength >= strengths[index - 1]));
});

test('Scrap Magnet uses the shortest displacement across a wrapped seam', () => {
    const player = new Player(1, 100);
    player.scrapMagnetActive = true;
    const debris = new SpaceDebris(WORLD_WIDTH - 1, 100);
    Object.assign(debris, { vx: 0, vy: 0 });
    const game = { gameState: GAME_MODE.SOLO, hazards: [debris] };
    assert.equal(Game.prototype.applyScrapMagnet.call(game, player, 1 / 60), 1);
    assert.ok(debris.vx > 0);
    assert.ok(Math.abs(debris.vy) < 1e-9);
});

test('Scrap Magnet redirects tangential Scrap toward normal pickup and stops on release', () => {
    const player = new Player(0, 0);
    player.scrapMagnetActive = true;
    const debris = new SpaceDebris(300, 0);
    Object.assign(debris, { vx: 0, vy: 500, lifeSpan: 100 });
    const game = { gameState: GAME_MODE.EXPERIMENTAL, hazards: [debris] };
    const initialAlignment = -debris.vx / Math.hypot(debris.vx, debris.vy);
    Game.prototype.applyScrapMagnet.call(game, player, 1 / 60);
    const redirectedAlignment = -debris.vx / Math.hypot(debris.vx, debris.vy);
    assert.ok(redirectedAlignment > initialAlignment);

    for (let frame = 0; frame < 600 && Math.hypot(debris.x, debris.y) > player.radius + debris.radius; frame++) {
        Game.prototype.applyScrapMagnet.call(game, player, 1 / 60);
        debris.update(1 / 60, { wrap: false });
    }
    assert.ok(Math.hypot(debris.x, debris.y) <= player.radius + debris.radius);

    player.scrapMagnetActive = false;
    const velocity = [debris.vx, debris.vy];
    assert.equal(Game.prototype.applyScrapMagnet.call(game, player, 1 / 60), 0);
    assert.deepEqual([debris.vx, debris.vy], velocity);
    assert.equal('scrapMagnetTarget' in debris, false);
});

test('Scrap Magnet caps fast debris at the maximum frame step and still allows normal pickup', () => {
    const player = new Player(0, 0);
    player.scrapMagnetActive = true;
    const debris = new SpaceDebris(300, 0);
    Object.assign(debris, { vx: -1500, vy: 1600 });
    const distantDebris = new SpaceDebris(player.getScrapMagnetRange() + 100, 0);
    Object.assign(distantDebris, { vx: 800, vy: 0 });
    const game = {
        gameState: GAME_MODE.EXPERIMENTAL, players: [player],
        hazards: [debris, distantDebris], asteroids: [], projectiles: []
    };
    const dt = 0.1;
    const worldRules = { wrap: false };
    const speed = () => Math.hypot(debris.vx, debris.vy);

    assert.equal(Game.prototype.applyScrapMagnet.call(game, player, dt), 1);
    assert.ok(speed() <= 2000 && speed() > 1999.999999);
    assert.ok(debris.vx < 0 && debris.vy > 0);
    assert.deepEqual([distantDebris.vx, distantDebris.vy], [800, 0]);
    const distantX = distantDebris.x;
    distantDebris.update(dt, worldRules);
    assert.equal(distantDebris.x, distantX + 80);

    player.scrapMagnetActive = false;
    const velocity = [debris.vx, debris.vy];
    assert.equal(Game.prototype.applyScrapMagnet.call(game, player, dt), 0);
    debris.update(dt, worldRules);
    assert.deepEqual([debris.vx, debris.vy], velocity);
    assert.ok(speed() <= 2000);

    player.scrapMagnetActive = true;
    for (let frame = 0; frame < 30 && !debris.isDestroyed; frame++) {
        Game.prototype.applyScrapMagnet.call(game, player, dt);
        assert.ok(speed() <= 2000);
        debris.update(dt, worldRules);
        Game.prototype.checkCollisions.call(game);
    }
    assert.ok(Math.hypot(debris.x - player.x, debris.y - player.y) < player.radius + debris.radius);
    assert.equal(player.scrap, 10);
    assert.deepEqual(game.hazards, [distantDebris]);
});

test('Scrap Magnet held intent releases immediately and render vibration never changes world position', () => {
    const player = new Player(12, 34);
    const game = { isInGameplayState: () => true, keys: { Tab: true }, isShopMenuOpen: false, isPauseMenuOpen: false,
        isValidAimLockTarget: () => false };
    Game.prototype.updateHeldUtilityIntents.call(game, player);
    assert.equal(player.scrapMagnetActive, true);
    assert.notDeepEqual(player.getScrapMagnetRenderOffset(10), { x: 0, y: 0 });
    assert.notDeepEqual(player.getScrapMagnetRenderOffset(10), player.getScrapMagnetRenderOffset(20));
    assert.deepEqual([player.x, player.y], [12, 34]);
    game.keys.Tab = false;
    Game.prototype.updateHeldUtilityIntents.call(game, player);
    assert.equal(player.scrapMagnetActive, false);
    assert.deepEqual(player.getScrapMagnetRenderOffset(20), { x: 0, y: 0 });
    player.spawnImmunityTimer = 0;
    assert.ok(player.fire()?.length > 0);
});

test('Beam Hook preserves radial distance, follows target translation, and releases invalid targets', () => {
    const player = own(new Player(100, 0), 'Beam Hook');
    const target = new Player(0, 0, 2);
    player.lockedAimTarget = target;
    const game = { isInGameplayState: () => true, gameState: GAME_MODE.SOLO, players: [player, target], asteroids: [], hazards: [], projectiles: [] };
    game.keys = { Digit2: true };
    Game.prototype.updateHeldUtilityIntents.call(game, player);
    assert.equal(player.beamHookTarget, null);
    game.keys = { Digit1: true };
    Game.prototype.updateHeldUtilityIntents.call(game, player);
    assert.equal(player.beamHookTarget, target);
    target.x = 25;
    assert.equal(Game.prototype.applyBeamHookConstraint.call(game, player), true);
    assert.ok(Math.abs(Math.hypot(player.x - target.x, player.y - target.y) - 100) < 1e-9);
    target.isDead = true;
    assert.equal(Game.prototype.applyBeamHookConstraint.call(game, player), false);
    assert.equal(player.beamHookTarget, null);
});

test('Phase Shifter is intangible and untargetable for six seconds with a 24-second cooldown', () => {
    const player = own(new Player(0, 0), 'Phase Shifter');
    const game = { players: [player], isInGameplayState: () => true };
    assert.equal(Game.prototype.handleUtilityKeyDown.call(game, 'Digit2'), true);
    assert.deepEqual([player.isTargetable(), player.isIntangible(), player.isDamageImmune()], [false, true, true]);
    player.updateUtilityTimers(6);
    assert.deepEqual([player.isTargetable(), player.isIntangible()], [true, false]);
    assert.equal(player.activatePhaseShifter(), false);
    player.updateUtilityTimers(18);
    assert.equal(player.activatePhaseShifter(), true);
});

test("4d Jacob's Ladder relocates with respawn protection but preserves velocity and progression", () => {
    const player = own(new Player(10, 20), "4d Jacob's Ladder");
    Object.assign(player, { vx: 7, vy: 8, scrap: 99, spawnImmunityTimer: 0 });
    const game = { gameState: GAME_MODE.SOLO, players: [player], asteroids: [], hazards: [],
        isPauseMenuOpen: false, isShopMenuOpen: false, activeModal: null, optionsOpenedFromPause: false,
        isInGameplayState: () => true };
    assert.equal(Game.prototype.handleUtilityKeyDown.call(game, 'Digit3'), true);
    assert.deepEqual([player.vx, player.vy, player.scrap], [7, 8, 99]);
    assert.ok(player.spawnImmunityTimer > 0);
    assert.notDeepEqual([player.x, player.y], [10, 20]);
});

test('Black Hole creates one straight Event Horizon projectile, crosses walls, exits visible bounds, and cools down', () => {
    const player = own(new Player(0, 0), '1/100 Black Hole');
    player.rotation = Math.PI / 2;
    const camera = { x: 0, y: 0, zoom: 1 };
    const game = { gameState: GAME_MODE.SOLO, players: [player], projectiles: [],
        getPlayerOneCamera: () => camera, isInGameplayState: () => true };
    assert.equal(Game.prototype.handleUtilityKeyDown.call(game, 'Digit5'), false);
    assert.equal(Game.prototype.handleUtilityKeyDown.call(game, 'Digit4'), true);
    assert.equal(game.projectiles.length, 1);
    const projectile = game.projectiles[0];
    assert.ok(projectile instanceof Projectile);
    assert.equal(projectile.isUtilityEventHorizon, true);
    assert.equal(Game.prototype.resolveExperimentalProjectileWall.call({ experimentalRooms: [] }, projectile), false);
    projectile.update(1, [], [], [], [], { wrap: false });
    assert.ok(projectile.lifeSpan < 0);
    assert.equal(Game.prototype.fireUtilityBlackHole.call(game, player), false);
    player.updateUtilityTimers(36);
    assert.equal(Game.prototype.fireUtilityBlackHole.call(game, player), true);
});

test('death cleanup resets temporary utility effects but preserves ownership and cooldowns', () => {
    const player = own(new Player(0, 0), 'Boost');
    player.purchaseUtility('Phase Shifter');
    player.activateBoost();
    player.activatePhaseShifter();
    assert.equal(player.activateEmergencyBrake(), true);
    assert.equal(player.emergencyBrakeActive, true);
    const cooldowns = [player.boostCooldownTimer, player.phaseShifterCooldownTimer];
    player.resetTransientLifeState();
    assert.deepEqual([player.boostTimer, player.phaseShifterTimer, player.emergencyBrakeActive], [0, 0, false]);
    assert.deepEqual([player.boostCooldownTimer, player.phaseShifterCooldownTimer], cooldowns);
    assert.deepEqual([player.ownsUtility('Boost'), player.ownsUtility('Phase Shifter')], [true, true]);
    assert.equal(player.ownsUtility('Emergency Break'), true);
});

test('a fresh Adventure profile can brake and keeps the ability through confirmed death and respawn', t => {
    t.mock.method(Math, 'random', () => 0.75);
    const game = new Game(null, { headless: true });
    game.experimentalProfiles = new ExperimentalProfileStore(null);
    game.selectedExperimentalProfileSlot = 0;
    const profile = game.experimentalProfiles.createProfile(0, 'Pilot');
    game.startExperimentalMode(profile);
    const player = game.getHumanPlayer();
    player.vx = 100;
    game.pilotInput.queue(KEYBOARD_PILOT_ACTIONS.KeyQ);
    game.update(0.01);
    assert.equal(player.emergencyBrakeActive, true);
    assert.ok(player.vx < 100);

    player.spawnImmunityTimer = 0;
    player.configureShields(0, 6);
    player.currentHP = 1;
    assert.equal(game.resolvePlayerDamage(player, 1).died, true);
    assert.equal(player.emergencyBrakeActive, false);
    game.respawnPlayer(player);
    assert.equal(player.isDead, false);
    assert.equal(player.ownsUtility('Emergency Break'), true);
    assert.equal(player.emergencyBrakeActive, false);

    player.updateExperimentalRespawnPhase(player.experimentalRespawnPhaseTimer);
    player.vx = 100;
    game.pilotInput.queue(KEYBOARD_PILOT_ACTIONS.KeyQ);
    game.update(0.01);
    assert.equal(player.emergencyBrakeActive, true);
    assert.ok(player.vx < 100);
});

test('Tab is suppressed and held only during gameplay outside editable fields', t => {
    const handlers = new Map();
    const element = { addEventListener() {}, querySelectorAll: () => [] };
    globalThis.window = { addEventListener: (type, handler) => handlers.set(type, handler) };
    globalThis.document = {
        addEventListener() {}, getElementById: () => element, querySelectorAll: () => []
    };
    t.after(() => {
        delete globalThis.window;
        delete globalThis.document;
    });
    const player = new Player(0, 0);
    const game = Object.assign(Object.create(Game.prototype), {
        gameState: GAME_MODE.EXPERIMENTAL, keys: {}, players: [player], canvas: element,
        audio: { unlock() {} }, mouse: {}, pilotInput: createPilotInput()
    });
    game.bindEvents();

    function pressTab(target, repeat = false) {
        let prevented = false;
        handlers.get('keydown')({ code: 'Tab', repeat, target, preventDefault() { prevented = true; } });
        return prevented;
    }

    assert.equal(pressTab(), true);
    assert.equal(game.keys.Tab, true);
    assert.equal(pressTab(undefined, true), true);
    handlers.get('keyup')({ code: 'Tab' });
    assert.equal(game.keys.Tab, false);

    for (const state of [
        { gameState: 'MENU' }, { gameState: 'SPLASH' }, { isPauseMenuOpen: true },
        { isShopMenuOpen: true }, { optionsOpenedFromPause: true }, { activeModal: 'quit' },
        { victoryScreenActive: true }
    ]) {
        Object.assign(game, state);
        assert.equal(pressTab(), false);
        assert.equal(game.keys.Tab, false);
        for (const key of Object.keys(state)) delete game[key];
        game.gameState = GAME_MODE.EXPERIMENTAL;
    }
    for (const target of [{ matches: selector => selector.includes('input') }, { isContentEditable: true }]) {
        assert.equal(pressTab(target), false);
        assert.equal(game.keys.Tab, false);
    }

    assert.equal(pressTab(), true);
    game.updateHeldUtilityIntents(player);
    assert.equal(player.scrapMagnetActive, true);
    for (const code of ['KeyW', 'KeyE']) handlers.get('keydown')({ code, preventDefault() {} });
    assert.equal(game.keys.KeyW, true);
    game.mouse.clicked = true;
    player.beginAimLock({ x: 100, y: 0 }, 'mouse');
    handlers.get('blur')();
    assert.equal(Boolean(game.keys.Tab), false);
    assert.equal(Boolean(game.keys.KeyW), false);
    assert.equal(game.mouse.clicked, false);
    assert.equal(player.lockedAimTarget, null);
    assert.equal(player.scrapMagnetActive, false);
    assert.deepEqual(game.pilotInput.takeActions(), []);
    assert.equal(pressTab(undefined, true), false);
    handlers.get('focus')();
    assert.equal(pressTab(undefined, true), true);
    assert.equal(Boolean(game.keys.Tab), false);
    assert.equal(pressTab(), true);
    assert.equal(game.keys.Tab, true);
});

const xboxPad = (...pressed) => ({
    axes: [0, 0, 1, 0],
    buttons: Array.from({ length: 17 }, (_, index) => ({ pressed: pressed.includes(index) }))
});

test('Xbox RB and Y hold Scrap Magnet and Beam Hook while RT can fire', () => {
    const player = own(new Player(0, 0), 'Beam Hook');
    const target = new Player(100, 0, 2);
    player.roomId = target.roomId = 'combat';
    player.beginAimLock(target);
    player.spawnImmunityTimer = 0;
    const game = Object.assign(Object.create(Game.prototype), {
        gameState: GAME_MODE.EXPERIMENTAL, players: [player, target], projectiles: [],
        audio: {}, getActiveCameras: () => []
    });

    game.updateHeldUtilityIntents(player, xboxPad(3, 5, 7));
    assert.deepEqual([player.scrapMagnetActive, player.beamHookTarget], [true, target]);
    game.handleFire(player.id);
    assert.equal(game.projectiles.length, 1);
    game.updateHeldUtilityIntents(player, xboxPad(3));
    assert.deepEqual([player.scrapMagnetActive, player.beamHookTarget], [false, target]);
    game.updateHeldUtilityIntents(player, null);
    assert.deepEqual([player.scrapMagnetActive, player.beamHookTarget], [false, null]);
});

function adventureControllerGame(player) {
    player.roomId = 'combat';
    const camera = new Camera();
    camera.follow(player);
    return Object.assign(Object.create(Game.prototype), {
        gameState: GAME_MODE.EXPERIMENTAL,
        players: [player], projectiles: [], asteroids: [], hazards: [], vfx: [],
        experimentalRooms: [{ id: player.roomId, roomNumber: 1 }],
        keys: {}, mouse: { x: 960, y: 540 }, touch: Game.prototype.createTouchInputState(),
        pilotInput: createPilotInput(),
        camera,
        audio: { setGameplayMusicMix() {} },
        getGamepads() { return [this.pad]; },
        getActiveCameras: () => [],
        resolveExperimentalSlide() {},
        resolveExperimentalEntityWalls() {},
        resolveExperimentalProjectileWall() {},
        resolveExperimentalPlayerRoomMembership() {},
        checkCollisions() {}
    });
}

test('Adventure X and RT share the current frame launch heading', t => {
    const launches = [];
    const addProjectile = Game.prototype.addProjectile;
    t.mock.method(Game.prototype, 'addProjectile', function (projectile) {
        const speed = Math.hypot(projectile.vx, projectile.vy);
        launches.push({ missile: projectile.isMissile, direction: [projectile.vx / speed, projectile.vy / speed] });
        return addProjectile.call(this, projectile);
    });

    for (const { axes, buttons, expected } of [
        { axes: [0, 0, 1, 0], buttons: [2, 7], expected: [1, 0] },
        { axes: [0, 0, 1, 0], buttons: [2, 6, 7], expected: [5 / Math.sqrt(26), 1 / Math.sqrt(26)] },
        { axes: [0, 0, 0, 0], buttons: [2, 7], expected: [0, -1] }
    ]) {
        const player = new Player(500, 500);
        Object.assign(player, { rotation: 0, spawnImmunityTimer: 0, missileLevel: 2, missileAmmo: 2 });
        const game = adventureControllerGame(player);
        const target = new Player(700, 540, 3);
        Object.assign(target, { roomId: player.roomId, spawnImmunityTimer: 0 });
        game.players.push(target);
        game.pad = { ...xboxPad(), axes: [0, 0, 0, 0] };
        game.update(0);
        game.pad = { ...xboxPad(...buttons), axes };
        launches.length = 0;
        game.update(0.01);

        assert.equal(player.lockedAimTarget, buttons.includes(6) ? target : null);
        assert.equal(launches.length, 2);
        assert.deepEqual(launches.map(launch => Boolean(launch.missile)), [true, false]);
        for (const { direction } of launches) {
            assert.ok(Math.abs(direction[0] - expected[0]) < 1e-10);
            assert.ok(Math.abs(direction[1] - expected[1]) < 1e-10);
        }
    }
});

test('X consumes an edge even when missile eligibility changes during Player.update', () => {
    for (const blocked of [
        { missileShotTimer: 0.005 },
        { missileReloadTimer: 0.005, missileAmmo: 0 },
        { spawnImmunityTimer: 0.005 }
    ]) {
        const player = new Player(500, 500);
        Object.assign(player, { spawnImmunityTimer: 0, missileLevel: 2, missileAmmo: 2 }, blocked);
        const game = adventureControllerGame(player);
        game.pad = xboxPad(2);
        game.update(0.01);
        assert.equal(player.canFireMissile(), true);
        game.update(0.01);
        assert.equal(game.projectiles.length, 0);
        game.pad = xboxPad();
        game.update(0.01);
        game.pad = xboxPad(2);
        game.update(0.01);
        assert.equal(game.projectiles.length, 1);
    }
});

test('Xbox X, LB, and B use missile ammo and utility activation on press edges', () => {
    const player = own(new Player(0, 0), 'Boost');
    Object.assign(player, { spawnImmunityTimer: 0, missileLevel: 3, missileAmmo: 3, vx: 100, roomId: 'combat' });
    const game = adventureControllerGame(player);
    const update = pad => {
        game.pad = pad;
        game.update(0);
    };

    update(xboxPad(2, 4));
    assert.deepEqual([player.missileAmmo, player.emergencyBrakeActive], [2, true]);
    assert.equal(game.projectiles[0].isMissile, true);
    player.missileShotTimer = 0;
    player.emergencyBrakeActive = false;
    update(xboxPad(2, 4));
    assert.deepEqual([player.missileAmmo, player.emergencyBrakeActive], [2, false]);
    update(null);
    update(xboxPad(2));
    assert.equal(player.missileAmmo, 2, 'reconnection does not turn a held X into a fresh press');
    update(xboxPad());
    update(xboxPad(2));
    assert.equal(player.missileAmmo, 1);
    update(xboxPad(1));
    assert.ok(player.boostTimer > 0);
    player.updateUtilityTimers(12);
    update(xboxPad(1));
    assert.equal(player.boostTimer, 0);
    update(xboxPad());
    update(xboxPad(1));
    assert.ok(player.boostTimer > 0);
});

test('menus suppress keyboard and controller utilities and consume one-shot edges until release', () => {
    const player = own(new Player(0, 0), 'Boost');
    Object.assign(player, { spawnImmunityTimer: 0, missileLevel: 1, missileAmmo: 1, vx: 100 });
    const game = adventureControllerGame(player);
    const update = pad => {
        game.pad = pad;
        game.update(0);
    };
    const pad = xboxPad(0, 1, 2, 4, 5, 12, 13, 14, 15);
    for (const menu of ['isPauseMenuOpen', 'isShopMenuOpen', 'activeModal', 'optionsOpenedFromPause']) {
        game[menu] = true;
        game.pilotInput.queue(KEYBOARD_PILOT_ACTIONS.KeyQ);
        update(pad);
        game.updateHeldUtilityIntents(player, pad);
        assert.deepEqual([player.missileAmmo, player.boostTimer, player.emergencyBrakeActive, player.scrapMagnetActive],
            [1, 0, false, false]);
        game[menu] = false;
        update(pad);
        assert.deepEqual([player.missileAmmo, player.boostTimer, player.emergencyBrakeActive], [1, 0, false]);
        update(xboxPad());
    }
});

test('Xbox D-pad Up, Left, and Right dispatch the shared utility paths on press edges', t => {
    const player = new Player(0, 0);
    const game = adventureControllerGame(player);
    const activate = t.mock.method(Game.prototype, 'activateUtilityIntent', () => {});
    const pad = xboxPad(0, 12, 13, 14, 15);
    const update = nextPad => {
        game.pad = nextPad;
        game.update(0);
    };
    game.isShopMenuOpen = true;
    update(pad);
    game.isShopMenuOpen = false;
    update(pad);
    assert.equal(activate.mock.callCount(), 0);

    update(xboxPad());
    update(pad);
    update(pad);
    assert.deepEqual(activate.mock.calls.map(call => call.arguments), [
        [player, 'Digit2'], [player, 'Digit3'], [player, 'Digit4']
    ]);
});

test('Adventure combines mouse and controller fire, Scrap Magnet, and Beam Hook through release', t => {
    const player = own(new Player(500, 500), 'Beam Hook');
    const game = adventureControllerGame(player);
    const target = new Player(700, 500, 3);
    target.roomId = player.roomId;
    game.players.push(target);
    player.beginAimLock(target, 'mouse');
    player.spawnImmunityTimer = 0;
    const fire = t.mock.method(game, 'handleFire');
    const update = (keyboardMouse, controller) => {
        game.mouse.clicked = keyboardMouse;
        Object.assign(game.keys, { Tab: keyboardMouse, Digit1: keyboardMouse });
        game.pad = controller ? xboxPad(3, 5, 7) : xboxPad();
        game.update(0.01);
    };
    const assertHeld = count => {
        assert.equal(fire.mock.callCount(), count);
        assert.equal(player.scrapMagnetActive, true);
        assert.equal(player.beamHookTarget, target);
    };

    update(true, true);
    assertHeld(1);
    update(true, true);
    assertHeld(1);
    assert.equal(game.projectiles.length, 1);

    player.shotTimer = 0;
    update(false, true);
    assertHeld(2);
    player.shotTimer = 0;
    update(true, false);
    assertHeld(3);

    player.shotTimer = 0;
    update(false, false);
    assert.equal(fire.mock.callCount(), 3);
    assert.equal(player.scrapMagnetActive, false);
    assert.equal(player.beamHookTarget, null);
});

test('Adventure dispatches a simultaneous keyboard and pad press once per gameplay action', t => {
    const player = new Player(500, 500);
    Object.assign(player, { spawnImmunityTimer: 0, missileLevel: 2, missileAmmo: 2, vx: 100 });
    const game = adventureControllerGame(player);
    const missile = t.mock.method(game, 'handleMissileFire');
    const activate = t.mock.method(game, 'activateUtilityIntent');
    const pressKeys = () => {
        game.pilotInput.queue(KEYBOARD_PILOT_ACTIONS.KeyE);
        game.pilotInput.queue(KEYBOARD_PILOT_ACTIONS.KeyQ);
    };

    pressKeys();
    game.pad = xboxPad(2, 4);
    game.update(0.01);
    assert.equal(missile.mock.callCount(), 1);
    assert.deepEqual(activate.mock.calls.map(call => call.arguments), [[player, 'KeyQ']]);
    assert.equal(player.missileAmmo, 1);
    assert.equal(player.emergencyBrakeActive, true);

    player.missileShotTimer = 0;
    game.update(0.01);
    assert.equal(missile.mock.callCount(), 1);
    assert.equal(activate.mock.callCount(), 1);

    pressKeys();
    game.update(0.01);
    assert.equal(missile.mock.callCount(), 2);
    assert.equal(activate.mock.callCount(), 2);
    assert.equal(player.missileAmmo, 0);
});

test('Adventure keeps the existing Emergency Brake response to stick and keyboard thrust', () => {
    const player = new Player(500, 500);
    player.vx = 100;
    const game = adventureControllerGame(player);
    game.pad = { ...xboxPad(4), axes: [1, 0, 0, 0] };
    game.update(0.01);
    assert.equal(player.emergencyBrakeActive, true);
    assert.ok(player.vx < 100);

    const brakedSpeed = player.vx;
    game.keys.KeyD = true;
    game.update(0.01);
    assert.equal(player.emergencyBrakeActive, false);
    assert.ok(player.vx > brakedSpeed);
});
