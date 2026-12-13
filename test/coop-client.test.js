import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Camera } from '../camera.js';
import { bindCoopFlightInput } from '../coop/client.js';
import { INPUT_TIMEOUT_MS, validInput } from '../coop/protocol.js';
import { createCoopShipMotion } from '../coop/ship-motion.js';

function emit(target, name, fields = {}) {
    const event = Object.assign(new Event(name, { cancelable: true }), fields);
    target.dispatchEvent(event);
    return event;
}

function createFlight(t) {
    const window = new EventTarget();
    const document = Object.assign(new EventTarget(), { hidden: false, hasFocus: () => true });
    for (const [name, value] of Object.entries({ window, document })) {
        const previous = Object.getOwnPropertyDescriptor(globalThis, name);
        Object.defineProperty(globalThis, name, { configurable: true, value });
        t.after(() => previous ? Object.defineProperty(globalThis, name, previous) : delete globalThis[name]);
    }

    const canvas = Object.assign(new EventTarget(), {
        clientWidth: 1920,
        focus: () => { document.activeElement = canvas; },
        setPointerCapture() {}
    });
    canvas.focus();
    const pilot = { id: 1, x: 1000, y: 1000, rotation: 0 };
    const pad = {
        id: 'test Xbox pad', index: 0, axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }))
    };
    const motion = createCoopShipMotion();
    const game = {
        canvas, players: [pilot], camera: new Camera(), movementAxisMode: 'ABSOLUTE',
        isShopMenuOpen: false, pads: [null, pad],
        getDesignPoint({ clientX, clientY }) { return { x: clientX, y: clientY }; },
        getGamepads() { return this.pads; },
        getAssignedGamepad(_pilot, pads) { return pads.find(Boolean); },
        openAdventureShop: () => false
    };
    game.camera.follow(pilot);
    const packets = [];
    let sequence = 0;
    const transport = {
        ready: () => true, writable: () => true,
        send(packet) {
            assert.equal(validInput({ seq: sequence++, ...packet }), true, JSON.stringify(packet));
            packets.push(packet);
        }
    };
    const flight = bindCoopFlightInput(game, (x, y) => ({ x: x / 100, y: y / 100 }), transport, aim => {
        if (aim === null) motion.clearAim();
        else motion.previewAim(pilot, aim);
    });
    function poll() {
        flight.poll();
        return packets.splice(0);
    }
    return {
        game, pad, pilot, motion, canvas, document, window, transport, poll, packets,
        press(index, value = 1) { pad.buttons[index] = { value, pressed: value > 0 }; },
        keyDown: (code, repeat = false) => emit(canvas, 'keydown', { code, repeat }),
        keyUp: code => emit(window, 'keyup', { code }),
        moveMouse(clientX, clientY) {
            const fields = { pointerType: 'mouse', clientX, clientY };
            emit(canvas, 'pointermove', fields);
            emit(window, 'pointermove', fields);
        },
        mouseDown: (button, clientX = 1120, clientY = 540) => emit(canvas, 'mousedown', { button, clientX, clientY }),
        mouseUp: button => emit(window, 'mouseup', { button })
    };
}

test('co-op canvas combines an idle or moving controller with keyboard and mouse flight', t => {
    const flight = createFlight(t);
    const { pad, poll } = flight;
    flight.moveMouse(960, 640);
    assert.equal(flight.keyDown('KeyW').defaultPrevented, true);
    flight.keyDown('KeyE');
    flight.mouseDown(0);
    let packets = poll();
    let packet = packets.at(-1);
    assert.deepEqual(packets.map(({ action }) => action), ['missile', 'fire-press']);
    assert.deepEqual([packet.forward, packet.strafe, packet.aim], [-1, 0, Math.PI / 2]);
    assert.equal(packet.controller && packet.fire && packet.cancelBrake, true);

    pad.axes[0] = 0.55;
    pad.axes[1] = 0.65;
    flight.keyDown('KeyS');
    packet = poll()[0];
    assert.deepEqual([packet.forward, packet.strafe, packet.cancelBrake], [0, 0, false]);
    flight.keyUp('KeyS');
    flight.keyUp('KeyW');
    flight.game.movementAxisMode = 'RELATIVE';
    packet = poll()[0];
    assert.deepEqual([packet.forward, packet.strafe, packet.aim], [0.65, 0.55, Math.PI / 2]);
    assert.equal(packet.axes, 'RELATIVE');
    assert.equal(packet.cancelBrake, false);

    flight.game.pads = [];
    flight.keyDown('KeyA');
    packets = poll();
    assert.equal(packets[0].action, 'controller-lost');
    assert.deepEqual([packets[0].strafe, packets[0].fire, packets[0].aim], [-1, true, Math.PI / 2]);
});

