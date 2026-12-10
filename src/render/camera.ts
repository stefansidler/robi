import {
  Box3,
  InstancedMesh,
  MathUtils,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  Plane,
  Ray,
  Raycaster,
  Vector2,
  Vector3,
  type Scene,
} from 'three';
import type { CameraDef } from '../levels/types';
import { angleDiff, clamp, lerp, smoothstep } from '../sim/math';
import { TUNING } from '../sim/tuning';
import type { Rect, V2 } from '../sim/types';

const ground = new Plane(new Vector3(0, 1, 0), 0);
const blockerPadding = 0.1;
const chaseTargetY = 0.32;
export type CameraView = 'overhead' | 'third-person';
/** A station's park spot plus its model's half extents across and along the bay, and height. */
export type CameraDock = V2 & {
  heading: number;
  halfWidth?: number;
  halfDepth?: number;
  height?: number;
};
const chaseFov = 50;
const dockAimY = 0.38;
const dockElevation = MathUtils.degToRad(30);

/** A fixed, upright three-quarter view of a station from its open side. */
interface DockShot {
  yaw: number;
  reach: number;
  height: number;
  /** +1/-1: the roomier side of the station, which the camera orbits past. */
  side: number;
  /** The station's own padded bounds, which enclose its parked robot. */
  skip: readonly Box3[];
  /** Aim slightly into the bay so the robot and the station's back both sit mid-frame. */
  aimX: number;
  aimZ: number;
}

/** Only stationary scenery casts shadows. Keep one obstacle per placed mesh, not per instance batch. */
export function cameraBlockers(scene: Scene): Box3[] {
  const boxes: Box3[] = [];
  const matrix = new Matrix4();
  scene.updateMatrixWorld(true);
  scene.traverse((mesh) => {
    if (!(mesh instanceof Mesh) || !mesh.castShadow) return;
    const geometry = mesh.geometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const instanced = mesh instanceof InstancedMesh;
    for (let i = 0; i < (instanced ? mesh.count : 1); i++) {
      if (instanced) {
        mesh.getMatrixAt(i, matrix);
        matrix.premultiply(mesh.matrixWorld);
      } else matrix.copy(mesh.matrixWorld);
      const box = geometry.boundingBox!.clone().applyMatrix4(matrix);
      if (box.max.y < 0.32) continue;
      box.expandByScalar(blockerPadding);
      box.min.y = 0;
      boxes.push(box);
    }
  });
  return boxes;
}

export class GameCamera {
  readonly camera: PerspectiveCamera;
  private readonly ray = new Raycaster();
  private readonly boomRay = new Ray();
  private readonly pointer = new Vector2();
  private readonly hit = new Vector3();
  private readonly pitch: number;
  private readonly pad: number;
  private readonly tableFov: number;
  private mode: CameraView = 'overhead';
  private yaw = 0;
  private reach = 0;
  private distance = 1;
  private halfX = 0;
  private nearZ = 0;
  private farZ = 0;
  private x = 0;
  private z = 0;
  private fitZ = 0;
  private fit = true;
  private snap = true;
  private dockGate = 0;
  private shots: DockShot[] = [];

  constructor(
    private readonly bounds: Rect,
    private readonly def: CameraDef,
    private readonly tallest: number,
    private readonly blockers: readonly Box3[],
    private readonly docks: readonly CameraDock[] = [],
  ) {
    this.pitch = MathUtils.degToRad(clamp(def.pitchDeg ?? 58, 38, 78));
    this.pad = Math.max(0.35, def.padding ?? 1);
    this.tableFov = clamp(def.fov ?? 35, 20, 52);
    this.camera = new PerspectiveCamera(this.tableFov, 1, 0.1, 200);
    this.frameDocks();
  }

  get steeringYaw(): number | null {
    return this.mode === 'third-person' ? this.yaw : null;
  }

