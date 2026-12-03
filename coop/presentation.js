import { Player } from '../entities/player.js';
import { Projectile } from '../entities/projectile.js';
import { Asteroid } from '../entities/asteroid.js';
import { Satellite, SpaceDebris } from '../entities/hazards.js';
import { Spraak, SPRAAK_ENTITY_TYPE } from '../entities/spraak.js';
import { DEFAULT_GAMEPLAY_ZOOM } from '../camera.js';
import { drawExplosionEffect, drawFloatingTextEffect } from '../ui/adventure_effects.js';

const playerFields = [
    'name', 'isNPC', 'isDead', 'isEliminated', 'entityType', 'vx', 'vy',
    'currentHP', 'maxHP', 'hasForcefield', 'shieldCharges', 'maxShieldCharges', 'shieldRechargeDelay',
    'presentationWarp', 'shieldLossPulseTimer', 'hullLossPulseTimer', 'spawnImmunityTimer', 'respawnTimer',
    'isSpecter', 'isExperimentalFleeingNPC', 'specterAge', 'specterLifeSpan', 'isMartian', 'isCyborg', 'isDimensionX', 'isEventHorizon',
    'highTide', 'scrapMagnetActive', 'activeGun', 'equippedPrimaryGun', 'weaponStreamCounts',
    'projectileUpgradeCount', 'speedUpgradeCount', 'shieldRechargeUpgradeCount', 'deaths',
    'clipRounds', 'clipReloadTimer', 'missileLevel', 'missileAmmo', 'missileReloadTimer',
    'level', 'totalXP', 'pendingLevelUps', 'powerUpCapsules', 'scrap',
    'purchasedUtilities', 'weaponPurchaseTiers', 'shipUpgrades',
    'boostTimer', 'boostCooldownTimer', 'emergencyBrakeActive', 'phaseShifterTimer',
    'phaseShifterCooldownTimer', 'blackHoleCooldownTimer', 'state'
];

const projectileFields = [
    'isRemoved', 'hasDetonated', 'lifeSpan', 'isUtilityEventHorizon', 'isTentacle', 'tentacleLength',
    'isOrbital', 'orbitalAngle', 'isSkinnyMissile', 'isMissile', 'isDecoy', 'isLaser', 'isGhost'
];

export function describeAdventureView(game, entityId) {
    const base = entity => ({
        id: entityId(entity), roomId: entity.roomId, x: entity.x, y: entity.y,
        rotation: entity.rotation, radius: entity.radius, color: entity.color
    });
    const fields = (entity, keys) => Object.fromEntries(keys.map(key => [key, entity[key]]));
    return {
        players: game.players.map(player => ({
            ...base(player), ...fields(player, playerFields),
            pilot: player.isNPC ? null : -player.id,
            target: entityId(player.lockedAimTarget),
            hook: entityId(player.beamHookTarget),
            ghosts: player.ghosts?.map(({ x, y, rotation }) => ({ x, y, rotation })) || []
        })),
        projectiles: game.projectiles.filter(p => !p.isRemoved).map(p => ({
            ...base(p), ...fields(p, projectileFields), owner: entityId(p.owner)
        })),
        asteroids: game.asteroids.map(base),
        hazards: game.hazards.map(hazard => ({
            ...base(hazard), ...fields(hazard, ['age', 'lifeSpan', 'isDebris', 'isSatellite', 'isDestroyed'])
        })),
        vfx: game.vfx.map(effect => ({ ...base(effect), text: effect.text, life: effect.life })),
        encounterLevel: game.getExperimentalEncounterState('experimental-room-1')?.npcLevel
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
    game.coopShopVisible = Boolean(frame.shop);
    const entities = new Map();
    const hydrate = (record, prototype) => {
        const entity = Object.assign(Object.create(prototype), record);
        entities.set(record.id, entity);
        return entity;
    };
    const players = frame.players.map(record => hydrate(record,
        record.entityType === SPRAAK_ENTITY_TYPE ? Spraak.prototype : Player.prototype));
    const pilot = entities.get(frame.pilot);
    if (!pilot) return;
    game.players = [pilot, ...players.filter(player => player !== pilot)];
    game.projectiles = frame.projectiles.map(record => hydrate(record, Projectile.prototype));
    game.asteroids = frame.asteroids.map(record => hydrate(record, Asteroid.prototype));
    game.hazards = frame.hazards.map(record => hydrate(record,
        record.isDebris ? SpaceDebris.prototype : Satellite.prototype));
    game.vfx = frame.vfx.map(record => ({
        ...record, draw: record.text ? drawFloatingTextEffect : drawExplosionEffect
    }));
    for (const player of players) {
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
    const encounter = game.getExperimentalEncounterState('experimental-room-1');
    if (encounter && frame.encounterLevel) encounter.npcLevel = frame.encounterLevel;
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
