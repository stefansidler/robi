export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function finiteOr(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Perceptual volume curve for the 0..1 sliders (a plain gain of 0.5 sounds far too loud). */
export function volumeCurve(slider: number): number {
  const s = clamp(finiteOr(slider, 0), 0, 1);
  return s * s;
}

export function noop(): void {}
