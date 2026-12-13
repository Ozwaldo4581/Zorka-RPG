export const VERSION = 10;
export const SNAPSHOT_INTERVAL_MS = 1000 / 30;
export const INPUT_TIMEOUT_MS = 350;
export const RECONNECT_MS = 30_000;

const INPUT_ACTIONS = ['fire-press', 'reload', 'missile', 'lock', 'unlock', 'lt-press', 'lt-release',
    'controller-lost', 'reset'];

function isAngle(value) {
    return Number.isFinite(value) && Math.abs(value) <= Math.PI;
}

function isLockDistance(value) {
    return Number.isFinite(value) && value >= 0 && value <= 4096;
}

export function isShopAction(action) {
    return /^(weapon|select|utility|modify):[A-Za-z0-9 '/]{1,25}$/.test(action);
}

function validLockRequest(action, angle, controller) {
    if (action === 'lock') return isAngle(angle);
    if (action === 'lt-press') return controller && (angle === null || isAngle(angle));
    return angle === undefined;
}

export function validInput(message) {
    return Number.isSafeInteger(message.seq) && message.seq >= 0
        && Number.isFinite(message.forward) && Math.abs(message.forward) <= 1
        && Number.isFinite(message.strafe) && Math.abs(message.strafe) <= 1
        && Number.isFinite(message.trigger) && message.trigger >= 0 && message.trigger <= 1
        && typeof message.controller === 'boolean' && typeof message.touch === 'boolean'
        && typeof message.cancelBrake === 'boolean' && typeof message.hook === 'boolean'
        && (message.shopOpen === undefined || typeof message.shopOpen === 'boolean')
        && (message.aim === null || isAngle(message.aim))
        && (message.controllerAim === null || isAngle(message.controllerAim))
        && (message.mouseLock === null || (isAngle(message.mouseLock?.aim)
            && isLockDistance(message.mouseLock.distance)))
        && validLockRequest(message.action, message.lockAim, message.controller)
        && isLockDistance(message.distance)
        && ['RELATIVE', 'ABSOLUTE'].includes(message.axes)
        && (message.action === undefined || (typeof message.action === 'string' && (INPUT_ACTIONS.includes(message.action)
            || /^ability:(Space|KeyQ|Digit[234])$/.test(message.action)
            || isShopAction(message.action))))
        && typeof message.fire === 'boolean'
        && typeof message.magnet === 'boolean';
}
