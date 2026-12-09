/**
 * 2D collision geometry shared by the simulation, the navigation grid and the level validator.
 * Pure functions; every helper that returns an object accepts an optional `out` to avoid allocation.
 *
 * Conventions (see ./types.ts): world (x, z); a box's `rot` is the three.js rotation.y angle, so the box's
 * local +X axis points to world (cos rot, -sin rot) and its local +Z axis to (sin rot, cos rot).
 * Signed distances are negative inside a shape.
 */
import type { BoxCollider, Collider, Rect, StationSpec, V2 } from './types';

/** Push-out result: move the circle by (nx, nz) * depth to resolve the overlap. (nx, nz) is a unit vector. */
export interface Penetration {
  nx: number;
  nz: number;
  depth: number;
}

/**
 * A point in front of a station's mouth: from the park spot straight out of the open side, which is
 * BEHIND the parked robot (the robot parks facing the back wall, so the open side is opposite to
 * `park.heading`). Parking curves start here and rescue paths / distance fields aim here, because the
 * park spot itself sits so close to the back wall that it is inside the nav grid's inflated margin.
 */
export function stationApproach(st: StationSpec, distance = 1.5, out: V2 = { x: 0, z: 0 }): V2 {
  out.x = st.park.x - Math.sin(st.park.heading) * distance;
  out.z = st.park.z - Math.cos(st.park.heading) * distance;
  return out;
}

/** Closest point on (or in) the box to a world point. A point inside the box is returned unchanged. */
export function closestPointOnBox(
  c: BoxCollider,
  px: number,
  pz: number,
  out: V2 = { x: 0, z: 0 },
): V2 {
  const cs = Math.cos(c.rot);
  const sn = Math.sin(c.rot);
  const dx = px - c.x;
  const dz = pz - c.z;
  const lx = dx * cs - dz * sn;
  const lz = dx * sn + dz * cs;
  const qx = lx < -c.hw ? -c.hw : lx > c.hw ? c.hw : lx;
  const qz = lz < -c.hd ? -c.hd : lz > c.hd ? c.hd : lz;
  out.x = c.x + qx * cs + qz * sn;
  out.z = c.z - qx * sn + qz * cs;
  return out;
}

/** Signed distance from a point to the collider's boundary (negative inside). */
export function sdCollider(c: Collider, x: number, z: number): number {
  if (c.kind === 'circle') return Math.hypot(x - c.x, z - c.z) - c.r;
  const cs = Math.cos(c.rot);
  const sn = Math.sin(c.rot);
  const dx = x - c.x;
  const dz = z - c.z;
  const qx = Math.abs(dx * cs - dz * sn) - c.hw;
  const qz = Math.abs(dx * sn + dz * cs) - c.hd;
  const ox = qx > 0 ? qx : 0;
  const oz = qz > 0 ? qz : 0;
  return Math.hypot(ox, oz) + Math.min(Math.max(qx, qz), 0);
}

/** Smallest signed distance from a point to any collider (Infinity for an empty list). */
export function sdAll(colliders: readonly Collider[], x: number, z: number): number {
  let best = Infinity;
  for (const c of colliders) {
    const d = sdCollider(c, x, z);
    if (d < best) best = d;
  }
  return best;
}

/** Distance from a point to the inside edge of a rect: positive inside, negative outside. */
export function distToRectEdge(r: Rect, x: number, z: number): number {
  return Math.min(x - r.x0, r.x1 - x, z - r.z0, r.z1 - z);
}

/**
 * Overlap of a circle (center cx, cz, radius r) with a collider. Returns null when they do not overlap
 * (touching counts as not overlapping). Otherwise (nx, nz) points from the collider toward the circle
 * and `depth` is how far to move the circle along it to just touch.
 */
