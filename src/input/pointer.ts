import type { Intent } from '../sim/types';
import type { ListenerBag } from './listeners';
import { clearIntent, isPoke, joystickRadius, joystickToIntent, pointerToIntent } from './mapping';
import { INPUT_TUNING } from './tuning';
import type { InputContext, InputDeps, JoystickView, SteerStyle } from './types';

export interface PointerSource {
  /** Writes the steering intent of the active pointer (zero when none). Updates the joystick view. */
  read(out: Intent): Intent;
  /** Lets go of the active pointer immediately. */
  release(): void;
  setStyle(style: SteerStyle): void;
}

type PointerDeps = Pick<InputDeps, 'target' | 'screenToGround' | 'robotPosition' | 'robotRadius'>;

export function attachPointer(
  deps: PointerDeps,
  win: Window,
  ctx: InputContext,
  bag: ListenerBag,
  joystick: JoystickView,
): PointerSource {
  const { target } = deps;
  let style: SteerStyle = 'follow';
  /** The one pointer that steers; every other pointer is ignored until it ends. */
  let activeId: number | null = null;
  let activeType = '';
  let clientX = 0;
  let clientY = 0;
  let anchorX = 0;
  let anchorY = 0;
  /** Follow style: the pointerdown landed on the robot, so it does not drive until it leaves it. */
  let poking = false;

  const robotRadius = (): number => {
    const r = deps.robotRadius?.();
    return r !== undefined && Number.isFinite(r) && r > 0 ? r : INPUT_TUNING.defaultRobotRadius;
  };

  const release = (): void => {
    const id = activeId;
    activeId = null;
    poking = false;
    joystick.active = false;
    if (id === null) return;
    try {
      if (target.hasPointerCapture(id)) target.releasePointerCapture(id);
    } catch {
      // The pointer is already gone.
    }
  };

  const onTargetPointerDown = (e: PointerEvent): void => {
    if (!ctx.enabled || e.isPrimary === false || e.button !== 0) return;
    if (activeId !== null) {
      // A different kind of pointer (touch while the mouse steers) is ignored. The same kind can
      // only be a stale pointer whose pointerup we never saw, so the new one replaces it.
      if (activeType !== e.pointerType) return;
      release();
    }
    activeId = e.pointerId;
    activeType = e.pointerType;
    clientX = anchorX = e.clientX;
    clientY = anchorY = e.clientY;
    try {
      target.setPointerCapture(e.pointerId);
    } catch {
      // Not capturable (pointer already gone): the window listeners still end the interaction.
    }
    if (style !== 'follow') return;
    const ground = deps.screenToGround(clientX, clientY);
    if (ground) {
      const robot = deps.robotPosition();
      if (isPoke(robot.x, robot.z, ground.x, ground.z, robotRadius())) {
        poking = true;
        ctx.beep();
      }
    }
  };

  // The window sees every pointer event, even when pointer capture is unavailable or an overlay
  // sits on top. Capture phase so nothing can stop the event before we do.
  const onWindowPointerDown = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse') ctx.gesture();
  };

  const onWindowPointerMove = (e: PointerEvent): void => {
    if (e.pointerId !== activeId) return;
    // The primary button was released outside the page while other buttons stayed down.
    if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) {
      release();
      return;
    }
    clientX = e.clientX;
    clientY = e.clientY;
  };

  const onWindowPointerEnd = (e: PointerEvent): void => {
    if (e.pointerId === activeId) release();
  };

  const onWindowPointerUp = (e: PointerEvent): void => {
    onWindowPointerEnd(e);
    // Touch and pen only count as user activation (audio unlock!) when the finger lifts.
    if (e.pointerType !== 'mouse') ctx.gesture();
  };

  const onLostCapture = (e: PointerEvent): void => {
    if (e.pointerId === activeId) release();
  };

  bag.on(target, 'pointerdown', onTargetPointerDown);
  bag.on(target, 'lostpointercapture', onLostCapture);
  bag.on(win, 'pointerdown', onWindowPointerDown, { capture: true });
  bag.on(win, 'pointermove', onWindowPointerMove, { capture: true });
  bag.on(win, 'pointerup', onWindowPointerUp, { capture: true });
  bag.on(win, 'pointercancel', onWindowPointerEnd, { capture: true });

  const readFollow = (out: Intent): Intent => {
    // Recomputed every frame: the camera may move while the finger stands still.
    const ground = deps.screenToGround(clientX, clientY);
    if (!ground) return clearIntent(out);
    const robot = deps.robotPosition();
    const radius = robotRadius();
    if (poking) {
      if (isPoke(robot.x, robot.z, ground.x, ground.z, radius)) return clearIntent(out);
      poking = false;
    }
    return pointerToIntent(robot.x, robot.z, ground.x, ground.z, radius, out);
  };

  const readJoystick = (out: Intent): Intent => {
    const radius = joystickRadius(win.innerWidth, win.innerHeight);
    const dx = clientX - anchorX;
    const dy = clientY - anchorY;
    const len = Math.hypot(dx, dy);
    const knobScale = len > radius ? radius / len : 1;
    joystick.active = true;
    joystick.anchorX = anchorX;
    joystick.anchorY = anchorY;
    joystick.knobX = anchorX + dx * knobScale;
    joystick.knobY = anchorY + dy * knobScale;
    joystick.radius = radius;
    return joystickToIntent(dx, dy, radius, out);
  };

  return {
    read(out) {
      if (activeId === null) {
        joystick.active = false;
        return clearIntent(out);
      }
      return style === 'joystick' ? readJoystick(out) : readFollow(out);
    },
    release,
    setStyle(next) {
      if (next === style) return;
      release();
      style = next;
    },
  };
}
