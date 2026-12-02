import { UTILITY_IDS, UTILITY_PRESENTATION } from '../entities/player.js';
import { SPRAAK_ENTITY_TYPE } from '../entities/spraak.js';

export class HUD {
    constructor() {
        this.maxSpeed = 800; // Updated max speed reference for meter
    }

    draw(ctx, players, asteroids, camera, isSplitScreen = false, swapUI = false, minimapContext = null) {
        if (!players || players.length === 0) return;

        // Check for Game Over / Win condition based on Event Horizon elimination
        const localPlayer = players[0];
        // Game Over logic removed for infinite loop
        
        const activePlayers = players.filter(p => !p.isDead);

        this.drawMinimap(ctx, players, asteroids, camera, swapUI, minimapContext);
        this.drawScoreboard(ctx, players, swapUI, minimapContext?.gameMode);
        this.drawShopPrompts(ctx, minimapContext?.currentArea, minimapContext?.shopEligible, minimapContext?.shopMenuOpen);
        
        if (isSplitScreen) {
            // Local PVP: Two meters, centered between boxes and center line
            // P1: Between Leaderboard (340) and Center (960) -> 650
            // P2: Between Center (960) and Minimap (1580) -> 1270
            this.drawPowerUpMeter(ctx, players[0], 650, 980, 3, minimapContext?.mouseFiringPlayer);
            this.drawPowerUpMeter(ctx, players[1], 1270, 980, 3);
            this.drawXPBar(ctx, players[0], 650, 980, 3);
            this.drawXPBar(ctx, players[1], 1270, 980, 3);
            this.drawSpeedMeter(ctx, players[0], 650, 980, 3);
            this.drawSpeedMeter(ctx, players[1], 1270, 980, 3);
        } else {
            // Solo: selected weapon, Utilities, and Missile share one bottom row.
            this.drawPowerUpMeter(ctx, players[0], 1920 / 2, 980, 6, minimapContext?.mouseFiringPlayer);
            this.drawXPBar(ctx, players[0], 1920 / 2, 980, 6);
            this.drawSpeedMeter(ctx, players[0], 1920 / 2, 980, 6);
        }
    }

    drawShopPrompts(ctx, currentArea, shopEligible, shopMenuOpen) {
        if (!currentArea?.displayText || shopMenuOpen) return;
        ctx.save();
        ctx.textAlign = 'center';
        ctx.fillStyle = '#fff';
        ctx.shadowColor = '#000';
        ctx.shadowBlur = 12;
        ctx.font = 'bold 28px Orbitron';
        ctx.fillText(currentArea.displayText, 960, 790);
        if (shopEligible) {
            ctx.font = '18px Orbitron';
            ctx.fillStyle = '#00ffff';
            ctx.fillText('Press Space Bar to Enter Shop', 960, 830);
        }
        ctx.restore();
    }

    drawLevelDisplay(ctx, player, x, y) {
        if (!player || player.isNPC || player.id > 2) return;
        const panelWidth = 100;
        const panelHeight = 46;
        ctx.save();
        ctx.font = 'bold 14px Orbitron';
        ctx.textAlign = 'left';
        ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
        ctx.fillRect(x, y, panelWidth, panelHeight);
        ctx.strokeStyle = player.color;
        ctx.strokeRect(x, y, panelWidth, panelHeight);
        ctx.fillStyle = player.color;
        ctx.fillText('LEVEL', x + 10, y + 22);
        ctx.fillStyle = '#fff';
        ctx.fillText(String(player.level), x + 67, y + 22);
        ctx.restore();
    }

    getLevelUpgradeBoxes(centerX, topY) {
        const width = 160;
        const height = 52;
        const gap = 16;
        const choices = ['projectile', 'speed', 'shield'];
        const rowWidth = choices.length * width + (choices.length - 1) * gap;
        return choices.map((choice, index) => ({
            choice,
            x: centerX - rowWidth / 2 + index * (width + gap),
            y: topY,
            width,
            height
        }));
    }