test('co-op aim follows deliberate mouse and stick activity and previews only unlocked mouse aim', t => {
    const flight = createFlight(t);
    const { game, motion, pad, pilot, poll } = flight;
    flight.keyDown('KeyD');
    flight.moveMouse(1120, 540);
    pad.axes[3] = 0.8;
    let packet = poll()[0];
    assert.deepEqual([packet.strafe, packet.aim], [1, Math.PI / 2]);
    assert.equal(motion.pose(pilot), pilot);

    flight.moveMouse(1121, 540);
    assert.equal(poll()[0].aim, 0);
    pad.axes[3] = 0.81;
    assert.equal(poll()[0].aim, 0);
    game.camera.x -= 20;
    game.camera.y += 100;
    const mouseHeading = poll()[0].aim;
    assert.ok(mouseHeading > 0);
    assert.equal(motion.pose(pilot).rotation, mouseHeading + Math.PI / 2);

    pilot.lockedAimTarget = {};
    assert.equal(poll()[0].aim, mouseHeading);
    assert.equal(motion.pose(pilot), pilot);
    delete pilot.lockedAimTarget;
    flight.moveMouse(1121, 540);
    pad.axes[2] = 0.9;
    pad.axes[3] = 0;
    assert.equal(poll()[0].aim, 0);
    assert.equal(motion.pose(pilot), pilot);
});

test('co-op combines held actions and collects one edge per semantic press', t => {
    const flight = createFlight(t);
    const { poll } = flight;
    flight.mouseDown(0);
    flight.keyDown('Tab');
    flight.keyDown('Digit1');
    flight.keyDown('KeyE');
    flight.keyDown('KeyQ');
    flight.press(2);
    flight.press(3);
    flight.press(4);
    flight.press(5);
    flight.press(7);
    const packets = poll();
    assert.deepEqual(packets.map(({ action }) => action), ['fire-press', 'missile', 'ability:KeyQ']);
    assert.ok(packets.every(({ fire, magnet, hook }) => fire && magnet && hook));
    flight.mouseUp(0);
    flight.keyUp('Tab');
    flight.keyUp('Digit1');
    flight.keyDown('KeyE', true);
    flight.keyDown('KeyQ', true);
    let packet = poll()[0];
    assert.equal(packet.action, undefined);
    assert.equal(packet.fire && packet.magnet && packet.hook, true);
    flight.press(2, 0);
    flight.press(3, 0);
    flight.press(4, 0);
    flight.press(5, 0);
    flight.press(7, 0);
    flight.keyUp('KeyQ');
    packet = poll()[0];
    assert.deepEqual([packet.fire, packet.magnet, packet.hook], [false, false, false]);
    flight.press(2);
    assert.equal(poll()[0].action, 'missile');
    flight.press(4);
    assert.equal(poll()[0].action, 'ability:KeyQ');
});

test('co-op sends ordered lock edges with separate directions and rearms after controller loss', t => {
    const flight = createFlight(t);
    const { game, pad, poll, window, packets } = flight;
    poll();
    flight.moveMouse(960, 440);
    flight.mouseDown(2, 1120, 540);
    pad.axes[3] = 0.8;
    flight.press(6, 0.65);
    let batch = poll();
    assert.deepEqual(batch.map(({ action, lockAim, aim }) => [action, lockAim, aim]), [
        ['lock', 0, Math.PI / 2], ['lt-press', Math.PI / 2, Math.PI / 2]
    ]);
    assert.ok(batch[0].distance > 0);
    assert.deepEqual(batch.map(({ mouseLock }) => mouseLock), [
        { aim: 0, distance: 400 }, { aim: 0, distance: 400 }
    ]);
    flight.mouseUp(2);
    flight.press(6, 0.4);
    assert.deepEqual(poll().map(({ action }) => action), ['unlock']);
    flight.press(6, 0.25);
    assert.deepEqual(poll().map(({ action }) => action), ['lt-release']);

    flight.press(6);
    flight.press(2);
    poll();
    emit(window, 'gamepaddisconnected', { gamepad: pad });
    batch = packets.splice(0);
    assert.deepEqual(batch.map(({ action, controller }) => [action, controller]), [['controller-lost', false]]);
    // Reconnect using the same index and ID with the controls still held.
    game.pads = [pad];
    assert.deepEqual(poll().map(({ action, trigger }) => [action, trigger]), [[undefined, 1]]);
    flight.press(6, 0.25);
    flight.press(2, 0);
    pad.axes[3] = 0;
    assert.deepEqual(poll().map(({ action }) => action), ['lt-release']);
    flight.press(6, 0.65);
    flight.press(2);
    assert.deepEqual(poll().map(({ action, lockAim }) => [action, lockAim]), [
        ['lt-press', null], ['missile', undefined]
    ]);
});

test('co-op cancels pending locks on release and discards only controller edges on pad loss', t => {
    const flight = createFlight(t);
    const { game, poll, transport } = flight;
    poll();
    flight.mouseDown(2);
    flight.mouseUp(2);
    const [released] = poll();
    assert.equal(released.action, undefined);
    assert.equal(released.mouseLock, null);

    transport.writable = () => false;
    flight.keyDown('KeyQ');
    flight.press(2);
    flight.press(6);
    assert.deepEqual(poll(), []);
    flight.press(6, 0);
    assert.deepEqual(poll(), []);
    transport.writable = () => true;
    assert.deepEqual(poll().map(({ action }) => action), ['ability:KeyQ', 'missile']);

    transport.writable = () => false;
    flight.keyDown('KeyE');
    flight.mouseDown(2);
    flight.press(5);
    flight.press(6);
    flight.press(12);
    assert.deepEqual(poll(), []);
    game.pads = [];
    transport.writable = () => true;
    const batch = poll();
    assert.deepEqual(batch.map(({ action }) => action), ['lock', 'controller-lost', 'missile']);
    assert.equal(batch.some(({ magnet }) => magnet), false);
});

