import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { Game } from '../game.js';

const gameSource = readFileSync(new URL('../game.js', import.meta.url), 'utf8');

test('Options exposes movement axes without an exclusive device control', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    assert.match(html, /<h2>MOVEMENT AXES<\/h2>/);
    assert.match(html, /aria-label="Movement axes"/);
    assert.doesNotMatch(html, /ENABLE GAMEPAD|main-gamepad-enabled|p1-(?:keyboard|gamepad)-btn/);
});

test('gamepad polling handles missing or denied browser support and skips the headless host', t => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    t.after(() => {
        if (descriptor) Object.defineProperty(globalThis, 'navigator', descriptor);
        else delete globalThis.navigator;
    });
    const browser = {};
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: browser });
    const getGamepads = Game.prototype.getGamepads;
    assert.deepEqual(getGamepads.call({}), []);
    browser.getGamepads = () => { throw new DOMException('Not permitted', 'SecurityError'); };
    assert.deepEqual(getGamepads.call({}), []);
    const firstPad = { index: 1 };
    browser.getGamepads = () => [null, firstPad, { index: 2, connected: false }];
    assert.deepEqual(getGamepads.call({}), [firstPad]);
    browser.getGamepads = () => assert.fail('headless mode does not poll browser input');
    assert.deepEqual(getGamepads.call({ headless: true }), []);
});

test('controller shop and pause buttons require release after reconnect', () => {
    const game = { menuControllerButtons: new Map() };
    const pad = { id: 'Xbox', index: 0, buttons: Array.from({ length: 10 }, () => ({ pressed: false })) };
    const press = (button, source = pad) => Game.prototype.readControllerMenuPress.call(game, source, button);
    for (const button of [0, 9]) {
        assert.equal(press(button), false);
        pad.buttons[button].pressed = true;
        assert.equal(press(button), true);
        assert.equal(press(button, null), false);
        assert.equal(press(button), false);
        pad.buttons[button].pressed = false;
        assert.equal(press(button), false);
        pad.buttons[button].pressed = true;
        assert.equal(press(button), true);
    }
});

test('active asset loading has no dependency on removed Adventure constants', async () => {
    const loaded = [];
    const game = {
        loadImage: async source => {
            loaded.push(source);
            return source;
        }
    };

    await Game.prototype.loadAssets.call(game);

    assert.equal(game.assets.ship, 'assets/ShipSketch_256x256.png');
    assert.ok(loaded.includes('assets/space_background.webp'));
    assert.equal(game.assets.bbgScenery, 'assets/BSG5.png');
});

test('cleanup clears the BBG deadline before the next world initializes', () => {
    const game = {
        camera: null,
        sector9BBGEncounter: { respawnAt: 300_000 },
        players: [],
        asteroids: [],
        hazards: [],
        projectiles: []
    };

    assert.doesNotThrow(() => Game.prototype.clearExperimentalState.call(game));
    assert.equal(game.sector9BBGEncounter, null);
});

test('Adventure profile controls remain wired to Game-owned menu actions', () => {
    const listenerSource = (elementId, eventName) => {
        const start = gameSource.indexOf(
            `document.getElementById('${elementId}').addEventListener('${eventName}'`
        );
        assert.notEqual(start, -1, `${elementId} should register a ${eventName} listener`);
        const end = gameSource.indexOf('\n        });', start);
        assert.notEqual(end, -1, `${elementId} listener should be complete`);
        return gameSource.slice(start, end);
    };
    const bindingExpectations = [
        ['btn-experimental-start', 'showExperimentalProfileSelection'],
        ['btn-experimental-profile-play', 'playSelectedExperimentalProfile'],
        ['btn-experimental-profile-create', 'createSelectedExperimentalProfile'],
        ['btn-profile-delete-confirm', 'deleteSelectedExperimentalProfile']
    ];

    for (const [elementId, method] of bindingExpectations) {
        assert.match(listenerSource(elementId, 'click'), new RegExp(`this\\.${method}\\(`));
    }
    const enterListener = listenerSource('experimental-profile-name', 'keydown');
    assert.match(enterListener, /event\.key !== 'Enter'/);
    assert.match(enterListener, /event\.preventDefault\(\)/);
    assert.match(enterListener, /this\.createSelectedExperimentalProfile\(\)/);

    const backListener = listenerSource('btn-experimental-profile-back', 'click');
    assert.match(backListener, /getElementById\('main-menu'\)\.classList\.remove\('hidden'\)/);
    assert.match(backListener, /this\.menuIndex = 0/);
    assert.match(backListener, /this\.lastActiveMenuId = 'main-menu'/);
});

test('browser startup protects game surfaces and preserves native editor context menus', async () => {
    const documentDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'document');
    const windowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const elementDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'Element');
    const { warn, error } = console;
    const browserDocument = new EventTarget();
    const registrations = [];
    const addEventListener = browserDocument.addEventListener.bind(browserDocument);
    browserDocument.addEventListener = (type, listener, options) => {
        registrations.push([type, options.capture]);
        addEventListener(type, listener, options);
    };
    class BrowserElement {
        constructor(...ancestry) { this.ancestry = ancestry; }
        closest(selectors) { return selectors.split(', ').some(selector => this.ancestry.includes(selector)) ? this : null; }
    }
    Object.assign(globalThis, { document: browserDocument, window: new EventTarget(), Element: BrowserElement });
    try {
        await import('../main.js');
        assert.deepEqual(registrations, [['contextmenu', true], ['dragstart', true]]);
        const dispatch = (type, target) => {
            const event = new Event(type, { cancelable: true });
            Object.defineProperty(event, 'target', { value: target });
            browserDocument.dispatchEvent(event);
            return event.defaultPrevented;
        };

        assert.equal(dispatch('contextmenu', new BrowserElement('canvas')), true);
        assert.equal(dispatch('contextmenu', browserDocument), false);
        for (const selector of [
            'input', 'textarea', 'select', '[contenteditable]:not([contenteditable="false"])',
            '[role="textbox"]', '[data-allow-browser-context-menu]'
        ]) {
            const element = new BrowserElement(selector, '#menu-overlay');
            assert.equal(dispatch('contextmenu', element), false, selector);
            assert.equal(dispatch('dragstart', element), false, selector);
        }
        assert.equal(dispatch('dragstart', new BrowserElement('img', '#menu-overlay')), true);
        assert.equal(dispatch('dragstart', new BrowserElement('img')), false);
    } finally {
        Object.assign(console, { warn, error });
        for (const [name, descriptor] of [
            ['document', documentDescriptor], ['window', windowDescriptor], ['Element', elementDescriptor]
        ]) {
            if (descriptor) Object.defineProperty(globalThis, name, descriptor);
            else delete globalThis[name];
        }
    }
});
