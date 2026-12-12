import assert from 'node:assert/strict';
import test from 'node:test';
import { createPilotInput, KEYBOARD_PILOT_ACTIONS } from '../pilot-input.js';

function controller({ left = [0, 0], right = [0, 0], held = [], lt = 0 } = {}) {
    const buttons = Array.from({ length: 16 }, (_, index) => ({ pressed: held.includes(index) }));
    buttons[6] = { pressed: lt >= 0.65, value: lt };
    return { index: 0, id: 'Xbox', axes: [...left, ...right], buttons };
}

test('keyboard movement has priority over left-stick thrust independently of aim', () => {
    const input = createPilotInput();
    const idlePad = controller();
    const movingPad = controller({ left: [0.25, 0.8] });
    input.moveMouse(20, 30);
    const keyboard = input.sample({ keys: new Set(['KeyW', 'KeyD']), mouseAim: 0.4, pad: idlePad });
    assert.deepEqual([keyboard.strafe, keyboard.forward, keyboard.aim], [1, -1, 0.4]);

    const opposing = input.sample({ keys: { KeyW: true, KeyS: true }, mouseAim: 0.4, pad: movingPad });
    assert.deepEqual([opposing.strafe, opposing.forward], [0, 0]);

    const analog = input.sample({ mouseAim: 0.4, pad: movingPad });
    assert.deepEqual([analog.strafe, analog.forward, analog.aim], [0.25, 0.8, 0.4]);
    const mixed = input.sample({ keys: { KeyA: true }, mouseAim: 0.4,
        pad: controller({ left: [0.25, 0.8], right: [0, -0.7] }) });
    assert.deepEqual([mixed.strafe, mixed.forward, mixed.aim], [-1, 0, -Math.PI / 2]);
});

test('a deliberate stick observation after a mouse event wins the poll, and mouse aim stays live', () => {
    const input = createPilotInput();
    const stickLeft = controller({ right: [-0.6, 0] });
    input.moveMouse(100, 200);
    const simultaneous = input.sample({ mouseAim: 0.4, pad: stickLeft });
    assert.deepEqual([simultaneous.aimSource, simultaneous.aim], ['controller', Math.PI]);
    assert.equal(input.moveMouse(100, 200), false);
    assert.equal(input.sample({ mouseAim: 0.4, pad: stickLeft }).aimSource, 'controller');

    input.moveMouse(101, 200);
    assert.equal(input.sample({ mouseAim: 0.4, pad: stickLeft }).aim, 0.4);
    assert.equal(input.sample({ mouseAim: 0.6, pad: stickLeft }).aim, 0.6,
        'cursor heading can change without another mouse event');
    assert.equal(input.sample({ mouseAim: 0.6, pad: controller({ right: [-0.58, 0.02] }) }).aimSource, 'mouse');
    assert.equal(input.sample({ mouseAim: 0.6, pad: controller({ right: [0, 0.6] }) }).aim, Math.PI / 2);
});

test('deadzone boundary jitter leaves mouse aim alone while LT can still use radial stick aim', () => {
    const input = createPilotInput();
    const sample = right => input.sample({ mouseAim: 0.4, pad: controller({ right, lt: 0.7 }) });
    assert.equal(sample([0.16, 0]).aimSource, 'controller');
    input.moveMouse(100, 200);
    assert.equal(sample([0.149, 0]).aimSource, 'mouse');
    assert.equal(sample([0.151, 0]).aimSource, 'mouse');
    const diagonal = sample([0.11, 0.11]);
    assert.equal(diagonal.aim, 0.4);
    assert.equal(diagonal.controllerAim, Math.PI / 4);
    assert.equal(sample([0.10, 0]).aimSource, 'mouse');
    assert.equal(sample([0.151, 0]).aimSource, 'controller');
});

test('either source can maintain the same held actions and new presses are consumed once', () => {
    const input = createPilotInput();
    const keys = new Set(['Tab', 'Digit1']);
    const pad = controller({ held: [2, 3, 5, 7] });
    const held = ({ fire, magnet, hook }) => [fire, magnet, hook];
    input.queue(KEYBOARD_PILOT_ACTIONS.KeyE);
    assert.deepEqual(held(input.sample({ keys, mouseFire: true, pad })), [true, true, true]);
    assert.deepEqual(input.takeActions(), ['missile']);
    assert.deepEqual(held(input.sample({ pad })), [true, true, true]);
    assert.deepEqual(input.takeActions(), [], 'a held X does not repeat');
    assert.deepEqual(held(input.sample({ keys, mouseFire: true, pad: controller() })), [true, true, true]);
    assert.deepEqual(held(input.sample({ pad: controller() })), [false, false, false]);
    input.sample({ pad });
    assert.deepEqual(input.takeActions(), ['missile']);
});

