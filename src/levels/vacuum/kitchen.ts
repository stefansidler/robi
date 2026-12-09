import type { LevelSpec } from '../types';
import { dock, hiddenStars, prop, room, shell, trail } from './room';

const bounds = room(14, 11);

export const kitchen: LevelSpec = {
  id: 'kitchen',
  robot: 'vacuum',
  number: 2,
  bounds,
  stations: [dock(-5.84, 0.18, Math.PI / 2)],
  scene: {
    theme: 'indoor',
    background: '#D5E6EC',
    camera: { mode: 'fit', padding: 0.85 },
    floors: [{ surface: 'tile', rect: bounds }],
    walls: shell(bounds, '#B6D7E4'),
    props: [
      prop('fridge', -3.55, -4.77),
      prop('counter', -1.89, -4.91),
      prop('stove', -0.21, -4.86),
      prop('plant', 6.12, -4.68),
      prop('rug_rect', -1.92, -3.53, 0, 0.63),
      prop('dining_table', 1.51, -0.43),
      prop('chair', 1.51, -1.54),
      prop('chair', 3.14, -0.43, -Math.PI / 2),
      prop('chair', -1.59, 2.48, -0.15),
    ],
  },
  // A cereal spill curls around the breakfast table, then between the tucked and pulled-out chairs.
  collectibles: trail(
    ['cereal', -3.42, 0.15],
    ['cereal', -2.85, -0.92],
    ['crumb', -2.62, -2.26],
    ['cereal', -1.34, -2.51],
    ['cereal', 0.13, -2.49],
    ['crumb', 1.48, -3.08],
    ['cereal', 3.07, -2.77],
    ['cereal', 4.31, -1.83],
    ['cereal', 4.72, -0.31],
    ['crumb', 4.33, 1.15],
    ['cereal', 2.86, 1.74],
    ['cereal', 1.48, 1.58],
    ['crumb', 0.1, 1.24],
    ['cereal', -0.25, 2.76],
    ['cereal', -1.31, 3.91],
    ['dustbunny', -3.05, 3.49],
  ),
  stars: hiddenStars([-5.62, -3.64], [3.71, -4.36], [5.59, 3.66]),
};
