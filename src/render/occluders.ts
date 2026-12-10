import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  Material,
  Matrix4,
  Mesh,
  Raycaster,
  Vector3,
  type Intersection,
  type Object3D,
  type Scene,
} from 'three';

const attribute = 'robiFade';
/** Anything lower than this never stands between the chase eye and the robot. */
const minHeight = 0.32;
/** Share of pixels hidden when fully faded: enough to see through, and still show the shape. */
const seeThrough = 0.8;
const fadeOutRate = 5,
  fadeInRate = 2.5,
  holdTime = 0.35;
/** Sight lines from the top and both sides of the robot. */
const sights = [
  { side: 0, y: 0.36 },
  { side: -0.38, y: 0.18 },
  { side: 0.38, y: 0.18 },
];
const nearEye = 0.3;

interface FadeGroup {
  fade: number;
  hold: number;
  pieces: Piece[];
}

interface Piece {
  mesh: Mesh;
  /** Instance index, or -1 for an ordinary mesh with a per-vertex fade. */
  index: number;
  matrix: Matrix4;
  box: Box3;
  group: FadeGroup;
}

const patched = new WeakSet<Material>();

/** Dither the faded part of every shadow caster away from the robot, like a ghost. */
function patch(material: Material): void {
  if (patched.has(material)) return;
  patched.add(material);
  const compile = material.onBeforeCompile.bind(material);
  const key = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    compile(shader, renderer);
    shader.vertexShader =
      `attribute float ${attribute};\nvarying float vRobiFade;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>\nvRobiFade = ${attribute};`,
      );
    shader.fragmentShader =
      `varying float vRobiFade;
float robiBayer2(vec2 a) { a = floor(a); return fract(dot(a, vec2(.5, a.y * .75))); }
float robiBayer4(vec2 a) { return robiBayer2(.5 * a) * .25 + robiBayer2(a); }\n` +
      shader.fragmentShader.replace(
        'void main() {',
        `void main() {\nif (robiBayer4(gl_FragCoord.xy) < vRobiFade * ${seeThrough.toFixed(2)}) discard;`,
      );
  };
  material.customProgramCacheKey = () => 'robi-fade|' + key();
  material.needsUpdate = true;
}

/** A whole wall, hedge or placed model fades together, not just the piece a sight line hits. */
function groupKey(mesh: Mesh, index: number): string {
  const groups = mesh.userData.fadeGroups as (string | undefined)[] | undefined;
  const named = index >= 0 ? groups?.[index] : undefined;
  if (named) return named;
  if (index >= 0) return `${(mesh.userData.fadeGroup as string | undefined) ?? mesh.uuid}#${index}`;
  let root: Object3D = mesh;
  while (root.parent && root.parent.parent) root = root.parent;
  return root.uuid;
}

/**
 * The steady chase camera keeps its distance; the trees, walls and furniture between it and the
 * robot fade out instead. Only static scenery casts shadows, so those are the candidates.
 */
export class Occluders {
  private readonly pieces: Piece[] = [];
  private readonly groups: FadeGroup[] = [];
  private readonly retired = new Set<BufferGeometry>();
  private readonly raycaster = new Raycaster();
  private readonly probe = new Mesh();
  private readonly hits: Intersection[] = [];
  private readonly origin = new Vector3();
  private readonly toward = new Vector3();
  private readonly entry = new Vector3();
  private readonly dirty = new Set<BufferAttribute>();

