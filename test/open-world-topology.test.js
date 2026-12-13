import assert from 'node:assert/strict';
import test from 'node:test';
import { createCoopSimulation } from '../coop/simulation.js';
import { Asteroid } from '../entities/asteroid.js';
import { Satellite, SpaceDebris } from '../entities/hazards.js';
import { Player } from '../entities/player.js';
import { Projectile } from '../entities/projectile.js';
import { Spraak } from '../entities/spraak.js';
import { EXPERIMENTAL_ROOM_HEIGHT, EXPERIMENTAL_ROOM_WIDTH, Game } from '../game.js';
import { HUD } from '../ui/hud.js';
import { ExperimentalProfileStore, LEGACY_PROFILE_STORAGE_KEY } from '../persistence/experimental_profiles.js';
import {
    createExperimentalOpenWorldAreas, EXPERIMENTAL_COLLISION_CATEGORY
} from '../world/experimental_rooms.js';

const roomId = number => `experimental-room-${number}`;
const corridorId = (from, to) => `experimental-hallway-${from}-${to}`;
const boundsOf = ({ left, top, right, bottom }) => [left, top, right, bottom];
const makeAreas = () => createExperimentalOpenWorldAreas(EXPERIMENTAL_ROOM_WIDTH, EXPERIMENTAL_ROOM_HEIGHT);

function makeGame(areas = makeAreas()) {
    const game = new Game(null, { headless: true });
    game.gameState = 'EXPERIMENTAL';
    game.initializeExperimentalRooms(areas);
    return game;
}

// Coordinates from the active Original Zorka layout at b51cfe2.
const sectorOrigins = [
    [0, 0], [0, 9400], [-13600, 9400], [-13600, 0], [-13600, -9400],
    [0, -9400], [13600, -9400], [13600, 0], [13600, 9400]
];
const normalCorridorBounds = [
    [4080, 5400, 5520, 9400], [-4000, 11380, 0, 12820], [-9520, 5400, -8080, 9400],
    [-9520, -4000, -8080, 0], [-4000, -7420, 0, -5980], [9600, -7420, 13600, -5980],
    [17680, -4000, 19120, 0], [17680, 5400, 19120, 9400]
];
const shortcuts = [
    [4, 'blue', [-4000, 1980, 0, 3420]],
    [6, 'green', [4080, -4000, 5520, 0]],
    [8, 'magenta', [9600, 1980, 13600, 3420]]
];

test('all nine sectors, eleven corridors and twenty-two entrances match the original layout', () => {
    const game = makeGame();
    assert.equal(game.experimentalRooms.length, 20);
    assert.equal(game.experimentalDoors.length, 22);
    for (const [index, [left, top]] of sectorOrigins.entries()) {
        const sector = game.getExperimentalRoom(roomId(index + 1));
        assert.deepEqual(boundsOf(sector.bounds), [left, top, left + 9600, top + 5400], sector.id);
        assert.deepEqual(boundsOf(sector.spawnRegion), [left + 120, top + 120, left + 9480, top + 5280], sector.id);
    }

    function checkCorridor(id, expectedBounds, connectedSectors) {
        const hallway = game.getExperimentalRoom(id);
        assert.deepEqual(boundsOf(hallway.bounds), expectedBounds, id);
        assert.deepEqual(hallway.connectedAreaIds, connectedSectors.map(roomId), id);
        assert.equal(hallway.spawnRegion, null);
        const doors = game.experimentalDoors.filter(door => door.roomIds.includes(id));
        assert.equal(doors.length, 2, id);

        const [left, top, right, bottom] = expectedBounds;
        const verticalCorridor = bottom - top === 4000;
        const expectedCenter = verticalCorridor ? (left + right) / 2 : (top + bottom) / 2;
        const expectedBoundaries = verticalCorridor ? [top, bottom] : [left, right];
        assert.deepEqual(doors.map(door => door.boundaryCoordinate).sort((a, b) => a - b), expectedBoundaries, id);
        for (const door of doors) {
            assert.equal(door.orientation, verticalCorridor ? 'HORIZONTAL' : 'VERTICAL', door.id);
            assert.deepEqual([door.openingMin, door.openingCenter, door.openingMax, door.openingWidth],
                [expectedCenter - 480, expectedCenter, expectedCenter + 480, 960], door.id);
            const normal = verticalCorridor ? 'y' : 'x';
            const along = verticalCorridor ? 'x' : 'y';
            for (const areaId of door.roomIds) {
                const area = game.getExperimentalRoom(areaId);
                assert.ok(area.walls.filter(wall => wall.start[normal] === door.boundaryCoordinate
                    && wall.end[normal] === door.boundaryCoordinate).every(wall =>
                    Math.max(wall.start[along], wall.end[along]) <= door.openingMin
                    || Math.min(wall.start[along], wall.end[along]) >= door.openingMax), door.id);
            }
        }
        return doors;
    }

    for (const [index, bounds] of normalCorridorBounds.entries()) {
        const from = index + 1;
        const doors = checkCorridor(corridorId(from, from + 1), bounds, [from, from + 1]);
        assert.ok(doors.every(door => door.shortcutId === null));
    }
    for (const [destination, color, bounds] of shortcuts) {
        const shortcutId = `sector-1-to-${destination}`;
        const doors = checkCorridor(`experimental-shortcut-hallway-${shortcutId}`, bounds, [1, destination]);
        assert.ok(doors.every(door => door.shortcutId === shortcutId && door.colorName === color));
        assert.equal(doors.find(door => door.roomIds.includes(roomId(1))).shortcutRole, 'LOCKED_SOURCE');
        assert.equal(doors.find(door => door.roomIds.includes(roomId(destination))).shortcutRole, 'UNLOCKING_DESTINATION');
    }
});

