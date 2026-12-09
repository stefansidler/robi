import { buildLevel } from '../build';
import type { LevelDef } from '../types';
import { flowerGarden } from './flower-garden';
import { frontLawn } from './front-lawn';
import { playgroundPark } from './playground-park';
import { pondYard } from './pond-yard';

export const MOWER_LEVELS: LevelDef[] = [frontLawn, flowerGarden, pondYard, playgroundPark].map(
  (spec) => buildLevel(spec),
);
