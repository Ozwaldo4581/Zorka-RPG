import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { Player } from '../entities/player.js';
import { Game, GAME_MODE, ADVENTURE_WEAPON_CATALOG, ADVENTURE_UTILITY_CATALOG,
    SHIP_MODIFICATION_PRICE, SHIP_MODIFICATION_IDS, SHIP_MODIFICATION_CAPS, getNPCCapsuleRewardCount } from '../game.js';
import { ExperimentalProfileStore } from '../persistence/experimental_profiles.js';
import { ADVENTURE_SHOP, createExperimentalOpenWorldAreas } from '../world/experimental_rooms.js';

const areas = createExperimentalOpenWorldAreas(9600, 5400);
const shopGame = player => ({ gameState: GAME_MODE.EXPERIMENTAL, players: [player], experimentalRooms: areas, isShopMenuOpen: true });

test('Shop DOM keeps purchases separate from its eligible primary selector', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    assert.equal((html.match(/data-shop-weapon=/g) || []).length, 6);
    assert.match(html, /id="btn-adventure-shop-close"/);
    assert.deepEqual([...html.matchAll(/data-shop-tab="([^"]+)"/g)].map(match => match[1]),
        ['weapons', 'utilities', 'modifications']);
    assert.deepEqual([...html.matchAll(/data-shop-select-weapon="([^"]+)"/g)].map(match => match[1]),
        ['Ballistic', 'Antigun', 'Doublegun', 'Laser', 'Orb', 'Ghost']);
    assert.deepEqual([...html.matchAll(/data-shop-utility="([^"]+)"/g)].map(match => match[1]),
        ADVENTURE_UTILITY_CATALOG.map(({ id }) => id));
    assert.equal((html.match(/data-ship-modification=/g) || []).length, 9);
    assert.doesNotMatch(html, /btn-buy-round|data-coop-shop/);
});

test('shop selector derives visibility and highlight from Player truth', () => {
    const player = new Player(ADVENTURE_SHOP.x, ADVENTURE_SHOP.y, 1);
    player.weaponPurchaseTiers.Laser = 1;
    player.roomId = ADVENTURE_SHOP.roomId;
    player.selectPrimaryWeapon('Laser');
    const ids = ['Ballistic', 'Antigun', 'Doublegun', 'Laser', 'Orb'];
    const buttons = ids.map(id => ({
        dataset: { shopSelectWeapon: id }, disabled: false, attributes: {},
        classList: { values: new Set(), toggle(name, enabled) { enabled ? this.values.add(name) : this.values.delete(name); } },
        setAttribute(name, value) { this.attributes[name] = value; }
    }));
    globalThis.document = {
        querySelectorAll: query => query === '[data-shop-select-weapon]' ? buttons : []
    };
    const game = shopGame(player);
    Game.prototype.refreshAdventureWeaponSelector.call(game);
    delete globalThis.document;

    assert.equal(buttons.find(button => button.dataset.shopSelectWeapon === 'Ballistic').classList.values.has('hidden'), false);
    assert.equal(buttons.find(button => button.dataset.shopSelectWeapon === 'Antigun').classList.values.has('hidden'), true);
    const laser = buttons.find(button => button.dataset.shopSelectWeapon === 'Laser');
    assert.equal(laser.classList.values.has('selected'), true);
    assert.equal(laser.attributes['aria-pressed'], 'true');
});

