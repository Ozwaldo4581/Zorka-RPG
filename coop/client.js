import { DESIGN_WIDTH, DESIGN_HEIGHT } from '../world_config.js';
import { DEFAULT_GAMEPLAY_ZOOM } from '../camera.js';
import { VERSION } from './protocol.js';

const reasons = {
    'invalid-code': 'That room code is invalid.',
    'room-full': 'All four seats are reserved.',
    'incompatible-build': 'This game build and the host use different versions.',
    'host-not-ready': 'The host must claim the first seat.',
    'resume-expired': 'Your seat expired. Submit the code again to join as a fresh pilot.'
};

export function bindCoopMenu(game, normalizeTouchJoystick) {
    const main = document.getElementById('main-menu');
    const menu = document.getElementById('coop-menu');
    const overlay = document.getElementById('menu-overlay');
    const form = document.getElementById('coop-form');
    const code = form.elements.roomCode;
    const claim = form.elements.hostClaim;
    const status = document.getElementById('coop-status');
    const panel = document.getElementById('coop-flight');
    const canvas = panel.querySelector('canvas');
    canvas.width = DESIGN_WIDTH;
    canvas.height = DESIGN_HEIGHT;
    const context = canvas.getContext('2d');
    const keys = new Set();
    const credentials = new Map();
    let socket;
    let frame;
    let tick = -1;
    let sequence = 0;
    let aim = 0;
    let distance = 0;
    let fire = false;
    const actions = [];
    let heldButtons = [];
    let movementPointer;
    let touchMovement = [0, 0];
    let lastStatus;
    let shopKey;
    const shop = panel.querySelector('[data-coop-shop]');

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

    function drawShop(pilot) {
        const key = JSON.stringify([frame.shop, pilot.scrap]);
        if (key === shopKey) return;
        shopKey = key;
        shop.replaceChildren();
        if (!frame.shop) return;
        const title = document.createElement('strong');
        title.textContent = frame.shop.name;
        shop.append(title);
        for (const offer of frame.shop.offers) {
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = offer.price ? `${offer.label} (${offer.price} Scrap)` : offer.label;
            button.disabled = offer.price > pilot.scrap;
            button.addEventListener('click', () => {
                actions.push(offer.action);
                sendInput();
                canvas.focus();
            });
            shop.append(button);
        }
    }

    function showJoin(message = '') {
        status.textContent = message;
        main.classList.add('hidden');
        overlay.classList.remove('hidden');
        menu.classList.remove('hidden');
        panel.hidden = true;
        frame = null;
        keys.clear();
        fire = false;
        actions.length = 0;
        movementPointer = undefined;
        code.focus();
    }

    function draw() {
        const pilot = frame.players.find(player => player.id === frame.pilot);
        if (!pilot) return;
        context.fillStyle = '#090f1a';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.save();
        context.translate(canvas.width / 2, canvas.height / 2);
        context.scale(DEFAULT_GAMEPLAY_ZOOM, DEFAULT_GAMEPLAY_ZOOM);
        context.translate(-pilot.x, -pilot.y);
        context.strokeStyle = '#526582';
        for (const wall of frame.walls) {
            context.beginPath();
            context.moveTo(wall[0], wall[1]);
            context.lineTo(wall[2], wall[3]);
            context.stroke();
        }
        for (const entity of [...frame.asteroids, ...frame.hazards, ...frame.projectiles]) {
            context.fillStyle = entity.debris ? '#eac575' : entity.owner ? '#f1f5ff' : '#596579';
            context.beginPath();
            context.arc(entity.x, entity.y, entity.radius, 0, 2 * Math.PI);
            context.fill();
        }
        for (const player of frame.players) {
            if (player.dead) continue;
            context.save();
            context.translate(player.x, player.y);
            context.rotate(player.rotation);
            const sprite = game.assets?.ship;
            if (sprite?.complete && sprite.naturalWidth) {
                const size = player.radius * 3.5;
                context.drawImage(sprite, -size / 2, -size / 2, size, size);
            }
            context.strokeStyle = player.pilot ? '#83deff' : '#ff8e79';
            context.beginPath();
            context.arc(0, 0, player.radius, 0, Math.PI * 2);
            context.moveTo(0, -player.radius);
            context.lineTo(0, -player.radius - 10);
            context.stroke();
            context.restore();
            if (player.id === pilot.target) {
                context.strokeStyle = '#fff';
                context.strokeRect(player.x - 32, player.y - 32, 64, 64);
            }
        }
        context.restore();
        drawShop(pilot);
        panel.querySelector('output').textContent = pilot.dead
            ? `Respawn in ${Math.max(0, pilot.respawn).toFixed(1)} s`
            : `Hull ${pilot.hp}/${pilot.maxHP} · Shields ${pilot.shield} · Ammo ${pilot.ammo} · Scrap ${pilot.scrap} · XP ${pilot.xp}`;
    }

    function sendInput() {
        if (!frame || socket?.readyState !== WebSocket.OPEN) return;
        if (socket.bufferedAmount > 8192) return;
        const focused = document.activeElement === canvas && document.hasFocus() && !document.hidden;
        const pad = focused && game.p1ControlMode === 'GAMEPAD'
            ? Array.from(game.getGamepads()).find(Boolean) : null;
        const buttons = pad ? pad.buttons.map(button => button.pressed) : [];
        for (const [index, action] of [[2, 'missile'], [1, 'ability:Space'], [4, 'ability:KeyQ'],
            [12, 'ability:Digit2'], [14, 'ability:Digit3'], [15, 'ability:Digit4']]) {
            if (buttons[index] && !heldButtons[index]) actions.push(action);
        }
        heldButtons = buttons;
        const [leftX, leftY, rightX, rightY] = pad?.axes || [0, 0, 0, 0];
        if (Math.abs(rightX) > 0.15 || Math.abs(rightY) > 0.15) aim = Math.atan2(rightY, rightX);
        const stickActive = Math.abs(leftX) > 0.15 || Math.abs(leftY) > 0.15;
        do {
            socket.send(JSON.stringify({
                type: 'input', seq: sequence++, aim, distance, action: actions.shift(),
                fire: focused && (pad ? Boolean(buttons[7]) : fire),
                forward: !focused ? 0 : pad ? (stickActive ? leftY : 0)
                    : movementPointer ? touchMovement[1] : Number(keys.has('KeyS')) - Number(keys.has('KeyW')),
                strafe: !focused ? 0 : pad ? (stickActive ? leftX : 0)
                    : movementPointer ? touchMovement[0] : Number(keys.has('KeyD')) - Number(keys.has('KeyA')),
                trigger: pad?.buttons[6]?.value || Number(Boolean(buttons[6])), controller: Boolean(pad), touch: Boolean(movementPointer),
                axes: game.movementAxisMode, magnet: focused && (keys.has('Tab') || Boolean(buttons[5])),
                hook: focused && (keys.has('Digit1') || Boolean(buttons[3]))
            }));
        } while (actions.length);
    }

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
                frame = message.world;
                tick = message.tick;
                draw();
                if (connection.readyState === WebSocket.OPEN) {
                    connection.send(JSON.stringify({ type: 'ack', tick }));
                }
            }
        });
        connection.addEventListener('close', () => {
            if (socket === connection) showJoin(lastStatus);
        });
    });

    canvas.addEventListener('keydown', event => {
        if (['Tab', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyR', 'KeyE', 'KeyQ', 'Space', 'Digit1', 'Digit2', 'Digit3', 'Digit4'].includes(event.code)) {
            event.preventDefault();
            keys.add(event.code);
            if (!event.repeat && event.code === 'KeyR') actions.push('reload');
            if (!event.repeat && event.code === 'KeyE') actions.push('missile');
            if (!event.repeat && ['Space', 'KeyQ', 'Digit2', 'Digit3', 'Digit4'].includes(event.code)) {
                actions.push(`ability:${event.code}`);
            }
            sendInput();
        }
    });
    canvas.addEventListener('keyup', event => {
        keys.delete(event.code);
        sendInput();
    });
    canvas.addEventListener('pointermove', event => {
        if (movementPointer?.id === event.pointerId) {
            const movement = normalizeTouchJoystick(event.clientX - movementPointer.x,
                event.clientY - movementPointer.y);
            touchMovement = [movement.x, movement.y];
            return;
        }
        const bounds = canvas.getBoundingClientRect();
        const x = (event.clientX - bounds.left) * canvas.width / bounds.width - canvas.width / 2;
        const y = (event.clientY - bounds.top) * canvas.height / bounds.height - canvas.height / 2;
        aim = Math.atan2(y, x);
        distance = Math.hypot(x, y) / DEFAULT_GAMEPLAY_ZOOM;
    });
    canvas.addEventListener('mousedown', event => {
        if (event.sourceCapabilities?.firesTouchEvents) return;
        canvas.focus();
        if (event.button === 0) {
            fire = true;
            actions.push('fire-press');
        }
        if (event.button === 2) actions.push('lock');
        sendInput();
    });
    window.addEventListener('mouseup', event => {
        if (!frame || event.sourceCapabilities?.firesTouchEvents) return;
        if (event.button === 0) fire = false;
        if (event.button === 2) actions.push('unlock');
        sendInput();
    });
    canvas.addEventListener('pointerdown', event => {
        if (event.pointerType !== 'touch') return;
        canvas.focus();
        canvas.setPointerCapture(event.pointerId);
        if (event.offsetX < canvas.clientWidth / 2 && !movementPointer) {
            movementPointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
            touchMovement = [0, 0];
            return;
        }
        if (event.button === 0) {
            fire = true;
            actions.push('fire-press');
        }
        sendInput();
    });
    canvas.addEventListener('pointerup', event => {
        if (event.pointerType !== 'touch') return;
        if (movementPointer?.id === event.pointerId) {
            movementPointer = undefined;
        } else if (event.button === 0) fire = false;
        sendInput();
    });
    function clear() {
        keys.clear();
        fire = false;
        actions.length = 0;
        actions.push('unlock');
        movementPointer = undefined;
        sendInput();
    }
    canvas.addEventListener('blur', clear);
    canvas.addEventListener('pointercancel', clear);
    window.addEventListener('blur', clear);
    document.addEventListener('visibilitychange', () => { if (document.hidden) clear(); });
    setInterval(sendInput, 33);
}
