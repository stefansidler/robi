/**
 * Loose toys: balls roll, blocks topple, cars coast and plush toys flop when the robot drives into them.
 *
 * This is a visual layer on top of the deterministic simulation. The robot is a kinematic cylinder that
 * the toys react to; walls and furniture are static boxes taken from the level's own colliders. Nothing
 * here feeds back into the sim, so levels stay winnable however the toys end up lying.
 */
import {
  Body,
  Box,
  ContactMaterial,
  Cylinder,
  GSSolver,
  Material,
  Plane,
  SAPBroadphase,
  Sphere,
  Vec3,
  World,
  type Shape,
} from 'cannon-es';
import { circleVsCollider, type Penetration } from '../sim/geometry';
import type { Collider, Rect } from '../sim/types';

type Vec3Tuple = readonly [number, number, number];
export type ToySurface = 'ball' | 'wood' | 'plush' | 'car';

export interface ToyPart {
  /** Model drawn for this body. */
  asset: string;
  /** Model origin relative to the placement (x, y, z), plus an extra yaw in radians. */
  at: readonly [number, number, number, number];
  shape: { kind: 'box'; half: Vec3Tuple } | { kind: 'sphere'; radius: number };
  /** Shape center in model space (origin = floor center of the model). */
  center: Vec3Tuple;
  /** Center of mass in model space; the shape center when omitted. Plush toys sit low to stay upright. */
  com?: Vec3Tuple;
  mass: number;
  surface: ToySurface;
}

const CUBE = 0.2025;
const cube = (asset: string, x: number, level: number, z: number, yaw: number): ToyPart => ({
  asset,
  at: [x, level * (2 * CUBE + 0.001), z, yaw],
  shape: { kind: 'box', half: [CUBE, CUBE, CUBE] },
  center: [0, CUBE, 0],
  mass: 0.5,
  surface: 'wood',
});

/** Placement asset id -> bodies that replace it. A tower is four loose cubes; everything else is one body. */
export const TOYS: Readonly<Record<string, readonly ToyPart[]>> = {
  blocks: [
    cube('block_red', -0.205, 0, -0.02, -0.06),
    cube('block_blue', 0.207, 0, 0.025, 0.09),
    cube('block_yellow', -0.075, 1, 0, 0.19),
    cube('block_green', -0.06, 2, 0.01, -0.12),
  ],
  toy_ball: [
    {
      asset: 'toy_ball',
      at: [0, 0, 0, 0],
      shape: { kind: 'sphere', radius: 0.285 },
      center: [0, 0.285, 0],
      mass: 0.35,
      surface: 'ball',
    },
  ],
  garden_ball: [
    {
      asset: 'garden_ball',
      at: [0, 0, 0, 0],
      shape: { kind: 'sphere', radius: 0.28 },
      center: [0, 0.28, 0],
      mass: 0.35,
      surface: 'ball',
    },
  ],
  toy_car: [
    {
      asset: 'toy_car',
      at: [0, 0, 0, 0],
      shape: { kind: 'box', half: [0.39, 0.2537, 0.254] },
      center: [0, 0.2537, 0],
      mass: 0.9,
      surface: 'car',
    },
  ],
  teddy: [
    {
      asset: 'teddy',
      at: [0, 0, 0, 0],
      shape: { kind: 'box', half: [0.31, 0.5, 0.24] },
      center: [0, 0.5, 0],
      com: [0, 0.34, 0],
      mass: 0.5,
      surface: 'plush',
    },
  ],
  toy_hedgehog: [
    {
      asset: 'toy_hedgehog',
      at: [0, 0, 0, 0],
      shape: { kind: 'box', half: [0.31, 0.29, 0.48] },
      center: [0, 0.29, -0.05],
      mass: 0.5,
      surface: 'plush',
    },
  ],
};

/** A placement that the physics layer takes over: it is drawn from its bodies, not as a fixed prop. */
export const isLooseToy = (p: { asset: string; movable?: boolean }) =>
  !!p.movable && p.asset in TOYS;

interface Surface {
  friction: number;
  restitution: number;
  linearDamping: number;
  angularDamping: number;
}

const SURFACES: Readonly<Record<ToySurface | 'static' | 'robot', Surface>> = {
  ball: { friction: 0.3, restitution: 0.62, linearDamping: 0.24, angularDamping: 0.3 },
  wood: { friction: 0.5, restitution: 0.2, linearDamping: 0.2, angularDamping: 0.25 },
  plush: { friction: 0.7, restitution: 0.03, linearDamping: 0.45, angularDamping: 0.5 },
  car: { friction: 0.2, restitution: 0.25, linearDamping: 0.12, angularDamping: 0.4 },
  static: { friction: 0.5, restitution: 0.5, linearDamping: 0, angularDamping: 0 },
  robot: { friction: 0.15, restitution: 0.12, linearDamping: 0, angularDamping: 0 },
};

