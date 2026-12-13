import { randomBytes, timingSafeEqual } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { WebSocket, WebSocketServer } from 'ws';
import { INPUT_TIMEOUT_MS, RECONNECT_MS, SNAPSHOT_INTERVAL_MS, VERSION, validInput, isShopAction } from './protocol.js';
import { packAdventureSnapshot } from './snapshot-codec.js';

const MAX_CONNECTIONS = 24;
const MAX_BACKLOG = 128 * 1024;
const STEP_MS = 1000 / 60;
const MAX_STEPS = 6;
const MAX_IN_FLIGHT = 4;
const MAX_IN_FLIGHT_BYTES = 256 * 1024;
const COMPACT_SNAPSHOT_BYTES = 64 * 1024;

function matches(provided, expected) {
    if (typeof provided !== 'string' || provided.length !== expected.length) return false;
    const value = Buffer.from(provided);
    const secret = Buffer.from(expected);
    return value.length === secret.length && timingSafeEqual(value, secret);
}

function discardPendingLock(actions, release) {
    const mouse = release === 'unlock';
    if (!mouse && release !== 'lt-release' && release !== 'controller-lost') return;
    const press = mouse ? 'lock' : 'lt-press';
    const index = actions.findLastIndex(({ value }) => value === press || value === 'reset'
        || (mouse ? value === 'unlock' : value === 'lt-release' || value === 'controller-lost'));
    if (actions[index]?.value === press) actions.splice(index, 1);
}