    drawLevelUpChoices(ctx, player, centerX, topY) {
        if (!player || player.isNPC || player.isDead || player.pendingLevelUps <= 0) return;
        ctx.save();
        ctx.textAlign = 'center';
        const boxes = this.getLevelUpgradeBoxes(centerX, topY);
        const prompts = ['1 / X', '2 / Y', '3 / B'];
        boxes.forEach((box, index) => {
            ctx.font = 'bold 12px Orbitron';
            ctx.fillStyle = '#fff';
            ctx.fillText(prompts[index], box.x + box.width / 2, box.y - 10);
            const selectable = player.canSelectLevelUpgrade(box.choice);
            ctx.fillStyle = selectable ? 'rgba(0, 0, 0, 0.82)' : 'rgba(70, 70, 70, 0.82)';
            ctx.strokeStyle = selectable ? player.color : '#777';
            ctx.lineWidth = 2;
            ctx.fillRect(box.x, box.y, box.width, box.height);
            ctx.strokeRect(box.x, box.y, box.width, box.height);
            ctx.font = 'bold 13px Orbitron';
            ctx.fillStyle = selectable ? '#fff' : '#999';
            const labels = ['PROJECTILE', 'SPEED', 'SHIELD RECHARGE'];
            ctx.fillText(labels[index], box.x + box.width / 2, box.y + 32);
        });
        ctx.font = 'bold 15px Orbitron';
        ctx.fillStyle = '#fff';
        ctx.fillText('Select a Level Up Bonus', centerX, boxes[0].y + boxes[0].height + 30);
        ctx.restore();
    }

    drawXPBar(ctx, player, centerX, startY, maxCols = 5) {
        if (!player || player.isDead || player.isNPC || player.id > 2 || player.isEventHorizon) return;
        const slotWidth = 90;
        const slotHeight = 35;
        const gap = 8;
        const rows = Math.ceil(5 / maxCols);
        const gridHeight = rows * slotHeight + (rows - 1) * gap;
        const width = maxCols * slotWidth + (maxCols - 1) * gap;
        const height = 8;
        const x = centerX - width / 2;
        const y = startY + gridHeight + 8;
        ctx.save();
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#222';
        ctx.fillRect(x, y, width, height);
        ctx.fillStyle = player.color;
        ctx.fillRect(x, y, width * player.getXPProgressRatio(), height);
        ctx.restore();
    }

    getLevelUpgradeAt(x, y, players, isSplitScreen = false) {
        const player = players?.find(candidate => candidate.id === 1 && !candidate.isNPC && candidate.controlMode !== 'GAMEPAD');
        if (!player || player.isDead || player.pendingLevelUps <= 0) return null;
        const centerX = isSplitScreen ? 650 : 1920 / 2;
        const box = this.getLevelUpgradeBoxes(centerX, 74).find(candidate =>
            x >= candidate.x && x <= candidate.x + candidate.width
            && y >= candidate.y && y <= candidate.y + candidate.height
        );
        // A capped box still consumes the click so it cannot leak through as gun fire.
        return box ? { player, choice: box.choice } : null;
    }

    getPowerUpActionAt(x, y, players, isSplitScreen = false) {
        const player = players?.find(candidate => candidate.id === 1 && !candidate.isNPC);
        if (!player || player.isDead || player.isEventHorizon || player.powerUpCapsules <= 0) return null;
        const centerX = isSplitScreen ? 650 : 1920 / 2;
        const slotWidth = 90;
        const slotHeight = 35;
        const gap = 8;
        const slotIndex = Math.min(4, player.powerUpCapsules - 1);
        const startX = centerX - (5 * slotWidth + 4 * gap) / 2;
        const boxX = startX + slotIndex * (slotWidth + gap);
        return x >= boxX && x <= boxX + slotWidth && y >= 980 && y <= 980 + slotHeight
            ? { player, action: 'consumeCapsules' }
            : null;
    }

    getBottomHudBoxes(player, centerX = 1920 / 2, startY = 980) {
        if (!player) return [];
        const slotWidth = 90;
        const slotHeight = 35;
        const gap = 8;
        const entries = [
            { type: 'primary', weaponId: player.equippedPrimaryGun || 'Ballistic' },
            ...UTILITY_IDS.filter(id => player.ownsUtility?.(id)).map(utilityId => ({ type: 'utility', utilityId }))
        ];
        if (player.getWeaponPurchaseTier?.('Missile') > 0) {
            entries.push({ type: 'missile', weaponId: 'Missile' });
        }
        const rowWidth = entries.length * slotWidth + Math.max(0, entries.length - 1) * gap;
        return entries.map((entry, index) => ({
            ...entry,
            x: centerX - rowWidth / 2 + index * (slotWidth + gap),
            y: startY,
            width: slotWidth,
            height: slotHeight
        }));
    }

