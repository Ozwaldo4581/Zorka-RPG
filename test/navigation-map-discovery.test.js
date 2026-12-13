import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { WebSocket } from 'ws';
import { applyAdventureView, startAdventureView } from '../coop/presentation.js';
import { VERSION } from '../coop/protocol.js';
import { createCoopSimulation } from '../coop/simulation.js';
import { packAdventureSnapshot, unpackAdventureSnapshot } from '../coop/snapshot-codec.js';
import { createCoopTransport } from '../coop/transport.js';
import { Game } from '../game.js';
import {
    ExperimentalProfileStore, EXPERIMENTAL_PROFILE_SCHEMA_VERSION, EXPERIMENTAL_PROFILE_STORAGE_KEY,
    LEGACY_PROFILE_STORAGE_KEY
} from '../persistence/experimental_profiles.js';
import { EXPERIMENTAL_STARTER_ROOM_ID, normalizeExperimentalRoomIds } from '../world/experimental_rooms.js';

const dt = 1 / 60;
const sector1 = EXPERIMENTAL_STARTER_ROOM_ID;
const hallway = 'experimental-hallway-1-2';
const sector2 = 'experimental-room-2';

function profileStore(data) {
    return new ExperimentalProfileStore({ getItem: key => data.get(key), setItem: (key, value) => data.set(key, value) });
}

function startSolo(store, slot = 0) {
    const game = new Game(null, { headless: true });
    game.experimentalProfiles = store;
    game.selectedExperimentalProfileSlot = slot;
    game.startExperimentalMode(store.getProfile(slot));
    return game;
}

function flyThrough(game, pilot, destination, step) {
    const source = game.getExperimentalRoom(pilot.roomId);
    const target = game.getExperimentalRoom(destination);
    const door = game.experimentalDoors.find(({ roomIds }) => roomIds.includes(source.id) && roomIds.includes(target.id));
    assert.ok(door, `missing doorway from ${source.id} to ${target.id}`);
    const horizontal = door.orientation === 'HORIZONTAL';
    const direction = Math.sign(horizontal ? target.bounds.top - source.bounds.top : target.bounds.left - source.bounds.left);
    const entrance = door.boundaryCoordinate - direction * (pilot.radius + door.transitionTolerance + 4);
    Object.assign(pilot, {
        x: horizontal ? door.openingCenter : entrance,
        y: horizontal ? entrance : door.openingCenter,
        vx: horizontal ? 0 : 700 * direction,
        vy: horizontal ? 700 * direction : 0
    });
    for (let frame = 0; frame < 20 && pilot.roomId === source.id; frame++) step();
    assert.equal(pilot.roomId, destination);
}

test('solo discovers physical entries with the map closed and keeps them after respawn and profile resume', t => {
    t.mock.method(Math, 'random', () => 0.75);
    const data = new Map([[LEGACY_PROFILE_STORAGE_KEY, JSON.stringify({ slots: [{ name: 'Legacy' }, { name: 'Other' }] })]]);
    const store = profileStore(data);
    assert.deepEqual(store.getProfile(0).discoveredRoomIds, []);

    const game = startSolo(store);
    const pilot = game.getHumanPlayer();
    const step = () => game.update(dt);
    assert.deepEqual([...pilot.discoveredRoomIds], [sector1]);
    assert.deepEqual(store.getProfile(0).discoveredRoomIds, [sector1]);

    const entrance = game.experimentalDoors.find(door => door.roomIds.includes(sector1) && door.roomIds.includes(hallway));
    Object.assign(pilot, { x: entrance.openingCenter, y: entrance.boundaryCoordinate - 40 });
    assert.ok(game.getExperimentalPilotAreaIds(pilot).has(hallway));
    step();
    assert.deepEqual([...pilot.discoveredRoomIds], [sector1]);

    flyThrough(game, pilot, hallway, step);
    assert.deepEqual([...pilot.discoveredRoomIds], [sector1, hallway]);
    flyThrough(game, pilot, sector1, step);
    assert.deepEqual(store.getProfile(0).discoveredRoomIds, [sector1, hallway]);
    flyThrough(game, pilot, hallway, step);
    flyThrough(game, pilot, sector2, step);
    assert.deepEqual([...pilot.discoveredRoomIds], [sector1, hallway, sector2]);

    pilot.currentHP = 0;
    game.confirmPlayerDeath(pilot);
    assert.equal(pilot.isDead, true);
    game.respawnPlayer(pilot);
    assert.equal(pilot.roomId, sector1);
    assert.deepEqual([...pilot.discoveredRoomIds], [sector1, hallway, sector2]);

    const resumedStore = profileStore(data);
    const resumed = startSolo(resumedStore).getHumanPlayer();
    assert.equal(resumed.roomId, sector1);
    assert.deepEqual([...resumed.discoveredRoomIds], [sector1, hallway, sector2]);
    assert.deepEqual([...startSolo(resumedStore, 1).getHumanPlayer().discoveredRoomIds], [sector1]);
    assert.equal(JSON.parse(data.get(EXPERIMENTAL_PROFILE_STORAGE_KEY)).version, EXPERIMENTAL_PROFILE_SCHEMA_VERSION);
});

