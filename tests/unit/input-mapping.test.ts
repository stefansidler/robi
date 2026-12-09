import { describe, expect, it } from 'vitest';
import {
  INPUT_TUNING,
  SourceArbiter,
  isPoke,
  joystickRadius,
  joystickToIntent,
  keysToIntent,
  pointerToIntent,
  stickToIntent,
} from '../../src/input';
import { TUNING } from '../../src/sim/tuning';

const IDLE = { dirX: 0, dirZ: 0, magnitude: 0 };
const R = 0.5;

function lengthOf(i: { dirX: number; dirZ: number }): number {
  return Math.hypot(i.dirX, i.dirZ);
}

describe('input module', () => {
  it('imports in plain node: no browser globals are needed or touched', () => {
    expect(typeof window).toBe('undefined');
    expect(typeof document).toBe('undefined');
  });
});

describe('keysToIntent', () => {
  it('is exactly zero when nothing is held', () => {
    expect(keysToIntent({})).toEqual(IDLE);
    expect(keysToIntent({ up: false, down: false, left: false, right: false })).toEqual(IDLE);
  });

  it.each([
    ['up', { up: true }, 0, -1],
    ['down', { down: true }, 0, 1],
    ['left', { left: true }, -1, 0],
    ['right', { right: true }, 1, 0],
  ])('maps %s screen-relative (screen-down = +z)', (_name, keys, dirX, dirZ) => {
    expect(keysToIntent(keys)).toEqual({ dirX, dirZ, magnitude: 1 });
  });

  it('normalises diagonals', () => {
    const i = keysToIntent({ up: true, right: true });
    expect(i.dirX).toBeCloseTo(Math.SQRT1_2);
    expect(i.dirZ).toBeCloseTo(-Math.SQRT1_2);
    expect(lengthOf(i)).toBeCloseTo(1);
    expect(i.magnitude).toBe(1);
  });

  it('lets opposite keys cancel per axis', () => {
    expect(keysToIntent({ left: true, right: true })).toEqual(IDLE);
    expect(keysToIntent({ up: true, down: true })).toEqual(IDLE);
    expect(keysToIntent({ up: true, down: true, right: true })).toEqual({
      dirX: 1,
      dirZ: 0,
      magnitude: 1,
    });
    expect(keysToIntent({ up: true, down: true, left: true, right: true })).toEqual(IDLE);
  });

  it('writes into the given object instead of allocating', () => {
    const out = { dirX: 9, dirZ: 9, magnitude: 9 };
    expect(keysToIntent({ left: true }, out)).toBe(out);
    expect(out).toEqual({ dirX: -1, dirZ: 0, magnitude: 1 });
    expect(keysToIntent({}, out)).toBe(out);
    expect(out).toEqual(IDLE);
  });
});

describe('pointerToIntent (follow style)', () => {
  const robot = { x: 2, z: 3 };
  const at = (dx: number, dz: number, radius = R) =>
    pointerToIntent(robot.x, robot.z, robot.x + dx, robot.z + dz, radius);

  it('points from the robot toward the finger in world space', () => {
    expect(at(4, 0)).toMatchObject({ dirX: 1, dirZ: 0 });
    expect(at(0, 4)).toMatchObject({ dirX: 0, dirZ: 1 });
    expect(at(0, -4)).toMatchObject({ dirX: 0, dirZ: -1 });
    const d = at(-3, -3);
    expect(d.dirX).toBeCloseTo(-Math.SQRT1_2);
    expect(d.dirZ).toBeCloseTo(-Math.SQRT1_2);
  });

  it('does not drive inside the deadzone around the robot, and the deadzone scales with its radius', () => {
    expect(at(0, 0)).toEqual(IDLE);
    expect(at(0.3, 0)).toEqual(IDLE);
    expect(at(0.45, 0).magnitude).toBeGreaterThan(0);
    expect(at(0.45, 0, 0.62)).toEqual(IDLE);
  });

  it('keeps creeping up to the finger: just outside the deadzone is still above the controller cut-off', () => {
    const justOutside = at(0.8 * R + 0.001, 0);
    expect(justOutside.magnitude).toBeGreaterThan(TUNING.controller.deadZone);
  });

  it('grows smoothly with distance and clamps at full speed', () => {
    const fullAt = INPUT_TUNING.pointer.fullSpeedDistance;
    let previous = 0;
    for (let d = 0.41; d <= fullAt + 1; d += 0.05) {
      const m = at(d, 0).magnitude;
      expect(m).toBeGreaterThanOrEqual(previous - 1e-12);
      expect(m).toBeLessThanOrEqual(1);
      previous = m;
    }
    expect(at(fullAt, 0).magnitude).toBeCloseTo(1);
    expect(at(fullAt + 10, 0).magnitude).toBe(1);
    expect(at(fullAt / 2, 0).magnitude).toBeLessThan(0.8);
  });

  it('stops for an unknown or non-finite target or robot instead of driving towards NaN', () => {
    expect(pointerToIntent(0, 0, NaN, 2, R)).toEqual(IDLE);
    expect(pointerToIntent(0, 0, 2, Infinity, R)).toEqual(IDLE);
    expect(pointerToIntent(NaN, 0, 2, 2, R)).toEqual(IDLE);
    expect(pointerToIntent(0, 0, 2, 2, NaN)).toEqual(IDLE);
  });

  it('writes into the given object', () => {
    const out = { dirX: 9, dirZ: 9, magnitude: 9 };
    expect(pointerToIntent(0, 0, 5, 0, R, out)).toBe(out);
    expect(out).toMatchObject({ dirX: 1, dirZ: 0 });
  });
});

