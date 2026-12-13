import { DESIGN_HEIGHT, DESIGN_WIDTH } from '../world_config.js';
import { SPRAAK_ENTITY_TYPE } from '../entities/spraak.js';

const MAP_LINE_COLOR = '#00ffff';
const GRID_DIVISIONS = 9;

const LOCAL_MAP_APPEARANCE = Object.freeze({
    width: 320,
    height: 180,
    screenInset: 20,
    padding: 8,
    backgroundOpacity: 0.7,
    gridColor: '#333',
    wallWidth: 1,
    shortcutWidth: 2,
    playerRadius: 4,
    shopSize: 8
});

export const WORLD_MAP_APPEARANCE = Object.freeze({
    widthRatio: 0.5,
    heightRatio: 0.5,
    backgroundOpacity: 0.35,
    padding: 12,
    gridColor: 'rgba(125, 180, 190, 0.28)',
    wallWidth: 1.5,
    playerRadius: 5,
    shopSize: 8
});

function getWorldBounds(rooms) {
    return rooms.reduce((bounds, { bounds: area }) => ({
        left: Math.min(bounds.left, area.left),
        right: Math.max(bounds.right, area.right),
        top: Math.min(bounds.top, area.top),
        bottom: Math.max(bounds.bottom, area.bottom)
    }), { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity });
}

function projectIntoFrame({ x, y, width, height }, bounds, padding) {
    const inset = Math.min(padding, width / 8, height / 8);
    const roomWidth = bounds.right - bounds.left;
    const roomHeight = bounds.bottom - bounds.top;
    const scale = Math.min((width - 2 * inset) / roomWidth, (height - 2 * inset) / roomHeight);
    const offsetX = x + (width - roomWidth * scale) / 2;
    const offsetY = y + (height - roomHeight * scale) / 2;
    const project = position => ({
        x: offsetX + (position.x - bounds.left) * scale,
        y: offsetY + (position.y - bounds.top) * scale
    });
    return { project, scale };
}

function drawFrame(ctx, { x, y, width, height }, appearance) {
    ctx.fillStyle = `rgba(0, 0, 0, ${appearance.backgroundOpacity})`;
    ctx.fillRect(x, y, width, height);
    ctx.strokeStyle = MAP_LINE_COLOR;
    ctx.lineWidth = 1;
    ctx.strokeRect(x, y, width, height);

    ctx.strokeStyle = appearance.gridColor;
    ctx.beginPath();
    for (let i = 1; i < GRID_DIVISIONS; i++) {
        const column = x + i * width / GRID_DIVISIONS;
        const row = y + i * height / GRID_DIVISIONS;
        ctx.moveTo(column, y);
        ctx.lineTo(column, y + height);
        ctx.moveTo(x, row);
        ctx.lineTo(x + width, row);
    }
    ctx.stroke();
}

function traceWall(ctx, wall, project) {
    const start = project(wall.start);
    const end = project(wall.end);
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
}

function drawGeometry(ctx, project, appearance, areas, sealedDoors, lockedDoors) {
    ctx.strokeStyle = MAP_LINE_COLOR;
    ctx.lineWidth = appearance.wallWidth;
    ctx.beginPath();
    for (const area of areas) for (const wall of area.walls) traceWall(ctx, wall, project);
    for (const door of sealedDoors) traceWall(ctx, door.blocker, project);
    ctx.stroke();

    for (const door of lockedDoors) {
        ctx.strokeStyle = door.color;
        ctx.lineWidth = appearance.shortcutWidth;
        ctx.beginPath();
        traceWall(ctx, door.blocker, project);
        ctx.stroke();
    }
}

function drawDot(ctx, { x, y }, radius, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
}

function drawLocalObjects(ctx, project, scale, { asteroids, hazards, isInRoom }) {
    for (const asteroid of asteroids) {
        if (!isInRoom(asteroid)) continue;
        drawDot(ctx, project(asteroid), Math.max(1, asteroid.radius * scale), '#444');
    }
    for (const hazard of hazards) {
        if (hazard.isDestroyed || !isInRoom(hazard)) continue;
        drawDot(ctx, project(hazard), 2, '#888');
    }
}

function drawOtherLocalShips(ctx, project, owner, { players, isInRoom }) {
    for (const ship of players) {
        if (ship === owner || ship.isDead || ship.isEliminated || ship.entityType === SPRAAK_ENTITY_TYPE
            || !isInRoom(ship)) continue;
        const fallback = ship.id === 1 ? MAP_LINE_COLOR : ship.id > 2 && !ship.isNPC ? '#ffffff' : '#ff00ff';
        const color = ship.isExperimentalFleeingNPC ? '#ffffff' : ship.color || fallback;
        drawDot(ctx, project(ship), LOCAL_MAP_APPEARANCE.playerRadius, color);
    }
}

