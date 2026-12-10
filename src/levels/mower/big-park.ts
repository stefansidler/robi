import { dock, garden, pathDisc, pathRect, prop, rect } from './garden';

// A big park around a central plaza: a playground, a duck pond, a flower garden and a little orchard,
// joined by a long promenade and a north-south path.
const trees: [number, number][] = [
  [4.4, 4.4],
  [8, 3.2],
  [7.4, 7],
  [11, 5.4],
];

export const bigPark = garden({
  id: 'big-park',
  number: 6,
  bounds: rect(-13, -8, 13, 8),
  background: '#BFE3D6',
  edge: '#F2DEC3',
  follow: true,
  finishAt: 0.85,
  stations: [dock(0, -6.8), dock(-11.8, 4, Math.PI / 2), dock(11.8, -4, -Math.PI / 2)],
  paths: [
    pathRect(-13, -0.9, 13, 0.9, '#EEDDC2'),
    pathRect(-0.9, -8, 0.9, 8, '#EEDDC2'),
    pathDisc(0, 0, 2.4, '#E8D3B4'),
    pathRect(-1.86, -8, 1.86, -4.8, '#F1DCC4'),
    pathRect(-13, 2.14, -9.8, 5.86, '#E6D6BB'),
    pathRect(9.8, -5.86, 13, -2.14, '#E6D6BB'),
    pathRect(-7.5, -8, -3.7, -5.6, '#E0D3BA'),
    { surface: 'sand', rect: rect(-13, -4.5, -9, -1.3) },
    ...trees.map(([x, z]) => pathDisc(x, z, 0.95, '#C7A582')),
  ],
  props: [
    prop('toy_pine', 0, 0, 0, 1.4),

    // Playground
    prop('park_swings', -5.6, -6.8),
    prop('park_slide', -3.6, -4.6),
    prop('sandbox', -10.6, -2.9),
    prop('garden_ball', -5.2, -2.4),

    // Duck pond
    prop('lily_pond', 5.9, -4.4),
    prop('pond_duck', 6.0, -4.2, -0.7, 1.2),
    prop('pond_duck', 6.8, -4.6, -0.9, 0.85),
    prop('river_rocks', 3.4, -2.2, 0.4),

    // Flower garden
    prop('garden_bench', -7, 1.55, Math.PI),
    prop('flower_bed_pink', -6.6, 3.4),
    prop('flower_bed_yellow', -3.8, 3.4),
    prop('flower_bed_purple', -4.8, 7),
    prop('garden_gnome', -2.9, 7.5, -0.3),
    prop('garden_bush', -1.9, 7.3),
    prop('butterfly', -6.4, 3.5, -0.5),

    // Orchard
    ...trees.map(([x, z], i) => prop('apple_tree', x, z, i * 0.9 - 0.3)),
    prop('toy_hedgehog', 10.2, 7.4, 0.5),
    prop('toy_hedgehog', 11.1, 7.5, -0.5, 0.75),
  ],
  stars: [
    { id: 'swing-star', x: -5.6, z: -5 },
    { id: 'duck-star', x: 8.4, z: -2.2 },
    { id: 'flower-star', x: -5.2, z: 5.2 },
  ],
});
