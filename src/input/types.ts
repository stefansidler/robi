/** Public contract of the input layer. The factory is `createInput` in ./index.ts. */
import type { Intent, V2 } from '../sim/types';

/** 'follow': the robot drives toward the finger. 'joystick': the touch point is a virtual stick anchor. */
export type SteerStyle = 'follow' | 'joystick';

export interface InputDeps {
  /** Element that receives pointer events (the game canvas). It is hardened against scroll/zoom/selection. */
  target: HTMLElement;
  /** World ground point under a client position, or null (sky, outside the level, camera not ready). */
  screenToGround(clientX: number, clientY: number): V2 | null;
  /** Yaw of the rendered chase camera, or null in the fixed-yaw overhead view. */
  steeringYaw?(): number | null;
  /** Current robot world position. */
  robotPosition(): V2;
  /** Robot collision radius in world units. Default 0.5. */
  robotRadius?(): number;
  /** Space / Enter / gamepad A / poking the robot. Rate limited. */
  onBeep(): void;
  /**
   * Fires once, on the first user gesture that browsers count as activation: a mouse pointerdown,
   * a touch/pen pointerup (touch pointerdown does NOT unlock audio in Chrome or iOS Safari), a keydown
   * (not Escape) or a gamepad button press. Use it for audio unlock, wake lock, fullscreen.
   */
  onFirstGesture?(): void;
  /** Injectable for tests. Default: navigator.getGamepads (absent or blocked = no gamepad). */
  getGamepads?(): ArrayLike<Gamepad | null>;
  /** Injectable clock in ms. Default: performance.now. */
  now?(): number;
}

/** Joystick state in client pixels, so the UI can draw it. The same object is updated in place. */
export interface JoystickView {
  /** True while a touch is steering with the joystick style. */
  active: boolean;
  anchorX: number;
  anchorY: number;
  /** Knob position, clamped to `radius` around the anchor. */
  knobX: number;
  knobY: number;
  radius: number;
}

export interface InputController {
  /**
   * Call once per rendered frame: `world.setIntent(input.poll())`. The returned object is reused and
   * only valid until the next poll. Exactly (0, 0, 0) when nothing is steering.
   */
  poll(): Intent;
  /** Stable object, updated by poll(). */
  readonly joystick: JoystickView;
  setStyle(style: SteerStyle): void;
  /**
   * false: release everything, poll() returns the zero intent and keys are not swallowed
   * (menus, overlays). true: steering works again; keys and fingers held across the pause are
   * forgotten until they produce a new keydown (auto-repeat counts) or pointerdown.
   */
  setEnabled(enabled: boolean): void;
  /** Removes every listener, restores the target's inline styles. Safe to call twice. */
  dispose(): void;
}

/** Shared state handed to the device modules (internal). */
export interface InputContext {
  readonly enabled: boolean;
  now(): number;
  /** Rate-limited beep. */
  beep(): void;
  /** Reports a user gesture; `onFirstGesture` fires only for the first one. */
  gesture(): void;
}
