import assert from 'node:assert/strict';
import test from 'node:test';
import { createCoopSimulation } from '../coop/simulation.js';
import { Asteroid } from '../entities/asteroid.js';
import { Player } from '../entities/player.js';
import { Projectile } from '../entities/projectile.js';
import { Spraak } from '../entities/spraak.js';
import { chooseOrdinaryNPCColor, Game, GAME_MODE, MISSILE_DAMAGE, ORDINARY_NPC_RESPAWN_MS, PLAYER_COLORS } from '../game.js';

const [cyan, magenta, yellow] = PLAYER_COLORS;
const roomId = 'experimental-room-2';

function combatFixture() {
    const game = new Game(null, { headless: true });
    game.gameState = GAME_MODE.EXPERIMENTAL;
    game.initializeExperimentalRooms();
    const { bounds } = game.getExperimentalRoom(roomId);
    const x = (bounds.left + bounds.right) / 2;
    const y = (bounds.top + bounds.bottom) / 2;
    const pilot = new Player(x, y, 1, cyan);
    const friendly = new Player(x + 100, y, 3, cyan);
    const enemy = new Player(x + 240, y, 4, yellow);
    const rival = new Player(x + 480, y + 500, 5, magenta);
    for (const npc of [friendly, enemy, rival]) {
        npc.isNPC = true;
        npc.isOrdinaryExperimentalNPC = true;
        npc.aggressionLevel = 3;
    }
    game.players.push(pilot, friendly, enemy, rival);
    for (const ship of game.players) {
        Object.assign(ship, { roomId, spawnImmunityTimer: 0 });
        ship.configureShields(3, 6);
        game.indexExperimentalEntity('players', ship);
    }
    return { game, pilot, friendly, enemy, rival };
}

function ownedProjectile(game, owner, position, flags = {}) {
    return game.addProjectile(Object.assign(new Projectile(position.x, position.y, 0, 0), {
        owner, roomId: position.roomId, ...flags
    }));
}

test('a single color roll selects a distinct represented color 5% of the time', () => {
    const represented = [cyan, cyan, magenta];
    const expected = [[0, cyan], [0.025, magenta], [0.04999, magenta], [0.05, yellow], [0.99, PLAYER_COLORS.at(-1)]];
    for (const [roll, color] of expected) {
        let rolls = 0;
        assert.equal(chooseOrdinaryNPCColor(represented, () => {
            rolls++;
            return roll;
        }), color);
        assert.equal(rolls, 1);
    }
    for (const humanColor of PLAYER_COLORS) {
        assert.equal(chooseOrdinaryNPCColor(humanColor, () => 0.04999), humanColor);
        assert.notEqual(chooseOrdinaryNPCColor(humanColor, () => 0.05), humanColor);
        assert.notEqual(chooseOrdinaryNPCColor(humanColor, () => 0.999999), humanColor);
    }
    assert.equal(chooseOrdinaryNPCColor([], () => 0), cyan);
    assert.equal(chooseOrdinaryNPCColor([], () => 0.75), PLAYER_COLORS[6]);
    assert.equal(chooseOrdinaryNPCColor(PLAYER_COLORS, () => 0.75), PLAYER_COLORS[6]);
});

test('ordinary replacements use the same color policy and a friendly ship occupies its population slot', t => {
    const random = t.mock.method(Math, 'random', () => 0.75);
    let now = 0;
    const game = new Game(null, { headless: true, now: () => now });
    game.startExperimentalMode();
    const human = game.getHumanPlayer();
    const ordinaryShips = () => game.getExperimentalAreaEntities(roomId, 'players')
        .filter(ship => game.isLivingOrdinaryExperimentalRoomEnemy(ship, roomId));
    const original = ordinaryShips();
    assert.equal(original.length, 3);
    assert.ok(original.every(ship => ship.color !== human.color));
    assert.ok(game.players.filter(ship => ship.isSector9BBGEncounterNPC).every(ship => ship.color !== human.color));

    const [victim] = original;
    victim.spawnImmunityTimer = 0;
    game.resolvePlayerDamage(victim, victim.currentHP + victim.shieldCharges);
    assert.equal(ordinaryShips().length, 2);
    now += ORDINARY_NPC_RESPAWN_MS;
    random.mock.mockImplementation(() => 0.01);
    game.reconcileExperimentalWorldRespawns();
    const roster = ordinaryShips();
    assert.equal(roster.length, 3);
    assert.equal(roster.find(ship => !original.includes(ship)).color, human.color);
    assert.equal(game.spawnOrdinaryExperimentalRoomNPCs(roomId, 1), 0);
    assert.notEqual(game.spawnExperimentalPlayerSpecter(human)[0].color, human.color);
});

