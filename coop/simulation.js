import { describeAdventureView } from './presentation.js';
import { Camera } from '../camera.js';
import { Player } from '../entities/player.js';
import { Game, GAME_MODE } from '../game.js';

export function createCoopSimulation({ now } = {}) {
    const game = new Game(null, { headless: true, now });
    game.coopPilots = new WeakSet();
    game.coopCameras = new Map();
    const activePilots = new Map();
    const entityIds = new WeakMap();
    let nextEntityId = 0;

    function entityId(entity) {
        if (!entity) return null;
        if (!entityIds.has(entity)) entityIds.set(entity, ++nextEntityId);
        return entityIds.get(entity);
    }

    const events = [];
    let eventSequence = 0;
    game.onCoopPresentationEvent = event => {
        events.push({ ...event, sequence: ++eventSequence });
        if (events.length > 96) events.shift();
    };

    return {
        game,
        admit(id) {
            const pilot = new Player(0, 0, -id);
            pilot.name = `PILOT ${id}`;
            game.configurePlayerShields(pilot);
            game.coopPilots.add(pilot);
            activePilots.set(id, pilot);
            if (game.gameState !== GAME_MODE.EXPERIMENTAL) {
                game.gameState = GAME_MODE.EXPERIMENTAL;
                game.players.push(pilot);
                game.initializeExperimentalWorldState();
            } else {
                const room = game.experimentalRooms[0];
                pilot.roomId = room.id;
                pilot.x = (room.bounds.left + room.bounds.right) / 2;
                pilot.y = (room.bounds.top + room.bounds.bottom) / 2;
                game.players.push(pilot);
                game.indexExperimentalEntity('players', pilot);
                game.recordExperimentalRoomDiscovery(pilot);
            }
            const camera = new Camera();
            camera.useDirectWorld();
            camera.follow(pilot);
            game.coopCameras.set(pilot, camera);
        },
        step(dt, inputs) {
            game.coopInputs = inputs;
            game.update(dt);
            for (const [pilot, camera] of game.coopCameras) camera.follow(pilot);
        },
        clearPilotInput(id) {
            const pilot = activePilots.get(id);
            if (!pilot) return;
            game.coopInputs?.delete(id);
            pilot.resetAimLockInput();
            pilot.isThrusting = false;
            game.updateHeldUtilityIntents(pilot, null, {});
        },
        maintainWorld() {
            game.reconcileExperimentalWorldRespawns();
        },
        expire(id) {
            const pilot = activePilots.get(id);
            if (!pilot) return;
            game.clearAimLocksForTarget(pilot);
            game.unindexExperimentalEntity('players', pilot);
            game.players.splice(game.players.indexOf(pilot), 1);
            activePilots.delete(id);
            game.coopCameras.delete(pilot);
            game.clearNonhostileOrdinaryNPCTargets();
        },
        snapshot(id, afterEvent = 0) {
            const pilot = activePilots.get(id);
            const areaIds = game.getExperimentalPilotAreaIds(pilot);
            return {
                pilot: entityId(pilot),
                unlockedShortcutIds: [...(pilot?.unlockedShortcutIds || [])],
                discoveredRoomIds: [...(pilot?.discoveredRoomIds || [])],
                shopAvailable: game.canUseAdventureShop(pilot),
                ...describeAdventureView(game, areaIds, entityId),
                events: events.filter(event => event.sequence > afterEvent && (areaIds.has(event.roomId)
                    || event.pilot === pilot?.id || (event.combat && event.attacker === pilot?.id))),
                eventCursor: eventSequence
            };
        }
    };
}