test('Modify Ship purchases use one flat price and enforce only the central caps', () => {
    assert.equal(SHIP_MODIFICATION_PRICE, 500);
    assert.deepEqual(SHIP_MODIFICATION_CAPS, {
        shield: null, shieldRecharge: 10, hullProtection: null, hullRecovery: 10, projectile: 10,
        fireRate: null, reloadSpeed: 10, acceleration: 10, maxSpeed: 5
    });
    for (const upgradeId of SHIP_MODIFICATION_IDS) {
        const player = new Player(ADVENTURE_SHOP.x, ADVENTURE_SHOP.y, 1);
        player.roomId = ADVENTURE_SHOP.roomId;
        player.scrap = 10000;
        const game = shopGame(player);
        const cap = SHIP_MODIFICATION_CAPS[upgradeId];
        const purchases = cap === null ? 11 : cap;
        for (let level = 1; level <= purchases; level++) {
            const before = player.scrap;
            assert.equal(Game.prototype.handleShipModificationIntent.call(game, upgradeId), true, `${upgradeId} ${level}`);
            assert.equal(before - player.scrap, 500);
        }
        if (cap === null) {
            assert.equal(player.shipUpgrades[upgradeId], 11);
        } else {
            const before = player.scrap;
            assert.equal(Game.prototype.handleShipModificationIntent.call(game, upgradeId), false);
            assert.deepEqual([player.scrap, player.shipUpgrades[upgradeId]], [before, cap]);
        }
    }

    const player = new Player(ADVENTURE_SHOP.x, ADVENTURE_SHOP.y, 1);
    player.roomId = ADVENTURE_SHOP.roomId;
    player.scrap = SHIP_MODIFICATION_PRICE - 1;
    const game = shopGame(player);
    const before = player.getPersistentProgressionSnapshot();
    assert.equal(Game.prototype.handleShipModificationIntent.call(game, 'shield'), false);
    assert.equal(Game.prototype.handleShipModificationIntent.call(game, 'not-an-upgrade'), false);
    assert.deepEqual(player.getPersistentProgressionSnapshot(), before);
});

test('Modify Ship Player helpers reach requested scaling and persist their source counts', () => {
    const player = new Player(ADVENTURE_SHOP.x, ADVENTURE_SHOP.y, 1);
    const baseShieldDelay = player.getShieldRechargeDelay();
    const baseHPDelay = player.getEffectiveHPRechargeDelay();
    const baseReload = player.getEffectivePrimaryReloadDuration();
    const baseThrust = player.getEffectiveThrust();
    const baseSpeed = player.getNormalShipSpeedCap();
    const baseCapacity = player.getStandardProjectileCapacity();
    Object.assign(player.shipUpgrades, {
        shield: 12, shieldRecharge: 10, hullProtection: 12, hullRecovery: 10, projectile: 10,
        fireRate: 20, reloadSpeed: 10, acceleration: 10, maxSpeed: 5
    });
    assert.equal(player.getShieldRechargeDelay(), baseShieldDelay / 3);
    assert.equal(player.getEffectiveHPRechargeDelay(), baseHPDelay / 3);
    assert.equal(player.getEffectivePrimaryReloadDuration(), baseReload / 3);
    assert.equal(player.getEffectiveThrust(), baseThrust * 3);
    assert.equal(player.getNormalShipSpeedCap(), baseSpeed * 2);
    assert.equal(player.getStandardProjectileCapacity(), baseCapacity + 10);

    const intervals = [0, 1, 2, 10, 20].map(level => {
        player.shipUpgrades.fireRate = level;
        return player.getEffectivePrimaryShotInterval(1);
    });
    assert.ok(intervals.every((interval, index) => interval > 0 && (index === 0 || interval < intervals[index - 1])));
    const rateGains = [1, 2, 3, 4].map(level => {
        player.shipUpgrades.fireRate = level;
        const currentRate = 1 / player.getEffectivePrimaryShotInterval(1);
        player.shipUpgrades.fireRate = level - 1;
        return currentRate - 1 / player.getEffectivePrimaryShotInterval(1);
    });
    assert.ok(rateGains.every((gain, index) => index === 0 || gain < rateGains[index - 1]));

    const restored = new Player(0, 0, 2);
    restored.applyPersistentProgression(player.getPersistentProgressionSnapshot());
    assert.deepEqual(restored.shipUpgrades, player.shipUpgrades);
    assert.equal(restored.maxHP, 10 + player.shipUpgrades.hullProtection);
    assert.equal(restored.maxShieldCharges, player.shipUpgrades.shield);
});

