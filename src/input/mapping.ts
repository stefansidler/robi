/**
 * Pure input -> Intent mapping. No DOM and no hidden state (except the arbiter). Every function
 * writes into `out` when given one, so the per-frame path allocates nothing.
 *
 * Conventions (see src/sim/types.ts): world +x = screen right, world +z = screen down (screen-up =
 * -z). An Intent is a unit direction (exactly (0, 0) when idle) plus a magnitude 0..1.
 */
import { clamp, lerp, smoothstep } from '../sim/math';
import type { Intent } from '../sim/types';
import { INPUT_TUNING } from './tuning';

export function newIntent(): Intent {
  return { dirX: 0, dirZ: 0, magnitude: 0 };
}

export function clearIntent(out: Intent): Intent {
  out.dirX = 0;
  out.dirZ = 0;
  out.magnitude = 0;
  return out;
}

function writeIntent(out: Intent, dirX: number, dirZ: number, magnitude: number): Intent {
  // `+ 0` turns -0 into 0, so axis-aligned intents compare equal to plain zeros.
  out.dirX = dirX + 0;
  out.dirZ = dirZ + 0;
  out.magnitude = magnitude;
  return out;
}

// ---------------------------------------------------------------------------------------------
// Keyboard / d-pad
// ---------------------------------------------------------------------------------------------

export interface DirectionKeys {
  /** Screen-up = world -z. */
  up: boolean;
  /** Screen-down = world +z. */
  down: boolean;
  /** Screen-left = world -x. */
  left: boolean;
  /** Screen-right = world +x. */
  right: boolean;
}

/** Held direction keys -> intent. Opposite keys cancel, diagonals are normalised, magnitude is 1. */
export function keysToIntent(keys: Partial<DirectionKeys>, out: Intent = newIntent()): Intent {
  const dx = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  const dz = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
  if (dx === 0 && dz === 0) return clearIntent(out);
  const len = Math.hypot(dx, dz);
  return writeIntent(out, dx / len, dz / len, 1);
}

// ---------------------------------------------------------------------------------------------
// Pointer, "follow" style: drive toward the ground point under the finger
// ---------------------------------------------------------------------------------------------

/** Keeps the speed ramp well defined even for a robot radius close to `fullSpeedDistance`. */
const MIN_RAMP_SPAN = 0.25;

/**
 * Robot at (robotX, robotZ), finger at ground point (targetX, targetZ). No driving inside the
 * deadzone around the robot; outside it the magnitude eases from `creepMagnitude` up to 1 at
 * `fullSpeedDistance`. Non-finite input = no driving.
 */
export function pointerToIntent(
  robotX: number,
  robotZ: number,
  targetX: number,
  targetZ: number,
  robotRadius: number,
  out: Intent = newIntent(),
): Intent {
  const p = INPUT_TUNING.pointer;
  const dx = targetX - robotX;
  const dz = targetZ - robotZ;
  const d = Math.hypot(dx, dz);
  const deadzone = p.deadzoneRadii * robotRadius;
  if (!(d > deadzone) || d === Infinity) return clearIntent(out);
  const span = Math.max(p.fullSpeedDistance - deadzone, MIN_RAMP_SPAN);
  const magnitude = lerp(p.creepMagnitude, 1, smoothstep((d - deadzone) / span));
  return writeIntent(out, dx / d, dz / d, magnitude);
}

/** True when a pointerdown at this ground point lands on the robot itself (a poke, not a steer). */
export function isPoke(
  robotX: number,
  robotZ: number,
  targetX: number,
  targetZ: number,
  robotRadius: number,
): boolean {
  return (
    Math.hypot(targetX - robotX, targetZ - robotZ) <= INPUT_TUNING.pointer.pokeRadii * robotRadius
  );
}

// ---------------------------------------------------------------------------------------------
// Pointer, "joystick" style: the touch-down position is the stick anchor
// ---------------------------------------------------------------------------------------------

/** Joystick radius in CSS px: a fraction of the shorter viewport side, clamped. */
export function joystickRadius(viewportWidth: number, viewportHeight: number): number {
  const j = INPUT_TUNING.joystick;
  const side = Math.min(viewportWidth, viewportHeight);
  return clamp(
    Number.isFinite(side) && side > 0 ? side * j.radiusFraction : 0,
    j.minRadius,
    j.maxRadius,
  );
}

/**
 * Drag offset from the anchor in client px (screen-down = +dy = world +z) -> intent. The magnitude
 * is rescaled to start at 0 right after the small centre deadzone and reaches 1 at `radius`.
 */
export function joystickToIntent(
  dx: number,
  dy: number,
  radius: number,
  out: Intent = newIntent(),
): Intent {
  const len = Math.hypot(dx, dy);
  if (!(len > 0 && len < Infinity && radius > 0)) return clearIntent(out);
  const deadzone = INPUT_TUNING.joystick.deadzone * radius;
  if (len <= deadzone) return clearIntent(out);
  return writeIntent(out, dx / len, dy / len, clamp((len - deadzone) / (radius - deadzone), 0, 1));
}

// ---------------------------------------------------------------------------------------------
// Gamepad
// ---------------------------------------------------------------------------------------------

/**
 * Left-stick axes (x right, y down, so stick-up = -z = screen-up) -> intent. Radial deadzone; the
 * magnitude is rescaled so it starts at 0 right after the deadzone. Non-finite axes count as 0.
 */
export function stickToIntent(
  x: number,
  y: number,
  out: Intent = newIntent(),
  deadzone: number = INPUT_TUNING.gamepad.stickDeadzone,
): Intent {
  const ax = Number.isFinite(x) ? x : 0;
  const ay = Number.isFinite(y) ? y : 0;
  const m = Math.hypot(ax, ay);
  if (m <= deadzone) return clearIntent(out);
  return writeIntent(out, ax / m, ay / m, clamp((m - deadzone) / (1 - deadzone), 0, 1));
}

// ---------------------------------------------------------------------------------------------
// Arbitration between sources
// ---------------------------------------------------------------------------------------------

/**
 * Picks which source steers: the one that most recently BECAME active (non-zero input) and still
 * is. When it stops, the next most recent active one takes over; none active = idle.
 */
export class SourceArbiter {
  private seq = 0;
  private readonly since: number[];
  private readonly active: boolean[];

  constructor(private readonly count: number) {
    this.since = new Array<number>(count).fill(0);
    this.active = new Array<boolean>(count).fill(false);
  }

  /** Call for every source once per poll, in a fixed order (ties go to the later source). */
  update(index: number, isActive: boolean): void {
    if (isActive && !this.active[index]) this.since[index] = ++this.seq;
    this.active[index] = isActive;
  }

  /** Index of the winning source, or -1 when no source is active. */
  winner(): number {
    let best = -1;
    let bestSince = 0;
    for (let i = 0; i < this.count; i++) {
      if (this.active[i] && this.since[i] > bestSince) {
        best = i;
        bestSince = this.since[i];
      }
    }
    return best;
  }

  reset(): void {
    this.active.fill(false);
  }
}