    getPrimaryWeaponBoxes(player, centerX = 1920 / 2, startY = 980) {
        return this.getBottomHudBoxes(player, centerX, startY).filter(box => box.type === 'primary');
    }

    getPrimaryWeaponAt(x, y, players, isSplitScreen = false) {
        const player = players?.find(candidate => candidate.id === 1 && !candidate.isNPC);
        if (!player || player.isDead || player.isEventHorizon) return null;
        const centerX = isSplitScreen ? 650 : 1920 / 2;
        const box = this.getPrimaryWeaponBoxes(player, centerX, 980).find(candidate =>
            x >= candidate.x && x <= candidate.x + candidate.width
            && y >= candidate.y && y <= candidate.y + candidate.height
        );
        return box ? { player, weaponId: box.weaponId } : null;
    }

    getUtilityBoxes(player, centerX = 1920 / 2, startY = 920) {
        return this.getBottomHudBoxes(player, centerX, startY).filter(box => box.type === 'utility');
    }

    drawScoreboard(ctx, players, swapUI = false, gameMode = '') {
        const DESIGN_WIDTH = 1920;
        const DESIGN_HEIGHT = 1080;
        const WORLD_WIDTH = DESIGN_WIDTH * 9;
        const WORLD_HEIGHT = DESIGN_HEIGHT * 9;
        
        const mapWidth = 320;
        const mapHeight = mapWidth * (WORLD_HEIGHT / WORLD_WIDTH);
        const padding = 20;
        
        // Swapped Logic: Scoreboard at bottom-right if swapUI is true
        const x = swapUI ? (DESIGN_WIDTH - mapWidth - padding) : padding;
        const y = DESIGN_HEIGHT - mapHeight - padding;

        if (gameMode === 'EXPERIMENTAL' || gameMode === 'SOLO' || gameMode === 'ARENA') {
            this.drawPlayerStatsBox(ctx, players, x, y, mapWidth, mapHeight);
            return;
        }

        if (gameMode === 'ARCADE') {
            this.drawProgressionScoreboard(ctx, players, x, y, mapWidth, mapHeight);
            return;
        }

        // Background
        ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
        ctx.fillRect(x, y, mapWidth, mapHeight);
        
        // Border
        ctx.strokeStyle = '#00ffff';
        ctx.lineWidth = 1;
        ctx.strokeRect(x, y, mapWidth, mapHeight);

        // Header
        ctx.font = 'bold 12px Orbitron'; // Slightly smaller font to fit columns
        ctx.fillStyle = '#fff';
        ctx.textAlign = 'left';
        ctx.fillText('LEADERBOARD', x + 10, y + 25);
        ctx.textAlign = 'center';
        ctx.fillText('HIGH TIDE', x + mapWidth - 110, y + 25);
        ctx.textAlign = 'right';
        ctx.fillText('KILLS', x + mapWidth - 10, y + 25);
        
        // Separator
        ctx.strokeStyle = 'rgba(0, 255, 255, 0.3)';
        ctx.beginPath();
        ctx.moveTo(x + 5, y + 35);
        ctx.lineTo(x + mapWidth - 5, y + 35);
        ctx.stroke();

        // Sort players by Kills (score), highest first
        const sorted = [...players].sort((a, b) => (b.score || 0) - (a.score || 0));
        
        ctx.font = '12px Orbitron';
        sorted.forEach((p, i) => {
            if (i > 8) return; // Limit display to top 9
            const rowY = y + 55 + i * 20;
            ctx.fillStyle = p.color || '#fff';
            ctx.textAlign = 'left';
            
            const tier = (p.isDimensionX ? "DIMENSION X" : (p.isCyborg ? "CYBORG" : (p.isMartian ? "MARTIAN" : "EARTHLING")));
            const stars = "★".repeat(p.prestigeLevel || 0);
            const displayName = `${tier}${stars ? ' ' + stars : ''}`;
            
            ctx.fillText(displayName, x + 10, rowY);
            ctx.textAlign = 'center';
            ctx.fillText(p.highTide || 0, x + mapWidth - 110, rowY);
            ctx.textAlign = 'right';
            ctx.fillText(p.score || 0, x + mapWidth - 10, rowY);
        });
    }

