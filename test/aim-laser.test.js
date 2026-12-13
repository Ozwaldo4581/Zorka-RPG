import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Camera } from '../camera.js';
import { applyAdventureView, startAdventureView } from '../coop/presentation.js';
import { createCoopSimulation } from '../coop/simulation.js';
import { packAdventureSnapshot, unpackAdventureSnapshot } from '../coop/snapshot-codec.js';
import { Asteroid } from '../entities/asteroid.js';
import { AIM_LASER_LENGTH, AIM_LASER_LINE_WIDTH, AIM_LASER_OPACITY, Player } from '../entities/player.js';
import { Game, GAME_MODE } from '../game.js';
import { DESIGN_HEIGHT, DESIGN_WIDTH } from '../world_config.js';

function recordingContext() {
    const stack = [];
    const strokes = [];
    let path;
    const ctx = {
        globalAlpha: 0.8, strokeStyle: '#123456', lineWidth: 4, transform: [], clipRect: null,
        save() {
            const { globalAlpha, strokeStyle, lineWidth, transform, clipRect } = this;
            stack.push({ globalAlpha, strokeStyle, lineWidth, transform, clipRect });
        },
        restore() { Object.assign(this, stack.pop()); },
        translate(x, y) { this.transform = [...this.transform, ['translate', x, y]]; },
        scale(x, y) { this.transform = [...this.transform, ['scale', x, y]]; },
        rotate(angle) { this.transform = [...this.transform, ['rotate', angle]]; },
        beginPath() { path = []; },
        moveTo(x, y) { path.push([x, y]); },
        lineTo(x, y) { path.push([x, y]); },
        rect(...rect) { path.push(rect); },
        clip() { [this.clipRect] = path; },
        arc() {},
        fillRect() {},
        strokeRect() {},
        stroke() {
            const { globalAlpha, strokeStyle, lineWidth, transform, clipRect } = this;
            if (lineWidth === AIM_LASER_LINE_WIDTH) {
                strokes.push({ globalAlpha, strokeStyle, lineWidth, transform, clipRect, path });
            }
        }
    };
    return { ctx, strokes };
}

function laserStrokes(player, camera = new Camera()) {
    const { ctx, strokes } = recordingContext();
    player.draw(ctx, {}, camera);
    return strokes;
}

test('one sight is drawn for active mouse or controller searches, including when both inputs search', () => {
    const player = new Player(10, 20);
    for (const [mouse, controller, count] of [
        ['ARMED', 'ARMED', 0],
        ['SEARCHING', 'ARMED', 1],
        ['ARMED', 'SEARCHING', 1],
        ['SEARCHING', 'SEARCHING', 1],
        ['ACQUIRED', 'AWAITING_RELEASE', 0],
        ['AWAITING_RELEASE', 'ACQUIRED', 0],
        ['AWAITING_RELEASE', 'AWAITING_RELEASE', 0]
    ]) {
        Object.assign(player, { mouseAimLockPhase: mouse, controllerAimLockPhase: controller });
        assert.equal(laserStrokes(player).length, count, `${mouse} mouse, ${controller} controller`);
    }
    player.mouseAimLockPhase = 'SEARCHING';
    for (const flag of ['isNPC', 'isDead', 'isEliminated']) {
        player[flag] = true;
        assert.equal(laserStrokes(player).length, 0, flag);
        player[flag] = false;
    }
});

test('the held Beam Hook draws a sight before and after attachment and clears on interruption', () => {
    const player = new Player(100, 100);
    const asteroid = new Asteroid(300, 100, 'small');
    const game = new Game(null, { headless: true });
    Object.assign(game, { gameState: GAME_MODE.EXPERIMENTAL, players: [player], asteroids: [asteroid], keys: { Digit1: true } });
    player.roomId = asteroid.roomId = 'experimental-room-1';
    game.updateHeldUtilityIntents(player);
    assert.equal(laserStrokes(player).length, 0, 'unowned utility');

    player.purchaseUtility('Beam Hook');
    game.updateHeldUtilityIntents(player);
    assert.equal(player.beamHookTarget, null);
    assert.equal(laserStrokes(player).length, 1, 'held without an attachment');

    player.mouseAimLockPhase = 'SEARCHING';
    assert.equal(laserStrokes(player).length, 1, 'search and Beam Hook use share a sight');

    player.beginAimLock(asteroid, 'mouse');
    game.updateHeldUtilityIntents(player);
    assert.equal(player.beamHookTarget, asteroid);
    assert.equal(player.lockedAimTarget, asteroid);
    assert.equal(laserStrokes(player).length, 1, 'held with attachment and lock');

    game.keys.Digit1 = false;
    game.updateHeldUtilityIntents(player);
    assert.equal(player.lockedAimTarget, asteroid);
    assert.equal(laserStrokes(player).length, 0, 'locked after utility release');

    game.keys.Digit1 = true;
    game.updateHeldUtilityIntents(player);
    game.resetLockInputs();
    assert.equal(player.beamHookTarget, null);
    assert.equal(laserStrokes(player).length, 0, 'input reset');

    game.keys.Digit1 = true;
    game.updateHeldUtilityIntents(player);
    player.resetTemporaryUtilityState();
    assert.equal(laserStrokes(player).length, 0, 'temporary utility reset');
});