test('co-op mouse sweep follows the held cursor even while the right stick owns manual aim', t => {
    const flight = createFlight(t);
    const { pad, poll } = flight;
    flight.mouseDown(2, 960, 540);
    flight.moveMouse(1120, 540);
    pad.axes[3] = 0.8;
    const [pressed] = poll();
    assert.deepEqual([pressed.action, pressed.lockAim, pressed.distance], ['lock', 0, 0]);
    assert.deepEqual(pressed.mouseLock, { aim: 0, distance: 400 });
    assert.equal(pressed.aim, Math.PI / 2);

    flight.moveMouse(960, 440);
    pad.axes[3] = 0.9;
    const [sweeping] = poll();
    assert.equal(sweeping.action, undefined);
    assert.equal(sweeping.aim, Math.PI / 2);
    assert.deepEqual(sweeping.mouseLock, { aim: -Math.PI / 2, distance: 250 });

    emit(flight.window, 'pointermove', { pointerType: 'mouse', clientX: 800, clientY: 1100 });
    const [outside] = poll();
    assert.equal(outside.aim, Math.PI / 2);
    assert.deepEqual(outside.mouseLock, { aim: Math.atan2(1400, -400), distance: Math.hypot(-400, 1400) });

    flight.mouseUp(2);
    const [released] = poll();
    assert.equal(released.action, 'unlock');
    assert.equal(released.mouseLock, null);
});

test('co-op discards held input and unsent edges after host input timeout', t => {
    let now = 100;
    t.mock.method(performance, 'now', () => now);
    const flight = createFlight(t);
    const { pad, poll } = flight;
    poll();
    flight.keyDown('KeyW');
    flight.keyDown('KeyE');
    flight.mouseDown(0);
    flight.mouseDown(2);
    pad.axes[0] = 0.8;
    flight.press(6);
    flight.press(7);
    now += INPUT_TIMEOUT_MS + 1;
    assert.deepEqual(poll().map(({ action, fire, forward, aim, mouseLock }) => [action, fire, forward, aim, mouseLock]),
        [['reset', false, 0, null, null]]);
    const packet = poll()[0];
    assert.deepEqual([packet.strafe, packet.forward, packet.fire, packet.action], [0, 0, false, undefined]);
    flight.keyDown('KeyA');
    assert.equal(poll()[0].strafe, -1);
});

test('co-op focus and shop transitions clear gameplay and leave editable input alone', t => {
    const flight = createFlight(t);
    const { game, pad, canvas, document, packets, poll } = flight;
    poll();
    flight.keyDown('KeyW');
    flight.keyDown('KeyE');
    flight.mouseDown(0);
    flight.mouseDown(2);
    pad.axes[0] = 0.8;
    flight.press(2);
    flight.press(6);
    flight.press(7);
    poll();
    const editor = new EventTarget();
    document.activeElement = editor;
    emit(canvas, 'blur');
    assert.deepEqual(packets.splice(0).map(({ action, fire, aim }) => [action, fire, aim]), [['reset', false, null]]);
    assert.equal(emit(editor, 'keydown', { code: 'Tab' }).defaultPrevented, false);
    canvas.focus();
    flight.keyDown('KeyW', true);
    const packet = poll()[0];
    assert.deepEqual([packet.strafe, packet.forward, packet.fire, packet.trigger, packet.action], [0, 0, false, 1, undefined]);

    game.openAdventureShop = () => (game.isShopMenuOpen = true);
    flight.keyDown('Space');
    assert.deepEqual(poll().map(({ shopOpen, action }) => [shopOpen, action]), [[true, 'reset']]);
    game.isShopMenuOpen = false;
    flight.keyDown('Space', true);
    assert.equal(poll()[0].action, undefined);
});

test('co-op touch movement and aim keep separate pointers and releasing touch preserves mouse fire', t => {
    const { canvas, mouseDown, poll } = createFlight(t);
    const touch = (type, pointerId, clientX, clientY) => emit(canvas, type, {
        pointerType: 'touch', pointerId, clientX, clientY, offsetX: clientX, button: 0
    });
    touch('pointerdown', 1, 400, 540);
    touch('pointermove', 1, 370, 490);
    touch('pointerdown', 2, 1200, 540);
    touch('pointermove', 2, 960, 640);
    let packet = poll()[0];
    assert.deepEqual([packet.strafe, packet.forward, packet.aim], [-0.3, -0.5, Math.PI / 2]);
    assert.equal(packet.touch && packet.fire, true);
    mouseDown(0);
    touch('pointercancel', 2, 960, 640);
    packet = poll()[0];
    assert.equal(packet.touch && packet.fire, true);
});