test('interior cover, spawn exclusions and wall indexes are built from the restored sector geometry', t => {
    const game = makeGame();
    const sectors = sectorOrigins.map((_, index) => game.getExperimentalRoom(roomId(index + 1)));
    assert.deepEqual(sectors.map(sector => sector.walls.filter(wall => wall.isTwoSided).length),
        [0, 4, 4, 8, 18, 12, 10, 80, 4]);
    assert.deepEqual(sectors.map(sector => sector.spawnExclusionRegions.length), [0, 0, 0, 0, 4, 1, 0, 20, 0]);

    const sector6 = sectors[5];
    assert.deepEqual(boundsOf(sector6.spawnExclusionRegions[0]), [4503, -6997, 5097, -6403]);
    t.mock.method(Math, 'random', () => 0.5);
    const spawn = game.findExperimentalSpawn(25, [], sector6.id);
    assert.ok(spawn.x + 25 < 4503 || spawn.x - 25 > 5097 || spawn.y + 25 < -6997 || spawn.y - 25 > -6403);

    const sector9 = sectors[8];
    const topCover = sector9.walls.find(wall => wall.id === `${sector9.id}-interior-top`);
    assert.deepEqual([topCover.start, topCover.end], [{ x: 17806, y: 9837.5 }, { x: 18994, y: 9837.5 }]);
    const pilot = Object.assign(new Player(18400, 9900, 1), {
        roomId: sector9.id, previousX: 18400, previousY: 9780
    });
    assert.ok(game.getExperimentalCollisionWallCandidates(pilot).includes(topCover));
    assert.equal(game.resolveExperimentalSlide(pilot), true);
    assert.ok(pilot.y < topCover.start.y);
});

function setCrossing(entity, door, from, to, distance = 120) {
    const horizontal = door.orientation === 'HORIZONTAL';
    const normal = horizontal ? 'top' : 'left';
    const direction = Math.sign(to.bounds[normal] - from.bounds[normal]);
    const before = door.boundaryCoordinate - distance * direction;
    const after = door.boundaryCoordinate + distance * direction;
    Object.assign(entity, {
        roomId: from.id,
        previousX: horizontal ? door.openingCenter : before,
        previousY: horizontal ? before : door.openingCenter,
        x: horizontal ? door.openingCenter : after,
        y: horizontal ? after : door.openingCenter,
        vx: horizontal ? 0 : direction * 600,
        vy: horizontal ? direction * 600 : 0
    });
}

test('a fresh pilot crosses every normal entrance both ways with sector encounters present', () => {
    const game = makeGame();
    const pilot = new Player(0, 0, 1);
    game.players.push(pilot);
    assert.equal(pilot.level, 0);
    assert.equal(pilot.totalXP, 0);
    assert.equal(game.experimentalEncounterStates.size, 7);

    for (const door of game.experimentalDoors.filter(door => !door.shortcutId)) {
        const [first, second] = door.roomIds.map(id => game.getExperimentalRoom(id));
        for (const [from, to] of [[first, second], [second, first]]) {
            setCrossing(pilot, door, from, to);
            game.indexExperimentalEntity('players', pilot);
            assert.equal(game.resolveExperimentalSlide(pilot), false, door.id);
            assert.equal(game.resolveExperimentalPlayerRoomMembership(pilot), to.id, door.id);
            assert.equal(game.experimentalAreaIndexes.get(from.id).players.has(pilot), false, door.id);
            assert.equal(game.experimentalAreaIndexes.get(to.id).players.has(pilot), true, door.id);
            game.unindexExperimentalEntity('players', pilot);
        }
    }
    assert.equal(pilot.totalXP, 0);
});