test('Utility catalog prices are authoritative and purchases are atomic one-time unlocks', () => {
    assert.deepEqual(ADVENTURE_UTILITY_CATALOG.map(({ id, price, input }) => [id, price, input]), [
        ['Boost', 500, 'Spacebar'], ['Beam Hook', 1000, '1'],
        ['Phase Shifter', 5000, '2'], ["4d Jacob's Ladder", 5000, '3'],
        ['1/100 Black Hole', 10000, '4']
    ]);
    const player = new Player(ADVENTURE_SHOP.x, ADVENTURE_SHOP.y, 1);
    player.roomId = ADVENTURE_SHOP.roomId;
    player.scrap = 499;
    const game = shopGame(player);
    assert.equal(Game.prototype.handleUtilityShopIntent.call(game, 'Boost'), false);
    assert.deepEqual([player.scrap, player.ownsUtility('Boost')], [499, false]);
    player.scrap = 10500;
    assert.equal(Game.prototype.getUtilityShopOffer.call(game, player, 'Scrap Magnet'), null);
    assert.equal(Game.prototype.handleUtilityShopIntent.call(game, 'Scrap Magnet'), false);
    assert.equal(Game.prototype.getUtilityShopOffer.call(game, player, 'Emergency Break'), null);
    assert.equal(Game.prototype.handleUtilityShopIntent.call(game, 'Emergency Break'), false);
    assert.equal(player.scrap, 10500);
    assert.equal(Game.prototype.handleUtilityShopIntent.call(game, 'Boost'), true);
    assert.deepEqual([player.scrap, player.ownsUtility('Boost')], [10000, true]);
    assert.equal(Game.prototype.handleUtilityShopIntent.call(game, 'Boost'), false);
    assert.equal(player.scrap, 10000);
    assert.equal(Game.prototype.handleUtilityShopIntent.call(game, '1/100 Black Hole'), true);
    assert.deepEqual([player.scrap, player.ownsUtility('1/100 Black Hole')], [0, true]);
    assert.equal(Game.prototype.handleUtilityShopIntent.call(game, 'unknown'), false);
});

test('Utility ownership remains Player-owned through death cleanup and respawn', () => {
    const player = new Player(ADVENTURE_SHOP.x, ADVENTURE_SHOP.y, 1);
    for (const { id } of ADVENTURE_UTILITY_CATALOG) assert.equal(player.purchaseUtility(id), true);
    player.resetTransientLifeState();
    assert.ok(ADVENTURE_UTILITY_CATALOG.every(({ id }) => player.ownsUtility(id)));
    player.isDead = true;
    const game = { players: [player], gameState: GAME_MODE.SOLO, audio: { startGameplayMusic() {} } };
    Game.prototype.respawnPlayer.call(game, player);
    assert.ok(ADVENTURE_UTILITY_CATALOG.every(({ id }) => player.ownsUtility(id)));
});

test('all three tabs use the same host-checked interaction radius in the starter sector', () => {
    const player = new Player(ADVENTURE_SHOP.x + ADVENTURE_SHOP.radius, ADVENTURE_SHOP.y, 1);
    player.scrap = 1500;
    player.roomId = ADVENTURE_SHOP.roomId;
    const game = shopGame(player);
    assert.equal(Game.prototype.canUseAdventureShop.call(game, player), true);
    player.x += 1;
    for (const [method, product] of [['handleAdventureWeaponIntent', 'Antigun'],
        ['handleUtilityShopIntent', 'Boost'], ['handleShipModificationIntent', 'shield']]) {
        assert.equal(Game.prototype[method].call(game, product), false);
    }
    assert.equal(player.scrap, 1500);
    player.x = ADVENTURE_SHOP.x;
    player.roomId = 'experimental-room-2';
    assert.equal(Game.prototype.canUseAdventureShop.call(game, player), false);
    player.roomId = ADVENTURE_SHOP.roomId;
    player.isDead = true;
    assert.equal(Game.prototype.canUseAdventureShop.call(game, player), false);
});

test('NPC capsule reward is level minus three and clamps low levels', () => {
    assert.deepEqual([1, 2, 3, 4, 5, 10].map(getNPCCapsuleRewardCount), [0, 0, 0, 1, 2, 7]);
});

