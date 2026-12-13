import assert from 'node:assert/strict';
import test from 'node:test';
import { EXPERIMENTAL_ROOM_HEIGHT, EXPERIMENTAL_ROOM_WIDTH } from '../game.js';
import { HUD } from '../ui/hud.js';
import { WORLD_MAP_APPEARANCE } from '../ui/navigation-map.js';
import {
    ADVENTURE_SHOP, createExperimentalDoors, createExperimentalOpenWorldAreas
} from '../world/experimental_rooms.js';

const rooms = createExperimentalOpenWorldAreas(EXPERIMENTAL_ROOM_WIDTH, EXPERIMENTAL_ROOM_HEIGHT);
const doors = createExperimentalDoors(rooms);
const [starter, sector2, , sector4] = rooms;
const firstHallway = rooms.find(area => area.id === 'experimental-hallway-1-2');
const blueShortcut = rooms.find(area => area.shortcut?.destinationRoomId === sector4.id);
const backdrop = 'rgba(0, 0, 0, 0.35)';
const viewport = { width: 1920, height: 1080 };

function recordDrawing() {
    return {
        backgrounds: [], outlines: [], strokes: [], markers: [],
        save() {}, restore() {}, rect() {}, clip() {},
        fillRect(...rect) { this.backgrounds.push({ rect, color: this.fillStyle }); },
        strokeRect(...rect) { this.outlines.push(rect); },
        beginPath() { this.points = []; this.marker = null; },
        moveTo(x, y) { this.points.push([x, y]); },
        lineTo(x, y) { this.points.push([x, y]); },
        arc(x, y, radius) { this.marker = { x, y, radius, color: this.fillStyle }; },
        fill() { if (this.marker) this.markers.push(this.marker); },
        stroke() { this.strokes.push({ points: this.points, color: this.strokeStyle, width: this.lineWidth }); }
    };
}

function drawWorld(owner, size = viewport) {
    const ctx = recordDrawing();
    new HUD().drawWorldMap(ctx, { owner, rooms, doors, shop: ADVENTURE_SHOP }, size);
    return ctx;
}

function makePilot(area, color = '#ffab00', visited = []) {
    const { left, top, right, bottom } = area.bounds;
    return {
        id: 1, color, roomId: area.id, x: (left + right) / 2, y: (top + bottom) / 2,
        discoveredRoomIds: new Set(visited.map(room => room.id)), unlockedShortcutIds: new Set()
    };
}

function worldWallPoints(ctx) {
    return ctx.strokes.find(stroke => stroke.width === WORLD_MAP_APPEARANCE.wallWidth).points;
}

function outlineBounds(points) {
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => y);
    return {
        width: Math.max(...xs) - Math.min(...xs),
        height: Math.max(...ys) - Math.min(...ys)
    };
}

test('the world map uses half of each viewport axis with a translucent background and undistorted topology', () => {
    const owner = makePilot(starter, '#ffab00', rooms);
    owner.unlockedShortcutIds = new Set(rooms.flatMap(area => area.shortcut ? [area.shortcut.id] : []));
    const worldWidth = Math.max(...rooms.map(room => room.bounds.right)) - Math.min(...rooms.map(room => room.bounds.left));
    const worldHeight = Math.max(...rooms.map(room => room.bounds.bottom)) - Math.min(...rooms.map(room => room.bounds.top));

    for (const [width, height] of [[1920, 1080], [2560, 1080], [390, 844]]) {
        const ctx = drawWorld(owner, { width, height });
        assert.deepEqual(ctx.backgrounds, [{ color: backdrop, rect: [width / 4, height / 4, width / 2, height / 2] }]);
        const points = worldWallPoints(ctx);
        const geometry = outlineBounds(points);
        assert.equal(points.length, 2 * rooms.reduce((count, room) => count + room.walls.length, 0));
        assert.ok(Math.abs(geometry.width / geometry.height - worldWidth / worldHeight) < 1e-10);
        assert.ok(geometry.width < width / 2);
        assert.ok(geometry.height < height / 2);
        assert.equal(ctx.markers.length, 1);
        assert.equal(ctx.markers[0].color, owner.color);
        assert.equal(ctx.outlines.length, 2, 'the border and static shop marker remain visible');
    }
});

test('the world map conceals unvisited sectors, retaining previously traversed hallways and rooms', () => {
    const owner = makePilot(starter);
    const undiscovered = drawWorld(owner);
    const hiddenShortcutDoors = doors.filter(door => door.shortcutId && door.roomIds.includes(starter.id));
    const starterWallCount = starter.walls.length + hiddenShortcutDoors.length;
    assert.equal(worldWallPoints(undiscovered).length, 2 * starterWallCount);
    assert.deepEqual([...owner.discoveredRoomIds], [], 'rendering does not modify discovery');

    owner.discoveredRoomIds.add(starter.id);
    owner.discoveredRoomIds.add(firstHallway.id);
    const backedOut = drawWorld(owner);
    assert.equal(worldWallPoints(backedOut).length, 2 * (starterWallCount + firstHallway.walls.length));
    assert.deepEqual(backedOut.markers, undiscovered.markers, 'new discoveries keep the world scale and alignment');

    Object.assign(owner, { roomId: sector2.id, y: owner.y + sector2.bounds.top });
    const atDestination = drawWorld(owner);
    assert.equal(worldWallPoints(atDestination).length, 2 * (starterWallCount + firstHallway.walls.length + sector2.walls.length));
    assert.ok(atDestination.markers[0].y > backedOut.markers[0].y, 'the sector south of the starter is drawn below it');
    assert.equal(atDestination.markers[0].x, backedOut.markers[0].x);

    const otherPilot = makePilot(starter, '#00ff44', [starter]);
    const otherView = drawWorld(otherPilot);
    assert.deepEqual(worldWallPoints(otherView), worldWallPoints(undiscovered));
    assert.equal(otherView.markers.length, 1);
    assert.equal(otherView.markers[0].color, otherPilot.color);
});