test('NPC targeting, pointer and controller locks, missiles, and Beam Hook agree on faction eligibility', () => {
    const { game, pilot, friendly, enemy } = combatFixture();
    enemy.x = friendly.x + 500;
    assert.equal(game.findAimLockTargetAt(pilot, friendly.x, friendly.y, { camera: { zoom: 1 } }), null);
    assert.equal(game.findControllerAimLockTarget(pilot, { x: 1, y: 0 }), enemy);
    assert.equal(game.isValidAimLockTarget(friendly, pilot), false);

    const friendlyMissile = ownedProjectile(game, friendly, friendly, { isMissile: true });
    assert.equal(game.isValidAimLockTarget(pilot, friendlyMissile), false);
    friendlyMissile.owner = enemy;
    assert.equal(game.isValidAimLockTarget(pilot, friendlyMissile), true);

    pilot.purchaseUtility('Beam Hook');
    pilot.beginAimLock(friendly);
    game.updateHeldUtilityIntents(pilot, null, { hook: true });
    assert.equal(pilot.lockedAimTarget, null);
    assert.equal(pilot.beamHookTarget, null);
    pilot.beginAimLock(enemy);
    game.updateHeldUtilityIntents(pilot, null, { hook: true });
    assert.equal(pilot.beamHookTarget, enemy);

    const updateFriendly = () => friendly.update(1 / 60, {
        others: game.players, worldRules: { usesRooms: true, wrap: false },
        isNPCTargetCandidate: candidate => game.isHostileTarget(friendly, candidate)
    });
    friendly.npcTarget = pilot;
    friendly.npcThinkTimer = 1;
    updateFriendly();
    assert.equal(friendly.npcTarget, null);
    assert.equal(friendly.shouldFire, false);
    friendly.npcThinkTimer = 0;
    updateFriendly();
    assert.equal(friendly.npcTarget, enemy);
    enemy.color = friendly.color;
    assert.equal(game.isHostileTarget(friendly, enemy), false);
    updateFriendly();
    assert.equal(friendly.npcTarget, null);
});

test('ordinary targeting, locks and direct damage follow the pilot’s faction in both directions', () => {
    const { game, pilot, friendly, enemy, rival } = combatFixture();
    const secondAlly = Object.assign(new Player(friendly.x, friendly.y + 100, 6, cyan), {
        roomId, isNPC: true, isOrdinaryExperimentalNPC: true, spawnImmunityTimer: 0
    });
    game.players.push(secondAlly);
    game.indexExperimentalEntity('players', secondAlly);
    const pairs = [
        [enemy, rival, false], [pilot, friendly, false], [friendly, secondAlly, false],
        [enemy, pilot, true], [rival, pilot, true], [friendly, enemy, true], [friendly, rival, true]
    ];
    for (const [first, second, hostile] of pairs) {
        for (const [attacker, target] of [[first, second], [second, first]]) {
            const context = `${attacker.id} → ${target.id}`;
            assert.equal(game.isHostileTarget(attacker, target), hostile, context);
            assert.equal(game.isValidAimLockTarget(attacker, target), hostile, context);
            if (attacker.isNPC) {
                attacker.npcTarget = target;
                assert.equal(game.isValidNPCTacticalLockTarget(attacker, target), hostile, context);
            }
            const missile = ownedProjectile(game, { owner: target }, target, { isMissile: true });
            assert.equal(game.isValidAimLockTarget(attacker, missile), hostile, context);
            game.removeProjectile(missile);
            assert.equal(game.canDamagePlayerTarget(target, { owner: { owner: attacker } }), hostile, context);
            target.restoreShieldCharges(3);
            assert.equal(game.resolvePlayerDamage(target, 1, attacker).shieldsConsumed, Number(hostile), context);
        }
    }
});

