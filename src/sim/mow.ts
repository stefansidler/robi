/**
 * Mower coverage: a byte mask over the lawn. Each step the capsule swept by the cutter is stamped into
 * the mask, so nothing is skipped at top speed. All counters are incremental (no full-mask rescans per
 * step). When coverage reaches the finish threshold the remaining grass is cut by a radial sweep.
 */
import { colliderBounds, distToRectEdge, sdCollider } from './geometry';
import { clamp } from './math';
import { TUNING, robotTuning } from './tuning';
import type { Rect, SimEvent, SimLevel, MowMask, V2 } from './types';

const MOWN = 255;
/** Hint blocks are this many cells wide and high. */
const HINT_BLOCK = 8;
/** A hint prefers regions with at least this many un-mown cells over stray leftovers. */
const HINT_MIN_CELLS = 6;

/** Index of the first/last cell whose center lies in [lo, hi] along one axis, clamped to the mask. */
function cellSpan(
  lo: number,
  hi: number,
  origin: number,
  cell: number,
  count: number,
): [number, number] {
  const first = Math.max(0, Math.ceil((lo - origin) / cell - 0.5));
  const last = Math.min(count - 1, Math.floor((hi - origin) / cell - 0.5));
  return [first, last];
}

export class Mower {
  readonly mask: MowMask;
  /** Number of cells that can be mown at all. */
  readonly mowableCells: number;
  /** Coverage (0..1) at which the objective completes. */
  readonly finishAt: number;
  readonly cutRadius = TUNING.mow.cutRadius;
  /** Cells mown so far. */
  mown = 0;

  private readonly blockCols: number;
  private readonly blockRemaining: Int32Array;
  private readonly blockSumC: Float64Array;
  private readonly blockSumR: Float64Array;

  private sweeping = false;
  private sweepOrder = new Int32Array(0);
  private sweepDist = new Float64Array(0);
  private sweepCursor = 0;
  private sweepStep = 0;
  private readonly sweepSteps = Math.max(1, Math.ceil(TUNING.mow.sweepSeconds / TUNING.dt - 1e-9));

