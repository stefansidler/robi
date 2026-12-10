import { buildLevel } from '../build';
import type { LevelDef } from '../types';
import { appleOrchard } from './apple-orchard';
import { bigPark } from './big-park';
import { flowerGarden } from './flower-garden';
import { frontLawn } from './front-lawn';
import { playgroundPark } from './playground-park';
import { pondYard } from './pond-yard';

export const MOWER_LEVELS: LevelDef[] = [
  frontLawn,
  flowerGarden,
  pondYard,
  playgroundPark,
  appleOrchard,
  bigPark,
].map((spec) => buildLevel(spec));
