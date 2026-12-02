import { describeAdventureView } from './presentation.js';
import { Camera } from '../camera.js';
import { Player } from '../entities/player.js';
import { Game, SECTOR_0_WEAPON_CATALOG, SECTOR_0_UTILITY_CATALOG, SHIP_MODIFICATION_IDS, SHIP_MODIFICATION_PRICE } from '../game.js';

export function createCoopSimulation() {
    const game = new Game(null, { headless: true });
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

    function shopFor(pilot) {
        const area = game.getHumanSector0InteractionArea(pilot);
        if (!area) return null;
        let offers = [];
        if (area.interaction === 'WEAPONS_SHOP') {
            offers = SECTOR_0_WEAPON_CATALOG.flatMap(({ id, label }) => {
                const offer = game.getSector0ShopOffer(pilot, id);
                const purchase = offer.price != null ? [{ label, price: offer.price, action: `weapon:${id}` }] : [];
                if (pilot.ownsWeapon(id) && id !== 'Missile') purchase.push({ label: `Equip ${label}`, action: `select:${id}` });
                return purchase;
            });
            offers.push({ label: 'Equip Base Gun', action: 'select:Ballistic' });
        }
        if (area.interaction === 'UTILITY_SHOP') {
            offers = SECTOR_0_UTILITY_CATALOG.filter(({ id }) => !pilot.ownsUtility(id))
                .map(({ id, price }) => ({ label: id, price, action: `utility:${id}` }));
        }
        if (area.interaction === 'SHIP_MODIFICATION') {
            offers = SHIP_MODIFICATION_IDS.filter(id => game.canPurchaseShipModification(pilot, id))
                .map(id => ({ label: id, price: SHIP_MODIFICATION_PRICE, action: `modify:${id}` }));
        }
        if (area.interaction === 'SPACE_BAR') {
            offers = [{ label: 'Buy a Round', price: game.getSpaceBarRoundOffer(pilot).price, action: 'round' }];
        }
        return { name: area.name, offers };
    }

    return {
        game,
        admit(id) {
            const pilot = new Player(0, 0, -id);
            pilot.name = `PILOT ${id}`;
            game.configurePlayerShields(pilot);
            game.coopPilots.add(pilot);
            activePilots.set(id, pilot);
            if (activePilots.size === 1 && game.players.length === 0) {
                game.gameState = 'EXPERIMENTAL';
                game.players.push(pilot);
                game.initializeExperimentalWorldState();
            } else {
                const room = game.experimentalRooms[0];
                pilot.roomId = room.id;
                pilot.experimentalLastCombatRoomId = room.id;
                pilot.x = (room.bounds.left + room.bounds.right) / 2;
                pilot.y = (room.bounds.top + room.bounds.bottom) / 2;
                game.players.push(pilot);
                game.indexExperimentalEntity('players', pilot);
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
        expire(id) {
            const pilot = activePilots.get(id);
            if (!pilot) return;
            game.clearAimLocksForTarget(pilot);
            game.unindexExperimentalEntity('players', pilot);
            game.players.splice(game.players.indexOf(pilot), 1);
            activePilots.delete(id);
            game.coopCameras.delete(pilot);
        },
        snapshot(id) {
            return {
                pilot: entityId(activePilots.get(id)),
                shop: shopFor(activePilots.get(id)),
                ...describeAdventureView(game, entityId),
                events: [...events]
            };
        }
    };
}
