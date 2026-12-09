import { buildLevel } from '../build';
import type { LevelDef } from '../types';
import { bigHouse } from './big-house';
import { kidsRoom } from './kids-room';
import { kitchen } from './kitchen';
import { livingRoom } from './living-room';

export const VACUUM_LEVELS: LevelDef[] = [livingRoom, kitchen, kidsRoom, bigHouse].map((spec) =>
  buildLevel(spec),
);
