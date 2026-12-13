import { Player } from '../entities/player.js';
import { Projectile } from '../entities/projectile.js';
import { Asteroid } from '../entities/asteroid.js';
import { Satellite, SpaceDebris } from '../entities/hazards.js';
import { Spraak, SPRAAK_ENTITY_TYPE } from '../entities/spraak.js';
import { DEFAULT_GAMEPLAY_ZOOM } from '../camera.js';
import { drawExplosionEffect, drawFloatingTextEffect } from '../ui/adventure_effects.js';
import { normalizeExperimentalRoomIds } from '../world/experimental_rooms.js';

const shipFields = [
    'name', 'entityType', 'vx', 'vy', 'currentHP', 'maxHP', 'shieldCharges', 'maxShieldCharges',
    'presentationWarp', 'shieldLossPulseTimer', 'hullLossPulseTimer', 'spawnImmunityTimer',
    'specterAge', 'specterLifeSpan', 'highTide', 'level', 'state', 'deaths'
];
const shipFlags = [
    'isNPC', 'isDead', 'isEliminated', 'hasForcefield', 'isSpecter', 'isExperimentalFleeingNPC',
    'isMartian', 'isCyborg', 'isDimensionX', 'isEventHorizon', 'scrapMagnetActive', 'isSector9BBGEncounterNPC'
];
const pilotFields = [
    'shieldRechargeDelay', 'respawnTimer', 'activeGun', 'equippedPrimaryGun', 'weaponStreamCounts',
    'projectileUpgradeCount', 'speedUpgradeCount', 'shieldRechargeUpgradeCount',
    'clipRounds', 'clipReloadTimer', 'missileLevel', 'missileAmmo', 'missileReloadTimer',
    'totalXP', 'pendingLevelUps', 'powerUpCapsules', 'scrap',
    'purchasedUtilities', 'weaponPurchaseTiers', 'shipUpgrades',
    'boostTimer', 'boostCooldownTimer', 'emergencyBrakeActive', 'phaseShifterTimer',
    'phaseShifterCooldownTimer', 'blackHoleCooldownTimer'
];
const searchingPhase = phase => phase === 'SEARCHING' ? phase : undefined;

const projectileFlags = [
    'hasDetonated', 'isUtilityEventHorizon', 'isTentacle', 'isOrbital',
    'isSkinnyMissile', 'isMissile', 'isDecoy', 'isLaser', 'isGhost'
];

export function describeAdventureView(game, areaIds, entityId) {
    const base = entity => ({
        id: entityId(entity), roomId: entity.roomId, x: entity.x, y: entity.y,
        rotation: entity.rotation, radius: entity.radius, color: entity.color
    });
    const fields = (entity, keys) => Object.fromEntries(keys.map(key => [key, entity[key]]));
    const flags = (entity, keys) => Object.fromEntries(keys.filter(key => entity[key]).map(key => [key, true]));
    const players = game.getExperimentalEntitiesInAreas('players', areaIds);
    const projectiles = game.getExperimentalEntitiesInAreas('projectiles', areaIds).filter(p => !p.isRemoved);
    const asteroids = game.getExperimentalEntitiesInAreas('asteroids', areaIds);
    const hazards = game.getExperimentalEntitiesInAreas('hazards', areaIds);
    const visible = new Set([...players, ...projectiles, ...asteroids, ...hazards]);
    const references = new Map();
    const reference = entity => {
        if (!entity) return null;
        const id = entityId(entity);
        if (!visible.has(entity) && !references.has(id)) {
            references.set(id, { ...base(entity), ...flags(entity, ['isDead', 'isEliminated', 'isDimensionX']) });
        }
        return id;
    };
    return {
        areaIds: [...areaIds],
        players: players.map(player => ({
            ...base(player), ...fields(player, shipFields), ...flags(player, shipFlags),
            ...(player.isNPC ? null : {
                pilot: -player.id, ...fields(player, pilotFields), ...flags(player, ['beamHookActive']),
                mouseAimLockPhase: searchingPhase(player.mouseAimLockPhase),
                controllerAimLockPhase: searchingPhase(player.controllerAimLockPhase)
            }),
            target: reference(player.lockedAimTarget) ?? undefined,
            hook: reference(player.beamHookTarget) ?? undefined,
            ghosts: player.ghosts?.length ? player.ghosts.map(({ x, y, rotation }) => ({ x, y, rotation })) : undefined
        })),
        projectiles: projectiles.map(p => ({
            ...base(p), ...flags(p, projectileFlags), owner: reference(p.owner),
            lifeSpan: p.lifeSpan,
            tentacleLength: p.isTentacle ? p.tentacleLength : undefined,
            orbitalAngle: p.isOrbital ? p.orbitalAngle : undefined
        })),
        asteroids: asteroids.map(base),
        hazards: hazards.map(hazard => ({
            ...base(hazard), ...fields(hazard, ['age', 'lifeSpan', 'isDebris', 'isSatellite', 'isDestroyed'])
        })),
        vfx: game.getExperimentalEntitiesInAreas('vfx', areaIds)
            .map(effect => ({ ...base(effect), text: effect.text, life: effect.life })),
        references: [...references.values()]
    };
}

