import {
  BufferGeometry,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Material,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Scene,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getAsset } from '../assets/manifest';
import { ASSET, collectibleAssetId, NODE } from '../assets/names';
import { assetUrl } from '../core/url';
import type { LevelDef } from '../levels/types';
import { disposeTrees } from './resources';

export type Models = ReadonlyMap<string, Group>;
export const robotAsset = (level: LevelDef) =>
  level.robot === 'mower' ? ASSET.robotMower : ASSET.robotVacuum;

export async function loadModels(level: LevelDef): Promise<Models> {
  const ids = new Set([
    robotAsset(level),
    ASSET.bolt,
    ...level.scene.props.map((p) => p.asset),
    ...level.sim.stations.map((s) => s.model),
    ...level.sim.collectibles.map((c) => collectibleAssetId(c.kind, c.variant)),
  ]);
  if (level.sim.stars.length) ids.add(ASSET.star);
  const loader = new GLTFLoader(),
    sources = new Map<string, Group>();
  const results = await Promise.allSettled(
    [...ids].map(async (id) => {
      const { scene } = await loader.loadAsync(assetUrl(getAsset(id).file));
      scene.updateMatrixWorld(true);
      scene.traverse((node) => {
        if (node instanceof Mesh) {
          node.castShadow = true;
          node.receiveShadow = true;
        }
      });
      sources.set(id, scene);
    }),
  );
  for (const r of results)
    if (r.status === 'rejected') {
      disposeTrees(sources.values());
      throw r.reason;
    }
  return sources;
}

/** A batch per GLB primitive; multiply its authored transform after each placement matrix.
 * The static furniture/fences and the moving collectibles/bolts use exactly the same geometry. */
export class ModelBatch {
  private parts: { mesh: InstancedMesh; local: Matrix4 }[] = [];
  private readonly matrix = new Matrix4();

  constructor(
    scene: Scene,
    template: Group,
    capacity: number,
    dynamic: boolean,
    castShadow: boolean,
  ) {
    template.traverse((part) => {
      if (!(part instanceof Mesh)) return;
      const mesh = new InstancedMesh(part.geometry, part.material, capacity);
      mesh.name = template.name + ':' + part.name;
      // Every part of one placed model fades together.
      mesh.userData.fadeGroup = template.uuid;
      mesh.count = 0;
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      if (dynamic) {
        mesh.instanceMatrix.setUsage(DynamicDrawUsage);
        mesh.frustumCulled = false;
      }
      this.parts.push({ mesh, local: part.matrixWorld.clone() });
      scene.add(mesh);
    });
  }

  put(index: number, matrix: Matrix4): void {
    for (const { mesh, local } of this.parts)
      mesh.setMatrixAt(index, this.matrix.multiplyMatrices(matrix, local));
  }

  finish(count: number): void {
    for (const { mesh } of this.parts) {
      mesh.count = count;
      mesh.visible = count > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}

/** A dock's contacts, screws, rails, etc. never move. Bake those Blender node transforms into
 * one draw per paint instead of twenty per dock, retaining the pivot for its animated beacon. */
export function stationTemplate(template: Group): Group {
  const result = new Group();
  const parts = new Map<Material, BufferGeometry[]>();
  const beacon = template.getObjectByName(NODE.beacon);
  if (beacon) {
    const marker = new Object3D();
    marker.name = NODE.beacon;
    marker.position.setFromMatrixPosition(beacon.matrixWorld);
    result.add(marker);
  }
  template.traverse((part) => {
    if (!(part instanceof Mesh)) return;
    const g = part.geometry.clone().applyMatrix4(part.matrixWorld);
    if (Array.isArray(part.material)) {
      result.add(new Mesh(g, part.material));
      return;
    }
    const collection = parts.get(part.material) ?? [];
    collection.push(g);
    parts.set(part.material, collection);
  });
  for (const [material, geometry] of parts) {
    if (geometry.length === 1) result.add(new Mesh(geometry[0], material));
    else {
      const merged = mergeGeometries(geometry);
      if (merged) {
        result.add(new Mesh(merged, material));
        for (const g of geometry) g.dispose();
      } else {
        for (const g of geometry) result.add(new Mesh(g, material));
      }
    }
  }
  result.traverse((n) => {
    if (n instanceof Mesh) n.castShadow = n.receiveShadow = true;
  });
  return result;
}

export function placeProps(
  scene: Scene,
  level: LevelDef,
  templates: Models,
): (time: number) => void {
  const placements = new Map<string, LevelDef['scene']['props']>();
  const pose = new Object3D();
  const motion: ((time: number) => void)[] = [];
  for (const p of level.scene.props) {
    const group = placements.get(p.asset) ?? [];
    group.push(p);
    placements.set(p.asset, group);
  }
  for (const [asset, group] of placements) {
    const tags = getAsset(asset).tags ?? [];
    const floating = tags.includes('floating'),
      duck = tags.includes('pond_decor'),
      hedgehog = asset === 'toy_hedgehog';
    const moving = floating || duck || hedgehog;
    const batch = new ModelBatch(scene, templates.get(asset)!, group.length, moving, !moving);
    const place = (time: number) => {
      group.forEach((p, i) => {
        const k = p.scale ?? 1,
          a = time + (p.x * 0.71 + p.z * 0.89 + i * 1.3);
        pose.position.set(p.x, 0, p.z);
        pose.rotation.set(0, p.rot ?? 0, 0);
        pose.scale.setScalar(k);
        if (floating) {
          pose.position.x += 0.22 * Math.sin(a * 1.24);
          pose.position.z += 0.14 * Math.sin(a * 1.8);
          pose.position.y = 0.095 * Math.sin(a * 2.7);
          pose.rotation.y += 0.36 * Math.sin(a * 1.4);
          pose.rotation.z = 0.1 * Math.sin(5.4 * a);
          pose.scale.x *= 0.88 + 0.12 * Math.cos(8 * a);
        } else if (duck) {
          pose.position.x += 0.082 * Math.sin(0.82 * a);
          pose.position.z += 0.065 * Math.cos(a);
          pose.position.y = 0.13 + 0.016 * Math.sin(2.4 * a);
          pose.rotation.y += 0.12 * Math.sin(a * 0.84);
          pose.rotation.z = 0.038 * Math.sin(2 * a);
        } else if (hedgehog) {
          // A sniff and a slow breath, without walking away from its authored collider.
          pose.rotation.x = -0.042 * (1 + Math.sin(2.2 * a));
          pose.scale.y *= 1 + 0.019 * Math.cos(3.1 * a);
        }
        pose.updateMatrix();
        batch.put(i, pose.matrix);
      });
      batch.finish(group.length);
    };
    place(0);
    if (moving) motion.push(place);
  }
  return (time) => {
    for (const update of motion) update(time);
  };
}

/** Give only the named animated materials a private copy; all other parts stay shared. */
export function privatePaint(root: Object3D, name: string): MeshStandardMaterial[] {
  const copies = new Map<MeshStandardMaterial, MeshStandardMaterial>();
  root.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    const paint = (m: MeshStandardMaterial) => {
      if (!(m instanceof MeshStandardMaterial) || m.name !== name) return m;
      const previous = copies.get(m);
      if (previous) return previous;
      const copy = m.clone();
      copies.set(m, copy);
      return copy;
    };
    node.material = Array.isArray(node.material) ? node.material.map(paint) : paint(node.material);
  });
  return [...copies.values()];
}