function drawMarkers(ctx, frame, project, appearance, areas, { owner, ownerPosition, shop }) {
    if (shop && areas.some(area => area.id === shop.roomId)) {
        const point = project(shop);
        const size = appearance.shopSize;
        ctx.strokeStyle = MAP_LINE_COLOR;
        ctx.lineWidth = 1;
        ctx.strokeRect(point.x - size / 2, point.y - size / 2, size, size);
    }

    if (owner.isNPC || owner.isDead || owner.isEliminated) return;
    if (!areas.some(area => area.id === owner.roomId)) return;
    const point = project(ownerPosition ?? owner);
    const radius = appearance.playerRadius;
    // Phase Shifter can take a ship beyond its assigned area's bounds.
    const x = Math.max(frame.x + radius, Math.min(frame.x + frame.width - radius, point.x));
    const y = Math.max(frame.y + radius, Math.min(frame.y + frame.height - radius, point.y));
    drawDot(ctx, { x, y }, radius, owner.color || (owner.id === 1 ? MAP_LINE_COLOR : '#ff00ff'));
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1;
    ctx.stroke();
}

function drawMap(ctx, frame, appearance, bounds, areas, mapContext, {
    sealedDoors = [], lockedDoors = [], localEntities = null
} = {}) {
    ctx.save();
    drawFrame(ctx, frame, appearance);
    if (bounds) {
        ctx.beginPath();
        ctx.rect(frame.x, frame.y, frame.width, frame.height);
        ctx.clip();
        const { project, scale } = projectIntoFrame(frame, bounds, appearance.padding);
        drawGeometry(ctx, project, appearance, areas, sealedDoors, lockedDoors);
        if (localEntities) {
            drawLocalObjects(ctx, project, scale, localEntities);
            drawOtherLocalShips(ctx, project, mapContext.owner, localEntities);
        }
        drawMarkers(ctx, frame, project, appearance, areas, mapContext);
    }
    ctx.restore();
}

export function drawLocalNavigationMap(ctx, swapUI, mapContext, players, asteroids) {
    const { owner, rooms = [], doors = [], hazards = [] } = mapContext;
    const { width, height, screenInset } = LOCAL_MAP_APPEARANCE;
    const frame = {
        x: swapUI ? screenInset : DESIGN_WIDTH - width - screenInset,
        y: DESIGN_HEIGHT - height - screenInset,
        width,
        height
    };
    const area = rooms.find(candidate => candidate.id === owner?.roomId);
    if (!area) {
        drawMap(ctx, frame, LOCAL_MAP_APPEARANCE, null, [], mapContext);
        return;
    }
    const lockedDoors = doors.filter(door => door.shortcutId
        && door.roomIds.includes(area.id) && !owner.unlockedShortcutIds?.has(door.shortcutId));
    const { left, right, top, bottom } = area.bounds;
    const isInRoom = ({ roomId, x, y }) => roomId === area.id && x >= left && x <= right && y >= top && y <= bottom;
    drawMap(ctx, frame, LOCAL_MAP_APPEARANCE, area.bounds, [area], mapContext, {
        lockedDoors, localEntities: { players, asteroids, hazards, isInRoom }
    });
}

export function drawWorldNavigationMap(ctx, mapContext, viewport) {
    const { owner, rooms = [], doors = [] } = mapContext;
    if (!owner || !rooms.length) return;

    const appearance = WORLD_MAP_APPEARANCE;
    const width = viewport.width * appearance.widthRatio;
    const height = viewport.height * appearance.heightRatio;
    const frame = { x: (viewport.width - width) / 2, y: (viewport.height - height) / 2, width, height };
    const areas = rooms.filter(area => area.id === owner.roomId || (
        owner.discoveredRoomIds?.has(area.id)
        && (!area.shortcut || owner.unlockedShortcutIds?.has(area.shortcut.id))
    ));
    const visibleIds = new Set(areas.map(area => area.id));
    const visibleShortcuts = new Set(areas.filter(area => area.shortcut).map(area => area.shortcut.id));
    // An opening in a visible room would expose the location of a hidden shortcut.
    const sealedDoors = doors.filter(door => door.shortcutId && !visibleShortcuts.has(door.shortcutId)
        && door.roomIds.some(id => visibleIds.has(id)));
    drawMap(ctx, frame, appearance, getWorldBounds(rooms), areas, mapContext, { sealedDoors });
}
