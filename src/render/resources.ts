import {
  BufferGeometry,
  InstancedMesh,
  Material,
  Mesh,
  Object3D,
  Sprite,
  Texture,
  WebGLRenderer,
} from 'three';

/** The unplaced GLB templates and scene instances share GPU resources. Release each only once. */
export function disposeTrees(roots: Iterable<Object3D>): void {
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<Material>();
  const textures = new Set<Texture>();
  for (const root of roots) {
    root.traverse((node) => {
      if (node instanceof InstancedMesh) node.dispose();
      if (node instanceof Mesh) geometries.add(node.geometry);
      if (node instanceof Mesh || node instanceof Sprite) {
        const material = node.material;
        for (const m of Array.isArray(material) ? material : [material]) materials.add(m);
      }
    });
    root.clear();
  }
  for (const g of geometries) g.dispose();
  for (const m of materials) {
    for (const value of Object.values(m)) if (value instanceof Texture) textures.add(value);
    m.dispose();
  }
  for (const t of textures) t.dispose();
}

// Explicitly return contexts to the browser on level exit, even if the UI keeps an old canvas.
// If the same canvas is reused, WebGL requires a loss event (and preventDefault) before restore.
const retired = new WeakMap<
  HTMLCanvasElement,
  { ready: Promise<void>; gl: WebGLRenderingContext; extension: WEBGL_lose_context | null }
>();

export async function makeRenderer(canvas: HTMLCanvasElement): Promise<WebGLRenderer> {
  const old = retired.get(canvas);
  if (old) {
    await old.ready;
    if (old.gl.isContextLost()) {
      await new Promise<void>((resolve, reject) => {
        const restored = () => {
          clearTimeout(timeout);
          resolve();
        };
        const timeout = window.setTimeout(() => {
          canvas.removeEventListener('webglcontextrestored', restored);
          reject(new Error('WebGL could not restore the game canvas.'));
        }, 5000);
        canvas.addEventListener('webglcontextrestored', restored, { once: true });
        old.extension?.restoreContext();
      });
    }
    retired.delete(canvas);
  }
  return new WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  });
}

export function releaseRenderer(renderer: WebGLRenderer, canvas: HTMLCanvasElement): void {
  const gl = renderer.getContext();
  const alreadyLost = gl.isContextLost();
  const ext = alreadyLost ? null : gl.getExtension('WEBGL_lose_context');
  renderer.dispose();
  if (alreadyLost) {
    // A genuine driver loss is restored by the browser rather than by the lose-context extension.
    retired.set(canvas, { ready: Promise.resolve(), gl, extension: null });
  } else if (ext) {
    const ready = new Promise<void>((resolve) => {
      canvas.addEventListener(
        'webglcontextlost',
        (event) => {
          event.preventDefault();
          // Don't call restoreContext from a microtask inside the loss-event dispatch.
          window.setTimeout(resolve, 0);
        },
        { once: true },
      );
    });
    retired.set(canvas, { ready, gl, extension: ext });
    ext.loseContext();
  }
}
