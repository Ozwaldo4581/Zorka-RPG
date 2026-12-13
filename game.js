import { drawExplosionEffect, drawFloatingTextEffect } from './ui/adventure_effects.js';
import { bindCoopMenu } from './coop/client.js';
import { AIM_LASER_LENGTH, Player } from './entities/player.js';
import {
    Spraak, SPRAAK_CONTACT_DAMAGE, SPRAAK_DISPOSITION, SPRAAK_ENTITY_TYPE, SPRAAK_SPAWN_CHANCE
} from './entities/spraak.js';
import { Asteroid } from './entities/asteroid.js';
import { SpaceDebris, Satellite } from './entities/hazards.js';
import { Projectile } from './entities/projectile.js';
import { Camera, DEFAULT_GAMEPLAY_ZOOM } from './camera.js';
import { HUD } from './ui/hud.js';
import { AudioManager } from './audio_manager.js';
import { ExperimentalProfileStore } from './persistence/experimental_profiles.js';
import {
    createPilotInput, getLockTrigger, KEYBOARD_PILOT_ACTIONS,
    LT_ACQUIRE_THRESHOLD, LT_RELEASE_THRESHOLD, STICK_DEADZONE
} from './pilot-input.js';
import {
    checkCollision,
    nearestWrappedDisplacement,
    circleThickSegmentContact,
    correctWallPenetration,
    slideVelocity,
    reflectVelocity,
    sweptCircleSegmentIntersection,
    sweptCircleContactTime,
    isLineBlockedByWalls
} from './physics.js';
import { CircleSpatialHash, forEachNearbyCirclePair } from './world/spatial_hash.js';
import { ARCADE_BOUNDED_WORLD } from './world/bounded_arena.js';
import {
    ADVENTURE_SHOP,
    createExperimentalOpenWorldAreas,
    createExperimentalDoors,
    createExperimentalWallSpatialIndexes,
    EXPERIMENTAL_COLLISION_CATEGORY,
    SECTOR_9_BBG_ENCOUNTER,
    getSector9BBGImageRect,
    getSector9BBGAnchorWorldPosition
} from './world/experimental_rooms.js';
import { DESIGN_WIDTH, DESIGN_HEIGHT, WORLD_WIDTH, WORLD_HEIGHT } from './world_config.js';

export { DESIGN_WIDTH, DESIGN_HEIGHT, WORLD_WIDTH, WORLD_HEIGHT } from './world_config.js';
export const EXPERIMENTAL_ROOM_GRID_WIDTH = 5;
export const EXPERIMENTAL_ROOM_GRID_HEIGHT = 5;
export const EXPERIMENTAL_ROOM_WIDTH = DESIGN_WIDTH * EXPERIMENTAL_ROOM_GRID_WIDTH;
export const EXPERIMENTAL_ROOM_HEIGHT = DESIGN_HEIGHT * EXPERIMENTAL_ROOM_GRID_HEIGHT;
export const GAME_MODE = Object.freeze({
    SOLO: 'SOLO',
    PVP: 'PVP',
    ARCADE: 'ARCADE',
    // Legacy discriminator retained only so old serialized/test fixtures cannot
    // alias an undefined game state. It has no menu or runtime launch route.
    EXPERIMENTAL: 'EXPERIMENTAL'
});
export const PLAYER_COLORS = Object.freeze([
    '#00ffff', '#ff00ff', '#ffff00', '#ff0000',
    '#00ff00', '#0000ff', '#ff8800', '#8800ff'
]);
export const MISSILE_DAMAGE = 3;
export const SPRAAK_ASSET_PATH = 'assets/spraak_wings_middle_256.png';
export const RPG_DEBRIS_DROP_CHANCE = 0.33;
export const RPG_DEBRIS_SCRAP_VALUE = 10;
export const ORDINARY_NPC_RESPAWN_MS = 30_000;
export const BBG_RESPAWN_MS = 300_000;
const LARGE_ASTEROID_RADIUS = 80;
const SCRAP_MAGNET_MAX_DEBRIS_SPEED = 2000;
export const SHIP_MODIFICATION_PRICE = 500;
export const SHIP_MODIFICATION_IDS = Object.freeze([
    'shield', 'shieldRecharge', 'hullProtection', 'hullRecovery', 'projectile',
    'fireRate', 'reloadSpeed', 'acceleration', 'maxSpeed'
]);
export const SHIP_MODIFICATION_CAPS = Object.freeze({
    shield: null,
    shieldRecharge: 10,
    hullProtection: null,
    hullRecovery: 10,
    projectile: 10,
    fireRate: null,
    reloadSpeed: 10,
    acceleration: 10,
    maxSpeed: 5
});
export const ADVENTURE_WEAPON_CATALOG = Object.freeze([
    Object.freeze({ id: 'Antigun', label: 'Antigun', prices: Object.freeze([100, 200, 400]) }),
    Object.freeze({ id: 'Doublegun', label: 'Doublegun', prices: Object.freeze([100, 200, 400]) }),
    Object.freeze({ id: 'Missile', label: 'Missile', maxTier: 12, priceForTier: tier => tier * 200 }),
    Object.freeze({ id: 'Laser', label: 'Laser', prices: Object.freeze([500, 1500, 3000]) }),
    Object.freeze({ id: 'Orb', label: 'Orb', prices: Object.freeze([1000, 2500, 4500]) }),
    Object.freeze({ id: 'Ghost', label: 'Ghost', prices: Object.freeze([5000, 10000, 15000]) })
]);
export const ADVENTURE_UTILITY_CATALOG = Object.freeze([
    Object.freeze({ id: 'Boost', price: 500, input: 'Spacebar' }),
    Object.freeze({ id: 'Beam Hook', price: 1000, input: '1' }),
    Object.freeze({ id: 'Phase Shifter', price: 5000, input: '2' }),
    Object.freeze({ id: "4d Jacob's Ladder", price: 5000, input: '3' }),
    Object.freeze({ id: '1/100 Black Hole', price: 10000, input: '4' })
]);

export function getNPCCapsuleRewardCount(npcLevel) {
    return Math.max(0, Math.floor(Number(npcLevel) || 0) - 3);
}

export function getSpraakXPReward(spraak) {
    if (spraak?.entityType !== SPRAAK_ENTITY_TYPE || !Number.isFinite(spraak.level)) return 0;
    return Math.max(0, Math.floor(spraak.level)) * 25;
}

export const PROJECTILE_COMBAT_CATEGORY = Object.freeze({
    MISSILE: 'MISSILE',
    SKINNY_MISSILE: 'SKINNY_MISSILE',
    LASER: 'LASER',
    ORB: 'ORB',
    ORDINARY_GUN: 'ORDINARY_GUN',
    OTHER: 'OTHER'
});

export const PROJECTILE_CONSUMPTION = Object.freeze({
    FIRST: 'FIRST',
    SECOND: 'SECOND',
    BOTH: 'BOTH',
    NEITHER: 'NEITHER'
});

export function getProjectileCombatCategory(projectile) {
    if (!projectile) return PROJECTILE_COMBAT_CATEGORY.OTHER;
    if (projectile.isSkinnyMissile) return PROJECTILE_COMBAT_CATEGORY.SKINNY_MISSILE;
    if (projectile.isMissile) return PROJECTILE_COMBAT_CATEGORY.MISSILE;
    if (projectile.isLaser) return PROJECTILE_COMBAT_CATEGORY.LASER;
    if (projectile.isOrb) return PROJECTILE_COMBAT_CATEGORY.ORB;
    if (projectile.isTentacle || projectile.isOrbital || projectile.isDecoy) {
        return PROJECTILE_COMBAT_CATEGORY.OTHER;
    }
    return PROJECTILE_COMBAT_CATEGORY.ORDINARY_GUN;
}

export function resolveProjectileConsumption(firstCategory, secondCategory) {
    const { MISSILE, SKINNY_MISSILE, LASER, ORB, ORDINARY_GUN } = PROJECTILE_COMBAT_CATEGORY;
    const isMissile = category => category === MISSILE || category === SKINNY_MISSILE;
    const isDamaging = category => isMissile(category)
        || category === LASER || category === ORB || category === ORDINARY_GUN;

    if (isMissile(firstCategory) && isMissile(secondCategory)) return PROJECTILE_CONSUMPTION.BOTH;
    if (isMissile(firstCategory) && isDamaging(secondCategory)) {
        return secondCategory === ORDINARY_GUN ? PROJECTILE_CONSUMPTION.BOTH : PROJECTILE_CONSUMPTION.FIRST;
    }
    if (isMissile(secondCategory) && isDamaging(firstCategory)) {
        return firstCategory === ORDINARY_GUN ? PROJECTILE_CONSUMPTION.BOTH : PROJECTILE_CONSUMPTION.SECOND;
    }
    if (firstCategory === LASER && secondCategory === ORB) {
        return PROJECTILE_CONSUMPTION.SECOND;
    }
    if (firstCategory === ORB && secondCategory === LASER) {
        return PROJECTILE_CONSUMPTION.FIRST;
    }
    if (firstCategory === ORB && secondCategory === ORB) {
        return PROJECTILE_CONSUMPTION.BOTH;
    }
    if (firstCategory === ORB && secondCategory === ORDINARY_GUN) {
        return PROJECTILE_CONSUMPTION.SECOND;
    }
    if (secondCategory === ORB && firstCategory === ORDINARY_GUN) {
        return PROJECTILE_CONSUMPTION.FIRST;
    }
    return PROJECTILE_CONSUMPTION.NEITHER;
}

export function chooseRandomPlayerColor(random = Math.random) {
    return PLAYER_COLORS[Math.floor(random() * PLAYER_COLORS.length)];
}

export function chooseDifferentPlayerColor(currentColor, random = Math.random) {
    const availableColors = PLAYER_COLORS.filter(color => color !== currentColor);
    return availableColors[Math.floor(random() * availableColors.length)];
}

const ORDINARY_NPC_MATCHING_COLOR_CHANCE = 0.05;

export function chooseOrdinaryNPCColor(humanColors, random = Math.random) {
    const representedColors = typeof humanColors === 'string' ? [humanColors] : humanColors;
    const matchingColors = [...new Set(representedColors)].filter(Boolean);
    const nonmatchingColors = PLAYER_COLORS.filter(color => !matchingColors.includes(color));
    // Rescale the same roll within the selected pool to keep each color equally likely.
    const roll = random();
    let colors = matchingColors;
    let colorRoll = roll;
    if (matchingColors.length === 0) {
        colors = nonmatchingColors;
    } else if (nonmatchingColors.length > 0) {
        if (roll < ORDINARY_NPC_MATCHING_COLOR_CHANCE) {
            colorRoll = roll / ORDINARY_NPC_MATCHING_COLOR_CHANCE;
        } else {
            colors = nonmatchingColors;
            colorRoll = (roll - ORDINARY_NPC_MATCHING_COLOR_CHANCE) / (1 - ORDINARY_NPC_MATCHING_COLOR_CHANCE);
        }
    }
    return colors[Math.min(colors.length - 1, Math.floor(colorRoll * colors.length))];
}

const TARGET_TIE_PRIORITY = Object.freeze({
    player: 0,
    missile: 1,
    hazard: 2,
    asteroid: 3
});
const CONTROLLER_LOCK_MAX_DISTANCE = DESIGN_WIDTH;
// CSS defines an inch as 96 CSS pixels, regardless of physical monitor density.
export const AIM_POINT_ASSIST_CSS_PIXELS = 192;
export const CONTROLLER_AIM_LOCK_PADDING = 24;
export const TOUCH_JOYSTICK_RADIUS = 120;
export const TOUCH_JOYSTICK_DEADZONE = 0.12;
export const TOUCH_AIM_DRAG_THRESHOLD = 18;
export const TOUCH_LOCK_HOLD_MS = 300;
export const MOVEMENT_AXIS_MODE = Object.freeze({
    RELATIVE: 'RELATIVE',
    ABSOLUTE: 'ABSOLUTE'
});

export function normalizeTouchJoystick(deltaX, deltaY, radius = TOUCH_JOYSTICK_RADIUS, deadzone = TOUCH_JOYSTICK_DEADZONE) {
    const magnitude = Math.hypot(deltaX, deltaY);
    const normalizedMagnitude = Math.min(1, magnitude / Math.max(1, radius));
    if (normalizedMagnitude <= deadzone || magnitude === 0) return { x: 0, y: 0 };
    const scaledMagnitude = (normalizedMagnitude - deadzone) / (1 - deadzone);
    return { x: deltaX / magnitude * scaledMagnitude, y: deltaY / magnitude * scaledMagnitude };
}

export function isTouchMovementHalf(x) {
    return x < DESIGN_WIDTH / 2;
}
// Covers one high-speed projectile frame plus common sprite glow/shield overflow.
export const EXPERIMENTAL_RENDER_CULL_MARGIN = 120;
export const EXPERIMENTAL_HALLWAY_ACTIVITY_DEPTH = 1200;
const EXPERIMENTAL_SPECTER_SPAWN_RADIUS = 70;
const EXPERIMENTAL_SECTOR_MESSAGE_DURATION = 2.25;
const EXPERIMENTAL_OBJECTIVE_MESSAGE_DURATION = 4.5;
const EXPERIMENTAL_SHORTCUT_APPROACH_MARGIN = 80;
const RAY_DISTANCE_TIE_EPSILON = 0.001;
export const COMBAT_MUSIC_HOLD_DURATION = 5;
export const SHIELD_RECHARGE_DELAYS = Object.freeze({
    0: null,
    1: 10,
    2: 7,
    3: 4,
    4: 1.5,
    5: 0.5
});
const DEBRIS_DENSITY_COUNTS = Object.freeze([0, 3, 7, 10, 16, 21]);
const SATELLITE_DENSITY_COUNTS = Object.freeze([0, 3, 5, 6, 9, 14]);
const VICTORY_FADE_DURATION_SECONDS = 4;

export function getArenaPopulationTargets(asteroidLevel, debrisLevel, satelliteLevel) {
    return {
        asteroids: Math.max(0, Math.min(5, asteroidLevel || 0)) * 80,
        debris: DEBRIS_DENSITY_COUNTS[debrisLevel] || 0,
        satellites: SATELLITE_DENSITY_COUNTS[satelliteLevel] || 0
    };
}

export function getExperimentalPopulationTargets(asteroidLevel, debrisLevel, satelliteLevel) {
    const sharedTargets = getArenaPopulationTargets(asteroidLevel, debrisLevel, satelliteLevel);
    const areaScale = (EXPERIMENTAL_ROOM_GRID_WIDTH * EXPERIMENTAL_ROOM_GRID_HEIGHT) / (9 * 9);
    return Object.fromEntries(Object.entries(sharedTargets).map(([kind, target]) => [
        kind,
        target === 0 ? 0 : Math.max(1, Math.round(target * areaScale))
    ]));
}

export function getExperimentalRoomPopulationTargets(roomNumber, asteroidLevel, debrisLevel, satelliteLevel) {
    const targets = getExperimentalPopulationTargets(asteroidLevel, debrisLevel, satelliteLevel);
    const asteroidMultiplier = roomNumber === 7 ? 1.2 : roomNumber === 8 ? 1.4 : 1;
    return { ...targets, debris: 0, asteroids: Math.round(targets.asteroids * asteroidMultiplier) };
}

export function getRpgAsteroidClusters(bounds) {
    const width = bounds.right - bounds.left;
    const height = bounds.bottom - bounds.top;
    const common = { radiusX: [width * 0.1, width * 0.22], radiusY: [height * 0.1, height * 0.22] };
    return [
        { id: 'bottom-left', centerX: bounds.left + width * 0.25, centerY: bounds.top + height * 0.75, ...common },
        { id: 'top-right', centerX: bounds.left + width * 0.75, centerY: bounds.top + height * 0.25, ...common }
    ];
}

function isExperimentalSpawnClear(room, point, radius) {
    const { left, right, top, bottom } = room.bounds;
    if (point.x - radius < left || point.x + radius > right
        || point.y - radius < top || point.y + radius > bottom) return false;
    const outsideCover = (room.spawnExclusionRegions || []).every(exclusion =>
        point.x + radius < exclusion.left || point.x - radius > exclusion.right
        || point.y + radius < exclusion.top || point.y - radius > exclusion.bottom);
    const body = { ...point, radius };
    return outsideCover && room.walls.every(wall => !circleThickSegmentContact(body, wall, room.wallCollisionThickness));
}

export function getShieldRechargeDelay(optionValue) {
    return SHIELD_RECHARGE_DELAYS[optionValue] ?? SHIELD_RECHARGE_DELAYS[3];
}

export class Game {
    constructor(containerId, { headless = false, now = () => performance.now() } = {}) {
        this.worldNow = now;
        this.headless = headless;
        if (!headless) {
            this.container = document.getElementById(containerId);
            this.canvas = document.createElement('canvas');
            this.ctx = this.canvas.getContext('2d');
            this.container.appendChild(this.canvas);
            this.worldMapCanvas = document.getElementById('world-map-overlay');
            this.worldMapContext = this.worldMapCanvas?.getContext('2d');
        }

        this.gameState = 'SPLASH'; // Start with Splash
        this.splashPhase = 'FADE_IN';
        this.splashTimer = 0;
        this.splashAlpha = 0;
        this.titleInputLockTimer = 0;

        // Hide menu overlay initially
        if (!headless) document.getElementById('menu-overlay').classList.add('hidden');

        this.players = [];
        this.asteroids = [];
        this.hazards = [];
        this.projectiles = [];
        this.projectileCompactionPending = false;
        this.vfx = [];
        this.clearExperimentalState();

        this.camera = new Camera();
        this.hud = headless ? null : new HUD();
        this.audio = headless ? null : new AudioManager();
        // Offline build: multiplayer is intentionally deferred.  Keeping this
        // null makes it clear that no Supabase/network code is required to
        // launch or play the local game.
        this.network = null;
        this.experimentalProfiles = headless ? null : new ExperimentalProfileStore();
        this.selectedExperimentalProfileSlot = null;
        this.pendingExperimentalProfileSlot = null;

        this.lastTime = 0;
        this.keys = {};
        this.mouse = { x: DESIGN_WIDTH / 2, y: DESIGN_HEIGHT / 2, clicked: false, m2Held: false, m2Pressed: false, m2Released: false };
        this.pilotInput = createPilotInput();
        this.mouseLockActions = [];
        this.touch = this.createTouchInputState();
        this.domCursor = headless ? null : document.getElementById('custom-cursor');

        // Controller Menu Navigation
        this.menuIndex = 0;
        this.menuCooldown = 0;
        this.currentMenuId = 'main-menu';
        this.menuControllerButtons = new Map();

        // In-game floating pause menu (does not stop simulation)
        this.isPauseMenuOpen = false;
        this.pauseMenuIndex = 0;
        this.pauseMenuCooldown = 0;
        this.activeModal = null;
        this.isShopMenuOpen = false;
        this.focusBeforeModal = null;
        
        this.swapUI = false;
        this.transformationKills = 20;
        this.cursorVisible = true;
        
        // New Arena Options
        this.asteroidDensityLevel = 1; // Default to 3 (scaled 0-5)
        this.debrisDensityLevel = 3; 
        this.satelliteDensityLevel = 3;
        this.startingShieldCharges = 3;
        this.shieldRechargeRate = 3;
        this.botAggressionLevel = 0; // 0 = Random, 1-5 = Fixed
        this.hardcoreMode = true;
        this.arcadeWaveSize = 0;
        this.arcadeSustainEight = false;
        this.nextArcadeReplacementLevel = 9;
        this.arcadeGameOver = false;
        this.arcadeResult = null;
        this.combatMusicTimer = 0;
        this.lastCombatMusicTier = null;
        this.nextArcadeNpcId = 2;
        this.experimentalNewGamePlusCycle = 0;
        this.victoryFadeTimer = 0;
        this.victoryFadeActive = false;
        this.victoryScreenActive = false;
        this.victoryContinueConfirmationActive = false;
        this.selectedCursorStyle = 0; // Default crosshair
        this.movementAxisMode = MOVEMENT_AXIS_MODE.ABSOLUTE;
        this.optionsOpenedFromPause = false;

        if (headless) return;
        this.generateStars();
        this.init();
        this.bindEvents();
        if (document.getElementById('coop-form')) bindCoopMenu(this, normalizeTouchJoystick);
    }

    generateStars() {
        this.stars = [];
        const starCount = 400; // Minimal decoration
        for (let i = 0; i < starCount; i++) {
            this.stars.push({
                x: Math.random() * WORLD_WIDTH,
                y: Math.random() * WORLD_HEIGHT,
                size: Math.random() * 2,
                opacity: 0.2 + Math.random() * 0.5
            });
        }
    }

    configurePlayerShields(player) {
        player.configureShields(
            this.startingShieldCharges,
            getShieldRechargeDelay(this.shieldRechargeRate)
        );
    }

    async init() {
        this.resize();
        await this.loadAssets();
        this.updateCursorVisuals(); // Initialize cursor DOM
        // Start in splash, returnToMenu will be called later
        // this.returnToMenu(); 
    }

    async loadAssets() {
        this.assets = {
            ship: await this.loadImage('assets/ShipSketch_256x256.png'),
            spraak: await this.loadImage(SPRAAK_ASSET_PATH),
            ufo: await this.loadImage('assets/1000008891.png'),
            cyborg: await this.loadImage('assets/cyborg_ship.webp'),
            dimensionX: await this.loadImage('assets/dimension_x_monster.webp'),
            eventHorizon: await this.loadImage('assets/event_horizon_horror.webp'),
            asteroid: await this.loadImage('assets/asteroid.webp'),
            spaceDebris: await this.loadImage('assets/space_debris.webp'),
            satellite: await this.loadImage('assets/broken_satellite.webp'),
            projectile: await this.loadImage('assets/projectile.webp'),
            background: await this.loadImage('assets/space_background.webp'),
            explosion: await this.loadImage('assets/explosion_vfx.webp'),
            squidScenery: await this.loadImage('assets/Squid.png'),
            cranioidScenery: await this.loadImage('assets/Cranioid.png'),
            [SECTOR_9_BBG_ENCOUNTER.imageAssetKey]: await this.loadImage(SECTOR_9_BBG_ENCOUNTER.imagePath)
        };
    }