  constructor(scene: Scene) {
    scene.updateMatrixWorld(true);
    const casters: Mesh[] = [];
    scene.traverse((node) => {
      if (node instanceof Mesh && node.castShadow) casters.push(node);
    });
    const byKey = new Map<string, FadeGroup>();
    const owned = new Set<BufferGeometry>();
    for (const mesh of casters) {
      const instanced = mesh instanceof InstancedMesh;
      const count = instanced ? mesh.instanceMatrix.count : 1;
      // Ordinary meshes (the stations) share geometry between copies; each needs its own fade.
      if (!instanced || owned.has(mesh.geometry) || mesh.geometry.getAttribute(attribute)) {
        this.retired.add(mesh.geometry);
        mesh.geometry = mesh.geometry.clone();
      }
      const geometry: BufferGeometry = mesh.geometry;
      owned.add(geometry);
      geometry.setAttribute(
        attribute,
        instanced
          ? new InstancedBufferAttribute(new Float32Array(count), 1)
          : new BufferAttribute(new Float32Array(geometry.getAttribute('position').count), 1),
      );
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) patch(m);
      for (let index = instanced ? 0 : -1; index < (instanced ? count : 0); index++) {
        const matrix = new Matrix4();
        if (index >= 0) {
          (mesh as InstancedMesh).getMatrixAt(index, matrix);
          matrix.premultiply(mesh.matrixWorld);
        } else matrix.copy(mesh.matrixWorld);
        const key = groupKey(mesh, index);
        let group = byKey.get(key);
        if (!group) {
          group = { fade: 0, hold: 0, pieces: [] };
          byKey.set(key, group);
          this.groups.push(group);
        }
        const piece = {
          mesh,
          index,
          matrix,
          box: geometry.boundingBox!.clone().applyMatrix4(matrix),
          group,
        };
        group.pieces.push(piece);
        if (piece.box.max.y >= minHeight) this.pieces.push(piece);
      }
    }
    scene.traverse((node) => {
      if (node instanceof Mesh) this.retired.delete(node.geometry);
    });
  }

  /** How faded a placed piece is, from 0 (solid) to 1 (see-through). */
  fadeOf(mesh: Mesh, index = -1): number {
    for (const group of this.groups)
      if (group.pieces.some((p) => p.mesh === mesh && p.index === index)) return group.fade;
    return 0;
  }

  /** `eye` is the chase camera, or null for the overhead view, which needs nothing faded. */
  update(eye: Vector3 | null, x: number, z: number, dt: number): void {
    if (eye) this.look(eye, x, z);
    for (const group of this.groups) {
      const target = group.hold > 0 ? 1 : 0;
      group.hold = Math.max(0, group.hold - dt);
      if (group.fade === target) continue;
      group.fade =
        target > group.fade
          ? Math.min(target, group.fade + dt * fadeOutRate)
          : Math.max(target, group.fade - dt * fadeInRate);
      for (const piece of group.pieces) {
        const fade = piece.mesh.geometry.getAttribute(attribute) as BufferAttribute;
        if (piece.index >= 0) fade.setX(piece.index, group.fade);
        else (fade.array as Float32Array).fill(group.fade);
        this.dirty.add(fade);
      }
    }
    for (const fade of this.dirty) fade.needsUpdate = true;
    this.dirty.clear();
  }

  private look(eye: Vector3, x: number, z: number): void {
    const { raycaster, probe, hits, origin, toward, entry } = this;
    const flat = Math.hypot(eye.x - x, eye.z - z) || 1;
    const acrossX = -(eye.z - z) / flat,
      acrossZ = (eye.x - x) / flat;
    for (const piece of this.pieces)
      if (piece.box.distanceToPoint(eye) < nearEye) piece.group.hold = holdTime;
    for (const { side, y } of sights) {
      origin.set(x + acrossX * side, y, z + acrossZ * side);
      toward.subVectors(eye, origin);
      const length = toward.length();
      raycaster.set(origin, toward.divideScalar(length));
      raycaster.far = length;
      for (const piece of this.pieces) {
        if (piece.group.hold === holdTime) continue;
        const at = raycaster.ray.intersectBox(piece.box, entry);
        if (!at || at.distanceTo(origin) > length) continue;
        probe.geometry = piece.mesh.geometry;
        probe.material = piece.mesh.material;
        probe.matrixWorld.copy(piece.matrix);
        hits.length = 0;
        probe.raycast(raycaster, hits);
        if (hits.length) piece.group.hold = holdTime;
      }
    }
  }

  dispose(): void {
    for (const geometry of this.retired) geometry.dispose();
    this.retired.clear();
  }
}
