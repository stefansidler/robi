import { dock, garden, pathDisc, pathRect, prop, rect, steppingWalk } from './garden';

const shoreWalk = steppingWalk(
  [
    [-1.76, 0.8],
    [-1.44, 1.64],
    [-0.77, 2.19],
    [0.07, 2.48],
    [0.96, 2.56],
    [1.84, 2.45],
    [2.67, 2.13],
    [3.36, 1.63],
    [3.88, 0.93],
  ],
  0.62,
);

export const pondYard = garden({
  id: 'pond-yard',
  number: 3,
  bounds: rect(-8, -5.5, 8, 5.5),
  background: '#C3E5DE',
  edge: '#DFDFCB',
  stations: [dock(-6.64, -4.3)],
  paths: [
    pathRect(-8, -5.5, -4.77, -2.3, '#EAE0C8'),
    pathDisc(6.78, -4.27, 1.11, '#C9B997'),
    pathRect(-6.12, 4.43, -3.78, 5.5, '#E9DAB9'),
    ...shoreWalk.paths,
  ],
  props: [
    prop('lily_pond', 1.0, -0.1),
    prop('pond_duck', 1.13, 0.23, -0.74, 1.24),
    prop('pond_duck', 1.89, -0.14, -0.85, 0.83),
    prop('pond_bridge', 1.04, -1.37, 0.05, 0.94),
    prop('river_rocks', -0.54, -0.74, 0.3),
    prop('toy_pine', 6.78, -4.27),
    prop('garden_bench', -4.95, 4.93, Math.PI - 0.12),
    ...shoreWalk.props,
  ],
  stars: [
    { id: 'bridge-star', x: 1.75, z: -2.77 },
    { id: 'duckling-star', x: 3.8, z: 0.78 },
    { id: 'bench-star', x: -4.46, z: 3.71 },
  ],
});
