import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { getAsset, manifest } from '../assets/manifest';
import { assetUrl } from '../core/url';

const query = new URLSearchParams(location.search);
const canvas = document.querySelector('canvas')!;
const tools = document.querySelector('aside')!;
const select = document.querySelector('select')!;
const wire = document.querySelector<HTMLInputElement>('#wire')!;
const guides = document.querySelector<HTMLInputElement>('#guides')!;
const lids = document.querySelector<HTMLInputElement>('#lids')!;
const bare = query.has('photo') || query.has('level');
tools.hidden = bare || query.has('sheet');

async function levelPortrait(id: string) {
  const [{ getLevel }, { createWorld }, { createView }] = await Promise.all([
    import('../levels'),
    import('../sim/world'),
    import('../render'),
  ]);
  const level = getLevel(id);
  const framed = {
    ...level,
    scene: { ...level.scene, camera: { ...level.scene.camera, mode: 'fit' as const } },
  };
  const view = await createView(canvas, framed, level.robot === 'vacuum' ? '#53bcec' : '#80ce62');
  const world = createWorld(level.sim);
  view.render(world.snapshot, 1, []);
  document.body.dataset.ready = id;
}

async function shelf() {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setClearColor(0xe9f4e3);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xfffaf0, 0xc3dacd, 2.2));
  const sun = new THREE.DirectionalLight(0xfff0d7, 2.4);
  sun.position.set(-3, 5, 6);
  scene.add(sun);
  const camera = new THREE.PerspectiveCamera(32, 1, 0.02, 200);
  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false;
  controls.autoRotate = !bare;
  controls.maxPolarAngle = Math.PI * 0.49;
  const loader = new GLTFLoader();
  const reference = new THREE.Mesh(
    new THREE.CylinderGeometry(0.5, 0.5, 0.025, 48),
    new THREE.MeshStandardMaterial({ color: 0xf3ddad }),
  );
  reference.position.y = -0.02;
  const annotations = new THREE.Group();
  scene.add(annotations);
  let model: THREE.Group | null = null;
  function free(root: THREE.Object3D) {
    const materials = new Set<THREE.Material>();
    root.traverse((node) => {
      if (node instanceof THREE.Mesh || node instanceof THREE.Line) {
        node.geometry.dispose();
        const m = node.material;
        if (Array.isArray(m)) for (const mat of m) materials.add(mat);
        else materials.add(m);
      }
    });
    for (const mat of materials) mat.dispose();
    root.removeFromParent();
  }
  function applyTools() {
    annotations.visible = guides.checked && !bare;
    reference.visible = !bare && !query.has('sheet');
    model?.traverse((node) => {
      if (node.name === 'Lid_L' || node.name === 'Lid_R')
        node.rotation.x = Number(node.userData.closedRotX ?? 0) * lids.valueAsNumber;
      if (node instanceof THREE.Mesh) {
        for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
          if (material instanceof THREE.MeshStandardMaterial) material.wireframe = wire.checked;
        }
      }
    });
  }
  function loop(points: THREE.Vector3[]) {
    annotations.add(
      new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(points),
        new THREE.LineBasicMaterial({ color: 0xe85224, depthTest: false }),
      ),
    );
  }
  function resize() {
    const w = query.has('sheet') ? 240 : canvas.clientWidth;
    const h = query.has('sheet') ? 180 : canvas.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  let generation = 0;
  async function show(id: string) {
    const token = ++generation;
    const info = getAsset(id);
    const { scene: next } = await loader.loadAsync(assetUrl(info.file));
    if (token !== generation) {
      free(next);
      return;
    }
    if (model) free(model);
    for (const child of [...annotations.children]) free(child);
    scene.add(next, reference);
    model = next;
    const bounds = new THREE.Box3().setFromObject(next);
    annotations.add(new THREE.Box3Helper(bounds, 0x4d83a4));
    for (const c of info.colliders) {
      const points: THREE.Vector3[] = [];
      if (c.kind === 'circle') {
        for (let i = 0; i < 48; i++)
          points.push(
            new THREE.Vector3(
              c.x + c.r * Math.sin((i * Math.PI) / 24),
              0.035,
              c.z + c.r * Math.cos((i * Math.PI) / 24),
            ),
          );
      } else {
        for (const [x, z] of [
          [-1, -1],
          [-1, 1],
          [1, 1],
          [1, -1],
        ]) {
          points.push(
            new THREE.Vector3(x * c.hw, 0.035, z * c.hd)
              .applyAxisAngle(new THREE.Vector3(0, 1, 0), c.rot)
              .add(new THREE.Vector3(c.x, 0, c.z)),
          );
        }
      }
      loop(points);
    }
    if (info.park) {
      const p = info.park;
      annotations.add(
        new THREE.ArrowHelper(
          new THREE.Vector3(Math.sin(p.heading), 0, Math.cos(p.heading)),
          new THREE.Vector3(p.x, 0.12, p.z),
          0.55,
          0xeb734b,
        ),
      );
    }
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    const span = Math.max(size.x, size.z, size.y * 1.15);
    reference.position.x = -size.x * 0.5 - 0.58;
    const distance = (span * (query.has('maskable') ? 3.2 : 2.48)) / Math.min(1, camera.aspect);
    controls.target.copy(center);
    camera.position
      .copy(center)
      .addScaledVector(new THREE.Vector3(0.65, 0.97, 1.35).normalize(), distance);
    controls.update();
    applyTools();
    document.querySelector('output')!.textContent =
      `${info.tris} triangles · ${(info.bytes / 1024).toFixed(1)} KiB`;
    renderer.render(scene, camera);
    document.body.dataset.ready = id;
  }
  resize();
  const ids = Object.keys(manifest.assets).sort();
  if (!ids.length) throw new Error('Empty asset shelf. Run npm run assets first.');
  if (query.has('sheet')) {
    const sheet = document.querySelector<HTMLElement>('#sheet')!;
    sheet.hidden = false;
    controls.autoRotate = false;
    for (const id of ids) {
      await show(id);
      const tile = document.createElement('figure');
      const img = new Image();
      img.src = canvas.toDataURL();
      img.alt = id;
      const link = document.createElement('a');
      link.href = `?asset=${encodeURIComponent(id)}`;
      link.textContent = id;
      tile.append(img, link);
      sheet.append(tile);
    }
    canvas.hidden = true;
    document.body.dataset.ready = 'sheet';
    return;
  }
  for (const id of ids) select.add(new Option(id, id));
  select.value = query.get('asset') ?? 'robot_vacuum';
  await show(select.value);
  select.addEventListener('change', () => {
    void show(select.value).catch(report);
  });
  for (const input of [wire, guides, lids]) input.addEventListener('input', applyTools);
  window.addEventListener('resize', resize);
  renderer.setAnimationLoop(() => {
    controls.update();
    renderer.render(scene, camera);
  });
}
function report(err: unknown) {
  console.error(err);
  document.body.dataset.error = String(err);
  const message = document.createElement('p');
  message.style.cssText = 'position:fixed;bottom:0;background:white;color:#732;padding:1rem';
  message.textContent = String(err);
  document.body.append(message);
}
void (query.has('level') ? levelPortrait(query.get('level')!) : shelf()).catch(report);
