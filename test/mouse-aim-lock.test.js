import assert from 'node:assert/strict';
import test from 'node:test';

import { createCoopSimulation } from '../coop/simulation.js';
import { Asteroid } from '../entities/asteroid.js';
import { Game } from '../game.js';
import { ADVENTURE_SHOP } from '../world/experimental_rooms.js';

const dt = 1 / 60;

function addAsteroid(game, pilot, dx, dy, roomId = pilot.roomId) {
    const asteroid = new Asteroid(pilot.x + dx, pilot.y + dy, 'small');
    Object.assign(asteroid, { roomId, vx: 0, vy: 0 });
    game.asteroids.push(asteroid);
    game.indexExperimentalEntity('asteroids', asteroid);
    return asteroid;
}

function provideBrowserEvents(t, game) {
    const windowListeners = new Map();
    const browser = {
        addEventListener: (type, listener) => windowListeners.set(type, listener)
    };
    const element = {
        addEventListener() {},
        classList: { add() {}, remove() {} },
        querySelectorAll: () => [],
        querySelector: () => null
    };
    globalThis.window = browser;
    globalThis.document = {
        addEventListener() {},
        hidden: false,
        querySelectorAll: () => [],
        getElementById: () => element
    };
    t.after(() => {
        delete globalThis.window;
        delete globalThis.document;
    });
    const bounds = { left: 17, top: 31 };
    game.canvas = {
        addEventListener() {},
        getBoundingClientRect: () => bounds,
        focus() {}
    };
    game.audio = { unlock() {}, startGameplayMusic() {}, setGameplayMusicMix() {} };
    game.scale = 0.75;
    game.bindEvents();

    function pointer(type, point = game.getHumanPlayer()) {
        const screen = game.camera.worldToScreen(point.x, point.y);
        windowListeners.get(type)({
            button: 2,
            clientX: screen.x * game.scale + bounds.left,
            clientY: screen.y * game.scale + bounds.top,
            target: game.canvas
        });
    }

    return { setFocus: type => windowListeners.get(type)(), pointer };
}

function setupSolo(t, { atShop = false } = {}) {
    t.mock.method(Math, 'random', () => 0.75);
    const game = new Game(null, { headless: true });
    game.startExperimentalMode();
    const pilot = game.getHumanPlayer();
    if (atShop) {
        game.unindexExperimentalEntity('players', pilot);
        Object.assign(pilot, { x: ADVENTURE_SHOP.x, y: ADVENTURE_SHOP.y });
        game.indexExperimentalEntity('players', pilot);
    }
    const east = addAsteroid(game, pilot, 450, 0);
    const south = addAsteroid(game, pilot, 0, 450);
    const north = addAsteroid(game, pilot, 0, -450);
    const miss = { x: pilot.x, y: pilot.y - 1200 };
    const pad = {
        index: 0,
        axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }))
    };
    const tick = () => game.update(dt);
    game.getGamepads = () => [pad];
    tick();
    const { setFocus, pointer } = provideBrowserEvents(t, game);

    return {
        game, pilot, east, south, north, miss, pad, setFocus, tick,
        press: point => pointer('mousedown', point),
        move: point => pointer('mousemove', point),
        release: () => pointer('mouseup')
    };
}

function assertLock(pilot, target, source = target ? 'mouse' : null) {
    assert.equal(pilot.lockedAimTarget, target);
    assert.equal(pilot.aimLockSource, source);
}

test('solo RMB immediately locks a hovered target and keeps that target as the cursor moves', t => {
    const { pilot, east, south, press, move, release, tick } = setupSolo(t);

    press(east);
    tick();
    assertLock(pilot, east);
    assert.equal(pilot.mouseAimLockPhase, 'ACQUIRED');

    move(south);
    tick();
    assertLock(pilot, east);
    assert.equal(pilot.rotation, Math.PI / 2);

    release();
    tick();
    assertLock(pilot, null);
    assert.equal(pilot.mouseAimLockPhase, 'ARMED');
    press(south);
    tick();
    assertLock(pilot, south);
});

test('solo held RMB searches at the cursor and skips ineligible targets', t => {
    const { game, pilot, north, miss, east, press, move, release, tick } = setupSolo(t);
    const otherRoom = game.experimentalRooms.find(room => room.id !== pilot.roomId);
    const outside = addAsteroid(game, pilot, -750, 0, otherRoom.id);

    assert.equal(game.findControllerAimLockTarget(pilot, { x: 0, y: -1 }), north);
    press(miss);
    tick();
    assertLock(pilot, null);
    assert.equal(pilot.mouseAimLockPhase, 'SEARCHING', 'the eligible ship-relative ray target is short of the cursor');

    move(outside);
    tick();
    assertLock(pilot, null);
    assert.equal(pilot.mouseAimLockPhase, 'SEARCHING');

    release();
    move(east);
    tick();
    assertLock(pilot, null);
    assert.equal(pilot.mouseAimLockPhase, 'ARMED');

    press(miss);
    tick();
    move(east);
    tick();
    assertLock(pilot, east);
});