describe('isPoke', () => {
  it('is true on and just around the robot, false further away', () => {
    expect(isPoke(1, 1, 1, 1, R)).toBe(true);
    expect(isPoke(1, 1, 1.5, 1, R)).toBe(true);
    expect(isPoke(1, 1, 1 + 1.1 * R + 0.05, 1, R)).toBe(false);
    expect(isPoke(1, 1, 5, 5, R)).toBe(false);
  });

  it('covers at least the whole no-drive deadzone, and scales with the robot radius', () => {
    expect(isPoke(0, 0, 0.8 * R, 0, R)).toBe(true);
    expect(isPoke(0, 0, 0.65, 0, 0.62)).toBe(true);
    expect(isPoke(0, 0, 0.65, 0, R)).toBe(false);
  });

  it('is false for non-finite targets', () => {
    expect(isPoke(0, 0, NaN, 0, R)).toBe(false);
  });
});

describe('joystick', () => {
  const RADIUS = 100;

  it('scales the radius with the shorter viewport side and clamps it to a usable range', () => {
    expect(joystickRadius(1600, 800)).toBe(joystickRadius(800, 800));
    expect(joystickRadius(800, 1600)).toBe(joystickRadius(800, 800));
    expect(joystickRadius(1000, 800)).toBeGreaterThan(joystickRadius(1000, 500));
    expect(joystickRadius(100, 100)).toBe(60);
    expect(joystickRadius(10000, 10000)).toBe(140);
    const odd = joystickRadius(NaN, 800);
    expect(odd).toBeGreaterThanOrEqual(60);
    expect(odd).toBeLessThanOrEqual(140);
  });

  it('maps a screen drag to world directions (screen-down = +z)', () => {
    expect(joystickToIntent(50, 0, RADIUS)).toMatchObject({ dirX: 1, dirZ: 0 });
    expect(joystickToIntent(-50, 0, RADIUS)).toMatchObject({ dirX: -1, dirZ: 0 });
    expect(joystickToIntent(0, 50, RADIUS)).toMatchObject({ dirX: 0, dirZ: 1 });
    expect(joystickToIntent(0, -50, RADIUS)).toMatchObject({ dirX: 0, dirZ: -1 });
    const d = joystickToIntent(30, -30, RADIUS);
    expect(d.dirX).toBeCloseTo(Math.SQRT1_2);
    expect(d.dirZ).toBeCloseTo(-Math.SQRT1_2);
  });

  it('ignores finger jitter around the anchor', () => {
    expect(joystickToIntent(0, 0, RADIUS)).toEqual(IDLE);
    expect(joystickToIntent(2, -2, RADIUS)).toEqual(IDLE);
  });

  it('grows from 0 right outside the centre to 1 at the radius and clamps beyond', () => {
    const justOutside = joystickToIntent(INPUT_TUNING.joystick.deadzone * RADIUS + 0.5, 0, RADIUS);
    expect(justOutside.magnitude).toBeGreaterThan(0);
    expect(justOutside.magnitude).toBeLessThan(0.02);
    const half = joystickToIntent(RADIUS / 2, 0, RADIUS).magnitude;
    expect(half).toBeGreaterThan(0.3);
    expect(half).toBeLessThan(0.7);
    expect(joystickToIntent(RADIUS, 0, RADIUS).magnitude).toBeCloseTo(1);
    expect(joystickToIntent(RADIUS * 5, 0, RADIUS).magnitude).toBe(1);
  });

  it('is idle for degenerate input', () => {
    expect(joystickToIntent(NaN, 10, RADIUS)).toEqual(IDLE);
    expect(joystickToIntent(10, 10, 0)).toEqual(IDLE);
    expect(joystickToIntent(Infinity, 0, RADIUS)).toEqual(IDLE);
  });
});

