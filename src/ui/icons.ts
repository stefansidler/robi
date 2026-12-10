const paths = {
  badge:
    '<rect x="3" y="7" width="18" height="13" rx="5"/><path d="M12 7V4m-4 9v1m8-1v1" stroke-width="2.8"/>',
  play: '<path d="M7.5 4.9a1.4 1.4 0 0 1 2.1-1.2l12 7.1a1.4 1.4 0 0 1 0 2.4l-12 7.1a1.4 1.4 0 0 1-2.1-1.2Z" fill="currentColor" stroke="none"/>',
  back: '<path d="m13.5 5-7 7 7 7m-6.5-7H21"/>',
  arrow: '<path d="m12 5 7 7-7 7m6-7H4"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/>',
  home: '<path d="m2 11 10-8 10 8m-17-1v10h5v-6h4v6h5V10"/>',
  grass:
    '<path d="M3 19C3 14 2 11 2 10q5 1 7 5-1-8 3-13 3 6 2 12 4-6 8-7-2 5-3 12Z" fill="currentColor" stroke-width="1.25"/>',
  star: '<path d="M12 2.7c.8 0 2.8 5.8 3.5 6.1s6.3.5 6.5 1.3-4.4 4.4-4.6 5.1 1.4 6.4.7 6.9-5.3-3-6.1-3-5.4 3.5-6.1 3 .9-6.1.7-6.9S1.8 11 2 10.1s5.8-1 6.5-1.3S11.2 2.7 12 2.7Z" fill="var(--star-fill,none)" stroke-width="1.8"/>',
  cookie:
    '<path d="M20.7 13.2A9.1 9.1 0 1 1 10.4 3q.7 4 4.8 3.9-.3 4.8 5.5 6.3Z" fill="#ecbb79" stroke="#916947" stroke-width="1.8"/><path d="m6.8 12.4.9-.4m2.8 5.1 1.1-.4m1-5.8.8.2" stroke="#976c4a" stroke-width="2.8"/>',
  beep: '<path d="M3 9h4l7-5v16l-7-5H3Zm14.5-.5q3 3.5 0 7m2-10.5q6 6.5 0 13"/>',
  'view-behind':
    '<path d="M7.6 3.5h8.8L22 20.5H2Z" fill="currentColor" fill-opacity=".16"/><path d="M12 5.2v1.5m0 2.5v1.5" stroke-width="1.6"/><path d="M6.3 20.5v-2a5.7 5.7 0 0 1 11.4 0v2Z" fill="currentColor"/><circle cx="10.1" cy="17.4" r="1.15" fill="#fff9eb" stroke="none"/><circle cx="13.9" cy="17.4" r="1.15" fill="#fff9eb" stroke="none"/>',
  'view-above':
    '<rect x="2.5" y="2.5" width="19" height="19" rx="3.5" fill="currentColor" fill-opacity=".16"/><path d="m5.6 18.4 3.8-3.8" stroke-width="2" stroke-dasharray="0 2.7"/><circle cx="14.3" cy="9.7" r="4.7" fill="currentColor"/><circle cx="12.7" cy="8.7" r="1.25" fill="#fff9eb" stroke="none"/><circle cx="15.9" cy="8.7" r="1.25" fill="#fff9eb" stroke="none"/><path d="M12.9 9h0m3.2 0h0" stroke-width="1"/>',
  music:
    '<path d="M9 17V6l11-3v11M9 9l11-3"/><ellipse cx="6" cy="18" rx="3.3" ry="2.5" fill="currentColor"/><ellipse cx="17" cy="15" rx="3.3" ry="2.5" fill="currentColor"/>',
  full: '<path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6"/>',
  replay: '<path d="M4.5 10A8.3 8.3 0 1 1 5 17m-1-6V4m0 7h7"/>',
  plug: '<path d="m7 4 0 5m9-5v5M5 9h13v3c0 3-2.8 6-6.5 6S5 15 5 12Zm6.5 9v2q0 3 7 2"/>',
  bolt: '<path d="m14 2-10 12h7l-1 8 10-13h-7Z" fill="currentColor" stroke-width="1.2"/>',
  battery: '<rect x="2" y="6" width="18" height="12" rx="3"/><path d="M22 10v4M6 10v4m4-4v4"/>',
  moon: '<path d="M19.7 15.9A8.8 8.8 0 0 1 8.1 4.4 9 9 0 1 0 19.7 15.9Z" fill="currentColor"/>',
  paint:
    '<path d="m14.4 13.3-3.7-3L17 3.6q2.1-2 3.8-.6t-.4 3.8Z"/><path d="M12 15q0 5.9-9 5.6Q5 19 5.4 16q.6-5.1 4.1-4.5 2.5.4 2.5 3.5Z" fill="currentColor" stroke-width="1.3"/>',
  check: '<path d="m4 12 5 5L20 6" stroke-width="3"/>',
  touch:
    '<path d="M8 13V6a2 2 0 0 1 4 0v6-3q3-1 3 2 3-1 3 2 3-1 3 2l-1 4-3 3h-7L4 15q-1-3 2-2l2 1m-4-7Q3 1 9 1"/>',
  keys: '<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M6 9h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1M6 12h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1m-10 3h8" stroke-width="1.5"/>',
  pad: '<path d="M7 6h10q4 0 5 9 .6 5-3 3l-3-3H8l-3 3q-4 2-3-3 1-9 5-9Z"/><path d="M7 9v4m-2-2h4m6-1h.1m3 2h.1"/>',
  flower:
    '<path d="M10 8C5-1 1 5 6 10c-9 0-5 8 2 5-3 9 6 8 6 1 6 6 11-2 3-5 8-6 0-11-4-4 0-7-5-7-3 1Z" fill="currentColor" stroke="none"/><circle cx="11.5" cy="11.7" r="2.6" fill="var(--petal-eye,#fdf5db)"/>',
  book: '<path d="M2 5q5-2 10 1 5-3 10-1v14q-5-2-10 1-5-3-10-1Zm10 1v14"/>',
  list: '<rect x="3" y="3" width="7" height="7" rx="1.8"/><rect x="14" y="3" width="7" height="7" rx="1.8"/><rect x="3" y="14" width="7" height="7" rx="1.8"/><rect x="14" y="14" width="7" height="7" rx="1.8"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>',
  leaf: '<path d="M19 3C8 3 2 9 5 16c3 7 16 6 14-13Z" fill="currentColor" stroke-width="1.2"/><path d="m3 21 11-11" stroke="var(--leaf-line,#fff7dc)" stroke-width="1.7"/>',
  stick:
    '<ellipse cx="12" cy="18" rx="9" ry="3"/><path d="m12 17 2-9"/><circle cx="15" cy="6" r="3.4" fill="currentColor"/>',
} as const;
export type Icon = keyof typeof paths;
export function icon(name: Icon, cls = '') {
  return `<svg class="r-ico ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths[name]}</svg>`;
}
export function starRow(value: number, total = 3) {
  return Array.from({ length: Math.min(3, total) }, (_, i) =>
    icon('star', `r-star ${i < value ? 'r-earned' : ''}`),
  ).join('');
}
export const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