/** Small things are scaled up from real life, so they fall and tumble faster than 9.8 u/s². */
const GRAVITY = 16;
const STEP = 1 / 120;
const MAX_SUBSTEPS = 8;
const WALL_HEIGHT = 2.5;
const TOP_SPEED = 9;
const TOP_SPIN = 22;
/** A robot that moves farther than this in one frame was moved (dock, rescue), not driven. */
const TELEPORT = 1.5;
/** Collision groups: furniture and walls never need to be tested against the (kinematic) robot. */
const TOY_GROUP = 1;
const ROBOT_GROUP = 2;
const STATIC_GROUP = 4;
const FLOOR_GROUP = 8;
/** How deep (u) a toy may sink into the robot, for how long (s), before it is squirted out sideways. */
const SQUEEZE_DEPTH = 0.06;
const SQUEEZE_TIME = 0.06;
const GHOST_TIME = 0.45;

export interface ToyRobot {
  x: number;
  z: number;
  /** Disc radius and body height of the pushing robot. */
  radius: number;
  height: number;
}

export interface ToyBody {
  readonly part: ToyPart;
  readonly scale: number;
  readonly body: Body;
  /** Model-space center of mass; the model is drawn at `body` minus this offset. */
  readonly com: Vec3Tuple;
  /** Radius of the smallest disc around the body, used for cheap robot proximity tests. */
  readonly reach: number;
  /** Half the thinnest side on the floor: the closest the body center gets to a flat robot flank. */
  readonly inner: number;
  /** Half the body's height: the lowest point of the body is its center minus this. */
  readonly halfHeight: number;
  readonly home: { x: number; y: number; z: number; yaw: number };
  /** Seconds spent sunk into the robot (pinned against something). */
  squeezed: number;
  /** Seconds left in which this toy slips through the robot after being squirted out. */
  ghost: number;
  /** Colliders within a frame's travel of the toy (refreshed every update). */
  nearby: Collider[];
}

export interface ToyWorldInput {
  bounds: Rect;
  colliders: readonly Collider[];
  placements: readonly { asset: string; x: number; z: number; rot?: number; scale?: number }[];
}

export class ToyWorld {
  readonly bodies: ToyBody[] = [];
  /** How many times a runaway toy had to be put back where it started. */
  resets = 0;
  private readonly world = new World({ gravity: new Vec3(0, -GRAVITY, 0) });
  private readonly robot = new Body({ mass: 0, type: Body.KINEMATIC });
  private robotShape: { radius: number; height: number } | null = null;
  private last: { x: number; z: number } | null = null;
  private readonly bounds: Rect;
  private readonly colliders: readonly Collider[];
  private readonly penetration: Penetration = { nx: 0, nz: 0, depth: 0 };

