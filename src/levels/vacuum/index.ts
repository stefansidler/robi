import { buildLevel } from '../build';
import type { LevelDef } from '../types';
import { bigHouse } from './big-house';
import { familyHome } from './family-home';
import { kidsRoom } from './kids-room';
import { kitchen } from './kitchen';
import { livingRoom } from './living-room';
import { mansion } from './mansion';

export const VACUUM_LEVELS: LevelDef[] = [
  livingRoom,
  kitchen,
  kidsRoom,
  bigHouse,
  familyHome,
  mansion,
].map((spec) => buildLevel(spec));
