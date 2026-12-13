export const STICK_DEADZONE = 0.15;
export const LT_ACQUIRE_THRESHOLD = 0.65;
export const LT_RELEASE_THRESHOLD = 0.25;
const STICK_AIM_ACTIVITY = 0.05;
const STICK_AIM_NEUTRAL = 0.10;
const WORLD_MAP_BUTTON = 13; // Standard gamepad D-pad Down

export const KEYBOARD_PILOT_ACTIONS = Object.freeze({
    KeyE: 'missile', KeyR: 'reload', Space: 'ability:Space', KeyQ: 'ability:KeyQ',
    Digit2: 'ability:Digit2', Digit3: 'ability:Digit3', Digit4: 'ability:Digit4'
});

const controllerActions = [
    [2, 'missile'], [4, 'ability:KeyQ'], [1, 'ability:Space'],
    [12, 'ability:Digit2'], [14, 'ability:Digit3'], [15, 'ability:Digit4']
];

function readAxes(axes, start) {
    const x = Number.isFinite(axes?.[start]) ? axes[start] : 0;
    const y = Number.isFinite(axes?.[start + 1]) ? axes[start + 1] : 0;
    return [x, y];
}

function isOutsideDeadzone([x, y]) {
    return Math.abs(x) > STICK_DEADZONE || Math.abs(y) > STICK_DEADZONE;
}

export function getLockTrigger(gamepad) {
    const button = gamepad?.buttons?.[6];
    if (Number.isFinite(button?.value) && (button.value > 0 || !button.pressed)) return button.value;
    return button?.pressed ? 1 : 0;
}

function gamepadId(pad) {
    return pad ? `${pad.index}:${pad.id}` : undefined;
}

// Transient browser input for one pilot. Game still decides when and how to
// dispatch intent, and Player owns gameplay state and movement.
export function createPilotInput() {
    const keyboardAndPointerActions = new Set();
    const gamepadActions = new Set();
    let mousePoint;
    let aimSource = 'mouse';
    let lastDeliberateStick;
    let padId;
    let buttons = [];
    let blockedButtons = [];
    let primeButtons = false;
    let blockLeft = false;
    let blockRight = false;
    let blockTrigger = false;

    function blockController() {
        gamepadActions.clear();
        buttons = [];
        blockedButtons = [];
        primeButtons = true;
        lastDeliberateStick = undefined;
        blockLeft = blockRight = blockTrigger = true;
        if (aimSource === 'controller') aimSource = 'mouse';
    }

    return {
        moveMouse(x, y) {
            if (mousePoint?.x === x && mousePoint.y === y) return false;
            mousePoint = { x, y };
            aimSource = 'mouse';
            return true;
        },
        queue(action) {
            keyboardAndPointerActions.add(action);
        },
        takeActions() {
            const actions = [...new Set([...keyboardAndPointerActions, ...gamepadActions])];
            keyboardAndPointerActions.clear();
            gamepadActions.clear();
            return actions;
        },
        reset() {
            keyboardAndPointerActions.clear();
            aimSource = 'mouse';
            blockController();
        },
        disconnect(pad) {
            if (!pad || padId !== gamepadId(pad)) return false;
            padId = undefined;
            blockController();
            return true;
        },
        sample({ keys, mouseFire, pad, enabled = true, mouseAim = null, touch } = {}) {
            const nextPadId = gamepadId(pad);
            const controllerChanged = padId !== nextPadId;
            const controllerLost = controllerChanged && padId !== undefined;
            if (controllerLost) blockController();
            padId = nextPadId;

            const nextButtons = Array.from(pad?.buttons || [], button => Boolean(button.pressed));
            blockedButtons = nextButtons.map((held, index) => held
                && (!enabled || (blockedButtons[index] ?? primeButtons)));
            if (pad) primeButtons = false;
            const pressed = index => nextButtons[index] && !blockedButtons[index];
            const worldMapPressed = enabled && pressed(WORLD_MAP_BUTTON) && !buttons[WORLD_MAP_BUTTON];
            for (const [index, action] of controllerActions) {
                if (enabled && pressed(index) && !buttons[index]) gamepadActions.add(action);
            }
            buttons = nextButtons;

            const leftAxes = readAxes(pad?.axes, 0);
            const rightAxes = readAxes(pad?.axes, 2);
            const left = isOutsideDeadzone(leftAxes) ? leftAxes : null;
            const right = isOutsideDeadzone(rightAxes) ? rightAxes : null;
            const directionalStick = Math.hypot(...rightAxes) > STICK_DEADZONE;
            const rawTrigger = getLockTrigger(pad);
            if (pad) {
                blockLeft = Boolean(left && (!enabled || blockLeft));
                blockRight = directionalStick && (!enabled || blockRight);
                blockTrigger = rawTrigger > LT_RELEASE_THRESHOLD && (!enabled || blockTrigger);
            }
            const activeRight = blockRight ? null : right;
            const stickAim = activeRight ? Math.atan2(activeRight[1], activeRight[0]) : null;
            if (Math.max(Math.abs(rightAxes[0]), Math.abs(rightAxes[1])) <= STICK_AIM_NEUTRAL) {
                lastDeliberateStick = undefined;
            }
            if (activeRight && enabled && (!lastDeliberateStick || Math.hypot(
                activeRight[0] - lastDeliberateStick[0], activeRight[1] - lastDeliberateStick[1]
            ) >= STICK_AIM_ACTIVITY)) {
                // A newly observed stick change comes after mouse events collected since the last poll.
                aimSource = 'controller';
                lastDeliberateStick = activeRight;
            }

            const hasKey = code => Boolean(keys?.has ? keys.has(code) : keys?.[code]);
            const keyboardMovement = ['KeyW', 'KeyA', 'KeyS', 'KeyD'].some(hasKey);
            let [strafe, forward] = keyboardMovement
                ? [Number(hasKey('KeyD')) - Number(hasKey('KeyA')), Number(hasKey('KeyS')) - Number(hasKey('KeyW'))]
                : (blockLeft ? null : left) || [0, 0];
            const cancelBrake = enabled && keyboardMovement && Boolean(strafe || forward);
            if (touch?.movementActive) [strafe, forward] = [touch.moveX, touch.moveY];
            const touchAim = touch?.aimActive && (touch.aimX || touch.aimY)
                ? Math.atan2(touch.aimY, touch.aimX) : null;

            return {
                strafe: enabled ? strafe : 0,
                forward: enabled ? forward : 0,
                aim: enabled ? (aimSource === 'mouse' ? mouseAim : stickAim) : null,
                aimSource,
                touchAim: enabled ? touchAim : null,
                cancelBrake,
                touch: enabled && Boolean(touch?.movementActive),
                fire: enabled && Boolean(mouseFire || touch?.fireHeld || pressed(7)),
                worldMapPressed: Boolean(worldMapPressed),
                magnet: enabled && Boolean(hasKey('Tab') || pressed(5)),
                hook: enabled && Boolean(hasKey('Digit1') || pressed(3)),
                controller: Boolean(pad),
                controllerAim: enabled && !blockRight && directionalStick
                    ? Math.atan2(rightAxes[1], rightAxes[0]) : null,
                trigger: enabled && !blockTrigger ? rawTrigger : 0,
                controllerChanged,
                controllerLost
            };
        }
    };
}
