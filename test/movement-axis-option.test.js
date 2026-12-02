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

test('Absolute keyboard thrust stays on world axes through mouse lock, release and invalidation', () => {
    for (const [keys, expected] of [
        [{ KeyW: true }, [0, -16]],
        [{ KeyW: true, KeyD: true }, [16, -16]]
    ]) {
        const player = new Player(100, 100);
        const target = { x: 100, y: 200, radius: 10 };
        const update = ({ m2Held = false, m2Released = false, targetIsValid = () => true, locked = false } = {}) => {
            const { vx, vy } = player;
            updateKeyboard(player, {
                keys,
                dt: 0.01,
                mode: MOVEMENT_AXIS_MODE.ABSOLUTE,
                mouse: { x: 1500, y: 540, m2Held, m2Released },
                targetIsValid
            });
            assertVelocityChange(player, { vx, vy }, expected);
            assert.equal(player.rotation, Math.PI / 2);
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

test('Newtonian keyboard thrust uses the facing from mouse aim with or without a lock', () => {
    const player = new Player(100, 100);
    const target = { x: 100, y: 200, radius: 10 };
    const update = (mouse, expectedRotation, expectedThrust, locked) => {
        const { vx, vy } = player;
        updateKeyboard(player, { keys: { KeyW: true, KeyD: true }, mouse });
        assertVelocityChange(player, { vx, vy }, expectedThrust);
        assert.equal(player.rotation, expectedRotation);
        assert.equal(player.aimLockActive, locked);
    };

    update({ x: 1500, y: 540 }, Math.PI / 2, [160, 160], false);
    player.beginAimLock(target);
    update({ x: 420, y: 540, m2Held: true }, 3 * Math.PI / 2, [-160, -160], true);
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
                assert.ok(Math.abs(player.rotation - rotation) < 1e-10);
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