    loadImage(src) {
        return new Promise((resolve) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => resolve(img);
            img.onerror = () => {
                console.warn(`Failed to load asset: ${src}. Game will attempt to continue.`);
                resolve(null);
            };
            img.src = src;
        });
    }

    spawnPlayers(mode, customShipCount) {
        this.gameState = mode;
        this.arcadeWaveSize = 0;
        this.arcadeSustainEight = false;
        this.nextArcadeReplacementLevel = 9;
        this.resetMouseLockInput();
        // Keep space_ambient playing
        this.players = [];

        const isSolo = mode === 'SOLO';
        const isPvP = mode === 'PVP';
        this.transformationKills = 20;

        const colors = [...PLAYER_COLORS];
        
        // Shuffle colors
        for (let i = colors.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [colors[i], colors[j]] = [colors[j], colors[i]];
        }

        const botNames = ["SPIKE", "STARWOOD", "TIDRUNNER", "BIGJOE123", "ZORKA", "VECTOR", "BLAST", "NEON", "CYBER", "VOID"];
        // Shuffle bot names
        for (let i = botNames.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [botNames[i], botNames[j]] = [botNames[j], botNames[i]];
        }

        // Generate grid spawn positions (9x9 grid)
        const sectors = [];
        for (let row = 0; row < 9; row++) {
            for (let col = 0; col < 9; col++) {
                sectors.push({
                    x: col * DESIGN_WIDTH + DESIGN_WIDTH / 2,
                    y: row * DESIGN_HEIGHT + DESIGN_HEIGHT / 2
                });
            }
        }
        // Shuffle sectors to randomize spawn order
        for (let i = sectors.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [sectors[i], sectors[j]] = [sectors[j], sectors[i]];
        }

        if (isSolo) {
            const shipCount = customShipCount || 1;
            // Player 1
            const spawn1 = sectors.pop();
            const p1 = new Player(spawn1.x, spawn1.y, 1, colors[0]);
            this.configurePlayerShields(p1);
            // Name input removed from HTML, just use P1
            p1.name = "PLAYER 1";
            p1.controlMode = 'KEYBOARD';
            this.players.push(p1);

            // NPCs for Solo Battle
            if (shipCount > 1) {
                for (let i = 1; i < shipCount; i++) {
                    const spawn = sectors.pop() || { x: Math.random() * WORLD_WIDTH, y: Math.random() * WORLD_HEIGHT };
                    const p = new Player(spawn.x, spawn.y, i + 1, colors[i % colors.length]);
                    this.configurePlayerShields(p);
                    p.isNPC = true;
                    p.initializeNPCLevel(1);
                    p.name = botNames[i % botNames.length] || `BOT ${p.id}`;
                    
                    if (this.botAggressionLevel > 0) {
                        p.aggressionLevel = this.botAggressionLevel;
                        p.rollAccuracy();
                    } else {
                        p.rollAggression();
                    }
                    this.players.push(p);
                }
            } else {
                // Flight Practice: Spawn 7 non-moving dummies
                for (let i = 0; i < 7; i++) {
                    const spawn = sectors.pop() || { x: Math.random() * WORLD_WIDTH, y: Math.random() * WORLD_HEIGHT };
                    const p = new Player(spawn.x, spawn.y, i + 2, colors[(i + 1) % colors.length]);
                    this.configurePlayerShields(p);
                    p.isNPC = true;
                    p.initializeNPCLevel(1);
                    p.isDummy = true; // New property to prevent movement/attack
                    p.name = `DUMMY ${i + 1}`;
                    this.players.push(p);
                }
            }
        } else if (isPvP) {
            const shipCount = customShipCount || 2;
            const s1 = sectors.pop();
            const s2 = sectors.pop();
            const p1 = new Player(s1.x, s1.y, 1, colors[0]);
            const p2 = new Player(s2.x, s2.y, 2, colors[1]);
            this.configurePlayerShields(p1);
            this.configurePlayerShields(p2);
            p1.name = "PLAYER 1";
            p2.name = "PLAYER 2";
            p1.controlMode = 'KEYBOARD';
            p2.controlMode = 'GAMEPAD'; // P2 is always gamepad
            this.players.push(p1, p2);

            // Fill remainder with bots
            for (let i = 2; i < shipCount; i++) {
                const spawn = sectors.pop() || { x: Math.random() * WORLD_WIDTH, y: Math.random() * WORLD_HEIGHT };
                const p = new Player(spawn.x, spawn.y, i + 1, colors[i % colors.length]);
                this.configurePlayerShields(p);
                p.isNPC = true;
                p.initializeNPCLevel(1);
                p.name = botNames[i % botNames.length] || `BOT ${p.id}`;
                
                if (this.botAggressionLevel > 0) {
                    p.aggressionLevel = this.botAggressionLevel;
                    p.rollAccuracy();
                } else {
                    p.rollAggression();
                }
                this.players.push(p);
            }
        }

    }

    isHardcoreActive() {
        return this.gameState === 'ARCADE'
            || (this.gameState !== GAME_MODE.EXPERIMENTAL && this.hardcoreMode);
    }

    getGamepads() {
        const browser = globalThis.navigator;
        if (this.headless || typeof browser?.getGamepads !== 'function') return [];
        try {
            return Array.from(browser.getGamepads() || []).filter(pad => pad && pad.connected !== false);
        } catch {
            // Permissions policy can deny the API in embedded copies of the game.
            return [];
        }
    }

    areTransformationsEnabled() {
        return this.gameState !== GAME_MODE.ARCADE && this.gameState !== GAME_MODE.EXPERIMENTAL;
    }

    findSafePlayerSpawn() {
        let bestSpawn = { x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2 };
        let bestDistance = -1;
        for (let row = 0; row < 9; row++) {
            for (let col = 0; col < 9; col++) {
                const candidate = {
                    x: col * DESIGN_WIDTH + DESIGN_WIDTH / 2,
                    y: row * DESIGN_HEIGHT + DESIGN_HEIGHT / 2
                };
                const blockers = [...this.players.filter(player => !player.isDead && !player.isEliminated), ...this.asteroids, ...this.hazards];
                const minDistance = blockers.reduce((closest, blocker) =>
                    Math.min(closest, Math.hypot(blocker.x - candidate.x, blocker.y - candidate.y)), Infinity);
                if (minDistance > bestDistance) {
                    bestDistance = minDistance;
                    bestSpawn = candidate;
                }
            }
        }
        return bestSpawn;
    }

    spawnArcadeNPC(targetLevel = 0) {
        const spawn = this.findSafePlayerSpawn();
        const id = this.nextArcadeNpcId++;
        const colors = ['#ff00ff', '#ffff00', '#ff0000', '#00ff00', '#0000ff', '#ff8800', '#8800ff', '#ffffff'];
        const player = new Player(spawn.x, spawn.y, id, colors[(id - 2) % colors.length]);
        this.configurePlayerShields(player);
        player.isNPC = true;
        player.name = `ARCADE BOT ${id - 1}`;
        if (this.botAggressionLevel > 0) {
            player.aggressionLevel = this.botAggressionLevel;
            player.rollAccuracy();
        } else {
            player.rollAggression();
        }
        player.initializeNPCLevel(targetLevel);
        this.players.push(player);
        return player;
    }

    spawnArcadeWave(count, targetLevel) {
        const spawned = [];
        for (let index = 0; index < count; index++) {
            const player = this.spawnArcadeNPC(targetLevel);
            if (player) spawned.push(player);
        }
        return spawned;
    }

    restartCurrentGameMode() {
        if (this.gameState === GAME_MODE.EXPERIMENTAL) this.startExperimentalMode();
        else this.returnToMenu();
    }

    startArcadeMode() {
        this.experimentalNewGamePlusCycle = 0;
        this.clearExperimentalState();
        this.closePauseMenu();
        this.hideArcadeGameOver();
        document.getElementById('menu-overlay').classList.add('hidden');
        document.getElementById('main-options-popup').classList.add('hidden');
        this.gameState = 'ARCADE';
        this.arcadeWaveSize = 1;
        this.arcadeSustainEight = false;
        this.nextArcadeReplacementLevel = 9;
        this.arcadeGameOver = false;
        this.arcadeResult = null;
        this.nextArcadeNpcId = 2;
        this.players = [];
        this.projectiles = [];
        this.projectileCompactionPending = false;
        this.vfx = [];
        const spawn = { x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2 };
        const player = new Player(spawn.x, spawn.y, 1, chooseRandomPlayerColor());
        this.configurePlayerShields(player);
        player.name = 'PLAYER 1';
        player.controlMode = 'KEYBOARD';
        this.players.push(player);
        this.spawnInitialAsteroids();
        this.spawnArcadeWave(1, 1);
        this.camera.zoom = DEFAULT_GAMEPLAY_ZOOM;
        this.camera.follow(player);
        Game.prototype.beginGameplayMusic.call(this);
        this.resetMouseLockInput();
    }

    reconcileArcadeNPCs() {
        if (this.gameState !== 'ARCADE' || this.arcadeGameOver) return;
        const livingCount = this.players.filter(player => player.isNPC && !player.isDead && !player.isEliminated).length;
        if (this.arcadeSustainEight) {
            const deficit = Math.max(0, 8 - livingCount);
            for (let index = 0; index < deficit; index++) {
                const replacement = this.spawnArcadeNPC(this.nextArcadeReplacementLevel);
                if (replacement && this.players.includes(replacement)) this.nextArcadeReplacementLevel++;
            }
        } else if (livingCount === 0) {
            this.arcadeWaveSize = Math.min(8, this.arcadeWaveSize + 1);
            this.arcadeSustainEight = this.arcadeWaveSize === 8;
            this.spawnArcadeWave(this.arcadeWaveSize, this.arcadeWaveSize);
        }
    }

    showArcadeGameOver(result) {
        this.arcadeResult = result;
        this.arcadeGameOver = true;
        this.closePauseMenu();
        document.getElementById('arcade-final-level').textContent = String(result.finalLevel);
        document.getElementById('arcade-final-xp').textContent = String(result.totalXP);
        document.getElementById('arcade-final-capsules').textContent = String(result.totalCapsulesGained);
        const overlay = document.getElementById('arcade-game-over');
        overlay.classList.remove('hidden');
        this.setInitialMenuFocus(overlay);
        this.menuCooldown = 0.3;
        this.lastActiveMenuId = overlay.id;
    }

    hideArcadeGameOver() {
        document.getElementById('arcade-game-over').classList.add('hidden');
    }

    spawnRemotePlayer(x, y, networkId, color = '#00ffff') {
        const p = new Player(x, y, 3, color);
        p.networkId = networkId;
        
        // Apply the Arena shield capacity and reset recharge progress.
        this.configurePlayerShields(p);

        this.players.push(p);
        return p;
    }

    spawnRemoteProjectiles(data) {
        if (!data?.ownerId || !Array.isArray(data.shots)) return;

        let owner = this.players.find(
            (player) => player.networkId === data.ownerId,
        );

        // A fire Broadcast can arrive before the first movement Broadcast.
        // Create the remote ship instead of dropping the projectile.
        if (!owner) {
            const firstShot = data.shots[0];
            owner = this.spawnRemotePlayer(
                firstShot?.x || WORLD_WIDTH / 2,
                firstShot?.y || WORLD_HEIGHT / 2,
                data.ownerId,
                data.ownerColor,
            );
        }

        const elapsedSeconds = Math.max(
            0,
            Math.min(0.25, (Date.now() - data.firedAt) / 1000),
        );

        for (const shot of data.shots) {
            const projectile = new Projectile(
                shot.x,
                shot.y,
                shot.vx,
                shot.vy,
                shot.color || owner.color,
            );

            Object.assign(projectile, {
                radius: shot.radius,
                lifeSpan: shot.lifeSpan,
                canWrap: shot.canWrap,
                isLaser: shot.isLaser,
                isGhost: shot.isGhost,
                isMissile: shot.isMissile,
                isDecoy: shot.isDecoy,
                isTentacle: shot.isTentacle,
                isSkinnyMissile: shot.isSkinnyMissile,
                isOrbital: shot.isOrbital,
                orbitalAngle: shot.orbitalAngle,
                orbitalDistance: shot.orbitalDistance,
                aoeRadius: shot.aoeRadius,
                tentacleLength: shot.tentacleLength,
                maxTentacleLength: shot.maxTentacleLength,
                tentaclePhase: shot.tentaclePhase,
                rotation: shot.rotation,
                owner,
            });

            if (!projectile.isMissile && !projectile.isTentacle && !projectile.isOrbital) {
                projectile.x += projectile.vx * elapsedSeconds;
                projectile.y += projectile.vy * elapsedSeconds;
                projectile.lifeSpan -= elapsedSeconds;
            }

            if (projectile.lifeSpan > 0 || projectile.isMissile || projectile.isTentacle) {
                this.projectiles.push(projectile);
            }
        }

        const firstShot = data.shots[0];
        if (firstShot) {
            this.audio.playSpatial(
                'laser_fire',
                firstShot.x,
                firstShot.y,
                this.getActiveCameras(),
                WORLD_WIDTH,
                WORLD_HEIGHT,
            );
        }
    }

    spawnInitialAsteroids() {
        this.asteroids = [];
        this.hazards = [];
        const targets = getArenaPopulationTargets(
            this.asteroidDensityLevel,
            this.debrisDensityLevel,
            this.satelliteDensityLevel
        );
        for (let i = 0; i < targets.asteroids; i++) {
            this.spawnAsteroid('large');
        }

        for (let i = 0; i < targets.debris; i++) {
            this.spawnSpaceDebris();
        }

        for (let i = 0; i < targets.satellites; i++) {
            this.spawnSatellite();
        }
    }

    spawnSpaceDebris(roomId = null, options = {}) {
        const experimentalRoomId = roomId || this.experimentalRooms?.[0]?.id;
        const hasPosition = Number.isFinite(options.x) && Number.isFinite(options.y);
        const spawn = hasPosition ? options : this.gameState === GAME_MODE.EXPERIMENTAL
            ? this.findExperimentalSpawn(36, this.players, experimentalRoomId)
            : { x: Math.random() * WORLD_WIDTH, y: Math.random() * WORLD_HEIGHT };
        const debris = new SpaceDebris(spawn.x, spawn.y);
        if (Number.isFinite(options.vx)) debris.vx = options.vx;
        if (Number.isFinite(options.vy)) debris.vy = options.vy;
        if (this.gameState === GAME_MODE.EXPERIMENTAL) debris.roomId = experimentalRoomId;
        this.hazards.push(debris);
        Game.prototype.indexExperimentalEntity.call(this, 'hazards', debris);
        return debris;
    }

    spawnSatellite(roomId = null) {
        const experimentalRoomId = roomId || this.experimentalRooms?.[0]?.id;
        const spawn = this.gameState === GAME_MODE.EXPERIMENTAL
            ? this.findExperimentalSpawn(32, this.players, experimentalRoomId)
            : { x: Math.random() * WORLD_WIDTH, y: Math.random() * WORLD_HEIGHT };
        const satellite = new Satellite(spawn.x, spawn.y);
        if (this.gameState === GAME_MODE.EXPERIMENTAL) satellite.roomId = experimentalRoomId;
        this.hazards.push(satellite);
        Game.prototype.indexExperimentalEntity.call(this, 'hazards', satellite);
    }

    spawnAsteroid(size, x, y, roomId = null, orbitConfig = null) {
        let attempts = 0;
        const maxAttempts = 50;
        const experimentalRoomId = roomId || this.experimentalRooms?.[0]?.id;
        
        if (x === undefined || y === undefined) {
            if (this.gameState === GAME_MODE.EXPERIMENTAL) {
                const spawn = this.findExperimentalSpawn(size === 'large' ? 80 : size === 'medium' ? 45 : 20, this.players, experimentalRoomId);
                x = spawn.x;
                y = spawn.y;
            } else {
                while (attempts < maxAttempts) {
                    x = Math.random() * WORLD_WIDTH;
                    y = Math.random() * WORLD_HEIGHT;
                    let tooClose = false;
                    // Don't spawn too close to players
                    for (let p of this.players) {
                        const dist = Math.hypot(x - p.x, y - p.y);
                        if (dist < 400) {
                            tooClose = true;
                            break;
                        }
                    }
                    if (!tooClose) break;
                    attempts++;
                }
            }
        }
        
        const asteroid = new Asteroid(x, y, size);
        if (orbitConfig && size === 'large') asteroid.configureOrbit(orbitConfig);
        if (this.gameState === GAME_MODE.EXPERIMENTAL) asteroid.roomId = experimentalRoomId;
        this.asteroids.push(asteroid);
        Game.prototype.indexExperimentalEntity.call(this, 'asteroids', asteroid);
        if (size === 'large') Game.prototype.rollSpraakSpawn.call(this, asteroid);
        return asteroid;
    }

    rollSpraakSpawn(asteroid, random = Math.random) {
        if (this.gameState !== GAME_MODE.EXPERIMENTAL
            || !(asteroid instanceof Asteroid) || asteroid.size !== 'large'
            || random() >= SPRAAK_SPAWN_CHANCE) return null;
        return Game.prototype.spawnSpraak.call(this, asteroid, null, random);
    }

    spawnSpraak(anchor, level = null, random = Math.random) {
        if (!anchor) return null;
        const angle = random() * Math.PI * 2;
        const room = Game.prototype.getExperimentalRoom.call(this, anchor.roomId);
        const spraak = new Spraak(
            anchor.x,
            anchor.y,
            room?.spraakLevel ?? level ?? 1,
            random
        );
        const distance = (anchor.radius || 80) + spraak.radius + 55;
        const positionAt = heading => ({
            x: anchor.x + Math.cos(heading) * distance, y: anchor.y + Math.sin(heading) * distance
        });
        let position = positionAt(angle);
        const defensive = spraak.disposition === SPRAAK_DISPOSITION.DEFENSIVE;
        if (room?.roomNumber > 1 || (room && defensive)) {
            const positions = Array.from({ length: 8 }, (_, index) => positionAt(angle + index * Math.PI / 4));
            const clearOfWalls = point => isExperimentalSpawnClear(room, point, spraak.radius);
            if (defensive) {
                const rocks = Game.prototype.getExperimentalAreaEntities.call(this, room.id, 'asteroids');
                position = positions.find(point => (!room.bounds || clearOfWalls(point)) && rocks.every(rock =>
                    rock.isDestroyed || rock.size === 'small'
                    || Math.hypot(point.x - rock.x, point.y - rock.y) >= spraak.radius + rock.radius)) ?? position;
            }
            if (room.roomNumber > 1 && !clearOfWalls(position)) {
                position = positions.find(clearOfWalls)
                    ?? Game.prototype.findExperimentalSpawn.call(this, spraak.radius, [], room.id, { requireValid: true });
                if (!position) return null;
            }
        }
        Object.assign(spraak, position);
        spraak.id = Math.max(1, ...this.players.map(player => player.id || 0)) + 1;
        spraak.roomId = anchor.roomId || this.experimentalRooms?.[0]?.id;
        spraak.clusterAnchor = anchor;
        this.players.push(spraak);
        Game.prototype.indexExperimentalEntity.call(this, 'players', spraak);
        return spraak;
    }

    getRpgAsteroidClusters(roomId = null) {
        const room = Game.prototype.getExperimentalRoom.call(this, roomId) || this.experimentalRooms?.[0];
        return room ? getRpgAsteroidClusters(room.bounds) : [];
    }

    createRpgOrbitConfig(clusterId, roomId = null) {
        const clusters = Game.prototype.getRpgAsteroidClusters.call(this, roomId);
        const cluster = clusters.find(candidate => candidate.id === clusterId) || clusters[0];
        if (!cluster) return null;
        const between = ([minimum, maximum]) => minimum + Math.random() * (maximum - minimum);
        const speed = 0.015 + Math.random() * 0.035;
        const orbit = {
            clusterId: cluster.id,
            centerX: cluster.centerX,
            centerY: cluster.centerY,
            radiusX: between(cluster.radiusX),
            radiusY: between(cluster.radiusY),
            phase: Math.random() * Math.PI * 2,
            angularSpeed: (Math.random() < 0.5 ? -1 : 1) * speed
        };
        const room = Game.prototype.getExperimentalRoom.call(this, roomId) || this.experimentalRooms[0];
        const center = { x: orbit.centerX, y: orbit.centerY };
        if (!room || !(room.roomNumber > 1)
            || isExperimentalSpawnClear(room, center, Math.max(orbit.radiusX, orbit.radiusY) + LARGE_ASTEROID_RADIUS)) {
            return orbit;
        }

        // Use a smaller orbit inside the same field if the full orbit overlaps cover.
        const { left, right, top, bottom } = room.spawnRegion;
        const midX = (left + right) / 2;
        const midY = (top + bottom) / 2;
        const region = cluster.id === 'top-right'
            ? { left: midX, right, top, bottom: midY }
            : { left, right: midX, top: midY, bottom };
        const radiusX = 120;
        const radiusY = 80;
        const position = Game.prototype.findExperimentalSpawn.call(this, LARGE_ASTEROID_RADIUS + radiusX, [], room.id,
            { region, requireValid: true });
        return position ? { ...orbit, centerX: position.x, centerY: position.y, radiusX, radiusY } : null;
    }

    spawnRpgLargeAsteroid(clusterId, roomId = null) {
        const orbit = Game.prototype.createRpgOrbitConfig.call(this, clusterId, roomId);
        return orbit ? this.spawnAsteroid('large', orbit.centerX, orbit.centerY, roomId, orbit) : null;
    }

    spawnDebrisBurst(x, y, roomId, count = 1) {
        const spawned = [];
        for (let index = 0; index < count; index++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = 70 + Math.random() * 90;
            spawned.push(this.spawnSpaceDebris(roomId, {
                x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed
            }));
        }
        return spawned;
    }

    bindEvents() {
        window.addEventListener('resize', () => this.resize());
        window.addEventListener('keydown', (e) => {
            this.audio.unlock();
            if (this.isShopMenuOpen) {
                if (e.code === 'Escape' && !e.repeat) this.closeAdventureShop();
                return;
            }
            const target = e.target;
            const isEditable = target?.isContentEditable || target?.matches?.('input, textarea, select, [role="textbox"]');
            if (e.code === 'KeyM' && this.gameState === GAME_MODE.EXPERIMENTAL) {
                const isShortcut = e.altKey || e.ctrlKey || e.metaKey;
                if (!e.repeat && !isEditable && !isShortcut && this.toggleWorldMap()) e.preventDefault();
                return;
            }
            if (this.coopViewActive) return;
            if (e.code === 'Tab') {
                if (this.canAcceptGameplayInput() && !isEditable) {
                    if (!e.repeat) this.keys.Tab = true;
                    e.preventDefault();
                } else {
                    this.keys.Tab = false;
                }
                return;
            }
            if (isEditable) return;
            if (this.gameState === 'SPLASH') {
                this.advanceFromSplash();
                return;
            }
            if (e.code === 'Escape' && !e.repeat && this.isInGameplayState()) {
                if (this.activeModal === 'quit') this.closeQuitConfirmation();
                else this.togglePauseMenu();
                return;
            }
            if (!this.canAcceptGameplayInput()) return;
            if (this.gameState === GAME_MODE.EXPERIMENTAL) {
                const action = KEYBOARD_PILOT_ACTIONS[e.code];
                if (action) {
                    e.preventDefault();
                    if (e.repeat || this.keys[e.code]) return;
                    if (e.code === 'Space' && this.openAdventureShop()) return;
                    this.pilotInput.queue(action);
                }
                if (!e.repeat) this.keys[e.code] = true;
                return;
            }
            this.keys[e.code] = true;
            if (e.code === 'KeyE' && !e.repeat && this.isInGameplayState()) {
                Game.prototype.handleMissileFire.call(this, 1);
                e.preventDefault();
            }
            if (e.code === 'KeyR' && !e.repeat && this.isInGameplayState()) {
                Game.prototype.handleManualReload.call(this, 1);
                e.preventDefault();
            }
            if (Game.prototype.handleLevelUpgradeKey.call(this, e.code)) {
                e.preventDefault();
                return;
            }
            if (!e.repeat && Game.prototype.handleUtilityKeyDown.call(this, e.code)) {
                e.preventDefault();
            }
        });
        window.addEventListener('keyup', (e) => this.keys[e.code] = false);
        window.addEventListener('mousemove', (e) => {
            if (e.sourceCapabilities?.firesTouchEvents) return;
            this.cursorVisible = true;
            this.updateMouseAimPosition(e);
            if (this.canAcceptGameplayInput()) this.pilotInput.moveMouse(e.clientX, e.clientY);

            if (this.domCursor) {
                this.domCursor.style.left = `${e.clientX}px`;
                this.domCursor.style.top = `${e.clientY}px`;
                this.domCursor.style.display = this.shouldHideMouseCursor() ? 'none' : 'block';
            }
        });
        window.addEventListener('mousedown', (e) => {
            if (this.coopViewActive || e.sourceCapabilities?.firesTouchEvents) return;
            if (this.gameState === 'SPLASH') {
                this.advanceFromSplash();
                return;
            }
            if (!this.canAcceptGameplayInput() || e.target !== this.canvas) return;
            this.updateMouseAimPosition(e);
            if (e.button === 0) {
                const selection = this.hud.getLevelUpgradeAt(this.mouse.x, this.mouse.y, this.players, this.gameState === 'PVP');
                if (selection) selection.player.applyLevelUpgrade(selection.choice);
                else this.mouse.clicked = true;
            }
            if (e.button === 2 && !this.mouse.m2Held) {
                if (this.gameState === GAME_MODE.EXPERIMENTAL) {
                    this.mouseLockActions.push({ point: { x: this.mouse.x, y: this.mouse.y } });
                } else if (this.mouse.m2Released && !this.touch.persistentLock) {
                    this.players[0]?.clearAimLock('mouse');
                }
                this.mouse.m2Released = false;
                this.mouse.m2Held = true;
                this.mouse.m2Pressed = true;
            }
            this.audio.unlock();
        });
        window.addEventListener('mouseup', (e) => {
            if (e.sourceCapabilities?.firesTouchEvents) return;
            if (e.button === 0) this.mouse.clicked = false;
            if (e.button === 2) {
                const wasHeld = this.mouse.m2Held;
                this.mouse.m2Held = false;
                this.mouse.m2Released = wasHeld;
                if (wasHeld && this.gameState === GAME_MODE.EXPERIMENTAL) {
                    if (this.mouseLockActions.at(-1)?.point) this.mouseLockActions.pop();
                    this.mouseLockActions.push({ point: null });
                }
            }
        });
        // Track pointer modality for control hints, including touch on hybrid devices.
        window.addEventListener('pointerdown', (e) => {
            this.hudPointerType = e.pointerType;
        });
        window.addEventListener('pointermove', (e) => {
            if (e.pointerType === 'mouse') this.hudPointerType = 'mouse';
        });
        this.canvas.addEventListener('pointerdown', (e) => this.handleTouchPointerDown(e));
        this.canvas.addEventListener('pointermove', (e) => this.handleTouchPointerMove(e));
        this.canvas.addEventListener('pointerup', (e) => this.handleTouchPointerEnd(e));
        this.canvas.addEventListener('pointercancel', (e) => this.handleTouchPointerEnd(e));
        window.addEventListener('blur', () => {
            this.localInputSuspended = true;
            this.resetLockInputs();
        });
        window.addEventListener('focus', () => { this.localInputSuspended = false; });
        window.addEventListener('gamepaddisconnected', ({ gamepad }) => {
            for (const sample of this.menuControllerButtons.values()) {
                if (sample.index === gamepad.index) sample.index = undefined;
            }
            if (!this.coopViewActive && this.pilotInput.disconnect(gamepad)) {
                this.players[0]?.resetControllerAimLock(true);
            }
        });
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) this.resetLockInputs();
        });

        // Menu buttons
        document.getElementById('btn-experimental-start').addEventListener('click', () => {
            this.showExperimentalProfileSelection();
        });
        document.getElementById('btn-experimental-profile-play').addEventListener('click', () => {
            this.playSelectedExperimentalProfile();
        });
        document.getElementById('btn-experimental-profile-change').addEventListener('click', () => {
            this.closeExperimentalProfileActions();
        });
        document.getElementById('btn-experimental-profile-delete').addEventListener('click', () => {
            this.openExperimentalProfileDeleteConfirmation();
        });
        document.getElementById('btn-profile-delete-confirm').addEventListener('click', () => {
            this.deleteSelectedExperimentalProfile();
        });
        document.getElementById('btn-profile-delete-cancel').addEventListener('click', () => {
            this.closeExperimentalProfileDeleteConfirmation();
        });
        document.getElementById('btn-experimental-profile-cancel').addEventListener('click', () => {
            this.hideExperimentalProfileNameEntry();
        });
        document.getElementById('btn-experimental-profile-create').addEventListener('click', () => {
            this.createSelectedExperimentalProfile();
        });
        document.getElementById('experimental-profile-name').addEventListener('keydown', event => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            this.createSelectedExperimentalProfile();
        });
        document.getElementById('btn-experimental-profile-back').addEventListener('click', () => {
            this.hideExperimentalProfileNameEntry();
            document.getElementById('experimental-profile-menu').classList.add('hidden');
            document.getElementById('experimental-profile-actions').classList.add('hidden');
            document.getElementById('profile-delete-confirmation').classList.add('hidden');
            document.getElementById('main-menu').classList.remove('hidden');
            this.menuIndex = 0;
            this.lastActiveMenuId = 'main-menu';
        });


        document.getElementById('btn-arcade-play').addEventListener('click', () => {
            document.getElementById('arcade-menu').classList.add('hidden');
            this.startArcadeMode();
        });
        document.getElementById('btn-arcade-back').addEventListener('click', () => {
            document.getElementById('arcade-menu').classList.add('hidden');
            document.getElementById('main-menu').classList.remove('hidden');
            this.menuIndex = 0;
            this.lastActiveMenuId = 'main-menu';
        });



        document.getElementById('btn-solo-back').addEventListener('click', () => {
            document.getElementById('solo-menu').classList.add('hidden');
            document.getElementById('main-menu').classList.remove('hidden');
            
            // The shared setup screen intentionally has no title; its selected
            // arena card identifies the current mode instead.
        });

        // General Options handlers
        const refreshAudioOptionButtons = () => {
            const musicLevel = this.audio.getMusicVolumeLevel();
            const sfxLevel = this.audio.getSfxVolumeLevel();
            document.querySelectorAll('.music-volume-btn').forEach(btn => {
                btn.classList.toggle('selected', parseInt(btn.dataset.musicLevel) === musicLevel);
            });
            document.querySelectorAll('.sfx-volume-btn').forEach(btn => {
                btn.classList.toggle('selected', parseInt(btn.dataset.sfxLevel) === sfxLevel);
            });
        };

        const refreshHardcoreOptionButtons = () => {
            document.querySelectorAll('.hardcore-btn').forEach(btn => {
                const enabled = btn.dataset.hardcore === 'true';
                btn.classList.toggle('selected', enabled === this.hardcoreMode);
                btn.setAttribute('aria-pressed', String(enabled === this.hardcoreMode));
            });
        };

        const refreshMovementAxisOptionButtons = () => {
            document.querySelectorAll('.movement-axis-btn').forEach(btn => {
                const selected = btn.dataset.movementAxis === this.movementAxisMode;
                btn.classList.toggle('selected', selected);
                btn.setAttribute('aria-pressed', String(selected));
            });
        };

        document.getElementById('btn-main-options-open').addEventListener('click', () => {
            this.optionsOpenedFromPause = false;

            const popup = document.getElementById('main-options-popup');
            popup.classList.remove('hidden');
            popup.querySelectorAll('.focused').forEach(el => el.classList.remove('focused'));
            refreshAudioOptionButtons();
            refreshMovementAxisOptionButtons();

            document.querySelectorAll('.cursor-option-btn').forEach(btn => {
                btn.classList.toggle(
                    'selected',
                    parseInt(btn.dataset.cursor, 10) === this.selectedCursorStyle
                );
            });

            this.menuIndex = 0;
            this.lastActiveMenuId = null;
        });

        document.getElementById('btn-main-options-back').addEventListener('click', () => {
            const popup = document.getElementById('main-options-popup');
            popup.classList.add('hidden');
            popup.querySelectorAll('.focused').forEach(el => el.classList.remove('focused'));

            if (this.optionsOpenedFromPause) {
                // The main options popup lives inside menu-overlay, so hide the
                // overlay again before restoring the separate pause-menu layer.
                document.getElementById('menu-overlay').classList.add('hidden');
                document.getElementById('pause-menu').classList.remove('hidden');
                this.isPauseMenuOpen = true;
                this.optionsOpenedFromPause = false;
                this.pauseMenuCooldown = 0.3;
            }

            this.menuIndex = 0;
            this.lastActiveMenuId = null;
        });


        document.getElementById('btn-help-open').addEventListener('click', () => {
            const optionsPopup = document.getElementById('main-options-popup');
            const helpPopup = document.getElementById('help-popup');
            optionsPopup.classList.add('hidden');
            optionsPopup.querySelectorAll('.focused').forEach(el => el.classList.remove('focused'));
            helpPopup.classList.remove('hidden');
            this.setInitialMenuFocus(helpPopup, document.getElementById('btn-help-back'));
            this.menuCooldown = 0.3;
            this.lastActiveMenuId = helpPopup.id;
        });

        document.getElementById('btn-help-back').addEventListener('click', () => {
            const helpPopup = document.getElementById('help-popup');
            const optionsPopup = document.getElementById('main-options-popup');
            helpPopup.classList.add('hidden');
            helpPopup.querySelectorAll('.focused').forEach(el => el.classList.remove('focused'));
            optionsPopup.classList.remove('hidden');
            this.setInitialMenuFocus(optionsPopup, document.getElementById('btn-help-open'));
            this.menuCooldown = 0.3;
            this.lastActiveMenuId = optionsPopup.id;
        });

        document.querySelectorAll('.music-volume-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                this.audio.setMusicVolumeLevel(parseInt(btn.dataset.musicLevel));
                refreshAudioOptionButtons();
            });
        });

        document.querySelectorAll('.sfx-volume-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                this.audio.setSfxVolumeLevel(parseInt(btn.dataset.sfxLevel));
                refreshAudioOptionButtons();
            });
        });

        document.querySelectorAll('.movement-axis-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                this.setMovementAxisMode(btn.dataset.movementAxis);
                refreshMovementAxisOptionButtons();
            });
        });

        document.querySelectorAll('.hardcore-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                this.hardcoreMode = btn.dataset.hardcore === 'true';
                refreshHardcoreOptionButtons();
            });
        });

        // Arena Options Handlers
        document.getElementById('btn-options-open').addEventListener('click', () => {
            document.getElementById('options-popup').classList.remove('hidden');
            // Refresh button states in popup
            document.querySelectorAll('.density-btn').forEach(btn => {
                const val = parseInt(btn.getAttribute('data-density'));
                if (val === this.asteroidDensityLevel) btn.classList.add('selected');
                else btn.classList.remove('selected');
            });
            document.querySelectorAll('.debris-btn').forEach(btn => {
                const val = parseInt(btn.getAttribute('data-debris'));
                if (val === this.debrisDensityLevel) btn.classList.add('selected');
                else btn.classList.remove('selected');
            });
            document.querySelectorAll('.satellite-btn').forEach(btn => {
                const val = parseInt(btn.getAttribute('data-satellite'));
                if (val === this.satelliteDensityLevel) btn.classList.add('selected');
                else btn.classList.remove('selected');
            });
            document.querySelectorAll('.aggression-btn').forEach(btn => {
                const val = parseInt(btn.getAttribute('data-aggression'));
                if (val === this.botAggressionLevel) btn.classList.add('selected');
                else btn.classList.remove('selected');
            });
            document.querySelectorAll('.shield-btn').forEach(btn => {
                const val = parseInt(btn.getAttribute('data-shield'));
                if (val === this.startingShieldCharges) btn.classList.add('selected');
                else btn.classList.remove('selected');
            });
            document.querySelectorAll('.recharge-btn').forEach(btn => {
                const val = parseInt(btn.getAttribute('data-recharge'));
                if (val === this.shieldRechargeRate) btn.classList.add('selected');
                else btn.classList.remove('selected');
            });
            refreshHardcoreOptionButtons();
            document.querySelectorAll('.cursor-option-btn').forEach(btn => {
                const val = parseInt(btn.getAttribute('data-cursor'));
                if (val === this.selectedCursorStyle) btn.classList.add('selected');
                else btn.classList.remove('selected');
            });
            this.updateAggressionLabel(this.botAggressionLevel);
        });

        document.getElementById('btn-options-back').addEventListener('click', () => {
            document.getElementById('options-popup').classList.add('hidden');
        });

        document.querySelectorAll('.cursor-option-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                this.selectedCursorStyle = parseInt(btn.getAttribute('data-cursor'));
                document.querySelectorAll('.cursor-option-btn').forEach(b => b.classList.remove('selected'));
                btn.classList.add('selected');
                this.updateCursorVisuals();
            });
        });

        document.querySelectorAll('.density-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                this.asteroidDensityLevel = parseInt(btn.getAttribute('data-density'));
                document.querySelectorAll('.density-btn').forEach(b => b.classList.remove('selected'));
                btn.classList.add('selected');
            });
        });

        document.querySelectorAll('.debris-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                this.debrisDensityLevel = parseInt(btn.getAttribute('data-debris'));
                document.querySelectorAll('.debris-btn').forEach(b => b.classList.remove('selected'));
                btn.classList.add('selected');
            });
        });

        document.querySelectorAll('.satellite-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                this.satelliteDensityLevel = parseInt(btn.getAttribute('data-satellite'));
                document.querySelectorAll('.satellite-btn').forEach(b => b.classList.remove('selected'));
                btn.classList.add('selected');
            });
        });

        document.querySelectorAll('.aggression-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                this.botAggressionLevel = parseInt(btn.getAttribute('data-aggression'));
                document.querySelectorAll('.aggression-btn').forEach(b => b.classList.remove('selected'));
                btn.classList.add('selected');
                this.updateAggressionLabel(this.botAggressionLevel);
            });
        });

        document.querySelectorAll('.shield-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                this.startingShieldCharges = parseInt(btn.getAttribute('data-shield'));
                document.querySelectorAll('.shield-btn').forEach(b => b.classList.remove('selected'));
                btn.classList.add('selected');
            });
        });

        document.querySelectorAll('.recharge-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                this.shieldRechargeRate = parseInt(btn.getAttribute('data-recharge'));
                document.querySelectorAll('.recharge-btn').forEach(b => b.classList.remove('selected'));
                btn.classList.add('selected');
            });
        });

        document.getElementById('btn-solo-join').addEventListener('click', () => {
            const botCount = this.selectedBotCount ?? 0;
            if (this.pendingMode === 'SOLO' && botCount === 0) {
                document.getElementById('botless-popup').classList.remove('hidden');
            } else {
                const totalShips = this.pendingMode === 'PVP' ? botCount + 2 : botCount + 1;
                this.startGame(this.pendingMode, totalShips);
            }
        });



        document.getElementById('btn-botless-back').addEventListener('click', () => {
            document.getElementById('botless-popup').classList.add('hidden');
        });

        // Bot count selection for Solo/PVP Arena
        document.querySelectorAll('.bot-count-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const count = parseInt(btn.getAttribute('data-bot-count'));
                
                if (this.selectedBotCount === count) {
                    this.selectedBotCount = 0;
                    btn.classList.remove('selected');
                } else {
                    this.selectedBotCount = count;
                    document.querySelectorAll('.bot-count-btn').forEach(b => b.classList.remove('selected'));
                    btn.classList.add('selected');
                }
                
                this.updateSoloMockLobby(this.selectedBotCount);
                e.stopPropagation();
            });
        });

        // UI Swap Checkbox logic removed for PVP/Solo per request
        const swapCheckbox = document.getElementById('swap-ui-checkbox');
        if (swapCheckbox) {
            swapCheckbox.addEventListener('change', (e) => {
                this.swapUI = e.target.checked;
            });
        }

        // Floating pause menu buttons
        document.getElementById('btn-pause-continue').addEventListener('click', () => {
            this.closePauseMenu();
        });

        document.getElementById('btn-pause-options').addEventListener('click', () => {
            this.optionsOpenedFromPause = true;

            const pauseMenu = document.getElementById('pause-menu');
            pauseMenu.classList.add('hidden');
            pauseMenu.querySelectorAll('.focused').forEach(el => el.classList.remove('focused'));

            // main-options-popup is a child of menu-overlay. Gameplay keeps
            // menu-overlay hidden, so reveal that layer before showing the popup.
            document.getElementById('menu-overlay').classList.remove('hidden');

            const popup = document.getElementById('main-options-popup');
            popup.classList.remove('hidden');
            popup.querySelectorAll('.focused').forEach(el => el.classList.remove('focused'));

            refreshAudioOptionButtons();

            document.querySelectorAll('.cursor-option-btn').forEach(btn => {
                btn.classList.toggle(
                    'selected',
                    parseInt(btn.dataset.cursor, 10) === this.selectedCursorStyle
                );
            });

            this.menuIndex = 0;
            this.lastActiveMenuId = null;
        });

        document.getElementById('btn-pause-quit').addEventListener('click', () => {
            this.openQuitConfirmation(document.getElementById('btn-pause-quit'));
        });

        document.getElementById('btn-arcade-replay').addEventListener('click', () => {
            this.restartCurrentGameMode();
        });

        document.getElementById('btn-arcade-menu').addEventListener('click', () => {
            this.openQuitConfirmation(document.getElementById('btn-arcade-menu'));
        });

        document.getElementById('btn-quit-yes').addEventListener('click', () => this.confirmQuit());
        document.getElementById('btn-quit-no').addEventListener('click', () => this.closeQuitConfirmation());
        const shopMenu = document.getElementById('adventure-shop-menu');
        const shopActions = {
            'data-shop-weapon': 'weapon', 'data-shop-select-weapon': 'select',
            'data-shop-utility': 'utility', 'data-ship-modification': 'modify'
        };
        for (const [attribute, kind] of Object.entries(shopActions)) {
            shopMenu.querySelectorAll(`[${attribute}]`).forEach(button => button.addEventListener('click', () => {
                if (this.isShopMenuOpen) this.handleAdventureShopAction(kind, button.getAttribute(attribute));
            }));
        }
        shopMenu.querySelectorAll('[data-shop-tab]').forEach(button => button.addEventListener('click', () => {
            this.selectAdventureShopTab(button.dataset.shopTab);
        }));
        shopMenu.addEventListener('keydown', event => {
            const step = event.code === 'ArrowLeft' ? -1 : event.code === 'ArrowRight' ? 1 : 0;
            if (!step || !event.target.dataset.shopTab) return;
            const tabs = Array.from(shopMenu.querySelectorAll('[data-shop-tab]'));
            const next = tabs[(tabs.indexOf(event.target) + step + tabs.length) % tabs.length];
            event.preventDefault();
            this.selectAdventureShopTab(next.dataset.shopTab);
        });
        document.getElementById('btn-adventure-shop-close').addEventListener('click', () => this.closeAdventureShop());
        document.getElementById('btn-adventure-shop-open').addEventListener('click', () => this.openAdventureShop());
        // Transformation Kills Logic
        const transValueEl = document.getElementById('trans-value');
        const transIncBtn = document.getElementById('trans-inc');
        const transDecBtn = document.getElementById('trans-dec');

        if (transValueEl && transIncBtn && transDecBtn) {
            const updateTrans = () => {
                transValueEl.innerText = this.transformationKills;
            };

            transIncBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (this.transformationKills < 100) {
                    this.transformationKills++;
                    updateTrans();
                }
            });

            transDecBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (this.transformationKills > 1) {
                    this.transformationKills--;
                    updateTrans();
                }
            });
        }
    }

    setMovementAxisMode(mode) {
        if (!Object.values(MOVEMENT_AXIS_MODE).includes(mode)) return false;
        this.movementAxisMode = mode;
        return true;
    }

    updateAggressionLabel(val) {
        const labels = {
            0: 'Random<br><span style="font-size: 0.8rem; font-weight: normal; color: #888;">(random bot aggression every spawn)</span>',
            1: "Timmy",
            2: "Gus",
            3: "Norman",
            4: "Viper",
            5: "Zorka"
        };
        const el = document.getElementById('aggression-label');
        if (el) el.innerHTML = labels[val] || labels[0];
    }

    isInGameplayState() {
        return !this.coopViewActive && this.gameState !== 'MENU' && this.gameState !== 'SPLASH' && !this.arcadeGameOver;
    }

    getHumanPlayer() {
        return (this.players || []).find(player => !player.isNPC) || null;
    }

    canUseAdventureShop(player = Game.prototype.getHumanPlayer.call(this)) {
        return this.gameState === GAME_MODE.EXPERIMENTAL && Boolean(player)
            && !player.isNPC && !player.isDead && !player.isEliminated
            && player.roomId === ADVENTURE_SHOP.roomId
            && Math.hypot(player.x - ADVENTURE_SHOP.x, player.y - ADVENTURE_SHOP.y) <= ADVENTURE_SHOP.radius;
    }

    canTransactAdventureShop(player) {
        return !this.coopViewActive && (this.coopPilots ? this.coopPilots.has(player) : this.isShopMenuOpen)
            && Game.prototype.canUseAdventureShop.call(this, player);
    }

    isAdventureShopAvailable() {
        return this.coopViewActive ? this.coopShopAvailable : this.canUseAdventureShop();
    }

    openAdventureShop() {
        if (!this.isAdventureShopAvailable() || this.isShopMenuOpen
            || this.isPauseMenuOpen || this.activeModal || this.optionsOpenedFromPause) return false;
        this.resetLockInputs();
        this.isShopMenuOpen = true;
        this.renderedShopState = null;
        document.getElementById('btn-adventure-shop-open').hidden = true;
        document.getElementById('adventure-shop-menu').classList.remove('hidden');
        this.refreshAdventureShop();
        this.selectAdventureShopTab('weapons');
        return true;
    }

    closeAdventureShop() {
        if (!this.isShopMenuOpen) return;
        this.isShopMenuOpen = false;
        document.getElementById('adventure-shop-menu').classList.add('hidden');
        this.canvas.focus();
    }

    selectAdventureShopTab(tab) {
        const menu = document.getElementById('adventure-shop-menu');
        for (const button of menu.querySelectorAll('[data-shop-tab]')) {
            const selected = button.dataset.shopTab === tab;
            button.setAttribute('aria-selected', String(selected));
            button.tabIndex = selected ? 0 : -1;
        }
        for (const panel of menu.querySelectorAll('[data-shop-panel]')) {
            panel.classList.toggle('hidden', panel.dataset.shopPanel !== tab);
        }
        this.setInitialMenuFocus(menu, menu.querySelector(`[data-shop-tab="${tab}"]`))?.focus();
    }

    updateAdventureShop(dt) {
        const available = this.isAdventureShopAvailable();
        const controlsAvailable = !this.localInputSuspended && !document.hidden;
        const canOpen = available && controlsAvailable && !this.isPauseMenuOpen && !this.activeModal && !this.optionsOpenedFromPause;
        document.getElementById('btn-adventure-shop-open').hidden = !canOpen || this.isShopMenuOpen;

        const pad = Array.from(this.getGamepads()).find(Boolean);
        const pressed = this.readControllerMenuPress(pad, 0);
        if (this.isShopMenuOpen) {
            if (!available) this.closeAdventureShop();
            else {
                this.refreshAdventureShop();
                if (controlsAvailable) this.updateMenuNavigation(dt, pressed);
            }
        } else if (canOpen && pressed) {
            this.openAdventureShop();
        }
    }

    handleAdventureShopAction(kind, product, player = Game.prototype.getHumanPlayer.call(this)) {
        if (this.coopViewActive) return this.sendCoopShopAction?.(`${kind}:${product}`);
        if (kind === 'weapon') return this.handleAdventureWeaponIntent(product, player);
        if (kind === 'select') return this.handleAdventureWeaponSelection(product, player);
        if (kind === 'utility') return this.handleUtilityShopIntent(product, player);
        if (kind === 'modify') return this.handleShipModificationIntent(product, player);
        return false;
    }

    refreshAdventureShop() {
        const player = this.getHumanPlayer();
        if (!player) return;
        const state = JSON.stringify([player.scrap, player.equippedPrimaryGun,
            player.weaponPurchaseTiers, player.purchasedUtilities, player.shipUpgrades]);
        if (state === this.renderedShopState) return;
        this.renderedShopState = state;
        document.getElementById('adventure-shop-balance').textContent = `Scrap - ${player.scrap}`;
        this.refreshAdventureWeaponSelector();
        this.refreshAdventureWeaponShop();
        this.refreshUtilityShopMenu();
        this.refreshShipModificationMenu();
    }

    getAdventureWeaponOffer(player, weaponId) {
        const product = ADVENTURE_WEAPON_CATALOG.find(entry => entry.id === weaponId);
        if (!product || !player) return null;
        const tier = player.getWeaponPurchaseTier(weaponId);
        const nextTier = tier + 1;
        const capped = product.prices ? nextTier > product.prices.length : nextTier > product.maxTier;
        if (capped) return { product, tier, action: 'capped', price: null };
        const price = product.prices?.[tier] ?? product.priceForTier(nextTier);
        return { product, tier, nextTier, action: 'purchase', price };
    }

    handleAdventureWeaponIntent(weaponId, player = Game.prototype.getHumanPlayer.call(this)) {
        if (!Game.prototype.canTransactAdventureShop.call(this, player)) return false;
        const offer = Game.prototype.getAdventureWeaponOffer.call(this, player, weaponId);
        if (!offer || offer.action === 'capped') return false;
        if (player.scrap < offer.price || !player.purchaseWeaponTier(weaponId)) return false;
        player.scrap -= offer.price;
        Game.prototype.saveExperimentalProfile.call(this, player);
        return true;
    }

    handleAdventureWeaponSelection(weaponId, player = Game.prototype.getHumanPlayer.call(this)) {
        if (!Game.prototype.canTransactAdventureShop.call(this, player)) return false;
        if (!player?.selectPrimaryWeapon(weaponId)) return false;
        Game.prototype.saveExperimentalProfile.call(this, player);
        return true;
    }

    refreshAdventureWeaponSelector() {
        if (typeof document === 'undefined') return;
        const player = Game.prototype.getHumanPlayer.call(this);
        document.querySelectorAll?.('[data-shop-select-weapon]').forEach(button => {
            const weaponId = button.dataset.shopSelectWeapon;
            const owned = weaponId === 'Ballistic' || Boolean(player?.ownsWeapon?.(weaponId));
            button.classList.toggle('hidden', !owned);
            button.classList.toggle('selected', owned && player.equippedPrimaryGun === weaponId);
            button.setAttribute('aria-pressed', String(owned && player.equippedPrimaryGun === weaponId));
            button.disabled = !owned;
        });
    }

    refreshAdventureWeaponShop() {
        const player = Game.prototype.getHumanPlayer.call(this);
        if (typeof document === 'undefined') return;
        document.querySelectorAll?.('[data-shop-weapon]').forEach(button => {
            const offer = Game.prototype.getAdventureWeaponOffer.call(this, player, button.dataset.shopWeapon);
            const price = button.closest('.shop-row')?.querySelector('.shop-price');
            if (price) price.textContent = offer?.price == null ? '—' : offer.price.toLocaleString('en-US');
            button.textContent = offer?.action === 'capped' ? 'CAPPED' : offer?.product.label || button.dataset.shopWeapon;
            button.disabled = !offer || offer.action === 'capped'
                || (offer.action === 'purchase' && player.scrap < offer.price);
        });
    }

    getUtilityShopOffer(player, utilityId) {
        const product = ADVENTURE_UTILITY_CATALOG.find(entry => entry.id === utilityId);
        if (!product || !player) return null;
        return { product, price: product.price, owned: player.ownsUtility(utilityId) };
    }

    handleUtilityShopIntent(utilityId, player = Game.prototype.getHumanPlayer.call(this)) {
        if (!Game.prototype.canTransactAdventureShop.call(this, player)) return false;
        const offer = Game.prototype.getUtilityShopOffer.call(this, player, utilityId);
        if (!offer || offer.owned || player.scrap < offer.price || !player.purchaseUtility(utilityId)) return false;
        player.scrap -= offer.price;
        Game.prototype.saveExperimentalProfile.call(this, player);
        return true;
    }

    refreshUtilityShopMenu() {
        if (typeof document === 'undefined') return;
        const player = Game.prototype.getHumanPlayer.call(this);
        document.querySelectorAll?.('[data-shop-utility]').forEach(button => {
            const offer = Game.prototype.getUtilityShopOffer.call(this, player, button.dataset.shopUtility);
            button.disabled = !offer || offer.owned || player.scrap < offer.price;
        });
    }

    handleShipModificationIntent(upgradeId, player = Game.prototype.getHumanPlayer.call(this)) {
        if (!Game.prototype.canTransactAdventureShop.call(this, player)
            || !Game.prototype.canPurchaseShipModification.call(this, player, upgradeId)
            || player.scrap < SHIP_MODIFICATION_PRICE) return false;
        player.scrap -= SHIP_MODIFICATION_PRICE;
        player.shipUpgrades[upgradeId]++;
        if (upgradeId === 'shield') player.applyShieldUpgrade();
        if (upgradeId === 'shieldRecharge') player.updateShieldRechargeDelay();
        if (upgradeId === 'hullProtection') player.increaseMaxHP();
        Game.prototype.saveExperimentalProfile.call(this, player);
        return true;
    }

    canPurchaseShipModification(player, upgradeId) {
        if (!player || !SHIP_MODIFICATION_IDS.includes(upgradeId)) return false;
        const cap = SHIP_MODIFICATION_CAPS[upgradeId];
        return cap === null || player.shipUpgrades[upgradeId] < cap;
    }

    refreshShipModificationMenu() {
        if (typeof document === 'undefined') return;
        const player = Game.prototype.getHumanPlayer.call(this);
        document.querySelectorAll?.('[data-ship-modification]').forEach(button => {
            const canPurchase = Game.prototype.canPurchaseShipModification.call(
                this, player, button.dataset.shipModification);
            const price = button.closest('.shop-row')?.querySelector('.shop-price');
            if (price) price.textContent = SHIP_MODIFICATION_PRICE.toLocaleString('en-US');
            button.disabled = !canPurchase || player.scrap < SHIP_MODIFICATION_PRICE;
        });
    }

    resetMouseLockInput() {
        if (this.mouse) {
            this.mouse.clicked = false;
            this.mouse.m2Held = false;
            this.mouse.m2Pressed = false;
            this.mouse.m2Released = false;
        }
        if (this.mouseLockActions) this.mouseLockActions.length = 0;
        Game.prototype.resetTouchInput.call(this);
    }

    resetLockInputs() {
        Game.prototype.resetMouseLockInput.call(this);
        this.keys = {};
        this.pilotInput?.reset();
        if (this.coopViewActive) return;
        for (const player of this.players || []) {
            if (player.isNPC) continue;
            player.scrapMagnetActive = false;
            player.beamHookActive = false;
            player.beamHookTarget = null;
            player.shouldFire = false;
            player.resetAimLockInput();
        }
    }

    createTouchInputState() {
        const channel = () => ({ active: false, pointerId: null, startX: 0, startY: 0, x: 0, y: 0, normalizedX: 0, normalizedY: 0 });
        return {
            movement: channel(),
            aim: { ...channel(), mode: 'IDLE', startedAt: 0, holdResolved: false },
            lock: { pointerId: null, startedAt: 0, startX: 0, startY: 0, x: 0, y: 0, acquired: false },
            persistentLock: false
        };
    }

    getDesignPoint(event) {
        const rect = this.canvas.getBoundingClientRect();
        return { x: (event.clientX - rect.left) / this.scale, y: (event.clientY - rect.top) / this.scale };
    }

    updateMouseAimPosition(event) {
        const point = this.getDesignPoint(event);
        this.mouse.x = point.x;
        this.mouse.y = point.y;
    }

    canAcceptGameplayInput() {
        return this.isInGameplayState() && !this.isPauseMenuOpen && !this.activeModal
            && !this.optionsOpenedFromPause && !this.isShopMenuOpen
            && !this.victoryFadeActive && !this.victoryScreenActive && !this.localInputSuspended
            && !globalThis.document?.hidden
            && (Boolean(this.coopPilots) || (!this.players?.[0]?.isDead && !this.players?.[0]?.isEliminated));
    }

    toggleWorldMap() {
        const map = this.worldMapCanvas;
        const pilot = this.players[0];
        if (!map || this.gameState !== GAME_MODE.EXPERIMENTAL || !pilot || pilot.isDead || pilot.isEliminated) return false;
        const acceptsInput = this.coopViewActive
            ? !this.isShopMenuOpen && !this.isPauseMenuOpen && !this.optionsOpenedFromPause && !this.activeModal
                && document.activeElement === this.canvas && document.hasFocus() && !document.hidden
            : this.canAcceptGameplayInput();
        if (!acceptsInput) return false;
        map.hidden = !map.hidden;
        return true;
    }

    handleTouchPointerDown(event) {
        if (event.pointerType !== 'touch') return false;
        const point = this.getDesignPoint(event);
        if (this.isShopMenuOpen) {
            return false;
        }
        if (!this.canAcceptGameplayInput()) return false;
        this.audio?.unlock?.();
        const levelUp = this.hud.getLevelUpgradeAt(point.x, point.y, this.players, this.gameState === 'PVP');
        if (levelUp) {
            levelUp.player.applyLevelUpgrade(levelUp.choice);
            return true;
        }
        const capsule = this.gameState === GAME_MODE.EXPERIMENTAL ? null
            : this.hud.getPowerUpActionAt(point.x, point.y, this.players, this.gameState === 'PVP');
        if (capsule) {
            capsule.player.consumeCapsules();
            return true;
        }
        const channel = isTouchMovementHalf(point.x) ? this.touch.movement : this.touch.aim;
        if (channel.active) return false;
        Object.assign(channel, { active: true, pointerId: event.pointerId, startX: point.x, startY: point.y, x: point.x, y: point.y, normalizedX: 0, normalizedY: 0 });
        if (channel === this.touch.aim) {
            Object.assign(channel, { mode: 'UNDECIDED', startedAt: event.timeStamp, holdResolved: false });
            Object.assign(this.touch.lock, { pointerId: event.pointerId, startedAt: event.timeStamp, startX: point.x, startY: point.y, x: point.x, y: point.y, acquired: false });
        }
        this.canvas.setPointerCapture?.(event.pointerId);
        return true;
    }

    handleTouchPointerMove(event) {
        if (event.pointerType !== 'touch') return false;
        const channel = event.pointerId === this.touch.movement.pointerId ? this.touch.movement
            : event.pointerId === this.touch.aim.pointerId ? this.touch.aim : null;
        if (!channel) return false;
        const point = this.getDesignPoint(event);
        channel.x = point.x;
        channel.y = point.y;
        const vector = normalizeTouchJoystick(point.x - channel.startX, point.y - channel.startY);
        channel.normalizedX = vector.x;
        channel.normalizedY = vector.y;
        if (channel === this.touch.aim) {
            this.touch.lock.x = point.x;
            this.touch.lock.y = point.y;
            if (channel.mode === 'UNDECIDED' && Math.hypot(point.x - channel.startX, point.y - channel.startY) > TOUCH_AIM_DRAG_THRESHOLD) {
                channel.mode = 'AIM_FIRE';
                channel.holdResolved = true;
                this.touch.persistentLock = false;
                const player = this.players[0];
                if (!player?.aimLockSource || player.aimLockSource === 'touch') player?.clearAimLock();
            }
        }
        return true;
    }

    handleTouchPointerEnd(event) {
        if (event.pointerType !== 'touch') return false;
        const channel = event.pointerId === this.touch.movement.pointerId ? this.touch.movement
            : event.pointerId === this.touch.aim.pointerId ? this.touch.aim : null;
        if (!channel) return false;
        const wasAim = channel === this.touch.aim;
        Object.assign(channel, { active: false, pointerId: null, normalizedX: 0, normalizedY: 0 });
        if (wasAim) {
            channel.mode = 'IDLE';
            this.touch.lock.pointerId = null;
        }
        if (this.canvas.hasPointerCapture?.(event.pointerId)) this.canvas.releasePointerCapture(event.pointerId);
        return true;
    }

    resetTouchInput() {
        if (!this.touch) return;
        [this.touch.movement, this.touch.aim].forEach(channel => {
            if (channel.pointerId !== null && this.canvas.hasPointerCapture?.(channel.pointerId)) this.canvas.releasePointerCapture(channel.pointerId);
        });
        this.touch = this.createTouchInputState();
    }

    getTouchIntent() {
        return {
            movementActive: this.touch.movement.active,
            moveX: this.touch.movement.normalizedX,
            moveY: this.touch.movement.normalizedY,
            aimActive: this.touch.aim.active && this.touch.aim.mode === 'AIM_FIRE',
            aimX: this.touch.aim.normalizedX,
            aimY: this.touch.aim.normalizedY,
            fireHeld: this.touch.aim.active && this.touch.aim.mode === 'AIM_FIRE',
            preserveAimLock: this.touch.persistentLock
        };
    }

    togglePauseMenu() {
        if (this.isPauseMenuOpen) {
            this.closePauseMenu();
        } else {
            this.openPauseMenu();
        }
    }

    openPauseMenu() {
        this.resetLockInputs();
        this.isPauseMenuOpen = true;
        document.getElementById('pause-menu').classList.remove('hidden');

        // Reset gamepad navigation state and highlight the first button
        this.pauseMenuIndex = 0;
        this.pauseMenuCooldown = 0.3; // Small delay so the Start press that opened this doesn't also select
        this.setInitialMenuFocus(document.getElementById('pause-menu'));
    }

    closePauseMenu() {
        this.isPauseMenuOpen = false;
        document.getElementById('pause-menu').classList.add('hidden');
        // Clear focus
        document.getElementById('pause-menu').querySelectorAll('.focused').forEach(el => el.classList.remove('focused'));
    }

    getInteractiveElements(container) {
        if (!container) return [];
        return Array.from(container.querySelectorAll('button:not([disabled]), .lobby-item')).filter(element => (
            element.offsetParent !== null && !element.closest('.hidden') && !element.hasAttribute('data-noninteractive')
        ));
    }

    setInitialMenuFocus(container, preferredElement = null) {
        document.querySelectorAll('.focused').forEach(element => element.classList.remove('focused'));
        const elements = this.getInteractiveElements(container);
        const target = preferredElement && elements.includes(preferredElement) ? preferredElement : elements[0];
        target?.classList.add('focused');
        this.menuIndex = Math.max(0, elements.indexOf(target));
        return target;
    }

    findSpatialMenuTarget(current, elements, direction) {
        if (!current) return elements[0] || null;
        const tolerance = 6;
        const currentRect = current.getBoundingClientRect();
        const origin = { x: currentRect.left + currentRect.width / 2, y: currentRect.top + currentRect.height / 2 };
        const vertical = direction === 'up' || direction === 'down';
        const sign = direction === 'up' || direction === 'left' ? -1 : 1;

        return elements
            .filter(element => element !== current)
            .map(element => {
                const rect = element.getBoundingClientRect();
                const point = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
                const primary = sign * (vertical ? point.y - origin.y : point.x - origin.x);
                const perpendicular = Math.abs(vertical ? point.x - origin.x : point.y - origin.y);
                return { element, primary, score: perpendicular * 4 + primary };
            })
            .filter(candidate => candidate.primary > tolerance)
            .sort((a, b) => a.score - b.score || a.primary - b.primary)[0]?.element || current;
    }

    openQuitConfirmation(returnFocusElement) {
        if (this.activeModal) return;
        this.activeModal = 'quit';
        this.focusBeforeModal = returnFocusElement || document.querySelector('.focused');
        const modal = document.getElementById('quit-confirmation');
        modal.classList.remove('hidden');
        this.setInitialMenuFocus(modal, document.getElementById('btn-quit-no'));
        this.menuCooldown = 0.3;
        this.lastActiveMenuId = modal.id;
        this.resetLockInputs();
    }

    closeQuitConfirmation() {
        if (this.activeModal !== 'quit') return;
        document.getElementById('quit-confirmation').classList.add('hidden');
        document.getElementById('quit-confirmation').querySelectorAll('.focused').forEach(el => el.classList.remove('focused'));
        this.activeModal = null;
        const restoreTarget = this.focusBeforeModal;
        this.focusBeforeModal = null;
        if (restoreTarget?.offsetParent !== null) restoreTarget.classList.add('focused');
        this.menuCooldown = 0.3;
        this.pauseMenuCooldown = 0.3;
        this.lastActiveMenuId = null;
    }

    confirmQuit() {
        if (this.activeModal !== 'quit') return;
        this.closeQuitConfirmation();
        this.returnToMenu();
    }

    // Gamepad D-pad/stick navigation for the floating in-game pause menu (Escape/Start menu)
    updatePauseMenuNavigation(dt) {
        const gamepads = this.getGamepads();
        const gp = Array.from(gamepads).find(gamepad => gamepad !== null) || null;
        if (!gp) return;

        if (this.pauseMenuCooldown > 0) {
            this.pauseMenuCooldown -= dt;
            return;
        }

        const menuEl = document.getElementById('pause-menu');
        if (!menuEl || menuEl.classList.contains('hidden')) return;

        const buttons = this.getInteractiveElements(menuEl);
        if (buttons.length === 0) return;

        const iy = gp.axes[1];
        const ix = gp.axes[0];
        const up = gp.buttons[12]?.pressed || iy < -0.5;
        const down = gp.buttons[13]?.pressed || iy > 0.5;
        const left = gp.buttons[14]?.pressed || ix < -0.5;
        const right = gp.buttons[15]?.pressed || ix > 0.5;

        const direction = up ? 'up' : down ? 'down' : left ? 'left' : right ? 'right' : null;
        const current = menuEl.querySelector('.focused') || buttons[this.pauseMenuIndex] || buttons[0];
        const target = direction ? this.findSpatialMenuTarget(current, buttons, direction) : current;
        const changed = target !== current;
        this.pauseMenuIndex = Math.max(0, buttons.indexOf(target));

        if (changed) {
            this.pauseMenuCooldown = 0.2;
            buttons.forEach((btn, i) => {
                if (i === this.pauseMenuIndex) btn.classList.add('focused');
                else btn.classList.remove('focused');
            });
        }

        // Selection (A / Button 0)
        if (gp.buttons[0]?.pressed) {
            const selectedBtn = buttons[this.pauseMenuIndex];
            if (selectedBtn) {
                selectedBtn.click();
                this.pauseMenuCooldown = 0.3;
            }
        }
    }

    startGame(mode, customShipCount) {
        if (mode === GAME_MODE.SOLO) return false;
        if (mode !== GAME_MODE.EXPERIMENTAL) {
            this.experimentalNewGamePlusCycle = 0;
            this.clearExperimentalState();
        }
        this.gameState = mode;
        document.getElementById('menu-overlay').classList.add('hidden');
        this.closePauseMenu();
        // Clear selected buttons
        document.querySelectorAll('button.selected').forEach(btn => btn.classList.remove('selected'));
        this.spawnPlayers(mode, customShipCount);
        this.spawnInitialAsteroids();

        Game.prototype.beginGameplayMusic.call(this);
        return true;
    }

    beginGameplayMusic() {
        Game.prototype.resetCombatMusicState.call(this);
        this.audio?.startGameplayMusic();
    }

    resetCombatMusicState() {
        this.combatMusicTimer = 0;
        this.lastCombatMusicTier = null;
    }

    getPrimaryMusicPlayer() {
        // Local PvP intentionally uses Player 1 as its single music listener.
        return this.players.find(player => !player.isNPC && player.id === 1)
            || this.players.find(player => !player.isNPC)
            || null;
    }

    resolveCombatParticipant(source) {
        let participant = source;
        const visited = new Set();
        while (participant?.owner && participant.owner !== participant && !visited.has(participant)) {
            visited.add(participant);
            participant = participant.owner;
        }
        return participant instanceof Player ? participant : null;
    }

    refreshCombatMusicForDamage(attacker, target) {
        const resolvedAttacker = Game.prototype.resolveCombatParticipant.call(this, attacker);
        const resolvedTarget = Game.prototype.resolveCombatParticipant.call(this, target);
        const listener = Game.prototype.getPrimaryMusicPlayer.call(this);
        if (!listener || !resolvedAttacker || !resolvedTarget) return false;
        const qualifies = (resolvedAttacker === listener && resolvedTarget.isNPC)
            || (resolvedTarget === listener && resolvedAttacker.isNPC);
        if (!qualifies) return false;
        Game.prototype.markCombatMusicActive.call(this);
        return true;
    }

    markCombatMusicActive() {
        this.combatMusicTimer = COMBAT_MUSIC_HOLD_DURATION;
    }

    getCombatMusicMix(player = Game.prototype.getPrimaryMusicPlayer.call(this)) {
        const criticalHealthActive = Boolean(player?.maxHP > 0 && player.currentHP / player.maxHP <= 0.25);
        const inCombat = this.combatMusicTimer > 0 && player && !player.isDead && !player.isEliminated;
        if (!inCombat) return { intensity: 0.85, drumsActive: false, criticalHealthActive };
        const noShields = player.shieldCharges <= 0;
        const halfHP = player.maxHP > 0 && player.currentHP / player.maxHP <= 0.5;
        return {
            intensity: noShields && halfHP ? 1.5 : noShields || halfHP ? 1.25 : 1,
            drumsActive: true,
            criticalHealthActive
        };
    }

    updateCombatMusic(dt) {
        this.combatMusicTimer = Math.max(0, (this.combatMusicTimer || 0) - Math.max(0, dt || 0));
        const mix = Game.prototype.getCombatMusicMix.call(this);
        const tier = `${mix.intensity}:${mix.drumsActive}:${mix.criticalHealthActive}`;
        if (tier === this.lastCombatMusicTier) return;
        this.lastCombatMusicTier = tier;
        this.audio?.setGameplayMusicMix(mix.intensity, mix.drumsActive, mix.criticalHealthActive);
    }


    isHumanPlayerEntity(entity) {
        return entity instanceof Player && !entity.isNPC && !entity.isDead && !entity.isEliminated;
    }

    isSector9BBGDefender(entity) {
        return entity instanceof Player && entity.isSector9BBGEncounterNPC === true;
    }

    getSector9BBGRoom() {
        return (this.experimentalRooms || []).find(room => room.roomNumber === SECTOR_9_BBG_ENCOUNTER.roomNumber) || null;
    }

    allowsOrdinaryExperimentalNPCPopulation(roomOrId) {
        if (this.gameState !== GAME_MODE.EXPERIMENTAL) return true;
        const room = typeof roomOrId === 'string'
            ? Game.prototype.getExperimentalRoom.call(this, roomOrId)
            : roomOrId;
        return Boolean(room?.isPopulationEligible && room.ordinaryNPCsAllowed !== false);
    }

    spawnSector9BBGEncounter() {
        if (this.gameState !== GAME_MODE.EXPERIMENTAL || this.coopViewActive) return false;
        const state = this.sector9BBGEncounter;
        if (state && (state.respawnAt === null || this.worldNow() < state.respawnAt)) return false;
        const room = Game.prototype.getSector9BBGRoom.call(this);
        if (!room) return false;
        const anchors = SECTOR_9_BBG_ENCOUNTER.anchors.map(anchor => ({
            anchor, position: getSector9BBGAnchorWorldPosition(room, anchor)
        }));
        const occupants = Game.prototype.getExperimentalAreaEntities.call(this, room.id, 'players');
        const defenderRadius = 25;
        // Restore the full formation together. A pilot on an anchor can delay
        // restoration until it clears, with the original deadline still due.
        if (anchors.some(({ position }) => !isExperimentalSpawnClear(room, position, defenderRadius)
            || occupants.some(occupant => !occupant.isDead && !occupant.isEliminated
                && Math.hypot(occupant.x - position.x, occupant.y - position.y) < occupant.radius + defenderRadius))) {
            return false;
        }

        const humanColor = this.players.find(player => !player.isNPC)?.color;
        let nextNpcId = Math.max(1, ...this.players.map(player => player.id || 0)) + 1;
        for (const { anchor, position } of anchors) {
            const npc = new Player(position.x, position.y, nextNpcId++, chooseDifferentPlayerColor(humanColor));
            npc.isNPC = true;
            npc.name = `BBG DEFENDER ${anchor.label}`;
            npc.roomId = room.id;
            npc.isSector9BBGEncounterNPC = true;
            npc.sector9BBGAnchorId = anchor.id;
            npc.isFixedPositionNPC = true;
            npc.noRespawn = true;
            npc.fixedAnchorX = position.x;
            npc.fixedAnchorY = position.y;
            npc.aggressionLevel = SECTOR_9_BBG_ENCOUNTER.npcAggressionLevel;
            npc.npcAlwaysAggressive = SECTOR_9_BBG_ENCOUNTER.npcAlwaysAggressive;
            npc.rollAccuracy();
            this.configurePlayerShields(npc);
            npc.initializeNPCLevel(SECTOR_9_BBG_ENCOUNTER.baseNpcLevel, Math.random, SECTOR_9_BBG_ENCOUNTER.capsuleBudget);
            this.players.push(npc);
            Game.prototype.indexExperimentalEntity.call(this, 'players', npc);
        }
        this.sector9BBGEncounter = { respawnAt: null };
        return true;
    }

    canDamagePlayerTarget(target, source) {
        const owner = Game.prototype.resolveCombatParticipant.call(this, source);
        if (this.coopPilots && owner && owner !== target && !owner.isNPC && !target.isNPC) return false;
        if (Game.prototype.isFriendlyOrdinaryFactionPair.call(this, owner, target)) return false;
        if (!Game.prototype.isSector9BBGDefender.call(this, target)) return true;
        return Game.prototype.isHumanPlayerEntity.call(this, owner);
    }

    resolveSector9BBGDefenderDeath(defender) {
        if (this.gameState !== GAME_MODE.EXPERIMENTAL || !defender.isDead) return;
        const index = this.players.indexOf(defender);
        if (index < 0) return;
        defender.isEliminated = true;
        defender.respawnTimer = 0;
        Game.prototype.unindexExperimentalEntity.call(this, 'players', defender);
        this.players.splice(index, 1);

        const state = this.sector9BBGEncounter;
        if (state?.respawnAt !== null) return;
        const roomId = defender.roomId;
        const remaining = Game.prototype.getExperimentalAreaEntities.call(this, roomId, 'players')
            .some(player => Game.prototype.isSector9BBGDefender.call(this, player));
        if (remaining) return;

        state.respawnAt = this.worldNow() + BBG_RESPAWN_MS;
        const message = 'BBG defeated. Defenders return in five minutes.';
        if (this.onCoopPresentationEvent) this.onCoopPresentationEvent({ type: 'bbg-defeated', roomId, message });
        else if (Game.prototype.getHumanPlayer.call(this)?.roomId === roomId) {
            Game.prototype.showExperimentalObjectiveMessage.call(this, message);
        }
        Game.prototype.playSpatialEvent.call(this, 'victory_sfx', defender.x, defender.y, roomId);
    }

    showVictoryScreen() {
        this.victoryFadeActive = false;
        this.victoryScreenActive = true;
        document.getElementById('victory-screen')?.classList.remove('hidden');
        document.getElementById('victory-continue-confirmation')?.classList.add('hidden');
        this.menuIndex = 0;
        this.lastActiveMenuId = 'victory-screen';
        this.setInitialMenuFocus(document.getElementById('victory-screen'));
    }

    hideVictoryScreen() {
        this.victoryFadeActive = false;
        this.victoryScreenActive = false;
        this.victoryContinueConfirmationActive = false;
        if (typeof document !== 'undefined') {
            document.getElementById('victory-screen')?.classList.add('hidden');
            document.getElementById('victory-continue-confirmation')?.classList.add('hidden');
        }
    }

    openVictoryContinueConfirmation() {
        this.victoryContinueConfirmationActive = true;
        document.getElementById('victory-continue-confirmation')?.classList.remove('hidden');
        this.menuIndex = 0;
        this.lastActiveMenuId = 'victory-continue-confirmation';
        this.setInitialMenuFocus(document.getElementById('victory-continue-confirmation'));
    }

    closeVictoryContinueConfirmation() {
        this.victoryContinueConfirmationActive = false;
        document.getElementById('victory-continue-confirmation')?.classList.add('hidden');
        this.menuIndex = 0;
        this.lastActiveMenuId = 'victory-screen';
        this.setInitialMenuFocus(document.getElementById('victory-screen'));
    }

    startExperimentalNewGamePlus() {
        const profile = Number.isInteger(this.selectedExperimentalProfileSlot)
            ? this.experimentalProfiles.getProfile(this.selectedExperimentalProfileSlot)
            : null;
        if (!profile) return false;
        this.experimentalNewGamePlusCycle = Math.max(0, profile.newGamePlusCycle || 0) + 1;
        const updatedProfile = this.experimentalProfiles.updateProfile(this.selectedExperimentalProfileSlot, {
            ...profile,
            newGamePlusCycle: this.experimentalNewGamePlusCycle,
            unlockedShortcutIds: []
        });
        Game.prototype.hideVictoryScreen.call(this);
        return this.startExperimentalMode(updatedProfile);
    }

    clearExperimentalState() {
        if (this.worldMapCanvas) this.worldMapCanvas.hidden = true;
        if (this.camera && this.experimentalCameraState?.previousZoom) {
            this.camera.zoom = this.experimentalCameraState.previousZoom;
            this.camera.useWrappedWorld();
        }
        for (const entity of [...(this.players || []), ...(this.asteroids || []), ...(this.hazards || []), ...(this.projectiles || [])]) {
            delete entity.roomId;
            if (entity instanceof Player && entity.isNPC) {
                entity.npcTarget = null;
                entity.shouldFire = false;
            }
        }
        this.experimentalRooms = [];
        this.coopRelevantAreaIds = null;
        this.experimentalDoors = [];
        this.experimentalRoomPopulations = new Map();
        this.experimentalEncounterStates = new Map();
        this.experimentalSessionId = (this.experimentalSessionId || 0) + 1;
        this.experimentalRoomAssignments = new Map();
        this.experimentalAreaIndexes = new Map();
        this.experimentalWallSpatialIndexes = new Map();
        this.experimentalCameraState = null;
        this.experimentalSectorMessage = null;
        this.experimentalObjectiveMessage = null;
        this.experimentalShortcutPrompts = new WeakMap();
        this.experimentalDialogueState = {
            completedSequenceIds: new Set(),
            activeSequenceId: null,
            activeElapsed: 0
        };
        this.sector9BBGEncounter = null;
        this.victoryFadeTimer = 0;
        this.victoryFadeActive = false;
        this.victoryScreenActive = false;
        this.victoryContinueConfirmationActive = false;
        if (typeof document !== 'undefined') {
            document.getElementById('victory-screen')?.classList.add('hidden');
            document.getElementById('victory-continue-confirmation')?.classList.add('hidden');
        }
    }

    initializeExperimentalRooms(areas = createExperimentalOpenWorldAreas(EXPERIMENTAL_ROOM_WIDTH, EXPERIMENTAL_ROOM_HEIGHT)) {
        this.experimentalRooms = areas;
        this.experimentalDoors = createExperimentalDoors(areas);
        Game.prototype.initializeExperimentalAreaIndexes.call(this);
        Game.prototype.initializeExperimentalEncounterStates.call(this);
        this.experimentalRoomPopulations = new Map(this.experimentalRooms.filter(room => room.population?.densitySource === 'ARENA_OPTIONS').map(room => [room.id, {
            density: Object.freeze({
                asteroidLevel: this.asteroidDensityLevel,
                debrisLevel: this.debrisDensityLevel,
                satelliteLevel: this.satelliteDensityLevel
            }),
            desired: Object.freeze(getExperimentalRoomPopulationTargets(
                room.roomNumber,
                this.asteroidDensityLevel,
                this.debrisDensityLevel,
                this.satelliteDensityLevel
            ))
        }]));
    }

    initializeExperimentalEncounterStates() {
        this.experimentalEncounterStates = new Map();
        for (const room of this.experimentalRooms) {
            if (room.npcCount > 0) this.experimentalEncounterStates.set(room.id, { respawnDeadlines: [] });
        }
        return this.experimentalEncounterStates;
    }

    getExperimentalEncounterState(roomId) {
        return this.experimentalEncounterStates?.get(roomId) || null;
    }

    isExperimentalShortcutDoorLocked(door, pilot) {
        return Boolean(door.shortcutId && !pilot?.unlockedShortcutIds?.has(door.shortcutId));
    }

    getExperimentalLockedShortcutDoors(pilot = Game.prototype.getHumanPlayer.call(this)) {
        return (this.experimentalDoors || []).filter(door =>
            Game.prototype.isExperimentalShortcutDoorLocked.call(this, door, pilot));
    }

    updateExperimentalShortcutInteraction(pilot) {
        if (this.coopViewActive || pilot.isDead || pilot.isEliminated || pilot.isNPC) return;
        const area = Game.prototype.getExperimentalRoom.call(this, pilot.roomId);
        const door = area?.roomNumber > 0 && (this.experimentalDoors || []).find(door =>
            door.roomIds.includes(area.id)
            && Game.prototype.isExperimentalShortcutDoorLocked.call(this, door, pilot)
            && Game.prototype.isExperimentalDoorAdjacent.call(this, pilot, door, EXPERIMENTAL_SHORTCUT_APPROACH_MARGIN));
        this.experimentalShortcutPrompts ??= new WeakMap();
        if (door?.shortcutRole !== 'LOCKED_SOURCE') this.experimentalShortcutPrompts.delete(pilot);
        if (!door) return;

        let message;
        if (door.shortcutRole === 'UNLOCKING_DESTINATION') {
            pilot.unlockedShortcutIds.add(door.shortcutId);
            Game.prototype.saveExperimentalProfile.call(this, pilot);
            message = 'Shortcut to Sector 1 opened.';
        } else {
            if (this.experimentalShortcutPrompts.get(pilot) === door.shortcutId) return;
            this.experimentalShortcutPrompts.set(pilot, door.shortcutId);
            message = door.sourceMessage;
        }
        if (this.onCoopPresentationEvent) this.onCoopPresentationEvent({ type: 'shortcut', pilot: pilot.id, message });
        else Game.prototype.showExperimentalObjectiveMessage.call(this, message);
    }

    getWorldRules() {
        if (this.gameState === GAME_MODE.ARCADE) {
            return {
                wrap: false,
                bounded: true,
                usesRooms: false,
                camera: 'BOUNDED',
                spawn: 'GLOBAL',
                room: ARCADE_BOUNDED_WORLD,
                getWallsFor: () => ARCADE_BOUNDED_WORLD.walls
            };
        }
        if (this.gameState === GAME_MODE.EXPERIMENTAL) {
            const room = this.experimentalRooms[0] || null;
            return {
                wrap: false,
                usesRooms: true,
                camera: 'ROOM',
                spawn: 'ROOM',
                room,
                hasHumanInArea: roomId => Game.prototype.hasHumanInExperimentalArea.call(this, roomId),
                getWallsFor: entity => Game.prototype.getExperimentalCollisionWalls.call(this, entity)
            };
        }
        return { wrap: true, usesRooms: false, camera: 'WRAP', spawn: 'GLOBAL', room: null };
    }

    isWrappedWorld() {
        return this.gameState !== GAME_MODE.ARCADE && this.gameState !== GAME_MODE.EXPERIMENTAL;
    }

    getExperimentalRoom(roomId) {
        return this.experimentalRooms.find(room => room.id === roomId) || null;
    }

    initializeExperimentalAreaIndexes() {
        this.experimentalAreaIndexes = new Map((this.experimentalRooms || []).map(area => [area.id, {
            players: new Set(), asteroids: new Set(), hazards: new Set(), projectiles: new Set(), vfx: new Set()
        }]));
        this.experimentalWallSpatialIndexes = createExperimentalWallSpatialIndexes(this.experimentalRooms);
    }

    indexExperimentalEntity(kind, entity) {
        if (this.gameState !== GAME_MODE.EXPERIMENTAL || !entity?.roomId) return;
        this.experimentalAreaIndexes?.get(entity.roomId)?.[kind]?.add(entity);
    }

    unindexExperimentalEntity(kind, entity, roomId = entity?.roomId) {
        this.experimentalAreaIndexes?.get(roomId)?.[kind]?.delete(entity);
    }

    getExperimentalAreaEntities(roomId, kind) {
        const indexed = this.experimentalAreaIndexes?.get(roomId)?.[kind];
        if (indexed) return Array.from(indexed);
        return Array.from(this?.[kind] || []).filter(entity => entity.roomId === roomId);
    }

    getExperimentalCandidates(entity, kind, canonical) {
        if (this.gameState !== GAME_MODE.EXPERIMENTAL) return canonical;
        const candidates = Game.prototype.getExperimentalAreaEntities.call(this, entity?.roomId, kind);
        if (entity instanceof Player && !entity.isNPC) {
            for (const door of this.experimentalDoors || []) {
                if (!door.roomIds.includes(entity.roomId)
                    || Game.prototype.isExperimentalShortcutDoorLocked.call(this, door, entity)
                    || !Game.prototype.isExperimentalDoorAdjacent.call(this, entity, door)) continue;
                const adjacentId = door.roomIds.find(roomId => roomId !== entity.roomId);
                candidates.push(...Game.prototype.getExperimentalAreaEntities.call(this, adjacentId, kind));
            }
        }
        return [...new Set(candidates)];
    }

    isHostileTarget(source, target) {
        const attacker = source?.owner
            ? Game.prototype.resolveCombatParticipant.call(this, source) || source
            : source;
        const candidate = target?.owner
            ? Game.prototype.resolveCombatParticipant.call(this, target) || target
            : target;
        if (!attacker || !candidate || attacker === candidate || candidate.isDead || candidate.isEliminated
            || candidate.isTargetable?.() === false) {
            return false;
        }

        // BBG defenders can only be targeted by a living human player.
        if (candidate.isSector9BBGEncounterNPC) {
            return Game.prototype.isHumanPlayerEntity.call(this, attacker);
        }

        // BBG defenders target human players only, never other NPCs.
        if (attacker.isSector9BBGEncounterNPC && candidate.isNPC) {
            return false;
        }

        if (this.gameState !== GAME_MODE.EXPERIMENTAL) return true;
        if (attacker.roomId !== candidate.roomId) return false;
        if (this.coopPilots?.has(attacker) && this.coopPilots.has(candidate)) return false;
        // Specters are player encounter targets, not participants in NPC faction combat.
        if (attacker.isNPC && candidate.isExperimentalFleeingNPC) return false;
        if (Game.prototype.isFriendlyOrdinaryFactionPair.call(this, attacker, candidate)) return false;
        return !attacker.isNPC || !candidate.isNPC || attacker.color !== candidate.color;
    }

    isFriendlyOrdinaryFactionPair(first, second) {
        if (this.gameState !== GAME_MODE.EXPERIMENTAL || first === second
            || !(first instanceof Player) || !(second instanceof Player)) {
            return false;
        }
        const isOrdinaryShip = ship => Game.prototype.isOrdinaryExperimentalShip.call(this, ship);
        if (first.isNPC && second.isNPC) {
            if (!isOrdinaryShip(first) || !isOrdinaryShip(second)) return false;
            if (first.color === second.color) return true;
            // Reserved co-op seats remain in players until expiry, including dead and disconnected pilots.
            return !this.players?.some(pilot => pilot instanceof Player && !pilot.isNPC && pilot.color
                && (!this.coopPilots || this.coopPilots.has(pilot))
                && (pilot.color === first.color || pilot.color === second.color));
        }
        if (first.isNPC === second.isNPC || !first.color || first.color !== second.color) return false;
        const npc = first.isNPC ? first : second;
        return isOrdinaryShip(npc);
    }

    clearNonhostileOrdinaryNPCTargets() {
        for (const npc of this.players) {
            if (Game.prototype.isOrdinaryExperimentalShip.call(this, npc)
                && Game.prototype.isFriendlyOrdinaryFactionPair.call(this, npc, npc.npcTarget)) {
                npc.clearNPCTarget();
            }
        }
    }

    hasHumanInExperimentalArea(roomId) {
        if (this.gameState !== GAME_MODE.EXPERIMENTAL) return true;
        if (this.coopViewActive && this.coopRelevantAreaIds) return this.coopRelevantAreaIds.has(roomId);
        const indexed = this.experimentalAreaIndexes?.has(roomId)
            ? Game.prototype.getExperimentalAreaEntities.call(this, roomId, 'players')
            : (this.players || []).filter(player => player.roomId === roomId);
        if (indexed.some(player => !player.isNPC && !player.isDead && !player.isEliminated)) return true;

        const area = Game.prototype.getExperimentalRoom.call(this, roomId);
        if (!area || area.roomNumber <= 0) return false;
        return (this.players || []).some(player => {
            if (player.isNPC || player.isDead || player.isEliminated) return false;
            const hallway = Game.prototype.getExperimentalRoom.call(this, player.roomId);
            if (!hallway || hallway.roomNumber !== 0 || !hallway.connectedAreaIds.includes(area.id)) return false;
            return Game.prototype.getExperimentalHallwayDepthFromArea.call(this, player, hallway, area)
                <= EXPERIMENTAL_HALLWAY_ACTIVITY_DEPTH;
        });
    }

    handleLevelUpgradeKey(code) {
        return false;
    }

    handleUtilityKeyDown(code) {
        if (!this.isInGameplayState() || this.isPauseMenuOpen || this.isShopMenuOpen
            || this.activeModal || this.optionsOpenedFromPause) return false;
        const player = Game.prototype.getHumanPlayer.call(this);
        if (!player || player.isDead || player.isNPC) return false;
        return Game.prototype.activateUtilityIntent.call(this, player, code);
    }

    activateUtilityIntent(player, code) {
        if (code === 'Space') return player.activateBoost();
        if (code === 'KeyQ') return player.activateEmergencyBrake();
        if (code === 'Digit2') return player.activatePhaseShifter();
        if (code === 'Digit3' && player.ownsUtility("4d Jacob's Ladder")) {
            const spawn = this.gameState === GAME_MODE.EXPERIMENTAL
                ? Game.prototype.findExperimentalSpawn.call(this, player.radius,
                    this.players.filter(candidate => candidate !== player), player.roomId)
                : Game.prototype.findSafePlayerSpawn.call(this);
            if (!spawn) return false;
            player.x = spawn.x;
            player.y = spawn.y;
            player.previousX = spawn.x;
            player.previousY = spawn.y;
            if (this.coopPilots) player.presentationWarp = (player.presentationWarp || 0) + 1;
            player.applyStandardRespawnProtection();
            return true;
        }
        if (code === 'Digit4') return Game.prototype.fireUtilityBlackHole.call(this, player);
        return false;
    }

    updateHeldUtilityIntents(player, gamepad = null, pilotIntent = null) {
        if (!player || player.isNPC) return;
        const gameplayAllowed = !player.isDead && !player.isEliminated
            && Game.prototype.canAcceptGameplayInput.call(this);
        player.scrapMagnetActive = gameplayAllowed && player.ownsUtility('Scrap Magnet')
            && Boolean(pilotIntent ? pilotIntent.magnet : this.keys?.Tab || gamepad?.buttons[5]?.pressed); // RB
        player.beamHookActive = gameplayAllowed && player.ownsUtility('Beam Hook')
            && Boolean(pilotIntent ? pilotIntent.hook : this.keys?.Digit1 || gamepad?.buttons[3]?.pressed); // Y
        if (!player.beamHookActive) {
            player.beamHookTarget = null;
            return;
        }
        const target = player.resolveAimLock(candidate => Game.prototype.isValidAimLockTarget.call(this, player, candidate));
        if (target) {
            if (player.beamHookTarget !== target) {
                const delta = Game.prototype.isWrappedWorld.call(this)
                    ? nearestWrappedDisplacement(target.x, target.y, player.x, player.y)
                    : { x: player.x - target.x, y: player.y - target.y };
                player.beamHookTarget = target;
                player.beamHookDistance = Math.hypot(delta.x, delta.y);
                player.beamHookTargetX = target.x;
                player.beamHookTargetY = target.y;
            }
        } else {
            player.beamHookTarget = null;
        }
    }

    applyBeamHookConstraint(player) {
        const target = player?.beamHookTarget;
        if (!target || !Game.prototype.isValidAimLockTarget.call(this, player, target)) {
            if (player) player.beamHookTarget = null;
            return false;
        }
        const targetDx = target.x - player.beamHookTargetX;
        const targetDy = target.y - player.beamHookTargetY;
        player.x += targetDx;
        player.y += targetDy;
        let delta = Game.prototype.isWrappedWorld.call(this)
            ? nearestWrappedDisplacement(target.x, target.y, player.x, player.y)
            : { x: player.x - target.x, y: player.y - target.y };
        const distance = Math.hypot(delta.x, delta.y);
        if (distance > 0) {
            const nx = delta.x / distance;
            const ny = delta.y / distance;
            player.x = target.x + nx * player.beamHookDistance;
            player.y = target.y + ny * player.beamHookDistance;
            const radialSpeed = player.vx * nx + player.vy * ny;
            player.vx -= radialSpeed * nx;
            player.vy -= radialSpeed * ny;
        }
        player.beamHookTargetX = target.x;
        player.beamHookTargetY = target.y;
        return true;
    }

    applyScrapMagnet(player, dt = 1 / 60) {
        if (!player?.scrapMagnetActive) return 0;
        const range = player.getScrapMagnetRange();
        let affected = 0;
        for (const debris of this.hazards) {
            if (!(debris instanceof SpaceDebris) || debris.isDestroyed
                || (this.gameState === GAME_MODE.EXPERIMENTAL && debris.roomId !== player.roomId)) continue;
            const delta = Game.prototype.isWrappedWorld.call(this)
                ? nearestWrappedDisplacement(player.x, player.y, debris.x, debris.y)
                : { x: debris.x - player.x, y: debris.y - player.y };
            const distance = Math.hypot(delta.x, delta.y);
            if (distance <= 0 || distance > range) continue;
            const targetX = -delta.x / distance;
            const targetY = -delta.y / distance;
            debris.vx += targetX * 2400 * dt;
            debris.vy += targetY * 2400 * dt;
            const speed = Math.hypot(debris.vx, debris.vy);
            if (speed > 0) {
                const homingStrength = player.getScrapMagnetHomingStrength(distance);
                const steering = Math.min(1, 1 - Math.exp(-homingStrength * Math.max(0, dt)));
                const steeredX = debris.vx + (targetX * speed - debris.vx) * steering;
                const steeredY = debris.vy + (targetY * speed - debris.vy) * steering;
                const steeredSpeed = Math.hypot(steeredX, steeredY);
                if (steeredSpeed > 0) {
                    debris.vx = steeredX / steeredSpeed * speed;
                    debris.vy = steeredY / steeredSpeed * speed;
                }
            }
            const finalSpeed = Math.hypot(debris.vx, debris.vy);
            if (finalSpeed > SCRAP_MAGNET_MAX_DEBRIS_SPEED) {
                // Leave room for rounding when scaling both velocity components.
                const scale = (SCRAP_MAGNET_MAX_DEBRIS_SPEED / finalSpeed) * (1 - Number.EPSILON);
                debris.vx *= scale;
                debris.vy *= scale;
            }
            affected++;
        }
        return affected;
    }

    fireUtilityBlackHole(player) {
        if (!player?.ownsUtility('1/100 Black Hole') || player.blackHoleCooldownTimer > 0) return false;
        const speed = 1200;
        const projectile = new Projectile(player.x, player.y,
            Math.sin(player.rotation) * speed, -Math.cos(player.rotation) * speed, player.color);
        projectile.owner = player;
        projectile.roomId = player.roomId;
        projectile.isUtilityEventHorizon = true;
        projectile.canWrap = false;
        projectile.lifeSpan = Infinity;
        const camera = this.coopCameras?.get(player)
            || (player.id === 1 ? this.getPlayerOneCamera() : this.camera);
        const halfWidth = DESIGN_WIDTH / (2 * camera.zoom);
        const halfHeight = DESIGN_HEIGHT / (2 * camera.zoom);
        projectile.visibleWorldBounds = {
            left: camera.x - halfWidth, right: camera.x + halfWidth,
            top: camera.y - halfHeight, bottom: camera.y + halfHeight
        };
        Game.prototype.addProjectile.call(this, projectile);
        player.blackHoleCooldownTimer = 36;
        return true;
    }

    addProjectile(projectile) {
        this.projectiles.push(projectile);
        Game.prototype.indexExperimentalEntity.call(this, 'projectiles', projectile);
        return projectile;
    }

    findExperimentalSpawn(radius = 40, occupants = this.players, roomId = null, options = {}) {
        const room = Game.prototype.getExperimentalRoom.call(this, roomId) || this.experimentalRooms[0];
        if (!room) return { x: DESIGN_WIDTH / 2, y: DESIGN_HEIGHT / 2 };
        const region = options.region ?? room.spawnRegion;
        const isValid = point => isExperimentalSpawnClear(room, point, radius) && occupants.every(player => player.isDead
            || Math.hypot(player.x - point.x, player.y - point.y) > player.radius + radius + 120);
        for (let attempt = 0; attempt < 40; attempt++) {
            const point = {
                x: region.left + radius + Math.random() * Math.max(0, region.right - region.left - radius * 2),
                y: region.top + radius + Math.random() * Math.max(0, region.bottom - region.top - radius * 2)
            };
            if (isValid(point)) return point;
        }
        // A deterministic fallback avoids returning a wall intersection when a
        // crowded room exhausts its random attempts.
        for (let row = 1; row <= 7; row++) for (let column = 1; column <= 7; column++) {
            const point = {
                x: region.left + (region.right - region.left) * column / 8,
                y: region.top + (region.bottom - region.top) * row / 8
            };
            if (isValid(point)) return point;
        }
        return options.requireValid ? null : { x: region.left + radius, y: region.top + radius };
    }

    setupExperimentalPopulations() {
        const room = this.experimentalRooms[0];
        this.players = this.players.filter(player => !player.isNPC);
        this.players.forEach(player => {
            const spawn = {
                x: (room.bounds.left + room.bounds.right) / 2,
                y: (room.bounds.top + room.bounds.bottom) / 2
            };
            player.x = spawn.x;
            player.y = spawn.y;
            player.roomId = room.id;
            Game.prototype.indexExperimentalEntity.call(this, 'players', player);
            Game.prototype.recordExperimentalRoomDiscovery.call(this, player);
        });
        for (const roomId of this.experimentalEncounterStates.keys()) {
            Game.prototype.spawnOrdinaryExperimentalRoomNPCs.call(this, roomId);
        }
        Game.prototype.spawnSector9BBGEncounter.call(this);
        this.asteroids = [];
        this.hazards = [];
        for (const [roomId, { desired: targets }] of this.experimentalRoomPopulations) {
            const clusters = Game.prototype.getRpgAsteroidClusters.call(this, roomId);
            for (let index = 0; index < targets.asteroids; index++) {
                this.spawnRpgLargeAsteroid(clusters[index % clusters.length].id, roomId);
            }
            for (let index = 0; index < targets.satellites; index++) this.spawnSatellite(roomId);
        }
    }

    spawnOrdinaryExperimentalRoomNPCs(roomId, requestedCount) {
        const room = Game.prototype.getExperimentalRoom.call(this, roomId);
        if (!room?.npcCount || !Game.prototype.allowsOrdinaryExperimentalNPCPopulation.call(this, room)) return 0;
        const occupants = Game.prototype.getExperimentalAreaEntities.call(this, roomId, 'players');
        const livingCount = occupants.filter(player =>
            Game.prototype.isLivingOrdinaryExperimentalRoomEnemy.call(this, player, roomId)).length;
        const count = Math.min(requestedCount ?? room.npcCount, room.npcCount - livingCount);
        let nextNpcId = Math.max(1, ...this.players.map(player => player.id || 0)) + 1;
        const humanColors = this.players.filter(player => !player.isNPC).map(player => player.color);
        let spawned = 0;
        for (; spawned < count; spawned++) {
            const spawn = Game.prototype.findExperimentalSpawn.call(this, 25, occupants, room.id, { requireValid: true });
            if (!spawn) break;
            const npc = new Player(spawn.x, spawn.y, nextNpcId++, chooseOrdinaryNPCColor(humanColors));
            npc.isNPC = true;
            npc.name = `ROOM ${room.roomNumber} BOT ${spawned + 1}`;
            npc.roomId = room.id;
            npc.isOrdinaryExperimentalNPC = true;
            npc.noRespawn = true;
            this.configurePlayerShields(npc);
            if (this.botAggressionLevel > 0) {
                npc.aggressionLevel = this.botAggressionLevel;
                npc.rollAccuracy();
            } else npc.rollAggression();
            npc.initializeNPCLevel(room.npcLevel, Math.random);
            this.players.push(npc);
            occupants.push(npc);
            Game.prototype.indexExperimentalEntity.call(this, 'players', npc);
        }
        return spawned;
    }

    spawnExperimentalPlayerSpecter(human) {
        if (this.gameState !== GAME_MODE.EXPERIMENTAL || !human || human.isNPC || human.isDead) return [];
        const recoveryScrap = Math.max(0, Number(human.pendingSpecterRecoveryScrap) || 0);
        const room = Game.prototype.getExperimentalRoom.call(this, human.roomId);
        if (!room || room.roomNumber <= 0) return [];

        for (const specter of [...this.players]) {
            if (!specter?.isExperimentalSpawnSpecter
                || (this.coopPilots && specter.recoveryPilotId !== human.id)) continue;
            Game.prototype.unindexExperimentalEntity.call(this, 'players', specter);
            this.players.splice(this.players.indexOf(specter), 1);
        }

        const spawned = [];
        let nextNpcId = Math.max(1, ...this.players.map(player => player.id || 0)) + 1;
        for (let index = 0; index < 1; index++) {
            const angle = Math.random() * Math.PI * 2;
            const npc = new Player(
                human.x + Math.cos(angle) * EXPERIMENTAL_SPECTER_SPAWN_RADIUS,
                human.y + Math.sin(angle) * EXPERIMENTAL_SPECTER_SPAWN_RADIUS,
                nextNpcId++, chooseDifferentPlayerColor(human.color)
            );
            npc.isNPC = true;
            npc.name = `SPECTER ${index + 1}`;
            npc.roomId = human.roomId;
            npc.isOrdinaryExperimentalNPC = true;
            npc.isExperimentalFleeingNPC = true;
            npc.isExperimentalSpawnSpecter = true;
            npc.specterRecoveryScrap = recoveryScrap;
            npc.recoveryPilotId = human.id;
            npc.configureSpecterLifetime();
            npc.noRespawn = true;
            if (typeof this.configurePlayerShields === 'function') this.configurePlayerShields(npc);
            if (this.botAggressionLevel > 0) {
                npc.aggressionLevel = this.botAggressionLevel;
                npc.rollAccuracy();
            } else npc.rollAggression();
            npc.initializeNPCLevel(1, Math.random);
            this.players.push(npc);
            Game.prototype.indexExperimentalEntity.call(this, 'players', npc);
            spawned.push(npc);
        }
        human.pendingSpecterRecoveryScrap = 0;
        return spawned;
    }

    isOrdinaryExperimentalShip(player) {
        return this.gameState === GAME_MODE.EXPERIMENTAL && player instanceof Player && player.isNPC
            && player.isOrdinaryExperimentalNPC === true && !player.isSpecter && !player.isSector9BBGEncounterNPC
            && !player.isExperimentalFleeingNPC && player.entityType !== SPRAAK_ENTITY_TYPE;
    }

    isLivingOrdinaryExperimentalRoomEnemy(player, roomId = player?.roomId) {
        return Game.prototype.isOrdinaryExperimentalShip.call(this, player)
            && player.roomId === roomId && !player.isDead && !player.isEliminated;
    }

    resolveExperimentalHumanKillCredit(victim, source) {
        if (this.gameState !== GAME_MODE.EXPERIMENTAL || !victim?.isOrdinaryExperimentalNPC) return null;
        const killer = Game.prototype.resolveCombatParticipant.call(this, source);
        if (!killer || killer === victim || killer.isNPC
            || !(this.players.includes(killer) || this.coopPilots?.has(killer))) return null;
        return killer;
    }

    resolveExperimentalOrdinaryNPCDeath(deadNPC) {
        if (this.gameState !== GAME_MODE.EXPERIMENTAL || !deadNPC?.isOrdinaryExperimentalNPC || !deadNPC.isDead) return false;
        const index = this.players.indexOf(deadNPC);
        if (index < 0) return false;
        Game.prototype.unindexExperimentalEntity.call(this, 'players', deadNPC);
        this.players.splice(index, 1);
        if (Game.prototype.isOrdinaryExperimentalShip.call(this, deadNPC)) {
            const encounter = Game.prototype.getExperimentalEncounterState.call(this, deadNPC.roomId);
            encounter?.respawnDeadlines.push(this.worldNow() + ORDINARY_NPC_RESPAWN_MS);
        }
        return true;
    }

    reconcileExperimentalWorldRespawns() {
        Game.prototype.reconcileExperimentalNPCRespawns.call(this);
        if (this.sector9BBGEncounter?.respawnAt != null) Game.prototype.spawnSector9BBGEncounter.call(this);
    }

    reconcileExperimentalNPCRespawns() {
        if (this.gameState !== GAME_MODE.EXPERIMENTAL || !this.experimentalEncounterStates?.size) return;
        const now = this.worldNow();
        for (const [roomId, { respawnDeadlines }] of this.experimentalEncounterStates) {
            if (!respawnDeadlines.length || now < respawnDeadlines[0]) continue;
            const room = Game.prototype.getExperimentalRoom.call(this, roomId);
            const livingCount = Game.prototype.getExperimentalAreaEntities.call(this, roomId, 'players')
                .filter(player => Game.prototype.isLivingOrdinaryExperimentalRoomEnemy.call(this, player, roomId)).length;
            const due = respawnDeadlines.filter(deadline => deadline <= now).length;
            const vacancies = Math.max(0, room.npcCount - livingCount);
            const requested = Math.min(due, vacancies);
            const spawned = requested ? Game.prototype.spawnOrdinaryExperimentalRoomNPCs.call(this, roomId, requested) : 0;
            // Keep expired deadlines for blocked spawn locations, and discard dues that would exceed the target.
            respawnDeadlines.splice(0, spawned + due - requested);
        }
    }

    removeExpiredSpecters() {
        let removed = 0;
        for (const specter of [...this.players]) {
            if (!specter?.isSpecter || specter.specterAge < specter.specterLifeSpan) continue;
            Game.prototype.unindexExperimentalEntity.call(this, 'players', specter);
            const index = this.players.indexOf(specter);
            if (index !== -1) this.players.splice(index, 1);
            this.clearAimLocksForTarget?.(specter);
            removed++;
        }
        return removed;
    }

    getExperimentalRoomPopulation(roomId) {
        const desired = this.experimentalRoomPopulations?.get(roomId)?.desired || { asteroids: 0, debris: 0, satellites: 0 };
        const asteroids = Game.prototype.getExperimentalAreaEntities.call(this, roomId, 'asteroids');
        const hazards = Game.prototype.getExperimentalAreaEntities.call(this, roomId, 'hazards');
        return {
            desired,
            live: {
                asteroids: asteroids.filter(asteroid => !asteroid.isDestroyed).length,
                largeAsteroids: asteroids.filter(asteroid => !asteroid.isDestroyed && asteroid.size === 'large').length,
                debris: hazards.filter(hazard => !hazard.isDestroyed && hazard.isDebris).length,
                satellites: hazards.filter(hazard => !hazard.isDestroyed && hazard.isSatellite).length
            }
        };
    }

    shouldSpawnExperimentalReplacement(roomId, type) {
        if (this.gameState !== GAME_MODE.EXPERIMENTAL) return true;
        const population = Game.prototype.getExperimentalRoomPopulation.call(this, roomId);
        if (type === 'asteroids') return population.live.largeAsteroids < population.desired.asteroids;
        return population.live[type] < population.desired[type];
    }

    scheduleEnvironmentReplacement(delaySeconds, roomId, type, spawn) {
        const experimentalSessionId = this.gameState === GAME_MODE.EXPERIMENTAL ? this.experimentalSessionId : null;
        setTimeout(() => {
            if (this.gameState === 'MENU') return;
            if (experimentalSessionId !== null) {
                if (this.gameState !== GAME_MODE.EXPERIMENTAL || this.experimentalSessionId !== experimentalSessionId) return;
                if (!Game.prototype.getExperimentalRoom.call(this, roomId)) return;
                if (!Game.prototype.shouldSpawnExperimentalReplacement.call(this, roomId, type)) return;
            }
            spawn();
        }, delaySeconds * 1000);
    }

    showExperimentalProfileSelection(message = '') {
        this.selectedExperimentalProfileSlot = null;
        this.pendingExperimentalProfileSlot = null;
        document.getElementById('main-menu').classList.add('hidden');
        document.getElementById('experimental-profile-menu').classList.remove('hidden');
        this.hideExperimentalProfileNameEntry();
        this.renderExperimentalProfileSlots();
        this.closeExperimentalProfileActions();
        document.getElementById('experimental-profile-error').textContent = message;
        this.menuIndex = 0;
        this.lastActiveMenuId = 'experimental-profile-menu';
    }

    renderExperimentalProfileSlots() {
        const container = document.getElementById('experimental-profile-slots');
        container.replaceChildren();
        this.experimentalProfiles.getSummaries().forEach((summary, slot) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'menu-button profile-slot';
            button.dataset.profileSlot = String(slot);
            button.classList.toggle('selected', slot === this.selectedExperimentalProfileSlot);
            if (summary) {
                const name = document.createElement('span');
                name.className = 'profile-slot-name';
                name.textContent = summary.name;
                const level = document.createElement('span');
                level.className = 'profile-slot-level';
                level.textContent = `Lvl ${summary.level}`;
                button.append(name, level);
                button.addEventListener('click', () => this.selectExperimentalProfile(slot));
            } else {
                button.textContent = 'New Profile';
                button.addEventListener('click', () => this.showExperimentalProfileNameEntry(slot));
            }
            container.appendChild(button);
        });
    }

    showExperimentalProfileNameEntry(slot) {
        this.pendingExperimentalProfileSlot = slot;
        document.getElementById('experimental-profile-slots').classList.add('hidden');
        document.querySelector('.profile-menu-actions').classList.add('hidden');
        document.getElementById('experimental-profile-name-entry').classList.remove('hidden');
        const input = document.getElementById('experimental-profile-name');
        input.value = '';
        document.getElementById('experimental-profile-error').textContent = '';
        input.focus();
    }

    hideExperimentalProfileNameEntry() {
        this.pendingExperimentalProfileSlot = null;
        document.getElementById('experimental-profile-name-entry').classList.add('hidden');
        document.getElementById('experimental-profile-slots').classList.remove('hidden');
        document.querySelector('.profile-menu-actions').classList.remove('hidden');
    }

    createSelectedExperimentalProfile() {
        const slot = this.pendingExperimentalProfileSlot;
        const input = document.getElementById('experimental-profile-name');
        try {
            this.experimentalProfiles.createProfile(slot, input.value);
            this.hideExperimentalProfileNameEntry();
            this.selectedExperimentalProfileSlot = slot;
            this.renderExperimentalProfileSlots();
            this.openExperimentalProfileActions();
        } catch (error) {
            document.getElementById('experimental-profile-error').textContent = error.message;
        }
    }

    selectExperimentalProfile(slot) {
        const profile = this.experimentalProfiles.getProfile(slot);
        if (!profile) {
            console.warn('[Zorka] The selected Experimental profile is no longer available.');
            this.showExperimentalProfileSelection('Profile unavailable. Select another slot.');
            return false;
        }
        this.selectedExperimentalProfileSlot = slot;
        this.renderExperimentalProfileSlots();
        document.getElementById('experimental-profile-error').textContent = '';
        this.openExperimentalProfileActions();
        return true;
    }

    openExperimentalProfileActions() {
        const slot = this.selectedExperimentalProfileSlot;
        const profile = Number.isInteger(slot) ? this.experimentalProfiles.getProfile(slot) : null;
        if (!profile) return false;
        document.getElementById('experimental-profile-actions-title').textContent = profile.name;
        document.getElementById('experimental-profile-actions').classList.remove('hidden');
        return true;
    }

    closeExperimentalProfileActions() {
        document.getElementById('experimental-profile-actions').classList.add('hidden');
    }

    playSelectedExperimentalProfile() {
        const slot = this.selectedExperimentalProfileSlot;
        const profile = Number.isInteger(slot) ? this.experimentalProfiles.getProfile(slot) : null;
        if (!profile) {
            this.showExperimentalProfileSelection('Select a profile to begin.');
            return false;
        }
        this.closeExperimentalProfileActions();
        return this.startExperimentalMode(profile);
    }

    openExperimentalProfileDeleteConfirmation() {
        const slot = this.selectedExperimentalProfileSlot;
        const profile = Number.isInteger(slot) ? this.experimentalProfiles.getProfile(slot) : null;
        if (!profile) return false;
        document.getElementById('profile-delete-confirmation-message').textContent = 'Are you sure?';
        document.getElementById('experimental-profile-actions').classList.add('hidden');
        document.getElementById('profile-delete-confirmation').classList.remove('hidden');
        return true;
    }

    closeExperimentalProfileDeleteConfirmation() {
        document.getElementById('profile-delete-confirmation').classList.add('hidden');
        this.openExperimentalProfileActions();
    }

    deleteSelectedExperimentalProfile() {
        const slot = this.selectedExperimentalProfileSlot;
        if (!Number.isInteger(slot)) return false;
        try {
            this.experimentalProfiles.deleteProfile(slot);
            this.selectedExperimentalProfileSlot = null;
            this.closeExperimentalProfileDeleteConfirmation();
            this.renderExperimentalProfileSlots();
            document.getElementById('experimental-profile-actions').classList.add('hidden');
            document.getElementById('experimental-profile-error').textContent = 'Profile deleted.';
            return true;
        } catch (error) {
            this.closeExperimentalProfileDeleteConfirmation();
            document.getElementById('experimental-profile-error').textContent = error.message;
            return false;
        }
    }

    recordExperimentalRoomDiscovery(player) {
        if (this.coopViewActive || player.isNPC || !player.roomId || player.discoveredRoomIds.has(player.roomId)) return;
        player.discoveredRoomIds.add(player.roomId);
        Game.prototype.saveExperimentalProfile.call(this, player);
    }

    saveExperimentalProfile(player) {
        if (this.gameState !== GAME_MODE.EXPERIMENTAL || player?.isNPC
            || player !== this.players.find(candidate => !candidate.isNPC)
            || !Number.isInteger(this.selectedExperimentalProfileSlot)) return false;
        try {
            this.experimentalProfiles.updateProfile(
                this.selectedExperimentalProfileSlot,
                {
                    ...player.getPersistentProgressionSnapshot(),
                    newGamePlusCycle: this.experimentalNewGamePlusCycle || 0
                }
            );
            return true;
        } catch (error) {
            console.warn(`[Zorka] Experimental profile save skipped: ${error.message}`);
            this.selectedExperimentalProfileSlot = null;
            return false;
        }
    }

    setupExperimentalMatch() {
        this.spawnPlayers(GAME_MODE.SOLO, 1);
        this.gameState = GAME_MODE.EXPERIMENTAL;
    }

    initializeExperimentalWorldState() {
        // Match startup creates one world independently of saved player progression.
        Game.prototype.clearExperimentalState.call(this);
        this.players = (this.players || []).filter(player => !player.isNPC);
        this.asteroids = [];
        this.hazards = [];
        this.projectiles = [];
        this.projectileCompactionPending = false;
        this.vfx = [];
        Game.prototype.initializeExperimentalRooms.call(this);
        Game.prototype.setupExperimentalPopulations.call(this);
        const startingRoom = this.experimentalRooms.find(area => area.roomNumber === 1) || this.experimentalRooms[0];
        Game.prototype.showExperimentalSectorMessage.call(this, startingRoom?.roomNumber || 1);
    }

    showExperimentalSectorMessage(roomNumber) {
        const normalizedRoomNumber = Math.max(1, Math.floor(Number(roomNumber) || 1));
        this.experimentalSectorMessage = {
            text: `Sector ${normalizedRoomNumber}`,
            remaining: EXPERIMENTAL_SECTOR_MESSAGE_DURATION
        };
    }

    showExperimentalHallwayMessage() {
        this.experimentalSectorMessage = {
            text: 'Hallway',
            remaining: EXPERIMENTAL_SECTOR_MESSAGE_DURATION
        };
    }

    showExperimentalObjectiveMessage(text) {
        this.experimentalObjectiveMessage = { lines: [text], remaining: EXPERIMENTAL_OBJECTIVE_MESSAGE_DURATION };
    }

    updateExperimentalMessages(dt) {
        for (const key of ['experimentalSectorMessage', 'experimentalObjectiveMessage']) {
            const message = this[key];
            if (!message) continue;
            message.remaining -= dt;
            if (message.remaining <= 0) this[key] = null;
        }
    }

    drawExperimentalMessages(ctx) {
        if (this.gameState !== GAME_MODE.EXPERIMENTAL) return;
        if (this.getHumanPlayer()?.roomId === ADVENTURE_SHOP.roomId) {
            ctx.save();
            this.camera.apply(ctx, ADVENTURE_SHOP.x, ADVENTURE_SHOP.y);
            ctx.strokeStyle = 'rgba(0, 255, 255, 0.55)';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(0, 0, ADVENTURE_SHOP.radius, 0, Math.PI * 2);
            ctx.stroke();
            ctx.textAlign = 'center';
            ctx.fillStyle = '#00ffff';
            ctx.shadowColor = '#000';
            ctx.shadowBlur = 12;
            ctx.font = 'bold 34px Orbitron';
            ctx.fillText('Shop', 0, -ADVENTURE_SHOP.radius - 24);
            ctx.restore();
        }
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.shadowColor = '#000';
        ctx.shadowBlur = 14;

        if (this.experimentalObjectiveMessage) {
            ctx.fillStyle = '#ffffff';
            ctx.font = 'bold 42px "Courier New", monospace';
            const lineHeight = 52;
            const startY = DESIGN_HEIGHT * 0.62 - lineHeight;
            this.experimentalObjectiveMessage.lines.forEach((line, index) => {
                ctx.fillText(line, DESIGN_WIDTH / 2, startY + index * lineHeight);
            });
        }

        if (this.experimentalSectorMessage) {
            ctx.fillStyle = '#ffffff';
            ctx.font = 'bold 42px "Courier New", monospace';
            ctx.fillText(this.experimentalSectorMessage.text, DESIGN_WIDTH / 2, DESIGN_HEIGHT * 0.36);
            if (this.experimentalSectorMessage.detail) {
                ctx.font = 'bold 26px "Courier New", monospace';
                ctx.fillText(this.experimentalSectorMessage.detail, DESIGN_WIDTH / 2, DESIGN_HEIGHT * 0.36 + 48);
            }
        }
        ctx.restore();
    }

    getExperimentalHallwayDepthFromArea(player, hallway, area) {
        if (!player || !hallway || !area) return Infinity;
        const overlapLeft = Math.max(hallway.bounds.left, area.bounds.left);
        const overlapRight = Math.min(hallway.bounds.right, area.bounds.right);
        const overlapTop = Math.max(hallway.bounds.top, area.bounds.top);
        const overlapBottom = Math.min(hallway.bounds.bottom, area.bounds.bottom);
        if (hallway.bounds.top === area.bounds.bottom) return Math.max(0, player.y - hallway.bounds.top);
        if (hallway.bounds.bottom === area.bounds.top) return Math.max(0, hallway.bounds.bottom - player.y);
        if (hallway.bounds.left === area.bounds.right) return Math.max(0, player.x - hallway.bounds.left);
        if (hallway.bounds.right === area.bounds.left) return Math.max(0, hallway.bounds.right - player.x);
        return overlapLeft <= overlapRight && overlapTop <= overlapBottom ? 0 : Infinity;
    }

    getExperimentalPilotAreaIds(pilot) {
        const area = Game.prototype.getExperimentalRoom.call(this, pilot?.roomId);
        if (!area) return new Set();
        const areaIds = new Set([area.id]);
        if (pilot.isDead || pilot.isEliminated) return areaIds;
        for (const door of this.experimentalDoors || []) {
            if (!door.roomIds.includes(area.id)
                || Game.prototype.isExperimentalShortcutDoorLocked.call(this, door, pilot)) continue;
            const neighborId = door.roomIds.find(id => id !== area.id);
            const neighbor = Game.prototype.getExperimentalRoom.call(this, neighborId);
            if (!neighbor) continue;
            const nearby = area.roomNumber === 0
                ? Game.prototype.getExperimentalHallwayDepthFromArea.call(this, pilot, area, neighbor)
                    <= EXPERIMENTAL_HALLWAY_ACTIVITY_DEPTH
                : Game.prototype.isExperimentalDoorAdjacent.call(this, pilot, door);
            if (nearby) areaIds.add(neighborId);
        }
        return areaIds;
    }

    getExperimentalActiveAreaIds() {
        if (this.coopViewActive && this.coopRelevantAreaIds) return this.coopRelevantAreaIds;
        if (!this.coopPilots) {
            const pilot = this.coopViewActive ? this.players[0]
                : this.players.find(player => !player.isNPC && !player.isDead && !player.isEliminated);
            return Game.prototype.getExperimentalPilotAreaIds.call(this, pilot);
        }

        const active = new Set();
        for (const pilot of this.players) {
            if (pilot.isNPC || pilot.isDead || pilot.isEliminated) continue;
            for (const areaId of Game.prototype.getExperimentalPilotAreaIds.call(this, pilot)) active.add(areaId);
        }
        return active;
    }

    getExperimentalEntitiesInAreas(kind, areaIds) {
        const entities = [];
        for (const areaId of areaIds || []) {
            entities.push(...Game.prototype.getExperimentalAreaEntities.call(this, areaId, kind));
        }
        return entities;
    }

    createExperimentalActivityContext() {
        return {
            areaIds: Game.prototype.getExperimentalActiveAreaIds.call(this),
            entitiesByArea: new Map(),
            entitiesByKind: new Map(),
            npcCandidatesByArea: new Map()
        };
    }

    getExperimentalActivityAreaEntities(context, areaId, kind) {
        let area = context.entitiesByArea.get(areaId);
        if (!area) {
            area = new Map();
            context.entitiesByArea.set(areaId, area);
        }
        if (!area.has(kind)) {
            area.set(kind, Game.prototype.getExperimentalAreaEntities.call(this, areaId, kind));
        }
        return area.get(kind);
    }

    getExperimentalActivityEntities(context, kind) {
        if (!context.entitiesByKind.has(kind)) {
            const entities = [];
            for (const areaId of context.areaIds) {
                entities.push(...Game.prototype.getExperimentalActivityAreaEntities.call(
                    this, context, areaId, kind
                ));
            }
            context.entitiesByKind.set(kind, entities);
        }
        return context.entitiesByKind.get(kind);
    }

    getExperimentalNPCCandidates(context, areaId) {
        if (!context.npcCandidatesByArea.has(areaId)) {
            context.npcCandidatesByArea.set(areaId, Object.freeze({
                players: Game.prototype.getExperimentalActivityAreaEntities.call(
                    this, context, areaId, 'players'
                ),
                asteroids: Game.prototype.getExperimentalActivityAreaEntities.call(
                    this, context, areaId, 'asteroids'
                ),
                hazards: Game.prototype.getExperimentalActivityAreaEntities.call(
                    this, context, areaId, 'hazards'
                )
            }));
        }
        return context.npcCandidatesByArea.get(areaId);
    }

    startExperimentalMode(profile = null) {
        this.experimentalNewGamePlusCycle = Math.max(0, profile?.newGamePlusCycle || 0);
        if (!this.headless) {
            this.closePauseMenu();
            this.hideArcadeGameOver();
            Game.prototype.hideVictoryScreen.call(this);
        }
        this.clearExperimentalState();
        this.players = [];
        this.asteroids = [];
        this.hazards = [];
        this.projectiles = [];
        this.projectileCompactionPending = false;
        this.vfx = [];
        this.setupExperimentalMatch();
        const human = this.players.find(player => !player.isNPC);
        if (!human) return false;
        human.name = profile?.name || 'EARTHLING';
        human.color = chooseRandomPlayerColor();
        if (profile) human.applyPersistentProgression(profile);
        human.resetTransientLifeState();
        this.initializeExperimentalWorldState();
        if (!this.headless) document.getElementById('menu-overlay').classList.add('hidden');
        this.experimentalCameraState = { previousZoom: this.camera.zoom };
        this.camera.zoom = DEFAULT_GAMEPLAY_ZOOM;
        this.camera.follow(human);
        this.camera.useDirectWorld();
        Game.prototype.beginGameplayMusic.call(this);
        this.resetLockInputs();
        return true;
    }

    updateSoloMockLobby(botCount) {
        const mockBox = document.getElementById('mock-lobby-box');
        if (!mockBox) return;

        mockBox.innerHTML = '';
        
        // Mock Player entry - simplified and widened for clarity
        const playerDiv = document.createElement('div');
        playerDiv.className = 'lobby-item selected';
        playerDiv.style.cursor = 'default';
        playerDiv.style.width = '100%';
        playerDiv.style.boxSizing = 'border-box';
        playerDiv.style.padding = '15px 20px';
        
        let lobbyName = 'ARENA - 001';
        const playerCount = this.pendingMode === 'PVP' ? (botCount + 2) : (botCount + 1);

        if (this.pendingMode === 'SOLO') {
            const names = {
                1: 'FLIGHT PRACTICE - 001',
                2: 'DOGFIGHT - 002',
                3: 'SCUFFLE - 003',
                4: 'SKIRMISH - 004',
                5: 'FRAY - 005',
                6: 'BROUHAHA - 006',
                7: 'BRAWL - 007',
                8: 'BATTLE ROYAL - 008',
                9: 'BATTLE ROYAL - 009'
            };
            lobbyName = names[playerCount] || `ARENA - ${String(playerCount).padStart(3, '0')}`;
        } else if (this.pendingMode === 'PVP') {
            if (botCount === 0) {
                lobbyName = 'DOGFIGHT - 002';
            } else {
                const names = {
                    3: 'SCUFFLE - 003',
                    4: 'SKIRMISH - 004',
                    5: 'FRAY - 005',
                    6: 'BROUHAHA - 006',
                    7: 'BRAWL - 007',
                    8: 'BATTLE ROYAL - 008' 
                };
                lobbyName = names[playerCount] || `ARENA - ${String(playerCount).padStart(3, '0')}`;
            }
        }
        
        playerDiv.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: center; width: 100%;">
                <div style="text-align: left;">
                    <div style="font-weight: bold; color: #00ffff; font-size: 1.2rem; letter-spacing: 0.1rem;">${lobbyName}</div>
                    <div style="font-size: 0.8rem; color: #888; margin-top: 4px;">HOST: YOU | NEXT TRANSFORMATION: 20 KILLS</div>
                </div>
                <div style="color: #00ffff; font-size: 1.4rem; font-weight: bold;">${playerCount} / 8</div>
            </div>
        `;
        mockBox.appendChild(playerDiv);
    }

    returnToMenu() {
        this.closeAdventureShop();
        document.getElementById('btn-adventure-shop-open').hidden = true;
        this.resetLockInputs();
        this.activeModal = null;
        this.focusBeforeModal = null;
        document.getElementById('quit-confirmation').classList.add('hidden');
        this.experimentalNewGamePlusCycle = 0;
        this.closePauseMenu();
        this.hideArcadeGameOver();
        this.arcadeWaveSize = 0;
        this.arcadeSustainEight = false;
        this.nextArcadeReplacementLevel = 9;
        this.arcadeGameOver = false;
        this.arcadeResult = null;
        this.optionsOpenedFromPause = false;
        this.gameState = 'MENU';
        Game.prototype.resetCombatMusicState.call(this);
        document.getElementById('menu-overlay').classList.remove('hidden');
        document.getElementById('main-menu').classList.remove('hidden');
        document.getElementById('arcade-menu').classList.add('hidden');
        document.getElementById('solo-menu').classList.add('hidden');
        document.getElementById('experimental-menu')?.classList.add('hidden');
        document.getElementById('experimental-profile-menu').classList.add('hidden');
        document.getElementById('main-options-popup').classList.add('hidden');
        document.getElementById('main-options-popup').querySelectorAll('.focused').forEach(el => el.classList.remove('focused'));
        document.getElementById('help-popup').classList.add('hidden');
        document.getElementById('help-popup').querySelectorAll('.focused').forEach(el => el.classList.remove('focused'));
        this.menuIndex = 0;
        this.lastActiveMenuId = 'main-menu';
        
        // Ensure menu music starts playing (space_ambient)
        this.audio.startBGM('space_ambient');

        // Main Menu launches with no controller/navigation focus.
        // A menu item becomes focused only after actual navigation input.
        document
            .getElementById('main-menu')
            .querySelectorAll('.focused')
            .forEach(element => element.classList.remove('focused'));

        Game.prototype.hideVictoryScreen.call(this);
        this.clearExperimentalState();
        this.players = [];
        this.asteroids = [];
        this.hazards = [];
        this.projectiles = [];
        this.projectileCompactionPending = false;
        this.vfx = [];
        this.clearExperimentalState();
    }

    handleFire(playerId) {
        const player = this.players.find(p => p.id === playerId);
        if (!player || player.isDead || player.isWeaponLocked()
            || this.victoryFadeActive || this.victoryScreenActive) return;
        if (this.gameState === GAME_MODE.EXPERIMENTAL && player.isNPC
            && !Game.prototype.hasHumanInExperimentalArea.call(this, player.roomId)) return;
        
        Game.prototype.refreshPlayerAimLockFacing.call(this, player);
        const projs = player.fire();
        if (projs && projs.length > 0) {
            if (this.gameState === GAME_MODE.EXPERIMENTAL) {
                projs.forEach(projectile => { projectile.roomId = player.roomId; });
            }
            projs.forEach(projectile => Game.prototype.addProjectile.call(this, projectile));
            
            // Spatial audio
            const cameras = this.getActiveCameras();
            Game.prototype.playSpatialEvent.call(this, 'laser_fire', player.x, player.y, player.roomId, cameras);
            
        }
    }

    handleMissileFire(playerId) {
        const player = this.players.find(candidate => candidate.id === playerId);
        if (!player || player.isDead || player.isNPC || player.isWeaponLocked()
            || this.victoryFadeActive || this.victoryScreenActive) return false;
        Game.prototype.refreshPlayerAimLockFacing.call(this, player);
        const missiles = player.fireMissile();
        if (!missiles?.length) return false;
        missiles.forEach(missile => {
            if (this.gameState === GAME_MODE.EXPERIMENTAL) missile.roomId = player.roomId;
            Game.prototype.addProjectile.call(this, missile);
        });
        Game.prototype.playSpatialEvent.call(this, 'laser_fire', player.x, player.y, player.roomId, this.getActiveCameras());
        return true;
    }

    handleManualReload(playerId) {
        const player = this.players.find(candidate => candidate.id === playerId);
        if (!player || player.isDead || player.isNPC || player.isWeaponLocked()
            || this.victoryFadeActive || this.victoryScreenActive) return false;
        return player.reloadAllWeapons();
    }

    getActiveCameras() {
        if (this.coopPilots) return [...this.coopCameras.values()];
        if (this.gameState === 'PVP') {
            const p1 = this.players[0];
            const p2 = this.players[1];
            const p1Cam = new Camera();
            p1Cam.zoom = this.camera.zoom * 0.8;
            p1Cam.follow(p1);
            const p2Cam = new Camera();
            p2Cam.zoom = this.camera.zoom * 0.8;
            p2Cam.follow(p2);
            return [p1Cam, p2Cam];
        }
        return [this.camera];
    }

    playSpatialEvent(name, x, y, roomId = null, cameras = this.getActiveCameras()) {
        if (this.gameState === GAME_MODE.EXPERIMENTAL
            && !Game.prototype.hasHumanInExperimentalArea.call(this, roomId)) return false;
        this.onCoopPresentationEvent?.({ type: 'spatial', name, x, y, roomId });
        if (!Game.prototype.isWrappedWorld.call(this) || typeof this.audio?.playSpatial !== 'function') {
            this.audio?.playSpatialUnwrapped?.(name, x, y, cameras);
        } else {
            this.audio.playSpatial(name, x, y, cameras, WORLD_WIDTH, WORLD_HEIGHT);
        }
        return true;
    }

    getPlayerOneCamera() {
        if (this.gameState !== 'PVP') return this.camera;
        const camera = new Camera();
        camera.zoom = this.camera.zoom * 0.8;
        camera.follow(this.players[0]);
        return camera;
    }

    getAimLockCandidates(lockingPlayer) {
        const candidates = [];
        let stableIndex = 0;
        const add = (entity, type) => candidates.push({
            entity,
            tiePriority: TARGET_TIE_PRIORITY[type],
            stableIndex: stableIndex++
        });

        const source = (kind, canonical) => Game.prototype.getExperimentalCandidates.call(this, lockingPlayer, kind, canonical);
        source('players', this.players).forEach(player => {
            if (player !== lockingPlayer && !player.isDead && !player.isEliminated) add(player, 'player');
        });
        source('projectiles', this.projectiles).forEach(projectile => {
            if ((projectile.isMissile || projectile.isSkinnyMissile)
                && !projectile.hasDetonated && !projectile.isRemoved && projectile.lifeSpan > 0) {
                add(projectile, 'missile');
            }
        });
        source('hazards', this.hazards).forEach(hazard => {
            if (hazard instanceof Satellite && !hazard.isDestroyed) add(hazard, 'hazard');
            else if (this.gameState !== GAME_MODE.EXPERIMENTAL
                && hazard instanceof SpaceDebris && !hazard.isDestroyed) add(hazard, 'hazard');
        });
        source('asteroids', this.asteroids).forEach(asteroid => {
            if (asteroid instanceof Asteroid && !asteroid.isDestroyed) add(asteroid, 'asteroid');
        });

        return candidates;
    }

    isValidAimLockTarget(lockingPlayer, target) {
        if (!target || target === lockingPlayer) return false;
        if (this.gameState === GAME_MODE.EXPERIMENTAL && target.roomId !== lockingPlayer.roomId) return false;
        if (target instanceof Player) {
            return !(this.coopPilots?.has(lockingPlayer) && this.coopPilots.has(target))
                && this.players.includes(target) && Game.prototype.isHostileTarget.call(this, lockingPlayer, target);
        }
        if (target instanceof Asteroid) {
            return this.asteroids.includes(target) && !target.isDestroyed;
        }
        if (target instanceof SpaceDebris || target instanceof Satellite) {
            if (this.gameState === GAME_MODE.EXPERIMENTAL && target instanceof SpaceDebris) return false;
            return this.hazards.includes(target) && !target.isDestroyed;
        }
        if (target instanceof Projectile) {
            if (!(target.isMissile || target.isSkinnyMissile) || target.hasDetonated || target.isRemoved
                || !(target.lifeSpan > 0) || !this.projectiles.includes(target)) return false;
            const owner = Game.prototype.resolveCombatParticipant.call(this, target);
            return !(this.coopPilots?.has(lockingPlayer) && this.coopPilots.has(owner))
                && !Game.prototype.isFriendlyOrdinaryFactionPair.call(this, lockingPlayer, owner);
        }
        return false;
    }

    isValidNPCTacticalLockTarget(player, target) {
        return target instanceof Player && target === player.npcTarget
            && Game.prototype.isValidAimLockTarget.call(this, player, target);
    }

    refreshPlayerAimLockFacing(player) {
        if (!player.aimLockActive) return;
        const isTargetValid = player.isNPC
            ? target => Game.prototype.isValidNPCTacticalLockTarget.call(this, player, target)
            : target => Game.prototype.isValidAimLockTarget.call(this, player, target);
        player.updateAimLockFacing(isTargetValid, Game.prototype.isWrappedWorld.call(this));
    }

    findAimLockTargetAt(lockingPlayer, worldX, worldY, { camera = this.camera, filter = null } = {}) {
        const padding = AIM_POINT_ASSIST_CSS_PIXELS / ((this.scale ?? 1) * (camera?.zoom ?? 1));
        let bestTarget = null;
        let bestIsBufferedOnly = true;
        let bestDistanceSquared = Infinity;
        let bestTiePriority = Infinity;
        let bestIndex = Infinity;

        this.getAimLockCandidates(lockingPlayer).forEach(({ entity, tiePriority, stableIndex }) => {
            if (filter && !filter(entity)) return;
            if (!Number.isFinite(entity.x) || !Number.isFinite(entity.y) || !Number.isFinite(entity.radius)) return;

            const delta = !Game.prototype.isWrappedWorld.call(this)
                ? { x: entity.x - worldX, y: entity.y - worldY }
                : nearestWrappedDisplacement(worldX, worldY, entity.x, entity.y);
            const distanceSquared = delta.x * delta.x + delta.y * delta.y;
            const acquisitionRadius = entity.radius + padding;
            if (distanceSquared > acquisitionRadius * acquisitionRadius) return;
            if (!this.isValidAimLockTarget(lockingPlayer, entity)) return;

            const isBufferedOnly = distanceSquared > entity.radius * entity.radius;
            const rank = [Number(isBufferedOnly), distanceSquared, tiePriority, stableIndex];
            const bestRank = [Number(bestIsBufferedOnly), bestDistanceSquared, bestTiePriority, bestIndex];
            const winsRanking = rank.some((value, index) =>
                value < bestRank[index] && rank.slice(0, index).every((prior, priorIndex) => prior === bestRank[priorIndex])
            );
            if (winsRanking) {
                bestTarget = entity;
                bestIsBufferedOnly = isBufferedOnly;
                bestDistanceSquared = distanceSquared;
                bestTiePriority = tiePriority;
                bestIndex = stableIndex;
            }
        });

        return bestTarget;
    }

    findControllerAimLockTarget(lockingPlayer, direction) {
        let bestTarget = null;
        let bestAlongRay = Infinity;
        let bestPerpendicular = Infinity;
        let bestIndex = Infinity;

        this.getAimLockCandidates(lockingPlayer).forEach(({ entity, stableIndex }) => {
            if (!Number.isFinite(entity.x) || !Number.isFinite(entity.y) || !Number.isFinite(entity.radius)) return;
            const delta = Game.prototype.isWrappedWorld.call(this)
                ? nearestWrappedDisplacement(lockingPlayer.x, lockingPlayer.y, entity.x, entity.y)
                : { x: entity.x - lockingPlayer.x, y: entity.y - lockingPlayer.y };
            const alongRay = delta.x * direction.x + delta.y * direction.y;
            if (alongRay <= 0 || alongRay > CONTROLLER_LOCK_MAX_DISTANCE) return;
            const perpendicular = Math.abs(delta.x * direction.y - delta.y * direction.x);
            if (perpendicular > entity.radius + CONTROLLER_AIM_LOCK_PADDING) return;
            if (!this.isValidAimLockTarget(lockingPlayer, entity)) return;

            const distanceTie = Math.abs(alongRay - bestAlongRay) <= RAY_DISTANCE_TIE_EPSILON;
            const winsTie = distanceTie
                && (perpendicular < bestPerpendicular
                    || (perpendicular === bestPerpendicular && stableIndex < bestIndex));
            if (alongRay < bestAlongRay - RAY_DISTANCE_TIE_EPSILON || winsTie) {
                bestTarget = entity;
                bestAlongRay = alongRay;
                bestPerpendicular = perpendicular;
                bestIndex = stableIndex;
            }
        });

        return bestTarget;
    }

    getAssignedGamepad(player, gamepads) {
        if (!player || player.isNPC) return null;
        const connected = Array.from(gamepads).filter(gamepad => gamepad && gamepad.connected !== false);
        if (this.coopViewActive || this.gameState === GAME_MODE.EXPERIMENTAL && player.id === 1) return connected[0] || null;
        // Dormant split-screen setup retains distinct controllers for its two seats.
        if (player.id === 1 && player.controlMode === 'GAMEPAD') return connected[0] || null;
        if (player.id !== 2) return null;
        const p1OnGamepad = this.players[0]?.controlMode === 'GAMEPAD';
        return (p1OnGamepad ? connected[1] : connected[0]) || null;
    }

    updateControllerAimLock(player, gamepad) {
        if (!gamepad) {
            player.resetControllerAimLock(true);
            return;
        }
        const isSearching = player.updateControllerAimLockTrigger(
            getLockTrigger(gamepad), LT_ACQUIRE_THRESHOLD, LT_RELEASE_THRESHOLD
        );
        if (!isSearching) return;
        const direction = player.getControllerAimDirection(gamepad, STICK_DEADZONE);
        const target = this.findControllerAimLockTarget(player, direction);
        if (target) player.acquireControllerAimLock(target);
    }

    beginPlayerOneAimLock(player, camera, point = this.mouse) {
        const viewport = {
            x: 0,
            y: 0,
            width: this.gameState === 'PVP' ? DESIGN_WIDTH / 2 : DESIGN_WIDTH,
            height: DESIGN_HEIGHT
        };
        const worldPoint = camera.screenToWorld(point.x, point.y, viewport);
        return this.tryMouseAimLockAt(player, worldPoint.x, worldPoint.y, camera);
    }

    tryMouseAimLockAt(player, x, y, camera) {
        const target = this.findAimLockTargetAt(player, x, y, { camera });
        return player.beginAimLock(target, 'mouse');
    }

    tryCoopMouseAimLock(player, aim, distance) {
        if (player.mouseAimLockPhase !== 'SEARCHING') return;
        this.tryMouseAimLockAt(player,
            player.x + Math.cos(aim) * distance,
            player.y + Math.sin(aim) * distance,
            this.coopCameras.get(player));
    }

    getMousePilotAim(player, camera) {
        const { x, y, clicked } = this.mouse || {};
        if (!Number.isFinite(x) || !Number.isFinite(y) || !camera?.screenToWorld) return null;
        const point = camera.screenToWorld(x, y);
        const dx = point.x - player.x;
        const dy = point.y - player.y;
        return Math.abs(dx * camera.zoom) > 2 || Math.abs(dy * camera.zoom) > 2 || clicked
            ? Math.atan2(dy, dx) : null;
    }

    tryControllerAimLock(player, aim) {
        if (player.controllerAimLockPhase !== 'SEARCHING') return;
        const heading = Number.isFinite(aim) ? aim : player.rotation - Math.PI / 2;
        const target = this.findControllerAimLockTarget(player, { x: Math.cos(heading), y: Math.sin(heading) });
        if (target) player.acquireControllerAimLock(target);
    }

    updateSoloAdventurePilot(player, dt, worldRules, gamepad) {
        this.pilotInput ??= createPilotInput();
        const enabled = this.canAcceptGameplayInput();
        const camera = this.getPlayerOneCamera();
        if (enabled && this.touch) this.updateTouchAimLock();
        const input = this.pilotInput.sample({
            enabled,
            keys: this.keys,
            mouseFire: this.mouse?.clicked,
            mouseAim: this.getMousePilotAim(player, camera),
            pad: gamepad,
            touch: this.touch ? this.getTouchIntent() : null
        });
        if (input.worldMapPressed) this.toggleWorldMap();
        const actions = this.pilotInput.takeActions();
        const mouseLocks = this.mouseLockActions?.splice(0) || [];
        if (!enabled) player.resetAimLockInput();
        else {
            if (!input.controller || input.controllerLost) player.resetControllerAimLock(true);
            for (const { point } of mouseLocks) {
                if (player.updateMouseAimLockButton(Boolean(point))) this.beginPlayerOneAimLock(player, camera, point);
            }
            // Mouse edges were recorded before this poll. A fresh LT press is later;
            // an older LT search is canceled if a mouse request succeeded above.
            if (input.controller && player.updateControllerAimLockTrigger(
                input.trigger, LT_ACQUIRE_THRESHOLD, LT_RELEASE_THRESHOLD
            )) this.tryControllerAimLock(player, input.controllerAim);
            if (this.mouse?.m2Held && player.mouseAimLockPhase === 'SEARCHING') {
                const pressPoint = mouseLocks.at(-1)?.point;
                if (this.mouse.x !== pressPoint?.x || this.mouse.y !== pressPoint?.y) {
                    this.beginPlayerOneAimLock(player, camera);
                }
            }
        }
        this.updateAdventurePilot(player, dt, worldRules, { ...input, axes: this.movementAxisMode }, enabled ? actions : []);
        if (this.touch?.persistentLock && player.aimLockSource !== 'touch') this.touch.persistentLock = false;
    }

    updateCoopAdventurePilot(player, dt, worldRules, received) {
        const input = received?.shopOpen ? null : received;
        const actions = new Set();
        if (!input) player.resetAimLockInput();
        for (const { value, lockAim, distance } of received?.actions || []) {
            const [kind, product] = value.split(':');
            if (['weapon', 'select', 'utility', 'modify'].includes(kind)) {
                this.handleAdventureShopAction(kind, product, player);
                continue;
            }
            if (!input) continue;
            if (value === 'reset') {
                player.resetAimLockInput();
                actions.clear();
            } else if (value === 'controller-lost') {
                player.resetControllerAimLock(true);
            } else if (value === 'lt-release') {
                player.resetControllerAimLock();
            } else if (value === 'lt-press') {
                player.updateControllerAimLockTrigger(LT_ACQUIRE_THRESHOLD, LT_ACQUIRE_THRESHOLD, LT_RELEASE_THRESHOLD);
                this.tryControllerAimLock(player, lockAim);
            } else if (value === 'lock') {
                if (player.updateMouseAimLockButton(true)) this.tryCoopMouseAimLock(player, lockAim, distance);
            } else if (value === 'unlock') {
                player.updateMouseAimLockButton(false);
            } else {
                actions.add(value);
            }
        }
        if (input?.controller && input.action !== 'reset') {
            if (input.trigger <= LT_RELEASE_THRESHOLD) player.resetControllerAimLock();
            else this.tryControllerAimLock(player, input.controllerAim);
        } else if (input && !input.controller) player.resetControllerAimLock(true);
        if (input?.mouseLock === null) player.updateMouseAimLockButton(false);
        else if (input?.mouseLock && input.action !== 'reset') {
            this.tryCoopMouseAimLock(player, input.mouseLock.aim, input.mouseLock.distance);
        }
        this.updateAdventurePilot(player, dt, worldRules, input || {}, actions);
    }

    updateAdventurePilot(player, dt, worldRules, input, actions) {
        this.updateHeldUtilityIntents(player, null, input);
        let missileIntent = false;
        let fireIntent = input.fire;
        for (const action of actions) {
            if (action === 'missile') missileIntent = player.canFireMissile();
            else if (action === 'reload') this.handleManualReload(player.id);
            else if (action === 'fire-press') fireIntent = true;
            else if (action.startsWith('ability:')) this.activateUtilityIntent(player, action.slice(8));
        }
        player.update(dt, {
            worldRules,
            pilotIntent: input,
            isAimTargetValid: target => this.isValidAimLockTarget(player, target)
        });
        this.applyBeamHookConstraint(player);
        if (missileIntent) this.handleMissileFire(player.id);
        if (fireIntent && player.shotTimer <= 0) this.handleFire(player.id);
    }

    updateTouchAimLock(now = performance.now()) {
        const aim = this.touch.aim;
        if (!aim.active || aim.mode !== 'UNDECIDED' || aim.holdResolved || now - aim.startedAt < TOUCH_LOCK_HOLD_MS) return false;
        aim.holdResolved = true;
        aim.mode = 'LOCK_HOLD';
        const player = this.players[0];
        if (!player || player.isDead) return false;
        const camera = this.getPlayerOneCamera();
        const viewport = { x: 0, y: 0, width: this.gameState === 'PVP' ? DESIGN_WIDTH / 2 : DESIGN_WIDTH, height: DESIGN_HEIGHT };
        const worldPoint = camera.screenToWorld(aim.startX, aim.startY, viewport);
        const target = this.findAimLockTargetAt(player, worldPoint.x, worldPoint.y, {
            camera,
            filter: entity => entity instanceof Player || entity instanceof Asteroid
        });
        if (!target) return false;
        this.touch.lock.acquired = player.beginAimLock(target, 'touch');
        this.touch.persistentLock = this.touch.lock.acquired;
        return this.touch.lock.acquired;
    }

    resize() {
        const screenWidth = window.innerWidth;
        const screenHeight = window.innerHeight;
        this.scale = Math.min(screenWidth / DESIGN_WIDTH, screenHeight / DESIGN_HEIGHT);
        
        this.canvas.width = DESIGN_WIDTH * this.scale;
        this.canvas.height = DESIGN_HEIGHT * this.scale;
        if (this.worldMapCanvas) {
            this.worldMapCanvas.width = screenWidth;
            this.worldMapCanvas.height = screenHeight;
        }
        
        this.ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);

        // Scale the menu overlay content
        const menuOverlay = document.getElementById('menu-overlay');
        if (menuOverlay) {
            // Apply scale to the menu overlay content for standard resolution range scaling
            // We use a CSS transform to scale the entire UI while keeping it centered
            const scaleStr = `scale(${this.scale})`;
            menuOverlay.style.transform = scaleStr;
            menuOverlay.style.transformOrigin = 'center center';
            // Ensure it covers full screen effectively
            menuOverlay.style.width = `${100 / this.scale}%`;
            menuOverlay.style.height = `${100 / this.scale}%`;
            menuOverlay.style.left = `${(1 - 1/this.scale) * 50}%`;
            menuOverlay.style.top = `${(1 - 1/this.scale) * 50}%`;
        }
    }

    start() {
        requestAnimationFrame((time) => this.loop(time));
    }

    loop(time) {
        const dt = Math.min((time - this.lastTime) / 1000, 0.1);
        this.lastTime = time;
        if (this.coopViewActive) {
            this.updateAdventureShop(dt);
            this.updateExperimentalMessages(dt);
            this.updateCombatMusic(dt);
            this.drawCoopFrame(time);
            requestAnimationFrame(t => this.loop(t));
            return;
        }

        this.updateGamepadVisibilityDetection();
        this.updateStartButton();
        if (this.gameState === GAME_MODE.EXPERIMENTAL) this.updateAdventureShop(dt);
        if (this.gameState === 'MENU' || this.gameState === 'SPLASH' || !this.canAcceptGameplayInput()) {
            this.pilotInput.sample({ enabled: false, pad: this.getGamepads()[0] });
        }

        if (this.gameState === 'SPLASH') {
            this.updateSplash(dt);
        } else if (this.isShopMenuOpen) {
            this.update(dt);
        } else if (this.victoryScreenActive || this.victoryContinueConfirmationActive) {
            this.updateMenuNavigation(dt);
        } else if (this.activeModal === 'quit') {
            this.updateMenuNavigation(dt);
        } else if (this.arcadeGameOver) {
            this.updateMenuNavigation(dt);
        } else if (this.gameState !== 'MENU' && !this.arcadeGameOver) {
            // Only update game if local player is not eliminated, or show results
            this.update(dt);
            if (this.isPauseMenuOpen) {
                this.updatePauseMenuNavigation(dt);
            } else if (this.optionsOpenedFromPause) {
                this.updateMenuNavigation(dt);
            }
        } else {
            this.updateMenuNavigation(dt);
        }
        this.draw();

        requestAnimationFrame((t) => this.loop(t));
    }

    // Hide the cursor for gamepad-driven play, without letting P2 input hide P1's mouse cursor.
    updateGamepadVisibilityDetection() {
        if (this.isInGameplayState() && this.getMouseControlledPlayer()) return;

        const gamepads = this.getGamepads();
        for (const gp of gamepads) {
            if (!gp) continue;
            
            // Check buttons
            for (const btn of gp.buttons) {
                if (btn?.pressed) {
                    this.cursorVisible = false;
                    if (this.domCursor) this.domCursor.style.display = 'none';
                    return;
                }
            }
            
            // Check axes with a small deadzone to ignore stick drift
            for (const axis of gp.axes) {
                if (Math.abs(axis) > 0.1) {
                    this.cursorVisible = false;
                    if (this.domCursor) this.domCursor.style.display = 'none';
                    return;
                }
            }
        }
    }

    readControllerMenuPress(pad, button) {
        const previous = this.menuControllerButtons.get(button);
        const held = Boolean(pad?.buttons[button]?.pressed);
        const samePad = previous?.index === pad?.index && previous?.id === pad?.id;
        this.menuControllerButtons.set(button, {
            index: pad?.index, id: pad?.id, held, seen: Boolean(pad) || Boolean(previous?.seen)
        });
        return held && (samePad ? !previous?.held : !previous?.seen);
    }

    // Gamepad Start button (button index 9) acts like Escape: toggles the floating pause menu
    updateStartButton() {
        const gamepads = this.getGamepads();
        const pad = this.gameState === GAME_MODE.EXPERIMENTAL ? gamepads[0]
            : gamepads.find(gp => gp?.buttons[9]?.pressed) || gamepads[0];
        const pressed = this.readControllerMenuPress(pad, 9);
        if (pressed && this.isInGameplayState() && !this.isShopMenuOpen && !this.activeModal
            && !this.optionsOpenedFromPause && !this.localInputSuspended && !globalThis.document?.hidden) {
            this.togglePauseMenu();
        }
    }

    updateSplash(dt) {
        this.splashTimer += dt;
        
        // Handle Gamepad Advance
        const gamepads = this.getGamepads();
        for (const gp of gamepads) {
            if (gp) {
                for (const btn of gp.buttons) {
                    if (btn?.pressed) {
                        this.advanceFromSplash();
                        return;
                    }
                }
            }
        }

        if (this.splashPhase === 'FADE_IN') {
            this.splashAlpha = Math.min(1, this.splashTimer / 2);
            if (this.splashTimer > 3) {
                this.splashPhase = 'FADE_OUT';
                this.splashTimer = 0;
            }
        } else if (this.splashPhase === 'FADE_OUT') {
            this.splashAlpha = Math.max(0, 1 - this.splashTimer / 2);
            if (this.splashTimer > 3) {
                this.audio.unlock(); 
                this.returnToMenu();
            }
        }
    }

    advanceFromSplash() {
        this.audio.unlock();
        this.returnToMenu();
    }

    updateMenuNavigation(dt, shopConfirmPressed = false) {
        if (this.titleInputLockTimer > 0) return; 

        const gamepads = this.getGamepads();
        const gp = Array.from(gamepads).find(gamepad => gamepad !== null) || null;
        if (!gp) return;

        if (this.menuCooldown > 0) {
            this.menuCooldown -= dt;
            if (!shopConfirmPressed) return;
        }

        // Determine the topmost active menu container. Modal and Game Over
        // layers live outside the normal menu overlay but share this contract.
        let activeMenu = null;
        const potentialContainers = this.isShopMenuOpen
            ? ['adventure-shop-menu']
            : this.victoryContinueConfirmationActive
            ? ['victory-continue-confirmation']
            : this.victoryScreenActive
                ? ['victory-screen']
                : this.activeModal === 'quit'
            ? ['quit-confirmation']
            : this.arcadeGameOver
                ? ['arcade-game-over']
                : ['profile-delete-confirmation', 'experimental-profile-actions', 'help-popup', 'main-options-popup', 'botless-popup', 'options-popup', 'coop-menu', 'solo-menu', 'experimental-profile-menu', 'experimental-menu', 'arcade-menu', 'main-menu'];
        for (const id of potentialContainers) {
            const el = document.getElementById(id);
            if (el && !el.classList.contains('hidden')) {
                activeMenu = el;
                // If it's a menu-level container, only count it if it's the specific active one
                if (id === 'solo-menu' || id === 'experimental-profile-menu' || id === 'experimental-menu' || id === 'arcade-menu' || id === 'main-menu') {
                    // These are siblings in menu-overlay
                }
                break;
            }
        }

        if (!activeMenu) return;

        // Reset index if we switched menus
        if (this.lastActiveMenuId !== activeMenu.id) {
            // Clear focused class from previous menu
            if (this.lastActiveMenuId) {
                const prev = document.getElementById(this.lastActiveMenuId);
                if (prev) prev.querySelectorAll('.focused').forEach(el => el.classList.remove('focused'));
            }
            this.menuIndex = 0;
            this.lastActiveMenuId = activeMenu.id;
        }

        // Find all interactive elements in the visible menu
        const buttons = this.getInteractiveElements(activeMenu);

        if (buttons.length === 0) return;

        const focusedIndex = buttons.indexOf(activeMenu.querySelector('.focused'));
        if (focusedIndex >= 0) this.menuIndex = focusedIndex;

        // Boundary check for menuIndex
        if (this.menuIndex >= buttons.length) this.menuIndex = 0;

        // Navigation (Stick or D-pad)
        const iy = gp.axes[1];
        const ix = gp.axes[0];
        const up = gp.buttons[12]?.pressed || iy < -0.5;
        const down = gp.buttons[13]?.pressed || iy > 0.5;
        const left = gp.buttons[14]?.pressed || ix < -0.5;
        const right = gp.buttons[15]?.pressed || ix > 0.5;

        const direction = up ? 'up' : down ? 'down' : left ? 'left' : right ? 'right' : null;
        const current = buttons.find(button => button.classList.contains('focused')) || buttons[this.menuIndex] || buttons[0];
        const target = direction ? this.findSpatialMenuTarget(current, buttons, direction) : current;
        const changed = target !== current;
        this.menuIndex = Math.max(0, buttons.indexOf(target));

        if (changed || !activeMenu.querySelector('.focused')) {
            this.menuCooldown = 0.2;
            // Visual feedback
            buttons.forEach((btn, i) => {
                if (i === this.menuIndex) btn.classList.add('focused');
                else btn.classList.remove('focused');
            });
            if (this.isShopMenuOpen) target.focus();
        }

        // Selection (A / Button 0)
        if (this.isShopMenuOpen ? shopConfirmPressed : gp.buttons[0]?.pressed) {
            const selectedBtn = buttons[this.menuIndex];
            if (selectedBtn) {
                selectedBtn.click();
                this.menuCooldown = 0.3;
            }
        }
    }

    update(dt) {
        if (this.victoryFadeActive) {
            this.victoryFadeTimer += dt;
            if (this.victoryFadeTimer >= VICTORY_FADE_DURATION_SECONDS) {
                Game.prototype.showVictoryScreen.call(this);
            }
            return;
        }
        if (this.victoryScreenActive) return;
        if (this.gameState === GAME_MODE.EXPERIMENTAL) {
            Game.prototype.reconcileExperimentalWorldRespawns.call(this);
            this.updateExperimentalMessages(dt);
            this.updateExperimentalDialogue(dt);
        }
        const gamepads = this.getGamepads();
        const prestigeTriggers = [];
        const lockedNPCs = [];
        const worldRules = this.getWorldRules();
        const experimentalActivity = worldRules.usesRooms
            ? Game.prototype.createExperimentalActivityContext.call(this) : null;
        const activeExperimentalAreaIds = experimentalActivity?.areaIds || null;
        const simulationAsteroids = worldRules.usesRooms
            ? Game.prototype.getExperimentalActivityEntities.call(this, experimentalActivity, 'asteroids')
            : this.asteroids;
        const simulationHazards = worldRules.usesRooms
            ? Game.prototype.getExperimentalActivityEntities.call(this, experimentalActivity, 'hazards')
            : this.hazards;

        for (let player of this.players) {
            if (player.advanceSpecterLifetime?.(dt)) continue;
            if (player.isEliminated) continue; // Skip eliminated players completely
            if (player.isNPC && worldRules.usesRooms
                && !activeExperimentalAreaIds.has(player.roomId)) {
                player.npcTarget = null;
                if (player.aimLockActive) player.clearAimLock();
                player.shouldFire = false;
                player.isThrusting = false;
                continue;
            }

            if (!player.isDead) {
                player.previousX = player.x;
                player.previousY = player.y;
                if (this.coopPilots && !player.isNPC) {
                    this.updateCoopAdventurePilot(player, dt, worldRules, this.coopInputs.get(-player.id));
                } else if (worldRules.usesRooms && player.id === 1 && !player.isNPC) {
                    this.updateSoloAdventurePilot(player, dt, worldRules, this.getAssignedGamepad(player, gamepads));
                } else if (player.id <= 2 && !player.isNPC) {
                    const oldPrestigeLevel = player.prestigeLevel;
                    const inputCamera = player.id === 1 ? this.getPlayerOneCamera() : this.camera;
                    if (player.id === 1) this.updateTouchAimLock();
                    if (!this.victoryFadeActive && !this.victoryScreenActive && player.id === 1 && this.mouse.m2Pressed && this.mouse.m2Held) {
                        this.beginPlayerOneAimLock(player, inputCamera);
                    }
                    const assignedGamepad = this.getAssignedGamepad(player, gamepads);
                    if (player.controlMode === 'GAMEPAD') this.updateControllerAimLock(player, assignedGamepad);
                    else if (player.controllerAimLockPhase !== 'ARMED') player.resetControllerAimLock();
                    const isAimTargetValid = target => this.isValidAimLockTarget(player, target);
                    const touchIntent = player.id === 1 ? this.getTouchIntent() : null;
                    player.update(dt, {
                        keys: this.keys,
                        mouse: this.mouse,
                        camera: inputCamera,
                        others: this.players,
                        asteroids: this.asteroids,
                        gamepads,
                        isSplitScreen: this.gameState === GAME_MODE.PVP,
                        transformationKills: this.transformationKills,
                        hazards: this.hazards,
                        isAimTargetValid,
                        allowTransformations: this.areTransformationsEnabled(),
                        worldRules,
                        touchIntent,
                        movementAxisMode: this.movementAxisMode
                    });
                    Game.prototype.applyBeamHookConstraint.call(this, player);
                    if (player.id === 1 && this.touch.persistentLock && !player.aimLockActive) this.touch.persistentLock = false;
                    if (player.id === 1) {
                        this.mouse.m2Pressed = false;
                        this.mouse.m2Released = false;
                    }
                    
                    if (player.prestigeLevel > oldPrestigeLevel) {
                        prestigeTriggers.push(player);
                        // Trigger on-screen message for local human players
                        if (player.id === 1 || player.id === 2) {
                            const nextReq = (player.prestigeLevel + 1) * 20 + ((player.prestigeLevel) * (player.prestigeLevel + 1) / 2) * 20;
                            const currentReq = player.prestigeLevel * 20 + ((player.prestigeLevel - 1) * player.prestigeLevel / 2) * 20;
                            const diff = nextReq - currentReq;
                            
                            this.vfx.push({
                                roomId: player.roomId,
                                text: `${currentReq} KILLS! TRANSFORMATION ACHIEVED! NEXT TRANSFORMATION: ${diff} KILLS`,
                                life: 4.0,
                                flashTimer: 0,
                                flashCount: 0,
                                visible: true,
                                update(dt) {
                                    this.life -= dt;
                                    this.flashTimer += dt;
                                    if (this.flashTimer > 0.66) { // Slow flash (approx 3 times in 4 seconds)
                                        this.flashTimer = 0;
                                        this.visible = !this.visible;
                                        if (!this.visible) this.flashCount++;
                                    }
                                    if (this.life <= 0) this.finished = true;
                                },
                                draw(ctx) {
                                    if (!this.visible) return;
                                    ctx.save();
                                    ctx.font = 'bold 30px "Courier New", monospace'; // 8-bit style
                                    ctx.fillStyle = '#00ffff';
                                    ctx.textAlign = 'center';
                                    ctx.shadowBlur = 10;
                                    ctx.shadowColor = '#000';
                                    ctx.fillText(this.text, DESIGN_WIDTH / 2, DESIGN_HEIGHT / 3);
                                    ctx.restore();
                                }
                            });
                            Game.prototype.indexExperimentalEntity.call(this, 'vfx', this.vfx.at(-1));
                        }
                    }
                    
                    // Firing Logic
                    if (player.id === 1 && player.controlMode === 'KEYBOARD') {
                        // Mouse Autofire
                        if (!this.victoryFadeActive && !this.victoryScreenActive && this.mouse.clicked && player.shotTimer <= 0) {
                            this.handleFire(player.id);
                        }
                    }
                    if (player.id === 1 && player.shouldFire && player.shotTimer <= 0
                        && !this.victoryFadeActive && !this.victoryScreenActive) this.handleFire(player.id);

                    // Gamepad Firing logic
                    if (assignedGamepad && Game.prototype.canAcceptGameplayInput.call(this)) {
                        const rt = assignedGamepad.buttons[7]; // R2 / RT
                        if (rt?.pressed && player.shotTimer <= 0) {
                            this.handleFire(player.id);
                        }
                    }
                } else if (player.isNPC) {
                    const npcCandidates = worldRules.usesRooms
                        ? Game.prototype.getExperimentalNPCCandidates.call(
                            this, experimentalActivity, player.roomId
                        ) : null;
                    const localPlayers = npcCandidates?.players || this.players;
                    const localAsteroids = npcCandidates?.asteroids || this.asteroids;
                    const localHazards = npcCandidates?.hazards || this.hazards;
                    const usesNPCCombatPatterns = Game.prototype.isLivingOrdinaryExperimentalRoomEnemy.call(this, player);
                    const usesTacticalLock = usesNPCCombatPatterns || player.isSector9BBGEncounterNPC;
                    player.update(dt, {
                        camera: this.camera,
                        others: localPlayers,
                        asteroids: localAsteroids,
                        transformationKills: this.transformationKills,
                        hazards: localHazards,
                        isNPCTargetCandidate: worldRules.usesRooms
                            ? candidate => Game.prototype.isHostileTarget.call(this, player, candidate)
                            : null,
                        usesNPCCombatPatterns,
                        isAimTargetValid: usesTacticalLock
                            ? target => Game.prototype.isValidNPCTacticalLockTarget.call(this, player, target)
                            : null,
                        allowTransformations: this.areTransformationsEnabled(),
                        worldRules
                    });
                    if (player.isFixedPositionNPC) {
                        player.x = player.fixedAnchorX;
                        player.y = player.fixedAnchorY;
                        player.vx = 0;
                        player.vy = 0;
                    }
                    player.resolveNPCLevelUps();
                    if (player.justPrestiged) prestigeTriggers.push(player);
                    
                    if (!this.victoryFadeActive && !this.victoryScreenActive && player.shouldFire) {
                        this.handleFire(player.id);
                        player.shouldFire = false;
                    }
                    if (player.aimLockActive) lockedNPCs.push(player);
                } else {
                    // Remote player prediction
                    player.x += player.vx * dt;
                    player.y += player.vy * dt;
                    if (player.x < 0) player.x += WORLD_WIDTH;
                    if (player.x > WORLD_WIDTH) player.x -= WORLD_WIDTH;
                    if (player.y < 0) player.y += WORLD_HEIGHT;
                    if (player.y > WORLD_HEIGHT) player.y -= WORLD_HEIGHT;
                }
            } else if (player.respawnTimer > 0) {
                player.respawnTimer -= dt;
                if (player.respawnTimer <= 0) {
                    this.respawnPlayer(player);
                }
            }
        }

        Game.prototype.removeExpiredSpecters.call(this);

        for (const prestigePlayer of prestigeTriggers) {
            this.applyPrestigeShieldPulse(prestigePlayer);
            prestigePlayer.justPrestiged = false;
        }

        if (worldRules.usesRooms) {
            this.players
                .filter(player => !player.isDead && !player.isFixedPositionNPC
                    && !player.isTranslationLocked() && (!player.isNPC || !player.isIntangible()))
                .forEach(player => {
                    const collided = this.resolveExperimentalSlide(player);
                    if (!collided || !player.isExperimentalFleeingNPC) return;
                    const room = Game.prototype.getExperimentalRoom.call(this, player.roomId);
                    if (!room) return;
                    player.beginExperimentalSpecterWallRecovery(
                        (room.bounds.left + room.bounds.right) / 2,
                        (room.bounds.top + room.bounds.bottom) / 2
                    );
                });
        } else if (worldRules.bounded) {
            this.players
                .filter(player => !player.isDead && !player.isFixedPositionNPC
                    && !player.isTranslationLocked() && !player.isIntangible())
                .forEach(player => Game.prototype.resolveBoundedSlide.call(this, player, worldRules.room));
        }

        this.players.filter(player => !player.isNPC).forEach(player => {
            Game.prototype.applyScrapMagnet.call(this, player, dt);
        });
        simulationAsteroids.forEach(a => {
            a.previousX = a.x;
            a.previousY = a.y;
            a.update(dt, worldRules);
        });
        simulationHazards.forEach(h => {
            h.previousX = h.x;
            h.previousY = h.y;
            h.update(dt, this, worldRules);
        });
        for (const hazard of [...simulationHazards]) {
            if (hazard instanceof SpaceDebris && hazard.isDestroyed) {
                Game.prototype.removeExpiredSpaceDebris.call(this, hazard);
            }
        }
        if (worldRules.usesRooms) {
            this.resolveExperimentalEntityWalls({ asteroids: simulationAsteroids, hazards: simulationHazards });
            Game.prototype.resolveDefensiveSpraakContacts.call(this, experimentalActivity, dt);
        } else if (worldRules.bounded) {
            Game.prototype.resolveBoundedBodies.call(
                this, simulationAsteroids, simulationHazards, worldRules.room
            );
        }
        
        // Materialize after firing and Satellite updates so newly inserted shots
        // retain the existing same-frame update and collision behavior.
        const simulationProjectiles = worldRules.usesRooms
            ? Game.prototype.getExperimentalActivityEntities.call(this, experimentalActivity, 'projectiles')
            : this.projectiles;
        const activeCameras = this.getActiveCameras();
        let checkedMissileLockOwners;
        
        for (let i = simulationProjectiles.length - 1; i >= 0; i--) {
            const p = simulationProjectiles[i];
            if (p.isOrbital && (!p.owner || p.owner.isEliminated || p.owner.isDead)) {
                this.removeProjectile(p);
                continue;
            }
            const projectilePlayers = worldRules.usesRooms
                ? this.players.filter(player => Game.prototype.isHostileTarget.call(this, p.owner, player))
                : this.players;
            // Ship homing already uses projectilePlayers. A missile lock can instead
            // point into the projectile collection, so recheck that owner's lock
            // after the ship updates and before any of its shots can steer.
            const owner = p.owner;
            if (worldRules.usesRooms && owner instanceof Player && owner.lockedAimTarget instanceof Projectile) {
                checkedMissileLockOwners ??= new Set();
                if (!checkedMissileLockOwners.has(owner)) {
                    checkedMissileLockOwners.add(owner);
                    owner.resolveAimLock(target => Game.prototype.isValidAimLockTarget.call(this, owner, target));
                }
            }
            if (p.isUtilityEventHorizon && p.owner) {
                const lifetimeCamera = this.coopCameras?.get(p.owner)
                    || (p.owner.id === 1 ? this.getPlayerOneCamera() : this.camera);
                const halfWidth = DESIGN_WIDTH / (2 * lifetimeCamera.zoom);
                const halfHeight = DESIGN_HEIGHT / (2 * lifetimeCamera.zoom);
                p.visibleWorldBounds = {
                    left: lifetimeCamera.x - halfWidth,
                    right: lifetimeCamera.x + halfWidth,
                    top: lifetimeCamera.y - halfHeight,
                    bottom: lifetimeCamera.y + halfHeight
                };
            }
            p.update(dt, this.asteroids, projectilePlayers, this.hazards, this.projectiles, worldRules);
            if (worldRules.usesRooms && !p.isUtilityEventHorizon && this.resolveExperimentalProjectileWall(p)) continue;
            if (worldRules.bounded
                && !p.isUtilityEventHorizon
                && Game.prototype.resolveBoundedProjectileWall.call(this, p, worldRules.room)) continue;
            
            // Lasers persist only while on screen (visible in any active camera)
            if (p.isLaser) {
                let isVisible = false;
                for (let cam of activeCameras) {
                    if (cam.isPointOnScreen(p.x, p.y)) {
                        isVisible = true;
                        break;
                    }
                }
                if (!isVisible) {
                    this.removeProjectile(p);
                    continue;
                }
            }
            
            if (p.lifeSpan < 0 && !p.isOrbital) {
                this.removeProjectile(p);
                continue;
            }
        }

        const simulationVfx = worldRules.usesRooms
            ? Game.prototype.getExperimentalActivityEntities.call(this, experimentalActivity, 'vfx')
            : this.vfx;
        for (let i = simulationVfx.length - 1; i >= 0; i--) {
            const v = simulationVfx[i];
            v.update(dt);
            if (v.finished) {
                Game.prototype.unindexExperimentalEntity.call(this, 'vfx', v);
                const canonicalIndex = this.vfx.indexOf(v);
                if (canonicalIndex !== -1) this.vfx.splice(canonicalIndex, 1);
            }
        }

        // Thruster Sounds Removed

        this.checkCollisions({
            projectiles: simulationProjectiles,
            asteroids: simulationAsteroids,
            hazards: simulationHazards,
            areaIds: activeExperimentalAreaIds
        });

        if (worldRules.usesRooms) {
            for (const pilot of this.players) {
                if (pilot.isDead || pilot.isEliminated || pilot.isNPC) continue;
                Game.prototype.updateExperimentalShortcutInteraction.call(this, pilot);
                this.resolveExperimentalPlayerRoomMembership(pilot);
                // Present the bearing after both bodies have moved and contacts have resolved.
                Game.prototype.refreshPlayerAimLockFacing.call(this, pilot);
            }
            for (const npc of lockedNPCs) Game.prototype.refreshPlayerAimLockFacing.call(this, npc);
        }

        this.reconcileArcadeNPCs();
        Game.prototype.updateCombatMusic.call(this, dt);
        
        if (this.players[0]) {
            if (worldRules.bounded) this.camera.useRoomBounds(worldRules.room.bounds);
            else if (worldRules.wrap === false) this.camera.useDirectWorld();
            else this.camera.useWrappedWorld();
            this.camera.follow(this.players[0]);
        }
    }

    getExperimentalCollisionCategory(entity) {
        if (entity instanceof Player) {
            return entity.isNPC
                ? EXPERIMENTAL_COLLISION_CATEGORY.NPC_SHIP
                : EXPERIMENTAL_COLLISION_CATEGORY.HUMAN_PLAYER;
        }
        if (entity instanceof Asteroid) {
            if (entity.size === 'large') return EXPERIMENTAL_COLLISION_CATEGORY.LARGE_ASTEROID;
            if (entity.size === 'medium') return EXPERIMENTAL_COLLISION_CATEGORY.MEDIUM_ASTEROID;
            return EXPERIMENTAL_COLLISION_CATEGORY.SMALL_ASTEROID;
        }
        if (entity instanceof Satellite) return EXPERIMENTAL_COLLISION_CATEGORY.SATELLITE;
        if (entity instanceof SpaceDebris) return EXPERIMENTAL_COLLISION_CATEGORY.SPACE_DEBRIS;
        if (entity instanceof Projectile) {
            if (entity.isOrbital) return EXPERIMENTAL_COLLISION_CATEGORY.ORBITAL;
            if (entity.isTentacle) return EXPERIMENTAL_COLLISION_CATEGORY.TENTACLE;
            if (entity.isMissile || entity.isSkinnyMissile) return EXPERIMENTAL_COLLISION_CATEGORY.MISSILE;
            if (entity.isLaser) return EXPERIMENTAL_COLLISION_CATEGORY.LASER;
            return EXPERIMENTAL_COLLISION_CATEGORY.PROJECTILE;
        }
        return null;
    }

    getExperimentalCollisionWalls(entity) {
        const category = Game.prototype.getExperimentalCollisionCategory.call(this, entity);
        const room = Game.prototype.getExperimentalRoom.call(this, entity?.roomId) || this.experimentalRooms[0];
        const connectedDoors = (this.experimentalDoors || []).filter(door => door.roomIds.includes(room?.id));
        const adjacentDoors = category === EXPERIMENTAL_COLLISION_CATEGORY.HUMAN_PLAYER
            ? connectedDoors.filter(door => Game.prototype.isExperimentalDoorAdjacent.call(this, entity, door)) : [];
        const roomIds = new Set([room?.id]);
        adjacentDoors.forEach(door => door.roomIds.forEach(roomId => roomIds.add(roomId)));
        const walls = [];
        const seenWallIds = new Set();
        for (const roomId of roomIds) {
            const selectedRoom = Game.prototype.getExperimentalRoom.call(this, roomId);
            if (!selectedRoom) continue;
            const selectedWalls = [...selectedRoom.walls];
            for (const door of connectedDoors) {
                if (!door.sharedWallIds?.length) continue;
                const owner = this.experimentalRooms.find(candidate => candidate.walls.some(wall => door.sharedWallIds.includes(wall.id)));
                if (owner) selectedWalls.push(...owner.walls.filter(wall => door.sharedWallIds.includes(wall.id)));
            }
            for (const wall of selectedWalls) {
                if (seenWallIds.has(wall.id)) continue;
                seenWallIds.add(wall.id);
                walls.push(wall);
            }
        }
        for (const door of connectedDoors) {
            if (door.blockedCategories.includes(category)
                || Game.prototype.isExperimentalShortcutDoorLocked.call(this, door, entity)) walls.push(door.blocker);
        }
        return walls;
    }

    getExperimentalCollisionWallCandidates(entity) {
        const category = Game.prototype.getExperimentalCollisionCategory.call(this, entity);
        const room = Game.prototype.getExperimentalRoom.call(this, entity?.roomId) || this.experimentalRooms[0];
        if (!room) return [];
        if (!this.experimentalWallSpatialIndexes?.size) {
            this.experimentalWallSpatialIndexes = createExperimentalWallSpatialIndexes(this.experimentalRooms);
        }
        const connectedDoors = (this.experimentalDoors || []).filter(door => door.roomIds.includes(room.id));
        const adjacentDoors = category === EXPERIMENTAL_COLLISION_CATEGORY.HUMAN_PLAYER
            ? connectedDoors.filter(door => Game.prototype.isExperimentalDoorAdjacent.call(this, entity, door)) : [];
        const roomIds = new Set([room.id]);
        adjacentDoors.forEach(door => door.roomIds.forEach(roomId => roomIds.add(roomId)));
        const previousX = Number.isFinite(entity.previousX) ? entity.previousX : entity.x;
        const previousY = Number.isFinite(entity.previousY) ? entity.previousY : entity.y;
        const expansion = Math.max(0, entity.radius || 0) + (room.collisionEpsilon || 0);
        const queryBounds = {
            left: Math.min(previousX, entity.x) - expansion,
            top: Math.min(previousY, entity.y) - expansion,
            right: Math.max(previousX, entity.x) + expansion,
            bottom: Math.max(previousY, entity.y) + expansion
        };
        const walls = [];
        const seenWallIds = new Set();
        const appendWall = wall => {
            if (!wall || seenWallIds.has(wall.id)) return;
            seenWallIds.add(wall.id);
            walls.push(wall);
        };
        if (category === EXPERIMENTAL_COLLISION_CATEGORY.HUMAN_PLAYER && entity.isIntangible()) {
            // Phase Shifter still passes ordinary walls. Keep the entire closed
            // shortcut boundary solid, including the hallway shoulders and sides.
            for (const door of Game.prototype.getExperimentalLockedShortcutDoors.call(this, entity)) {
                appendWall(door.blocker);
            }
            for (const area of this.experimentalRooms) {
                if (!area.shortcut || entity.unlockedShortcutIds.has(area.shortcut.id)) continue;
                for (const wall of this.experimentalWallSpatialIndexes.get(area.id)?.queryBounds(queryBounds) || []) {
                    appendWall(wall);
                }
            }
            return walls;
        }
        for (const roomId of roomIds) {
            const index = this.experimentalWallSpatialIndexes.get(roomId);
            for (const wall of index?.queryBounds(queryBounds) || []) appendWall(wall);
            for (const door of connectedDoors) {
                if (!door.sharedWallIds?.length) continue;
                const owner = this.experimentalRooms.find(candidate => candidate.walls.some(wall => door.sharedWallIds.includes(wall.id)));
                if (!owner) continue;
                const sharedCandidates = this.experimentalWallSpatialIndexes.get(owner.id)?.queryBounds(queryBounds) || [];
                sharedCandidates.filter(wall => door.sharedWallIds.includes(wall.id)).forEach(appendWall);
            }
        }
        for (const door of connectedDoors) {
            if (door.blockedCategories.includes(category)
                || Game.prototype.isExperimentalShortcutDoorLocked.call(this, door, entity)) appendWall(door.blocker);
        }
        return walls;
    }

    isExperimentalDoorAdjacent(entity, door = this.experimentalDoors?.[0], otherRadius = 0) {
        if (!entity || !door) return false;
        const radius = Math.max(0, entity.radius || 0);
        const room = Game.prototype.getExperimentalRoom.call(this, entity.roomId) || this.experimentalRooms[0];
        const thickness = room?.wallCollisionThickness || 0;
        const margin = radius + Math.max(0, otherRadius) + thickness / 2 + door.transitionTolerance;
        const along = door.orientation === 'HORIZONTAL' ? entity.x : entity.y;
        const across = door.orientation === 'HORIZONTAL' ? entity.y : entity.x;
        return along >= door.openingMin - margin && along <= door.openingMax + margin
            && Math.abs(across - door.boundaryCoordinate) <= margin;
    }

    resolveExperimentalPlayerRoomMembership(player) {
        if (!player || player.isNPC) return player?.roomId || null;
        const previousRoomId = player.roomId;
        const currentRoom = Game.prototype.getExperimentalRoom.call(this, previousRoomId);
        for (const door of (this.experimentalDoors || []).filter(candidate => candidate.roomIds.includes(previousRoomId))) {
            if (Game.prototype.isExperimentalShortcutDoorLocked.call(this, door, player)) continue;
            const along = door.orientation === 'HORIZONTAL' ? player.x : player.y;
            if (along < door.openingMin || along > door.openingMax) continue;
            const candidateId = door.roomIds.find(roomId => roomId !== previousRoomId);
            const candidate = Game.prototype.getExperimentalRoom.call(this, candidateId);
            if (!currentRoom || !candidate) continue;
            const clearance = Math.max(0, player.radius || 0) + door.transitionTolerance;
            const across = door.orientation === 'HORIZONTAL' ? player.y : player.x;
            const direction = door.orientation === 'HORIZONTAL'
                ? Math.sign(candidate.bounds.top - currentRoom.bounds.top)
                : Math.sign(candidate.bounds.left - currentRoom.bounds.left);
            if ((direction > 0 && across > door.boundaryCoordinate + clearance)
                || (direction < 0 && across < door.boundaryCoordinate - clearance)) {
                Game.prototype.unindexExperimentalEntity.call(this, 'players', player, previousRoomId);
                player.roomId = candidateId;
                Game.prototype.indexExperimentalEntity.call(this, 'players', player);
                Game.prototype.recordExperimentalRoomDiscovery.call(this, player);
                break;
            }
        }
        const nextRoom = Game.prototype.getExperimentalRoom.call(this, player.roomId);
        if (player.roomId !== previousRoomId && nextRoom?.roomNumber > 0) {
            Game.prototype.showExperimentalSectorMessage.call(this, nextRoom.roomNumber);
        }
        if (player.roomId !== previousRoomId
            && currentRoom?.roomNumber > 0
            && nextRoom?.roomNumber === 0) {
            Game.prototype.showExperimentalHallwayMessage.call(this);
        }
        return player.roomId;
    }

    findSweptWallHit(entity, walls, thickness) {
        if (!Number.isFinite(entity.previousX) || !Number.isFinite(entity.previousY)) return null;
        const from = { x: entity.previousX, y: entity.previousY };
        const to = { x: entity.x, y: entity.y };
        let firstHit = null;
        for (const wall of walls) {
            const hit = sweptCircleSegmentIntersection(from, to, entity.radius || 0, wall, thickness);
            if (hit && (!firstHit || hit.t < firstHit.hit.t)) firstHit = { hit, wall };
        }
        return firstHit;
    }

    findBoundedWallHit(entity, world = ARCADE_BOUNDED_WORLD) {
        return Game.prototype.findSweptWallHit.call(
            this, entity, world.walls, world.wallCollisionThickness
        );
    }

    resolveBoundedSlide(entity, world = ARCADE_BOUNDED_WORLD) {
        let collided = false;
        const swept = Game.prototype.findBoundedWallHit.call(this, entity, world);
        if (swept) {
            entity.x = swept.hit.x;
            entity.y = swept.hit.y;
            correctWallPenetration(entity, swept.hit, world.collisionEpsilon);
            slideVelocity(entity, swept.hit.normal);
            collided = true;
        }
        for (let pass = 0; pass < world.maxCorrectionPasses; pass++) {
            let passCollision = false;
            for (const wall of world.walls) {
                const contact = circleThickSegmentContact(entity, wall, world.wallCollisionThickness);
                if (!contact) continue;
                correctWallPenetration(entity, contact, world.collisionEpsilon);
                slideVelocity(entity, contact.normal);
                passCollision = true;
                collided = true;
            }
            if (!passCollision) break;
        }
        return collided;
    }

    resolveBoundedBodies(asteroids = this.asteroids, hazards = this.hazards, world = ARCADE_BOUNDED_WORLD) {
        for (const entity of [...asteroids, ...hazards]) {
            const swept = Game.prototype.findBoundedWallHit.call(this, entity, world);
            if (swept) {
                entity.x = swept.hit.x;
                entity.y = swept.hit.y;
                correctWallPenetration(entity, swept.hit, world.collisionEpsilon);
                reflectVelocity(entity, swept.hit.normal);
            }
            for (const wall of world.walls) {
                const contact = circleThickSegmentContact(entity, wall, world.wallCollisionThickness);
                if (!contact) continue;
                correctWallPenetration(entity, contact, world.collisionEpsilon);
                reflectVelocity(entity, contact.normal);
            }
        }
    }

    resolveBoundedProjectileWall(projectile, world = ARCADE_BOUNDED_WORLD) {
        if (projectile.isRemoved) return false;
        const swept = Game.prototype.findBoundedWallHit.call(this, projectile, world);
        if (!swept) return false;
        projectile.x = swept.hit.x;
        projectile.y = swept.hit.y;
        if (projectile.isMissile || projectile.isSkinnyMissile) {
            if (projectile.isSkinnyMissile) this.detonateAoEProjectile(projectile);
            else this.detonateMissile(projectile);
        }
        this.removeProjectile(projectile);
        return true;
    }

    resolveExperimentalSlide(entity) {
        const room = Game.prototype.getExperimentalRoom.call(this, entity.roomId) || this.experimentalRooms[0];
        if (!room) return false;
        const walls = Game.prototype.getExperimentalCollisionWallCandidates.call(this, entity);
        let collided = false;
        const swept = Game.prototype.findSweptWallHit.call(this, entity, walls, room.wallCollisionThickness);
        if (swept) {
            entity.x = swept.hit.x;
            entity.y = swept.hit.y;
            correctWallPenetration(entity, swept.hit, room.collisionEpsilon);
            slideVelocity(entity, swept.hit.normal);
            collided = true;
        }
        for (let pass = 0; pass < room.maxCorrectionPasses; pass++) {
            let passCollision = false;
            for (const wall of walls) {
                const contact = circleThickSegmentContact(entity, wall, room.wallCollisionThickness);
                if (!contact) continue;
                correctWallPenetration(entity, contact, room.collisionEpsilon);
                slideVelocity(entity, contact.normal);
                passCollision = true;
                collided = true;
            }
            if (!passCollision) break;
        }
        return collided;
    }

    resolveDefensiveSpraakContacts(activity, dt) {
        for (const roomId of activity.areaIds) {
            const asteroids = Game.prototype.getExperimentalActivityAreaEntities.call(this, activity, roomId, 'asteroids');
            const players = Game.prototype.getExperimentalActivityAreaEntities.call(this, activity, roomId, 'players');
            for (const spraak of players) {
                if (spraak.disposition !== SPRAAK_DISPOSITION.DEFENSIVE || spraak.isDead || spraak.isEliminated) continue;
                if (spraak.resolveDefensiveAsteroidContacts(asteroids, dt)) this.resolveExperimentalSlide(spraak);
            }
        }
    }

    resolveExperimentalEntityWalls(simulationEntities = null) {
        const fallbackRoom = this.experimentalRooms[0];
        if (!fallbackRoom) return;
        const destroyedSmall = [];
        const asteroids = simulationEntities?.asteroids || this.asteroids;
        const hazards = simulationEntities?.hazards || this.hazards;
        for (const asteroid of asteroids) {
            const room = Game.prototype.getExperimentalRoom.call(this, asteroid.roomId) || fallbackRoom;
            const walls = Game.prototype.getExperimentalCollisionWallCandidates.call(this, asteroid);
            const swept = Game.prototype.findSweptWallHit.call(this, asteroid, walls, room.wallCollisionThickness);
            if (swept) {
                if (asteroid.size === 'small') {
                    destroyedSmall.push({ asteroid, replenish: swept.wall.isDoorBlocker === true });
                    continue;
                }
                asteroid.x = swept.hit.x;
                asteroid.y = swept.hit.y;
                correctWallPenetration(asteroid, swept.hit, room.collisionEpsilon);
                reflectVelocity(asteroid, swept.hit.normal);
            }
            for (const wall of walls) {
                const contact = circleThickSegmentContact(asteroid, wall, room.wallCollisionThickness);
                if (!contact) continue;
                if (asteroid.size === 'small') {
                    destroyedSmall.push({ asteroid, replenish: wall.isDoorBlocker === true });
                    break;
                }
                correctWallPenetration(asteroid, contact, room.collisionEpsilon);
                reflectVelocity(asteroid, contact.normal);
            }
        }
        for (const { asteroid, replenish } of destroyedSmall) {
            const roomId = asteroid.roomId;
            asteroid.hits = asteroid.maxHits - 1;
            this.hitTarget(asteroid, null);
            if (replenish && this.gameState === GAME_MODE.EXPERIMENTAL) this.spawnAsteroid('small', undefined, undefined, roomId);
        }
        for (const hazard of hazards) {
            const room = Game.prototype.getExperimentalRoom.call(this, hazard.roomId) || fallbackRoom;
            const walls = Game.prototype.getExperimentalCollisionWallCandidates.call(this, hazard);
            const swept = Game.prototype.findSweptWallHit.call(this, hazard, walls, room.wallCollisionThickness);
            if (swept) {
                hazard.x = swept.hit.x;
                hazard.y = swept.hit.y;
                correctWallPenetration(hazard, swept.hit, room.collisionEpsilon);
                reflectVelocity(hazard, swept.hit.normal);
            }
            for (const wall of walls) {
                const contact = circleThickSegmentContact(hazard, wall, room.wallCollisionThickness);
                if (!contact) continue;
                correctWallPenetration(hazard, contact, room.collisionEpsilon);
                reflectVelocity(hazard, contact.normal);
            }
        }
    }

    resolveExperimentalProjectileWall(projectile) {
        const room = Game.prototype.getExperimentalRoom.call(this, projectile.roomId) || this.experimentalRooms[0];
        if (!room || projectile.isRemoved || projectile.isUtilityEventHorizon) return false;
        const from = { x: projectile.previousX ?? projectile.x, y: projectile.previousY ?? projectile.y };
        const to = { x: projectile.x, y: projectile.y };
        let firstHit = null;
        for (const wall of Game.prototype.getExperimentalCollisionWallCandidates.call(this, projectile)) {
            const hit = sweptCircleSegmentIntersection(from, to, projectile.radius || 0, wall, room.wallCollisionThickness);
            if (hit && (!firstHit || hit.t < firstHit.t)) firstHit = hit;
        }
        if (!firstHit) return false;
        projectile.x = firstHit.x;
        projectile.y = firstHit.y;
        if (projectile.isMissile || projectile.isSkinnyMissile) {
            if (projectile.isSkinnyMissile) this.detonateAoEProjectile(projectile);
            else this.detonateMissile(projectile);
        }
        this.removeProjectile(projectile);
        return true;
    }

    respawnPlayer(player) {
        player.resetTransientLifeState();

        const primaryMusicPlayer = Game.prototype.getPrimaryMusicPlayer.call(this);
        if (!player.isNPC && player === primaryMusicPlayer && this.gameState !== GAME_MODE.ARCADE) {
            Game.prototype.beginGameplayMusic.call(this);
        }

        if (this.gameState === GAME_MODE.EXPERIMENTAL) {
            const previousRoomId = player.roomId;
            const previousRoom = Game.prototype.getExperimentalRoom.call(this, previousRoomId);
            const room = player.isNPC
                ? (Game.prototype.allowsOrdinaryExperimentalNPCPopulation.call(this, previousRoom)
                    ? previousRoom
                    : this.experimentalRooms.find(area => Game.prototype.allowsOrdinaryExperimentalNPCPopulation.call(this, area)))
                : (this.experimentalRooms.find(area => area.roomNumber === 1) || this.experimentalRooms[0]);
            if (player.isNPC && !room) {
                player.isEliminated = true;
                player.respawnTimer = 0;
                return;
            }
            const roomId = room.id;
            const spawn = player.isNPC
                ? this.findExperimentalSpawn(player.radius, this.players, roomId)
                : {
                    x: (room.bounds.left + room.bounds.right) / 2,
                    y: (room.bounds.top + room.bounds.bottom) / 2
                };

            if (previousRoomId !== roomId) {
                Game.prototype.unindexExperimentalEntity.call(this, 'players', player, previousRoomId);
            }
            player.x = spawn.x;
            player.y = spawn.y;
            // A respawn is a teleport, not a movement sweep. Keep the wall-collision
            // baseline at the new position so stale pre-death coordinates cannot
            // pull the player back toward another room boundary this frame.
            player.previousX = spawn.x;
            player.previousY = spawn.y;
            player.roomId = roomId;
            if (this.coopPilots) player.presentationWarp = (player.presentationWarp || 0) + 1;
            Game.prototype.indexExperimentalEntity.call(this, 'players', player);

            if (player.isNPC) {
                player.resetLevelProgress();
                const npcLevel = room.npcLevel;
                player.configureShields(this.startingShieldCharges, getShieldRechargeDelay(this.shieldRechargeRate));
                player.initializeNPCLevel(npcLevel, Math.random);
                const humanColor = this.players.find(candidate => !candidate.isNPC)?.color;
                player.color = chooseDifferentPlayerColor(humanColor);
                player.rollAggression();
            } else {
                Game.prototype.recordExperimentalRoomDiscovery.call(this, player);
                // A co-op seat keeps its faction color through respawn.
                if (!this.coopPilots) player.color = chooseDifferentPlayerColor(player.color);
                player.startExperimentalRespawnPhase(spawn.x, spawn.y);
                Game.prototype.spawnExperimentalPlayerSpecter.call(this, player);
                Game.prototype.showExperimentalSectorMessage.call(this, 1);
            }
            return;
        }

        // Pick a spawn point far from other players
        let bestSpawn = { x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2 };
        let maxMinDist = -1;

        // Test the centers of the 9x9 sectors
        for (let row = 0; row < 9; row++) {
            for (let col = 0; col < 9; col++) {
                const tx = col * DESIGN_WIDTH + DESIGN_WIDTH / 2;
                const ty = row * DESIGN_HEIGHT + DESIGN_HEIGHT / 2;
                
                let minDistToOther = Infinity;
                for (let other of this.players) {
                    if (other === player || other.isDead) continue;
                    const d = Math.hypot(other.x - tx, other.y - ty);
                    if (d < minDistToOther) minDistToOther = d;
                }

                if (minDistToOther > maxMinDist) {
                    maxMinDist = minDistToOther;
                    bestSpawn = { x: tx, y: ty };
                }
            }
        }

        player.x = bestSpawn.x;
        player.y = bestSpawn.y;

        // Re-roll NPC aggression range (1-5) on every respawn
        if (player.isNPC) {
            player.rollAggression();
        }
    }

    isCombatSourceLocked(source) {
        const owner = source?.owner || source;
        return owner?.isWeaponLocked?.() === true;
    }

    hitTarget(target, killer) {
        if (!target || target.isDestroyed || Game.prototype.isCombatSourceLocked.call(this, killer)) return;
        if (this.gameState === GAME_MODE.EXPERIMENTAL && target.isDebris) return;
        
        target.hits++;
        if (target.hits >= target.maxHits) {
            target.isDestroyed = true;
            Game.prototype.clearAimLocksForTarget.call(this, target, { destroyed: true });
            // Spatial audio
            const cameras = this.getActiveCameras();
            Game.prototype.playSpatialEvent.call(this, 'explosion', target.x, target.y, target.roomId, cameras);
            
            this.createExplosion(target.x, target.y, target.radius, target.roomId);
            
            if (target instanceof Asteroid) {
                if (target.size === 'large') {
                    this.awardXP(killer, 1, target);
                    Game.prototype.rollSpraakSpawn.call(this, target);
                    for (let i = 0; i < 3; i++) this.spawnAsteroid('medium', target.x, target.y, target.roomId);
                    
                    // Queue a respawn for a new large asteroid
                    const delay = 12 + Math.random() * 32; // 12 to 44 seconds
                    const clusterId = target.orbit?.clusterId;
                    Game.prototype.scheduleEnvironmentReplacement.call(this, delay, target.roomId, 'asteroids', () => {
                        if (this.gameState === GAME_MODE.EXPERIMENTAL && clusterId) {
                            this.spawnRpgLargeAsteroid(clusterId, target.roomId);
                        } else {
                            this.spawnAsteroid('large', undefined, undefined, target.roomId);
                        }
                    });
                } else if (target.size === 'medium') {
                    for (let i = 0; i < 3; i++) {
                        if (this.gameState === GAME_MODE.EXPERIMENTAL && Math.random() < RPG_DEBRIS_DROP_CHANCE) {
                            Game.prototype.spawnDebrisBurst.call(this, target.x, target.y, target.roomId, 1);
                        } else {
                            this.spawnAsteroid('small', target.x, target.y, target.roomId);
                        }
                    }
                }

                const currentIndex = this.asteroids.indexOf(target);
                if (currentIndex !== -1) {
                    Game.prototype.unindexExperimentalEntity.call(this, 'asteroids', target);
                    this.asteroids.splice(currentIndex, 1);
                }
            } else if (target.isDebris || target.isSatellite) {
                this.awardXP(killer, target.isSatellite ? 15 : 5, target);

                const currentIndex = this.hazards.indexOf(target);
                if (currentIndex !== -1) {
                    Game.prototype.unindexExperimentalEntity.call(this, 'hazards', target);
                    this.hazards.splice(currentIndex, 1);
                }

                // If satellite, spawn another one
                if (target.isSatellite && Game.prototype.shouldSpawnExperimentalReplacement.call(this, target.roomId, 'satellites')) {
                    this.spawnSatellite(target.roomId);
                }
                if (target.isSatellite && this.gameState === GAME_MODE.EXPERIMENTAL
                    && Math.random() < RPG_DEBRIS_DROP_CHANCE) {
                    const count = 1 + Math.floor(Math.random() * 3);
                    Game.prototype.spawnDebrisBurst.call(this, target.x, target.y, target.roomId, count);
                }
                
                // If debris, maybe respawn later like asteroids
                if (target.isDebris && this.gameState !== GAME_MODE.EXPERIMENTAL) {
                    const delay = 30 + Math.random() * 60;
                    Game.prototype.scheduleEnvironmentReplacement.call(this, delay, target.roomId, 'debris', () => {
                        this.spawnSpaceDebris(target.roomId);
                    });
                }
                return; // Prevent kills/high-tide tracking for debris/satellites
            }
        }
    }

    removeExpiredSpaceDebris(debris) {
        if (!(debris instanceof SpaceDebris) || !debris.isDestroyed) return false;
        Game.prototype.unindexExperimentalEntity.call(this, 'hazards', debris);
        const index = this.hazards.indexOf(debris);
        if (index === -1) return false;
        this.hazards.splice(index, 1);
        return true;
    }

    destroySmallAsteroidEnvironmentally(asteroid) {
        if (!(asteroid instanceof Asteroid) || asteroid.size !== 'small' || asteroid.isDestroyed) return false;
        asteroid.hits = asteroid.maxHits - 1;
        this.hitTarget(asteroid, null);
        return asteroid.isDestroyed;
    }

    applyStandardTargetDamage(target, amount, killer) {
        const damage = Math.max(0, Math.floor(Number(amount) || 0));
        for (let point = 0; point < damage && target && !target.isDestroyed; point++) {
            this.hitTarget(target, killer);
        }
    }

    removeProjectile(projectile) {
        if (!projectile || projectile.isRemoved) return false;
        projectile.isRemoved = true;
        this.projectileCompactionPending = true;
        Game.prototype.unindexExperimentalEntity.call(this, 'projectiles', projectile);
        this.clearAimLocksForTarget(projectile, { destroyed: projectile.hasDetonated });
        return true;
    }

    compactRemovedProjectiles() {
        if (!this.projectileCompactionPending) return 0;
        let writeIndex = 0;
        for (const projectile of this.projectiles) {
            if (!projectile?.isRemoved) this.projectiles[writeIndex++] = projectile;
        }
        const removedCount = this.projectiles.length - writeIndex;
        this.projectiles.length = writeIndex;
        this.projectileCompactionPending = false;
        return removedCount;
    }

    clearAimLocksForTarget(target, { destroyed = false } = {}) {
        const resumeSearch = destroyed && this.gameState === GAME_MODE.EXPERIMENTAL;
        for (const player of this.players) {
            if (player.lockedAimTarget === target) player.clearAimLock(undefined, { resumeSearch });
        }
    }

    applyPrestigeShieldPulse(sourcePlayer) {
        const cameras = this.getActiveCameras();

        for (const player of this.players) {
            if (!player || player === sourcePlayer || player.isDead || player.isEliminated) continue;
            if (player.grantShieldCharge()) {
                Game.prototype.playSpatialEvent.call(this, 'shield_hit', player.x, player.y, player.roomId, cameras);
            }
        }
    }

    playerDeath(player, killer) {
        return Game.prototype.resolvePlayerDamage.call(this, player, 1, killer);
    }

    resolvePlayerDamage(player, amount, killer) {
        if (!player || player.isDead || player.isDamageImmune()) return;
        if (Game.prototype.isCombatSourceLocked.call(this, killer)) return;
        if (!Game.prototype.canDamagePlayerTarget.call(this, player, killer)) return { shieldsConsumed: 0, hpLost: 0, died: false };

        const damage = Math.max(0, Math.floor(Number(amount) || 0));
        const result = { shieldsConsumed: 0, hpLost: 0, died: false };
        const cameras = this.getActiveCameras();

        for (let point = 0; point < damage && !player.isDead; point++) {
            if (player.consumeShield()) {
                result.shieldsConsumed++;
                continue;
            }

            const hpBefore = player.currentHP;
            const survived = player.takeHPDamage();
            result.hpLost += Math.max(0, hpBefore - player.currentHP);
            if (survived) continue;

            Game.prototype.confirmPlayerDeath.call(this, player, killer, cameras);
            result.died = player.isDead;
        }

        const primaryPlayer = Game.prototype.getPrimaryMusicPlayer.call(this);
        const isPrimaryHuman = !player.isNPC && player === primaryPlayer;
        const isNPCShipHit = player.isNPC
            && Game.prototype.isShipDamageSource.call(this, killer);

        if (result.shieldsConsumed > 0 || result.hpLost > 0) {
            const provokable = !result.died && player.entityType === SPRAAK_ENTITY_TYPE;
            const attacker = provokable || this.onCoopPresentationEvent
                ? Game.prototype.resolveCombatParticipant.call(this, killer) : null;
            if (provokable) {
                player.provoke(attacker, this.players);
            }
            this.onCoopPresentationEvent?.({
                type: 'damage', pilot: player.isNPC ? null : player.id, npc: player.isNPC,
                combat: isNPCShipHit || (!player.isNPC && Game.prototype.isNPCDamageSource.call(this, killer)),
                attacker: attacker?.id,
                x: player.x, y: player.y, roomId: player.roomId,
                shield: result.shieldsConsumed > 0, hull: result.hpLost > 0
            });
        }
        if (result.shieldsConsumed > 0) {
            player.markShieldLoss();
        }
        if (result.shieldsConsumed > 0 && !this.onCoopPresentationEvent) {
            if (isPrimaryHuman) {
                this.audio?.play?.('player_shield_hit');
            } else if (isNPCShipHit) {
                Game.prototype.playSpatialEvent.call(
                    this,
                    'player_shield_hit',
                    player.x,
                    player.y,
                    player.roomId,
                    cameras
                );
            } else {
                Game.prototype.playSpatialEvent.call(this, 'shield_hit', player.x, player.y, player.roomId, cameras);
            }
        }
        if (result.hpLost > 0) {
            player.markHullLoss();
        }
        if (result.hpLost > 0 && !this.onCoopPresentationEvent) {
            if (isPrimaryHuman) {
                this.audio?.play?.('player_hull_hit');
            } else if (isNPCShipHit) {
                Game.prototype.playSpatialEvent.call(
                    this,
                    'player_hull_hit',
                    player.x,
                    player.y,
                    player.roomId,
                    cameras
                );
            }
        }
        if (result.shieldsConsumed > 0 || result.hpLost > 0 || result.died) {
            Game.prototype.refreshCombatMusicForDamage.call(this, killer, player);
        }
        return result;
    }

    getDamageSourceDisplayName(source) {
        if (!source) return 'the Environment';
        if (source.owner && source.owner !== source) return Game.prototype.getDamageSourceDisplayName.call(this, source.owner);
        if (typeof source.name === 'string' && source.name.trim()) return source.name.trim();
        if (source.isSatellite) return 'Satellite';
        if (source.isDebris) return 'Space Debris';
        if (source.size) return `${source.size[0].toUpperCase()}${source.size.slice(1)} Asteroid`;
        return 'the Environment';
    }

    isNPCDamageSource(source) {
        if (!source) return false;
        if (source.owner && source.owner !== source) {
            return Game.prototype.isNPCDamageSource.call(this, source.owner);
        }
        return source.isNPC === true;
    }

    isShipDamageSource(source) {
        if (!source) return false;
        if (source.owner && source.owner !== source) {
            return Game.prototype.isShipDamageSource.call(this, source.owner);
        }
        return this.players.includes(source);
    }

    confirmPlayerDeath(player, killer, cameras = this.getActiveCameras()) {
        if (!player || player.isDead || player.currentHP > 0
            || !Game.prototype.canDamagePlayerTarget.call(this, player, killer)) return;
        player.isDead = true;
        player.deaths++;
        // Scrap is Player-owned progression, but losing it is an authoritative
        // confirmed-death outcome. Capture the pre-death amount for the one
        // respawn Specter's recovery drop, then clear Scrap before persistence
        // can observe the death.
        if (!player.isNPC) {
            player.pendingSpecterRecoveryScrap = Math.max(0, Number(player.scrap) || 0);
            player.scrap = 0;
        }
        player.resetAimLockInput();
        player.clearUtilityIntents();
        if (!player.isNPC && player.id === 1 && !this.coopPilots) Game.prototype.resetLockInputs.call(this);
        this.clearAimLocksForTarget(player, { destroyed: true });
        player.respawnTimer = player.noRespawn ? 0 : 2;

        if (this.gameState === GAME_MODE.EXPERIMENTAL && player.isNPC && player.isOrdinaryExperimentalNPC) {
            player.isEliminated = true;
            player.respawnTimer = 0;
            Game.prototype.resolveExperimentalOrdinaryNPCDeath.call(this, player);
        }
        if (player.entityType === SPRAAK_ENTITY_TYPE) {
            player.isEliminated = true;
            player.respawnTimer = 0;
            player.clearTarget?.();
            Game.prototype.unindexExperimentalEntity.call(this, 'players', player);
            const index = this.players.indexOf(player);
            if (index !== -1) this.players.splice(index, 1);
        }

        const primaryMusicPlayer = Game.prototype.getPrimaryMusicPlayer.call(this);
        if (!player.isNPC && player === primaryMusicPlayer) {
            this.audio?.play?.('death');
            this.audio?.stopGameplayMusic?.();
            Game.prototype.resetCombatMusicState.call(this);
        }

        if (this.gameState === GAME_MODE.EXPERIMENTAL && !player.isNPC) {
            Game.prototype.saveExperimentalProfile.call(this, player);
            const deathCause = Game.prototype.isNPCDamageSource.call(this, killer)
                ? "Defeated by Zorka's Enemies"
                : `Destroyed by ${Game.prototype.getDamageSourceDisplayName.call(this, killer)}`;
            this.onCoopPresentationEvent?.({ type: 'death', pilot: player.id, cause: deathCause });
            this.experimentalSectorMessage = {
                text: deathCause,
                detail: 'Returning to Sector 1',
                remaining: Math.max(EXPERIMENTAL_SECTOR_MESSAGE_DURATION, player.respawnTimer)
            };
        }

        // Award the confirmed kill before Hardcore clears the victim's progression.
        if (killer && killer !== player && typeof killer.addCapsule === 'function' && !player.noKillReward) {
            const isSpraak = player.entityType === SPRAAK_ENTITY_TYPE;
            const isSpecter = player.isSpecter === true;
            if (isSpraak) {
                Game.prototype.resolveSpraakKillReward.call(this, player, killer);
            } else if (player.isNPC && !isSpecter) {
                this.awardXP(killer, Game.prototype.getNPCXPReward.call(this, player), player);
            }
            if (this.gameState === GAME_MODE.EXPERIMENTAL && player.isNPC && isSpecter) {
                const creditedPilot = this.coopPilots
                    ? (killer.isNPC ? null : killer)
                    : Game.prototype.getHumanPlayer.call(this);
                const recoveryScrap = player.isExperimentalSpawnSpecter
                    ? Math.max(0, Number(player.specterRecoveryScrap) || 0)
                    : Math.max(0, Number(creditedPilot?.scrap) || 0);
                const debrisCount = Math.floor(recoveryScrap * 0.1);
                if (debrisCount > 0) {
                    Game.prototype.spawnDebrisBurst.call(this, player.x, player.y, player.roomId, debrisCount);
                }
            } else if (this.gameState === GAME_MODE.EXPERIMENTAL && player.isNPC && !isSpraak) {
                let debrisCount;
                debrisCount = 10;
                for (let level = 0; level < Math.max(0, Math.floor(player.level || 0)); level++) {
                    if (Math.random() < 0.5) debrisCount++;
                }
                if (debrisCount > 0) {
                    Game.prototype.spawnDebrisBurst.call(this, player.x, player.y, player.roomId, debrisCount);
                }
            }
            if (player.isNPC) {
                if (!isSpraak) {
                    const capsuleCount = getNPCCapsuleRewardCount(player.level);
                    for (let count = 0; count < capsuleCount; count++) killer.addCapsule();
                }
            } else killer.addCapsule();
            if (!isSpraak) {
                killer.score = (killer.score || 0) + 1;
                killer.killStreak = (killer.killStreak || 0) + 1;
                if (killer.killStreak > (killer.highTide || 0)) killer.highTide = killer.killStreak;
            }
        }

        const isOneLifeHuman = (this.gameState === 'ARCADE' || this.gameState === GAME_MODE.EXPERIMENTAL)
            && !player.isNPC;
        const gameOverResult = isOneLifeHuman ? {
            finalLevel: player.level,
            totalXP: player.totalXP,
            totalCapsulesGained: player.totalCapsulesGained
        } : null;

        const preservesExperimentalProfile = this.gameState === GAME_MODE.EXPERIMENTAL && !player.isNPC;
        if (Game.prototype.isHardcoreActive.call(this) && !preservesExperimentalProfile) player.resetLevelProgress();
        
        // Reset ALL power-up progress on death
        player.powerUpCapsules = 0;
        player.activeGun = 'Normal';
        player.weaponStreamCounts = { Laser: 0, Antigun: 0, Double: 0, Orb: 0 };
        player.ghosts = []; 
        player.resetClip();
        player.restoreShieldCharges(0);
        player.history = []; // Clear history so ghosts don't snap back to old positions on respawn
        player.martianParallelGuns = 1;
        player.resetEvolutionForm();
        // Shop purchases and the selected primary are Player-owned persistent state.
        // Rebuild only their runtime representation after clearing temporary combat state.
        player.restorePurchasedWeaponLoadout();

        // Dying resets this ship's current kill streak AND best High Tide
        player.killStreak = 0;
        player.highTide = 0;
        
        // Spatial explosion sound
        Game.prototype.playSpatialEvent.call(this, 'explosion', player.x, player.y, player.roomId, cameras);
        
        this.createExplosion(player.x, player.y, 50, player.roomId);
        
        if (globalThis.window?.ProgressLogger) {
            window.ProgressLogger.logProgress('player_death');
        }

        if (Game.prototype.isSector9BBGDefender.call(this, player)) {
            Game.prototype.resolveSector9BBGDefenderDeath.call(this, player);
        }

        if (this.gameState === 'ARCADE') {
            player.respawnTimer = 0;
            if (player.isNPC) {
                player.isEliminated = true;
            } else {
                this.showArcadeGameOver(gameOverResult);
            }
        }

    }

    awardXP(killer, amount, source = null) {
        if (!killer || !(this.players.includes(killer) || this.coopPilots?.has(killer)) || typeof killer.addXP !== 'function'
            || !Number.isFinite(amount) || amount <= 0) return 0;
        const levelsGained = killer.addXP(amount);
        if (source && Number.isFinite(source.x) && Number.isFinite(source.y)) {
            Game.prototype.createFloatingText.call(this, `+${amount} XP`, source.x, source.y - (source.radius || 0) - 18, '#ffff66', source.roomId);
        }
        if (levelsGained > 0) Game.prototype.createFloatingText.call(
            this, `LEVEL UP\n+${levelsGained} HP\n+${levelsGained} Shield`,
            killer.x, killer.y - killer.radius - 24, killer.color, killer.roomId, killer);
        if (!killer.isNPC) Game.prototype.saveExperimentalProfile.call(this, killer);
        return levelsGained;
    }

    resolveSpraakKillReward(spraak, killer) {
        const reward = getSpraakXPReward(spraak);
        if (reward <= 0) return 0;
        this.awardXP(killer, reward, spraak);
        return reward;
    }

    getNPCXPReward(npc) {
        if (!npc?.isNPC || !Number.isFinite(npc.level) || npc.level < 1) return 0;
        return Math.floor(npc.level) * 100;
    }

    areExperimentalEntitiesCoLocated(first, second) {
        if (this.gameState !== GAME_MODE.EXPERIMENTAL || first?.roomId === second?.roomId) return true;
        const door = this.experimentalDoors?.find(candidate =>
            candidate.roomIds.includes(first?.roomId) && candidate.roomIds.includes(second?.roomId));
        if (!door) return false;
        const human = first instanceof Player && !first.isNPC
            ? first
            : second instanceof Player && !second.isNPC ? second : null;
        const other = human === first ? second : first;
        const isAdjacentEnvironment = other instanceof Asteroid || other instanceof SpaceDebris || other instanceof Satellite;
        return Boolean(human && isAdjacentEnvironment
            && !Game.prototype.isExperimentalShortcutDoorLocked.call(this, door, human)
            && Game.prototype.isExperimentalDoorAdjacent.call(this, human, door, other?.radius || 0)
            && Game.prototype.isExperimentalDoorAdjacent.call(this, other, door, human.radius || 0));
    }

    areProjectilesColliding(first, second) {
        if (!Game.prototype.isWrappedWorld.call(this)) return checkCollision(first, second);
        const delta = nearestWrappedDisplacement(first.x, first.y, second.x, second.y);
        return Math.hypot(delta.x, delta.y) < first.radius + second.radius;
    }

    consumeCollidingProjectile(projectile) {
        if (!projectile || projectile.isRemoved) return;
        if ((projectile.isMissile || projectile.isSkinnyMissile) && !projectile.hasDetonated) {
            if (projectile.isSkinnyMissile) this.detonateAoEProjectile(projectile);
            else this.detonateMissile(projectile);
        }
        if (!projectile.isRemoved) this.removeProjectile(projectile);
    }

    checkCollisions(simulationEntities = null) {
        const activeProjectiles = simulationEntities?.projectiles || this.projectiles;
        const activeAsteroids = simulationEntities?.asteroids || this.asteroids;
        const activeHazards = simulationEntities?.hazards || this.hazards;
        const hasProjectiles = activeProjectiles.length > 0;
        // Transient broad-phase data belongs to this authoritative collision pass.
        // Canonical arrays remain authoritative, and consumers still validate
        // removal/destruction flags because the indexes intentionally stay stable.
        const collisionContext = {
            activeProjectiles,
            activeAsteroids,
            activeHazards,
            projectilePairs: [...activeProjectiles],
            asteroidIndex: hasProjectiles
                ? Game.prototype.createCollisionSpatialHash.call(this, activeAsteroids) : null,
            hazardIndex: hasProjectiles
                ? Game.prototype.createCollisionSpatialHash.call(this, activeHazards) : null,
            projectileIndex: activeProjectiles.length > 1
                ? Game.prototype.createProjectileCollisionSpatialHash.call(this, activeProjectiles) : null
        };

        // Projectiles vs Asteroids and Hazards
        for (let i = activeProjectiles.length - 1; i >= 0; i--) {
            const p = activeProjectiles[i];
            if (!p || p.isRemoved || p.hasDetonated) continue;
            if (p.isUtilityEventHorizon) continue;

            // Check against Asteroids
            collisionContext.asteroidIndex.forEachNearby(p, a => {
                if (!a || a.isDestroyed) return;
                if (!Game.prototype.areExperimentalEntitiesCoLocated.call(this, p, a)) return;
                if (checkCollision(p, a)) {
                    if (p.isMissile || p.isSkinnyMissile) {
                        if (p.isSkinnyMissile) this.detonateAoEProjectile(p);
                        else this.detonateMissile(p);
                        this.removeProjectile(p);
                    } else if (p.aoeRadius > 0 && !p.isDecoy) {
                        this.detonateAoEProjectile(p);
                        if (!p.isOrbital) this.removeProjectile(p);
                    } else {
                        // Lasers pierce through all asteroids
                        if (!p.isLaser && !p.isOrbital && !p.isTentacle) {
                            this.removeProjectile(p);
                        }
                        this.hitTarget(a, p.owner);
                    }
                    if (!p.isTentacle) return false;
                }
            }, 0, true);

            if (p.isRemoved || p.hasDetonated) continue;

            // Check against Hazards (Space Debris and Satellites)
            collisionContext.hazardIndex.forEachNearby(p, h => {
                if (!h || h.isDestroyed) return;
                if (this.gameState === GAME_MODE.EXPERIMENTAL && h.isDebris) return;
                if (!Game.prototype.areExperimentalEntitiesCoLocated.call(this, p, h)) return;
                if (checkCollision(p, h)) {
                    if (p.isMissile || p.isSkinnyMissile) {
                        if (p.isSkinnyMissile) this.detonateAoEProjectile(p);
                        else this.detonateMissile(p);
                        this.removeProjectile(p);
                    } else if (p.aoeRadius > 0 && !p.isDecoy) {
                        this.detonateAoEProjectile(p);
                        if (!p.isOrbital) this.removeProjectile(p);
                    } else {
                        // Lasers pierce through all hazards (debris/satellites)
                        if (!p.isLaser && !p.isOrbital && !p.isTentacle) {
                            this.removeProjectile(p);
                        }
                        this.hitTarget(h, p.owner);
                    }
                    if (!p.isTentacle) return false;
                }
            }, 0, true);
        }

        // Projectiles vs Players
        for (let i = activeProjectiles.length - 1; i >= 0; i--) {
            const p = activeProjectiles[i];
            if (!p || p.isRemoved || p.hasDetonated) continue;
            if (p.isUtilityEventHorizon) continue;
            const laserContacts = this.gameState === GAME_MODE.EXPERIMENTAL && p.isLaser
                && !p.isDecoy && !p.isMissile && !p.isSkinnyMissile && !(p.aoeRadius > 0) ? [] : null;
            const laserStart = laserContacts && { x: p.previousX ?? p.x, y: p.previousY ?? p.y };
            for (let player of Game.prototype.getExperimentalCandidates.call(this, p, 'players', this.players)) {
                if (!player || player.isDead || player.isEliminated || player.isIntangible() || p.owner === player) continue;
                if (!Game.prototype.isHostileTarget.call(this, p.owner, player)) continue;
                if (!Game.prototype.areExperimentalEntitiesCoLocated.call(this, p, player)) continue;
                if (laserContacts) {
                    if (p.laserHullHits?.has(player)) continue;
                    const time = sweptCircleContactTime(laserStart, p, player);
                    if (time !== null) laserContacts.push({ player, time });
                    continue;
                }
                if (checkCollision(p, player)) {
                    if (p.isDecoy) {
                        this.createExplosion(p.x, p.y, 60, p.roomId);
                        this.removeProjectile(p);
                        Game.prototype.resolvePlayerDamage.call(this, player, p.damage || 1, p.owner);
                    } else if (p.isMissile || p.isSkinnyMissile) {
                        if (p.isSkinnyMissile) this.detonateAoEProjectile(p);
                        else this.detonateMissile(p);
                        this.removeProjectile(p);
                    } else if (p.aoeRadius > 0) {
                        this.detonateAoEProjectile(p);
                        if (!p.isOrbital) this.removeProjectile(p);
                    } else {
                        if (p.isLaser || (!p.isOrbital && !p.isTentacle)) {
                            this.removeProjectile(p);
                        }
                        Game.prototype.resolvePlayerDamage.call(this, player, p.damage || 1, p.owner);
                    }
                    if (!p.isTentacle) break;
                }
            }
            if (laserContacts) {
                const flightX = p.x - laserStart.x;
                const flightY = p.y - laserStart.y;
                const directionX = flightX || flightY ? flightX : (p.vx ?? 0);
                const directionY = flightX || flightY ? flightY : (p.vy ?? 0);
                laserContacts.sort((first, second) => first.time - second.time
                    || (first.player.x - second.player.x) * directionX
                        + (first.player.y - second.player.y) * directionY);
                for (const { player } of laserContacts) {
                    const result = Game.prototype.resolvePlayerDamage.call(this, player, p.damage || 1, p.owner);
                    if (result?.shieldsConsumed > 0) {
                        this.removeProjectile(p);
                        break;
                    }
                    if (result?.hpLost > 0) (p.laserHullHits ??= new WeakSet()).add(player);
                }
            }
        }

        // Projectile consumption hierarchy. A stable snapshot makes every unordered
        // pair eligible once even though authoritative removal mutates this.projectiles.
        Game.prototype.forEachProjectileCollisionCandidate.call(this, collisionContext.projectilePairs, (p1, p2) => {
            if (!p1 || p1.isRemoved || p1.hasDetonated) return false;
            if (!p2 || p2.isRemoved || p2.hasDetonated) return;
            if (!Game.prototype.areExperimentalEntitiesCoLocated.call(this, p1, p2)) return;
            if (p1.owner && p1.owner === p2.owner) return;
            if (p1.owner && p2.owner
                && !Game.prototype.isHostileTarget.call(this, p1.owner, p2.owner)) return;

            const firstCategory = getProjectileCombatCategory(p1);
            const secondCategory = getProjectileCombatCategory(p2);
            const outcome = resolveProjectileConsumption(firstCategory, secondCategory);
            if (outcome === PROJECTILE_CONSUMPTION.NEITHER
                || !Game.prototype.areProjectilesColliding.call(this, p1, p2)) return;

            const consumeFirst = outcome === PROJECTILE_CONSUMPTION.FIRST
                || outcome === PROJECTILE_CONSUMPTION.BOTH;
            const consumeSecond = outcome === PROJECTILE_CONSUMPTION.SECOND
                || outcome === PROJECTILE_CONSUMPTION.BOTH;
            const hasNonMissileImpact = consumeFirst && consumeSecond
                && !p1.isMissile && !p1.isSkinnyMissile
                && !p2.isMissile && !p2.isSkinnyMissile;
            if (hasNonMissileImpact) this.createExplosion(p1.x, p1.y, 24, p1.roomId);

            if (consumeFirst) Game.prototype.consumeCollidingProjectile.call(this, p1);
            if (consumeSecond && !p2.isRemoved) Game.prototype.consumeCollidingProjectile.call(this, p2);
            if (p1.isRemoved || p1.hasDetonated) return false;
        }, collisionContext.projectileIndex);

        // Small asteroids are fragile environmental bodies. Resolve each unordered
        // asteroid pair once, then preserve the larger participant unchanged.
        const asteroidSnapshot = [...activeAsteroids];
        for (let firstIndex = 0; firstIndex < asteroidSnapshot.length; firstIndex++) {
            const first = asteroidSnapshot[firstIndex];
            if (!first || first.isDestroyed) continue;
            for (let secondIndex = firstIndex + 1; secondIndex < asteroidSnapshot.length; secondIndex++) {
                const second = asteroidSnapshot[secondIndex];
                if (!second || second.isDestroyed) continue;
                if (!Game.prototype.areExperimentalEntitiesCoLocated.call(this, first, second)) continue;
                if (!checkCollision(first, second)) continue;
                if (first.size === 'small' && second.size !== 'small') Game.prototype.destroySmallAsteroidEnvironmentally.call(this, first);
                if (second.size === 'small' && first.size !== 'small') Game.prototype.destroySmallAsteroidEnvironmentally.call(this, second);
            }
        }

        // NPC and Satellite outcomes remain unchanged; only the contacting Small
        // asteroid receives this environmental destruction outcome.
        for (const asteroid of [...activeAsteroids]) {
            if (!asteroid || asteroid.isDestroyed || asteroid.size !== 'small') continue;
            for (const player of this.players) {
                if (!player?.isNPC || player.isDead || player.isEliminated) continue;
                if (!Game.prototype.areExperimentalEntitiesCoLocated.call(this, asteroid, player)) continue;
                if (checkCollision(asteroid, player)) {
                    Game.prototype.destroySmallAsteroidEnvironmentally.call(this, asteroid);
                    break;
                }
            }
            if (asteroid.isDestroyed) continue;
            for (const hazard of activeHazards) {
                if (!hazard || hazard.isDestroyed || !(hazard instanceof Satellite)) continue;
                if (!Game.prototype.areExperimentalEntitiesCoLocated.call(this, asteroid, hazard)) continue;
                if (checkCollision(asteroid, hazard)) {
                    Game.prototype.destroySmallAsteroidEnvironmentally.call(this, asteroid);
                    break;
                }
            }
        }

        // Players vs Asteroids and Hazards
        this.asteroidPlayerContacts ??= new WeakMap();
        for (let player of this.players) {
            if (!player || player.isDead || player.isEliminated || player.isIntangible()
                || (this.coopPilots ? player.isNPC : player.id !== 1 && player.id !== 2)) continue;

            // Asteroids
            for (let a of Game.prototype.getExperimentalCandidates.call(this, player, 'asteroids', this.asteroids)) {
                if (!a || a.isDestroyed) continue;
                if (!Game.prototype.areExperimentalEntitiesCoLocated.call(this, player, a)) continue;
                if (!player.isNPC && a.isInPlayerContactGrace?.()) continue;
                const contacts = this.asteroidPlayerContacts.get(a) || new Set();
                if (!checkCollision(player, a)) {
                    contacts.delete(player);
                    continue;
                }
                this.asteroidPlayerContacts.set(a, contacts);
                if (a.size !== 'small' && player.isDamageImmune()) break;
                if (!contacts.has(player)) {
                    contacts.add(player);
                    if (a.size === 'small') {
                        // Preserve the physical impact outcome while exempting only Player damage.
                        this.hitTarget(a);
                    } else if (a.size === 'large') {
                        if (player.clearShieldCharges() > 0) {
                            player.markShieldLoss();
                        } else if (!player.isNPC) {
                            const damage = Math.max(10, Math.ceil(player.currentHP / 2));
                            Game.prototype.resolvePlayerDamage.call(this, player, damage, a);
                        }
                        a.hits = a.maxHits - 1;
                        this.hitTarget(a);
                    } else if (a.size === 'medium') {
                        Game.prototype.resolvePlayerDamage.call(this, player, 5, a);
                        if (!player.isNPC) {
                            a.hits = a.maxHits - 1;
                            this.hitTarget(a);
                        }
                    } else {
                        this.playerDeath(player, a);
                    }
                }
                break;
            }
            if (player.isDead) continue;

            // Hazards
            for (let h of Game.prototype.getExperimentalCandidates.call(this, player, 'hazards', this.hazards)) {
                if (!h || h.isDestroyed) continue;
                if (!Game.prototype.areExperimentalEntitiesCoLocated.call(this, player, h)) continue;
                if (checkCollision(player, h)) {
                    if (this.gameState === GAME_MODE.EXPERIMENTAL && h.isDebris) {
                        if (!Game.prototype.isHumanPlayerEntity.call(this, player)) continue;
                        Game.prototype.awardScrap.call(this, player, RPG_DEBRIS_SCRAP_VALUE);
                        h.isDestroyed = true;
                        Game.prototype.unindexExperimentalEntity.call(this, 'hazards', h);
                        const debrisIndex = this.hazards.indexOf(h);
                        if (debrisIndex !== -1) this.hazards.splice(debrisIndex, 1);
                        continue;
                    }
                    if (!player.isNPC && h.isSatellite) {
                        Game.prototype.resolvePlayerDamage.call(this, player, 5, h);
                        this.hitTarget(h);
                    } else {
                        this.playerDeath(player, h);
                    }
                    break;
                }
            }
            if (player.isDead) continue;
            
            // Cyborg Decoys
            for (let i = activeProjectiles.length - 1; i >= 0; i--) {
                const p = activeProjectiles[i];
                if (!p || p.isRemoved || p.hasDetonated) continue;
                if (!Game.prototype.areExperimentalEntitiesCoLocated.call(this, player, p)) continue;
                if (p.isDecoy && p.owner !== player
                    && Game.prototype.isHostileTarget.call(this, p.owner, player)
                    && checkCollision(player, p)) {
                    this.createExplosion(p.x, p.y, 60, p.roomId);
                    this.removeProjectile(p);
                    this.playerDeath(player, p.owner);
                }
            }
        }

        // Spraak contact is an asymmetric Game-owned combat outcome. World bodies
        // intentionally never enter this ship-only pass.
        this.spraakShipContacts ??= new WeakMap();
        const activeAreaIds = simulationEntities?.areaIds;
        for (const spraak of this.players.filter(player => player?.entityType === SPRAAK_ENTITY_TYPE
            && !player.isDead && !player.isEliminated && (!activeAreaIds || activeAreaIds.has(player.roomId)))) {
            const contacts = this.spraakShipContacts.get(spraak) || new Set();
            this.spraakShipContacts.set(spraak, contacts);
            const roomShips = this.experimentalAreaIndexes?.get(spraak.roomId)?.players || this.players;
            for (const ship of roomShips) {
                if (!ship || ship === spraak || ship.entityType === SPRAAK_ENTITY_TYPE
                    || ship.isDead || ship.isEliminated || ship.roomId !== spraak.roomId) continue;
                if (!checkCollision(spraak, ship)) {
                    contacts.delete(ship);
                    continue;
                }
                if (contacts.has(ship)) continue;
                contacts.add(ship);
                Game.prototype.resolvePlayerDamage.call(this, ship, SPRAAK_CONTACT_DAMAGE, spraak);
            }
        }

        // Removal flags and Experimental indexes take effect at the collision
        // site; compact the canonical array once after every same-frame consumer
        // has had a chance to observe those flags.
        Game.prototype.compactRemovedProjectiles.call(this);
    }

    forEachProjectileCollisionCandidate(projectiles, callback, collisionIndex = null) {
        if (collisionIndex) {
            let candidateCount = 0;
            for (let firstIndex = 0; firstIndex < projectiles.length; firstIndex++) {
                const first = projectiles[firstIndex];
                collisionIndex.forEachNearby(first, (_second, secondIndex) => {
                    candidateCount++;
                    return callback(first, projectiles[secondIndex], firstIndex, secondIndex);
                }, firstIndex + 1);
            }
            return candidateCount;
        }
        const isExperimental = this.gameState === GAME_MODE.EXPERIMENTAL;
        return forEachNearbyCirclePair(projectiles, callback, {
            wrap: Game.prototype.isWrappedWorld.call(this),
            width: WORLD_WIDTH,
            height: WORLD_HEIGHT,
            getPartition: isExperimental ? projectile => projectile.roomId || '' : undefined
        });
    }

    createProjectileCollisionSpatialHash(projectiles) {
        const isExperimental = this.gameState === GAME_MODE.EXPERIMENTAL;
        return new CircleSpatialHash(projectiles, {
            wrap: Game.prototype.isWrappedWorld.call(this),
            width: WORLD_WIDTH,
            height: WORLD_HEIGHT,
            getPartition: isExperimental ? projectile => projectile.roomId || '' : undefined
        });
    }

    createCollisionSpatialHash(entities) {
        const isExperimental = this.gameState === GAME_MODE.EXPERIMENTAL;
        return new CircleSpatialHash(entities, {
            getPartition: isExperimental ? entity => entity.roomId || '' : undefined
        });
    }

    // Standard AoE projectile detonation (e.g. Orbs)
    detonateAoEProjectile(p) {
        if (!p || p.hasDetonated) return;
        p.hasDetonated = true;

        const radius = p.aoeRadius || 60;
        const cameras = this.getActiveCameras();

        Game.prototype.playSpatialEvent.call(this, 'explosion', p.x, p.y, p.roomId, cameras);
        this.createExplosion(p.x, p.y, radius, p.roomId);

        // Check asteroids
        const impactedAsteroids = [];
        const localAsteroids = Game.prototype.getExperimentalCandidates.call(this, p, 'asteroids', this.asteroids);
        for (let j = localAsteroids.length - 1; j >= 0; j--) {
            const a = localAsteroids[j];
            if (!a || a.isDestroyed) continue;
            if (!Game.prototype.areExperimentalEntitiesCoLocated.call(this, p, a)) continue;
            const dist = Math.hypot(a.x - p.x, a.y - p.y);
            if (dist < radius + a.radius && !this.isExperimentalBlastBlocked(p, a)) {
                impactedAsteroids.push(a);
            }
        }

        for (const a of impactedAsteroids) {
            if (!a || a.isDestroyed) continue;
            // Orbs destroy large and medium asteroids in one hit.
            if (p.isOrb) {
                a.hits = a.maxHits - 1;
            }
            this.hitTarget(a, p.owner);
        }

        // AoE missiles and other AoE projectiles also damage debris and satellites.
        // Collect first because hitTarget() may remove destroyed hazards from this.hazards.
        const impactedHazards = [];
        const localHazards = Game.prototype.getExperimentalCandidates.call(this, p, 'hazards', this.hazards);
        for (let j = localHazards.length - 1; j >= 0; j--) {
            const h = localHazards[j];
            if (!h || h.isDestroyed) continue;
            if (this.gameState === GAME_MODE.EXPERIMENTAL && h.isDebris) continue;
            if (!Game.prototype.areExperimentalEntitiesCoLocated.call(this, p, h)) continue;
            const dist = Math.hypot(h.x - p.x, h.y - p.y);
            if (dist < radius + h.radius && !this.isExperimentalBlastBlocked(p, h)) {
                impactedHazards.push(h);
            }
        }

        for (const h of impactedHazards) {
            if (!h || h.isDestroyed) continue;
            this.hitTarget(h, p.owner);
        }

        // Check players
        for (let player of Game.prototype.getExperimentalCandidates.call(this, p, 'players', this.players)) {
            if (player.isDead || player === p.owner) continue;
            if (!Game.prototype.isHostileTarget.call(this, p.owner, player)) continue;
            if (!Game.prototype.areExperimentalEntitiesCoLocated.call(this, p, player)) continue;
            const dist = Math.hypot(player.x - p.x, player.y - p.y);
            if (dist < radius + player.radius && !this.isExperimentalBlastBlocked(p, player)) {
                Game.prototype.resolvePlayerDamage.call(this, player, p.damage || 1, p.owner);
            }
        }
    }

    // Missiles apply a fixed three-point blast through each damageable target's authoritative
    // damage path; eligible weapon projectiles are destroyed and missiles retain chain reactions.
    detonateMissile(missile) {
        if (!missile || missile.hasDetonated) return;
        missile.hasDetonated = true;

        const radius = missile.aoeRadius || 160;
        const cameras = this.getActiveCameras();

        Game.prototype.playSpatialEvent.call(this, 'explosion', missile.x, missile.y, missile.roomId, cameras);
        this.createExplosion(missile.x, missile.y, radius, missile.roomId);

        // Collect blast-affected projectiles before recursive detonation and removal
        // mutate the canonical projectile collection.
        const chainedMissiles = [];
        const impactedWeaponProjectiles = [];
        const localProjectiles = Game.prototype.getExperimentalCandidates.call(
            this, missile, 'projectiles', this.projectiles
        );
        for (let j = localProjectiles.length - 1; j >= 0; j--) {
            const candidate = localProjectiles[j];
            if (!candidate || candidate === missile || candidate.isRemoved || candidate.hasDetonated) continue;
            if (!Game.prototype.areExperimentalEntitiesCoLocated.call(this, missile, candidate)) continue;
            const delta = !Game.prototype.isWrappedWorld.call(this)
                ? { x: candidate.x - missile.x, y: candidate.y - missile.y }
                : nearestWrappedDisplacement(missile.x, missile.y, candidate.x, candidate.y);
            const dist = Math.hypot(delta.x, delta.y);
            if (dist < radius + candidate.radius && !this.isExperimentalBlastBlocked(missile, candidate)) {
                if (candidate.isMissile || candidate.isSkinnyMissile) {
                    chainedMissiles.push(candidate);
                } else {
                    const category = getProjectileCombatCategory(candidate);
                    const isEligibleWeapon = category === PROJECTILE_COMBAT_CATEGORY.ORDINARY_GUN
                        || category === PROJECTILE_COMBAT_CATEGORY.ORB;
                    const isFriendly = missile.owner && (candidate.owner === missile.owner
                        || (candidate.owner && !Game.prototype.isHostileTarget.call(
                            this, missile.owner, candidate.owner
                        )));
                    if (isEligibleWeapon && !isFriendly) {
                        impactedWeaponProjectiles.push(candidate);
                    }
                }
            }
        }

        for (const chainedMissile of chainedMissiles) {
            if (!chainedMissile || chainedMissile.isRemoved || chainedMissile.hasDetonated) continue;
            if (chainedMissile.isSkinnyMissile) this.detonateAoEProjectile(chainedMissile);
            else this.detonateMissile(chainedMissile);
            this.removeProjectile(chainedMissile);
        }

        for (const projectile of impactedWeaponProjectiles) {
            if (!projectile.isRemoved && !projectile.hasDetonated) this.removeProjectile(projectile);
        }

        // Damage every asteroid caught in the blast radius.
        const impactedAsteroids = [];
        const localAsteroids = Game.prototype.getExperimentalCandidates.call(this, missile, 'asteroids', this.asteroids);
        for (let j = localAsteroids.length - 1; j >= 0; j--) {
            const a = localAsteroids[j];
            if (!a || a.isDestroyed) continue;
            if (!Game.prototype.areExperimentalEntitiesCoLocated.call(this, missile, a)) continue;
            const dist = Math.hypot(a.x - missile.x, a.y - missile.y);
            if (dist < radius + a.radius && !this.isExperimentalBlastBlocked(missile, a)) {
                impactedAsteroids.push(a);
            }
        }

        for (const a of impactedAsteroids) {
            if (!a || a.isDestroyed) continue;
            this.applyStandardTargetDamage(a, MISSILE_DAMAGE, missile.owner);
        }

        // Damage every debris or satellite caught in the blast radius.
        // Collect first because hitTarget() may remove destroyed hazards from this.hazards.
        const impactedHazards = [];
        const localHazards = Game.prototype.getExperimentalCandidates.call(this, missile, 'hazards', this.hazards);
        for (let j = localHazards.length - 1; j >= 0; j--) {
            const h = localHazards[j];
            if (!h || h.isDestroyed) continue;
            if (this.gameState === GAME_MODE.EXPERIMENTAL && h.isDebris) continue;
            if (!Game.prototype.areExperimentalEntitiesCoLocated.call(this, missile, h)) continue;
            const dist = Math.hypot(h.x - missile.x, h.y - missile.y);
            if (dist < radius + h.radius && !this.isExperimentalBlastBlocked(missile, h)) {
                impactedHazards.push(h);
            }
        }

        for (const h of impactedHazards) {
            if (!h || h.isDestroyed) continue;
            this.applyStandardTargetDamage(h, MISSILE_DAMAGE, missile.owner);
        }

        // Catch any nearby players in the blast too
        for (let player of Game.prototype.getExperimentalCandidates.call(this, missile, 'players', this.players)) {
            if (player.isDead || player === missile.owner) continue;
            if (!Game.prototype.isHostileTarget.call(this, missile.owner, player)) continue;
            if (!Game.prototype.areExperimentalEntitiesCoLocated.call(this, missile, player)) continue;
            const dist = Math.hypot(player.x - missile.x, player.y - missile.y);
            if (dist < radius + player.radius && !this.isExperimentalBlastBlocked(missile, player)) {
                this.resolvePlayerDamage(player, MISSILE_DAMAGE, missile.owner);
            }
        }
    }

    isExperimentalBlastBlocked(source, target) {
        if (this.gameState !== GAME_MODE.EXPERIMENTAL) return false;
        const room = Game.prototype.getExperimentalRoom.call(this, source.roomId) || this.experimentalRooms[0];
        const walls = Game.prototype.getExperimentalCollisionWalls.call(this, source)
            .filter(wall => !wall.isDoorBlocker);
        return Boolean(room && isLineBlockedByWalls(source, target, walls, room.wallCollisionThickness));
    }

    createExplosion(x, y, radius, roomId = null) {
        if (this.gameState === GAME_MODE.EXPERIMENTAL
            && !Game.prototype.hasHumanInExperimentalArea.call(this, roomId)) return null;
        this.vfx.push({
            x, y, roomId,
            radius: radius * 2,
            life: 1.0,
            update(dt) {
                this.life -= dt * 2;
                if (this.life <= 0) this.finished = true;
            },
            draw: drawExplosionEffect
        });
        Game.prototype.indexExperimentalEntity.call(this, 'vfx', this.vfx.at(-1));
        return this.vfx.at(-1);
    }

    awardScrap(player, amount) {
        if (!player || typeof player.addScrap !== 'function') return 0;
        const gained = player.addScrap(amount);
        if (gained > 0) {
            Game.prototype.createFloatingText.call(this, `+${gained} Scrap`, player.x,
                player.y - player.radius - 18, '#ffff66', player.roomId, player);
            Game.prototype.saveExperimentalProfile.call(this, player);
        }
        return gained;
    }

    createFloatingText(text, x, y, color = '#fff', roomId = null, target = null) {
        if (!Array.isArray(this.vfx)) this.vfx = [];
        const effect = {
            text, x, y, color, roomId, target, offsetY: y - (target?.y ?? y), life: 1.25,
            update(dt) {
                this.life -= dt;
                if (this.target && !this.target.isEliminated) {
                    this.x = this.target.x;
                    this.y = this.target.y + this.offsetY;
                    this.roomId = this.target.roomId;
                }
                if (this.life <= 0) this.finished = true;
            },
            draw: drawFloatingTextEffect
        };
        this.vfx.push(effect);
        Game.prototype.indexExperimentalEntity.call(this, 'vfx', effect);
        return effect;
    }

    drawCoopFrame(time) {
        const pilot = this.players[0];
        const pose = this.coopShipPose?.(pilot, time);
        if (!pose) {
            this.draw();
            return;
        }
        // The ship and camera share a single sample. Restore the snapshot
        // camera afterward for spatial audio and input outside the draw pass.
        this.coopLocalDrawPose = pose;
        this.camera.follow(pose);
        try {
            this.draw();
        } finally {
            this.coopLocalDrawPose = null;
            this.camera.follow(pilot);
        }
    }

    draw() {
        if (!this.assets) return;

        if (this.gameState === 'SPLASH') {
            this.drawSplash();
            return;
        }

        if (this.gameState === 'PVP') {
            this.drawSplitScreen();
        } else {
            this.drawSingleScreen();
        }

        if (this.gameState !== 'MENU') {
            const usesRooms = this.gameState === GAME_MODE.EXPERIMENTAL;
            const mapContext = {
                usesRooms,
                owner: this.players[0],
                ownerPosition: this.coopLocalDrawPose,
                mouseFiringPlayer: this.getHudMouseFiringPlayer(),
                rooms: this.experimentalRooms,
                doors: this.experimentalDoors,
                gameMode: this.gameState,
                shop: usesRooms ? ADVENTURE_SHOP : null,
                profileName: this.coopViewActive ? this.players[0]?.name : usesRooms
                    && Number.isInteger(this.selectedExperimentalProfileSlot)
                    ? this.experimentalProfiles.getProfile(this.selectedExperimentalProfileSlot)?.name || null
                    : null
            };
            this.hud.draw(
                this.ctx,
                this.players,
                this.asteroids,
                this.camera,
                this.gameState === 'PVP',
                this.swapUI,
                { ...mapContext, hazards: this.hazards }
            );
            if (usesRooms && this.worldMapContext && !this.worldMapCanvas.hidden) {
                const { width, height } = this.worldMapCanvas;
                this.worldMapContext.clearRect(0, 0, width, height);
                this.hud.drawWorldMap(this.worldMapContext, mapContext, { width, height });
            }
        }

        this.drawExperimentalMessages(this.ctx);
        this.drawVictoryFade(this.ctx);
        this.drawCrosshair();
    }


    drawVictoryFade(ctx) {
        if (!this.victoryFadeActive) return;
        const alpha = Math.max(0, Math.min(1, this.victoryFadeTimer / VICTORY_FADE_DURATION_SECONDS));
        ctx.save();
        ctx.fillStyle = `rgba(0, 0, 0, ${alpha})`;
        ctx.fillRect(0, 0, DESIGN_WIDTH, DESIGN_HEIGHT);
        ctx.restore();
    }

    drawCrosshair() {
        if (!this.domCursor) return;
        if (!this.cursorVisible || this.shouldHideMouseCursor()) {
            this.domCursor.style.display = 'none';
            return;
        }
        
        // Sync DOM cursor color with player color
        const p1 = this.coopViewActive ? this.players[0] : this.players.find(p => p.id === 1);
        this.domCursor.style.display = 'block';
        const color = (p1 && !p1.isNPC) ? p1.color : '#00ffff';
        
        this.domCursor.style.setProperty('--cursor-color', color);
        
        // Handle color-specific overrides if needed
        if (this.selectedCursorStyle === 1) {
            this.domCursor.style.borderColor = color;
            this.domCursor.style.boxShadow = `0 0 12px ${color}`;
        } else {
            this.domCursor.style.borderColor = 'transparent';
            this.domCursor.style.boxShadow = 'none';
        }
    }

    shouldHideMouseCursor() {
        const mousePlayer = this.getMouseControlledPlayer();
        const target = mousePlayer?.lockedAimTarget;
        return Boolean(
            target
            && !this.coopViewActive
            && (mousePlayer.aimLockSource === 'mouse' || !mousePlayer.aimLockSource)
            && Number.isFinite(target.x)
            && Number.isFinite(target.y)
            && this.isValidAimLockTarget(mousePlayer, target)
        );
    }

    getHudMouseFiringPlayer() {
        const usesMouse = this.hudPointerType
            ? this.hudPointerType === 'mouse'
            : window.matchMedia?.('(pointer: fine)').matches;
        return usesMouse ? this.getMouseControlledPlayer() : null;
    }

    getMouseControlledPlayer() {
        if (this.coopViewActive) return this.players[0] || null;
        return this.players.find(player => player.id === 1 && !player.isNPC) || null;
    }

    updateCursorVisuals() {
        if (!this.domCursor) return;
        
        // Clear previous classes and lines
        this.domCursor.className = '';
        this.domCursor.classList.add(`cursor-style-${this.selectedCursorStyle}`);
        this.domCursor.innerHTML = '';
        
        // Add specific lines based on style
        switch (this.selectedCursorStyle) {
            case 0: // Standard Crosshair
                this.domCursor.innerHTML = `
                    <div class="cursor-line line-n"></div>
                    <div class="cursor-line line-s"></div>
                    <div class="cursor-line line-e"></div>
                    <div class="cursor-line line-w"></div>
                `;
                break;
            case 1: // Circle & Cross
                this.domCursor.innerHTML = `
                    <div class="cursor-line cursor-line-h"></div>
                    <div class="cursor-line cursor-line-v"></div>
                `;
                break;
            case 2: // Dot
                // Already handled by container style in CSS
                break;
            case 3: // Square Bracket
                this.domCursor.innerHTML = `
                    <div class="cursor-line cursor-tl"></div>
                    <div class="cursor-line cursor-tr"></div>
                    <div class="cursor-line cursor-bl"></div>
                    <div class="cursor-line cursor-br"></div>
                `;
                break;
            case 4: // X-Style Triangles
                this.domCursor.innerHTML = `
                    <div class="cursor-line x1"></div>
                    <div class="cursor-line x2"></div>
                    <div class="cursor-line x3"></div>
                    <div class="cursor-line x4"></div>
                `;
                break;
            case 5: // Triangles (+)
                this.domCursor.innerHTML = `
                    <div class="cursor-line t1"></div>
                    <div class="cursor-line t2"></div>
                    <div class="cursor-line t3"></div>
                    <div class="cursor-line t4"></div>
                `;
                break;
        }
    }

    drawSplash() {
        this.ctx.fillStyle = '#000';
        this.ctx.fillRect(0, 0, DESIGN_WIDTH, DESIGN_HEIGHT);

        if (this.splashPhase === 'FADE_IN' || this.splashPhase === 'FADE_OUT') {
            this.ctx.font = 'bold 48px Orbitron';
            this.ctx.fillStyle = `rgba(255, 255, 255, ${this.splashAlpha})`;
            this.ctx.textAlign = 'center';
            this.ctx.fillText('Antique Land Games', DESIGN_WIDTH / 2, DESIGN_HEIGHT / 2);
        }
    }

    drawSingleScreen() {
        this.ctx.fillStyle = '#050505';
        this.ctx.fillRect(0, 0, DESIGN_WIDTH, DESIGN_HEIGHT);

        this.drawWorld(this.ctx, this.camera);
        this.drawAimLockOutline(this.ctx, this.players[0], this.camera);
    }

    drawSplitScreen() {
        const p1 = this.players[0];
        const p2 = this.players[1];

        // Left half for P1
        this.ctx.save();
        this.ctx.beginPath();
        this.ctx.rect(0, 0, DESIGN_WIDTH / 2, DESIGN_HEIGHT);
        this.ctx.clip();
        
        this.ctx.fillStyle = '#050505';
        this.ctx.fillRect(0, 0, DESIGN_WIDTH / 2, DESIGN_HEIGHT);
        
        // P1 Camera centered in left half, zoomed out further for PVP
        const p1Cam = new Camera();
        p1Cam.zoom = this.camera.zoom * 0.8;
        p1Cam.follow(p1);
        
        // Shift drawing to left half center
        this.ctx.translate(-DESIGN_WIDTH / 4, 0); 
        this.drawWorld(this.ctx, p1Cam);
        this.drawAimLockOutline(this.ctx, p1, p1Cam);
        this.ctx.restore();

        // Right half for P2
        this.ctx.save();
        this.ctx.beginPath();
        this.ctx.rect(DESIGN_WIDTH / 2, 0, DESIGN_WIDTH / 2, DESIGN_HEIGHT);
        this.ctx.clip();

        this.ctx.fillStyle = '#050505';
        this.ctx.fillRect(DESIGN_WIDTH / 2, 0, DESIGN_WIDTH / 2, DESIGN_HEIGHT);

        // P2 Camera centered in right half, zoomed out further for PVP
        const p2Cam = new Camera();
        p2Cam.zoom = this.camera.zoom * 0.8;
        p2Cam.follow(p2);

        this.ctx.translate(DESIGN_WIDTH / 4, 0);
        this.drawWorld(this.ctx, p2Cam);
        this.drawAimLockOutline(this.ctx, p2, p2Cam);
        this.ctx.restore();

        // Divider
        this.ctx.strokeStyle = '#00ffff';
        this.ctx.lineWidth = 4;
        this.ctx.beginPath();
        this.ctx.moveTo(DESIGN_WIDTH / 2, 0);
        this.ctx.lineTo(DESIGN_WIDTH / 2, DESIGN_HEIGHT);
        this.ctx.stroke();
    }

    drawWorld(ctx, camera) {
        this.drawBackground(ctx, camera);
        const renderContext = Game.prototype.createExperimentalRenderContext.call(this, camera);
        if (this.gameState === GAME_MODE.EXPERIMENTAL) {
            this.drawExperimentalSectorBackground(ctx, camera, renderContext);
            this.drawExperimentalScenery(ctx, camera, renderContext);
            this.drawExperimentalWalls(ctx, camera, renderContext);
        }
        if (this.gameState === GAME_MODE.ARCADE) {
            Game.prototype.drawBoundedWalls.call(this, ctx, camera, ARCADE_BOUNDED_WORLD);
        }

        const source = (kind, canonical) => renderContext
            ? Game.prototype.getExperimentalActivityEntities.call(this, renderContext.activity, kind)
            : canonical;
        const visible = entities => Game.prototype.getRenderableEntities.call(
            this, entities, camera, renderContext?.areaIds, renderContext
        );
        visible(source('asteroids', this.asteroids)).forEach(a => a.draw(ctx, this.assets, camera));
        visible(source('hazards', this.hazards)).forEach(h => h.draw(ctx, this.assets, camera));
        visible(source('projectiles', this.projectiles)).forEach(p => {
            const pose = this.coopProjectilePose?.(p);
            const projectile = pose && pose !== p ? Object.assign(Object.create(p), pose) : p;
            projectile.draw(ctx, this.assets, camera);
        });
        const drawPrimaryAmmo = this.hud.drawPrimaryAmmo.bind(this.hud);
        visible(source('players', this.players)).forEach(p => {
            if (!p.isDead && !p.isEliminated) {
                const pose = p === this.players[0] && this.coopLocalDrawPose
                    ? this.coopLocalDrawPose : this.coopShipPose?.(p);
                const ship = pose && pose !== p ? Object.assign(Object.create(p), pose) : p;
                const areaBounds = renderContext && ship.isAimLaserVisible?.()
                    ? Game.prototype.getExperimentalRoom.call(this, p.roomId)?.bounds : undefined;
                ship.draw(ctx, this.assets, camera, p.isNPC || p.isEventHorizon ? undefined : drawPrimaryAmmo,
                    areaBounds);
            }
        });
        visible(source('vfx', this.vfx)).forEach(v => v.draw(ctx, this.assets, camera));
        if (this.gameState === GAME_MODE.EXPERIMENTAL) this.drawExperimentalDialogue(ctx, camera, renderContext);
    }

    getExperimentalRenderArea() {
        if (this.gameState !== GAME_MODE.EXPERIMENTAL) return null;
        const localPlayer = this.coopViewActive ? this.players[0]
            : this.players.find(player => !player.isNPC && !player.isDead && !player.isEliminated);
        return Game.prototype.getExperimentalRoom.call(this, localPlayer?.roomId);
    }

    createExperimentalRenderContext(camera) {
        const currentArea = Game.prototype.getExperimentalRenderArea.call(this);
        if (!currentArea) return null;
        const activity = Game.prototype.createExperimentalActivityContext.call(this);
        const halfWidth = DESIGN_WIDTH / (2 * camera.zoom);
        const halfHeight = DESIGN_HEIGHT / (2 * camera.zoom);
        return {
            currentArea,
            areaIds: activity.areaIds,
            activity,
            camera,
            viewport: {
                left: camera.x - halfWidth - EXPERIMENTAL_RENDER_CULL_MARGIN,
                right: camera.x + halfWidth + EXPERIMENTAL_RENDER_CULL_MARGIN,
                top: camera.y - halfHeight - EXPERIMENTAL_RENDER_CULL_MARGIN,
                bottom: camera.y + halfHeight + EXPERIMENTAL_RENDER_CULL_MARGIN
            },
            wallViewport: {
                left: camera.x - halfWidth,
                right: camera.x + halfWidth,
                top: camera.y - halfHeight,
                bottom: camera.y + halfHeight
            }
        };
    }

    getRenderableEntities(entities, camera, activeAreaIds = null, renderContext = null) {
        if (this.gameState !== GAME_MODE.EXPERIMENTAL) return entities;
        const context = renderContext || Game.prototype.createExperimentalRenderContext.call(this, camera);
        if (!context?.currentArea) return [];
        const renderAreaIds = activeAreaIds || context.areaIds;
        const { viewport } = context;
        return entities.filter(entity => {
            if (!renderAreaIds.has(entity.roomId)) return false;
            if (!Number.isFinite(entity.x) || !Number.isFinite(entity.y)) return true;
            const bounds = Game.prototype.getExperimentalRenderBounds.call(this, entity);
            return bounds.right >= viewport.left && bounds.left <= viewport.right
                && bounds.bottom >= viewport.top && bounds.top <= viewport.bottom;
        });
    }

    getExperimentalRenderBounds(entity) {
        let extent = Math.max(0, entity.renderRadius || entity.radius || 0);
        if (entity instanceof Player) {
            let spriteExtent = entity.radius * 1.8;
            if (entity.isMartian) spriteExtent = entity.radius * 3.5;
            else if (entity.isDimensionX) spriteExtent = entity.radius * 4.2;
            else if (entity.isCyborg) spriteExtent = entity.radius * 2.275;
            else if (entity.isEventHorizon) spriteExtent *= 1 + (entity.highTide || 0) * 0.02;
            extent = Math.max(extent, spriteExtent, entity.hasForcefield ? entity.radius * 2 : 0, 60);
            if (entity.isAimLaserVisible()) extent += AIM_LASER_LENGTH;
        } else if (entity instanceof Asteroid || entity instanceof SpaceDebris || entity instanceof Satellite) {
            extent = Math.max(extent, entity.radius * 1.25);
        } else if (entity instanceof Projectile) {
            if (entity.isDecoy) extent = Math.max(extent, 62);
            else if (entity.isLaser || entity.isMissile || entity.isSkinnyMissile) extent = Math.max(extent, 55);
            else if (entity.isOrbital) extent = Math.max(extent, entity.radius * 1.5);
            else extent = Math.max(extent, entity.radius * 2);
        }
        let bounds = {
            left: entity.x - extent,
            right: entity.x + extent,
            top: entity.y - extent,
            bottom: entity.y + extent
        };
        if (entity instanceof Player && Array.isArray(entity.ghosts)) {
            for (const ghost of entity.ghosts) {
                bounds.left = Math.min(bounds.left, ghost.x - extent);
                bounds.right = Math.max(bounds.right, ghost.x + extent);
                bounds.top = Math.min(bounds.top, ghost.y - extent);
                bounds.bottom = Math.max(bounds.bottom, ghost.y + extent);
            }
        }
        if (entity instanceof Projectile && entity.isTentacle && entity.owner) {
            bounds = {
                left: Math.min(bounds.left, entity.owner.x - 40),
                right: Math.max(bounds.right, entity.owner.x + 40),
                top: Math.min(bounds.top, entity.owner.y - 40),
                bottom: Math.max(bounds.bottom, entity.owner.y + 40)
            };
        }
        return bounds;
    }

    getExperimentalSceneryLayout(renderContext = null) {
        const currentArea = renderContext?.currentArea
            || Game.prototype.getExperimentalRenderArea.call(this);
        if (!currentArea || currentArea.id !== 'experimental-hallway-1-2') return null;

        const bounds = currentArea.bounds;
        const areaHeight = bounds.bottom - bounds.top;
        const outsideMargin = 40;

        return {
            areaId: currentArea.id,
            squid: {
                image: this.assets.squidScenery,
                x: bounds.left - 1180 / 2 - outsideMargin,
                y: bounds.top + areaHeight * 0.55,
                width: 1180,
                height: 1180,
                alpha: 0.9
            },
            upperCranioid: {
                image: this.assets.cranioidScenery,
                x: bounds.right + 390 / 2 + outsideMargin,
                y: bounds.top + areaHeight * 0.22,
                width: 390,
                height: 390,
                alpha: 0.9
            },
            lowerCranioid: {
                image: this.assets.cranioidScenery,
                x: bounds.right + 330 / 2 + outsideMargin,
                y: bounds.top + areaHeight * 0.76,
                width: 330,
                height: 330,
                alpha: 0.9
            }
        };
    }

    getExperimentalDialogueSequences() {
        return [];
    }

    updateExperimentalDialogue(dt) {
        const state = this.experimentalDialogueState;
        if (this.headless || !state) return;

        const sequences = Game.prototype.getExperimentalDialogueSequences.call(this)
            .slice()
            .sort((a, b) => a.order - b.order);

        if (state.activeSequenceId) {
            const activeSequence = sequences.find(sequence => sequence.id === state.activeSequenceId);
            if (!activeSequence) {
                state.activeSequenceId = null;
                state.activeElapsed = 0;
                return;
            }

            state.activeElapsed += Math.max(0, dt || 0);
            const lastRevealAt = Math.max(0, ...activeSequence.lines.map(line => line.revealAt || 0));
            if (state.activeElapsed >= lastRevealAt + activeSequence.holdAfterLastLine) {
                state.completedSequenceIds.add(activeSequence.id);
                state.activeSequenceId = null;
                state.activeElapsed = 0;
            }
            return;
        }

        const layout = Game.prototype.getExperimentalSceneryLayout.call(this);
        if (!layout) return;

        const player = this.players.find(candidate => !candidate.isNPC && !candidate.isDead && !candidate.isEliminated);
        if (!player || player.roomId !== layout.areaId) return;

        const nextSequence = sequences.find(sequence => !state.completedSequenceIds.has(sequence.id));
        if (!nextSequence) return;

        const speaker = layout[nextSequence.speaker];
        if (!speaker) return;
        const distance = Math.hypot(player.x - speaker.x, player.y - speaker.y);
        if (distance > nextSequence.triggerRadius) return;

        state.activeSequenceId = nextSequence.id;
        state.activeElapsed = 0;
    }

    drawExperimentalSectorBackground() {
        // Sector 1 intentionally uses only the generic space background.
    }

    drawExperimentalScenery(ctx, camera, renderContext) {
        const area = renderContext?.currentArea;
        if (area?.roomNumber !== SECTOR_9_BBG_ENCOUNTER.roomNumber) return;
        const image = this.assets?.[SECTOR_9_BBG_ENCOUNTER.imageAssetKey];
        if (!image) return;
        const rect = getSector9BBGImageRect(area);
        ctx.save();
        camera.apply(ctx, rect.centerX, rect.centerY);
        ctx.globalAlpha = 0.9;
        ctx.drawImage(image, -rect.width / 2, -rect.height / 2, rect.width, rect.height);
        ctx.restore();
    }

    drawExperimentalDialogue() {
        // Multi-sector story dialogue was retired with sector progression.
    }

    drawExperimentalWalls(ctx, camera, renderContext = null) {
        for (const { area: room, wall } of Game.prototype.getExperimentalRenderableWalls.call(
            this, camera, renderContext
        )) {
            const dx = wall.end.x - wall.start.x;
            const dy = wall.end.y - wall.start.y;
            ctx.save();
            camera.apply(ctx, wall.start.x, wall.start.y);
            ctx.lineCap = 'round';
            ctx.shadowColor = '#00ffff';
            ctx.shadowBlur = 28;
            ctx.strokeStyle = 'rgba(0, 255, 255, 0.22)';
            ctx.lineWidth = room.wallCollisionThickness;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(dx, dy);
            ctx.stroke();
            ctx.shadowBlur = 10;
            ctx.strokeStyle = '#00ffff';
            ctx.lineWidth = room.wallVisualCoreThickness;
            ctx.stroke();
            ctx.restore();
        }
        for (const door of Game.prototype.getExperimentalLockedShortcutDoors.call(this)) {
            const blocker = door.blocker;
            const dx = blocker.end.x - blocker.start.x;
            const dy = blocker.end.y - blocker.start.y;
            ctx.save();
            camera.apply(ctx, blocker.start.x, blocker.start.y);
            ctx.strokeStyle = door.color;
            ctx.shadowColor = door.color;
            ctx.shadowBlur = 18;
            ctx.lineWidth = 10;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(dx, dy);
            ctx.stroke();
            ctx.restore();
        }
    }

    drawBoundedWalls(ctx, camera, world = ARCADE_BOUNDED_WORLD) {
        for (const wall of world.walls) {
            const dx = wall.end.x - wall.start.x;
            const dy = wall.end.y - wall.start.y;
            ctx.save();
            camera.apply(ctx, wall.start.x, wall.start.y);
            ctx.lineCap = 'round';
            ctx.shadowColor = '#00ffff';
            ctx.shadowBlur = 28;
            ctx.strokeStyle = 'rgba(0, 255, 255, 0.22)';
            ctx.lineWidth = world.wallCollisionThickness;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(dx, dy);
            ctx.stroke();
            ctx.shadowBlur = 10;
            ctx.strokeStyle = '#00ffff';
            ctx.lineWidth = world.wallVisualCoreThickness;
            ctx.stroke();
            ctx.restore();
        }
    }

    getExperimentalRenderableWalls(camera, renderContext = null) {
        const context = renderContext || Game.prototype.createExperimentalRenderContext.call(this, camera);
        const currentArea = context?.currentArea;
        if (!currentArea) return [];
        const renderAreaIds = new Set([currentArea.id, ...(currentArea.connectedAreaIds || [])]);
        const viewport = context.wallViewport;
        const intersectsViewport = wall => Math.max(wall.start.x, wall.end.x) >= viewport.left
            && Math.min(wall.start.x, wall.end.x) <= viewport.right
            && Math.max(wall.start.y, wall.end.y) >= viewport.top
            && Math.min(wall.start.y, wall.end.y) <= viewport.bottom;
        const renderableWalls = [];
        for (const room of this.experimentalRooms.filter(area => renderAreaIds.has(area.id))) {
            for (const wall of room.walls) {
                if (!intersectsViewport(wall)) continue;
                renderableWalls.push({ area: room, wall });
            }
        }
        return renderableWalls;
    }

    drawAimLockOutline(ctx, player, camera) {
        if (!player?.aimLockActive) return;
        ctx.save();
        const target = this.coopShipPose?.(player.lockedAimTarget) || player.lockedAimTarget;
        camera.apply(ctx, target.x, target.y);
        const radius = Math.max(32, player.lockedAimTarget.radius + 12);
        ctx.strokeStyle = player.color;
        ctx.lineWidth = 4 / camera.zoom;
        ctx.setLineDash([12 / camera.zoom, 8 / camera.zoom]);
        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
    }

    drawBackground(ctx, camera) {
        const camX = camera.x;
        const camY = camera.y;

        // Draw Minimal Static Stars
        ctx.fillStyle = '#ffffff';
        this.stars.forEach(star => {
            let screenX = (star.x - camX);
            let screenY = (star.y - camY);
            
            if (screenX < -DESIGN_WIDTH) screenX += WORLD_WIDTH;
            if (screenX > DESIGN_WIDTH * 2) screenX -= WORLD_WIDTH;
            if (screenY < -DESIGN_HEIGHT) screenY += WORLD_HEIGHT;
            if (screenY > DESIGN_HEIGHT * 2) screenY -= WORLD_HEIGHT;

            ctx.globalAlpha = star.opacity;
            ctx.fillRect(screenX, screenY, star.size, star.size);
        });
        ctx.globalAlpha = 1.0;

        // Draw Infinite Dotted Grid Lines
        ctx.strokeStyle = 'rgba(0, 255, 255, 0.2)'; 
        ctx.lineWidth = 1;
        ctx.setLineDash([10, 10]); 

        const startX = Math.floor((camX - DESIGN_WIDTH) / DESIGN_WIDTH) * DESIGN_WIDTH;
        const startY = Math.floor((camY - DESIGN_HEIGHT) / DESIGN_HEIGHT) * DESIGN_HEIGHT;

        for (let x = startX; x <= startX + DESIGN_WIDTH * 3; x += DESIGN_WIDTH) {
            ctx.save();
            camera.apply(ctx, x, 0);
            ctx.beginPath();
            ctx.moveTo(0, -WORLD_HEIGHT * 10);
            ctx.lineTo(0, WORLD_HEIGHT * 10);
            ctx.stroke();
            ctx.restore();
        }

        for (let y = startY; y <= startY + DESIGN_HEIGHT * 3; y += DESIGN_HEIGHT) {
            ctx.save();
            camera.apply(ctx, 0, y);
            ctx.beginPath();
            ctx.moveTo(-WORLD_WIDTH * 10, 0);
            ctx.lineTo(WORLD_WIDTH * 10, 0);
            ctx.stroke();
            ctx.restore();
        }
        
        ctx.setLineDash([]); 
        ctx.globalAlpha = 1.0;
    }
}