    getPlayerFacingName(player, stats = null) {
        const rawName = String(stats?.name || player?.name || 'PLAYER');
        return rawName.replace(/\s+\d+$/, '');
    }

    drawPlayerStatsBox(ctx, players, x, y, width, height) {
        const player = players.find(candidate => !candidate.isNPC) || players[0];
        if (!player) return;

        const stats = player.getLeaderboardStats();
        const rows = [
            ['Level', stats.level],
            ['Hull Strength', stats.hullStrength],
            ['Shields', stats.shields],
            ['Projectile', stats.projectile],
            ['Shield Recharge', stats.shieldRecharge],
            ['Speed', stats.speed],
            ['Deaths', stats.deaths]
        ];

        ctx.save();
        ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
        ctx.fillRect(x, y, width, height);
        ctx.strokeStyle = player.color || '#00ffff';
        ctx.lineWidth = 1;
        ctx.strokeRect(x, y, width, height);

        ctx.font = 'bold 14px Orbitron';
        ctx.fillStyle = player.color || '#fff';
        ctx.textAlign = 'left';
        ctx.fillText(this.getPlayerFacingName(player, stats) || 'EARTHLING', x + 10, y + 24);
        ctx.textAlign = 'right';
        ctx.fillText(`Scrap - ${player.scrap || 0}`, x + width - 10, y + 24);

        ctx.strokeStyle = 'rgba(0, 255, 255, 0.3)';
        ctx.beginPath();
        ctx.moveTo(x + 10, y + 34);
        ctx.lineTo(x + width - 10, y + 34);
        ctx.stroke();

        const labelX = x + 24;
        const valueX = x + width - 24;
        const firstRowY = y + 55;
        const rowGap = 17;
        ctx.font = '11px Orbitron';

        rows.forEach(([label, value], index) => {
            const rowY = firstRowY + index * rowGap;
            ctx.fillStyle = '#fff';
            ctx.textAlign = 'left';
            ctx.fillText(label, labelX, rowY);
            ctx.fillStyle = player.color || '#fff';
            ctx.textAlign = 'right';
            ctx.fillText(String(value), valueX, rowY);
        });
        ctx.restore();
    }

    drawProgressionScoreboard(ctx, players, x, y, width, height) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
        ctx.fillRect(x, y, width, height);
        ctx.strokeStyle = '#00ffff';
        ctx.lineWidth = 1;
        ctx.strokeRect(x, y, width, height);

        const columns = [
            { label: 'Name', key: 'name', width: 72, align: 'left' },
            { label: 'Level', key: 'level', width: 32 },
            { label: 'Hull Strength', key: 'hullStrength', width: 58 },
            { label: 'Shields', key: 'shields', width: 40 },
            { label: 'Projectile', key: 'projectile', width: 50 },
            { label: 'Speed', key: 'speed', width: 32 },
            { label: 'Deaths', key: 'deaths', width: 36 }
        ];
        let columnX = x;
        ctx.font = 'bold 7px Orbitron';
        ctx.fillStyle = '#fff';
        columns.forEach(column => {
            ctx.textAlign = column.align || 'center';
            ctx.fillText(column.label, columnX + (column.align === 'left' ? 5 : column.width / 2), y + 20);
            columnX += column.width;
        });

        ctx.strokeStyle = 'rgba(0, 255, 255, 0.3)';
        ctx.beginPath();
        ctx.moveTo(x + 5, y + 29);
        ctx.lineTo(x + width - 5, y + 29);
        ctx.stroke();