export function circleVsCollider(
  cx: number,
  cz: number,
  r: number,
  c: Collider,
  out: Penetration = { nx: 0, nz: 0, depth: 0 },
): Penetration | null {
  if (c.kind === 'circle') {
    const dx = cx - c.x;
    const dz = cz - c.z;
    const rr = r + c.r;
    const d2 = dx * dx + dz * dz;
    if (d2 >= rr * rr) return null;
    const d = Math.sqrt(d2);
    if (d < 1e-9) {
      out.nx = 1;
      out.nz = 0;
    } else {
      out.nx = dx / d;
      out.nz = dz / d;
    }
    out.depth = rr - d;
    return out;
  }

  const cs = Math.cos(c.rot);
  const sn = Math.sin(c.rot);
  const dx = cx - c.x;
  const dz = cz - c.z;
  const lx = dx * cs - dz * sn;
  const lz = dx * sn + dz * cs;
  const qx = lx < -c.hw ? -c.hw : lx > c.hw ? c.hw : lx;
  const qz = lz < -c.hd ? -c.hd : lz > c.hd ? c.hd : lz;
  const ex = lx - qx;
  const ez = lz - qz;
  const d2 = ex * ex + ez * ez;

  let nlx: number;
  let nlz: number;
  let depth: number;
  if (d2 > 1e-18) {
    if (d2 >= r * r) return null;
    const d = Math.sqrt(d2);
    nlx = ex / d;
    nlz = ez / d;
    depth = r - d;
  } else {
    // The center is inside the box (or on its boundary): leave through the nearest face.
    const px = c.hw - Math.abs(lx);
    const pz = c.hd - Math.abs(lz);
    if (px < pz) {
      nlx = lx < 0 ? -1 : 1;
      nlz = 0;
      depth = px + r;
    } else {
      nlx = 0;
      nlz = lz < 0 ? -1 : 1;
      depth = pz + r;
    }
  }
  out.nx = nlx * cs + nlz * sn;
  out.nz = -nlx * sn + nlz * cs;
  out.depth = depth;
  return out;
}

/** Distance from a point to the segment (ax, az)-(bx, bz). */
export function distPointSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const abx = bx - ax;
  const abz = bz - az;
  const len2 = abx * abx + abz * abz;
  let t = len2 > 0 ? ((px - ax) * abx + (pz - az) * abz) / len2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
}

/** Does the segment touch the axis-aligned box [-hw, hw] x [-hd, hd]? (slab method) */
function segmentHitsAabb(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  hw: number,
  hd: number,
): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = bx - ax;
  const dz = bz - az;
  if (Math.abs(dx) < 1e-12) {
    if (ax < -hw || ax > hw) return false;
  } else {
    let ta = (-hw - ax) / dx;
    let tb = (hw - ax) / dx;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
    if (t0 > t1) return false;
  }
  if (Math.abs(dz) < 1e-12) {
    if (az < -hd || az > hd) return false;
  } else {
    let ta = (-hd - az) / dz;
    let tb = (hd - az) / dz;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
    if (t0 > t1) return false;
  }
  return true;
}

function distPointAabb(px: number, pz: number, hw: number, hd: number): number {
  const ox = Math.max(Math.abs(px) - hw, 0);
  const oz = Math.max(Math.abs(pz) - hd, 0);
  return Math.hypot(ox, oz);
}

/**
 * Smallest distance between the segment A-B and the collider's solid area; 0 when they touch or the
 * segment passes through it. A circle of radius r can travel along A-B without hitting the collider
 * exactly when this is >= r.
 */
export function segmentDistanceToCollider(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  c: Collider,
): number {
  if (c.kind === 'circle') {
    return Math.max(0, distPointSegment(c.x, c.z, ax, az, bx, bz) - c.r);
  }
  const cs = Math.cos(c.rot);
  const sn = Math.sin(c.rot);
  const adx = ax - c.x;
  const adz = az - c.z;
  const bdx = bx - c.x;
  const bdz = bz - c.z;
  const alx = adx * cs - adz * sn;
  const alz = adx * sn + adz * cs;
  const blx = bdx * cs - bdz * sn;
  const blz = bdx * sn + bdz * cs;
  if (segmentHitsAabb(alx, alz, blx, blz, c.hw, c.hd)) return 0;
  // No intersection: the closest pair is a segment endpoint to the box, or a box corner to the segment.
  let best = Math.min(distPointAabb(alx, alz, c.hw, c.hd), distPointAabb(blx, blz, c.hw, c.hd));
  best = Math.min(best, distPointSegment(-c.hw, -c.hd, alx, alz, blx, blz));
  best = Math.min(best, distPointSegment(c.hw, -c.hd, alx, alz, blx, blz));
  best = Math.min(best, distPointSegment(-c.hw, c.hd, alx, alz, blx, blz));
  best = Math.min(best, distPointSegment(c.hw, c.hd, alx, alz, blx, blz));
  return best;
}

/** World-space axis-aligned bounds of a collider. */
export function colliderBounds(c: Collider, out: Rect = { x0: 0, z0: 0, x1: 0, z1: 0 }): Rect {
  if (c.kind === 'circle') {
    out.x0 = c.x - c.r;
    out.x1 = c.x + c.r;
    out.z0 = c.z - c.r;
    out.z1 = c.z + c.r;
    return out;
  }
  const cs = Math.abs(Math.cos(c.rot));
  const sn = Math.abs(Math.sin(c.rot));
  const ex = cs * c.hw + sn * c.hd;
  const ez = sn * c.hw + cs * c.hd;
  out.x0 = c.x - ex;
  out.x1 = c.x + ex;
  out.z0 = c.z - ez;
  out.z1 = c.z + ez;
  return out;
}
