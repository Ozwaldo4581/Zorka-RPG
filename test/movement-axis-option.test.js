import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { Game, GAME_MODE, MOVEMENT_AXIS_MODE } from '../game.js';
import { Player } from '../entities/player.js';

const updateKeyboard = (player, {
    keys = {},
    dt = 0.1,
    mouse = { x: 960, y: 540, m2Held: false },
    mode = MOVEMENT_AXIS_MODE.RELATIVE,
    targetIsValid = () => true
} = {}) => {
    player.controlMode = 'KEYBOARD';
    player.update(dt, {
        keys,
        mouse,
        movementAxisMode: mode,
        isAimTargetValid: targetIsValid
    });
};

test('movement-axis preference defaults to Absolute and accepts only supported values', () => {
    const source = readFileSync(new URL('../game.js', import.meta.url), 'utf8');
    assert.match(source, /this\.movementAxisMode = MOVEMENT_AXIS_MODE\.ABSOLUTE/);

    const game = { movementAxisMode: MOVEMENT_AXIS_MODE.ABSOLUTE };
    assert.equal(Game.prototype.setMovementAxisMode.call(game, MOVEMENT_AXIS_MODE.RELATIVE), true);
    assert.equal(game.movementAxisMode, MOVEMENT_AXIS_MODE.RELATIVE);
    assert.equal(Game.prototype.setMovementAxisMode.call(game, 'SIDEWAYS'), false);
    assert.equal(game.movementAxisMode, MOVEMENT_AXIS_MODE.RELATIVE);
    assert.equal(Game.prototype.setMovementAxisMode.call(game, MOVEMENT_AXIS_MODE.ABSOLUTE), true);
    assert.equal(game.movementAxisMode, MOVEMENT_AXIS_MODE.ABSOLUTE);
});

test('movement-axis Options initially select and press only Absolute', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const buttons = html.match(/<button\b[^>]*class="[^"]*\bmovement-axis-btn\b[^"]*"[^>]*>[^<]*<\/button>/g) ?? [];
    assert.equal(buttons.length, 2);
    assert.equal(buttons.filter(button => /class="[^"]*\bselected\b/.test(button)).length, 1);
    assert.match(buttons[0], /movement-axis-btn" data-movement-axis="RELATIVE" aria-pressed="false">NEWTONIAN<\/button>/);
    assert.match(buttons[1], /movement-axis-btn selected" data-movement-axis="ABSOLUTE" aria-pressed="true">ABSOLUTE<\/button>/);
});

test('unlocked Absolute keyboard movement uses world axes independent of mouse aim', () => {
    const cases = [
        [{ KeyW: true }, [0, -160]],
        [{ KeyS: true }, [0, 160]],
        [{ KeyA: true }, [-160, 0]],
        [{ KeyD: true }, [160, 0]],
        [{ KeyW: true, KeyS: true }, [0, 0]],
        [{ KeyA: true, KeyD: true }, [0, 0]],
        [{ KeyW: true, KeyD: true }, [160, -160]]
    ];
    for (const [keys, expected] of cases) {
        for (const mouse of [{ x: 1500, y: 540 }, { x: 420, y: 540 }]) {
            const player = new Player(0, 0);
            updateKeyboard(player, { keys, mouse, mode: MOVEMENT_AXIS_MODE.ABSOLUTE });
            assert.ok(Math.abs(player.vx - expected[0]) < 1e-10, JSON.stringify({ keys, mouse, vx: player.vx }));
            assert.ok(Math.abs(player.vy - expected[1]) < 1e-10, JSON.stringify({ keys, mouse, vy: player.vy }));
        }
    }
});

function assertVelocityChange(player, previous, expected) {
    assert.ok(Math.abs(player.vx - previous.vx - expected[0]) < 1e-9,
        `expected Δvx ${expected[0]}, got ${player.vx - previous.vx}`);
    assert.ok(Math.abs(player.vy - previous.vy - expected[1]) < 1e-9,
        `expected Δvy ${expected[1]}, got ${player.vy - previous.vy}`);
}

function assertFacing(player, expected) {
    const delta = player.rotation - expected;
    assert.ok(Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta))) < 1e-9);
}

test('Absolute keyboard thrust stays on world axes through mouse lock, release and invalidation', () => {
    for (const [keys, expected] of [
        [{ KeyW: true }, [0, -16]],
        [{ KeyW: true, KeyD: true }, [16, -16]]
    ]) {
        const player = new Player(100, 100);
        const target = { x: 100, y: 200, radius: 10 };
        const update = ({ m2Held = false, m2Released = false, targetIsValid = () => true, locked = false } = {}) => {
            const { vx, vy } = player;
            const facing = locked ? Math.atan2(target.y - player.y, target.x - player.x) + Math.PI / 2 : Math.PI / 2;
            updateKeyboard(player, {
                keys,
                dt: 0.01,
                mode: MOVEMENT_AXIS_MODE.ABSOLUTE,
                mouse: { x: 1500, y: 540, m2Held, m2Released },
                targetIsValid
            });
            assertVelocityChange(player, { vx, vy }, expected);
            assertFacing(player, facing);
            assert.equal(player.aimLockActive, locked);
        };

        update();
        player.beginAimLock(target);
        update({ m2Held: true, locked: true });
        update({ m2Released: true });
        player.beginAimLock(target);
        update({ m2Held: true, targetIsValid: () => false });
    }
});

