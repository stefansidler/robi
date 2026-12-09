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
export type CameraView = 'overhead' | 'third-person';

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

  constructor(
    private readonly bounds: Rect,
    private readonly def: CameraDef,
    private readonly tallest: number,
    private readonly blockers: readonly Box3[],
    private readonly docks: readonly (V2 & { heading: number; height: number })[] = [],
  ) {
    this.pitch = MathUtils.degToRad(clamp(def.pitchDeg ?? 58, 38, 78));
    this.pad = Math.max(0.35, def.padding ?? 1);
    this.tableFov = clamp(def.fov ?? 35, 20, 52);
    this.camera = new PerspectiveCamera(this.tableFov, 1, 0.1, 200);
  }

  get steeringYaw(): number | null {
    return this.mode === 'third-person' ? this.yaw : null;
  }

  setMode(mode: CameraView): void {
    if (this.mode === mode) return;
    this.mode = mode;
    this.camera.fov = mode === 'third-person' ? 50 : this.tableFov;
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
    this.snap = true;
  }

  private clearReach(reach: number, height: number, subjectY: number): number {
    for (const box of this.blockers) {
      if (box.max.y <= subjectY || !this.boomRay.intersectBox(box, this.hit)) continue;
      const entry = box.containsPoint(this.boomRay.origin)
        ? 0
        : this.hit.distanceTo(this.boomRay.origin);
      if (entry < reach)
        reach = Math.min(reach, entry * Math.max(1, (height - subjectY) / (box.max.y - subjectY)));
    }
    return reach;
  }

  follow(x: number, z: number, heading: number, dt: number): void {
    if (this.mode === 'third-person') {
      // The robot faces local +Z; a Three camera looks down local -Z.
      const yaw = heading + Math.PI;
      this.yaw += angleDiff(this.yaw, yaw) * (this.snap ? 1 : -Math.expm1(-4 * dt));
      const dx = Math.sin(this.yaw),
        dz = Math.cos(this.yaw);
      const scale = Math.max(1, 0.65 / this.camera.aspect);
      const targetY = 0.32;
      let dockBlend = 0,
        dockTop = 0,
        boomYaw = this.yaw;
      this.boomRay.origin.set(x, 0, z);
      for (const dock of this.docks) {
        const distance = Math.hypot(x - dock.x, z - dock.z);
        if (distance >= TUNING.station.undockDistance) continue;
        dockBlend = smoothstep(1 - distance / TUNING.station.undockDistance);
        dockTop = dock.height + blockerPadding + 0.01;
        // Peek in from the roomier side rather than looking through the back wall or garage roof.
        const toCenterX = (this.bounds.x0 + this.bounds.x1) / 2 - dock.x;
        const toCenterZ = (this.bounds.z0 + this.bounds.z1) / 2 - dock.z;
        const side = toCenterX * Math.cos(dock.heading) - toCenterZ * Math.sin(dock.heading);
        boomYaw += (side < 0 ? -1 : 1) * MathUtils.degToRad(105) * dockBlend;
        break;
      }
      const boom = this.boomRay.direction.set(Math.sin(boomYaw), 0, Math.cos(boomYaw));
      const height = lerp(2.45, 4.05, dockBlend) * scale;
      let reach = this.clearReach(3.35 * scale, height, targetY);
      if (dockBlend) {
        // Frame the dock and robot as one subject while still respecting taller scenery.
        reach = lerp(reach, this.clearReach(2.2 * scale, height, dockTop), dockBlend);
      }
      this.reach =
        this.snap || reach < this.reach
          ? reach
          : this.reach + (reach - this.reach) * -Math.expm1(-4 * dt);
      this.snap = false;
      this.camera.position.set(x + boom.x * this.reach, height, z + boom.z * this.reach);
      const ahead = lerp(0.32 + (0.63 * this.reach) / (3.35 * scale), 0.22, dockBlend);
      // Keep screen-up pointing along the driving axis even when the eye is off to one side.
      this.camera.up.set(-dx, 0, -dz);
      this.camera.lookAt(x - ahead * dx, targetY, z - ahead * dz);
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
