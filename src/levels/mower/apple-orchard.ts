import { dock, garden, hedgeRow, pathDisc, pathRect, prop, rect } from './garden';

// Three gardens side by side, split by hedges with mower-wide gaps: an apple orchard in the west,
// a flower walk in the middle and a duck pond in the east.
const trees: [number, number][] = [
  [-7.5, -3.9],
  [-9.7, -5.3],
  [-7.5, 3.9],
  [-9.7, 5.3],
];

export const appleOrchard = garden({
  id: 'apple-orchard',
  number: 5,
  bounds: rect(-11, -7, 11, 7),
  background: '#C6E6CF',
  edge: '#EFDCC2',
  follow: true,
  finishAt: 0.85,
  stations: [dock(0, -5.8), dock(-9.8, 0, Math.PI / 2), dock(9.8, -5.1, -Math.PI / 2)],
  walls: [...hedgeRow('z', -4, -7, 7, [-3, 3.5]), ...hedgeRow('z', 4, -7, 7, [-4, 4.5])],
  paths: [
    pathRect(-1.86, -7, 1.86, -3.8, '#F1DCC4'),
    pathRect(-1, -3.8, 1, 5.6, '#EBDDC3'),
    pathRect(-1.5, 5.6, 1.5, 7, '#EBDDC3'),
    pathRect(-11, -1.86, -7.8, 1.86, '#E6D6BB'),
    pathRect(7.8, -7, 11, -3.24, '#E6D6BB'),
    ...trees.map(([x, z]) => pathDisc(x, z, 0.95, '#C7A582')),
  ],
  props: [
    ...trees.map(([x, z], i) => prop('apple_tree', x, z, i * 0.9 - 0.3)),
    prop('garden_bench', 0, 6.3, Math.PI),

    // Flower walk
    prop('flower_bed_pink', -2.2, 0.25, Math.PI / 2),
    prop('flower_bed_yellow', 2.2, 0, Math.PI / 2),
    prop('garden_bush', -2.2, 6.2),
    prop('garden_bush', 2.2, 6.2),
    prop('garden_gnome', -1.55, -3.1, 0.4),
    prop('butterfly', 2.3, 0.1, -0.5),

    // Duck pond
    prop('lily_pond', 8.6, 0.4),
    prop('pond_duck', 8.7, 0.6, -0.7, 1.2),
    prop('pond_duck', 9.5, 0.2, -0.9, 0.85),
    prop('river_rocks', 9.2, 2.25, 0.4),
    prop('garden_bench', 7.6, 5.9, Math.PI),
    prop('garden_bush', 10.2, 6.1, 0.4, 0.8),
  ],
  stars: [
    { id: 'apple-star', x: -8.3, z: 2.4 },
    { id: 'flower-star', x: 2.6, z: -3.0 },
    { id: 'duck-star', x: 6.0, z: 3.6 },
  ],
});
