import test from 'node:test';
import assert from 'node:assert/strict';

import { Player, UTILITY_IDS } from '../entities/player.js';
import { Game } from '../game.js';
import { HUD } from '../ui/hud.js';

const context = () => ({
    fills: [], strokes: [], texts: [], globalAlpha: 1,
    save() {}, restore() {},
    measureText(value) { return { width: String(value).length * 8 }; },
    fillRect(x, y, width, height) { this.fills.push({ x, y, width, height, color: this.fillStyle }); },
    strokeRect(x, y, width, height) { this.strokes.push({ x, y, width, height, color: this.strokeStyle, lineWidth: this.lineWidth }); },
    fillText(value, x, y) { this.texts.push({ value: String(value), x, y, color: this.fillStyle, alpha: this.globalAlpha }); }
});

test('Speed meter adds one presentation cube for every Player Speed upgrade', () => {
    const player = new Player(0, 0);
    const hud = new HUD();
    for (const upgrades of [0, 1, 4]) {
        player.speedUpgradeCount = upgrades;
        const ctx = context();
        hud.drawSpeedMeter(ctx, player, 960, 980, 5);
        assert.equal(ctx.fills.length, 5 + upgrades);
    }
});

test('Missile ammo cubes derive filled and spent positions from its independent clip', () => {
    const player = new Player(0, 0);
    player.missileLevel = 12;
    player.missileAmmo = 8;
    const ctx = context();
    new HUD().drawAmmoMeter(ctx, player.getMissileAmmoState(), 100, 50, 76);
    assert.equal(ctx.fills.length, 12);
    assert.equal(ctx.fills.filter(fill => fill.color === '#9a9a9a').length, 8);
    assert.equal(ctx.strokes.length, 4);
});

test('ammo reload countdown clamps at zero and formats authoritative time to two decimals', () => {
    const hud = new HUD();
    const ctx = context();
    hud.drawAmmoMeter(ctx, { capacity: 4, ammo: 0, reloadRemaining: 3.5 }, 100, 50, 76);
    assert.deepEqual(ctx.texts.map(text => text.value), ['3.50']);
    assert.equal(ctx.fills.length, 0);

    const completed = context();
    hud.drawAmmoMeter(completed, { capacity: 4, ammo: 4, reloadRemaining: -0.01 }, 100, 50, 76);
    assert.equal(completed.texts.length, 0);
    assert.equal(completed.fills.length, 4);
});

test('ship ammo follows the equipped primary through firing, reload and weapon switching', () => {
    const player = new Player(0, 0);
    const hud = new HUD();
    const draw = now => {
        const ctx = context();
        player.drawShipHealthBar(ctx, {
            drawPrimaryAmmo: (ctx, ammo, x, y) => hud.drawPrimaryAmmo(ctx, ammo, x, y, now)
        });
        assert.equal(ctx.texts.length, 1);
        const [text] = ctx.texts;
        assert.equal(text.x, 68);
        assert.equal(text.y, player.radius * 2 + 14);
        assert.equal(text.color, '#f2f2f2');
        return text;
    };

    player.clipRounds = 8;
    assert.equal(draw(0).value, '8/12');
    player.clipRounds--;
    assert.equal(draw(0).value, '7/12');
    player.clipReloadTimer = 1;
    assert.equal(draw(0).value, 'R');
    assert.ok(draw(0).alpha > draw(Math.PI / 0.01).alpha);
    player.clipReloadTimer = 0;
    player.clipRounds = 12;
    assert.equal(draw(0).value, '12/12');
    player.weaponPurchaseTiers.Laser = 1;
    assert.ok(player.selectPrimaryWeapon('Laser'));
    assert.equal(draw(0).value, '6/6');
});

test('M1 follows the equipped primary slot while mouse hints are active', () => {
    const player = new Player(0, 0);
    const hud = new HUD();
    const game = {
        players: [player],
        hudPointerType: 'mouse',
        getMouseControlledPlayer: Game.prototype.getMouseControlledPlayer
    };
    const draw = () => {
        const ctx = context();
        hud.drawPowerUpMeter(ctx, player, 960, 980, 6, Game.prototype.getHudMouseFiringPlayer.call(game));
        return ctx;
    };
    player.controlMode = 'KEYBOARD';
    player.weaponPurchaseTiers.Laser = 1;
    player.weaponPurchaseTiers.Missile = 1;
    player.syncPurchasedWeaponBonuses();
    player.missileReloadTimer = 2.5;
    player.clipReloadTimer = 1.5;
    for (const weapon of ['Ballistic', 'Laser']) {
        assert.ok(player.selectPrimaryWeapon(weapon));
        const [slot] = hud.getPrimaryWeaponBoxes(player);
        const ctx = draw();
        const abovePrimary = ctx.texts.filter(text => text.x === slot.x + slot.width / 2 && text.y < slot.y);
        assert.deepEqual(abovePrimary.map(text => [text.value, text.y]), [['M1', slot.y - 8]]);
        assert.ok(ctx.texts.some(text => text.value === '2.50'));
        assert.equal(ctx.fills.filter(fill => fill.color === '#9a9a9a').length, 0);
    }
    player.controlMode = 'GAMEPAD';
    assert.ok(draw().texts.some(text => text.value === 'M1'));
    game.hudPointerType = 'touch';
    assert.ok(!draw().texts.some(text => text.value === 'M1'));
});