test('catalog order, fixed prices, and mathematical Missile prices are authoritative', () => {
    assert.deepEqual(ADVENTURE_WEAPON_CATALOG.map(product => product.id),
        ['Antigun', 'Doublegun', 'Missile', 'Laser', 'Orb', 'Ghost']);
    assert.deepEqual(ADVENTURE_WEAPON_CATALOG.filter(product => product.prices).map(product => product.prices), [
        [100, 200, 400], [100, 200, 400], [500, 1500, 3000], [1000, 2500, 4500], [5000, 10000, 15000]
    ]);
    const missile = ADVENTURE_WEAPON_CATALOG.find(product => product.id === 'Missile');
    assert.deepEqual([1, 2, 3, 4, 5, 10].map(missile.priceForTier), [200, 400, 600, 800, 1000, 2000]);
});

test('purchase rows upgrade independently while Shop-only capsule selection is free', () => {
    const player = new Player(ADVENTURE_SHOP.x, ADVENTURE_SHOP.y, 1);
    player.roomId = ADVENTURE_SHOP.roomId;
    player.scrap = 2000;
    const game = shopGame(player);
    assert.equal(Game.prototype.handleAdventureWeaponIntent.call(game, 'Doublegun'), true);
    assert.equal(Game.prototype.handleAdventureWeaponIntent.call(game, 'Doublegun'), true);
    assert.equal(Game.prototype.handleAdventureWeaponIntent.call(game, 'Laser'), true);
    assert.equal(player.getWeaponPurchaseTier('Doublegun'), 2);
    assert.equal(player.getWeaponPurchaseTier('Laser'), 1);
    assert.equal(player.equippedPrimaryGun, 'Ballistic');
    assert.equal(Game.prototype.getAdventureWeaponOffer.call(game, player, 'Doublegun').action, 'purchase');
    const beforeSelect = player.scrap;
    assert.equal(Game.prototype.handleAdventureWeaponSelection.call(game, 'Doublegun'), true);
    assert.equal(player.scrap, beforeSelect);
    assert.equal(player.getWeaponPurchaseTier('Doublegun'), 2);
    assert.equal(Game.prototype.getAdventureWeaponOffer.call(game, player, 'Doublegun').price, 400);
    assert.equal(Game.prototype.getAdventureWeaponOffer.call(game, player, 'Laser').price, 1500);
});

test('capped weapons remain selectable only through the primary selector', () => {
    const player = new Player(ADVENTURE_SHOP.x, ADVENTURE_SHOP.y, 1);
    player.weaponPurchaseTiers.Antigun = 3;
    player.weaponPurchaseTiers.Orb = 1;
    player.roomId = ADVENTURE_SHOP.roomId;
    player.equipPurchasedWeapon('Orb');
    const game = shopGame(player);
    assert.equal(Game.prototype.getAdventureWeaponOffer.call(game, player, 'Antigun').action, 'capped');
    assert.equal(Game.prototype.handleAdventureWeaponSelection.call(game, 'Antigun'), true);
    assert.equal(Game.prototype.getAdventureWeaponOffer.call(game, player, 'Antigun').action, 'capped');
});

test('failed transactions change neither Scrap, tier, nor selection', () => {
    const player = new Player(ADVENTURE_SHOP.x, ADVENTURE_SHOP.y, 1);
    player.roomId = ADVENTURE_SHOP.roomId;
    player.scrap = 99;
    const game = shopGame(player);
    assert.equal(Game.prototype.handleAdventureWeaponIntent.call(game, 'Antigun'), false);
    assert.equal(player.scrap, 99);
    assert.equal(player.getWeaponPurchaseTier('Antigun'), 0);
    assert.equal(player.equippedPrimaryGun, 'Ballistic');
    game.isShopMenuOpen = false;
    assert.equal(Game.prototype.handleAdventureWeaponIntent.call(game, 'Laser'), false);
});