test('solo target destruction spends RMB until its next release and press', t => {
    const { game, pilot, east, south, press, move, release, tick } = setupSolo(t);

    press(east);
    tick();
    assertLock(pilot, east);
    move(south);
    game.destroySmallAsteroidEnvironmentally(east);
    assertLock(pilot, null);
    tick();
    assertLock(pilot, null);
    assert.equal(pilot.mouseAimLockPhase, 'AWAITING_RELEASE');

    release();
    press(south);
    tick();
    assertLock(pilot, south);
});

test('solo mouse and LT searches coexist, cancel on acquisition and require fresh edges to take over', t => {
    const { pilot, east, south, miss, pad, press, move, release, tick } = setupSolo(t);
    const trigger = pad.buttons[6];

    press(miss);
    pad.axes[2] = -1;
    trigger.value = 1;
    tick();
    assert.equal(pilot.mouseAimLockPhase, 'SEARCHING');
    assert.equal(pilot.controllerAimLockPhase, 'SEARCHING');

    move(south);
    tick();
    assertLock(pilot, south);
    assert.equal(pilot.controllerAimLockPhase, 'AWAITING_RELEASE');
    pad.axes[2] = 1;
    release();
    tick();
    assertLock(pilot, null);

    trigger.value = 0;
    tick();
    press(miss);
    tick();
    trigger.value = 1;
    tick();
    assertLock(pilot, east, 'controller');
    assert.equal(pilot.mouseAimLockPhase, 'AWAITING_RELEASE');
    move(south);
    tick();
    assertLock(pilot, east, 'controller');
    release();
    tick();
    assertLock(pilot, east, 'controller');

    press(miss);
    tick();
    assertLock(pilot, east, 'controller');
    move(south);
    tick();
    assertLock(pilot, south);
    trigger.value = 0;
    tick();
    assertLock(pilot, south);
});

test('solo controller loss spends its search without interrupting an active mouse sweep', t => {
    const { game, pilot, east, south, miss, pad, press, move, release, tick } = setupSolo(t);

    press(miss);
    pad.axes[2] = -1;
    pad.buttons[6].value = 1;
    tick();
    assert.equal(pilot.controllerAimLockPhase, 'SEARCHING');

    game.getGamepads = () => [];
    tick();
    assert.equal(pilot.controllerAimLockPhase, 'AWAITING_RELEASE');
    assert.equal(pilot.mouseAimLockPhase, 'SEARCHING');
    move(south);
    tick();
    assertLock(pilot, south);

    game.getGamepads = () => [pad];
    pad.axes[2] = 1;
    release();
    tick();
    assertLock(pilot, null);
    pad.buttons[6].value = 0;
    pad.axes[2] = 0;
    tick();
    pad.buttons[6].value = 1;
    pad.axes[2] = 1;
    tick();
    assertLock(pilot, east, 'controller');
});

test('solo pause, shop and focus loss stop mouse searches and require new presses', t => {
    const { game, pilot, east, miss, setFocus, press, move, release, tick } = setupSolo(t, { atShop: true });
    const interruptions = [
        [() => game.openPauseMenu(), () => game.closePauseMenu()],
        [() => setFocus('blur'), () => setFocus('focus')],
        [() => assert.equal(game.openAdventureShop(), true), () => game.closeAdventureShop()]
    ];
    for (const [interrupt, resume] of interruptions) {
        press(miss);
        tick();
        assert.equal(pilot.mouseAimLockPhase, 'SEARCHING');
        interrupt();
        assert.notEqual(pilot.mouseAimLockPhase, 'SEARCHING');
        move(east);
        release();
        resume();
        tick();
        assertLock(pilot, null);
        press(east);
        tick();
        assertLock(pilot, east);
        release();
        tick();
    }
});

test('solo death and respawn discard an interrupted mouse search', t => {
    const { game, pilot, east, miss, press, move, release, tick } = setupSolo(t);

    press(miss);
    tick();
    assert.equal(pilot.mouseAimLockPhase, 'SEARCHING');
    pilot.currentHP = 0;
    game.confirmPlayerDeath(pilot);
    assert.equal(pilot.isDead, true);
    assert.notEqual(pilot.mouseAimLockPhase, 'SEARCHING');
    move(east);
    game.respawnPlayer(pilot);
    tick();
    assertLock(pilot, null);
    release();
    press(east);
    tick();
    assertLock(pilot, east);
});

const mouseSample = (pilot, point) => ({
    aim: Math.atan2(point.y - pilot.y, point.x - pilot.x),
    distance: Math.hypot(point.x - pilot.x, point.y - pilot.y)
});

