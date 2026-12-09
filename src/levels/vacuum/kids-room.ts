import type { LevelSpec } from '../types';
import { dock, hiddenStars, prop, room, shell, trail } from './room';

const bounds = room(14, 11);

export const kidsRoom: LevelSpec = {
  id: 'kids-room',
  robot: 'vacuum',
  number: 3,
  bounds,
  stations: [dock(4.62, -4.24)],
  scene: {
    theme: 'indoor',
    background: '#E4DCF1',
    camera: { mode: 'fit', padding: 0.85 },
    floors: [{ surface: 'carpet', rect: bounds, tint: '#EBE2FA' }],
    walls: shell(bounds, '#D2C0DE'),
    props: [
      prop('bed', -5.65, -3.77),
      prop('bookshelf', -1.41, -5.04),
      prop('toy_box', 0.06, -4.91),
      prop('rug_round', -3.85, 1.0, 0, 1.06),
      prop('teddy', -3.9, 1.0, 0.21),
      prop('blocks', -0.35, -0.25),
      prop('toy_ball', 4.45, 1.74),
      prop('toy_car', 0.9, 2.68, -0.32),
    ],
  },
  collectibles: trail(
    ['crumb', 4.53, -1.89],
    ['crumb', 3.11, -1.37],
    ['dustbunny', 1.98, -2.4],
    ['crumb', 0.49, -3.33],
    ['crumb', -1.02, -2.62],
    ['cereal', -2.54, -3.05],
    ['dustbunny', -3.39, -1.68],
    ['crumb', -4.59, -1.06],
    ['crumb', -5.47, 0.08],
    ['crumb', -5.44, 1.63],
    ['cereal', -4.18, 2.8],
    ['crumb', -2.66, 2.16],
    ['crumb', -1.79, 0.94],
    ['crumb', -0.44, 1.24],
    ['crumb', 1.03, 0.58],
    ['cereal', 2.32, 1.26],
    ['crumb', 2.83, 2.8],
    ['dustbunny', 1.77, 4.05],
  ),
  stars: hiddenStars([-5.76, 3.82], [2.26, -4.42], [5.76, 0.03]),
};