  setMode(mode: CameraView): void {
    if (this.mode === mode) return;
    this.mode = mode;
    this.camera.fov = mode === 'third-person' ? chaseFov : this.tableFov;
    this.camera.updateProjectionMatrix();
    this.snap = true;
  }

  resize(width: number, height: number): void {
    const aspect = width / Math.max(1, height);
    const { bounds: b, pad, pitch, camera } = this;
    const ty = Math.tan(MathUtils.degToRad(this.tableFov / 2));
    const tx = ty * aspect;
    const sp = Math.sin(pitch),
      cp = Math.cos(pitch);
    const halfW = (b.x1 - b.x0) / 2 + pad;
    const halfD = (b.z1 - b.z0) / 2 + pad;
    // Balance the near apron and the tops of the back-wall props in the perspective frustum.
    const centerZ = (b.z0 + b.z1) / 2;
    const top = this.tallest;
    const floor = -0.5;
    const offset =
      (halfD * cp * ty - ((top + floor) * cp) / 2 - ((top - floor) * sp * ty) / 2) / sp;
    this.fitZ = centerZ + offset;
    let fitDistance = 1;
    for (const z of [-halfD - offset, halfD - offset]) {
      for (const y of [floor, top]) {
        const depth = z * cp + y * sp;
        fitDistance = Math.max(
          fitDistance,
          depth + halfW / tx,
          depth + Math.abs(y * cp - z * sp) / ty,
        );
      }
    }
    const followDistance = (this.def.followSpan ?? 14) / (2 * Math.min(tx, ty));
    this.fit = this.def.mode === 'fit' || followDistance >= fitDistance;
    this.distance = this.fit ? fitDistance : followDistance;
    // Intersect the top and bottom frustum rays with the play surface; perspective makes the
    // far half of the playfield wider and deeper than the near half.
    this.nearZ = (this.distance * ty) / (sp + cp * ty);
    this.farZ = (this.distance * ty) / (sp - cp * ty);
    this.halfX = (this.distance - this.nearZ * cp) * tx;
    camera.aspect = aspect;
    camera.far = Math.max(100, this.distance + (halfW + halfD) * 6);
    camera.updateProjectionMatrix();
    this.frameDocks();
    this.snap = true;
  }

  /** Look into each station from the room, like peeking into a toy garage, past any furniture. */
  private frameDocks(): void {
    const b = this.bounds;
    const park = new Vector3();
    this.shots = this.docks.map((dock) => {
      park.set(dock.x, 0.1, dock.z);
      const skip = this.blockers.filter((box) => box.containsPoint(park));
      const toCenterX = (b.x0 + b.x1) / 2 - dock.x;
      const toCenterZ = (b.z0 + b.z1) / 2 - dock.z;
      const side =
        toCenterX * Math.cos(dock.heading) - toCenterZ * Math.sin(dock.heading) < 0 ? -1 : 1;
      const aimX = 0.2 * Math.sin(dock.heading),
        aimZ = 0.2 * Math.cos(dock.heading);
      const shot = { yaw: 0, reach: 0, height: 0, side, skip, aimX, aimZ };
      let best = -1;
      this.boomRay.origin.set(dock.x, 0, dock.z);
      for (const degrees of [30, 18, 42, 6, -12, -24]) {
        // The robot noses into the station along its heading; the open side faces the other way.
        const yaw = dock.heading + Math.PI - side * MathUtils.degToRad(degrees);
        const distance = this.dockDistance(dock, yaw, aimX, aimZ);
        const reach = distance * Math.cos(dockElevation),
          height = dockAimY + distance * Math.sin(dockElevation);
        this.boomRay.direction.set(Math.sin(yaw), 0, Math.cos(yaw));
        const clear = this.clearReach(reach, height, chaseTargetY, skip);
        if (clear / reach > best) {
          best = clear / reach;
          Object.assign(shot, { yaw, reach: clear, height });
        }
        if (best >= 0.92) break;
      }
      return shot;
    });
  }

