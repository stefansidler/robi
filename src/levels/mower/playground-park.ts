import { dock, garden, pathDisc, pathRect, prop, rect } from './garden';

export const playgroundPark = garden({
  id: 'playground-park',
  number: 4,
  bounds: rect(-9, -6, 9, 6),
  background: '#C0E5D2',
  edge: '#F4DDC2',
  follow: true,
  stations: [dock(-7.8, -0.05, Math.PI / 2), dock(7.8, 1.65, -Math.PI / 2)],
  paths: [
    pathRect(-9, -1.91, -5.8, 1.81, '#F1DCC7'),
    pathRect(5.8, -0.21, 9, 3.51, '#F1DCC7'),
    { surface: 'sand', rect: rect(-1.9, -0.74, 0.9, 2.06) },
    pathRect(-6.71, -6, -3.21, -4.22, '#E0D3BA'),
    pathRect(-0.02, -6, 1.46, -3.38, '#DFD9C0'),
    pathRect(-6.6, 3.98, -3.05, 6, '#C8BA9B'),
    pathDisc(5.55, -2.72, 1.1, '#C9B997'),
  ],
  props: [
    prop('park_swings', -4.96, -5.05),
    prop('park_slide', 0.72, -4.71),
    prop('sandbox', -0.5, 0.66),
    prop('garden_hedge', -4.82, 4.39),
    prop('toy_hedgehog', -5.6, 5.34, 0.47),
    prop('toy_hedgehog', -4.78, 5.39, -0.53, 0.74),
    prop('toy_hedgehog', -4.18, 5.3, -0.81, 0.58),
    prop('toy_pine', 5.55, -2.72, -0.32),
    prop('garden_ball', 3.55, 4.81),
  ],
  stars: [
    { id: 'swing-star', x: -5.31, z: -3.52 },
    { id: 'sandcastle-star', x: 1.91, z: 1.3 },
    { id: 'hedgehog-star', x: -5.14, z: 3.06 },
  ],
});
