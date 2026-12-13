import test from 'node:test';
import assert from 'node:assert/strict';

import { Game, GAME_MODE, normalizeTouchJoystick } from '../game.js';
import { bindCoopFlightInput } from '../coop/client.js';
import { Player } from '../entities/player.js';

function mockBrowser(t) {
    const handlers = new Map();
    const element = {
        addEventListener() {}, querySelectorAll: () => [], classList: { add() {}, remove() {} }
    };
    globalThis.window = { addEventListener: (type, handler) => handlers.set(type, handler) };
    globalThis.document = {
        addEventListener() {}, getElementById: () => element, querySelectorAll: () => [],
        hasFocus: () => true
    };
    t.after(() => {
        delete globalThis.window;
        delete globalThis.document;
    });

    const createGame = () => {
        const game = new Game('unused', { headless: true });
        game.gameState = GAME_MODE.EXPERIMENTAL;
        game.audio = { unlock() {}, startBGM() {}, setGameplayMusicMix() {} };
        game.canvas = { ...element };
        game.worldMapCanvas = { hidden: true };
        game.players.push(new Player(500, 500));
        game.getGamepads = () => game.pad ? [game.pad] : [];
        game.bindEvents();
        return game;
    };

    function press(code, event = {}) {
        let prevented = false;
        handlers.get('keydown')({ code, ...event, preventDefault() { prevented = true; } });
        return prevented;
    }

    return { createGame, press };
}

function standardPad(...pressed) {
    return {
        index: 0, id: 'Test pad', axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 17 }, (_, index) => ({ pressed: pressed.includes(index) }))
    };
}

test('M and D-pad Down alternate on press edges through shared pilot input', t => {
    const { createGame, press } = mockBrowser(t);
    const game = createGame();
    const map = game.worldMapCanvas;
    game.updateAdventurePilot = () => {};
    const poll = (...buttons) => game.updateSoloAdventurePilot(game.players[0], 0, {}, standardPad(...buttons));

    assert.equal(map.hidden, true);
    assert.equal(press('KeyM'), true);
    assert.equal(map.hidden, false);
    assert.equal(press('KeyM', { repeat: true }), false);
    assert.equal(map.hidden, false);

    poll(12, 14, 15);
    assert.equal(map.hidden, false);
    poll(13);
    assert.equal(map.hidden, true);
    poll(13);
    assert.equal(map.hidden, true);
    poll();
    poll(13);
    assert.equal(map.hidden, false);
    assert.equal(press('KeyM'), true);
    assert.equal(map.hidden, true);

    game.isPauseMenuOpen = true;
    poll();
    poll(13);
    assert.equal(press('KeyM'), false);
    game.isPauseMenuOpen = false;
    poll(13);
    assert.equal(map.hidden, true, 'a menu press stays consumed until release');
    assert.equal(press('KeyM', { target: { isContentEditable: true } }), false);
    assert.equal(press('KeyM', { metaKey: true }), false);
    assert.equal(press('KeyM'), true);
    game.returnToMenu();
    assert.equal(map.hidden, true);
    assert.equal(press('KeyM'), false);
});

test('solo movement, aim lock, primary fire and held utility persist through map toggles', t => {
    const { createGame, press } = mockBrowser(t);
    const game = createGame();
    game.initializeExperimentalRooms();
    const player = game.players[0];
    player.roomId = game.experimentalRooms[0].id;
    game.indexExperimentalEntity('players', player);
    const target = game.spawnAsteroid('small', 850, 600, player.roomId);
    player.beginAimLock(target, 'mouse');
    player.spawnImmunityTimer = 0;
    Object.assign(game.mouse, { clicked: true, m2Held: true });
    press('KeyW');
    press('Tab');

    press('KeyM');
    game.update(0.05);
    assert.equal(game.worldMapCanvas.hidden, false);
    assert.equal(game.canAcceptGameplayInput(), true);
    assert.equal(player.lockedAimTarget, target);
    assert.equal(player.scrapMagnetActive, true);
    assert.ok(player.y < 500);
    assert.ok(Math.abs(player.rotation - Math.atan2(target.y - player.y, target.x - player.x) - Math.PI / 2) < 1e-6);
    assert.ok(game.projectiles.some(projectile => projectile.owner === player));

    press('KeyM');
    game.update(0.05);
    assert.equal(game.worldMapCanvas.hidden, true);
    assert.equal(player.lockedAimTarget, target);
    assert.equal(player.scrapMagnetActive, true);
    assert.equal(game.mouse.clicked, true);
});

test('co-op overlay visibility follows each focused client independently', t => {
    const { createGame, press } = mockBrowser(t);
    const first = createGame();
    const second = createGame();
    first.coopViewActive = second.coopViewActive = true;
    const packets = [];
    const flight = bindCoopFlightInput(second, normalizeTouchJoystick, {
        ready: () => true, writable: () => true, send: packet => packets.push(packet)
    }, () => {});
    const poll = (...buttons) => {
        second.pad = standardPad(...buttons);
        flight.poll();
    };

    document.activeElement = first.canvas;
    assert.equal(first.toggleWorldMap(), true);
    poll(13);
    assert.equal(first.worldMapCanvas.hidden, false);
    assert.equal(second.worldMapCanvas.hidden, true);

    document.activeElement = second.canvas;
    assert.equal(press('KeyM'), true);
    assert.equal(packets.length, 1, 'M sends no gameplay input');
    poll(13);
    assert.equal(second.worldMapCanvas.hidden, false);
    poll();
    poll(13);
    assert.equal(second.worldMapCanvas.hidden, true);
    assert.equal(first.worldMapCanvas.hidden, false);
    assert.equal(packets.length, 4, 'D-pad Down only accompanies the regular flight poll');
    assert.ok(packets.every(packet => !Object.hasOwn(packet, 'worldMapPressed') && !packet.action));
});
