/**
 * Robot-vs-world collision: the robot is a circle, obstacles are the level's circle/box colliders plus
 * the bounds rectangle. A move is applied in sub-steps shorter than half the radius and the overlap is
 * pushed out after each one, so even the thinnest fence cannot be tunnelled through and only the normal
 * component of the motion is lost (the robot slides along walls).
 */
import { circleVsCollider, colliderBounds } from './geometry';
import type { Penetration } from './geometry';
import { clamp } from './math';
import { TUNING } from './tuning';
import type { Collider, Rect, SimLevel, V2 } from './types';

/** The strongest contact of the last `move()`. */
export interface Contact {
  /** Point on the robot's rim that touches the obstacle. */
  x: number;
  z: number;
  /** Unit normal pointing from the obstacle toward the robot. */
  nx: number;
  nz: number;
  /** Speed (u/s) with which the commanded motion was pushing into the obstacle. */
  closing: number;
}

const RELAX_PASSES = 4;
/** Broad-phase slack so a push-out inside one sub-step cannot reach an obstacle that was not gathered. */
const NEAR_MARGIN = 0.3;

export class Collision {
  readonly contact: Contact = { x: 0, z: 0, nx: 0, nz: 0, closing: 0 };

  private readonly colliders: readonly Collider[];
  private readonly bounds: Rect;
  /** Per collider: x0, z0, x1, z1. */
  private readonly aabb: Float64Array;
  private readonly near: Int32Array;
  private readonly pen: Penetration = { nx: 0, nz: 0, depth: 0 };
  private readonly box: Rect = { x0: 0, z0: 0, x1: 0, z1: 0 };

  constructor(level: SimLevel) {
    this.colliders = level.colliders;
    this.bounds = level.bounds;
    this.aabb = new Float64Array(level.colliders.length * 4);
    this.near = new Int32Array(level.colliders.length);
    level.colliders.forEach((c, i) => {
      colliderBounds(c, this.box);
      this.aabb[i * 4] = this.box.x0;
      this.aabb[i * 4 + 1] = this.box.z0;
      this.aabb[i * 4 + 2] = this.box.x1;
      this.aabb[i * 4 + 3] = this.box.z1;
    });
  }

  /**
   * Move the circle at `pos` by (dx, dz) (the displacement of one step of `dt` seconds), resolving
   * contacts. `pos` is updated in place; the return value tells whether anything was touched.
   */
  move(pos: V2, dx: number, dz: number, radius: number, dt: number): boolean {
    const contact = this.contact;
    contact.closing = 0;
    let touched = false;

    const len = Math.hypot(dx, dz);
    const subSteps = Math.max(1, Math.ceil(len / (0.5 * radius)));
    const sx = dx / subSteps;
    const sz = dz / subSteps;
    const vx = dx / dt;
    const vz = dz / dt;

    for (let s = 0; s < subSteps; s++) {
      pos.x += sx;
      pos.z += sz;
      const nearCount = this.gatherNear(pos.x, pos.z, radius);
      for (let pass = 0; pass < RELAX_PASSES; pass++) {
        let pushed = false;
        for (let k = 0; k < nearCount; k++) {
          const pen = circleVsCollider(
            pos.x,
            pos.z,
            radius,
            this.colliders[this.near[k]],
            this.pen,
          );
          if (!pen) continue;
          pos.x += pen.nx * pen.depth;
          pos.z += pen.nz * pen.depth;
          pushed = true;
          this.record(pos, pen.nx, pen.nz, radius, vx, vz);
        }
        if (this.clampToBounds(pos, radius, vx, vz)) pushed = true;
        if (!pushed) break;
        touched = true;
      }
    }
    return touched;
  }

  private gatherNear(x: number, z: number, radius: number): number {
    const a = this.aabb;
    const reach = radius + NEAR_MARGIN;
    let n = 0;
    for (let i = 0; i < this.colliders.length; i++) {
      const o = i * 4;
      if (x < a[o] - reach || x > a[o + 2] + reach) continue;
      if (z < a[o + 1] - reach || z > a[o + 3] + reach) continue;
      this.near[n++] = i;
    }
    return n;
  }

  private clampToBounds(pos: V2, r: number, vx: number, vz: number): boolean {
    const b = this.bounds;
    let pushed = false;
    const minX = b.x0 + r;
    const maxX = b.x1 - r;
    if (pos.x < minX || maxX < minX) {
      const x = maxX < minX ? (b.x0 + b.x1) / 2 : minX;
      if (pos.x !== x) {
        pos.x = x;
        pushed = true;
        this.record(pos, 1, 0, r, vx, vz);
      }
    } else if (pos.x > maxX) {
      pos.x = maxX;
      pushed = true;
      this.record(pos, -1, 0, r, vx, vz);
    }
    const minZ = b.z0 + r;
    const maxZ = b.z1 - r;
    if (pos.z < minZ || maxZ < minZ) {
      const z = maxZ < minZ ? (b.z0 + b.z1) / 2 : minZ;
      if (pos.z !== z) {
        pos.z = z;
        pushed = true;
        this.record(pos, 0, 1, r, vx, vz);
      }
    } else if (pos.z > maxZ) {
      pos.z = maxZ;
      pushed = true;
      this.record(pos, 0, -1, r, vx, vz);
    }
    return pushed;
  }

  private record(pos: V2, nx: number, nz: number, r: number, vx: number, vz: number): void {
    const closing = Math.max(0, -(vx * nx + vz * nz));
    const c = this.contact;
    if (closing >= c.closing) {
      c.closing = closing;
      c.nx = nx;
      c.nz = nz;
      c.x = pos.x - nx * r;
      c.z = pos.z - nz * r;
    }
  }
}

/** Turns raw contacts into rate-limited bump events: only a NEW contact that hits hard enough counts. */
export class BumpGate {
  private touching = false;
  private lastBump = -Infinity;

  /** Returns the bump strength (0..1) when this step deserves a bump event, otherwise 0. */
  update(touched: boolean, closing: number, maxSpeed: number, now: number): number {
    const fresh = touched && !this.touching;
    this.touching = touched;
    if (!fresh) return 0;
    const t = TUNING.collision;
    if (closing < t.bumpMinSpeed || now - this.lastBump < t.bumpCooldown) return 0;
    this.lastBump = now;
    return clamp(closing / maxSpeed, 0, 1);
  }
}