        ctx.font = '8px Orbitron';
        [...players].sort((a, b) => (b.level || 0) - (a.level || 0)).slice(0, 9).forEach((player, row) => {
            const stats = player.getLeaderboardStats();
            let valueX = x;
            ctx.fillStyle = player.color || '#fff';
            columns.forEach(column => {
                ctx.textAlign = column.align || 'center';
                let value = column.key === 'name'
                    ? this.getPlayerFacingName(player, stats)
                    : String(stats[column.key]);
                if (column.key === 'name' && value.length > 11) value = `${value.slice(0, 10)}…`;
                ctx.fillText(value, valueX + (column.align === 'left' ? 5 : column.width / 2), y + 45 + row * 14);
                valueX += column.width;
            });
        });
    }

    drawPowerUpMeter(ctx, player, centerX, startY, maxCols = 5, mouseFiringPlayer = null) {
        if (!player || player.isEventHorizon) return; // Hide power-up meter for Event Horizon

        const boxes = this.getBottomHudBoxes(player, centerX, startY);
        boxes.filter(box => box.type === 'primary').forEach(box => {
            const { weaponId: name, x, y, width: slotWidth, height: slotHeight } = box;

            const isCurrent = player.equippedPrimaryGun === name;
            const isSelectable = true;

            // Box
            ctx.strokeStyle = isSelectable ? (isCurrent ? player.color : '#333') : '#555';
            ctx.lineWidth = isCurrent && isSelectable ? 3 : 1;
            ctx.fillStyle = !isSelectable
                ? 'rgba(55,55,55,0.72)'
                : (isCurrent ? (player.color + '33') : 'rgba(0,0,0,0.5)');
            ctx.strokeRect(x, y, slotWidth, slotHeight);
            ctx.fillRect(x, y, slotWidth, slotHeight);

            // Glow if current
            if (isCurrent && isSelectable) {
                ctx.shadowBlur = 15;
                ctx.shadowColor = player.color;
                ctx.strokeRect(x, y, slotWidth, slotHeight);
                ctx.shadowBlur = 0;
            }

            if (isCurrent && player === mouseFiringPlayer) {
                ctx.font = 'bold 13px Orbitron, sans-serif';
                ctx.textAlign = 'center';
                ctx.fillStyle = '#fff';
                ctx.fillText('M1', x + slotWidth / 2, y - 8);
            }

            // Text
            ctx.font = '9px Orbitron';
            ctx.fillStyle = !isSelectable ? '#777' : (isCurrent ? '#fff' : '#666');
            ctx.textAlign = 'center';
            ctx.fillText(name, x + slotWidth / 2, y + 22);
        });

        // Missile remains an independent add-on and is never part of primary selection.
        const missileBox = boxes.find(box => box.type === 'missile');
        if (missileBox) {
            const missileX = missileBox.x;
            const missileY = missileBox.y;
            this.drawAmmoMeter(ctx, player.getMissileAmmoState?.(), missileX + 45, missileY - 12, 76);
            ctx.strokeStyle = '#333';
            ctx.lineWidth = 1;
            ctx.fillStyle = player.color + '1a';
            ctx.strokeRect(missileX, missileY, 90, 35);
            ctx.fillRect(missileX, missileY, 90, 35);
            ctx.font = '9px Orbitron';
            ctx.fillStyle = '#fff';
            ctx.textAlign = 'center';
            ctx.fillText('Missile', missileX + 45, missileY + 22);
        }

        this.drawUtilityBar(ctx, player, centerX, startY, boxes.filter(box => box.type === 'utility'));
    }

    getUtilityStatus(player, utilityId) {
        const active = utilityId === 'Boost' ? player.boostTimer > 0
            : utilityId === 'Emergency Break' ? player.emergencyBrakeActive
                : utilityId === 'Scrap Magnet' ? player.scrapMagnetActive
                    : utilityId === 'Beam Hook' ? Boolean(player.beamHookTarget)
                        : utilityId === 'Phase Shifter' ? player.phaseShifterTimer > 0 : false;
        const cooldownRemaining = utilityId === 'Boost' ? player.boostCooldownTimer
            : utilityId === 'Phase Shifter' ? player.phaseShifterCooldownTimer
                : utilityId === '1/100 Black Hole' ? player.blackHoleCooldownTimer : 0;
        return { active: Boolean(active), cooldownRemaining: Math.max(0, Number(cooldownRemaining) || 0) };
    }

    drawUtilityBar(ctx, player, centerX, startY, boxes = this.getUtilityBoxes(player, centerX, startY)) {
        boxes.forEach(box => {
            const metadata = UTILITY_PRESENTATION[box.utilityId];
            const status = this.getUtilityStatus(player, box.utilityId);
            ctx.font = 'bold 11px Orbitron';
            ctx.textAlign = 'center';
            ctx.fillStyle = status.cooldownRemaining > 0 ? '#a8a8a8' : '#fff';
            ctx.fillText(status.cooldownRemaining > 0
                ? status.cooldownRemaining.toFixed(2) : metadata.input,
            box.x + box.width / 2, box.y - 8);
            ctx.strokeStyle = status.active ? player.color : (status.cooldownRemaining > 0 ? '#555' : '#333');
            ctx.lineWidth = status.active ? 3 : 1;
            ctx.fillStyle = status.active ? player.color + '33'
                : (status.cooldownRemaining > 0 ? 'rgba(55,55,55,0.72)' : 'rgba(0,0,0,0.5)');
            ctx.strokeRect(box.x, box.y, box.width, box.height);
            ctx.fillRect(box.x, box.y, box.width, box.height);
            if (status.active) {
                ctx.shadowBlur = 15;
                ctx.shadowColor = player.color;
                ctx.strokeRect(box.x, box.y, box.width, box.height);
                ctx.shadowBlur = 0;
            }
            ctx.font = '8px Orbitron';
            ctx.fillStyle = status.cooldownRemaining > 0 && !status.active ? '#777' : '#fff';
            ctx.fillText(metadata.label, box.x + box.width / 2, box.y + 22);
        });
    }

    drawPrimaryAmmo(ctx, ammoState, x, y, now = performance.now()) {
        const reloading = ammoState.reloadRemaining > 0;
        ctx.save();
        ctx.font = 'bold 24px Orbitron, sans-serif';
        ctx.fillStyle = '#f2f2f2';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.shadowColor = '#000';
        ctx.shadowBlur = 4;
        if (reloading) ctx.globalAlpha *= 0.7 + 0.3 * Math.cos(now * 0.01);
        ctx.fillText(reloading ? 'R' : `${ammoState.ammo}/${ammoState.capacity}`, x, y);
        ctx.restore();
    }

    // Geometry only: ammunition truth and timers remain Player-owned.
    drawAmmoMeter(ctx, ammoState, centerX, bottomY, totalWidth) {
        const capacity = Math.max(0, Math.floor(ammoState.capacity || 0));
        if (capacity === 0) return;
        if (ammoState.reloadRemaining > 0) {
            ctx.font = 'bold 11px Orbitron';
            ctx.fillStyle = '#a8a8a8';
            ctx.textAlign = 'center';
            ctx.fillText(Math.max(0, ammoState.reloadRemaining).toFixed(2), centerX, bottomY);
            return;
        }

        const ammo = Math.max(0, Math.min(capacity, Math.floor(ammoState.ammo || 0)));
        const normalGap = 2;
        const gap = Math.min(normalGap, Math.max(0, (totalWidth - capacity) / Math.max(1, capacity - 1)));
        const cubeWidth = Math.max(0, (totalWidth - gap * (capacity - 1)) / capacity);
        const height = 7;
        const startX = centerX - totalWidth / 2;
        for (let index = 0; index < capacity; index++) {
            const x = startX + index * (cubeWidth + gap);
            const width = index === capacity - 1 ? startX + totalWidth - x : cubeWidth;
            ctx.fillStyle = index < ammo ? '#9a9a9a' : 'rgba(154, 154, 154, 0.16)';
            ctx.fillRect(x, bottomY - height, width, height);
            if (index >= ammo && width >= 1) {
                ctx.strokeStyle = 'rgba(154, 154, 154, 0.55)';
                ctx.lineWidth = Math.min(1, width);
                ctx.strokeRect(x, bottomY - height, width, height);
            }
        }
    }

    // Draws a single player's speed meter directly beneath their power-up capsule grid.
    // "SPEED" label and the meter bands sit on the same line so the bands are never
    // cut off by the label wrapping above them (important for the narrower split-screen columns).
    drawSpeedMeter(ctx, player, centerX, startY, maxCols = 5) {
        if (!player || player.isDead || player.isNPC || player.id > 2 || player.isEventHorizon) return;

        const slotHeight = 35;
        const gap = 8;
        const slotCount = 6; // Matches the number of primary-weapon capsule slots
        const rows = Math.ceil(slotCount / maxCols);
        const gridHeight = rows * slotHeight + (rows - 1) * gap;

        const speed = Number.isFinite(player.speed) ? player.speed : Math.hypot(player.vx || 0, player.vy || 0);
        const maximumSpeed = player.getNormalShipSpeedCap?.() || this.maxSpeed;
        const speedPercent = Math.min(speed / maximumSpeed, 1);
        const bandCount = 5 + Math.max(0, Math.floor(player.speedUpgradeCount || 0));
        const activeBands = Math.ceil(speedPercent * bandCount);

        const height = 22;
        const bandGap = 4;
        const bandWidth = 20;
        const meterWidth = bandCount * bandWidth + (bandCount - 1) * bandGap;
        const labelGap = 12;

        ctx.font = '14px Orbitron';
        const labelText = 'SPEED';
        const labelWidth = ctx.measureText(labelText).width;

        // Lay out label + meter together, centered as one unit, on a single row
        const totalWidth = labelWidth + labelGap + meterWidth;
        const rowY = startY + gridHeight + 30;
        const labelX = centerX - totalWidth / 2;
        const meterX = labelX + labelWidth + labelGap;

        ctx.fillStyle = player.color;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(labelText, labelX, rowY + height / 2);
        ctx.textBaseline = 'alphabetic';

        for (let i = 0; i < bandCount; i++) {
            ctx.fillStyle = (i < activeBands) ? player.color : '#222';
            ctx.fillRect(meterX + i * (bandWidth + bandGap), rowY, bandWidth, height);
        }
    }

    showOverlay(ctx, title, sub) {
        ctx.save();
        ctx.fillStyle = 'rgba(0, 0, 0, 0.85)';
        ctx.fillRect(0, 0, 1920, 1080);
        
        ctx.fillStyle = '#fff';
        ctx.textAlign = 'center';
        ctx.font = 'bold 80px Orbitron';
        ctx.fillText(title, 1920 / 2, 1080 / 2 - 20);
        
        ctx.font = '24px Orbitron';
        ctx.fillStyle = '#aaa';
        ctx.fillText(sub, 1920 / 2, 1080 / 2 + 40);
        
        ctx.font = '18px Orbitron';
        ctx.fillStyle = '#00ffff';
        ctx.fillText("Press ESC to Return to Menu", 1920 / 2, 1080 / 2 + 100);
        ctx.restore();
    }

    drawMinimap(ctx, players, asteroids, camera, swapUI = false, minimapContext = null) {
        const DESIGN_WIDTH = 1920;
        const DESIGN_HEIGHT = 1080;
        const WORLD_WIDTH = DESIGN_WIDTH * 9;
        const WORLD_HEIGHT = DESIGN_HEIGHT * 9;
        
        const mapWidth = 320;
        const mapHeight = mapWidth * (WORLD_HEIGHT / WORLD_WIDTH);
        const padding = 20;

        // Swapped Logic: Minimap at bottom-left if swapUI is true
        const x = swapUI ? padding : (DESIGN_WIDTH - mapWidth - padding);
        const y = DESIGN_HEIGHT - mapHeight - padding;
        const room = minimapContext?.usesRooms
            ? minimapContext.rooms?.find(candidate => candidate.id === minimapContext.owner?.roomId)
            : null;
        const usesRoom = Boolean(minimapContext?.usesRooms && room);
        const scale = mapWidth / WORLD_WIDTH;
        const topologyAreas = usesRoom ? minimapContext.rooms : [];
        const topologyBounds = usesRoom ? topologyAreas.reduce((bounds, area) => ({
            left: Math.min(bounds.left, area.bounds.left),
            right: Math.max(bounds.right, area.bounds.right),
            top: Math.min(bounds.top, area.bounds.top),
            bottom: Math.max(bounds.bottom, area.bounds.bottom)
        }), { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity }) : null;
        const topologyScale = usesRoom ? Math.min(
            mapWidth / (topologyBounds.right - topologyBounds.left),
            mapHeight / (topologyBounds.bottom - topologyBounds.top)
        ) : scale;
        const topologyOffsetX = usesRoom
            ? x + (mapWidth - (topologyBounds.right - topologyBounds.left) * topologyScale) / 2 : x;
        const topologyOffsetY = usesRoom
            ? y + (mapHeight - (topologyBounds.bottom - topologyBounds.top) * topologyScale) / 2 : y;
        const positionOnMap = entity => usesRoom
            ? {
                x: topologyOffsetX + (entity.x - topologyBounds.left) * topologyScale,
                y: topologyOffsetY + (entity.y - topologyBounds.top) * topologyScale
            }
            : { x: x + entity.x * scale, y: y + entity.y * scale };
        const mapAreaIds = new Set(topologyAreas.map(area => area.id));
        const belongsOnMap = entity => !minimapContext?.usesRooms
            || (usesRoom && mapAreaIds.has(entity.roomId)
                && entity.x >= topologyBounds.left && entity.x <= topologyBounds.right
                && entity.y >= topologyBounds.top && entity.y <= topologyBounds.bottom);

        // Background
        ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
        ctx.fillRect(x, y, mapWidth, mapHeight);
        
        // World Border
        ctx.strokeStyle = '#00ffff';
        ctx.lineWidth = 1;
        ctx.strokeRect(x, y, mapWidth, mapHeight);

        ctx.save?.();
        ctx.beginPath();
        ctx.rect?.(x, y, mapWidth, mapHeight);
        ctx.clip?.();

        // 9x9 Grid lines
        ctx.strokeStyle = '#333';
        ctx.beginPath();
        for(let i = 1; i < 9; i++) {
            // Vertical
            ctx.moveTo(x + i * (mapWidth / 9), y);
            ctx.lineTo(x + i * (mapWidth / 9), y + mapHeight);
            // Horizontal
            ctx.moveTo(x, y + i * (mapHeight / 9));
            ctx.lineTo(x + mapWidth, y + i * (mapHeight / 9));
        }
        ctx.stroke();

        // Experimental minimap geometry is projected directly from the current
        // area's authoritative wall segments; the HUD owns no duplicate layout.
        if (usesRoom) {
            ctx.strokeStyle = '#00ffff';
            ctx.lineWidth = 1;
            ctx.beginPath();
            topologyAreas.flatMap(area => area.walls).forEach(wall => {
                const start = positionOnMap(wall.start);
                const end = positionOnMap(wall.end);
                ctx.moveTo(start.x, start.y);
                ctx.lineTo(end.x, end.y);
            });
            ctx.stroke();
        }

        // Asteroids
        ctx.fillStyle = '#444';
        asteroids.forEach(a => {
            if (!belongsOnMap(a)) return;
            const point = positionOnMap(a);
            ctx.beginPath();
            ctx.arc(point.x, point.y, Math.max(1, a.radius * (usesRoom ? topologyScale : scale)), 0, Math.PI * 2);
            ctx.fill();
        });

        // Experimental hazards use their authoritative room assignment just like
        // other room-local minimap markers.
        if (usesRoom) {
            ctx.fillStyle = '#888';
            (minimapContext.hazards || []).forEach(hazard => {
                if (hazard.isDestroyed || !belongsOnMap(hazard)) return;
                const point = positionOnMap(hazard);
                ctx.beginPath();
                ctx.arc(point.x, point.y, 2, 0, Math.PI * 2);
                ctx.fill();
            });
        }

        // Players
        players.forEach(p => {
            if (p.isDead || p.isEliminated) return;
            if (p.entityType === SPRAAK_ENTITY_TYPE) return;
            if (!belongsOnMap(p)) return;
            const point = positionOnMap(p);
            ctx.fillStyle = p.isExperimentalFleeingNPC
                ? '#ffffff'
                : (p.color || (p.id === 1 ? '#00ffff' : '#ff00ff'));
            if (p.id > 2 && !p.isNPC && !p.color) ctx.fillStyle = '#ffffff'; // Fallback for remote
            
            ctx.beginPath();
            ctx.arc(point.x, point.y, 4, 0, Math.PI * 2);
            ctx.fill();
            
            // Highlight P1 dot slightly
            if (p.id === 1) {
                ctx.strokeStyle = '#fff';
                ctx.lineWidth = 1;
                ctx.stroke();
            }
        });
        ctx.restore?.();
    }
}