test('Player primary selection defaults to Ballistic and rejects Missile and unowned guns', () => {
    const player = new Player(ADVENTURE_SHOP.x, ADVENTURE_SHOP.y, 1);
    player.roomId = ADVENTURE_SHOP.roomId;
    const game = shopGame(player);
    const initialProgress = structuredClone(player.weaponPurchaseTiers);
    assert.equal(player.equippedPrimaryGun, 'Ballistic');
    assert.equal(Game.prototype.handleAdventureWeaponSelection.call(game, 'Missile'), false);
    assert.equal(Game.prototype.handleAdventureWeaponSelection.call(game, 'Laser'), false);
    player.weaponPurchaseTiers.Laser = 1;
    const missileState = [player.missileAmmo, player.missileReloadTimer, player.missileShotTimer];
    assert.equal(Game.prototype.handleAdventureWeaponSelection.call(game, 'Laser'), true);
    assert.deepEqual([player.missileAmmo, player.missileReloadTimer, player.missileShotTimer], missileState);
    assert.equal(Game.prototype.handleAdventureWeaponSelection.call(game, 'Ballistic'), true);
    game.isShopMenuOpen = false;
    assert.equal(Game.prototype.handleAdventureWeaponSelection.call(game, 'Laser'), false);
    assert.deepEqual({ ...player.weaponPurchaseTiers, Laser: 0 }, initialProgress);
});

test('purchased progress, Missile acquisition, and selected primary survive death cleanup and respawn', () => {
    const player = new Player(ADVENTURE_SHOP.x, ADVENTURE_SHOP.y, 1);
    player.scrap = 220;
    for (const id of ['Antigun', 'Doublegun', 'Missile', 'Laser', 'Orb', 'Ghost']) player.weaponPurchaseTiers[id] = 1;
    player.restorePurchasedWeaponLoadout();
    player.equipPurchasedWeapon('Laser');
    player.powerUpCapsules = 4;
    player.currentHP = 1;
    player.spawnImmunityTimer = 0;
    const purchasedTiers = structuredClone(player.weaponPurchaseTiers);
    let savedProfile = null;
    const game = Object.assign(Object.create(Game.prototype), { ...shopGame(player), gameState: GAME_MODE.EXPERIMENTAL, cameras: [], projectiles: [], audio: { play() {} }, vfx: [],
        isHardcoreActive: Game.prototype.isHardcoreActive, createExplosion() {}, playSpatialEvent() {},
        getActiveCameras() { return []; }, isCombatSourceLocked() { return false; }, canDamagePlayerTarget() { return true; },
        isSector9BBGDefender() { return false; }, isNPCDamageSource() { return false; },
        selectedExperimentalProfileSlot: 0,
        experimentalProfiles: { updateProfile(slot, profile) { savedProfile = { slot, ...profile }; } } });
    globalThis.window = {};
    Game.prototype.playerDeath.call(game, player, null);
    delete globalThis.window;
    assert.deepEqual(player.weaponPurchaseTiers, purchasedTiers);
    assert.equal(player.ownsWeapon('Ghost'), true);
    assert.equal(player.hasMissile, true);
    assert.equal(player.missileLevel, 1);
    assert.equal(player.equippedPrimaryGun, 'Laser');
    assert.equal(player.powerUpCapsules, 0);
    assert.equal(player.missileAmmo, 0);
    assert.equal(player.scrap, 0);
    assert.deepEqual([savedProfile.slot, savedProfile.scrap], [0, 0]);

    player.resetTransientLifeState();
    assert.deepEqual(player.weaponPurchaseTiers, purchasedTiers);
    assert.equal(player.hasMissile, true);
    assert.equal(player.missileLevel, 1);
    assert.equal(player.equippedPrimaryGun, 'Laser');
    assert.equal(player.activeGun, 'Laser');
    assert.equal(player.weaponStreamCounts.Laser, 1);
    assert.equal(player.missileAmmo, player.getMissileCapacity());
    assert.equal(player.missileReloadTimer, 0);
    assert.equal(player.missileShotTimer, 0);
});