test('controller loss leaves mouse and keyboard active and held controller input rearms independently', () => {
    const input = createPilotInput();
    const heldPad = controller({ left: [0.25, 0.8], right: [0, -0.7], held: [2, 3, 5, 7], lt: 0.8 });
    input.sample({ pad: heldPad });
    input.takeActions();
    input.moveMouse(100, 200);
    input.queue(KEYBOARD_PILOT_ACTIONS.KeyE);
    const disconnected = input.sample({ keys: { KeyW: true, Tab: true }, mouseFire: true, mouseAim: 0.4 });
    assert.deepEqual([disconnected.controllerChanged, disconnected.controller], [true, false]);
    assert.deepEqual([disconnected.forward, disconnected.aim, disconnected.fire, disconnected.magnet], [-1, 0.4, true, true]);
    assert.deepEqual(input.takeActions(), ['missile']);

    const resumed = input.sample({ pad: heldPad, mouseAim: 0.4 });
    assert.deepEqual([resumed.strafe, resumed.forward, resumed.aim, resumed.trigger], [0, 0, 0.4, 0]);
    assert.deepEqual([resumed.fire, resumed.magnet, resumed.hook], [false, false, false]);
    assert.deepEqual(input.takeActions(), []);
    input.sample({ pad: controller() });
    const rearmed = input.sample({ pad: heldPad });
    assert.deepEqual([rearmed.strafe, rearmed.forward, rearmed.aim, rearmed.trigger], [0.25, 0.8, -Math.PI / 2, 0.8]);
    assert.deepEqual([rearmed.fire, rearmed.magnet, rearmed.hook], [true, true, true]);
    assert.deepEqual(input.takeActions(), ['missile']);
});

test('controller loss drops its unsent press while preserving queued keyboard presses', () => {
    const input = createPilotInput();
    const missilePad = controller({ held: [2] });
    input.sample({ pad: missilePad });
    input.queue(KEYBOARD_PILOT_ACTIONS.KeyR);
    input.sample();
    assert.deepEqual(input.takeActions(), ['reload']);

    input.sample({ pad: controller() });
    input.sample({ pad: missilePad });
    input.queue(KEYBOARD_PILOT_ACTIONS.KeyE);
    input.sample();
    assert.deepEqual(input.takeActions(), ['missile']);
});

test('only disconnecting the assigned controller consumes its held input', () => {
    const input = createPilotInput();
    const pad = controller({ held: [7], lt: 0.8 });
    assert.equal(input.sample({ pad }).fire, true);
    assert.equal(input.disconnect({ ...pad, index: 1 }), false);
    assert.equal(input.sample({ pad }).trigger, 0.8);
    assert.equal(input.disconnect(pad), true);
    assert.equal(input.sample({ pad }).fire, false, 'reconnecting between polls still requires release');
});

test('global reset drops queued actions and consumes controller input while a menu has control', () => {
    const input = createPilotInput();
    const heldPad = controller({ left: [0, -0.8], right: [0.6, 0], held: [2, 7], lt: 0.8 });
    input.sample({ pad: heldPad });
    input.queue(KEYBOARD_PILOT_ACTIONS.KeyQ);
    input.reset();
    const menu = input.sample({ keys: { KeyW: true, Tab: true }, mouseFire: true, mouseAim: 0.4,
        pad: heldPad, enabled: false });
    assert.deepEqual([menu.strafe, menu.forward, menu.aim, menu.trigger, menu.fire, menu.magnet],
        [0, 0, null, 0, false, false]);
    assert.deepEqual(input.takeActions(), []);
    const resumed = input.sample({ mouseAim: 0.4, pad: heldPad });
    assert.deepEqual([resumed.forward, resumed.aim, resumed.trigger, resumed.fire], [0, 0.4, 0, false]);
    assert.deepEqual(input.takeActions(), []);
    input.sample({ pad: controller() });
    input.sample({ pad: heldPad });
    assert.deepEqual(input.takeActions(), ['missile']);
});