test('normal and opened shortcut entrances retain collision restrictions for ships, projectiles and hazards', () => {
    const game = makeGame();
    const npc = Object.assign(new Player(0, 0, 2), { isNPC: true });
    const projectile = new Projectile(0, 0, 0, 0);
    const blocked = [
        npc, new Spraak(0, 0), projectile, new Satellite(0, 0), new SpaceDebris(0, 0),
        ...['large', 'medium', 'small'].map(size => new Asteroid(0, 0, size)),
        ...['isMissile', 'isLaser', 'isTentacle', 'isOrbital'].map(flag =>
            Object.assign(new Projectile(0, 0, 0, 0), { [flag]: true }))
    ];
    for (const door of game.experimentalDoors) {
        assert.deepEqual(door.allowedCategories, [EXPERIMENTAL_COLLISION_CATEGORY.HUMAN_PLAYER]);
        const [first, second] = door.roomIds.map(id => game.getExperimentalRoom(id));
        for (const [from, to] of [[first, second], [second, first]]) {
            for (const entity of blocked) {
                if (door.shortcutId && entity === npc) npc.unlockedShortcutIds.add(door.shortcutId);
                setCrossing(entity, door, from, to);
                assert.ok(game.getExperimentalCollisionWallCandidates(entity).includes(door.blocker), door.id);
            }
            assert.equal(game.resolveExperimentalSlide(npc), true, door.id);
            assert.equal(game.resolveExperimentalPlayerRoomMembership(npc), from.id, door.id);
            projectile.isRemoved = false;
            assert.equal(game.resolveExperimentalProjectileWall(projectile), true, door.id);
            assert.equal(projectile.isRemoved, true, door.id);
        }
    }
});

test('each shortcut opens independently at its original far-side approach and supports bidirectional flight', () => {
    const game = makeGame();
    const pilot = new Player(0, 0, 1);
    const sector1 = game.getExperimentalRoom(roomId(1));
    game.players.push(pilot);
    assert.equal(game.getExperimentalLockedShortcutDoors().length, 6);
    for (const [number, color] of [[4, '#248cff'], [6, '#25d366'], [8, '#ff2bd6']]) {
        const far = game.getExperimentalRoom(roomId(number));
        const hallway = game.experimentalRooms.find(area => area.shortcut?.destinationRoomId === far.id);
        const [source, destination] = ['LOCKED_SOURCE', 'UNLOCKING_DESTINATION'].map(role =>
            game.experimentalDoors.find(door => door.shortcutId === hallway.shortcut.id && door.shortcutRole === role));
        assert.equal(source.color, color);
        assert.equal(destination.color, color);
        const alreadyOwned = [...pilot.unlockedShortcutIds];

        setCrossing(pilot, source, sector1, hallway, 800);
        assert.ok(game.getExperimentalCollisionWalls(pilot).includes(source.blocker));
        assert.equal(game.resolveExperimentalPlayerRoomMembership(pilot), sector1.id, source.id);
        assert.equal(game.resolveExperimentalSlide(pilot), true, source.id);
        game.updateExperimentalShortcutInteraction(pilot);
        const prompt = game.experimentalObjectiveMessage;
        assert.deepEqual(prompt.lines, ['Door opens from other side']);
        game.updateExperimentalShortcutInteraction(pilot);
        assert.equal(game.experimentalObjectiveMessage, prompt, 'the prompt fires once per approach');
        assert.deepEqual([...pilot.unlockedShortcutIds], alreadyOwned);

        setCrossing(pilot, destination, far, hallway);
        const approach = pilot.radius + far.wallCollisionThickness / 2 + destination.transitionTolerance + 80;
        const horizontal = destination.orientation === 'HORIZONTAL';
        const axis = horizontal ? 'y' : 'x';
        const fromSide = Math.sign(pilot[horizontal ? 'previousY' : 'previousX'] - destination.boundaryCoordinate);
        pilot[axis] = destination.boundaryCoordinate + (approach + 1) * fromSide;
        game.updateExperimentalShortcutInteraction(pilot);
        assert.deepEqual([...pilot.unlockedShortcutIds], alreadyOwned);
        pilot[axis] -= fromSide;
        game.updateExperimentalShortcutInteraction(pilot);
        assert.deepEqual([...pilot.unlockedShortcutIds], [...alreadyOwned, source.shortcutId]);
        assert.deepEqual(game.experimentalObjectiveMessage.lines, ['Shortcut to Sector 1 opened.']);

        for (const [door, from, to] of [[destination, far, hallway], [source, hallway, sector1],
            [source, sector1, hallway], [destination, hallway, far]]) {
            setCrossing(pilot, door, from, to);
            game.indexExperimentalEntity('players', pilot);
            assert.ok(!game.getExperimentalCollisionWalls(pilot).includes(door.blocker));
            assert.equal(game.resolveExperimentalSlide(pilot), false, door.id);
            assert.equal(game.resolveExperimentalPlayerRoomMembership(pilot), to.id, door.id);
            assert.ok(!game.experimentalAreaIndexes.get(from.id).players.has(pilot));
            assert.ok(game.experimentalAreaIndexes.get(to.id).players.has(pilot));
            game.unindexExperimentalEntity('players', pilot);
        }
    }
    assert.equal(game.getExperimentalLockedShortcutDoors().length, 0);
});

