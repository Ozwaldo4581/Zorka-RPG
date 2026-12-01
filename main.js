import { Game } from './game.js';

// Suppress native browser gestures without consuming the game's input events.
const browserContextMenuSelector = [
    'input',
    'textarea',
    'select',
    '[contenteditable]:not([contenteditable="false"])',
    '[role="textbox"]',
    '[data-allow-browser-context-menu]'
].join(', ');

document.addEventListener('contextmenu', event => {
    const target = event.target;
    if (target instanceof Element && target.closest(browserContextMenuSelector)) return;
    event.preventDefault();
}, { capture: true });

document.addEventListener('dragstart', event => event.preventDefault(), { capture: true });

// Aggressive suppression for extension-related noise in the console
const SILENCED_PATTERNS = ['MetaMask', 'inpage.js', 'chrome-extension'];

const originalWarn = console.warn;
console.warn = (...args) => {
    const msg = args.join(' ');
    if (SILENCED_PATTERNS.some(p => msg.includes(p))) return;
    originalWarn(...args);
};

const originalError = console.error;
console.error = (...args) => {
    const msg = args.join(' ');
    if (SILENCED_PATTERNS.some(p => msg.includes(p))) return;
    originalError(...args);
};

window.addEventListener('error', (event) => {
    if (event.message && SILENCED_PATTERNS.some(p => event.message.includes(p))) {
        event.stopImmediatePropagation();
    }
}, true);

window.addEventListener('unhandledrejection', (event) => {
    if (event.reason && event.reason.message && SILENCED_PATTERNS.some(p => event.reason.message.includes(p))) {
        event.stopImmediatePropagation();
    }
}, true);

window.addEventListener('load', () => {
    const game = new Game('game-container');
    game.start();

    // Progress logging
    if (window.ProgressLogger) {
        window.ProgressLogger.logProgress('game_started');
    }
});
