import {
  DynamicDrawUsage,
  InstancedMesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  Scene,
  Texture,
} from 'three';
import { ASSET, collectibleAssetId } from '../assets/names';
import type { LevelDef } from '../levels/types';
import { clamp, lerp } from '../sim/math';
import { createRng } from '../sim/rng';
import type { SimEvent, WorldSnapshot } from '../sim/types';
import { ModelBatch, type Models } from './models';

interface Item {
  index: number;
  star: boolean;
  id: string;
  phase: number;
  dust: boolean;
  radius: number;
  picked: number;
}

export class Items {
  private readonly groups: { batch: ModelBatch; items: Item[] }[] = [];
  private readonly byId = new Map<string, Item>();
  private readonly shade: InstancedMesh;
  private readonly pose = new Object3D();

  constructor(scene: Scene, level: LevelDef, templates: Models, blob: Texture) {
    const groups = new Map<string, Item[]>(),
      rng = createRng(0xc0c0a);
    const add = (
      asset: string,
      i: number,
      star: boolean,
      id: string,
      dust: boolean,
      radius: number,
    ) => {
      const group = groups.get(asset) ?? [];
      const item = {
        index: i,
        star,
        id,
        dust,
        radius,
        phase: rng.range(0, 6.28),
        picked: -Infinity,
      };
      this.byId.set(id, item);
      group.push(item);
      groups.set(asset, group);
    };
    level.sim.collectibles.forEach((v, i) =>
      add(
        collectibleAssetId(v.kind, v.variant),
        i,
        false,
        v.id,
        v.kind === 'dustbunny',
        v.kind === 'dustbunny' ? 0.48 : 0.35,
      ),
    );
    level.sim.stars.forEach((v, i) => add(ASSET.star, i, true, v.id, false, 0.5));
    for (const [asset, items] of groups)
      this.groups.push({
        batch: new ModelBatch(scene, templates.get(asset)!, items.length, true, false),
        items,
      });
    this.shade = new InstancedMesh(
      new PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({ map: blob, opacity: 0.54, transparent: true, depthWrite: false }),
      this.byId.size,
    );
    this.shade.instanceMatrix.setUsage(DynamicDrawUsage);
    this.shade.frustumCulled = false;
    this.shade.renderOrder = 15;
    scene.add(this.shade);
  }

  update(s: WorldSnapshot, t: number, events: readonly SimEvent[], rx: number, rz: number): void {
    for (const e of events)
      if (e.type === 'pickup' || e.type === 'star') {
        const item = this.byId.get(e.id);
        if (item) item.picked = t;
      }
    let shadows = 0;
    const p = this.pose;
    for (const { batch, items } of this.groups) {
      let n = 0;
      for (const item of items) {
        const state = (item.star ? s.stars : s.collectibles)[item.index];
        if (!state) continue;
        const collected = state.collected;
        const swirl = collected ? clamp((t - item.picked) / 0.24, 0, 1) : 0;
        if (swirl >= 1) continue;
        const x = lerp(state.x, rx, swirl * swirl),
          z = lerp(state.z, rz, swirl * swirl);
        const wave = 0.5 + 0.5 * Math.sin(t * (item.star ? 2.7 : 3.2) + item.phase);
        const y =
          (item.star ? 0.16 + wave * 0.13 : item.dust ? 0.018 + 0.043 * wave : 0.016) +
          Math.sin(swirl * Math.PI) * 0.28 +
          swirl * 0.19;
        p.position.set(x, y, z);
        p.rotation.set(
          0,
          item.star ? t * 1.35 + item.phase : item.phase + 0.07 * wave,
          item.star ? 0.08 * Math.sin(t * 2 + item.phase) : 0,
        );
        p.scale.setScalar(1 - swirl * 0.89);
        p.updateMatrix();
        batch.put(n++, p.matrix);
        const size = item.radius * (1 - swirl * 0.6);
        p.position.set(x, 0.012, z);
        p.rotation.set(0, 0, 0);
        p.scale.set(size, 1, size * 0.85);
        p.updateMatrix();
        this.shade.setMatrixAt(shadows++, p.matrix);
      }
      batch.finish(n);
    }
    this.shade.count = shadows;
    this.shade.visible = shadows > 0;
    this.shade.instanceMatrix.needsUpdate = true;
  }
}