test('Newtonian keyboard thrust uses manual facing unlocked and all target-facing axes while locked', () => {
    const unlocked = new Player(100, 100);
    updateKeyboard(unlocked, { keys: { KeyW: true, KeyD: true }, mouse: { x: 1500, y: 540 } });
    assertVelocityChange(unlocked, { vx: 0, vy: 0 }, [160, 160]);
    assertFacing(unlocked, Math.PI / 2);

    for (const [key, impulse] of [
        ['KeyW', [0, 160]], ['KeyS', [0, -160]], ['KeyA', [160, 0]], ['KeyD', [-160, 0]]
    ]) {
        const player = new Player(100, 100);
        player.beginAimLock({ x: 100, y: 200, radius: 10 });
        updateKeyboard(player, { keys: { [key]: true }, mouse: { x: 420, y: 540, m2Held: true } });
        assertVelocityChange(player, { vx: 0, vy: 0 }, impulse);
        assertFacing(player, Math.PI);
        assert.equal(player.aimLockActive, true);
    }
});

test('both controller branches honor the movement setting through every LT lock transition', () => {
    const dt = 0.01;
    for (const mode of Object.values(MOVEMENT_AXIS_MODE)) {
        for (const id of [1, 2]) {
            const player = new Player(100, 100, id);
            player.controlMode = 'GAMEPAD';
            const target = new Player(200, 100, 3);
            player.roomId = target.roomId = 'experimental-room-1';
            const firstPlayer = id === 1 ? player : new Player(0, 0, 1);
            firstPlayer.controlMode = 'GAMEPAD';
            const game = Object.assign(Object.create(Game.prototype), {
                gameState: GAME_MODE.EXPERIMENTAL,
                players: id === 1 ? [player, target] : [firstPlayer, player, target],
                asteroids: [],
                hazards: [],
                projectiles: []
            });
            const pad = {
                axes: [0.25, -0.75, 1, 0],
                buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }))
            };
            const gamepads = id === 1 ? [pad] : [{ axes: [0, 0, 0, 0], buttons: [] }, pad];
            const impulse = player.getEffectiveThrust() * dt;
            const update = (lt, rotation, locked, newtonianAxes) => {
                pad.buttons[6].value = lt;
                const { vx, vy } = player;
                game.updateControllerAimLock(player, game.getAssignedGamepad(player, gamepads));
                player.update(dt, {
                    gamepads,
                    others: game.players,
                    movementAxisMode: mode,
                    worldRules: { wrap: false, usesRooms: true },
                    isAimTargetValid: candidate => game.isValidAimLockTarget(player, candidate)
                });
                const axes = mode === MOVEMENT_AXIS_MODE.ABSOLUTE ? [0.25, -0.75] : newtonianAxes;
                assertVelocityChange(player, { vx, vy }, axes.map(axis => axis * impulse));
                assertFacing(player, rotation);
                assert.equal(player.lockedAimTarget, locked ? target : null);
            };
            const aimTargetRight = () => {
                target.x = player.x + 100;
                target.y = player.y;
            };

            update(0, Math.PI / 2, false, [0.75, 0.25]);
            aimTargetRight();
            update(1, Math.PI / 2, true, [0.75, 0.25]);
            target.x = player.x;
            target.y = player.y + 100;
            update(1, Math.PI, true, [-0.25, 0.75]);
            update(0, Math.PI / 2, false, [0.75, 0.25]);
            aimTargetRight();
            update(1, Math.PI / 2, true, [0.75, 0.25]);
            target.isDead = true;
            update(1, Math.PI / 2, false, [0.75, 0.25]);
        }
    }
});

test('Adventure applies one movement vector while the right stick independently owns aim', t => {
    t.mock.method(Math, 'random', () => 0.75);
    for (const mode of Object.values(MOVEMENT_AXIS_MODE)) {
        const game = new Game(null, { headless: true });
        game.startExperimentalMode();
        game.setMovementAxisMode(mode);
        const player = game.getHumanPlayer();
        const pad = { index: 0, axes: [0, 0, 0, 0], buttons: [] };
        game.getGamepads = () => [pad];
        const dt = 0.01;
        const impulse = player.getEffectiveThrust() * dt;
        const update = (absolute, newtonian) => {
            const { vx, vy } = player;
            game.update(dt);
            const expected = mode === MOVEMENT_AXIS_MODE.ABSOLUTE ? absolute : newtonian;
            assertVelocityChange(player, { vx, vy }, expected.map(axis => axis * impulse));
            assertFacing(player, Math.PI / 2);
        };

        game.update(dt);
        pad.axes = [-0.5, 0.6, 1, 0];
        Object.assign(game.keys, { KeyW: true, KeyD: true });
        update([1, -1], [1, 1]);

        Object.assign(game.keys, { KeyD: false, KeyS: true });
        update([0, 0], [0, 0]);

        Object.assign(game.keys, { KeyW: false, KeyS: false });
        update([-0.5, 0.6], [-0.6, -0.5]);
    }
});
