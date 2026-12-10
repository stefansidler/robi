import type { LevelSpec } from '../types';
import { dock, doorWall, hiddenStars, prop, room, shell, trail } from './room';

// A long hallway through the middle. Four rooms behind it (library, kitchen, dining room, toy room) and
// three in front (bedroom, living room, kids' room). Neighbouring rooms also share doorways.
const bounds = room(30, 20);
const inner = 0.16;
const hall = 2;
const backDoors = [-11.25, -3.75, 3.75, 11.25];
const frontDoors = [-10, 0, 10];
const runs = [
  doorWall('x', -hall, bounds.x0 + inner, bounds.x1 - inner, backDoors),
  doorWall('x', hall, bounds.x0 + inner, bounds.x1 - inner, frontDoors),
  ...[-7.5, 0, 7.5].map((x) => doorWall('z', x, bounds.z0 + inner, -hall, [-6])),
  ...[-5, 5].map((x) => doorWall('z', x, hall, bounds.z1 - inner, [6])),
];

export const mansion: LevelSpec = {
  id: 'mansion',
  robot: 'vacuum',
  number: 6,
  bounds,
  stations: [
    dock(-1.4, -8.89),
    dock(13.89, -6, -Math.PI / 2),
    dock(-13.89, 7.5, Math.PI / 2),
    dock(13.89, 7.5, -Math.PI / 2),
  ],
  scene: {
    theme: 'indoor',
    background: '#E9E3DA',
    camera: { mode: 'follow', followSpan: 11.5 },
    floors: [
      { surface: 'wood', rect: bounds },
      {
        surface: 'carpet',
        tint: '#F1E4CF',
        rect: { x0: bounds.x0, z0: -hall, x1: bounds.x1, z1: hall },
      },
      {
        surface: 'carpet',
        tint: '#E3DCEF',
        rect: { x0: bounds.x0, z0: bounds.z0, x1: -7.5, z1: -hall },
      },
      { surface: 'tile', rect: { x0: -7.5, z0: bounds.z0, x1: 0, z1: -hall } },
      {
        surface: 'carpet',
        tint: '#E1EFE8',
        rect: { x0: 7.5, z0: bounds.z0, x1: bounds.x1, z1: -hall },
      },
      {
        surface: 'carpet',
        tint: '#F6E2F0',
        rect: { x0: bounds.x0, z0: hall, x1: -5, z1: bounds.z1 },
      },
      {
        surface: 'carpet',
        tint: '#E7F1D8',
        rect: { x0: 5, z0: hall, x1: bounds.x1, z1: bounds.z1 },
      },
    ],
    walls: [...shell(bounds, '#D9CDBE'), ...runs.flatMap((r) => r.walls)],
    props: [
      ...runs.flatMap((r) => r.props),

      // Hallway
      prop('plant', -7.5, -1.55),
      prop('plant', 7.5, -1.55),
      prop('plant', -5, 1.55),
      prop('plant', 5, 1.55),

      // Library
      prop('bookshelf', -13.2, -9.58),
      prop('bookshelf', -11.4, -9.58),
      prop('bookshelf', -9.6, -9.58),
      prop('armchair', -13.9, -3.2, Math.PI / 2),
      prop('rug_round', -11.5, -5.8, 0, 0.8),

      // Kitchen
      prop('fridge', -6.81, -9.3),
      prop('counter', -5.21, -9.41),
      prop('stove', -3.57, -9.38),

      // Dining room
      prop('dining_table', 3.75, -6),
      prop('chair', 2.95, -7.1),
      prop('chair', 4.55, -7.1),
      prop('chair', 2.95, -4.9, Math.PI),
      prop('chair', 4.55, -4.9, Math.PI),
      prop('plant', 0.55, -9.4),
      prop('plant', 6.95, -9.4),

      // Toy room
      prop('toy_box', 9, -9.41),
      prop('blocks', 10.6, -9.6),
      prop('teddy', 12.2, -9.57),
      prop('rug_round', 10.6, -6.2, 0, 0.8),
      prop('toy_car', 13.6, -3.0, -0.4),

      // Bedroom
      prop('bed', -13.7, 3.59),
      prop('rug_round', -9.5, 6, 0, 0.9),
      prop('floor_lamp', -14.4, 9.4),
      prop('plant', -5.55, 9.4),

      // Living room
      prop('sofa', 0, 9.19, Math.PI),
      prop('rug_rect', 0, 6.2),
      prop('coffee_table', 0, 5.8),
      prop('plant', -4.45, 9.4),
      prop('plant', 4.45, 9.4),

      // Kids' room
      prop('bed', 13.7, 3.59, 0, 0.9),
      prop('toy_box', 6, 9.41),
      prop('teddy', 8, 9.57),
      prop('toy_ball', 9.5, 6.2),
    ],
  },
  collectibles: trail(
    ['cereal', -1.6, -6.6],
    ['cereal', -3.0, -6.0],
    ['crumb', -4.4, -6.6],
    ['cereal', -5.8, -5.6],
    ['crumb', -4.2, -4.2],
    ['dustbunny', -2.2, -3.6],
    ['crumb', -8.9, -6.0],
    ['crumb', -10.2, -7.8],
    ['dustbunny', -11.6, -5.8],
    ['crumb', -12.4, -3.6],
    ['crumb', -10.0, -3.5],
    ['crumb', -11.3, -0.2],
    ['dustbunny', -13.2, 0.4],
    ['crumb', -8.8, 0.6],
    ['crumb', -10.0, 3.4],
    ['crumb', -11.6, 5.6],
    ['dustbunny', -9.6, 6.2],
    ['crumb', -8.0, 8.2],
    ['crumb', -6.4, 6.0],
    ['crumb', -3.6, 6.0],
    ['cereal', -2.2, 7.6],
    ['dustbunny', 0, 7.4],
    ['cereal', 2.2, 7.6],
    ['crumb', 3.6, 6.0],
    ['crumb', 1.8, 3.4],
    ['crumb', -1.8, 3.4],
    ['crumb', 6.4, 6.0],
    ['crumb', 8.0, 7.6],
    ['dustbunny', 9.6, 4.6],
    ['crumb', 11.4, 6.4],
    ['cereal', 10.6, 8.6],
    ['crumb', 11.2, 3.2],
    ['crumb', 10.0, 0.2],
    ['dustbunny', 12.8, -0.4],
    ['crumb', 7.4, 0.4],
    ['crumb', 4.6, -0.3],
    ['cereal', 0, 0.4],
    ['crumb', -4.4, 0.3],
    ['crumb', 11.25, -3.2],
    ['crumb', 9.0, -6.6],
    ['dustbunny', 11.2, -7.8],
    ['crumb', 12.3, -4.4],
    ['crumb', 6.2, -6.0],
    ['cereal', 5.6, -8.6],
    ['cereal', 3.75, -8.6],
    ['crumb', 1.9, -8.6],
    ['crumb', 1.3, -6.0],
    ['dustbunny', 3.75, -3.3],
  ),
  stars: hiddenStars([-14.2, -8.4], [14.3, 1.4], [-4.3, 8.4]),
};
