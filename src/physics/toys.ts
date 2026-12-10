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
    cube('block_red', -0.22, 0, -0.02, -0.06),
    cube('block_blue', 0.222, 0, 0.025, 0.09),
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
/** Overlap (u) the contact solver may leave before a toy is moved out by hand. */
const SLOP = 0.004;
/** Top sideways speed (u/s) of a toy squeezed out between the robot and a wall. */
const SQUIRT = 2.5;
/** Step (rad) and range of the search for a free spot around the robot for a squeezed toy. */
const RIM_STEP = Math.PI / 90;
const RIM_STEPS = 90;
/** Toys sunk into each other deeper than this are pulled apart by hand; shallower is left to contacts. */
const PAIR_SLOP = 0.02;
/** Overlap the hand-made separation leaves, so the contact solver still sees the toys touching. */
const PAIR_REST = 0.004;
/** Rounds of robot, toy and wall corrections per physics step. */
const PASSES = 8;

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
  home: { x: number; y: number; z: number; yaw: number };
}

/** A toy as the overlap solver sees it: exact shape plus its pose while being constrained. */
interface Solid {
  readonly toy: ToyBody;
  /** Ball radius (0 for a box) or the scaled box half extents. */
  readonly radius: number;
  readonly half: Vec3 | null;
  /** Shape center relative to the body (center of mass), in body space. */
  readonly offset: Vec3;
  /** Farthest any point of the shape gets from its center. */
  readonly span: number;
  /** World shape center and box half axes (unit axis times half extent), set by `measure`. */
  readonly c: Vec3;
  readonly ax: readonly [Vec3, Vec3, Vec3];
  /** Position at the start of the current correction. */
  readonly from: Vec3;
  /** Colliders around the toy, gathered when it was at `nearAt`. */
  nearby: Collider[];
  nearAt: { x: number; z: number } | null;
  /** Taking part in this substep's constraints, and whether the robot touched it. */
  active: boolean;
  pushed: boolean;
}

