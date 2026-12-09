import type { SteerStyle } from '../input/types';
import type { CameraView } from '../render/camera';
import type { BatteryMode, RobotKind } from '../sim/types';

export interface Settings {
  batteryMode: BatteryMode;
  volume: number;
  music: boolean;
  style: SteerStyle;
  cameraView: CameraView;
}

export const paintbox = [
  { name: 'Sky', color: '#4FC3F7' },
  { name: 'Leaf', color: '#7ED957' },
  { name: 'Peach', color: '#FF9179' },
  { name: 'Lilac', color: '#B9A2EE' },
  { name: 'Honey', color: '#FFD05C' },
] as const;

const KEY = 'robi.playbook.v1';
const defaults: Settings = {
  batteryMode: 'normal',
  volume: 0.4,
  music: true,
  style: 'follow',
  cameraView: 'overhead',
};
const batteryModes = new Set<BatteryMode>(['off', 'relaxed', 'normal', 'frequent']);
const validId = /^[a-z0-9][a-z0-9-]{0,79}$/;
const isRecord = (x: unknown): x is Record<string, unknown> =>
  x !== null && typeof x === 'object' && !Array.isArray(x);
const isTint = (x: unknown): x is string => paintbox.some(({ color }) => color === x);

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
interface Save {
  settings: Settings;
  tint: string | null;
  stars: Record<string, number>;
  plugSeen: boolean;
}

function decode(data: unknown): Save {
  const obj = isRecord(data) ? data : {};
  const opts = isRecord(obj.settings) ? obj.settings : {};
  const stars: Record<string, number> = Object.create(null);
  if (isRecord(obj.stars)) {
    for (const [id, count] of Object.entries(obj.stars)) {
      if (validId.test(id) && typeof count === 'number' && Number.isInteger(count) && count > 0) {
        stars[id] = Math.min(3, count);
      }
    }
  }
  return {
    settings: {
      batteryMode: batteryModes.has(opts.batteryMode as BatteryMode)
        ? (opts.batteryMode as BatteryMode)
        : defaults.batteryMode,
      music: typeof opts.music === 'boolean' ? opts.music : defaults.music,
      volume:
        typeof opts.volume === 'number' && Number.isFinite(opts.volume)
          ? Math.max(0, Math.min(1, opts.volume))
          : defaults.volume,
      style: opts.style === 'joystick' ? 'joystick' : 'follow',
      cameraView: opts.cameraView === 'third-person' ? 'third-person' : defaults.cameraView,
    },
    tint: isTint(obj.tint) ? obj.tint : null,
    stars,
    plugSeen: obj.plugSeen === true,
  };
}

function browserStore(): Store | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Storage is optional: blocked reads, quota errors and corrupt saves must never prevent play. */
export function createPlaybook(storage: Store | null = browserStore()) {
  let data: unknown;
  try {
    data = JSON.parse(storage?.getItem(KEY) ?? 'null');
  } catch {
    // Missing or unreadable save; start with a fresh playbook.
  }
  let save = decode(data);
  function persist() {
    try {
      storage?.setItem(KEY, JSON.stringify(save));
    } catch {
      // The in-memory playbook still works in private browsing / a full storage partition.
    }
  }
  return {
    get settings(): Settings {
      return { ...save.settings };
    },
    setSettings(value: Settings) {
      save.settings = decode({ settings: value }).settings;
      persist();
    },
    get tint() {
      return save.tint;
    },
    robotTint(kind: RobotKind) {
      return save.tint ?? paintbox[kind === 'vacuum' ? 0 : 1].color;
    },
    setTint(color: string | null) {
      if (color !== null && !isTint(color)) return;
      save.tint = color;
      persist();
    },
    stars(id: string) {
      return save.stars[id] ?? 0;
    },
    recordStars(id: string, value: number) {
      if (!validId.test(id) || !Number.isInteger(value)) return;
      const count = Math.min(3, value);
      if (count <= (save.stars[id] ?? 0)) return;
      save.stars[id] = count;
      persist();
    },
    get plugSeen() {
      return save.plugSeen;
    },
    markPlugSeen() {
      save.plugSeen = true;
      persist();
    },
    reset() {
      save = decode(null);
      try {
        storage?.removeItem(KEY);
      } catch {
        // Keep working in memory if persistence is unavailable.
      }
    },
  };
}
