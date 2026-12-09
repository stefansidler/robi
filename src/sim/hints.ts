/**
 * The gentle guidance hint in `snapshot.hint`. Precedence: the battery's station hint, then "go home"
 * once the objective is done, then (after a while without any progress) a nudge toward the nearest
 * uncollected item / uncut grass. The progress-idle clock is the same one that drives the magnet.
 */
import type { Collector } from './collect';
import type { Mower } from './mow';
import { TUNING } from './tuning';
import type { CollectibleState, HintKind, HintState, Phase, V2 } from './types';

/** The target is recomputed this often (steps); the kind itself is decided every step. */
const REFRESH_STEPS = 15;
/** A new target must be at least this much nearer (ratio) than the current one to replace it. */
const SWITCH_RATIO = 0.8;

/** Per-step inputs, filled by the World into one reused object. */
export interface HintContext {
  step: number;
  phase: Phase;
  idleSeconds: number;
  /** Robot position. */
  x: number;
  z: number;
  /** Visible waypoint toward the nearest station, or the park point when directly reachable. */
  home: V2 | null;
  /** The battery system asks for the "go charge" hint, which overrides everything. */
  stationHint: boolean;
}

export class HintTracker {
  /** Published as `snapshot.hint`; mutated in place. */
  readonly hint: HintState = { kind: 'none', target: null };

  private readonly collector: Collector;
  private readonly mower: Mower | null;
  private readonly target: V2 = { x: 0, z: 0 };
  private readonly candidate: V2 = { x: 0, z: 0 };
  private current: CollectibleState | null = null;
  private haveMowTarget = false;
  private lastRefresh = -Infinity;

  constructor(collector: Collector, mower: Mower | null) {
    this.collector = collector;
    this.mower = mower;
  }

  update(ctx: HintContext): void {
    const hint = this.hint;
    const kind = this.decide(ctx);

    if (kind === 'none' || ((kind === 'station' || kind === 'home') && !ctx.home)) {
      this.clear();
      return;
    }
    if (kind === 'station' || kind === 'home') {
      this.forget(kind);
      this.target.x = ctx.home?.x ?? 0;
      this.target.z = ctx.home?.z ?? 0;
      hint.kind = kind;
      hint.target = this.target;
      return;
    }

    const switched = hint.kind !== kind;
    if (switched) this.forget(kind);
    if (switched || ctx.step - this.lastRefresh >= REFRESH_STEPS) {
      this.lastRefresh = ctx.step;
      const found = kind === 'collect' ? this.retargetCollect(ctx) : this.retargetMow(ctx);
      if (!found) {
        this.clear();
        return;
      }
    }
    hint.kind = kind;
    hint.target = this.target;
  }

  private decide(ctx: HintContext): HintKind {
    if (ctx.stationHint) return 'station';
    if (ctx.phase === 'goHome') return 'home';
    if (ctx.phase === 'driving' && ctx.idleSeconds >= TUNING.hint.idleSeconds) {
      return this.mower ? 'mow' : 'collect';
    }
    return 'none';
  }

  private clear(): void {
    this.hint.kind = 'none';
    this.hint.target = null;
    this.current = null;
    this.haveMowTarget = false;
    this.lastRefresh = -Infinity;
  }

  /** Drop the sticky target of every hint kind except `keep`. */
  private forget(keep: HintKind): void {
    if (keep !== 'collect') this.current = null;
    if (keep !== 'mow') this.haveMowTarget = false;
  }

  private retargetCollect(ctx: HintContext): boolean {
    const nearest = this.collector.nearestUncollected(ctx.x, ctx.z);
    if (!nearest) return false;
    const cur = this.current;
    if (cur && !cur.collected && cur !== nearest) {
      const dCur = Math.hypot(cur.x - ctx.x, cur.z - ctx.z);
      const dNew = Math.hypot(nearest.x - ctx.x, nearest.z - ctx.z);
      this.current = dNew < dCur * SWITCH_RATIO ? nearest : cur;
    } else {
      this.current = nearest;
    }
    this.target.x = this.current.x;
    this.target.z = this.current.z;
    return true;
  }

  private retargetMow(ctx: HintContext): boolean {
    const mower = this.mower;
    if (!mower || !mower.nearestUnmown(ctx.x, ctx.z, this.candidate)) return false;
    if (this.haveMowTarget && mower.isUnmown(this.target.x, this.target.z)) {
      const dCur = Math.hypot(this.target.x - ctx.x, this.target.z - ctx.z);
      const dNew = Math.hypot(this.candidate.x - ctx.x, this.candidate.z - ctx.z);
      if (dNew >= dCur * SWITCH_RATIO) return true;
    }
    this.target.x = this.candidate.x;
    this.target.z = this.candidate.z;
    this.haveMowTarget = true;
    return true;
  }
}