test('profile discovery normalizes missing, repeated and invalid area IDs against the current topology', () => {
    const data = new Map([[EXPERIMENTAL_PROFILE_STORAGE_KEY, JSON.stringify({ slots: [{ name: 'Old v2' }] })]]);
    const store = profileStore(data);
    assert.deepEqual(store.getProfile(0).discoveredRoomIds, []);
    const game = startSolo(store);
    const areaIds = game.experimentalRooms.map(area => area.id);
    const flattened = [...areaIds, sector1, 'experimental-hallway-1-9', 'experimental-room-42', [sector2], null];
    assert.deepEqual(normalizeExperimentalRoomIds(flattened), areaIds);
    assert.deepEqual(normalizeExperimentalRoomIds(sector1), []);
    const stale = store.getProfile(0);
    assert.deepEqual(store.updateProfile(0, { discoveredRoomIds: flattened }).discoveredRoomIds, areaIds);
    assert.deepEqual(store.updateProfile(0, stale).discoveredRoomIds, areaIds);
});

test('co-op projects and resumes only the receiving pilot’s authoritative exploration', { timeout: 5000 }, async t => {
    t.mock.method(Math, 'random', () => 0.75);
    const origin = 'http://localhost:5173';
    const simulation = createCoopSimulation();
    const session = createCoopTransport({ port: 0, origins: new Set([origin]), simulation });
    t.after(() => session.close());
    await once(session.server, 'listening');
    const endpoint = `ws://127.0.0.1:${session.server.address().port}`;

    async function join(overrides = {}) {
        const socket = new WebSocket(endpoint, { origin });
        await once(socket, 'open');
        const response = once(socket, 'message');
        socket.send(JSON.stringify({ type: 'join', version: VERSION, code: session.roomCode, ...overrides }));
        const [packet] = await response;
        const message = JSON.parse(packet);
        const frame = message.compact ? unpackAdventureSnapshot(message.world) : message.world;
        return { socket, message, frame };
    }

    const incompatible = await join({ version: VERSION - 1 });
    assert.deepEqual(incompatible.message, { type: 'rejected', reason: 'incompatible-build' });

    const host = await join({ claim: session.hostClaim });
    const guest = await join();
    assert.deepEqual(host.frame.discoveredRoomIds, [sector1]);
    assert.deepEqual(guest.frame.discoveredRoomIds, [sector1]);

    const { game } = simulation;
    const pilot = game.players.find(player => player.id === -guest.message.id);
    const step = () => simulation.step(dt, new Map());
    flyThrough(game, pilot, hallway, step);
    flyThrough(game, pilot, sector2, step);

    const hostFrame = simulation.snapshot(host.message.id);
    const guestFrame = simulation.snapshot(guest.message.id);
    assert.deepEqual(hostFrame.discoveredRoomIds, [sector1]);
    assert.deepEqual(guestFrame.discoveredRoomIds, [sector1, hallway, sector2]);
    assert.ok(hostFrame.players.every(player => !Object.hasOwn(player, 'discoveredRoomIds')));
    for (const [frame, roomId] of [[hostFrame, sector1], [guestFrame, sector2]]) {
        const view = new Game(null, { headless: true });
        startAdventureView(view);
        const compact = JSON.parse(JSON.stringify(packAdventureSnapshot(frame)));
        const owner = applyAdventureView(view, unpackAdventureSnapshot(compact));
        assert.equal(owner.roomId, roomId);
        assert.deepEqual([...owner.discoveredRoomIds], frame.discoveredRoomIds);
    }

    const disconnected = once(guest.socket, 'close');
    guest.socket.close();
    await disconnected;
    const resumed = await join({ resume: guest.message.resume });
    assert.equal(resumed.message.id, guest.message.id);
    assert.equal(resumed.frame.pilot, guest.frame.pilot);
    assert.deepEqual(resumed.frame.discoveredRoomIds, [sector1, hallway, sector2]);
    const fresh = await join();
    assert.deepEqual(fresh.frame.discoveredRoomIds, [sector1]);
});