  constructor({ bounds, colliders, placements }: ToyWorldInput) {
    this.bounds = bounds;
    this.colliders = colliders;
    const world = this.world;
    world.allowSleep = true;
    world.broadphase = new SAPBroadphase(world);
    const solver = world.solver as GSSolver;
    solver.iterations = 14;
    solver.tolerance = 1e-4;

    const materials = new Map<string, Material>();
    for (const name of Object.keys(SURFACES)) materials.set(name, new Material(name));
    const names = [...materials.keys()];
    for (const a of names)
      for (const b of names) {
        if (a > b) continue;
        const sa = SURFACES[a as keyof typeof SURFACES];
        const sb = SURFACES[b as keyof typeof SURFACES];
        world.addContactMaterial(
          new ContactMaterial(materials.get(a)!, materials.get(b)!, {
            friction: Math.sqrt(sa.friction * sb.friction),
            restitution: Math.sqrt(sa.restitution * sb.restitution),
            contactEquationStiffness: 1e7,
            contactEquationRelaxation: 3,
            frictionEquationStiffness: 1e7,
            frictionEquationRelaxation: 3,
          }),
        );
      }
    const staticMaterial = materials.get('static')!;

    const floor = new Body({
      mass: 0,
      material: staticMaterial,
      collisionFilterGroup: FLOOR_GROUP,
      collisionFilterMask: TOY_GROUP,
    });
    floor.addShape(new Plane());
    floor.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    world.addBody(floor);
    const addStatic = (shape: Shape, x: number, y: number, z: number, rot = 0) => {
      const wall = new Body({
        mass: 0,
        material: staticMaterial,
        collisionFilterGroup: STATIC_GROUP,
        collisionFilterMask: TOY_GROUP,
      });
      wall.addShape(shape);
      wall.position.set(x, y, z);
      wall.quaternion.setFromAxisAngle(new Vec3(0, 1, 0), rot);
      world.addBody(wall);
    };
    const hy = WALL_HEIGHT / 2;
    const { x0, x1, z0, z1 } = bounds;
    const midX = (x0 + x1) / 2;
    const midZ = (z0 + z1) / 2;
    const halfX = (x1 - x0) / 2 + 1;
    const halfZ = (z1 - z0) / 2 + 1;
    addStatic(new Box(new Vec3(0.5, hy, halfZ)), x0 - 0.5, hy, midZ);
    addStatic(new Box(new Vec3(0.5, hy, halfZ)), x1 + 0.5, hy, midZ);
    addStatic(new Box(new Vec3(halfX, hy, 0.5)), midX, hy, z0 - 0.5);
    addStatic(new Box(new Vec3(halfX, hy, 0.5)), midX, hy, z1 + 0.5);
    for (const c of colliders) {
      if (c.kind === 'circle') addStatic(new Cylinder(c.r, c.r, WALL_HEIGHT, 12), c.x, hy, c.z);
      else addStatic(new Box(new Vec3(c.hw, hy, c.hd)), c.x, hy, c.z, c.rot);
    }

    this.robot.material = materials.get('robot')!;
    this.robot.collisionFilterGroup = ROBOT_GROUP;
    this.robot.collisionFilterMask = TOY_GROUP;
    world.addBody(this.robot);

    for (const placement of placements) {
      const parts = TOYS[placement.asset];
      if (!parts) continue;
      const k = placement.scale ?? 1;
      const yaw = placement.rot ?? 0;
      const cs = Math.cos(yaw);
      const sn = Math.sin(yaw);
      for (const part of parts) {
        const com = part.com ?? part.center;
        const modelYaw = yaw + part.at[3];
        const mc = Math.cos(modelYaw);
        const ms = Math.sin(modelYaw);
        // three.js rotation.y maps local +X to (cos, -sin) and local +Z to (sin, cos) in world (x, z).
        const ox = placement.x + k * (part.at[0] * cs + part.at[2] * sn);
        const oz = placement.z + k * (-part.at[0] * sn + part.at[2] * cs);
        const body = new Body({
          mass: part.mass * k * k * k,
          material: materials.get(part.surface)!,
          linearDamping: SURFACES[part.surface].linearDamping,
          angularDamping: SURFACES[part.surface].angularDamping,
          collisionFilterGroup: TOY_GROUP,
          collisionFilterMask: -1,
          allowSleep: true,
          sleepSpeedLimit: 0.12,
          sleepTimeLimit: 0.45,
        });
        const offset = new Vec3(
          (part.center[0] - com[0]) * k,
          (part.center[1] - com[1]) * k,
          (part.center[2] - com[2]) * k,
        );
        let reach: number;
        let inner: number;
        let halfHeight: number;
        if (part.shape.kind === 'sphere') {
          body.addShape(new Sphere(part.shape.radius * k), offset);
          reach = inner = halfHeight = part.shape.radius * k;
        } else {
          const [bx, by, bz] = part.shape.half;
          body.addShape(new Box(new Vec3(bx * k, by * k, bz * k)), offset);
          reach = Math.hypot(bx, bz) * k;
          inner = Math.min(bx, bz) * k;
          halfHeight = by * k;
        }
        body.position.set(
          ox + k * (com[0] * mc + com[2] * ms),
          part.at[1] * k + com[1] * k,
          oz + k * (-com[0] * ms + com[2] * mc),
        );
        body.quaternion.setFromAxisAngle(new Vec3(0, 1, 0), modelYaw);
        world.addBody(body);
        // Everything starts at rest, even a tower of loose cubes.
        body.sleep();
        this.bodies.push({
          part,
          scale: k,
          body,
          com,
          reach,
          inner,
          halfHeight,
          squeezed: 0,
          ghost: 0,
          nearby: [],
          home: { x: body.position.x, y: body.position.y, z: body.position.z, yaw: modelYaw },
        });
      }
    }
    world.addEventListener('preStep', () => this.steerCars());
  }

  /** True while any toy is moving. */
  get busy(): boolean {
    return this.bodies.some((t) => t.body.sleepState !== Body.SLEEPING);
  }

