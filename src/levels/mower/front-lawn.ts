import { dock, garden, pathDisc, pathRect, prop, rect } from './garden';

export const frontLawn = garden({
  id: 'front-lawn',
  number: 1,
  bounds: rect(-6, -4, 6, 4),
  background: '#C3E8D0',
  edge: '#F6E2C2',
  batteryStart: 0.55,
  stations: [dock(-4.65, -2.83)],
  paths: [
    pathRect(-6, -4, -2.8, -0.85, '#F4DAC1'),
    pathDisc(3.55, -2.92, 0.95, '#C7A582'),
    pathRect(4.62, 1.85, 6, 2.92, '#F2E0C1'),
  ],
  props: [
    prop('apple_tree', 3.55, -2.92, -0.28),
    prop('garden_fence', -1.02, -3.88),
    prop('garden_fence', 0.98, -3.88),
    prop('mailbox', 5.51, 2.41, -0.89),
  ],
  stars: [
    { id: 'fence-star', x: -0.75, z: -2.44 },
    { id: 'apple-star', x: 4.65, z: -1.56 },
    { id: 'mail-star', x: 4.27, z: 2.51 },
  ],
});