test('world and local minimap use the receiving pilot’s colored entrance barriers', () => {
    const game = makeGame();
    const sector1 = game.getExperimentalRoom(roomId(1));
    const [blue, green, magenta] = game.experimentalRooms.filter(area => area.shortcut).map(area => area.shortcut);
    const pilot = Object.assign(new Player(100, 2700), { roomId: sector1.id });
    const guest = Object.assign(new Player(100, 2800, 2), { roomId: sector1.id });
    pilot.unlockedShortcutIds.add(blue.id);
    game.players = [pilot, guest];
    const strokes = [];
    const ctx = {
        save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {},
        fillRect() {}, strokeRect() {}, arc() {}, fill() {}, rect() {}, clip() {},
        stroke() { strokes.push([this.strokeStyle, this.lineWidth]); }
    };
    for (const [owner, expected] of [[pilot, [green.color, magenta.color]], [guest, [blue.color, green.color, magenta.color]]]) {
        game.players = [owner, owner === pilot ? guest : pilot];
        strokes.length = 0;
        game.drawExperimentalWalls(ctx, { apply() {} }, { currentArea: sector1, wallViewport: sector1.bounds });
        assert.deepEqual([...new Set(strokes.filter(([, width]) => width === 10).map(([color]) => color))].sort(), expected.sort());
        strokes.length = 0;
        HUD.prototype.drawMinimap.call({}, ctx, game.players, [], {}, false, {
            usesRooms: true, owner, rooms: game.experimentalRooms, doors: game.experimentalDoors
        });
        assert.deepEqual([...new Set(strokes.filter(([, width]) => width === 2).map(([color]) => color))].sort(), expected);
    }
});

test('Phase Shifter passes ordinary walls while all three locked shortcuts stay solid at high speed', () => {
    const game = makeGame();
    const sector1 = game.getExperimentalRoom(roomId(1));
    const pilot = new Player(0, 0);
    pilot.phaseShifterTimer = 5;
    for (const hallway of game.experimentalRooms.filter(area => area.shortcut)) {
        const door = game.experimentalDoors.find(door => door.shortcutId === hallway.shortcut.id
            && door.shortcutRole === 'LOCKED_SOURCE');
        const horizontal = door.orientation === 'HORIZONTAL';
        const along = horizontal ? 'x' : 'y';
        const previousAlong = horizontal ? 'previousX' : 'previousY';
        const across = horizontal ? 'y' : 'x';
        const previousAcross = horizontal ? 'previousY' : 'previousX';
        const hallwayEdge = horizontal ? hallway.bounds.left : hallway.bounds.top;
        for (const position of [door.openingCenter, (door.openingMin + hallwayEdge) / 2]) {
            setCrossing(pilot, door, sector1, hallway, 1000);
            pilot[previousAlong] = pilot[along] = position;
            assert.equal(game.resolveExperimentalSlide(pilot), true, door.id);
            assert.equal(Math.sign(pilot[across] - door.boundaryCoordinate),
                Math.sign(pilot[previousAcross] - door.boundaryCoordinate), door.id);
            assert.equal(game.resolveExperimentalPlayerRoomMembership(pilot), sector1.id);
        }
        setCrossing(pilot, door, sector1, hallway, 1000);
        pilot[previousAlong] = pilot[along] = hallwayEdge - 200;
        assert.equal(game.resolveExperimentalSlide(pilot), false);
        assert.equal(game.getExperimentalPilotAreaIds(pilot).has(hallway.id), false);
    }
});

