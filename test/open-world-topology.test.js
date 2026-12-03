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

function setCrossing(entity, door, from, to) {
    const horizontal = door.orientation === 'HORIZONTAL';
    const normal = horizontal ? 'top' : 'left';
    const direction = Math.sign(to.bounds[normal] - from.bounds[normal]);
    const before = door.boundaryCoordinate - 120 * direction;
    const after = door.boundaryCoordinate + 120 * direction;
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
    const game = makeGame(makeAreas().map(area => area.roomNumber > 0 ? { ...area, npcLevel: area.roomNumber } : area));
    const pilot = new Player(0, 0, 1);
    game.players.push(pilot);
    assert.equal(pilot.level, 0);
    assert.equal(pilot.totalXP, 0);
    assert.equal(game.experimentalEncounterStates.size, 8);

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

test('normal entrances retain collision restrictions for ships, projectiles and hazards', () => {
    const game = makeGame();
    const npc = Object.assign(new Player(0, 0, 2), { isNPC: true });
    const projectile = new Projectile(0, 0, 0, 0);
    const blocked = [
        npc, new Spraak(0, 0), projectile, new Satellite(0, 0), new SpaceDebris(0, 0),
        ...['large', 'medium', 'small'].map(size => new Asteroid(0, 0, size)),
        ...['isMissile', 'isLaser', 'isTentacle', 'isOrbital'].map(flag =>
            Object.assign(new Projectile(0, 0, 0, 0), { [flag]: true }))
    ];
    for (const door of game.experimentalDoors.filter(door => !door.shortcutId)) {
        assert.deepEqual(door.allowedCategories, [EXPERIMENTAL_COLLISION_CATEGORY.HUMAN_PLAYER]);
        const [first, second] = door.roomIds.map(id => game.getExperimentalRoom(id));
        for (const [from, to] of [[first, second], [second, first]]) {
            for (const entity of blocked) {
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

test('recorded shortcut entrances stay closed on both sides until player-specific access is implemented', () => {
    const game = makeGame();
    const pilot = new Player(0, 0, 1);
    for (const door of game.experimentalDoors.filter(door => door.shortcutId)) {
        const [first, second] = door.roomIds.map(id => game.getExperimentalRoom(id));
        for (const [from, to] of [[first, second], [second, first]]) {
            setCrossing(pilot, door, from, to);
            assert.equal(game.resolveExperimentalPlayerRoomMembership(pilot), from.id, door.id);
            assert.equal(game.resolveExperimentalSlide(pilot), true, door.id);
        }
    }

    const sector1 = game.getExperimentalRoom(roomId(1));
    const strokes = new Set();
    const ctx = {
        save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {},
        stroke() { strokes.add(this.strokeStyle); }
    };
    game.drawExperimentalWalls(ctx, { apply() {} }, { currentArea: sector1, wallViewport: sector1.bounds });
    for (const door of game.experimentalDoors.filter(door => door.shortcutRole === 'LOCKED_SOURCE')) {
        assert.ok(strokes.has(door.color), door.id);
    }
});

test('the Adventure minimap projects walls from the shared open-world areas', () => {
    const game = makeGame();
    const owner = { id: 1, x: 4800, y: 2700, roomId: roomId(1) };
    const coverSegments = [];
    let start;
    const ctx = {
        fillRect() {}, strokeRect() {}, beginPath() {}, stroke() {}, fill() {}, arc() {},
        moveTo(x, y) { start = [x, y]; },
        lineTo(x, y) { if (this.strokeStyle === '#00ffff') coverSegments.push([start, [x, y]]); }
    };
    HUD.prototype.drawMinimap.call({}, ctx, [owner], [], {}, false, {
        usesRooms: true, owner, rooms: game.experimentalRooms, hazards: []
    });
    assert.equal(coverSegments.length, game.experimentalRooms.reduce((total, area) => total + area.walls.length, 0));
    assert.ok(coverSegments.every(segment => segment.flat().every(Number.isFinite)));
});

test('the co-op host advances a pilot across an open entrance independently of a pilot in another sector', () => {
    const simulation = createCoopSimulation();
    simulation.admit(1);
    simulation.admit(2);
    const { game } = simulation;
    const [pilot, guest] = game.players.filter(player => !player.isNPC);
    game.players = [pilot, guest];
    game.asteroids = [];
    game.hazards = [];
    game.initializeExperimentalRooms(makeAreas());
    Object.assign(pilot, { x: 4800, y: 5399, vy: 360, roomId: roomId(1) });
    Object.assign(guest, { x: 18400, y: -6700, roomId: roomId(7) });
    for (const player of game.players) game.indexExperimentalEntity('players', player);
    for (let frame = 0; frame < 12; frame++) simulation.step(1 / 60, new Map());
    assert.equal(pilot.roomId, corridorId(1, 2));
    assert.equal(guest.roomId, roomId(7));
    assert.deepEqual(game.getExperimentalActiveAreaIds(), new Set([corridorId(1, 2), roomId(1), roomId(7)]));
    const frame = simulation.snapshot(1);
    assert.equal(frame.players.find(player => player.id === frame.pilot).roomId, corridorId(1, 2));
});