export function startAdventureView(game) {
    game.gameState = 'EXPERIMENTAL';
    game.coopViewActive = true;
    game.initializeExperimentalRooms();
    game.experimentalCameraState = { previousZoom: game.camera.zoom };
    game.camera.zoom = DEFAULT_GAMEPLAY_ZOOM;
    game.camera.useDirectWorld();
    game.beginGameplayMusic();
}

export function applyAdventureView(game, frame) {
    const previous = game.players[0];
    game.coopShopAvailable = Boolean(frame.shopAvailable);
    game.coopRelevantAreaIds = new Set(frame.areaIds);
    const entities = new Map(frame.references.map(record => [record.id, record]));
    const hydrate = (record, prototype) => {
        const entity = Object.assign(Object.create(prototype), record);
        entities.set(record.id, entity);
        return entity;
    };
    const players = frame.players.map(record => hydrate(record,
        record.entityType === SPRAAK_ENTITY_TYPE ? Spraak.prototype : Player.prototype));
    const pilot = entities.get(frame.pilot);
    if (!pilot) return;
    pilot.unlockedShortcutIds = new Set(frame.unlockedShortcutIds);
    pilot.discoveredRoomIds = new Set(normalizeExperimentalRoomIds(frame.discoveredRoomIds));
    game.players = [pilot, ...players.filter(player => player !== pilot)];
    game.projectiles = frame.projectiles.map(record => hydrate(record, Projectile.prototype));
    game.asteroids = frame.asteroids.map(record => hydrate(record, Asteroid.prototype));
    game.hazards = frame.hazards.map(record => hydrate(record,
        record.isDebris ? SpaceDebris.prototype : Satellite.prototype));
    game.vfx = frame.vfx.map(record => ({
        ...record, draw: record.text ? drawFloatingTextEffect : drawExplosionEffect
    }));
    for (const player of players) {
        player.ghosts ??= [];
        player.lockedAimTarget = entities.get(player.target) || null;
        player.beamHookTarget = entities.get(player.hook) || null;
    }
    for (const projectile of game.projectiles) projectile.owner = entities.get(projectile.owner);
    for (const index of game.experimentalAreaIndexes.values()) {
        for (const entities of Object.values(index)) entities.clear();
    }
    for (const kind of ['players', 'projectiles', 'asteroids', 'hazards', 'vfx']) {
        for (const entity of game[kind]) game.indexExperimentalEntity(kind, entity);
    }
    game.camera.follow(pilot);
    if (!previous || previous.roomId !== pilot.roomId || (previous.isDead && !pilot.isDead)) {
        const area = game.experimentalRooms.find(room => room.id === pilot.roomId);
        if (area?.roomNumber === 0) game.showExperimentalHallwayMessage();
        else if (area) game.showExperimentalSectorMessage(area.roomNumber);
    }
    if (previous?.isDead && !pilot.isDead) game.beginGameplayMusic();
    if (pilot.isDead && !previous?.isDead) {
        game.audio.stopGameplayMusic();
        game.experimentalSectorMessage = {
            text: 'Defeated', detail: 'Returning to Sector 1', remaining: pilot.respawnTimer
        };
    }
    return pilot;
}

export function playAdventureEvent(game, event, pilot) {
    const local = event.pilot === -pilot.pilot;
    if (event.type === 'shortcut') {
        if (local) game.showExperimentalObjectiveMessage(event.message);
        return;
    }
    if (event.type === 'bbg-defeated') {
        if (pilot.roomId === event.roomId) game.showExperimentalObjectiveMessage(event.message);
        return;
    }
    if (event.type === 'death') {
        if (local) {
            game.audio.play('death');
            if (game.experimentalSectorMessage?.detail === 'Returning to Sector 1') {
                game.experimentalSectorMessage.text = event.cause;
            }
        }
        return;
    }
    if (event.type === 'damage' && event.combat && (local || event.attacker === -pilot.pilot)) {
        game.markCombatMusicActive();
    }
    const spatial = name => game.playSpatialEvent(name, event.x, event.y, event.roomId, [game.camera]);
    if (event.type === 'spatial') spatial(event.name);
    if (event.type === 'damage') {
        if (local) {
            if (event.shield) game.audio.play('player_shield_hit');
            if (event.hull) game.audio.play('player_hull_hit');
        } else {
            if (event.shield) spatial(event.npc && event.combat ? 'player_shield_hit' : 'shield_hit');
            if (event.hull && (!event.npc || event.combat)) spatial('player_hull_hit');
        }
    }
}