test('Adventure saves confirmed access per slot and restores it after personal respawn and reload', () => {
    const blue = 'sector-1-to-4';
    const green = 'sector-1-to-6';
    const data = new Map([[LEGACY_PROFILE_STORAGE_KEY, JSON.stringify([
        { name: 'Legacy', unlockedShortcutIds: [green, 'unknown', green, 4, null] },
        { name: 'Fresh' }
    ])]]);
    const store = new ExperimentalProfileStore({ getItem: key => data.get(key), setItem: (key, value) => data.set(key, value) });
    const game = makeGame();
    game.experimentalProfiles = store;
    game.selectedExperimentalProfileSlot = 0;
    game.startExperimentalMode(store.getProfile(0));
    const pilot = game.getHumanPlayer();
    assert.deepEqual([...pilot.unlockedShortcutIds], [green]);
    const door = game.experimentalDoors.find(door => door.shortcutId === blue && door.shortcutRole === 'UNLOCKING_DESTINATION');
    game.unindexExperimentalEntity('players', pilot);
    Object.assign(pilot, { roomId: roomId(4), x: door.boundaryCoordinate - 75, y: door.openingCenter });
    game.indexExperimentalEntity('players', pilot);
    game.update(1 / 60);
    assert.deepEqual(store.getProfile(0).unlockedShortcutIds, [green, blue]);
    pilot.currentHP = 0;
    game.confirmPlayerDeath(pilot);
    for (let frame = 0; frame < 125; frame++) game.update(1 / 60);
    assert.equal(pilot.isDead, false);
    assert.equal(pilot.roomId, roomId(1));
    assert.deepEqual([...pilot.unlockedShortcutIds], [green, blue]);

    game.selectedExperimentalProfileSlot = 1;
    game.startExperimentalMode(store.getProfile(1));
    assert.deepEqual([...game.getHumanPlayer().unlockedShortcutIds], []);
    game.selectedExperimentalProfileSlot = 0;
    game.startExperimentalMode(store.getProfile(0));
    assert.deepEqual([...game.getHumanPlayer().unlockedShortcutIds], [green, blue]);
});

test('the Adventure minimap immediately projects only the current area’s canonical walls', () => {
    const game = makeGame();
    const owner = { id: 1, x: 4800, y: 2700, roomId: roomId(1) };
    const coverSegments = [];
    let start;
    const ctx = {
        fillRect() {}, strokeRect() {}, beginPath() {}, stroke() {}, fill() {}, arc() {},
        save() {}, restore() {}, rect() {}, clip() {},
        moveTo(x, y) { start = [x, y]; },
        lineTo(x, y) { if (this.strokeStyle === '#00ffff') coverSegments.push([start, [x, y]]); }
    };
    const sequences = [];
    for (const id of [roomId(1), corridorId(1, 2), roomId(2)]) {
        const area = game.getExperimentalRoom(id);
        Object.assign(owner, {
            roomId: id,
            x: (area.bounds.left + area.bounds.right) / 2,
            y: (area.bounds.top + area.bounds.bottom) / 2
        });
        coverSegments.length = 0;
        HUD.prototype.drawMinimap.call({}, ctx, [owner], [], {}, false, {
            usesRooms: true, owner, rooms: game.experimentalRooms, doors: game.experimentalDoors
        });
        assert.equal(coverSegments.length, area.walls.length);
        assert.ok(coverSegments.every(segment => segment.flat().every(Number.isFinite)));
        sequences.push([...coverSegments]);
    }
    assert.notDeepEqual(sequences[0], sequences[1]);
    assert.notDeepEqual(sequences[1], sequences[2]);
});

test('the co-op host advances a pilot across an open entrance independently of a pilot in another sector', () => {
    const simulation = createCoopSimulation();
    simulation.admit(1);
    simulation.admit(2);
    const { game } = simulation;
    const [pilot, guest] = game.players.filter(player => !player.isNPC);
    Object.assign(pilot, { x: 4800, y: 5399, vy: 360, roomId: roomId(1) });
    game.unindexExperimentalEntity('players', guest);
    Object.assign(guest, { x: 18400, y: -6700, roomId: roomId(7) });
    game.indexExperimentalEntity('players', guest);
    for (let frame = 0; frame < 12; frame++) simulation.step(1 / 60, new Map());
    assert.equal(pilot.roomId, corridorId(1, 2));
    assert.equal(guest.roomId, roomId(7));
    assert.deepEqual(game.getExperimentalActiveAreaIds(), new Set([corridorId(1, 2), roomId(1), roomId(7)]));
    const frame = simulation.snapshot(1);
    assert.equal(frame.players.find(player => player.id === frame.pilot).roomId, corridorId(1, 2));
});
