import { createCoopShipMotion } from './ship-motion.js';
import {
    createPilotInput, getLockTrigger, KEYBOARD_PILOT_ACTIONS, LT_ACQUIRE_THRESHOLD, LT_RELEASE_THRESHOLD
} from '../pilot-input.js';
import { startAdventureView, applyAdventureView, playAdventureEvent } from './presentation.js';
import { unpackAdventureSnapshot } from './snapshot-codec.js';
import { INPUT_TIMEOUT_MS, VERSION } from './protocol.js';

const reasons = {
    'invalid-code': 'That room code is invalid.',
    'room-full': 'All four seats are reserved.',
    'incompatible-build': 'This game build and the host use different versions.',
    'host-not-ready': 'The host must claim the first seat.',
    'resume-expired': 'Your seat expired. Submit the code again to join as a fresh pilot.'
};

const flightKeys = new Set([
    'KeyW', 'KeyA', 'KeyS', 'KeyD', 'Tab', 'Digit1', ...Object.keys(KEYBOARD_PILOT_ACTIONS)
]);

export function bindCoopFlightInput(game, normalizeTouchJoystick, transport, previewAim) {
    const { canvas } = game;
    const input = createPilotInput();
    const keys = new Set();
    let lockEvents = [];
    const shopActions = [];
    let mousePoint;
    let mouseFire = false;
    let mouseLockPoint;
    let movementPointer;
    let aimPointer;
    let active = false;
    let ltArmed = true;
    let ltReleasePending = false;
    let lastSentAt;

    function isInputStale() {
        return lastSentAt !== undefined && performance.now() - lastSentAt >= INPUT_TIMEOUT_MS;
    }

    function canFly() {
        const pilot = game.players[0];
        return transport.ready() && pilot && !pilot.isDead && !pilot.isEliminated
            && !game.isShopMenuOpen && !game.isPauseMenuOpen && !game.optionsOpenedFromPause && !game.activeModal
            && document.hasFocus() && !document.hidden && !isInputStale();
    }

    function hasFlightFocus() {
        return canFly() && document.activeElement === canvas;
    }

    function aimAt(event) {
        const point = game.getDesignPoint(event);
        const world = game.camera.screenToWorld(point.x, point.y);
        const pilot = game.players[0];
        const x = world.x - pilot.x;
        const y = world.y - pilot.y;
        return { x, y, heading: Math.atan2(y, x), distance: Math.min(4096, Math.hypot(x, y)) };
    }

    function releaseLock(press, release) {
        const pending = lockEvents.findIndex(({ action }) => action === press);
        if (pending >= 0) lockEvents.splice(pending, 1);
        else lockEvents.push({ action: release });
    }

    function clearControllerEdges() {
        lockEvents = lockEvents.filter(({ action }) => action !== 'lt-press' && action !== 'lt-release');
        lockEvents.push({ action: 'controller-lost' });
        ltArmed = ltReleasePending = false;
    }

    function clearLocalInput(notify) {
        active = false;
        keys.clear();
        mouseFire = false;
        mousePoint = mouseLockPoint = undefined;
        for (const pointer of [movementPointer, aimPointer]) {
            if (pointer && canvas.hasPointerCapture?.(pointer.id)) canvas.releasePointerCapture(pointer.id);
        }
        movementPointer = aimPointer = undefined;
        input.reset();
        ltArmed = ltReleasePending = false;
        lockEvents.length = 0;
        if (notify) lockEvents.push({ action: 'reset' });
        previewAim(null);
    }

    function poll(enabled = hasFlightFocus(), disconnectedPad) {
        if (!transport.ready()) return;
        if (!enabled && active) clearLocalInput(true);
        active = enabled;
        lastSentAt ??= performance.now();

        let pad = game.getAssignedGamepad(game.players[0], game.getGamepads());
        if (disconnectedPad) {
            if (pad?.index === disconnectedPad.index && pad.id === disconnectedPad.id) pad = null;
            clearControllerEdges();
        }
        const touchAim = aimPointer && aimAt(aimPointer);
        const intent = input.sample({
            keys, mouseFire, pad, enabled,
            mouseAim: mousePoint ? aimAt(mousePoint).heading : null,
            touch: {
                movementActive: Boolean(movementPointer), moveX: movementPointer?.moveX, moveY: movementPointer?.moveY,
                aimActive: Boolean(touchAim), aimX: touchAim?.x, aimY: touchAim?.y, fireHeld: Boolean(aimPointer)
            }
        });
        if (intent.worldMapPressed) game.toggleWorldMap();

        // Record lock edges before sending the latest held state. Mouse events
        // already collected in this poll precede the newly observed LT edge.
        if (intent.controllerLost) clearControllerEdges();
        const trigger = getLockTrigger(pad);
        if (pad && trigger <= LT_RELEASE_THRESHOLD && !ltArmed) {
            ltArmed = true;
            ltReleasePending = true;
        }
        if (enabled && ltReleasePending) {
            releaseLock('lt-press', 'lt-release');
            ltReleasePending = false;
        }
        if (ltArmed && intent.trigger >= LT_ACQUIRE_THRESHOLD) {
            ltArmed = false;
            lockEvents.push({ action: 'lt-press', lockAim: intent.controllerAim });
        }

        previewAim(enabled && !touchAim && intent.aimSource === 'mouse' ? intent.aim : null);
        if (!transport.writable()) return;
        const lockPoint = enabled && mouseLockPoint ? aimAt(mouseLockPoint) : null;
        const mouseLock = lockPoint ? { aim: lockPoint.heading, distance: lockPoint.distance } : null;
        const { fire, forward, strafe, magnet, hook, touch, controller, controllerAim, cancelBrake } = intent;
        const state = {
            aim: intent.touchAim ?? intent.aim, fire, forward, strafe, magnet, hook, touch, trigger,
            controller, controllerAim, cancelBrake, mouseLock,
            distance: 0, axes: game.movementAxisMode, shopOpen: game.isShopMenuOpen
        };
        const actions = [...lockEvents, ...input.takeActions().map(action => ({ action })), ...shopActions];
        if (actions.length) {
            for (const action of actions) transport.send({ ...state, ...action });
        } else transport.send(state);
        lockEvents.length = shopActions.length = 0;
        lastSentAt = performance.now();
    }

    function reset(notify = true) {
        clearLocalInput(notify && transport.ready());
        if (notify && transport.ready()) poll(false);
        else {
            shopActions.length = 0;
            lastSentAt = undefined;
        }
    }

    canvas.addEventListener('keydown', event => {
        if (!hasFlightFocus() || !flightKeys.has(event.code)) return;
        event.preventDefault();
        if (event.repeat || keys.has(event.code)) return;
        if (event.code === 'Space' && game.openAdventureShop()) return;
        keys.add(event.code);
        const action = KEYBOARD_PILOT_ACTIONS[event.code];
        if (action) input.queue(action);
    });
    window.addEventListener('keyup', event => keys.delete(event.code));
    canvas.addEventListener('pointermove', event => {
        if (!hasFlightFocus()) return;
        if (event.pointerType === 'touch') {
            if (movementPointer?.id === event.pointerId) {
                const move = normalizeTouchJoystick(event.clientX - movementPointer.clientX,
                    event.clientY - movementPointer.clientY);
                movementPointer.moveX = move.x;
                movementPointer.moveY = move.y;
            } else if (aimPointer?.id === event.pointerId) {
                aimPointer.clientX = event.clientX;
                aimPointer.clientY = event.clientY;
            }
            return;
        }
        if (event.pointerType !== 'mouse') return;
        const point = { clientX: event.clientX, clientY: event.clientY };
        if (!input.moveMouse(point.clientX, point.clientY)) return;
        mousePoint = point;
        if (!aimPointer) previewAim(aimAt(mousePoint).heading);
    });
    window.addEventListener('pointermove', event => {
        if (mouseLockPoint && event.pointerType === 'mouse' && hasFlightFocus()) {
            mouseLockPoint = { clientX: event.clientX, clientY: event.clientY };
        }
    });
    canvas.addEventListener('mousedown', event => {
        if (!canFly() || event.sourceCapabilities?.firesTouchEvents) return;
        canvas.focus();
        if (event.button === 0 && !mouseFire) {
            mouseFire = true;
            input.queue('fire-press');
        }
        if (event.button === 2 && !mouseLockPoint) {
            mouseLockPoint = { clientX: event.clientX, clientY: event.clientY };
            const { heading, distance } = aimAt(mouseLockPoint);
            lockEvents.push({ action: 'lock', lockAim: heading, distance });
        }
    });
    window.addEventListener('mouseup', event => {
        if (event.sourceCapabilities?.firesTouchEvents) return;
        if (event.button === 0) mouseFire = false;
        if (event.button === 2 && mouseLockPoint) {
            mouseLockPoint = undefined;
            releaseLock('lock', 'unlock');
        }
    });
    canvas.addEventListener('pointerdown', event => {
        if (!canFly() || event.pointerType !== 'touch') return;
        canvas.focus();
        const point = { id: event.pointerId, clientX: event.clientX, clientY: event.clientY };
        if (event.offsetX < canvas.clientWidth / 2 && !movementPointer) {
            movementPointer = { ...point, moveX: 0, moveY: 0 };
        } else if (event.button === 0 && !aimPointer) {
            aimPointer = point;
            input.queue('fire-press');
        } else return;
        canvas.setPointerCapture(event.pointerId);
    });
    function finishTouch(event) {
        if (event.pointerType !== 'touch') return;
        if (movementPointer?.id === event.pointerId) movementPointer = undefined;
        if (aimPointer?.id === event.pointerId) aimPointer = undefined;
    }
    canvas.addEventListener('pointerup', finishTouch);
    canvas.addEventListener('pointercancel', finishTouch);
    function suspend() {
        if (transport.ready()) reset();
    }
    canvas.addEventListener('blur', suspend);
    window.addEventListener('blur', suspend);
    document.addEventListener('visibilitychange', () => { if (document.hidden) suspend(); });
    window.addEventListener('gamepaddisconnected', ({ gamepad }) => {
        if (transport.ready() && input.disconnect(gamepad)) poll(hasFlightFocus(), gamepad);
    });

    return {
        poll,
        reset,
        shopAction(action) {
            if (!transport.ready()) return;
            shopActions.push({ action });
            poll(false);
        }
    };
}

