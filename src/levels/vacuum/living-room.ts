import type { LevelSpec } from '../types';
import { dock, hiddenStars, prop, room, shell, trail } from './room';

const bounds = room(13, 10);

export const livingRoom: LevelSpec = {
  id: 'living-room',
  robot: 'vacuum',
  number: 1,
  bounds,
  batteryStart: 0.55,
  stations: [dock(-4.75, -3.88)],
  scene: {
    theme: 'indoor',
    background: '#CDE6DB',
    camera: { mode: 'fit', padding: 0.85 },
    floors: [{ surface: 'wood', rect: bounds }],
    walls: shell(bounds, '#A6D3C8'),
    props: [
      prop('sofa', 0.45, -4.14),
      prop('plant', 5.18, -4.36),
      prop('rug_rect', 0.35, -0.65, 0, 1.19),
      prop('coffee_table', 0.35, -0.65),
      prop('tv_stand', -5.99, 1.42, Math.PI / 2),
      prop('armchair', 5.59, 1.17, -Math.PI / 2),
    ],
  },
  // A single, unbroken sweep leads from the open dock mouth around the coffee table.
  collectibles: trail(
    ['crumb', -4.7, -1.6],
    ['crumb', -4.0, -0.53],
    ['crumb', -3.11, 0.54],
    ['crumb', -1.93, 1.42],
    ['crumb', -0.62, 1.92],
    ['crumb', 0.78, 1.98],
    ['crumb', 2.12, 1.48],
    ['crumb', 3.06, 0.46],
    ['crumb', 3.34, -0.83],
    ['crumb', 2.87, -2.04],
    ['dustbunny', 1.48, -2.36],
  ),
  stars: hiddenStars([-3.93, 3.6], [3.36, -3.81], [4.67, 3.76]),
};
