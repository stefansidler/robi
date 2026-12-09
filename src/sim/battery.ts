import { clamp, lerp } from './math';
import { TUNING } from './tuning';
import { batterySegments } from './types';
import type { BatteryMode, BatteryState, BatteryStatus, SimEvent } from './types';

type Emit = (event: SimEvent) => void;
const t = TUNING.battery;

function stateAt(level: number, prev: BatteryState): BatteryState {
  if (level <= 0) return 'empty';
  if (
    level <= t.veryLowAt ||
    ((prev === 'veryLow' || prev === 'empty') && level <= t.veryLowAt + t.clearMargin)
  )
    return 'veryLow';
  if (level <= t.lowAt || (prev !== 'good' && level <= t.lowAt + t.clearMargin)) return 'low';
  return 'good';
}

export class Battery {
  readonly status: BatteryStatus;
  private nextReminder: number = t.lowReminderSeconds;
  private chargeFrom = 0;
  chargeDuration = 0;

  constructor(
    mode: BatteryMode,
    start: number,
    private readonly emit: Emit,
  ) {
    this.status = { level: 1, mode, state: 'good', charging: false, segments: batterySegments(1) };
    this.setLevel(start);
  }

  setMode(mode: BatteryMode): void {
    this.status.mode = mode;
    if (mode === 'off') this.setLevel(1);
  }

  setLevel(value: number): void {
    const b = this.status;
    const prev = b.state;
    const prevLevel = b.level;
    b.level = b.mode === 'off' ? 1 : clamp(value, 0, 1);
    b.segments = batterySegments(b.level);
    b.state = stateAt(b.level, prev);
    if (b.state === prev) return;
    this.nextReminder = t.lowReminderSeconds;
    if (b.charging || b.level >= prevLevel) return;
    if (b.state === 'low') this.emit({ type: 'batteryLow' });
    if (b.state === 'veryLow') this.emit({ type: 'batteryVeryLow' });
    if (b.state === 'empty') this.emit({ type: 'batteryEmpty' });
  }

  drive(speedFraction: number): void {
    const b = this.status;
    if (b.mode === 'off') return;
    if (speedFraction > 1e-8) {
      const rate = t.idleDrain + t.speedDrain * Math.min(1, speedFraction);
      this.setLevel(b.level - (TUNING.dt * rate) / t.fullDriveSeconds[b.mode]);
    }
    if (b.state === 'low' || b.state === 'veryLow') {
      this.nextReminder -= TUNING.dt;
      if (this.nextReminder <= 1e-9) {
        this.emit({ type: 'batteryLow', reminder: true });
        this.nextReminder = t.lowReminderSeconds;
      }
    }
  }

  startCharge(): void {
    this.status.charging = true;
    this.chargeFrom = this.status.level;
    this.chargeDuration = clamp(
      t.chargeSecondsFull * (1 - this.chargeFrom),
      t.chargeSecondsMin,
      t.chargeSecondsFull,
    );
  }

  charge(elapsed: number): void {
    if (!this.status.charging) return;
    const prev = this.status.segments;
    this.setLevel(lerp(this.chargeFrom, 1, Math.min(1, elapsed / this.chargeDuration)));
    for (let segment = prev + 1; segment <= this.status.segments; segment++) {
      this.emit({ type: 'chargeTick', segment, level: this.status.level });
    }
    if (this.status.level === 1) {
      this.status.charging = false;
      this.emit({ type: 'chargeFull' });
    }
  }
}