describe('stickToIntent', () => {
  const dead = INPUT_TUNING.gamepad.stickDeadzone;

  it('has a radial deadzone, not a per-axis one', () => {
    expect(stickToIntent(dead * 0.9, 0)).toEqual(IDLE);
    expect(stickToIntent(0.15, 0.15).magnitude).toBeGreaterThan(0);
    expect(stickToIntent(0.1, 0.1)).toEqual(IDLE);
  });

  it('rescales so the magnitude starts at 0 right after the deadzone and reaches 1', () => {
    const justOutside = stickToIntent(dead + 0.01, 0);
    expect(justOutside.magnitude).toBeGreaterThan(0);
    expect(justOutside.magnitude).toBeLessThan(0.03);
    expect(stickToIntent(0.6, 0).magnitude).toBeCloseTo((0.6 - dead) / (1 - dead));
    expect(stickToIntent(1, 0).magnitude).toBeCloseTo(1);
    const corner = stickToIntent(1, 1);
    expect(corner.magnitude).toBe(1);
    expect(lengthOf(corner)).toBeCloseTo(1);
  });

  it('maps stick-up to screen-up (-z) and stick-right to +x', () => {
    expect(stickToIntent(0, -1)).toEqual({ dirX: 0, dirZ: -1, magnitude: 1 });
    expect(stickToIntent(1, 0)).toEqual({ dirX: 1, dirZ: 0, magnitude: 1 });
  });

  it('never produces negative zero and treats broken axes as centred', () => {
    expect(stickToIntent(-0, -1)).toEqual({ dirX: 0, dirZ: -1, magnitude: 1 });
    expect(stickToIntent(NaN, 1)).toEqual({ dirX: 0, dirZ: 1, magnitude: 1 });
    expect(stickToIntent(NaN, NaN)).toEqual(IDLE);
  });
});

describe('SourceArbiter', () => {
  it('has no winner while nothing is active', () => {
    const a = new SourceArbiter(3);
    a.update(0, false);
    a.update(1, false);
    expect(a.winner()).toBe(-1);
  });

  it('lets the most recently activated source win and falls back when it stops', () => {
    const a = new SourceArbiter(3);
    a.update(0, true);
    expect(a.winner()).toBe(0);
    a.update(1, true);
    expect(a.winner()).toBe(1);
    a.update(1, false);
    expect(a.winner()).toBe(0);
    a.update(0, false);
    expect(a.winner()).toBe(-1);
  });

  it('does not let a source that merely stays active take over again', () => {
    const a = new SourceArbiter(3);
    a.update(0, true);
    a.update(1, true);
    a.update(0, true);
    a.update(1, true);
    expect(a.winner()).toBe(1);
  });

  it('re-activating a source makes it the most recent one', () => {
    const a = new SourceArbiter(3);
    a.update(0, true);
    a.update(1, true);
    a.update(0, false);
    a.update(0, true);
    expect(a.winner()).toBe(0);
  });

  it('breaks same-poll ties in favour of the later source, and reset forgets everything', () => {
    const a = new SourceArbiter(3);
    a.update(0, true);
    a.update(2, true);
    expect(a.winner()).toBe(2);
    a.reset();
    expect(a.winner()).toBe(-1);
  });
});