test('every valid selected primary survives respawn while invalid state normalizes to Ballistic', () => {
    const primaries = ['Ballistic', 'Antigun', 'Doublegun', 'Laser', 'Orb', 'Ghost'];
    for (const weaponId of primaries) {
        const player = new Player(ADVENTURE_SHOP.x, ADVENTURE_SHOP.y, 1);
        if (weaponId !== 'Ballistic') player.weaponPurchaseTiers[weaponId] = 1;
        assert.equal(player.selectPrimaryWeapon(weaponId), true);
        player.isDead = true;
        const game = {
            players: [player],
            gameState: GAME_MODE.SOLO,
            audio: { startGameplayMusic() {} }
        };
        Game.prototype.respawnPlayer.call(game, player);
        assert.equal(player.equippedPrimaryGun, weaponId);
    }

    for (const invalidWeapon of ['Missile', 'Laser', 'legacy-value']) {
        const player = new Player(ADVENTURE_SHOP.x, ADVENTURE_SHOP.y, 1);
        player.equippedPrimaryGun = invalidWeapon;
        player.resetTransientLifeState();
        assert.equal(player.equippedPrimaryGun, 'Ballistic');
        assert.equal(player.activeGun, 'Normal');
    }
});

test('fresh Player keeps Ballistic default and no purchased Missile acquisition', () => {
    const player = new Player(ADVENTURE_SHOP.x, ADVENTURE_SHOP.y, 1);
    assert.equal(player.equippedPrimaryGun, 'Ballistic');
    assert.equal(player.getWeaponPurchaseTier('Missile'), 0);
    assert.equal(player.hasMissile, false);
    player.resetTransientLifeState();
    assert.equal(player.equippedPrimaryGun, 'Ballistic');
    assert.equal(player.hasMissile, false);
});

test('Scrap Magnet is innate and preserves legacy purchase data through profile restoration', () => {
    const player = new Player(0, 0);
    assert.equal(player.ownsUtility('Scrap Magnet'), true);
    assert.equal(player.purchaseUtility('Scrap Magnet'), false);

    for (const purchased of [false, true]) {
        player.applyPersistentProgression({ scrap: 1200, purchasedUtilities: { 'Scrap Magnet': purchased, Boost: true } });
        assert.equal(player.ownsUtility('Scrap Magnet'), true);
        assert.equal(player.purchaseUtility('Scrap Magnet'), false);
        assert.equal(player.ownsUtility('Boost'), true);
        const snapshot = player.getPersistentProgressionSnapshot();
        assert.equal(snapshot.scrap, 1200);
        assert.equal(snapshot.purchasedUtilities['Scrap Magnet'], purchased);
    }
});

test('Emergency Brake remains innate through profile loads and preserves purchase history', () => {
    const utilityId = 'Emergency Break';
    const store = new ExperimentalProfileStore(null);
    const progression = {
        level: 5, totalXP: 2000, scrap: 1400, deaths: 2,
        equippedPrimaryGun: 'Laser', weaponPurchaseTiers: { Laser: 1 },
        shipUpgrades: { hullProtection: 1 }, unlockedShortcutIds: ['sector-1-to-4']
    };
    for (const [slot, purchased] of [undefined, false, true].entries()) {
        store.createProfile(slot, `Pilot ${slot}`);
        const purchasedUtilities = { Boost: true };
        if (purchased !== undefined) purchasedUtilities[utilityId] = purchased;
        store.updateProfile(slot, { ...progression, purchasedUtilities });

        const player = new Player(0, 0);
        player.applyPersistentProgression(store.getProfile(slot));
        player.vx = 100;
        assert.equal(player.ownsUtility(utilityId), true);
        assert.equal(player.purchaseUtility(utilityId), false);
        assert.equal(player.activateEmergencyBrake(), true);
        assert.equal(player.emergencyBrakeActive, true);

        store.updateProfile(slot, player.getPersistentProgressionSnapshot());
        const saved = store.getProfile(slot);
        assert.deepEqual([saved.level, saved.totalXP, saved.scrap, saved.deaths], [5, 2000, 1400, 2]);
        assert.deepEqual([saved.equippedPrimaryGun, saved.weaponPurchaseTiers.Laser, saved.shipUpgrades.hullProtection],
            ['Laser', 1, 1]);
        assert.deepEqual(saved.unlockedShortcutIds, progression.unlockedShortcutIds);
        assert.equal(saved.purchasedUtilities.Boost, true);
        assert.equal(saved.purchasedUtilities[utilityId], purchased === true);
    }
});
