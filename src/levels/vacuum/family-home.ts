import type { LevelSpec } from '../types';
import { dock, doorWall, halfWall, hiddenStars, prop, room, shell, trail } from './room';

// Six rooms in a 3 x 2 grid: living room, kitchen and dining room at the back; bedroom, play hall and
// kids' room at the front. Every neighbouring pair of rooms shares a wide doorway.
const bounds = room(24, 17);
const inner = 0.16;
const side = 4;
const sideDoor = 4.25;
const across = [
  doorWall('x', 0, bounds.x0 + inner, -side - halfWall, [-8]),
  doorWall('x', 0, -side + halfWall, side - halfWall, [0]),
  doorWall('x', 0, side + halfWall, bounds.x1 - inner, [8]),
  doorWall('z', -side, bounds.z0 + inner, bounds.z1 - inner, [-sideDoor, sideDoor]),
  doorWall('z', side, bounds.z0 + inner, bounds.z1 - inner, [-sideDoor, sideDoor]),
];

export const familyHome: LevelSpec = {
  id: 'family-home',
  robot: 'vacuum',
  number: 5,
  bounds,
  stations: [
    dock(2.3, -7.39),
    dock(-10.89, sideDoor, Math.PI / 2),
    dock(10.89, sideDoor, -Math.PI / 2),
  ],
  scene: {
    theme: 'indoor',
    background: '#E4E6EF',
    camera: { mode: 'follow', followSpan: 11.5 },
    floors: [
      { surface: 'wood', rect: bounds },
      { surface: 'tile', rect: { x0: -side, z0: bounds.z0, x1: side, z1: 0 } },
      {
        surface: 'carpet',
        tint: '#E6EEF6',
        rect: { x0: side, z0: bounds.z0, x1: bounds.x1, z1: 0 },
      },
      {
        surface: 'carpet',
        tint: '#F6E2F0',
        rect: { x0: bounds.x0, z0: 0, x1: -side, z1: bounds.z1 },
      },
      {
        surface: 'carpet',
        tint: '#E7F1D8',
        rect: { x0: side, z0: 0, x1: bounds.x1, z1: bounds.z1 },
      },
    ],
    walls: [...shell(bounds, '#C9D5E6'), ...across.flatMap((w) => w.walls)],
    props: [
      ...across.flatMap((w) => w.props),

      // Living room
      prop('sofa', -8, -7.69),
      prop('rug_rect', -8, -5.6),
      prop('floor_lamp', -11.45, -7.95),
      prop('armchair', -11.1, -1.4, Math.PI / 2),
      prop('plant', -4.45, -7.95),

      // Kitchen
      prop('fridge', -3.31, -7.8),
      prop('counter', -1.7, -7.91),
      prop('stove', -0.06, -7.88),

      // Dining room
      prop('dining_table', 8, -4.25),
      prop('chair', 7.2, -5.35),
      prop('chair', 8.8, -5.35),
      prop('chair', 7.2, -3.15, Math.PI),
      prop('chair', 8.8, -3.15, Math.PI),
      prop('bookshelf', 10, -8.08),
      prop('plant', 11.45, -7.95),

      // Bedroom
      prop('bed', -10.7, 6.84),
      prop('rug_round', -7.6, 4.4, 0, 0.8),
      prop('plant', -4.45, 7.95),

      // Play hall
      prop('rug_round', 0, 4.6, 0, 0.9),
      prop('coffee_table', 0, 4.6),
      prop('plant', -3.45, 7.95),
      prop('plant', 3.45, 7.95),

      // Kids' room
      prop('toy_box', 5.32, 0.52),
      prop('rug_round', 7.5, 4.6, 0, 0.8),
      prop('blocks', 6.5, 8.1),
      prop('teddy', 11.4, 7.95, -0.4),
      prop('toy_car', 7.4, 5.4, 0.5),
    ],
  },
  collectibles: trail(
    ['cereal', 1.8, -5.4],
    ['cereal', 0.5, -4.6],
    ['crumb', -0.8, -3.8],
    ['cereal', -2.2, -4.3],
    ['crumb', -3.0, -5.4],
    ['crumb', -4.9, -4.3],
    ['dustbunny', -6.2, -3.6],
    ['crumb', -7.6, -5.4],
    ['crumb', -9.4, -5.8],
    ['dustbunny', -9.0, -2.8],
    ['crumb', -7.4, -1.6],
    ['crumb', -8.0, 1.4],
    ['crumb', -9.6, 2.2],
    ['dustbunny', -8.4, 3.6],
    ['crumb', -6.6, 3.4],
    ['crumb', -5.2, 4.4],
    ['crumb', -2.9, 4.3],
    ['cereal', -2.2, 2.8],
    ['crumb', -1.6, 6.4],
    ['dustbunny', 0, 6.8],
    ['crumb', 1.6, 6.4],
    ['cereal', 2.0, 2.8],
    ['crumb', 3.0, 4.3],
    ['crumb', 5.0, 3.4],
    ['crumb', 6.0, 6.6],
    ['dustbunny', 8.4, 6.8],
    ['crumb', 9.2, 4.0],
    ['crumb', 7.4, 2.2],
    ['cereal', 8.0, 1.0],
    ['crumb', 8.0, -1.4],
    ['crumb', 5.8, -2.2],
    ['dustbunny', 5.4, -4.25],
    ['crumb', 6.2, -6.6],
    ['crumb', 8.0, -6.9],
    ['crumb', 9.8, -6.4],
    ['dustbunny', 10.6, -4.25],
    ['crumb', 10.2, -2.0],
  ),
  stars: hiddenStars([-10.9, -6.7], [10.6, 7.5], [-2.9, 7.6]),
};
