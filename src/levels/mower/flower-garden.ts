import { dock, garden, pathRect, prop, rect, steppingWalk } from './garden';

const walk = steppingWalk(
  [
    [-4.56, -3.55],
    [-4.35, -2.8],
    [-4.39, -2.03],
    [-4.63, -1.3],
    [-5.09, -0.72],
    [-5.71, -0.24],
    [-6.38, 0.14],
    [-6.42, 0.9],
    [-6.4, 1.65],
  ],
  0.53,
);

export const flowerGarden = garden({
  id: 'flower-garden',
  number: 2,
  bounds: rect(-7, -5, 7, 5),
  background: '#CDE6D7',
  edge: '#F0D8C6',
  stations: [dock(5.65, -3.82)],
  paths: [
    pathRect(3.79, -5, 7, -1.84, '#F1DBC0'),
    pathRect(-7, -5, -4.01, -3.52, '#E2D3BA'),
    pathRect(-1.96, -5, 1.5, -3.64, '#CEA380'),
    pathRect(-7, 2.0, -5.53, 5, '#CEA380'),
    ...walk.paths,
  ],
  props: [
    prop('flower_bed_pink', 0.08, -4.27),
    prop('flower_bed_yellow', 0.28, 0.7, -0.15),
    prop('flower_bed_purple', -6.25, 3.4, Math.PI / 2),
    prop('garden_gnome', -1.61, -4.31, 0.3),
    prop('garden_bench', -5.05, -4.43, 0.08),
    prop('garden_bush', -6.49, -4.35, -0.6, 0.72),
    prop('butterfly', 0.4, 0.75, -0.49),
    ...walk.props,
  ],
  stars: [
    { id: 'gnome-star', x: -2.3, z: -3.3 },
    { id: 'violet-star', x: -4.71, z: 2.92 },
    { id: 'butterfly-star', x: 2.2, z: 0.91 },
  ],
});