  /** The closest eye distance that keeps the whole station inside the frame on this screen. */
  private dockDistance(dock: CameraDock, yaw: number, aimX: number, aimZ: number): number {
    const ty = Math.tan(MathUtils.degToRad(chaseFov / 2)),
      tx = ty * this.camera.aspect;
    const fit = 0.86;
    const hw = dock.halfWidth ?? 0.96,
      hd = dock.halfDepth ?? 0.98,
      top = Math.max(0.56, dock.height ?? 1.02);
    const ce = Math.cos(dockElevation),
      se = Math.sin(dockElevation);
    // Camera basis for an upright eye at `yaw`, looking down at the aim point.
    const fx = -Math.sin(yaw) * ce,
      fy = -se,
      fz = -Math.cos(yaw) * ce;
    const rx = Math.cos(yaw),
      rz = -Math.sin(yaw);
    const ux = -Math.sin(yaw) * se,
      uy = ce,
      uz = -Math.cos(yaw) * se;
    const ax = Math.sin(dock.heading),
      az = Math.cos(dock.heading);
    const fits = (distance: number) => {
      const ex = dock.x + aimX - fx * distance,
        ey = dockAimY - fy * distance,
        ez = dock.z + aimZ - fz * distance;
      for (const across of [-hw, hw])
        for (const along of [-hd, hd])
          for (const y of [0, top]) {
            const vx = dock.x + across * az + along * ax - ex,
              vy = y - ey,
              vz = dock.z - across * ax + along * az - ez;
            const depth = vx * fx + vy * fy + vz * fz;
            if (depth <= 0.1) return false;
            const sx = (vx * rx + vz * rz) / (depth * tx),
              sy = (vx * ux + vy * uy + vz * uz) / (depth * ty);
            if (Math.max(Math.abs(sx), Math.abs(sy)) > fit) return false;
          }
      return true;
    };
    let lo = 3.2,
      hi = 12;
    if (fits(lo)) return lo;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) hi = mid;
      else lo = mid;
    }
    return hi;
  }

  private clearReach(
    reach: number,
    height: number,
    subjectY: number,
    skip: readonly Box3[] = [],
  ): number {
    for (const box of this.blockers) {
      if (box.max.y <= subjectY || skip.includes(box)) continue;
      if (!this.boomRay.intersectBox(box, this.hit)) continue;
      const entry = box.containsPoint(this.boomRay.origin)
        ? 0
        : this.hit.distanceTo(this.boomRay.origin);
      if (entry < reach)
        reach = Math.min(reach, entry * Math.max(1, (height - subjectY) / (box.max.y - subjectY)));
    }
    return reach;
  }

  /**
   * `atDock`: the robot is parking, charging, celebrating or backing out of a station. Driving
   * past a station keeps the ordinary chase view.
   */
  follow(x: number, z: number, heading: number, dt: number, atDock = false): void {
    if (this.mode === 'third-person') {
      const scale = Math.max(1, 0.65 / this.camera.aspect);
      const gate = atDock ? 1 : 0;
      this.dockGate = this.snap
        ? gate
        : this.dockGate + (gate - this.dockGate) * -Math.expm1(-6 * dt);
      let blend = 0,
        shot: DockShot | undefined;
      if (this.dockGate > 1e-3) {
        for (const [i, dock] of this.docks.entries()) {
          const distance = Math.hypot(x - dock.x, z - dock.z);
          if (distance >= TUNING.station.undockDistance) continue;
          blend = smoothstep(1 - distance / TUNING.station.undockDistance) * this.dockGate;
          shot = this.shots[i];
          break;
        }
      }
      // The robot faces local +Z; a Three camera looks down local -Z.
      const yaw = heading + Math.PI;
      // The station shot hides the chase yaw, so turn it at once instead of sweeping later.
      const turnRate = this.snap || blend > 0.98 ? 1 : -Math.expm1(-4 * dt);
      this.yaw += angleDiff(this.yaw, yaw) * turnRate;
      let boomYaw = this.yaw;
      if (shot) {
        let turn = angleDiff(this.yaw, shot.yaw);
        // Orbit past the roomier side, never through the wall behind the station.
        if (Math.abs(turn) > Math.PI / 2 && turn * shot.side < 0) turn += shot.side * 2 * Math.PI;
        boomYaw += turn * blend;
      }
      const dx = Math.sin(this.yaw),
        dz = Math.cos(this.yaw);
      this.boomRay.origin.set(x, 0, z);
      const boom = this.boomRay.direction.set(Math.sin(boomYaw), 0, Math.cos(boomYaw));
      const height = lerp(2.45 * scale, shot?.height ?? 0, blend);
      let reach = this.clearReach(3.35 * scale, height, chaseTargetY);
      if (shot) {
        // The station's padded bounds enclose its robot; look past them while backing out.
        const around = this.clearReach(3.35 * scale, height, chaseTargetY, shot.skip);
        reach = lerp(lerp(reach, around, Math.min(1, 3 * blend)), shot.reach, blend);
      }
      this.reach =
        this.snap || reach < this.reach
          ? reach
          : this.reach + (reach - this.reach) * -Math.expm1(-4 * dt);
      this.snap = false;
      this.camera.position.set(x + boom.x * this.reach, height, z + boom.z * this.reach);
      const ahead = 0.32 + (0.63 * this.reach) / (3.35 * scale);
      let lookX = x - ahead * dx,
        lookY = chaseTargetY,
        lookZ = z - ahead * dz;
      if (shot) {
        lookX = lerp(lookX, x + shot.aimX, blend);
        lookY = lerp(lookY, 0.38, blend);
        lookZ = lerp(lookZ, z + shot.aimZ, blend);
      }
      // Level with the floor even while the eye orbits off to one side of the driving axis.
      const upX = lookX - this.camera.position.x,
        upZ = lookZ - this.camera.position.z;
      if (Math.hypot(upX, upZ) > 1e-4) this.camera.up.set(upX, 0, upZ);
      else this.camera.up.set(-boom.x, 0, -boom.z);
      this.camera.lookAt(lookX, lookY, lookZ);
      this.camera.updateMatrixWorld();
      return;
    }
    const b = this.bounds,
      pad = this.pad;
    const constrain = (v: number, lo: number, hi: number) =>
      lo <= hi ? clamp(v, lo, hi) : (lo + hi) / 2;
    const tx = this.fit
      ? (b.x0 + b.x1) / 2
      : constrain(x, b.x0 - pad + this.halfX, b.x1 + pad - this.halfX);
    const tz = this.fit ? this.fitZ : constrain(z, b.z0 - pad + this.farZ, b.z1 + pad - this.nearZ);
    const blend =
      this.snap || Math.hypot(tx - this.x, tz - this.z) > this.distance * 0.4
        ? 1
        : -Math.expm1(-7 * dt);
    this.snap = false;
    this.x += (tx - this.x) * blend;
    this.z += (tz - this.z) * blend;
    this.camera.position.set(
      this.x,
      this.distance * Math.sin(this.pitch),
      this.z + this.distance * Math.cos(this.pitch),
    );
    this.camera.rotation.set(-this.pitch, 0, 0);
    this.camera.updateMatrixWorld();
  }

  pick(clientX: number, clientY: number, rect: DOMRect): V2 | null {
    if (
      rect.width <= 0 ||
      rect.height <= 0 ||
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    )
      return null;
    this.pointer.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      1 - ((clientY - rect.top) / rect.height) * 2,
    );
    this.ray.setFromCamera(this.pointer, this.camera);
    const p = this.ray.ray.intersectPlane(ground, this.hit);
    const b = this.bounds;
    return p && p.x >= b.x0 && p.x <= b.x1 && p.z >= b.z0 && p.z <= b.z1
      ? { x: p.x, z: p.z }
      : null;
  }
}
