import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { Game } from '../game.js';

const gameSource = readFileSync(new URL('../game.js', import.meta.url), 'utf8');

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
        constructor(selector) { this.selector = selector; }
        closest(selectors) { return selectors.split(', ').includes(this.selector) ? this : null; }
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
        assert.equal(dispatch('contextmenu', browserDocument), true);
        for (const selector of [
            'input', 'textarea', 'select', '[contenteditable]:not([contenteditable="false"])',
            '[role="textbox"]', '[data-allow-browser-context-menu]'
        ]) {
            const element = new BrowserElement(selector);
            assert.equal(dispatch('contextmenu', element), false, selector);
            assert.equal(dispatch('dragstart', element), true, selector);
        }
        assert.equal(dispatch('dragstart', new BrowserElement('img')), true);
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
