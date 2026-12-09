import type { Intent } from '../sim/types';
import { clearIntent, keysToIntent, newIntent, stickToIntent, type DirectionKeys } from './mapping';
import { INPUT_TUNING } from './tuning';
import type { InputContext } from './types';

/** Standard gamepad mapping: A / bottom face button, and the d-pad as four buttons. */
const BUTTON_A = 0;
const DPAD_UP = 12;
const DPAD_DOWN = 13;
const DPAD_LEFT = 14;
const DPAD_RIGHT = 15;

export type GamepadReader = () => ArrayLike<Gamepad | null>;

export interface GamepadSource {
  /** Polls the pads: fires beeps / the first gesture on button edges, writes the steering intent. */
  read(out: Intent): Intent;
  /** Takes the current button state as "already down" so nothing fires for buttons held right now. */
  prime(): void;
}

function isDown(button: GamepadButton | undefined): boolean {
  return (
    button !== undefined && (button.pressed || button.value > INPUT_TUNING.gamepad.buttonThreshold)
  );
}

/** `read` is null when the browser has no Gamepad API (or it is blocked): the source is then inert. */
export function createGamepadSource(read: GamepadReader | null, ctx: InputContext): GamepadSource {
  const wasAnyDown: boolean[] = [];
  const wasADown: boolean[] = [];
  const dpad: DirectionKeys = { up: false, down: false, left: false, right: false };
  const candidate = newIntent();
  const scratch = newIntent();

  let failed = false;
  let retryAt = 0;

  const pads = (): ArrayLike<Gamepad | null> | null => {
    if (!read || (failed && ctx.now() < retryAt)) return null;
    try {
      failed = false;
      return read();
    } catch {
      // getGamepads throws when a permissions policy blocks it (e.g. a cross-origin iframe).
      // Back off instead of throwing every frame.
      failed = true;
      retryAt = ctx.now() + INPUT_TUNING.gamepad.retryAfterErrorMs;
      return null;
    }
  };

  const scan = (out: Intent, fire: boolean): Intent => {
    clearIntent(out);
    const list = pads();
    if (!list) return out;
    for (let i = 0; i < list.length; i++) {
      const pad = list[i];
      if (!pad || !pad.connected || pad.mapping !== 'standard') {
        // Unmapped devices (or a pad that just vanished) must not steer; forget their buttons.
        wasAnyDown[i] = false;
        wasADown[i] = false;
        continue;
      }
      const buttons = pad.buttons;
      let anyDown = false;
      for (let b = 0; b < buttons.length && !anyDown; b++) anyDown = isDown(buttons[b]);
      const aDown = isDown(buttons[BUTTON_A]);
      const gestureEdge = anyDown && !wasAnyDown[i];
      const beepEdge = aDown && !wasADown[i];
      wasAnyDown[i] = anyDown;
      wasADown[i] = aDown;

      dpad.up = isDown(buttons[DPAD_UP]);
      dpad.down = isDown(buttons[DPAD_DOWN]);
      dpad.left = isDown(buttons[DPAD_LEFT]);
      dpad.right = isDown(buttons[DPAD_RIGHT]);
      if (dpad.up || dpad.down || dpad.left || dpad.right) {
        keysToIntent(dpad, candidate);
      } else {
        stickToIntent(pad.axes[0] ?? 0, pad.axes[1] ?? 0, candidate);
      }
      // With several pads the one pushed hardest steers.
      if (candidate.magnitude > out.magnitude) {
        out.dirX = candidate.dirX;
        out.dirZ = candidate.dirZ;
        out.magnitude = candidate.magnitude;
      }

      if (fire) {
        if (gestureEdge) ctx.gesture();
        if (beepEdge) ctx.beep();
      }
    }
    return out;
  };

  return {
    read: (out) => scan(out, true),
    prime: () => void scan(scratch, false),
  };
}