test('NPCs clear ineligible targets and locks, and in-flight shots use eligible targets', t => {
    t.mock.method(Math, 'random', () => 0);
    const { game, pilot, friendly, enemy, rival } = combatFixture();
    friendly.x = pilot.x + 850;
    friendly.npcThinkTimer = 10;
    enemy.x = pilot.x + 300;
    rival.x = enemy.x + 175;
    rival.y = enemy.y + 150;
    const fire = t.mock.method(game, 'handleFire');
    const scenarios = [[enemy, rival, pilot], [rival, enemy, friendly]].map(([owner, stale, eligible]) => {
        Object.assign(owner, { npcTarget: stale, npcThinkTimer: 10, npcTacticalLockTimer: 2 });
        owner.beginAimLock(stale);
        const bullet = ownedProjectile(game, owner, owner, { isBallistic: true, vx: 120 });
        const missile = ownedProjectile(game, owner, { x: owner.x, y: owner.y - 80, roomId }, {
            isMissile: true, vx: 120, missileTarget: stale
        });
        return { owner, eligible, bullet, missile };
    });

    game.update(1 / 60);
    assert.equal(fire.mock.callCount(), 0);
    for (const { owner, eligible, bullet, missile } of scenarios) {
        assert.equal(owner.npcTarget, null);
        assert.equal(owner.lockedAimTarget, null);
        assert.deepEqual([bullet.vx, bullet.vy], [120, 0]);
        assert.equal(missile.missileTarget, eligible);
        owner.npcThinkTimer = 0;
        owner.npcTacticalLockCheckTimer = 0;
    }

    game.update(1 / 60);
    for (const { owner, eligible, bullet } of scenarios) {
        assert.equal(owner.npcTarget, eligible);
        assert.equal(owner.lockedAimTarget, eligible);
        assert.notEqual(bullet.vy, 0);
    }
    assert.deepEqual(fire.mock.calls.map(call => call.arguments[0]), [enemy.id, rival.id]);
});

test('nested nonhostile damage leaves shields, hull, rewards and feedback intact in both directions', () => {
    const { game, pilot, friendly, enemy, rival } = combatFixture();
    const damageEvents = [];
    game.onCoopPresentationEvent = event => damageEvents.push(event);
    for (const [owner, target] of [[pilot, friendly], [friendly, pilot], [enemy, rival], [rival, enemy]]) {
        const health = [target.shieldCharges, target.currentHP];
        const progression = [owner.totalXP, owner.scrap, owner.totalCapsulesGained, owner.score];
        const source = { owner: { owner }, isUtilityEventHorizon: true };
        assert.deepEqual(game.resolvePlayerDamage(target, 100, source), { shieldsConsumed: 0, hpLost: 0, died: false });
        assert.deepEqual([target.shieldCharges, target.currentHP], health);
        target.currentHP = 0;
        game.confirmPlayerDeath(target, source);
        target.currentHP = health[1];
        assert.deepEqual([owner.totalXP, owner.scrap, owner.totalCapsulesGained, owner.score], progression);
        assert.ok(game.players.includes(target));
        assert.equal(target.isDead, false);
    }
    assert.deepEqual(damageEvents, []);
    const asteroid = new Asteroid(100, 100, 'medium');
    assert.equal(game.resolvePlayerDamage(friendly, 1, asteroid).shieldsConsumed, 1);
    assert.equal(game.resolvePlayerDamage(pilot, 1, asteroid).shieldsConsumed, 1);
    assert.equal(game.resolvePlayerDamage(enemy, 1).shieldsConsumed, 1);
    assert.equal(game.resolvePlayerDamage(rival, 1, asteroid).shieldsConsumed, 1);
});

test('damage resolution preserves faction and kill credit independently of the attacker’s live targeting', () => {
    const { game, friendly, enemy, rival } = combatFixture();
    const progression = friendly.totalXP;
    const reward = game.getNPCXPReward(enemy);
    game.unindexExperimentalEntity('players', friendly);
    friendly.roomId = 'experimental-room-1';
    game.indexExperimentalEntity('players', friendly);
    assert.equal(game.isHostileTarget(friendly, enemy), false);
    assert.equal(game.resolvePlayerDamage(enemy, enemy.shieldCharges + enemy.currentHP, friendly).died, true);
    assert.equal(game.players.includes(enemy), false);
    assert.equal(friendly.totalXP, progression + reward);
    assert.equal(game.getExperimentalEncounterState(roomId).respawnDeadlines.length, 1);

    assert.equal(game.resolvePlayerDamage(rival, 1, { owner: { owner: enemy } }).shieldsConsumed, 0);
});

test('Black Hole keeps its existing collision behavior around a matching-color ship', () => {
    const { game, pilot, friendly } = combatFixture();
    pilot.purchaseUtility('1/100 Black Hole');
    assert.equal(game.fireUtilityBlackHole(pilot), true);
    const [eventHorizon] = game.projectiles;
    eventHorizon.x = friendly.x;
    eventHorizon.y = friendly.y;
    game.checkCollisions();
    assert.equal(game.projectiles[0], eventHorizon);
    assert.deepEqual([friendly.shieldCharges, friendly.currentHP], [3, friendly.maxHP]);
});

