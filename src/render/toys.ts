import {
  DynamicDrawUsage,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  Scene,
  Texture,
  Vector3,
} from 'three';
import { getAsset } from '../assets/manifest';
import type { LevelDef } from '../levels/types';
import { isLooseToy, ToyWorld, type ToyBody } from '../physics/toys';
import { clamp } from '../sim/math';
import type { WorldSnapshot } from '../sim/types';
import { ModelBatch, robotAsset, type Models } from './models';

/** Draws the loose toys (balls, blocks, cars, plush) from the bodies of the physics layer. */
export class Toys {
  private readonly world: ToyWorld;
  private readonly groups: { batch: ModelBatch; toys: ToyBody[] }[] = [];
  private readonly shade: InstancedMesh | null = null;
  private readonly robotHeight: number;
  private readonly pos = new Vector3();
  private readonly quat = new Quaternion();
  private readonly size = new Vector3();
  private readonly matrix = new Matrix4();
  private readonly local = new Matrix4();
  private readonly sway = new Quaternion();
  private readonly tilt = new Vector3();
  private readonly origin = new Vector3();
  private readonly flat = new Quaternion();

  constructor(scene: Scene, level: LevelDef, templates: Models, blob: Texture) {
    this.world = new ToyWorld({
      bounds: level.sim.bounds,
      colliders: level.sim.colliders,
      placements: level.scene.props.filter(isLooseToy),
    });
    this.robotHeight = getAsset(robotAsset(level)).bbox.max[1];
    const byAsset = new Map<string, ToyBody[]>();
    for (const toy of this.world.bodies) {
      const group = byAsset.get(toy.part.asset) ?? [];
      group.push(toy);
      byAsset.set(toy.part.asset, group);
    }
    for (const [asset, toys] of byAsset)
      this.groups.push({
        // Toys move, so the baked sun shadow cannot include them; they get a soft contact shadow instead.
        batch: new ModelBatch(scene, templates.get(asset)!, toys.length, true, false),
        toys,
      });
    if (this.world.bodies.length) {
      this.shade = new InstancedMesh(
        new PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
        new MeshBasicMaterial({ map: blob, opacity: 0.5, transparent: true, depthWrite: false }),
        this.world.bodies.length,
      );
      this.shade.name = 'Toy contact';
      this.shade.instanceMatrix.setUsage(DynamicDrawUsage);
      this.shade.frustumCulled = false;
      this.shade.renderOrder = 14;
      scene.add(this.shade);
    }
    this.draw(0);
  }

  update(
    time: number,
    robot: Pick<WorldSnapshot['robot'], 'radius'>,
    dt: number,
    x: number,
    z: number,
  ): void {
    if (!this.world.bodies.length) return;
    this.world.update(dt, { x, z, radius: robot.radius, height: this.robotHeight });
    this.draw(time);
  }

  private draw(time: number): void {
    if (!this.shade) return;
    let shadows = 0;
    let index = 0;
    for (const { batch, toys } of this.groups) {
      toys.forEach((toy, i) => {
        const { body, com, scale: k } = toy;
        this.pos.set(body.position.x, body.position.y, body.position.z);
        this.quat.set(body.quaternion.x, body.quaternion.y, body.quaternion.z, body.quaternion.w);
        this.matrix.compose(this.pos, this.quat, this.size.setScalar(k));
        if (toy.part.asset === 'toy_hedgehog') {
          // A sniff and a slow breath remain visible after it is nudged.
          const a = time + (toy.home.x * 0.71 + toy.home.z * 0.89 + i * 1.3);
          this.tilt.set(1, 1 + 0.019 * Math.cos(3.1 * a), 1);
          this.sway.setFromAxisAngle(this.origin.set(1, 0, 0), -0.042 * (1 + Math.sin(2.2 * a)));
          this.local.compose(this.origin.set(0, 0, 0), this.sway, this.tilt);
          this.matrix.multiply(this.local);
        }
        this.matrix.multiply(this.local.makeTranslation(-com[0], -com[1], -com[2]));
        batch.put(i, this.matrix);

        // The contact shadow shrinks away as a toy lifts off the floor (or sits atop another).
        const lift = Math.max(0, body.position.y - toy.halfHeight);
        const size = toy.reach * 2.3 * clamp(1 - lift / 0.35, 0, 1);
        this.pos.set(body.position.x, 0.012, body.position.z);
        this.matrix.compose(this.pos, this.flat.identity(), this.size.set(size, 1, size * 0.85));
        this.shade!.setMatrixAt(index, this.matrix);
        shadows = ++index;
      });
      batch.finish(toys.length);
    }
    this.shade.count = shadows;
    this.shade.visible = shadows > 0;
    this.shade.instanceMatrix.needsUpdate = true;
  }
}