  /** Advance by `dt` seconds with the robot (if any) at its current drawn position. */
  update(dt: number, robot: ToyRobot | null): void {
    if (!robot) {
      this.last = null;
      return;
    }
    const fresh = this.last === null;
    const previous = this.last ?? robot;
    this.last = { x: robot.x, z: robot.z };
    this.shapeRobot(robot);
    if (dt <= 0 || !this.bodies.length) {
      this.placeRobot(robot.x, robot.z, 0, 0);
      return;
    }
    const jump = Math.hypot(robot.x - previous.x, robot.z - previous.z);
    const teleported = fresh || jump > TELEPORT;
    const near = this.bodies.some(
      ({ body, reach }) =>
        Math.hypot(body.position.x - robot.x, body.position.z - robot.z) <
        robot.radius + reach + 0.5,
    );
    if (!near && !this.busy) {
      this.placeRobot(robot.x, robot.z, 0, 0);
      return;
    }
    const frame = Math.min(dt, STEP * MAX_SUBSTEPS);
    const steps = Math.max(1, Math.ceil(frame / STEP - 1e-6));
    const h = frame / steps;
    const vx = teleported ? 0 : (robot.x - previous.x) / frame;
    const vz = teleported ? 0 : (robot.z - previous.z) / frame;
    const speed = Math.hypot(vx, vz);
    this.gatherNearby();
    for (let i = 1; i <= steps; i++) {
      const f = teleported ? 1 : i / steps;
      this.placeRobot(
        previous.x + (robot.x - previous.x) * f,
        previous.z + (robot.z - previous.z) * f,
        vx,
        vz,
      );
      if (speed > 0.02 || teleported) this.wakeNear(robot);
      this.world.step(h);
      this.keepInside(robot, h, vx, vz);
    }
  }

  private shapeRobot(robot: ToyRobot): void {
    const now = this.robotShape;
    if (now && now.radius === robot.radius && now.height === robot.height) return;
    this.robotShape = { radius: robot.radius, height: robot.height };
    for (const shape of [...this.robot.shapes]) this.robot.removeShape(shape);
    this.robot.addShape(new Cylinder(robot.radius, robot.radius, robot.height, 20));
  }

  private placeRobot(x: number, z: number, vx: number, vz: number): void {
    const height = this.robotShape?.height ?? 0.4;
    this.robot.position.set(x, height / 2, z);
    this.robot.velocity.set(vx, 0, vz);
  }

  /** A sleeping toy ignores a slowly creeping robot, so wake whatever the robot is touching. */
  private wakeNear(robot: ToyRobot): void {
    for (const { body, reach } of this.bodies) {
      if (body.sleepState !== Body.SLEEPING) continue;
      const d = Math.hypot(body.position.x - robot.x, body.position.z - robot.z);
      if (d < robot.radius + reach + 0.04) body.wakeUp();
    }
  }

  /** Wheels grip sideways and roll lengthwise: keep a car's sliding mostly along its own axis. */
  private steerCars(): void {
    for (const { part, body } of this.bodies) {
      if (part.surface !== 'car' || body.sleepState === Body.SLEEPING) continue;
      const q = body.quaternion;
      // Local +Z (sideways for the car) rotated into the world, flattened onto the floor.
      const sx = 2 * (q.x * q.z + q.w * q.y);
      const sz = 1 - 2 * (q.x * q.x + q.y * q.y);
      const len = Math.hypot(sx, sz);
      if (len < 1e-6) continue;
      const nx = sx / len;
      const nz = sz / len;
      const side = body.velocity.x * nx + body.velocity.z * nz;
      const grip = 1 - Math.exp(-14 * STEP);
      body.velocity.x -= nx * side * grip;
      body.velocity.z -= nz * side * grip;
    }
  }

  private gatherNearby(): void {
    for (const toy of this.bodies) {
      if (toy.body.sleepState === Body.SLEEPING) continue;
      const { x, z } = toy.body.position;
      const range = toy.reach + 1.2;
      toy.nearby.length = 0;
      for (const c of this.colliders) {
        const size = c.kind === 'circle' ? c.r : Math.hypot(c.hw, c.hd);
        if (Math.hypot(c.x - x, c.z - z) - size < range) toy.nearby.push(c);
      }
    }
  }

  /** True when a toy centered at (x, z) would stand clear of the level edge and the furniture around it. */
  private open(toy: ToyBody, x: number, z: number): boolean {
    const { x0, x1, z0, z1 } = this.bounds;
    if (x < x0 + toy.inner || x > x1 - toy.inner || z < z0 + toy.inner || z > z1 - toy.inner)
      return false;
    return !toy.nearby.some((c) => circleVsCollider(x, z, toy.inner, c, this.penetration));
  }