test('the sight uses the sprite nose, shared ship pose, area clip, zoom and restored canvas state', () => {
    const player = new Player(100, 500, 1, '#aabbee');
    player.rotation = Math.PI / 2;
    player.mouseAimLockPhase = 'SEARCHING';
    player.ghosts.push({ x: 25, y: 25, rotation: 0 });
    player.getScrapMagnetRenderOffset = () => ({ x: 2, y: -1 });
    const spriteTransforms = [];
    player.drawSpriteWithTint = ctx => spriteTransforms.push(ctx.transform);
    const camera = new Camera();
    camera.useDirectWorld();
    Object.assign(camera, { x: 200, y: 400, zoom: 0.6 });
    const { ctx, strokes } = recordingContext();
    player.draw(ctx, {}, camera, undefined, { left: 0, top: 0, right: 200, bottom: 600 });

    assert.deepEqual(strokes, [{
        globalAlpha: 0.8 * AIM_LASER_OPACITY, strokeStyle: player.color, lineWidth: AIM_LASER_LINE_WIDTH,
        transform: [
            ['translate', DESIGN_WIDTH / 2, DESIGN_HEIGHT / 2], ['scale', 0.6, 0.6],
            ['translate', -100, 100], ['translate', 2, -1], ['rotate', Math.PI / 2]
        ],
        clipRect: [-100, -500, 200, 600],
        path: [[0, -42.1875], [0, -42.1875 - AIM_LASER_LENGTH]]
    }]);
    assert.deepEqual(strokes[0].transform, spriteTransforms.at(-1));
    assert.deepEqual([ctx.globalAlpha, ctx.strokeStyle, ctx.lineWidth, ctx.transform, ctx.clipRect],
        [0.8, '#123456', 4, [], null]);
});

test('co-op snapshots render each pilot’s host-owned sweeps and Beam Hook use independently', t => {
    const simulation = createCoopSimulation();
    const { game } = simulation;
    game.asteroidDensityLevel = 0;
    game.satelliteDensityLevel = 0;
    simulation.admit(1);
    simulation.admit(2);
    const [mouse, controller] = game.players.filter(player => !player.isNPC);
    mouse.color = '#f83682';
    controller.color = '#57d482';
    controller.x += 1000;
    controller.purchaseUtility('Beam Hook');
    const addTarget = (pilot, dx, dy) => {
        const asteroid = new Asteroid(pilot.x + dx, pilot.y + dy, 'small');
        Object.assign(asteroid, { roomId: pilot.roomId, vx: 0, vy: 0 });
        game.asteroids.push(asteroid);
        game.indexExperimentalEntity('asteroids', asteroid);
        return asteroid;
    };
    const mouseTarget = addTarget(mouse, -600, 0);
    const controllerTarget = addTarget(controller, 0, -600);
    const candidates = [mouseTarget, controllerTarget].map((entity, stableIndex) => ({ entity, stableIndex, tiePriority: 0 }));
    t.mock.method(game, 'getAimLockCandidates', () => candidates);

    const view = new Game(null, { headless: true });
    startAdventureView(view);
    const snapshot = id => {
        const packed = JSON.parse(JSON.stringify(packAdventureSnapshot(simulation.snapshot(id))));
        applyAdventureView(view, unpackAdventureSnapshot(packed));
        return view.players.filter(ship => !ship.isNPC);
    };
    const rendered = id => snapshot(id).flatMap(ship => laserStrokes(ship, view.camera).map(stroke => stroke.strokeStyle)).sort();
    const step = (first, second) => simulation.step(1 / 60, new Map([[1, first], [2, second]]));
    const pad = { controller: true, trigger: 1, controllerAim: 0 };
    step({}, { ...pad, trigger: 0 });
    step({
        mouseLock: { aim: Math.PI / 2, distance: 600 },
        actions: [{ value: 'lock', lockAim: Math.PI / 2, distance: 600 }]
    }, {
        ...pad, hook: true, actions: [{ value: 'lt-press', lockAim: 0 }]
    });
    assert.equal(mouse.mouseAimLockPhase, 'SEARCHING');
    assert.equal(controller.controllerAimLockPhase, 'SEARCHING');
    assert.equal(controller.beamHookTarget, null);
    assert.deepEqual(rendered(1), [controller.color, mouse.color]);
    assert.deepEqual(rendered(2), [controller.color, mouse.color]);

    step({ mouseLock: { aim: Math.PI, distance: 600 } }, { ...pad, controllerAim: -Math.PI / 2, hook: true });
    assert.equal(mouse.lockedAimTarget, mouseTarget);
    assert.equal(controller.lockedAimTarget, controllerTarget);
    assert.equal(controller.beamHookTarget, controllerTarget);
    assert.deepEqual(rendered(1), [controller.color]);
    assert.deepEqual(rendered(2), [controller.color]);

    simulation.clearPilotInput(2);
    assert.equal(mouse.lockedAimTarget, mouseTarget);
    assert.equal(controller.lockedAimTarget, null);
    assert.equal(controller.beamHookTarget, null);
    assert.deepEqual(rendered(1), []);
    assert.deepEqual(rendered(2), []);
});
