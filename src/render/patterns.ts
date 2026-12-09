import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';
import type { FloorKind } from '../levels/types';
import { createRng } from '../sim/rng';

export function paintedTexture(
  size: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('The game needs a 2D canvas for its painted textures.');
  draw(ctx);
  const texture = new CanvasTexture(c);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

export const patternSize: Record<FloorKind, number> = {
  wood: 4.2,
  tile: 2.4,
  carpet: 1.65,
  grass: 2.8,
  sand: 2.5,
  path: 3.2,
};

/** Small seamless painted swatches, tiled at the same physical size on every patch. */
export function floorPattern(kind: FloorKind): CanvasTexture {
  const rng = createRng(0xa6c0);
  const n = 256;
  const result = paintedTexture(n, (g) => {
    const fill = (color: string) => {
      g.fillStyle = color;
      g.fillRect(0, 0, n, n);
    };
    const mark = (x: number, y: number, r: number, h: number, color: string) => {
      g.fillStyle = color;
      g.beginPath();
      g.ellipse(x, y, r, h, 0, 0, Math.PI * 2);
      g.fill();
    };
    if (kind === 'wood') {
      // Stagger the maple planks. Grain follows each plank and stops at its join.
      fill('#bd9471');
      const shades = ['#e5bf94', '#e9c69e', '#e8c298', '#edccaa', '#e1ba91', '#e6c39f'];
      for (let row = 0; row < 6; row++) {
        const height = n / 6,
          y = row * height;
        const offset = [0, 56, 96][row % 3];
        for (let col = -1; col <= 2; col++) {
          const x = col * 128 + offset,
            parity = (col + 2) % 2;
          g.fillStyle = shades[(row + parity * 3) % shades.length];
          g.fillRect(x + 0.7, y + 0.7, 127, height - 1);
          g.fillStyle = 'rgba(255,244,215,.46)';
          g.fillRect(x + 1, y + 1, 126, 1.1);
          for (let j = 0; j < 4; j++) {
            const gx = x + 5 + ((row * 13 + parity * 31 + j * 7) % 33);
            const gy = y + 7 + j * 8;
            g.strokeStyle = j % 2 ? 'rgba(154,105,66,.14)' : 'rgba(255,242,212,.35)';
            g.lineWidth = 1.2;
            g.beginPath();
            g.moveTo(gx, gy);
            g.bezierCurveTo(gx + 21, gy - 3.5, gx + 39, gy + 2, gx + 64, gy);
            g.stroke();
          }
          if ((row + parity) % 3 === 0) {
            g.strokeStyle = 'rgba(158,109,66,.24)';
            g.beginPath();
            g.ellipse(x + 91, y + 22, 8, 2, -0.06, 0, Math.PI * 2);
            g.stroke();
          }
        }
      }
    } else if (kind === 'tile') {
      fill('#c4d2cc');
      for (let y = 0; y < 2; y++)
        for (let x = 0; x < 2; x++) {
          g.fillStyle = (x + y) % 2 ? '#f5eee0' : '#e5ede6';
          g.beginPath();
          g.roundRect(x * 128 + 1.5, y * 128 + 1.5, 125, 125, 4);
          g.fill();
          g.strokeStyle = 'rgba(255,255,255,.52)';
          g.lineWidth = 2;
          g.stroke();
          g.save();
          g.translate(x * 128, y * 128);
          g.rotate(Math.PI / 4);
          g.fillStyle = '#afc9c1';
          g.fillRect(-6, -6, 12, 12);
          g.restore();
        }
    } else if (kind === 'carpet') {
      fill('#eee1ce');
      for (let y = 0; y < n; y += 6)
        for (let x = 0; x < n; x += 8) {
          mark(x + (y % 12 ? 2 : 5), y, 2.1, 1.2, rng.next() < 0.5 ? '#e5d6c6' : '#f8ead8');
        }
    } else if (kind === 'grass') {
      fill('#70ad64');
      for (let i = 0; i < 520; i++) {
        const x = rng.next() * n,
          y = rng.next() * n;
        g.strokeStyle = rng.next() < 0.55 ? '#7cb670' : '#68a75f';
        g.lineWidth = rng.range(1, 2.6);
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(x - 2, y - 2);
        g.quadraticCurveTo(x, y + 1, x + 2.5, y - 2.7);
        g.stroke();
      }
    } else if (kind === 'path') {
      fill('#caba9c');
      for (let y = 0; y < 4; y++)
        for (let x = -1; x < 3; x++) {
          const left = x * 96 + (y % 2) * 32;
          g.fillStyle = ['#e4d7ba', '#e0cfac', '#eadcc3'][(x + y + 3) % 3];
          g.beginPath();
          g.roundRect(left + 2, y * 64 + 2, 92, 60, 12);
          g.fill();
        }
    } else {
      fill('#efce93');
      for (let i = 0; i < 950; i++)
        mark(
          rng.next() * n,
          rng.next() * n,
          rng.range(0.6, 2),
          1.1,
          rng.next() < 0.5 ? '#e0bc82' : '#f7dca8',
        );
    }
  });
  result.wrapS = result.wrapT = RepeatWrapping;
  return result;
}

export function blobTexture(): CanvasTexture {
  return paintedTexture(64, (g) => {
    const fade = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    fade.addColorStop(0, 'rgba(56,43,47,.65)');
    fade.addColorStop(0.5, 'rgba(68,53,51,.42)');
    fade.addColorStop(1, 'rgba(71,57,51,0)');
    g.fillStyle = fade;
    g.fillRect(0, 0, 64, 64);
  });
}
