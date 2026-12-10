import {
  CircleGeometry,
  DirectionalLight,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  RepeatWrapping,
  Scene,
  Texture,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { FloorKind, FloorPatch, LevelDef, WallSegment } from '../levels/types';
import type { Lawn } from './lawn';
import { floorPattern, paintedTexture, patternSize } from './patterns';

class Woodwork {
  private readonly batches = new Map<
    string,
    {
      geometry: RoundedBoxGeometry;
      material: MeshStandardMaterial;
      poses: Matrix4[];
      groups: (string | undefined)[];
    }
  >();
  private readonly paints = new Map<string, MeshStandardMaterial>();
  private readonly pose = new Object3D();
  /** Pieces of one wall or hedge fade out together when they hide the robot. */
  group: string | undefined;
  constructor(private readonly scene: Scene) {}

  piece(
    x: number,
    y: number,
    z: number,
    width: number,
    height: number,
    depth: number,
    color: string,
    radius = 0.05,
    yaw = 0,
    paper?: Texture,
  ): void {
    const paint = color + (paper?.uuid ?? '');
    const key = [paint, width, height, depth, radius].join('/');
    let batch = this.batches.get(key);
    if (!batch) {
      const m =
        this.paints.get(paint) ??
        new MeshStandardMaterial({ color, roughness: 0.88, map: paper ?? null });
      this.paints.set(paint, m);
      const g = new RoundedBoxGeometry(width, height, depth, 1, radius);
      if (paper) {
        const pos = g.getAttribute('position'),
          uv = g.getAttribute('uv');
        for (let i = 0; i < pos.count; i++)
          uv.setXY(i, (width >= depth ? pos.getX(i) : pos.getZ(i)) / 0.95, pos.getY(i) / 0.95);
      }
      batch = { geometry: g, material: m, poses: [], groups: [] };
      this.batches.set(key, batch);
    }
    this.pose.position.set(x, y, z);
    this.pose.rotation.y = yaw;
    this.pose.updateMatrix();
    batch.poses.push(this.pose.matrix.clone());
    batch.groups.push(this.group);
  }

  finish(): void {
    for (const { geometry, material, poses, groups } of this.batches.values()) {
      const mesh = new InstancedMesh(geometry, material, poses.length);
      poses.forEach((p, i) => mesh.setMatrixAt(i, p));
      mesh.userData.fadeGroups = groups;
      mesh.castShadow = mesh.receiveShadow = true;
      this.scene.add(mesh);
    }
  }
}

function wallPieces(
  w: WallSegment,
  level: LevelDef,
  kit: Woodwork,
  paper: Texture | undefined,
): void {
  const acrossX = w.hw >= w.hd,
    yaw = (w.rot ?? 0) + (acrossX ? 0 : Math.PI / 2);
  const length = Math.max(w.hw, w.hd) * 2,
    thick = Math.min(w.hw, w.hd) * 2;
  const front = Math.abs(Math.cos(yaw)) > 0.85 && w.z + thick * 0.5 >= level.sim.bounds.z1 - 0.5;
  // Even an accidentally tall front wall/partition must not hide the little robot.
  const h = Math.max(
    0.12,
    Math.min(w.height, front ? 0.34 : w.style === 'partition' ? 0.64 : Infinity),
  );
  const piece = (
    along: number,
    y: number,
    a: number,
    b: number,
    d: number,
    paint: string,
    radius: number,
    pattern?: Texture,
  ) => {
    kit.piece(
      w.x + along * Math.cos(yaw),
      y,
      w.z - along * Math.sin(yaw),
      a,
      b,
      d,
      paint,
      radius,
      yaw,
      pattern,
    );
  };
  if (w.style === 'fence') {
    const color = w.color ?? '#ffedcd';
    const count = Math.max(2, Math.ceil(length / 0.56));
    piece(0, h * 0.3, length, 0.08, thick * 0.65, '#d7c5a6', 0.026);
    piece(0, h * 0.72, length, 0.08, thick * 0.65, '#d7c5a6', 0.026);
    for (let i = 0; i < count; i++) {
      piece(
        ((i + 0.5) / count - 0.5) * length,
        h / 2,
        Math.min((length / count) * 0.55, 0.23),
        h,
        thick,
        color,
        0.065,
      );
    }
  } else if (w.style === 'hedge') {
    piece(0, h * 0.39, length, h * 0.78, thick, w.color ?? '#4d9359', 0.15);
    const count = Math.max(1, Math.ceil(length / 0.7));
    for (let i = 0; i < count; i++) {
      const crown = h * (i % 3 === 0 ? 0.5 : 0.44);
      piece(
        ((i + 0.5) / count - 0.5) * length,
        h * 0.96 - crown / 2,
        (length / count) * 0.98,
        crown,
        thick * 0.95,
        w.color ?? '#69ac65',
        0.18,
      );
    }
  } else {
    const ink = w.color ?? (w.style === 'partition' ? '#c1d9d3' : '#acd7cc');
    piece(0, h / 2, length, h, thick, ink, 0.035, w.style === 'wall' ? paper : undefined);
    piece(0, 0.086, length + 0.025, 0.17, thick + 0.038, '#ede1cd', 0.026);
    piece(0, h - 0.008, length + 0.055, 0.087, thick + 0.068, '#faf0dd', 0.034);
    if (h > 0.78) {
      const dado = h * 0.36;
      piece(0, dado / 2, length, dado, thick + 0.024, ink, 0.025);
      piece(0, dado, length + 0.028, 0.056, thick + 0.073, '#eaf0de', 0.018);
      const panels = Math.max(1, Math.round(length / 0.9));
      for (let i = 1; i < panels; i++)
        piece((i / panels - 0.5) * length, dado / 2, 0.055, dado, thick + 0.046, '#dce4d3', 0.014);
    }
  }
}

export function placeScenery(
  scene: Scene,
  level: LevelDef,
  lawn: Lawn | null,
  anisotropy: number,
): void {
  const b = level.sim.bounds,
    w = b.x1 - b.x0,
    d = b.z1 - b.z0,
    x = (b.x0 + b.x1) / 2,
    z = (b.z0 + b.z1) / 2;
  const garden = level.scene.theme === 'garden',
    kit = new Woodwork(scene);
  kit.piece(x, -0.34, z, w + 0.14, 0.26, d + 0.14, garden ? '#b48358' : '#ae8062', 0.11);
  kit.piece(x, -0.19, z, w + 0.38, 0.16, d + 0.38, garden ? '#ddbb83' : '#e5bd8d', 0.073);
  kit.piece(x, -0.096, z, w + 0.32, 0.15, d + 0.32, garden ? '#a1be78' : '#f3d9b2', 0.069);

  const tableMap = paintedTexture(128, (g) => {
    g.fillStyle = '#f6f7f5';
    g.fillRect(0, 0, 128, 128);
    for (const [px, py] of [
      [32, 32],
      [96, 96],
    ]) {
      g.fillStyle = '#e6e9e7';
      g.beginPath();
      g.arc(px, py, 2.4, 0, Math.PI * 2);
      g.fill();
    }
  });
  tableMap.wrapS = tableMap.wrapT = RepeatWrapping;
  const tableSize = Math.max(w, d) * 16;
  tableMap.repeat.setScalar(tableSize / 2.4);
  const table = new Mesh(
    new PlaneGeometry(tableSize, tableSize),
    new MeshStandardMaterial({ color: level.scene.background, map: tableMap, roughness: 1 }),
  );
  table.rotation.x = -Math.PI / 2;
  table.position.set(x, -0.48, z);
  table.receiveShadow = true;
  scene.add(table);

  const textures = new Map<FloorKind, Texture>(),
    materials = new Map<string, MeshStandardMaterial>();
  const paintFloor = (p: FloorPatch, n: number) => {
    if (!p.rect && !p.circle) return;
    const key = p.surface + (p.tint ?? '');
    let m = materials.get(key);
    if (!m) {
      const t = textures.get(p.surface) ?? floorPattern(p.surface);
      t.anisotropy = anisotropy;
      textures.set(p.surface, t);
      m = new MeshStandardMaterial({ color: p.tint ?? '#ffffff', map: t, roughness: 1 });
      if (p.surface === 'grass') lawn?.shadeFloor(m);
      materials.set(key, m);
    }
    const r = p.rect,
      c = p.circle;
    const geom = r ? new PlaneGeometry(r.x1 - r.x0, r.z1 - r.z0) : new CircleGeometry(c!.r, 64);
    geom.rotateX(-Math.PI / 2);
    const cx = r ? (r.x0 + r.x1) / 2 : c!.x,
      cz = r ? (r.z0 + r.z1) / 2 : c!.z;
    const pos = geom.getAttribute('position'),
      uv = geom.getAttribute('uv'),
      period = patternSize[p.surface];
    for (let i = 0; i < pos.count; i++)
      uv.setXY(i, (cx + pos.getX(i)) / period, (cz + pos.getZ(i)) / period);
    const tile = new Mesh(geom, m);
    // Keep every layer below the floor-anchored models, with deterministic depth order.
    tile.position.set(cx, -0.015 + (0.013 * n) / (level.scene.floors.length + 1), cz);
    tile.renderOrder = n;
    tile.receiveShadow = true;
    scene.add(tile);
  };
  paintFloor({ surface: garden ? 'grass' : 'wood', rect: b }, 0);
  level.scene.floors.forEach((p, i) => paintFloor(p, i + 1));

  let paper: Texture | undefined;
  if (level.scene.walls.some((w) => w.style === 'wall')) {
    paper = paintedTexture(96, (g) => {
      g.fillStyle = '#fffef9';
      g.fillRect(0, 0, 96, 96);
      for (const [px, py] of [
        [24, 24],
        [72, 72],
      ]) {
        g.fillStyle = '#e6efec';
        g.beginPath();
        g.ellipse(px - 2, py, 2.5, 5, -0.52, 0, Math.PI * 2);
        g.fill();
        g.beginPath();
        g.ellipse(px + 2.5, py - 2, 2.5, 4, 0.65, 0, Math.PI * 2);
        g.fill();
      }
    });
    paper.wrapS = paper.wrapT = RepeatWrapping;
  }
  level.scene.walls.forEach((wall, i) => {
    kit.group = `wall#${i}`;
    wallPieces(wall, level, kit, paper);
  });
  kit.finish();
}

export function lightTable(
  scene: Scene,
  level: LevelDef,
  tallest: number,
  shadowSize: number,
): DirectionalLight {
  const b = level.sim.bounds;
  const size = Math.hypot(b.x1 - b.x0, b.z1 - b.z0) + tallest + 3;
  const x = (b.x0 + b.x1) / 2,
    z = (b.z0 + b.z1) / 2;
  scene.add(
    new HemisphereLight('#fff8e9', level.scene.theme === 'garden' ? '#d1dea9' : '#e4cbb6', 1.85),
  );
  const sun = new DirectionalLight('#fff5e3', 2.2);
  sun.position.set(x - size * 0.47, size * 0.96, z + size * 0.4);
  sun.target.position.set(x, 0, z);
  sun.castShadow = true;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  // Bake the stationary diorama once. Moving toys use soft contact shadows.
  sun.shadow.autoUpdate = false;
  sun.shadow.needsUpdate = true;
  const c = sun.shadow.camera,
    extent = size * 0.53;
  c.left = -extent;
  c.right = extent;
  c.top = extent;
  c.bottom = -extent;
  c.near = 0.3;
  c.far = size * 2.15;
  c.updateProjectionMatrix();
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.018;
  sun.shadow.radius = 2;
  scene.add(sun, sun.target);
  return sun;
}
