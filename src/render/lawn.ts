import {
  BufferGeometry,
  Color,
  DataTexture,
  DoubleSide,
  Float32BufferAttribute,
  InstancedMesh,
  LinearFilter,
  MeshLambertMaterial,
  MeshStandardMaterial,
  Object3D,
  RedFormat,
  Scene,
  Vector4,
} from 'three';
import { getAsset } from '../assets/manifest';
import type { FloorPatch, LevelDef } from '../levels/types';
import { createRng } from '../sim/rng';
import type { MowMask } from '../sim/types';

const uniforms = `
uniform sampler2D cutMap;
uniform vec4 cutRect; // origin x,z and inverse physical mask size
float cutAt(vec2 xz) {
  vec2 uv = (xz - cutRect.xy) * cutRect.zw;
  if (any(lessThan(uv,vec2(0.0))) || any(greaterThan(uv,vec2(1.0)))) return 0.0;
  return texture2D(cutMap,uv).r;
}`;

function tuftGeometry(): BufferGeometry {
  const positions: number[] = [],
    colors: number[] = [];
  const dark = new Color('#579453'),
    light = new Color('#a4d676');
  for (const [x, z, h, dx, dz] of [
    [-0.025, 0, 0.13, -0.048, 0.012],
    [0, 0.012, 0.19, 0.022, -0.023],
    [0.03, 0, 0.11, 0.049, 0.016],
  ]) {
    positions.push(x - 0.021, 0, z, x + 0.021, 0, z, x + dx, h, z + dz);
    colors.push(dark.r, dark.g, dark.b, dark.r, dark.g, dark.b, light.r, light.g, light.b);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}

function contains(p: FloorPatch, x: number, z: number): boolean {
  return p.rect
    ? x >= p.rect.x0 && x <= p.rect.x1 && z >= p.rect.z0 && z <= p.rect.z1
    : !!p.circle && (x - p.circle.x) ** 2 + (z - p.circle.z) ** 2 <= p.circle.r ** 2;
}

export class Lawn {
  private readonly sampler = { value: new DataTexture(new Uint8Array(1), 1, 1, RedFormat) };
  private readonly rect = { value: new Vector4(0, 0, 1, 1) };
  private data: Uint8Array | null = null;
  private version = -1;
  private tufts: InstancedMesh | null = null;

  constructor(
    private readonly scene: Scene,
    private readonly level: LevelDef,
    private readonly compact: boolean,
  ) {
    this.sampler.value.needsUpdate = true;
  }

  shadeFloor(m: MeshStandardMaterial): void {
    m.onBeforeCompile = (s) => {
      s.uniforms.cutMap = this.sampler;
      s.uniforms.cutRect = this.rect;
      s.vertexShader =
        'varying vec2 lawnXZ;\n' +
        s.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nlawnXZ = (modelMatrix * vec4(transformed,1.0)).xz;',
        );
      s.fragmentShader =
        'varying vec2 lawnXZ;\n' +
        uniforms +
        '\n' +
        s.fragmentShader.replace(
          '#include <map_fragment>',
          `#include <map_fragment>
        float cut = smoothstep(.20,.80,cutAt(lawnXZ));
        float stripe = smoothstep(-.30,.30,sin(2.85*lawnXZ.x + .55*lawnXZ.y));
        vec3 shortGrass = mix(vec3(.33,.56,.14),vec3(.46,.67,.21),stripe);
        diffuseColor.rgb = mix(diffuseColor.rgb, shortGrass + .09*diffuseColor.rgb, cut);`,
        );
    };
    m.customProgramCacheKey = () => 'robi-mown-floor';
  }

  update(mask: MowMask): void {
    if (this.data !== mask.data) {
      this.data = mask.data;
      this.sampler.value.dispose();
      const t = new DataTexture(mask.data, mask.cols, mask.rows, RedFormat);
      t.minFilter = t.magFilter = LinearFilter;
      this.sampler.value = t;
      this.rect.value.set(
        mask.x0,
        mask.z0,
        1 / (mask.cell * mask.cols),
        1 / (mask.cell * mask.rows),
      );
      this.scatter(mask);
      this.version = -1;
    }
    if (this.version !== mask.version) {
      this.version = mask.version;
      this.sampler.value.needsUpdate = true;
    }
  }

  private scatter(mask: MowMask): void {
    if (this.tufts) {
      this.scene.remove(this.tufts);
      this.tufts.geometry.dispose();
      (this.tufts.material as MeshLambertMaterial).dispose();
      this.tufts.dispose();
    }
    const rng = createRng(0x671f);
    const { level } = this;
    const cover = [
      ...level.scene.props.map((p) => ({ ...p, box: getAsset(p.asset).bbox })),
      ...level.sim.stations.map((s) => ({ ...s, scale: 1, box: getAsset(s.model).bbox })),
    ].map((p) => ({
      ...p,
      c: Math.cos(p.rot ?? 0),
      s: Math.sin(p.rot ?? 0),
      k: p.scale ?? 1,
    }));
    const width = mask.cols * mask.cell,
      depth = mask.rows * mask.cell;
    const stride = Math.max(
      this.compact ? 0.4 : 0.3,
      Math.sqrt((width * depth) / (this.compact ? 3400 : 6800)),
    );
    const nx = Math.ceil(width / stride),
      nz = Math.ceil(depth / stride);
    const m = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
    m.onBeforeCompile = (s) => {
      s.uniforms.cutMap = this.sampler;
      s.uniforms.cutRect = this.rect;
      s.vertexShader =
        uniforms +
        '\n' +
        s.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
        transformed *= 1.0-smoothstep(.15,.55,cutAt(instanceMatrix[3].xz));`,
        );
    };
    m.customProgramCacheKey = () => 'robi-cut-tuft';
    const mesh = new InstancedMesh(tuftGeometry(), m, nx * nz);
    mesh.name = 'Lawn tufts';
    const pose = new Object3D();
    let count = 0;
    for (let row = 0; row < nz; row++)
      for (let col = 0; col < nx; col++) {
        const x = mask.x0 + ((col + rng.next()) * width) / nx,
          z = mask.z0 + ((row + rng.next()) * depth) / nz;
        const i =
          Math.floor((z - mask.z0) / mask.cell) * mask.cols + Math.floor((x - mask.x0) / mask.cell);
        if (!mask.mowable[i]) continue;
        let grass = true;
        for (const p of level.scene.floors) if (contains(p, x, z)) grass = p.surface === 'grass';
        if (
          !grass ||
          cover.some((p) => {
            const dx = x - p.x,
              dz = z - p.z,
              lx = (dx * p.c - dz * p.s) / p.k,
              lz = (dx * p.s + dz * p.c) / p.k;
            return (
              lx >= p.box.min[0] && lx <= p.box.max[0] && lz >= p.box.min[2] && lz <= p.box.max[2]
            );
          })
        )
          continue;
        pose.position.set(x, 0.008, z);
        pose.rotation.y = rng.range(0, Math.PI * 2);
        pose.scale.setScalar(rng.range(0.65, 1.22));
        pose.updateMatrix();
        mesh.setMatrixAt(count++, pose.matrix);
      }
    mesh.count = count;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    this.tufts = mesh;
  }

  dispose(): void {
    this.sampler.value.dispose();
  }
}