test('gameplay HUD composes selected primary, Utilities, then optional Missile', () => {
    const player = new Player(0, 0);
    player.weaponPurchaseTiers.Antigun = 1;
    player.weaponPurchaseTiers.Laser = 1;
    player.selectPrimaryWeapon('Laser');
    player.purchaseUtility('Phase Shifter');
    player.purchaseUtility('Boost');
    const hud = new HUD();

    const withoutMissile = hud.getBottomHudBoxes(player);
    assert.deepEqual(withoutMissile.map(box => box.weaponId || box.utilityId),
        ['Laser', 'Boost', 'Emergency Break', 'Scrap Magnet', 'Phase Shifter']);
    assert.deepEqual(withoutMissile.map(box => box.type), ['primary', 'utility', 'utility', 'utility', 'utility']);
    assert.equal(hud.getPrimaryWeaponBoxes(player).length, 1);
    assert.equal(withoutMissile.some(box => box.weaponId === 'Ballistic' || box.weaponId === 'Antigun'), false);
    assert.equal(withoutMissile[0].x < withoutMissile[1].x, true);

    player.weaponPurchaseTiers.Missile = 1;
    player.syncPurchasedWeaponBonuses();
    const withMissile = hud.getBottomHudBoxes(player);
    assert.equal(withMissile.at(-1).type, 'missile');
    assert.equal(withMissile.at(-1).weaponId, 'Missile');
    assert.equal(withMissile[0].weaponId, player.equippedPrimaryGun);

    const ctx = context();
    hud.drawPowerUpMeter(ctx, player, 960, 980, 6);
    const weaponLabels = ctx.texts.filter(text => ['Ballistic', 'Antigun', 'Doublegun', 'Laser', 'Orb', 'Ghost', 'Missile'].includes(text.value));
    assert.deepEqual(weaponLabels.map(text => text.value), ['Laser', 'Missile']);
});

test('primary hit geometry contains only the rendered selected-primary bookend', () => {
    const hud = new HUD();
    const player = new Player(0, 0, 1);
    player.weaponPurchaseTiers.Antigun = 1;
    player.selectPrimaryWeapon('Antigun');
    player.purchaseUtility('Boost');
    const boxes = hud.getPrimaryWeaponBoxes(player);
    assert.deepEqual(boxes.map(box => box.weaponId), ['Antigun']);
    assert.equal(hud.getPrimaryWeaponAt(boxes[0].x + 1, boxes[0].y + 1, [player])?.weaponId, 'Antigun');
    const utility = hud.getBottomHudBoxes(player).find(box => box.type === 'utility');
    assert.equal(hud.getPrimaryWeaponAt(utility.x + 1, utility.y + 1, [player]), null);
});

test('Utility Bar shows starter abilities and expands in canonical order with purchases', () => {
    const hud = new HUD();
    const player = new Player(0, 0);
    assert.deepEqual(hud.getUtilityBoxes(player).map(box => box.utilityId), ['Emergency Break', 'Scrap Magnet']);
    const ctx = context();
    hud.drawUtilityBar(ctx, player, 960, 920);
    assert.deepEqual(ctx.texts.map(text => text.value), ['Q', 'Emergency Brake', 'Tab', 'Scrap Magnet']);
    player.purchaseUtility('Phase Shifter');
    player.purchaseUtility('Boost');
    assert.deepEqual(hud.getUtilityBoxes(player).map(box => box.utilityId),
        ['Boost', 'Emergency Break', 'Scrap Magnet', 'Phase Shifter']);
});

test('Utility Bar renders ready keys, two-decimal cooldowns, and Player-owned active highlights', () => {
    const hud = new HUD();
    const player = new Player(0, 0);
    UTILITY_IDS.forEach(id => player.purchaseUtility(id));
    Object.assign(player, {
        boostTimer: 0.5, boostCooldownTimer: 11.234,
        emergencyBrakeActive: true, scrapMagnetActive: true,
        beamHookTarget: {}, phaseShifterTimer: 2, phaseShifterCooldownTimer: 3.5,
        blackHoleCooldownTimer: 0.004
    });
    const cooling = context();
    hud.drawUtilityBar(cooling, player, 960, 920);
    assert.deepEqual(cooling.texts.filter(text => text.y === 912).map(text => text.value),
        ['11.23', 'Q', 'Tab', '1', '3.50', '3', '0.00']);
    assert.equal(new Set(cooling.strokes.filter(stroke => stroke.color === player.color && stroke.lineWidth === 3)
        .map(stroke => `${stroke.x}:${stroke.y}`)).size, 5);
    player.boostTimer = player.phaseShifterTimer = 0;
    player.boostCooldownTimer = player.phaseShifterCooldownTimer = player.blackHoleCooldownTimer = 0;
    const ready = context();
    hud.drawUtilityBar(ready, player, 960, 920);
    assert.deepEqual(ready.texts.filter(text => text.y === 912).map(text => text.value),
        ['Space', 'Q', 'Tab', '1', '2', '3', '4']);
});