  constructor(level: SimLevel) {
    const mow = level.mow;
    if (!mow) throw new Error('Mower needs a level with a mow definition');
    const cell = mow.cell ?? TUNING.mow.cell;
    const { area } = mow;
    const cols = Math.max(1, Math.ceil((area.x1 - area.x0) / cell - 1e-9));
    const rows = Math.max(1, Math.ceil((area.z1 - area.z0) / cell - 1e-9));
    const mowable = new Uint8Array(cols * rows);

    // The cutter cannot reach grass closer to an obstacle than robotRadius - cutRadius.
    const reach = Math.max(0, robotTuning(level.robot).radius - this.cutRadius);
    for (let r = 0; r < rows; r++) {
      const z = area.z0 + (r + 0.5) * cell;
      for (let c = 0; c < cols; c++) {
        const x = area.x0 + (c + 0.5) * cell;
        if (x > area.x1 || z > area.z1) continue;
        if (distToRectEdge(level.bounds, x, z) < reach) continue;
        mowable[r * cols + c] = 1;
      }
    }
    const box: Rect = { x0: 0, z0: 0, x1: 0, z1: 0 };
    for (const shape of [...level.colliders, ...(mow.exclude ?? [])]) {
      colliderBounds(shape, box);
      const [c0, c1] = cellSpan(box.x0 - reach - cell, box.x1 + reach + cell, area.x0, cell, cols);
      const [r0, r1] = cellSpan(box.z0 - reach - cell, box.z1 + reach + cell, area.z0, cell, rows);
      for (let r = r0; r <= r1; r++) {
        const z = area.z0 + (r + 0.5) * cell;
        for (let c = c0; c <= c1; c++) {
          const i = r * cols + c;
          if (mowable[i] === 1 && sdCollider(shape, area.x0 + (c + 0.5) * cell, z) < reach) {
            mowable[i] = 0;
          }
        }
      }
    }

    this.mask = {
      cols,
      rows,
      cell,
      x0: area.x0,
      z0: area.z0,
      data: new Uint8Array(cols * rows),
      mowable,
      version: 0,
    };
    this.finishAt = Math.min(1, mow.finishAt ?? TUNING.mow.finishAt);

    this.blockCols = Math.ceil(cols / HINT_BLOCK);
    const blocks = this.blockCols * Math.ceil(rows / HINT_BLOCK);
    this.blockRemaining = new Int32Array(blocks);
    this.blockSumC = new Float64Array(blocks);
    this.blockSumR = new Float64Array(blocks);
    let count = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (mowable[r * cols + c] === 0) continue;
        const b = this.blockOf(r, c);
        this.blockRemaining[b]++;
        this.blockSumC[b] += c;
        this.blockSumR[b] += r;
        count++;
      }
    }
    this.mowableCells = count;
  }

  /** mown / mowable, 1 when there is nothing to mow. Exactly 1 once every mowable cell is mown. */
  get coverage(): number {
    return this.mowableCells > 0 ? this.mown / this.mowableCells : 1;
  }

  /** True while the finish sweep is still cutting. */
  get sweepActive(): boolean {
    return this.sweeping;
  }

  /**
   * Stamp the capsule swept by the cutter while the robot center moved (px, pz) -> (x, z).
   * Returns the number of newly mown cells (and emits a `mow` event when there are any).
   */
  stamp(px: number, pz: number, x: number, z: number, emit: (e: SimEvent) => void): number {
    const m = this.mask;
    const reach = this.cutRadius;
    const [c0, c1] = cellSpan(
      Math.min(px, x) - reach,
      Math.max(px, x) + reach,
      m.x0,
      m.cell,
      m.cols,
    );
    const [r0, r1] = cellSpan(
      Math.min(pz, z) - reach,
      Math.max(pz, z) + reach,
      m.z0,
      m.cell,
      m.rows,
    );
    const abx = x - px;
    const abz = z - pz;
    const len2 = abx * abx + abz * abz;
    const reach2 = reach * reach;
    let cut = 0;
    for (let r = r0; r <= r1; r++) {
      const dz = m.z0 + (r + 0.5) * m.cell - pz;
      for (let c = c0; c <= c1; c++) {
        const i = r * m.cols + c;
        if (m.data[i] === MOWN || m.mowable[i] === 0) continue;
        const dx = m.x0 + (c + 0.5) * m.cell - px;
        const t = len2 > 0 ? clamp((dx * abx + dz * abz) / len2, 0, 1) : 0;
        const ex = dx - abx * t;
        const ez = dz - abz * t;
        if (ex * ex + ez * ez > reach2) continue;
        this.cut(i, r, c);
        cut++;
      }
    }
    if (cut > 0) {
      m.version++;
      emit({ type: 'mow', cells: cut, x, z });
    }
    return cut;
  }

  /** Begin the finish sweep: every remaining cell is cut by a wave expanding from (x, z). */
  startSweep(x: number, z: number): void {
    const m = this.mask;
    const left: number[] = [];
    const distOf = new Float64Array(m.data.length);
    for (let i = 0; i < m.data.length; i++) {
      if (m.mowable[i] === 0 || m.data[i] === MOWN) continue;
      const r = Math.floor(i / m.cols);
      distOf[i] = Math.hypot(
        m.x0 + (i - r * m.cols + 0.5) * m.cell - x,
        m.z0 + (r + 0.5) * m.cell - z,
      );
      left.push(i);
    }
    left.sort((a, b) => distOf[a] - distOf[b] || a - b);
    this.sweepOrder = Int32Array.from(left);
    this.sweepDist = Float64Array.from(left, (i) => distOf[i]);
    this.sweepCursor = 0;
    this.sweepStep = 0;
    this.sweeping = left.length > 0;
  }

  /** Advance the finish sweep by one step; returns the number of cells it cut. */
  stepSweep(emit: (e: SimEvent) => void): number {
    if (!this.sweeping) return 0;
    const m = this.mask;
    this.sweepStep++;
    const finished = this.sweepStep >= this.sweepSteps;
    const wave = this.sweepDist[this.sweepDist.length - 1] * (this.sweepStep / this.sweepSteps);
    let cut = 0;
    let sx = 0;
    let sz = 0;
    while (
      this.sweepCursor < this.sweepOrder.length &&
      (finished || this.sweepDist[this.sweepCursor] <= wave)
    ) {
      const i = this.sweepOrder[this.sweepCursor++];
      if (m.data[i] === MOWN) continue;
      const r = Math.floor(i / m.cols);
      const c = i - r * m.cols;
      this.cut(i, r, c);
      cut++;
      sx += m.x0 + (c + 0.5) * m.cell;
      sz += m.z0 + (r + 0.5) * m.cell;
    }
    if (finished) this.sweeping = false;
    if (cut > 0) {
      m.version++;
      emit({ type: 'mow', cells: cut, x: sx / cut, z: sz / cut });
    }
    return cut;
  }

  /** Is the grass at (x, z) mowable and still uncut? */
  isUnmown(x: number, z: number): boolean {
    const m = this.mask;
    const c = Math.floor((x - m.x0) / m.cell);
    const r = Math.floor((z - m.z0) / m.cell);
    if (c < 0 || r < 0 || c >= m.cols || r >= m.rows) return false;
    const i = r * m.cols + c;
    return m.mowable[i] === 1 && m.data[i] !== MOWN;
  }

  /**
   * Center of a nearby uncut region, for hints: the block of cells (preferring blocks with a decent
   * amount of grass left) whose centroid is nearest to (x, z), then its uncut cell closest to that
   * centroid. Cheap: a scan over the block table plus one block. False when nothing is left.
   */
  nearestUnmown(x: number, z: number, out: V2): boolean {
    const m = this.mask;
    let best = -1;
    let bestD2 = Infinity;
    let any = -1;
    let anyD2 = Infinity;
    for (let b = 0; b < this.blockRemaining.length; b++) {
      const n = this.blockRemaining[b];
      if (n === 0) continue;
      const dx = m.x0 + (this.blockSumC[b] / n + 0.5) * m.cell - x;
      const dz = m.z0 + (this.blockSumR[b] / n + 0.5) * m.cell - z;
      const d2 = dx * dx + dz * dz;
      if (d2 < anyD2) {
        anyD2 = d2;
        any = b;
      }
      if (n >= HINT_MIN_CELLS && d2 < bestD2) {
        bestD2 = d2;
        best = b;
      }
    }
    const block = best >= 0 ? best : any;
    if (block < 0) return false;

    const n = this.blockRemaining[block];
    const cc = this.blockSumC[block] / n;
    const cr = this.blockSumR[block] / n;
    const bc = block % this.blockCols;
    const br = Math.floor(block / this.blockCols);
    let pick = -1;
    let pickD2 = Infinity;
    for (let r = br * HINT_BLOCK; r < Math.min(m.rows, (br + 1) * HINT_BLOCK); r++) {
      for (let c = bc * HINT_BLOCK; c < Math.min(m.cols, (bc + 1) * HINT_BLOCK); c++) {
        const i = r * m.cols + c;
        if (m.mowable[i] === 0 || m.data[i] === MOWN) continue;
        const d2 = (c - cc) * (c - cc) + (r - cr) * (r - cr);
        if (d2 < pickD2) {
          pickD2 = d2;
          pick = i;
        }
      }
    }
    if (pick < 0) return false;
    const row = Math.floor(pick / m.cols);
    out.x = m.x0 + (pick - row * m.cols + 0.5) * m.cell;
    out.z = m.z0 + (row + 0.5) * m.cell;
    return true;
  }

  private blockOf(r: number, c: number): number {
    return Math.floor(r / HINT_BLOCK) * this.blockCols + Math.floor(c / HINT_BLOCK);
  }

  private cut(i: number, r: number, c: number): void {
    this.mask.data[i] = MOWN;
    this.mown++;
    const b = this.blockOf(r, c);
    this.blockRemaining[b]--;
    this.blockSumC[b] -= c;
    this.blockSumR[b] -= r;
  }
}