test('undiscovered shortcut openings blend into the world-map walls until the route is known and unlocked', () => {
    const owner = makePilot(starter, '#ffab00', [starter, sector4]);
    const hidden = drawWorld(owner);
    const nearbyShortcutDoors = doors.filter(door => door.shortcutId
        && door.roomIds.some(id => id === starter.id || id === sector4.id));
    assert.equal(worldWallPoints(hidden).length, 2 * (starter.walls.length + sector4.walls.length + nearbyShortcutDoors.length));
    assert.ok(!hidden.strokes.some(stroke => stroke.color === blueShortcut.shortcut.color));

    owner.discoveredRoomIds.add(blueShortcut.id);
    assert.deepEqual(worldWallPoints(drawWorld(owner)), worldWallPoints(hidden), 'history alone does not grant shortcut access');
    owner.unlockedShortcutIds.add(blueShortcut.shortcut.id);
    const opened = drawWorld(owner);
    assert.equal(worldWallPoints(opened).length, 2 * (starter.walls.length + sector4.walls.length
        + blueShortcut.walls.length + nearbyShortcutDoors.length - 2));
    assert.notDeepEqual(worldWallPoints(opened), worldWallPoints(hidden));

    owner.discoveredRoomIds.delete(sector4.id);
    const routeWithoutDestination = drawWorld(owner);
    assert.equal(worldWallPoints(routeWithoutDestination).length, 2 * (starter.walls.length + blueShortcut.walls.length + 2),
        'a known, open corridor keeps its exit even while the destination remains fogged');
});

test('both maps follow the locally rendered pilot pose without changing its authoritative area', () => {
    const owner = makePilot(firstHallway, '#f7cf88', [starter, firstHallway]);
    const ctx = recordDrawing();
    const hud = new HUD();
    const ownerPosition = { x: owner.x + 300, y: owner.y - 350 };
    const context = { usesRooms: true, owner, rooms, doors, ownerPosition, shop: ADVENTURE_SHOP };
    hud.drawMinimap(ctx, [owner], [], {}, false, context);
    assert.equal(ctx.outlines.length, 1, 'the neighboring starter shop is absent from the local map');
    assert.equal(ctx.markers.length, 1);
    assert.ok(ctx.markers[0].x > 1740);
    assert.ok(ctx.markers[0].y < 970);

    const world = recordDrawing();
    hud.drawWorldMap(world, context, viewport);
    const canonical = drawWorld(owner);
    assert.deepEqual(worldWallPoints(world), worldWallPoints(canonical));
    assert.equal(world.markers.length, 1);
    assert.ok(world.markers[0].x > canonical.markers[0].x);
    assert.ok(world.markers[0].y < canonical.markers[0].y);
    assert.equal(owner.roomId, firstHallway.id);
});

test('local tactical indicators follow room transitions and never appear on the world map', () => {
    const owner = makePilot(starter, '#ffab00', [starter]);
    const areas = [starter, firstHallway, sector2];
    const pilots = areas.map((area, index) => ({
        ...makePilot(area, ['#7fff00', '#0099ff', '#ec2662'][index]), id: index + 2
    }));
    const players = [owner, ...pilots];
    const asteroids = pilots.map(({ roomId, x, y }) => ({ roomId, x: x - 100, y, radius: 80 }));
    const hazards = pilots.map(({ roomId, x, y }) => ({ roomId, x: x + 100, y, isSatellite: true }));
    const context = { usesRooms: true, owner, rooms, doors, shop: ADVENTURE_SHOP, hazards };
    const hud = new HUD();

    for (const pilot of pilots) {
        Object.assign(owner, { roomId: pilot.roomId, x: pilot.x, y: pilot.y });
        const local = recordDrawing();
        hud.drawMinimap(local, players, asteroids, {}, false, context);
        assert.deepEqual(local.markers.map(marker => marker.color).sort(), ['#444', '#888', owner.color, pilot.color].sort());

        const world = recordDrawing();
        hud.drawWorldMap(world, { ...context, players, asteroids }, viewport);
        const mapWithoutTacticalEntities = drawWorld(owner);
        assert.deepEqual(world.markers, mapWithoutTacticalEntities.markers);
        assert.deepEqual(world.markers.map(marker => marker.color), [owner.color]);
        assert.deepEqual(worldWallPoints(world), worldWallPoints(mapWithoutTacticalEntities));
        assert.deepEqual([...owner.discoveredRoomIds], [starter.id]);
    }
});

test('the local map keeps the pilot marker at its edge during travel beyond the authoritative area', () => {
    const owner = makePilot(starter);
    owner.x = starter.bounds.right + 1000;
    const ctx = recordDrawing();
    new HUD().drawMinimap(ctx, [owner], [], {}, false, { usesRooms: true, owner, rooms, doors });
    const [x, y, width, height] = ctx.outlines[0];
    const [marker] = ctx.markers;
    assert.equal(marker.x, x + width - marker.radius);
    assert.equal(marker.y, y + height / 2);
    assert.equal(owner.roomId, starter.id);
});
