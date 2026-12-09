import type { RobotKind } from '../sim/types';
import { MOWER_LEVELS } from './mower';
import type { LevelDef } from './types';
import { VACUUM_LEVELS } from './vacuum';

export { buildLevel } from './build';
export type * from './types';

export const LEVELS: readonly LevelDef[] = [...VACUUM_LEVELS, ...MOWER_LEVELS];

export function levelsFor(robot: RobotKind): readonly LevelDef[] {
  return LEVELS.filter((l) => l.robot === robot).sort((a, b) => a.number - b.number);
}

export function getLevel(id: string): LevelDef {
  const level = LEVELS.find((l) => l.id === id);
  if (!level) {
    throw new Error(
      `Unknown level "${id}". Known: ${LEVELS.map((l) => l.id).join(', ') || '(none)'}`,
    );
  }
  return level;
}