test('gun, laser, orb and missile shots pass nonhostile ships and damage eligible ships', () => {
    for (const category of ['isBallistic', 'isLaser', 'isOrb', 'isMissile', 'isSkinnyMissile']) {
        for (const ownerName of ['pilot', 'enemy', 'rival']) {
            const { game, pilot, friendly, enemy, rival } = combatFixture();
            const [owner, skipped, target] = {
                pilot: [pilot, friendly, enemy], enemy: [enemy, rival, friendly], rival: [rival, enemy, pilot]
            }[ownerName];
            if (owner === rival) friendly.y += 100;
            const context = `${category}, ${ownerName}`;
            const areaDamage = category === 'isOrb' || category === 'isMissile' || category === 'isSkinnyMissile';
            const source = owner === rival ? { owner: { owner } } : owner;
            const shot = ownedProjectile(game, source, skipped, { [category]: true, aoeRadius: areaDamage ? 300 : 0 });
            const skippedHealth = skipped.currentHP + skipped.shieldCharges;
            const targetHealth = target.currentHP + target.shieldCharges;
            game.checkCollisions();
            assert.equal(game.projectiles[0], shot, context);
            assert.equal(Boolean(shot.hasDetonated), false, context);
            assert.equal(skipped.currentHP + skipped.shieldCharges, skippedHealth, context);
            Object.assign(shot, { previousX: shot.x, previousY: shot.y, x: target.x, y: target.y });
            game.checkCollisions();
            assert.ok(target.currentHP + target.shieldCharges < targetHealth, context);
            assert.equal(skipped.currentHP + skipped.shieldCharges, skippedHealth, context);
        }
    }
});

test('nonhostile ordinary NPC projectiles pass each other and can intercept allied NPC fire', () => {
    const { game, pilot, friendly, enemy, rival } = combatFixture();
    const position = { x: pilot.x + 1200, y: pilot.y, roomId };
    const missile = ownedProjectile(game, enemy, position, { isMissile: true });
    const gunshot = ownedProjectile(game, rival, position, { isBallistic: true });
    game.checkCollisions();
    assert.deepEqual(game.projectiles, [missile, gunshot]);

    const alliedShot = ownedProjectile(game, friendly, position, { isBallistic: true });
    game.checkCollisions();
    assert.equal(alliedShot.isRemoved, true);
    assert.equal(missile.hasDetonated, true);
    assert.deepEqual(game.projectiles, [gunshot]);
});

test('chained missile damage retains the chained owner for faction eligibility', () => {
    const { game, pilot, friendly, enemy } = combatFixture();
    const missile = ownedProjectile(game, pilot, friendly, { isMissile: true, aoeRadius: 200 });
    const chained = ownedProjectile(game, enemy, friendly, { isMissile: true, aoeRadius: 200 });
    game.detonateMissile(missile);
    assert.equal(chained.hasDetonated, true);
    assert.equal(friendly.shieldCharges, 3 - MISSILE_DAMAGE);
    assert.equal(friendly.currentHP, friendly.maxHP);
});

test('nonhostile NPC missile blasts chain into an allied NPC’s missile with its own eligibility', () => {
    for (const category of ['isMissile', 'isSkinnyMissile']) {
        const { game, friendly, enemy, rival } = combatFixture();
        const missile = ownedProjectile(game, rival, enemy, { isMissile: true, aoeRadius: 200 });
        const chained = ownedProjectile(game, friendly, enemy, { [category]: true, aoeRadius: 200 });
        game.detonateMissile(missile);
        assert.equal(chained.hasDetonated, true);
        assert.equal(enemy.shieldCharges, 3 - (category === 'isMissile' ? MISSILE_DAMAGE : chained.damage));
        assert.equal(enemy.currentHP, enemy.maxHP);
        assert.equal(friendly.shieldCharges, 3 - MISSILE_DAMAGE);
    }
});

