/**
 * Collectibles and gold stars. The World owns the progress-idle clock (seconds without any progress);
 * the magnet pickup radius grows with it. Pickups work in every phase, also while the robot auto-drives.
 */
import { clamp } from './math';
import { TUNING } from './tuning';
import type { CollectibleState, SimEvent, SimLevel, StarState } from './types';

/** Extra pickup radius from the idle magnet: 0 until `magnetIdleSeconds`, then growing to `magnetMaxExtra`. */
export function magnetExtra(idleSeconds: number): number {
  const c = TUNING.collect;
  return clamp((idleSeconds - c.magnetIdleSeconds) * c.magnetGrowPerSecond, 0, c.magnetMaxExtra);
}

export class Collector {
  readonly items: CollectibleState[];
  readonly stars: StarState[];
  collected = 0;
  starsCollected = 0;
  /** 1, 2, 3... while pickups follow each other within `comboSeconds`; 0 before the first pickup. */
  combo = 0;

  private lastPickup = -Infinity;

  constructor(level: SimLevel) {
    this.items = level.collectibles.map((c) => ({ ...c, collected: false }));
    this.stars = level.stars.map((s) => ({ ...s, collected: false }));
  }

  get total(): number {
    return this.items.length;
  }

  /**
   * Pick up everything the robot (center x, z; radius r) touches this step.
   * Returns true when anything was collected (collectible or star), i.e. when progress was made.
   */
  update(
    x: number,
    z: number,
    r: number,
    idleSeconds: number,
    now: number,
    emit: (e: SimEvent) => void,
  ): boolean {
    let progress = false;

    const reach = r + TUNING.collect.pickupExtra + magnetExtra(idleSeconds);
    const reach2 = reach * reach;
    for (const item of this.items) {
      if (item.collected) continue;
      const dx = item.x - x;
      const dz = item.z - z;
      if (dx * dx + dz * dz > reach2) continue;
      item.collected = true;
      this.collected++;
      this.combo = now - this.lastPickup <= TUNING.collect.comboSeconds ? this.combo + 1 : 1;
      this.lastPickup = now;
      progress = true;
      emit({
        type: 'pickup',
        id: item.id,
        kind: item.kind,
        x: item.x,
        z: item.z,
        combo: this.combo,
      });
    }

    const starReach2 = TUNING.star.pickupRadius * TUNING.star.pickupRadius;
    for (const star of this.stars) {
      if (star.collected) continue;
      const dx = star.x - x;
      const dz = star.z - z;
      if (dx * dx + dz * dz > starReach2) continue;
      star.collected = true;
      this.starsCollected++;
      progress = true;
      emit({ type: 'star', id: star.id, x: star.x, z: star.z, total: this.starsCollected });
    }
    return progress;
  }

  /** Nearest uncollected item to (x, z), or null when everything is collected. */
  nearestUncollected(x: number, z: number): CollectibleState | null {
    let best: CollectibleState | null = null;
    let bestD2 = Infinity;
    for (const item of this.items) {
      if (item.collected) continue;
      const d2 = (item.x - x) * (item.x - x) + (item.z - z) * (item.z - z);
      if (d2 < bestD2) {
        bestD2 = d2;
        best = item;
      }
    }
    return best;
  }
}