export function bindCoopMenu(game, normalizeTouchJoystick) {
    const main = document.getElementById('main-menu');
    const menu = document.getElementById('coop-menu');
    const overlay = document.getElementById('menu-overlay');
    const form = document.getElementById('coop-form');
    const code = form.elements.roomCode;
    const claim = form.elements.hostClaim;
    const status = document.getElementById('coop-status');
    const panel = document.getElementById('coop-flight');
    const canvas = game.canvas;
    const credentials = new Map();
    let socket;
    let frame;
    let shipMotion;
    let lastSnapshotAt;
    let tick = -1;
    let lastEvent = 0;
    let sequence = 0;
    let lastStatus;
    const flight = bindCoopFlightInput(game, normalizeTouchJoystick, {
        ready: () => Boolean(frame && socket?.readyState === WebSocket.OPEN),
        writable: () => socket.bufferedAmount <= 8192,
        send: input => socket.send(JSON.stringify({ type: 'input', seq: sequence++, ...input }))
    }, aim => {
        if (Number.isFinite(aim)) shipMotion?.previewAim(game.players[0], aim);
        else shipMotion?.clearAim();
    });

    function readCredential(room) {
        try {
            return credentials.get(room) || sessionStorage.getItem(`zorka-coop-${room}`) || undefined;
        } catch {
            return credentials.get(room);
        }
    }

    function storeCredential(room, credential) {
        if (credential) credentials.set(room, credential);
        else credentials.delete(room);
        try {
            if (credential) sessionStorage.setItem(`zorka-coop-${room}`, credential);
            else sessionStorage.removeItem(`zorka-coop-${room}`);
        } catch {
            // Embedded browsers may block storage. The current page still supports resume.
        }
    }

    function showJoin(message = '') {
        socket = null;
        frame = null;
        flight.reset(false);
        if (game.coopViewActive) {
            game.coopViewActive = false;
            game.coopShipPose = undefined;
            game.coopProjectilePose = undefined;
            shipMotion = undefined;
            game.coopShopAvailable = false;
            game.returnToMenu();
            canvas.removeAttribute('tabindex');
            canvas.removeAttribute('aria-label');
        }
        status.textContent = message;
        main.classList.add('hidden');
        overlay.classList.remove('hidden');
        menu.classList.remove('hidden');
        panel.hidden = true;
        code.focus();
    }

    game.sendCoopShopAction = flight.shopAction;

    document.getElementById('btn-coop-open').addEventListener('click', () => showJoin());
    document.getElementById('btn-coop-back').addEventListener('click', () => {
        socket?.close();
        socket = null;
        menu.classList.add('hidden');
        main.classList.remove('hidden');
        document.getElementById('btn-coop-open').focus();
    });
    panel.querySelector('button').addEventListener('click', () => socket?.close());

    form.addEventListener('submit', event => {
        event.preventDefault();
        game.audio.unlock();
        const endpoint = import.meta.env.VITE_COOP_ENDPOINT
            || (import.meta.env.DEV ? 'ws://127.0.0.1:8787' : '');
        if (!endpoint) {
            status.textContent = 'This build has no co-op host endpoint configured.';
            return;
        }
        const room = code.value.trim().toUpperCase();
        let connection;
        try {
            connection = new WebSocket(endpoint);
        } catch {
            status.textContent = 'The co-op endpoint is invalid.';
            return;
        }
        socket?.close();
        socket = connection;
        tick = -1;
        sequence = 0;
        lastStatus = 'The host is offline or unreachable.';
        status.textContent = 'Connecting…';
        connection.addEventListener('open', () => {
            connection.send(JSON.stringify({
                type: 'join', version: VERSION, code: room, claim: claim.value.trim(),
                resume: readCredential(room)
            }));
            claim.value = '';
        });
        connection.addEventListener('message', ({ data }) => {
            if (socket !== connection) return;
            const message = JSON.parse(data);
            if (message.type === 'admitted') {
                storeCredential(room, message.resume);
                lastStatus = 'Connection lost. Rejoin within 30 seconds to resume.';
                overlay.classList.add('hidden');
                panel.hidden = false;
                canvas.tabIndex = 0;
                canvas.setAttribute('aria-label', 'Co-op flight');
                startAdventureView(game);
                shipMotion = createCoopShipMotion();
                game.coopShipPose = shipMotion.pose;
                game.coopProjectilePose = shipMotion.pose;
                lastSnapshotAt = -Infinity;
                lastEvent = message.world.eventCursor;
                canvas.focus();
            } else if (message.type === 'rejected') {
                lastStatus = reasons[message.reason] || 'The host rejected the connection.';
                if (message.reason === 'resume-expired') {
                    storeCredential(room);
                }
            } else if (message.type === 'ended') {
                lastStatus = 'The host ended this session.';
            }
            if (message.world && message.tick > tick) {
                frame = message.compact ? unpackAdventureSnapshot(message.world) : message.world;
                tick = message.tick;
                const previousShips = game.players;
                const previousProjectiles = game.projectiles;
                const pilot = applyAdventureView(game, frame);
                const now = performance.now();
                shipMotion.update(previousShips, game.players, pilot, now - lastSnapshotAt, now);
                shipMotion.updateProjectiles(previousProjectiles, game.projectiles, now - lastSnapshotAt, now);
                lastSnapshotAt = now;
                if (pilot) {
                    if (previousShips[0] && Boolean(previousShips[0].isDead) !== Boolean(pilot.isDead)) flight.reset();
                    for (const event of frame.events) {
                        if (event.sequence <= lastEvent) continue;
                        playAdventureEvent(game, event, pilot);
                    }
                    lastEvent = frame.eventCursor;
                }
                if (connection.readyState === WebSocket.OPEN) {
                    connection.send(JSON.stringify({ type: 'ack', tick }));
                }
            }
        });
        connection.addEventListener('close', () => {
            if (socket === connection) showJoin(lastStatus);
        });
    });

    setInterval(flight.poll, 33);
}
