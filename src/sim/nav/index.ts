/**
 * Navigation for robots: occupancy grid, A* paths, reachability / distance fields, field descent for the
 * battery rescue and the HUD arrow, and a pure-pursuit follower. Pure and deterministic.
 *
 * Typical use:
 *   const grid = buildNavGrid(level, followRadius(robotRadius));   // plan FOLLOWED paths on this grid
 *   const field = stationField(grid, level.stations);                // once per level
 *   const path = pathToStation(grid, field, { x, z }, level.stations);
 *   const follower = new PathFollower(path, { robot, speedRatio });
 *   const intent = follower.update(x, z, heading, speed);            // each step -> controller
 */
export { FOLLOW_RADIUS_SCALE, buildNavGrid, followRadius } from './grid';
export {
  cellCenter,
  cellIndex,
  isWalkable,
  lineOfSight,
  nearestWalkable,
  nearestWalkableIndex,
} from './grid';
export type { NavGrid, NavGridOptions } from './grid';
export { alignPathEnd, findPath, pathLength } from './search';
export type { FindPathOptions } from './search';
export {
  distanceAt,
  distanceField,
  headingToward,
  pathFromField,
  pathToStation,
  reachableFrom,
  reachableJoin,
  stationField,
} from './field';
export { PathFollower } from './follower';
export type { PathFollowerOptions } from './follower';