  /** Limits speeds, rescues runaway toys and squirts out any toy the robot is squashing into a wall. */
  private keepInside(robot: ToyRobot, h: number, vx: number, vz: number): void {
    const { x0, x1, z0, z1 } = this.bounds;
    for (const [index, toy] of this.bodies.entries()) {
      const { body, home } = toy;
      if (body.sleepState === Body.SLEEPING) continue;
      const v = body.velocity;
      const speed = Math.hypot(v.x, v.y, v.z);
      if (speed > TOP_SPEED) v.scale(TOP_SPEED / speed, v);
      const w = body.angularVelocity;
      const spin = Math.hypot(w.x, w.y, w.z);
      if (spin > TOP_SPIN) w.scale(TOP_SPIN / spin, w);
      const p = body.position;
      // Walls and furniture always win: a toy shoved into one by the robot is pushed back out.
      for (const c of toy.nearby) {
        const pen = circleVsCollider(p.x, p.z, toy.inner, c, this.penetration);
        if (!pen || pen.depth < 0.01) continue;
        p.x += pen.nx * pen.depth;
        p.z += pen.nz * pen.depth;
        const into = v.x * pen.nx + v.z * pen.nz;
        if (into < 0) {
          v.x -= into * pen.nx;
          v.z -= into * pen.nz;
        }
      }
      if (p.x < x0 + toy.inner) {
        p.x = x0 + toy.inner;
        if (v.x < 0) v.x = 0;
      } else if (p.x > x1 - toy.inner) {
        p.x = x1 - toy.inner;
        if (v.x > 0) v.x = 0;
      }
      if (p.z < z0 + toy.inner) {
        p.z = z0 + toy.inner;
        if (v.z < 0) v.z = 0;
      } else if (p.z > z1 - toy.inner) {
        p.z = z1 - toy.inner;
        if (v.z > 0) v.z = 0;
      }
      let outside = p.y < -0.5 || p.y > 6;
      if (!outside)
        for (const c of toy.nearby) {
          const pen = circleVsCollider(p.x, p.z, 0.05, c, this.penetration);
          if (pen && pen.depth > 0.05) {
            outside = true;
            break;
          }
        }
      if (outside) {
        body.position.set(home.x, home.y, home.z);
        body.quaternion.setFromAxisAngle(new Vec3(0, 1, 0), home.yaw);
        v.setZero();
        w.setZero();
        body.sleep();
        toy.squeezed = toy.ghost = 0;
        body.collisionFilterMask = -1;
        this.resets++;
        continue;
      }

      const dx = p.x - robot.x;
      const dz = p.z - robot.z;
      const d = Math.hypot(dx, dz);
      const sunk = robot.radius + toy.inner - d;
      if (toy.ghost > 0) {
        toy.ghost -= h;
        const over = d < robot.radius && p.y - toy.halfHeight > robot.height + 0.02 && v.y < 0;
        // Land on the robot when hopping over it; otherwise stay a ghost while it still overlaps the toy.
        if (over) toy.ghost = 0;
        else if (toy.ghost <= 0 && sunk > -0.02) toy.ghost = 0.1;
        if (toy.ghost <= 0) body.collisionFilterMask = -1;
        continue;
      }
      toy.squeezed =
        sunk > SQUEEZE_DEPTH && p.y - toy.halfHeight < robot.height - 0.05 ? toy.squeezed + h : 0;
      if (toy.squeezed < SQUEEZE_TIME) continue;

      // Pinned between the robot and a wall: pop out sideways (and up) instead of being ground into it.
      toy.squeezed = 0;
      toy.ghost = GHOST_TIME;
      body.collisionFilterMask = TOY_GROUP | FLOOR_GROUP;
      const moving = Math.hypot(vx, vz) > 0.1;
      let sx = moving ? -vz : -dz;
      let sz = moving ? vx : dx;
      const sl = Math.hypot(sx, sz) || 1;
      sx /= sl;
      sz /= sl;
      const side = sx * dx + sz * dz;
      let sign = Math.abs(side) > 0.03 ? Math.sign(side) : index % 2 ? 1 : -1;
      if (!this.open(toy, p.x + sx * sign * 0.4, p.z + sz * sign * 0.4)) {
        sign = this.open(toy, p.x - sx * sign * 0.4, p.z - sz * sign * 0.4) ? -sign : 0;
      }
      // Wedged into a corner: hop right over the robot instead.
      if (sign === 0) v.set(0, 5.5, 0);
      else v.set(sx * sign * 3, 3.6, sz * sign * 3);
      w.set(sz * (sign || 1) * 4, 0, -sx * (sign || 1) * 4);
    }
  }
}