test('BBG defenders, recovery Specters and Spraaks receive no human faction protection', () => {
    const { game, pilot, friendly } = combatFixture();
    const bbg = Object.assign(new Player(450, 100, 5, cyan), { isNPC: true, isSector9BBGEncounterNPC: true });
    const specter = Object.assign(new Player(500, 100, 6, cyan), {
        isNPC: true, isOrdinaryExperimentalNPC: true, isExperimentalFleeingNPC: true
    });
    specter.configureSpecterLifetime(() => 0.5);
    const spraak = Object.assign(new Spraak(600, 100, 2), { color: cyan });
    for (const special of [bbg, specter, spraak]) {
        special.roomId = roomId;
        special.spawnImmunityTimer = 0;
        game.players.push(special);
        game.indexExperimentalEntity('players', special);
        assert.equal(game.isOrdinaryExperimentalShip(special), false);
        assert.equal(game.isValidAimLockTarget(pilot, special), true);
        assert.equal(game.canDamagePlayerTarget(pilot, special), true);
        assert.equal(game.canDamagePlayerTarget(special, pilot), true);
    }
    assert.equal(game.isHostileTarget(bbg, pilot), true);
    assert.equal(game.isHostileTarget(bbg, friendly), false);
    assert.equal(game.canDamagePlayerTarget(bbg, friendly), false);
    assert.equal(game.isHostileTarget(friendly, specter), false);
});

test('one co-op NPC can oppose one pilot, spare another, and keep its color through admission and expiry', t => {
    t.mock.method(Math, 'random', () => 0.75);
    const simulation = createCoopSimulation();
    const { game } = simulation;
    simulation.admit(1);
    const ordinary = game.getExperimentalAreaEntities(roomId, 'players').filter(ship => game.isOrdinaryExperimentalShip(ship));
    const colors = ordinary.map(ship => ship.color);
    const [npc] = ordinary;
    npc.spawnImmunityTimer = 0;
    simulation.admit(2);
    const [first, second] = game.players.filter(ship => !ship.isNPC);
    assert.deepEqual(ordinary.map(ship => ship.color), colors);
    for (const [pilot, color, offset] of [[first, npc.color, 200], [second, magenta, 400]]) {
        game.unindexExperimentalEntity('players', pilot);
        Object.assign(pilot, { roomId, color, x: npc.x + offset, y: npc.y, spawnImmunityTimer: 0 });
        game.indexExperimentalEntity('players', pilot);
    }
    assert.equal(game.isHostileTarget(npc, first), false);
    assert.equal(game.isValidAimLockTarget(npc, second), true);
    assert.equal(game.isValidAimLockTarget(first, npc), false);
    assert.equal(game.isValidAimLockTarget(second, npc), true);
    assert.equal(game.canDamagePlayerTarget(first, second), false);
    assert.equal(game.resolvePlayerDamage(first, 1, npc).shieldsConsumed, 0);
    assert.equal(game.resolvePlayerDamage(npc, 1, first).shieldsConsumed, 0);
    assert.equal(game.resolvePlayerDamage(second, 1, npc).shieldsConsumed, 1);
    assert.equal(game.resolvePlayerDamage(npc, 1, second).shieldsConsumed, 1);

    const missile = ownedProjectile(game, npc, npc, { isMissile: true, vx: 100 });
    simulation.step(1 / 60, new Map());
    assert.equal(missile.missileTarget, second);
    simulation.expire(1);
    assert.equal(game.resolvePlayerDamage(npc, 1, { owner: first }).shieldsConsumed, 0);
    simulation.admit(3);
    assert.deepEqual(ordinary.map(ship => ship.color), colors);
});

test('a missile lock that becomes friendly after ship updates cannot steer the pilot’s shots', t => {
    t.mock.method(Math, 'random', () => 0.75);
    const simulation = createCoopSimulation();
    simulation.admit(1);
    const { game } = simulation;
    const pilot = game.getHumanPlayer();
    const npc = Object.assign(new Player(pilot.x + 800, pilot.y, 100, magenta), {
        isNPC: true, isOrdinaryExperimentalNPC: true, roomId: pilot.roomId, aggressionLevel: 3
    });
    game.players.push(npc);
    game.indexExperimentalEntity('players', npc);
    const enemyMissile = ownedProjectile(game, npc, { x: npc.x, y: npc.y + 200, roomId: npc.roomId }, {
        isMissile: true, vx: 100
    });
    const bullet = ownedProjectile(game, pilot, pilot, { isBallistic: true, vx: 100 });
    assert.equal(game.isValidAimLockTarget(pilot, enemyMissile), true);
    pilot.beginAimLock(enemyMissile);
    t.mock.method(game, 'resolveExperimentalEntityWalls', bodies => {
        assert.equal(pilot.lockedAimTarget, enemyMissile);
        pilot.color = npc.color;
        return Game.prototype.resolveExperimentalEntityWalls.call(game, bodies);
    });
    simulation.step(1 / 60, new Map([[1, { aim: 0, distance: 0 }]]));
    assert.equal(pilot.lockedAimTarget, null);
    assert.deepEqual([bullet.vx, bullet.vy], [100, 0]);
});