export function createCoopTransport({ host = '127.0.0.1', port = 8787, origins, simulation }) {
    const roomCode = randomBytes(4).toString('hex').toUpperCase();
    const hostClaim = randomBytes(24).toString('hex');
    const pilots = new Map();
    const connections = new Set();
    let hostAdmitted = false;
    let failedJoins = 0;
    let joinWindow = Date.now();
    let nextPilotId = 0;
    let tick = 0;
    let previousTime = performance.now();
    let accumulator = 0;
    let nextSnapshotAt = previousTime;

    const server = new WebSocketServer({
        host, port, maxPayload: 2048, perMessageDeflate: false,
        verifyClient: ({ origin }) => origins.has(origin) && connections.size < MAX_CONNECTIONS
    });

    function send(socket, message) {
        if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
    }

    function sendSnapshot(pilot, header) {
        const afterEvent = header.type === 'admitted' ? Infinity : pilot.acknowledgedEventCursor;
        const world = simulation.snapshot(pilot.id, afterEvent);
        let frame = JSON.stringify({ ...header, tick, world });
        let bytes = Buffer.byteLength(frame);
        if (bytes >= COMPACT_SNAPSHOT_BYTES) {
            const compact = JSON.stringify({ ...header, tick, compact: true, world: packAdventureSnapshot(world) });
            const compactBytes = Buffer.byteLength(compact);
            if (compactBytes < bytes) {
                frame = compact;
                bytes = compactBytes;
            }
        }
        if (bytes > MAX_BACKLOG) {
            reject(pilot.socket, 'snapshot-too-large');
            return;
        }
        if (pilot.inFlightBytes + bytes > MAX_IN_FLIGHT_BYTES) return;
        pilot.inFlight.set(tick, { bytes, eventCursor: world.eventCursor });
        pilot.inFlightBytes += bytes;
        pilot.socket.send(frame);
    }

    function clearInput(pilot) {
        pilot.input = null;
        pilot.actions.length = 0;
        simulation.clearPilotInput?.(pilot.id);
    }

    function disconnect(pilot, socket) {
        if (pilot?.socket !== socket) return;
        pilot.socket = null;
        pilot.expiresAt = Date.now() + RECONNECT_MS;
        // The final socket may close without another simulation tick before a resume snapshot.
        clearInput(pilot);
    }

    function expireInput(pilot, now) {
        if (pilot.input && now - pilot.inputAt > INPUT_TIMEOUT_MS) clearInput(pilot);
    }

    function expire(now) {
        for (const [credential, pilot] of pilots) {
            if (pilot.socket || pilot.expiresAt > now) continue;
            simulation.expire(pilot.id);
            pilots.delete(credential);
        }
    }

    function reject(socket, reason) {
        send(socket, { type: 'rejected', reason });
        socket.close(1008);
    }

    server.on('connection', socket => {
        connections.add(socket);
        let pilot;
        let alive = true;
        const joinTimeout = setTimeout(() => socket.terminate(), 4000);
        const heartbeat = setInterval(() => {
            if (!alive || socket.bufferedAmount > MAX_BACKLOG) return socket.terminate();
            alive = false;
            socket.ping();
        }, 5000);
        socket.on('pong', () => { alive = true; });
        socket.on('error', () => socket.terminate());
        socket.on('close', () => {
            connections.delete(socket);
            clearTimeout(joinTimeout);
            clearInterval(heartbeat);
            disconnect(pilot, socket);
        });

        socket.on('message', (data, binary) => {
            if (socket.readyState !== WebSocket.OPEN) return;
            let message;
            try {
                if (!binary) message = JSON.parse(data.toString());
            } catch {
                return reject(socket, 'invalid-message');
            }
            if (!message || typeof message !== 'object') return reject(socket, 'invalid-message');

            if (pilot) {
                if (pilot.socket !== socket) return reject(socket, 'invalid-message');
                if (message.type === 'ack') {
                    if (!Number.isSafeInteger(message.tick) || message.tick < 0) return reject(socket, 'invalid-message');
                    if (message.tick <= pilot.acknowledgedTick) return;
                    if (!pilot.inFlight.has(message.tick)) return reject(socket, 'invalid-message');
                    const acknowledged = pilot.inFlight.get(message.tick);
                    for (const [sentTick, { bytes }] of pilot.inFlight) {
                        if (sentTick > message.tick) break;
                        pilot.inFlight.delete(sentTick);
                        pilot.inFlightBytes -= bytes;
                    }
                    pilot.acknowledgedTick = message.tick;
                    pilot.acknowledgedEventCursor = acknowledged.eventCursor;
                    return;
                }
                if (message.type !== 'input' || !validInput(message)) return reject(socket, 'invalid-message');
                if (message.seq > pilot.lastInputSeq) {
                    pilot.lastInputSeq = message.seq;
                    const now = performance.now();
                    expireInput(pilot, now);
                    const { action, lockAim, distance } = message;
                    if (action === 'reset') {
                        // A reset discards unprocessed flight actions while keeping shop transactions.
                        pilot.actions = pilot.actions.filter(({ value }) => isShopAction(value));
                        Object.assign(message, { aim: null, controllerAim: null, mouseLock: null, forward: 0, strafe: 0,
                            fire: false, magnet: false, hook: false, touch: false, cancelBrake: false, trigger: 0 });
                    }
                    if (action) {
                        discardPendingLock(pilot.actions, action);
                        if (pilot.actions.length >= 16) return reject(socket, 'too-many-actions');
                        const entry = { value: action };
                        if (action === 'lock' || action === 'lt-press') entry.lockAim = lockAim;
                        if (action === 'lock') entry.distance = distance;
                        pilot.actions.push(entry);
                    }
                    pilot.input = message;
                    pilot.inputAt = now;
                }
                return;
            }

            if (Date.now() - joinWindow >= 1000) {
                joinWindow = Date.now();
                failedJoins = 0;
            }
            if (failedJoins++ >= 24) return reject(socket, 'try-again');
            if (message.type !== 'join') return reject(socket, 'invalid-message');
            if (message.version !== VERSION) return reject(socket, 'incompatible-build');
            if (!matches(message.code, roomCode)) return reject(socket, 'invalid-code');

            expire(Date.now());
            simulation.maintainWorld?.();
            const resume = message.resume;
            if (resume !== undefined) {
                if (typeof resume !== 'string' || !pilots.has(resume)) return reject(socket, 'resume-expired');
                pilot = pilots.get(resume);
            } else {
                if (!hostAdmitted && !matches(message.claim, hostClaim)) return reject(socket, 'host-not-ready');
                if (pilots.size >= 4) return reject(socket, 'room-full');
                pilot = { id: ++nextPilotId, credential: randomBytes(32).toString('hex') };
                simulation.admit(pilot.id);
                pilots.set(pilot.credential, pilot);
                hostAdmitted = true;
            }
            clearTimeout(joinTimeout);
            const oldSocket = pilot.socket;
            if (![...pilots.values()].some(candidate => candidate.socket?.readyState === WebSocket.OPEN)) {
                accumulator = 0;
                previousTime = performance.now();
                nextSnapshotAt = previousTime;
            }
            pilot.socket = socket;
            pilot.input = null;
            pilot.lastInputSeq = -1;
            pilot.actions = [];
            pilot.inFlight = new Map();
            pilot.inFlightBytes = 0;
            pilot.acknowledgedTick = -1;
            pilot.acknowledgedEventCursor = 0;
            if (oldSocket) clearInput(pilot);
            oldSocket?.close(1008, 'Connection replaced');
            sendSnapshot(pilot, { type: 'admitted', version: VERSION, id: pilot.id, resume: pilot.credential });
        });
    });

    const timer = setInterval(() => {
        const now = performance.now();
        expire(Date.now());
        const connected = [...pilots.values()].filter(pilot => pilot.socket?.readyState === WebSocket.OPEN);
        const elapsed = now - previousTime;
        previousTime = now;
        if (!connected.length) {
            accumulator = 0;
            simulation.maintainWorld?.();
            return;
        }

        accumulator = Math.min(accumulator + elapsed, STEP_MS * MAX_STEPS);
        let steps = 0;
        while (accumulator >= STEP_MS) {
            const inputs = new Map();
            for (const pilot of connected) {
                expireInput(pilot, now);
                if (pilot.input) {
                    inputs.set(pilot.id, { ...pilot.input, actions: pilot.actions.splice(0) });
                }
            }
            simulation.step(STEP_MS / 1000, inputs);
            accumulator -= STEP_MS;
            tick++;
            steps++;
        }
        if (!steps || now < nextSnapshotAt) return;
        // Keep the send cadence across timer jitter. After a stall, send only
        // the latest state and advance past all missed send deadlines.
        nextSnapshotAt += (1 + Math.floor((now - nextSnapshotAt) / SNAPSHOT_INTERVAL_MS)) * SNAPSHOT_INTERVAL_MS;
        for (const pilot of connected) {
            if (pilot.inFlight.size >= MAX_IN_FLIGHT || pilot.socket.bufferedAmount
                || pilot.inFlightBytes >= MAX_IN_FLIGHT_BYTES) continue;
            sendSnapshot(pilot, { type: 'snapshot' });
        }
    }, STEP_MS);

    return {
        server, roomCode, hostClaim,
        close() {
            clearInterval(timer);
            for (const socket of connections) {
                send(socket, { type: 'ended' });
                socket.close(1001, 'Host ended the session');
            }
            const deadline = setTimeout(() => {
                for (const socket of connections) socket.terminate();
            }, 1000);
            return new Promise(resolve => server.close(() => {
                clearTimeout(deadline);
                resolve();
            }));
        }
    };
}
