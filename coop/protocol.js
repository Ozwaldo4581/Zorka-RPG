export const VERSION = 5;
export const SNAPSHOT_INTERVAL_MS = 1000 / 30;
export const INPUT_TIMEOUT_MS = 350;
export const RECONNECT_MS = 30_000;

export function validInput(message) {
    return Number.isSafeInteger(message.seq) && message.seq >= 0
        && Number.isFinite(message.forward) && Math.abs(message.forward) <= 1
        && Number.isFinite(message.strafe) && Math.abs(message.strafe) <= 1
        && Number.isFinite(message.trigger) && message.trigger >= 0 && message.trigger <= 1
        && typeof message.controller === 'boolean' && typeof message.touch === 'boolean'
        && typeof message.hook === 'boolean'
        && (message.shopOpen === undefined || typeof message.shopOpen === 'boolean')
        && Number.isFinite(message.aim) && Math.abs(message.aim) <= Math.PI
        && Number.isFinite(message.distance) && message.distance >= 0 && message.distance <= 4096
        && ['RELATIVE', 'ABSOLUTE'].includes(message.axes)
        && (message.action === undefined || (typeof message.action === 'string' && (['fire-press', 'reload', 'missile', 'lock', 'unlock'].includes(message.action)
            || /^ability:(Space|KeyQ|Digit[234])$/.test(message.action)
            || /^(weapon|select|utility|modify):[A-Za-z0-9 '/]{1,25}$/.test(message.action))))
        && typeof message.fire === 'boolean'
        && typeof message.magnet === 'boolean';
}
