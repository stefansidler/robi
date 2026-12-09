import type { LevelSpec, WallSegment } from '../types';
import { dock, hiddenStars, prop, room, shell, trail } from './room';

const bounds = room(19, 14.5);
const sideDoor = 4.65;
const endDoor = 3.52;
const halfDoor = 2; // The cutaway doorway model spans 4u, with a 3.52u clear opening.
const halfWall = 0.09;

function partition(axis: 'x' | 'z', from: number, to: number): WallSegment {
  const across = axis === 'x';
  const mid = (from + to) / 2;
  const half = (to - from) / 2;
  return {
    x: across ? mid : 0,
    z: across ? 0 : mid,
    hw: across ? half : halfWall,
    hd: across ? halfWall : half,
    height: 0.54,
    style: 'partition',
    color: '#D1DCD1',
  };
}

export const bigHouse: LevelSpec = {
  id: 'big-house',
  robot: 'vacuum',
  number: 4,
  bounds,
  stations: [dock(-8.39, -endDoor, Math.PI / 2), dock(8.39, endDoor, -Math.PI / 2)],
  scene: {
    theme: 'indoor',
    background: '#E1E9DF',
    camera: { mode: 'follow', followSpan: 11.5 },
    floors: [
      { surface: 'wood', rect: bounds },
      { surface: 'tile', rect: { x0: 0, z0: bounds.z0, x1: bounds.x1, z1: 0 } },
      { surface: 'carpet', tint: '#F6E2F0', rect: { x0: bounds.x0, z0: 0, x1: 0, z1: bounds.z1 } },
      { surface: 'carpet', tint: '#DDEFF4', rect: { x0: 0, z0: 0, x1: bounds.x1, z1: bounds.z1 } },
    ],
    walls: [
      ...shell(bounds, '#BFDACA'),
      partition('z', bounds.z0 + 0.16, -endDoor - halfDoor),
      partition('z', -endDoor + halfDoor, endDoor - halfDoor),
      partition('z', endDoor + halfDoor, bounds.z1 - 0.16),
      partition('x', bounds.x0 + 0.16, -sideDoor - halfDoor),
      partition('x', -sideDoor + halfDoor, -halfWall),
      partition('x', halfWall, sideDoor - halfDoor),
      partition('x', sideDoor + halfDoor, bounds.x1 - 0.16),
    ],
    props: [
      prop('doorway', -sideDoor, 0),
      prop('doorway', sideDoor, 0),
      prop('doorway', 0, -endDoor, Math.PI / 2),
      prop('doorway', 0, endDoor, Math.PI / 2),

      prop('sofa', -3.98, -6.42),
      prop('rug_rect', -3.98, -4.74),
      prop('floor_lamp', -8.95, -6.77),

      prop('fridge', 3.05, -6.51),
      prop('counter', 4.71, -6.64),
      prop('stove', 6.39, -6.62),
      prop('dining_table', 8.0, -0.85),
      prop('chair', 8.0, -1.96),

      prop('bed', -8.15, 5.52),
      prop('bookshelf', -8.42, 0.4),
      prop('rug_round', -4.34, 3.74, 0, 0.81),

      prop('toy_box', 0.83, 6.65),
      prop('teddy', 1.98, 6.53, -0.23),
      prop('blocks', 4.52, 3.22),
    ],
  },
  collectibles: trail(
    ['crumb', -6.01, -3.49],
    ['crumb', -4.75, -4.35],
    ['dustbunny', -3.02, -3.83],
    ['crumb', -1.54, -3.21],
    ['crumb', 0.96, -3.43],
    ['cereal', 2.31, -4.32],
    ['cereal', 4.02, -4.59],
    ['cereal', 5.64, -3.96],
    ['crumb', 6.05, -2.54],
    ['cereal', 4.73, -1.44],
    ['crumb', 4.51, 0.86],
    ['crumb', 3.16, 1.83],
    ['cereal', 2.63, 3.66],
    ['crumb', 3.56, 4.78],
    ['dustbunny', 5.08, 5.54],
    ['crumb', 6.23, 4.44],
    ['crumb', 6.01, 2.35],
    ['dustbunny', 1.27, 3.36],
    ['crumb', -1.18, 3.52],
    ['crumb', -2.61, 4.39],
    ['cereal', -4.14, 5.23],
    ['crumb', -5.76, 4.61],
    ['dustbunny', -6.42, 3.12],
    ['crumb', -5.31, 1.83],
    ['crumb', -4.54, 0.78],
  ),
  stars: hiddenStars([-7.01, -6.12], [8.1, -3.75], [-2.41, 6.04]),
};