interface Contact {
  depth: number;
  /** Unit direction from the first solid to the second. */
  nx: number;
  ny: number;
  nz: number;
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
  private readonly solids: Solid[] = [];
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
        let radius = 0;
        let half: Vec3 | null = null;
        let span: number;
        if (part.shape.kind === 'sphere') {
          radius = part.shape.radius * k;
          body.addShape(new Sphere(radius), offset);
          reach = inner = halfHeight = span = radius;
        } else {
          const [bx, by, bz] = part.shape.half;
          half = new Vec3(bx * k, by * k, bz * k);
          body.addShape(new Box(half), offset);
          reach = Math.hypot(bx, bz) * k;
          inner = Math.min(bx, bz) * k;
          halfHeight = by * k;
          span = Math.hypot(bx, by, bz) * k;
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
        const toy: ToyBody = {
          part,
          scale: k,
          body,
          com,
          reach,
          inner,
          halfHeight,
          home: { x: body.position.x, y: body.position.y, z: body.position.z, yaw: modelYaw },
        };
        this.bodies.push(toy);
        this.solids.push({
          toy,
          radius,
          half,
          offset,
          span,
          c: new Vec3(),
          ax: [new Vec3(), new Vec3(), new Vec3()],
          from: new Vec3(),
          nearby: [],
          nearAt: null,
          active: false,
          pushed: false,
        });
      }
    }
    // A toy placed touching a bush or a wall starts just clear of it, instead of hopping on first touch.
    for (const s of this.solids) {
      this.gather(s);
      this.measure(s);
      this.clearWalls(s);
      const p = s.toy.body.position;
      s.toy.home = { ...s.toy.home, x: p.x, z: p.z };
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
    this.gatherNearby(robot);
    const at: ToyRobot = { ...robot };
    for (let i = 1; i <= steps; i++) {
      const f = teleported ? 1 : i / steps;
      at.x = previous.x + (robot.x - previous.x) * f;
      at.z = previous.z + (robot.z - previous.z) * f;
      this.placeRobot(at.x, at.z, vx, vz);
      if (speed > 0.02 || teleported) this.wakeNear(robot);
      this.world.step(h);
      this.keepInside(at, vx, vz, h);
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

  /** Refreshes the walls and furniture around every toy that may move this frame. */
  private gatherNearby(robot: ToyRobot): void {
    for (const s of this.solids) {
      const { x, z } = s.toy.body.position;
      const close = Math.hypot(x - robot.x, z - robot.z) < robot.radius + s.span + 1;
      if (s.toy.body.sleepState === Body.SLEEPING && !close) continue;
      if (s.nearAt && Math.hypot(x - s.nearAt.x, z - s.nearAt.z) < 0.5) continue;
      this.gather(s);
    }
  }

  private gather(s: Solid): void {
    const { x, z } = s.toy.body.position;
    // Wide enough for a frame of travel plus a slide halfway around the robot.
    const range = s.span + 3;
    s.nearAt = { x, z };
    s.nearby = this.colliders.filter((c) => {
      const size = c.kind === 'circle' ? c.r : Math.hypot(c.hw, c.hd);
      return Math.hypot(c.x - x, c.z - z) - size < range;
    });
  }

  private readonly unit = new Vec3();

  private measure(s: Solid): void {
    const { body } = s.toy;
    const q = body.quaternion;
    q.vmult(s.offset, s.c);
    s.c.vadd(body.position, s.c);
    if (!s.half) return;
    q.vmult(this.unit.set(s.half.x, 0, 0), s.ax[0]);
    q.vmult(this.unit.set(0, s.half.y, 0), s.ax[1]);
    q.vmult(this.unit.set(0, 0, s.half.z), s.ax[2]);
  }

  /** How far a measured toy reaches from its center along the direction (nx, ny, nz). */
  private extent(s: Solid, nx: number, nz: number, ny = 0): number {
    if (!s.half) return s.radius;
    let sum = 0;
    for (const a of s.ax) sum += Math.abs(a.x * nx + a.y * ny + a.z * nz);
    return sum;
  }

  /** Height of the lowest point of a measured toy. */
  private bottom(s: Solid): number {
    return s.c.y - this.extent(s, 0, 0, 1);
  }

  private shift(s: Solid, dx: number, dy: number, dz: number): void {
    const p = s.toy.body.position;
    p.set(p.x + dx, p.y + dy, p.z + dz);
    s.c.set(s.c.x + dx, s.c.y + dy, s.c.z + dz);
  }

  /** Deepest overlap with walls, furniture or the level edge if a measured toy were centered at (x, z). */
  private wallDepth(s: Solid, x: number, z: number): number {
    const { x0, x1, z0, z1 } = this.bounds;
    const ex = this.extent(s, 1, 0);
    const ez = this.extent(s, 0, 1);
    let worst = Math.max(x0 + ex - x, x - (x1 - ex), z0 + ez - z, z - (z1 - ez));
    for (const c of s.nearby) {
      const pen = circleVsCollider(x, z, s.span, c, this.penetration);
      if (pen) worst = Math.max(worst, this.extent(s, pen.nx, pen.nz) - s.span + pen.depth);
    }
    return worst;
  }

  /** Walls always win: moves a measured toy out of walls, furniture and the level edge. */
  private clearWalls(s: Solid): boolean {
    const c = s.c;
    const v = s.toy.body.velocity;
    let moved = false;
    for (const col of s.nearby) {
      const pen = circleVsCollider(c.x, c.z, s.span, col, this.penetration);
      if (!pen) continue;
      const { nx, nz } = pen;
      const depth = this.extent(s, nx, nz) - s.span + pen.depth;
      if (depth <= SLOP) continue;
      this.shift(s, nx * depth, 0, nz * depth);
      const into = v.x * nx + v.z * nz;
      if (into < 0) v.set(v.x - into * nx, v.y, v.z - into * nz);
      moved = true;
    }
    const { x0, x1, z0, z1 } = this.bounds;
    const ex = this.extent(s, 1, 0);
    const ez = this.extent(s, 0, 1);
    const x = Math.min(Math.max(c.x, x0 + ex), x1 - ex);
    const z = Math.min(Math.max(c.z, z0 + ez), z1 - ez);
    if (Math.abs(x - c.x) > SLOP || Math.abs(z - c.z) > SLOP) {
      if (x !== c.x && Math.sign(v.x) === Math.sign(c.x - x)) v.x = 0;
      if (z !== c.z && Math.sign(v.z) === Math.sign(c.z - z)) v.z = 0;
      this.shift(s, x - c.x, 0, z - c.z);
      moved = true;
    }
    return moved;
  }

  /** Lifts a measured toy that sank into the floor. */
  private clearFloor(s: Solid): void {
    const sink = -this.bottom(s);
    if (sink <= SLOP) return;
    this.shift(s, 0, sink, 0);
    const v = s.toy.body.velocity;
    if (v.y < 0) v.y = 0;
  }

  private readonly reachIn = { nx: 0, nz: 0, side: 0, up: 0 };

  /**
   * How far a measured toy reaches into the robot: sideways along `reachIn` (unit, robot -> toy) and from
   * above. False when apart, or when the toy rests on top of the robot.
   */
  private inRobot(s: Solid, robot: ToyRobot, vx: number, vz: number): boolean {
    const out = this.reachIn;
    const c = s.c;
    let dx = c.x - robot.x;
    let dz = c.z - robot.z;
    let d = Math.hypot(dx, dz);
    if (d < 1e-6) {
      // Dead center: leave the way the robot is going.
      dx = vx;
      dz = vz;
      const l = Math.hypot(dx, dz);
      if (l < 1e-6) [dx, dz] = [1, 0];
      else [dx, dz] = [dx / l, dz / l];
      d = 0;
    } else {
      dx /= d;
      dz /= d;
    }
    out.nx = dx;
    out.nz = dz;
    out.side = robot.radius + this.extent(s, dx, dz) - d;
    out.up = robot.height - this.bottom(s);
    return out.side > SLOP && out.up > SLOP;
  }

  /** Moves a measured toy out of the robot, the shorter way: sideways, or up onto its lid. */
  private pushFromRobot(s: Solid, vx: number, vz: number): void {
    const { nx, nz, side, up } = this.reachIn;
    const v = s.toy.body.velocity;
    s.pushed = true;
    if (up < side) {
      this.lift(s, up);
      if (v.y < 0) v.y = 0;
      return;
    }
    this.shift(s, nx * side, 0, nz * side);
    // The robot carries it along at least as fast as it is pushing.
    const push = vx * nx + vz * nz;
    const along = v.x * nx + v.z * nz;
    if (along < push) v.set(v.x + (push - along) * nx, v.y, v.z + (push - along) * nz);
  }

  private readonly contact: Contact = { depth: 0, nx: 0, ny: 0, nz: 0 };
  private readonly axis = new Vec3();

  /**
   * Exact overlap of two measured toys, with `a` moved by (dx, dz): the shortest way to pull them apart
   * (separating axes for two boxes). Depth is zero or less when they are apart.
   */
  private overlap(a: Solid, b: Solid, dx = 0, dz = 0): Contact {
    const out = this.contact;
    const tx = b.c.x - a.c.x - dx;
    const ty = b.c.y - a.c.y;
    const tz = b.c.z - a.c.z - dz;
    const dist = Math.hypot(tx, ty, tz);
    out.depth = a.span + b.span - dist;
    if (out.depth <= 0) return out;
    if (!a.half && !b.half) {
      const l = dist || 1;
      [out.nx, out.ny, out.nz] = dist ? [tx / l, ty / l, tz / l] : [0, 1, 0];
      return out;
    }
    if (!a.half || !b.half) {
      // Ball against box: from the closest point of the box to the ball center.
      const [ball, box, sign] = a.half ? [b, a, 1] : [a, b, -1];
      // Ball center relative to the box center.
      const rx = sign * tx;
      const ry = sign * ty;
      const rz = sign * tz;
      let ox = 0;
      let oy = 0;
      let oz = 0;
      let inside = Infinity;
      let face: Vec3 | null = null;
      let faceSign = 1;
      for (const axis of box.ax) {
        const h = axis.length();
        const u = (rx * axis.x + ry * axis.y + rz * axis.z) / h;
        const clamped = Math.max(-h, Math.min(h, u));
        const k = (u - clamped) / h;
        ox += axis.x * k;
        oy += axis.y * k;
        oz += axis.z * k;
        if (h - Math.abs(u) < inside) {
          inside = h - Math.abs(u);
          face = axis;
          faceSign = u < 0 ? -1 : 1;
        }
      }
      const outside = Math.hypot(ox, oy, oz);
      if (outside > 1e-9) {
        out.depth = ball.radius - outside;
        [out.nx, out.ny, out.nz] = [ox / outside, oy / outside, oz / outside];
      } else {
        out.depth = ball.radius + inside;
        const h = face!.length();
        [out.nx, out.ny, out.nz] = [
          (face!.x / h) * faceSign,
          (face!.y / h) * faceSign,
          (face!.z / h) * faceSign,
        ];
      }
      // That points box -> ball; flip it when the ball is `a`.
      if (sign === -1) [out.nx, out.ny, out.nz] = [-out.nx, -out.ny, -out.nz];
      return out;
    }
    let best = Infinity;
    const L = this.axis;
    const test = (x: number, y: number, z: number): boolean => {
      const len = Math.hypot(x, y, z);
      if (len < 1e-6) return true;
      x /= len;
      y /= len;
      z /= len;
      const t = tx * x + ty * y + tz * z;
      const depth = this.extent(a, x, z, y) + this.extent(b, x, z, y) - Math.abs(t);
      if (depth < best) {
        best = depth;
        const sign = t < 0 ? -1 : 1;
        L.set(x * sign, y * sign, z * sign);
      }
      return depth > 0;
    };
    for (const s of [a, b]) for (const u of s.ax) if (!test(u.x, u.y, u.z)) return this.apart(out);
    for (const u of a.ax)
      for (const w of b.ax)
        if (!test(u.y * w.z - u.z * w.y, u.z * w.x - u.x * w.z, u.x * w.y - u.y * w.x))
          return this.apart(out);
    out.depth = best;
    [out.nx, out.ny, out.nz] = [L.x, L.y, L.z];
    return out;
  }

  private apart(out: Contact): Contact {
    out.depth = 0;
    return out;
  }

  /** Pulls apart two toys sunk deep into each other, sharing the move by weight. */
  private separate(a: Solid, b: Solid): boolean {
    const { depth, nx, ny, nz } = this.overlap(a, b);
    if (depth <= PAIR_SLOP) return false;
    const wa = a.toy.body.invMass;
    const wb = b.toy.body.invMass;
    const fix = (depth - PAIR_REST) / (wa + wb);
    this.shift(a, -nx * fix * wa, -ny * fix * wa, -nz * fix * wa);
    this.shift(b, nx * fix * wb, ny * fix * wb, nz * fix * wb);
    // Stop them closing in again, like a dead-soft knock.
    const va = a.toy.body.velocity;
    const vb = b.toy.body.velocity;
    const closing = (va.x - vb.x) * nx + (va.y - vb.y) * ny + (va.z - vb.z) * nz;
    if (closing > 0) {
      const j = closing / (wa + wb);
      va.set(va.x - nx * j * wa, va.y - ny * j * wa, va.z - nz * j * wa);
      vb.set(vb.x + nx * j * wb, vb.y + ny * j * wb, vb.z + nz * j * wb);
    }
    for (const s of [a, b])
      if (!s.active) {
        s.active = true;
        s.toy.body.wakeUp();
      }
    return true;
  }

  /** Deepest overlap with any other toy if a measured toy were moved by (dx, dz). */
  private crowdDepth(s: Solid, dx: number, dz: number): number {
    let worst = 0;
    for (const other of this.solids)
      if (other !== s) worst = Math.max(worst, this.overlap(s, other, dx, dz).depth);
    return worst;
  }

  /**
   * Limits speeds, keeps toys out of the robot, out of walls and out of each other, and rescues
   * runaway toys.
   *
   * The robot never yields to a toy, and neither do walls: a toy caught between them, or between the
   * robot and a toy that cannot move, is squeezed out sideways around the robot, or, when it is boxed
   * in, rides up onto the robot instead.
   */
  private keepInside(robot: ToyRobot, vx: number, vz: number, h: number): void {
    const solids = this.solids;
    for (const s of solids) {
      const { body } = s.toy;
      const p = body.position;
      s.pushed = false;
      s.active =
        body.sleepState !== Body.SLEEPING ||
        Math.hypot(p.x - robot.x, p.z - robot.z) < robot.radius + s.span + SLOP;
      this.measure(s);
      if (!s.active) continue;
      const v = body.velocity;
      const w = body.angularVelocity;
      const speed = Math.hypot(v.x, v.y, v.z);
      if (speed > TOP_SPEED) v.scale(TOP_SPEED / speed, v);
      const spin = Math.hypot(w.x, w.y, w.z);
      if (spin > TOP_SPIN) w.scale(TOP_SPIN / spin, w);
      s.from.copy(p);
      this.clearFloor(s);
    }

    if (!this.solve(robot, vx, vz)) {
      // A toy the robot shoves into a row that cannot give slips out of the row, and then the row relaxes.
      let freed = false;
      for (const s of solids)
        if (s.active && s.pushed) {
          this.squeezeOut(s, robot, vx, vz, h);
          freed = true;
        }
      if (freed) this.solve(robot, vx, vz);
    }

    for (const s of solids) {
      if (!s.active) continue;
      if (this.inRobot(s, robot, vx, vz) || (s.pushed && this.crowdDepth(s, 0, 0) > PAIR_SLOP))
        this.squeezeOut(s, robot, vx, vz, h);
      const { body, home } = s.toy;
      const p = body.position;
      if (body.sleepState === Body.SLEEPING && !p.almostEquals(s.from, 1e-6)) body.wakeUp();
      let outside = p.y < -0.5 || p.y > 6;
      if (!outside)
        for (const c of s.nearby) {
          const pen = circleVsCollider(p.x, p.z, 0.05, c, this.penetration);
          if (pen && pen.depth > 0.05) {
            outside = true;
            break;
          }
        }
      if (outside) {
        body.position.set(home.x, home.y, home.z);
        body.quaternion.setFromAxisAngle(new Vec3(0, 1, 0), home.yaw);
        body.velocity.setZero();
        body.angularVelocity.setZero();
        body.sleep();
        this.resets++;
      }
    }
  }

  /** Rounds of pushing toys out of the robot, out of each other, and out of walls and the floor; false if they never settle. */
  private solve(robot: ToyRobot, vx: number, vz: number): boolean {
    const solids = this.solids;
    for (let pass = 0; pass < PASSES; pass++) {
      let moved = false;
      for (const s of solids)
        if (s.active && this.inRobot(s, robot, vx, vz)) {
          this.pushFromRobot(s, vx, vz);
          moved = true;
        }
      for (let i = 0; i < solids.length; i++)
        for (let j = i + 1; j < solids.length; j++)
          if ((solids[i].active || solids[j].active) && this.separate(solids[i], solids[j]))
            moved = true;
      for (const s of solids)
        if (s.active) {
          if (this.clearWalls(s)) moved = true;
          this.clearFloor(s);
        }
      if (!moved) return true;
    }
    return false;
  }

  /**
   * A measured toy is pinned between the robot and a wall or another toy. Slide it around the robot to
   * the nearest free spot, or lift it onto the robot if that is the shorter move (a corner).
   */
  private squeezeOut(s: Solid, robot: ToyRobot, vx: number, vz: number, h: number): void {
    const v = s.toy.body.velocity;
    const c = s.c;
    this.inRobot(s, robot, vx, vz);
    const { nx, nz } = this.reachIn;
    const up = robot.height - this.bottom(s);
    const angle = Math.atan2(nz, nx);
    // Keep going the way it is already off the robot's path; a dead-center toy picks a side by its place.
    const cross = vx * nz - vz * nx;
    const prefer =
      Math.abs(cross) > 0.05 * Math.hypot(vx, vz)
        ? Math.sign(cross)
        : s.toy.home.x + s.toy.home.z > 0
          ? 1
          : -1;
    let best: { x: number; z: number; move: number } | null = null;
    for (let k = 0; k <= RIM_STEPS && !best; k++)
      for (const sign of k ? [prefer, -prefer] : [1]) {
        const a = angle + sign * k * RIM_STEP;
        const ux = Math.cos(a);
        const uz = Math.sin(a);
        const r = robot.radius + this.extent(s, ux, uz) + SLOP;
        const x = robot.x + ux * r;
        const z = robot.z + uz * r;
        if (this.wallDepth(s, x, z) > SLOP) continue;
        if (this.crowdDepth(s, x - c.x, z - c.z) > PAIR_SLOP) continue;
        best = { x, z, move: Math.hypot(x - c.x, z - c.z) };
        break;
      }
    if (best && best.move < Math.max(up, 0) + 0.05) {
      const dx = best.x - c.x;
      const dz = best.z - c.z;
      this.shift(s, dx, 0, dz);
      // Squeezed out like a pip: it shoots off sideways.
      const speed = Math.min(best.move / h, SQUIRT) / (best.move || 1);
      v.set(dx * speed, Math.max(v.y, 0), dz * speed);
      return;
    }
    if (up > 0) this.lift(s, up + SLOP);
    v.set(vx, Math.max(v.y, 0), vz);
  }

  /** Raises a measured toy together with everything stacked on it, so a tower rides up whole. */
  private lift(s: Solid, dy: number): void {
    const stack = [s];
    this.shift(s, 0, dy, 0);
    for (let i = 0; i < stack.length; i++)
      for (const other of this.solids) {
        if (stack.includes(other)) continue;
        if (this.overlap(stack[i], other).depth <= PAIR_SLOP) continue;
        this.shift(other, 0, dy, 0);
        if (!other.active) {
          other.active = true;
          other.toy.body.wakeUp();
        }
        stack.push(other);
      }
  }
}