function mousePress(pilot, point) {
    const mouseLock = mouseSample(pilot, point);
    return { mouseLock, actions: [{ value: 'lock', lockAim: mouseLock.aim, distance: mouseLock.distance }] };
}

const mouseRelease = { mouseLock: null, actions: [{ value: 'unlock' }] };

test('the co-op host sweeps independent mouse cursors, filters allies and respects invalidation', t => {
    t.mock.method(Math, 'random', () => 0.75);
    const simulation = createCoopSimulation();
    simulation.admit(1);
    simulation.admit(2);
    const { game } = simulation;
    const [first, second] = game.players.filter(player => !player.isNPC);
    const east = addAsteroid(game, first, 650, 0);
    const south = addAsteroid(game, second, 0, 650);
    const miss = { x: first.x, y: first.y - 850 };
    const step = (one, two) => simulation.step(dt, new Map([[1, one], [2, two]]));

    step(mousePress(first, miss), mousePress(second, miss));
    assert.equal(first.mouseAimLockPhase, 'SEARCHING');
    assert.equal(second.mouseAimLockPhase, 'SEARCHING');

    const controllerAim = { controller: true, trigger: 0, aim: Math.PI, controllerAim: Math.PI };
    step({ ...controllerAim, mouseLock: mouseSample(first, second) }, { mouseLock: mouseSample(second, south) });
    assertLock(first, null);
    assert.equal(first.mouseAimLockPhase, 'SEARCHING');
    assertLock(second, south);

    step({ ...controllerAim, mouseLock: mouseSample(first, east) }, { mouseLock: mouseSample(second, east) });
    assertLock(first, east);
    assertLock(second, south);

    game.destroySmallAsteroidEnvironmentally(east);
    step({ ...controllerAim, mouseLock: mouseSample(first, south) }, { mouseLock: mouseSample(second, south) });
    assertLock(first, null);
    assert.equal(first.mouseAimLockPhase, 'AWAITING_RELEASE');
    assertLock(second, south);

    step(mouseRelease, { mouseLock: mouseSample(second, south) });
    step(mousePress(first, south), mouseRelease);
    assertLock(first, south);
    assertLock(second, null);
});

test('co-op preserves mouse and controller ownership through takeover, shop and input loss', t => {
    t.mock.method(Math, 'random', () => 0.75);
    const simulation = createCoopSimulation();
    simulation.admit(1);
    const { game } = simulation;
    const pilot = game.getHumanPlayer();
    const east = addAsteroid(game, pilot, 450, 0);
    const south = addAsteroid(game, pilot, 0, 450);
    const miss = { x: pilot.x, y: pilot.y - 850 };
    const step = input => simulation.step(dt, new Map(input ? [[1, input]] : []));
    const controller = { controller: true, trigger: 1, aim: 0, controllerAim: 0 };
    const ltMiss = { value: 'lt-press', lockAim: Math.PI };
    const ltRelease = { value: 'lt-release' };

    step({ controller: true, trigger: 0, mouseLock: null });
    const mouse = mousePress(pilot, miss);
    step({ ...controller, controllerAim: Math.PI, ...mouse, actions: [...mouse.actions, ltMiss] });
    assert.equal(pilot.mouseAimLockPhase, 'SEARCHING');
    assert.equal(pilot.controllerAimLockPhase, 'SEARCHING');
    step({ ...controller, mouseLock: mouseSample(pilot, miss) });
    assertLock(pilot, east, 'controller');
    assert.equal(pilot.mouseAimLockPhase, 'AWAITING_RELEASE');
    step({ ...controller, mouseLock: mouseSample(pilot, south) });
    assertLock(pilot, east, 'controller');
    step({ ...controller, ...mouseRelease });
    assertLock(pilot, east, 'controller');

    step({ ...controller, ...mousePress(pilot, miss) });
    assertLock(pilot, east, 'controller');
    step({ ...controller, mouseLock: mouseSample(pilot, south) });
    assertLock(pilot, south);
    step({ ...controller, trigger: 0, actions: [ltRelease], mouseLock: mouseSample(pilot, south) });
    assertLock(pilot, south);

    step({ shopOpen: true, mouseLock: mouseSample(pilot, south) });
    assertLock(pilot, null);
    assert.notEqual(pilot.mouseAimLockPhase, 'SEARCHING');
    step({ mouseLock: mouseSample(pilot, south) });
    assertLock(pilot, null);
    step(mouseRelease);
    step(mousePress(pilot, miss));
    assert.equal(pilot.mouseAimLockPhase, 'SEARCHING');

    step();
    assert.notEqual(pilot.mouseAimLockPhase, 'SEARCHING');
    step({ mouseLock: mouseSample(pilot, south) });
    assertLock(pilot, null);
    step(mouseRelease);
    step(mousePress(pilot, south));
    assertLock(pilot, south);
    simulation.clearPilotInput(1);
    assertLock(pilot, null);
});
