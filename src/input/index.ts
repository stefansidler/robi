/**
 * Input layer: keyboard + pointer (mouse / touch / pen) + gamepad -> the sim's Intent, plus a beep
 * signal. Framework free, no three.js, and nothing touches `window` / `document` at import time.
 *
 *   const input = createInput({ target: canvas, screenToGround, robotPosition, onBeep });
 *   // every rendered frame:
 *   world.setIntent(input.poll());
 */
import type { Intent } from '../sim/types';
import { createGamepadSource, type GamepadReader } from './gamepad';
import { applyHygiene } from './hygiene';
import { attachKeyboard } from './keyboard';
import { createListenerBag } from './listeners';
import { clearIntent, newIntent, SourceArbiter } from './mapping';
import { attachPointer } from './pointer';
import { INPUT_TUNING } from './tuning';
import type { InputContext, InputController, InputDeps, JoystickView, SteerStyle } from './types';

export type { DirectionKeys } from './mapping';
export {
  isPoke,
  joystickRadius,
  joystickToIntent,
  keysToIntent,
  pointerToIntent,
  SourceArbiter,
  stickToIntent,
} from './mapping';
export { INPUT_TUNING } from './tuning';
export type { InputController, InputDeps, JoystickView, SteerStyle } from './types';

const KEYBOARD = 0;
const POINTER = 1;
const GAMEPAD = 2;

function defaultGamepadReader(win: Window): GamepadReader | null {
  const nav = win.navigator as Navigator | undefined;
  // Absent on insecure origins (http over the LAN) and in some embedded browsers.
  if (!nav || typeof nav.getGamepads !== 'function') return null;
  return () => nav.getGamepads();
}

export function createInput(deps: InputDeps): InputController {
  const { target } = deps;
  const doc = target.ownerDocument;
  const win = doc.defaultView;
  if (!win) throw new Error('createInput: target is not attached to a window');

  const clock = deps.now ?? (() => performance.now());
  let enabled = true;
  let disposed = false;
  let lastBeepAt = -Infinity;
  let gestured = false;

  const ctx: InputContext = {
    get enabled() {
      return enabled;
    },
    now: clock,
    beep() {
      const t = clock();
      if (t - lastBeepAt < INPUT_TUNING.beepCooldownMs) return;
      lastBeepAt = t;
      deps.onBeep();
    },
    gesture() {
      if (gestured) return;
      gestured = true;
      deps.onFirstGesture?.();
    },
  };

  const bag = createListenerBag();
  const joystick: JoystickView = {
    active: false,
    anchorX: 0,
    anchorY: 0,
    knobX: 0,
    knobY: 0,
    radius: 0,
  };

  applyHygiene(target, doc, clock, bag);
  const keyboard = attachKeyboard(win, ctx, bag);
  const pointer = attachPointer(deps, win, ctx, bag, joystick);
  const gamepadReader = deps.getGamepads ?? defaultGamepadReader(win);
  const gamepad = createGamepadSource(gamepadReader, ctx);
  gamepad.prime();

  const arbiter = new SourceArbiter(3);
  const keyboardIntent = newIntent();
  const pointerIntent = newIntent();
  const gamepadIntent = newIntent();
  const result = newIntent();
  let latchedSource = -1,
    anchorX = 0,
    anchorZ = 0,
    yaw = 0;

  const releaseAll = (): void => {
    keyboard.release();
    pointer.release();
    arbiter.reset();
    latchedSource = -1;
  };

  // Nothing may stay pressed when the page loses focus or disappears.
  bag.on(win, 'blur', releaseAll);
  bag.on(doc, 'visibilitychange', () => {
    if (doc.visibilityState === 'hidden') releaseAll();
  });

  const readDirection = (from: Intent, source: number): Intent => {
    const cameraYaw = deps.steeringYaw?.();
    if (cameraYaw == null || (source === POINTER && !joystick.active)) {
      // A follow-finger ray already picked a point in world space.
      latchedSource = -1;
      result.dirX = from.dirX;
      result.dirZ = from.dirZ;
    } else {
      // Keep a held direction steady while the chase camera swings behind the turning robot.
      // Reorient on a new press or a deliberate change of stick direction, not on analog jitter.
      if (source !== latchedSource || from.dirX * anchorX + from.dirZ * anchorZ < 0.985) {
        yaw = cameraYaw;
        anchorX = from.dirX;
        anchorZ = from.dirZ;
        latchedSource = source;
      }
      const c = Math.cos(yaw),
        s = Math.sin(yaw);
      result.dirX = from.dirX * c + from.dirZ * s;
      result.dirZ = from.dirZ * c - from.dirX * s;
    }
    result.magnitude = from.magnitude;
    return result;
  };

  return {
    joystick,

    poll() {
      if (disposed || !enabled) return clearIntent(result);
      keyboard.read(keyboardIntent);
      pointer.read(pointerIntent);
      gamepad.read(gamepadIntent);
      arbiter.update(KEYBOARD, keyboardIntent.magnitude > 0);
      arbiter.update(POINTER, pointerIntent.magnitude > 0);
      arbiter.update(GAMEPAD, gamepadIntent.magnitude > 0);
      switch (arbiter.winner()) {
        case KEYBOARD:
          return readDirection(keyboardIntent, KEYBOARD);
        case POINTER:
          return readDirection(pointerIntent, POINTER);
        case GAMEPAD:
          return readDirection(gamepadIntent, GAMEPAD);
        default:
          latchedSource = -1;
          return clearIntent(result);
      }
    },

    setStyle(style: SteerStyle) {
      pointer.setStyle(style);
    },

    setEnabled(next: boolean) {
      if (disposed || next === enabled) return;
      enabled = next;
      if (enabled) gamepad.prime();
      else releaseAll();
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      releaseAll();
      bag.dispose();
    },
  };
}
