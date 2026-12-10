import type { RobotKind } from '../sim/types';

const ink = '#294749';
const stroke = `stroke-linecap="round" stroke-linejoin="round"`;

function svg(box: string, content: string, cls = '') {
  return `<svg class="r-art ${cls}" viewBox="0 0 ${box}" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">${content}</svg>`;
}
function at(x: number, y: number, scale: number, content: string) {
  return `<g transform="translate(${x} ${y}) scale(${scale})">${content}</g>`;
}
const cloud =
  '<path d="M1 22C-1 14 6 9 13 10 16-2 34-4 40 8 51 3 62 12 61 19 74 17 76 25 65 26H9Q2 26 1 22Z" fill="#fffdf3"/>';
const shine = `<path d="M0-12Q2-2 11 0 2 3 0 13-2 3-10 0-2-2 0-12Z" fill="#ffd46d" stroke="#ad7c38" stroke-width="1.7" ${stroke}/>`;
const daisy = `<g ${stroke}><path d="M1 4Q6 16 0 22m4-8q6-7 11-6-3 7-11 8" stroke="#4a8062" stroke-width="3"/><g fill="#fff9dc"><ellipse cy="-6" rx="4" ry="6"/><ellipse cx="-6" cy="-1" rx="6" ry="4"/><ellipse cx="6" cy="-1" rx="6" ry="4"/><ellipse cx="-4" cy="5" rx="4" ry="5"/><ellipse cx="4" cy="5" rx="4" ry="5"/></g><circle r="4" fill="#efb44b"/></g>`;

function eye(x: number, y: number, s = 1) {
  return at(
    x,
    y,
    s,
    `<ellipse rx="15.6" ry="18.2" fill="#fffdf3"/><ellipse cx="2.8" cy=".7" rx="9" ry="11" fill="#21383f"/><ellipse cx="5" cy="-3.6" rx="3.3" ry="4" fill="#fffdf3"/>`,
  );
}

/** Original character stickers, in the same colors and with the same details as the toys. */
export function robot(kind: RobotKind) {
  if (kind === 'mower') {
    const wheel = `<g stroke="#284245" stroke-width="3"><ellipse rx="17" ry="22" fill="#344c50"/><ellipse cx="2" rx="11" ry="16" fill="#647b7b"/><ellipse cx="3" rx="5" ry="8" fill="#d0dfcc"/></g>`;
    return `<g ${stroke}>
      <ellipse cx="101" cy="135" rx="88" ry="11" fill="#305b53" opacity=".16"/>
      ${at(147, 92, 0.88, wheel)}${at(48, 105, 0.93, wheel)}
      <path d="M23 90 40 62Q45 50 61 46L111 30Q127 25 146 37L173 55Q181 61 183 80L187 100Q184 112 165 118L74 136Q56 138 43 127L24 110Q17 104 23 90Z" fill="#e7edce" stroke="${ink}" stroke-width="3.2"/>
      <path d="M29 91 47 62Q50 53 64 49L116 34Q129 30 142 39L167 54Q175 58 176 69L178 84Q174 93 161 97L70 118Q56 119 50 114L31 101Q25 98 29 91Z" fill="var(--paint,#83c869)" stroke="${ink}" stroke-width="2.8"/>
      <path d="M34 94 58 108Q65 111 75 108L167 85 169 79Q160 81 146 86L83 101Q65 105 53 99Z" fill="#24514f" opacity=".18"/>
      <path d="m75 53 41-12q12-4 22 3l14 9-64 17z" fill="#fffbe4" opacity=".33"/>
      <path d="m119 42-1-18" stroke="${ink}" stroke-width="6"/><circle cx="117" cy="20" r="8" fill="#ffcc5e" stroke="${ink}" stroke-width="2.7"/>
      <path d="M52 72Q55 59 73 58L114 53Q137 50 145 63L148 69Q152 83 133 89L80 99Q62 101 54 89Z" fill="#39585a" stroke="${ink}" stroke-width="2.5"/>
      ${eye(76, 80, 0.79)}${eye(114, 72, 0.83)}
      ${at(48, 116, 0.98, wheel)}${at(164, 104, 1, wheel)}
      <path d="m93 113 31-7" stroke="#86c8a9" stroke-width="4.5"/><path d="m96 120 18-4" stroke="#a9b8a8" stroke-width="2.7"/>
    </g>`;
  }
  return `<g ${stroke}>
    <ellipse cx="102" cy="134" rx="92" ry="11" fill="#355957" opacity=".18"/>
    <g stroke="#486369" stroke-width="4"><path d="m38 118-24 13m26-14-6 19m6-17-24 1m146-8 22 9m-23-8 11 14m-12-15 24-1"/></g>
    <path d="M12 86Q14 50 89 43 173 35 191 66L191 91C190 116 147 133 95 134 50 135 14 120 12 100Z" fill="#395156" stroke="${ink}" stroke-width="3"/>
    <path d="M12 81C19 52 69 37 117 38 160 38 190 51 191 72L191 87C185 111 145 125 96 126 52 127 17 114 12 97Z" fill="#e8ede1" stroke="${ink}" stroke-width="3"/>
    <path d="M13 78C12 54 55 33 104 31 153 29 186 42 190 63 194 85 154 107 101 111 52 114 14 101 13 78Z" fill="var(--paint,#64c9e6)" stroke="${ink}" stroke-width="3.1"/>
    <path d="M21 74C18 62 44 43 78 39M88 37l10-1" stroke="#fff9e2" stroke-width="4.4" opacity=".64"/>
    <path d="M25 86C46 106 108 105 148 90" stroke="#48737c" stroke-width="2.3" opacity=".55"/>
    <path d="M66 74C70 59 91 54 113 52 136 50 154 53 157 65 160 78 141 88 119 92 94 96 71 96 66 83Z" fill="#39585e" stroke="${ink}" stroke-width="2.4"/>
    ${eye(91, 78, 0.82)}${eye(131, 70, 0.85)}
    <path d="M56 42v-9q1-12 25-16 29-3 35 9v9q-3 12-29 15-24 3-31-8z" fill="#e4ede1" stroke="${ink}" stroke-width="2.5"/>
    <ellipse cx="86" cy="30" rx="29.7" ry="13" transform="rotate(-7 86 30)" fill="var(--paint,#64c9e6)" stroke="${ink}" stroke-width="2.5"/>
    <path d="M66 29q7-7 21-7" stroke="#fff8d9" stroke-width="3" opacity=".8"/>
    <path d="M130 114q13-2 22-6" stroke="#3b7564" stroke-width="5"/><path d="M131 113q10-2 19-5" stroke="#95e5af" stroke-width="3"/>
    <path d="m31 103 11 5m-8-7 11 4" stroke="#93a6a0" stroke-width="1.8"/>
  </g>`;
}

export function wordmark() {
  const letters =
    'M30 126V42C41 35 55 33 67 34 113 35 113 86 70 89L42 91M65 89l41 36 M183 91c0-18-11-29-28-28-20 1-32 19-28 39 3 18 16 28 33 24 16-3 25-18 23-35Z M217 25v99m1-30c3-20 17-32 32-30 20 2 28 17 26 34-2 20-16 32-34 29-17-2-26-16-24-33Z M311 70l-1 54';
  return svg(
    '359 160',
    `<g ${stroke} stroke-width="26"><path d="${letters}" stroke="#22534f" stroke-width="36" transform="translate(0 7)"/><path d="${letters}" stroke="#fff6d8" stroke-width="33"/><path d="${letters}" stroke="#28796d"/></g><circle cx="312" cy="33" r="18" fill="#22534f"/><circle cx="312" cy="29" r="17" fill="#fff6d8"/><circle cx="312" cy="29" r="13.5" fill="#f3a75d"/><path d="m336 19 9-6m-7 20 12 1" stroke="#e9a160" stroke-width="5.5" ${stroke}/>`,
    'r-wordmark',
  );
}

const tree = `<g ${stroke}><path d="M-5 68-3 7h8l6 61q-9 4-16 0Z" fill="#b28154" stroke="#6c7152" stroke-width="2.5"/><path d="m1 39-12-17m15 6L18 9" stroke="#866f4a" stroke-width="3.5"/><path d="M-29 12C-43-3-31-24-22-27-24-51 8-61 20-40 42-42 51-18 39-6 49 15 26 29 12 21-2 32-17 26-21 17Z" fill="#76ad78" stroke="#4c8164" stroke-width="2.7"/><path d="M-23-11q0-12 12-16m5-7 6-2" stroke="#a8cb8a" stroke-width="5"/><path d="M1 7q8 6 15 0m3 8q6 1 9-4" stroke="#59936b" stroke-width="3"/></g>`;
const cottage = `<g ${stroke} stroke-width="2.6">
  <path d="M6 57 77 19l69 46v76L69 164 6 129Z" fill="#f6dbac" stroke="#7b806b"/>
  <path d="m69 85 77-20v76l-77 23Z" fill="#e9c790" stroke="#7b806b"/><path d="m6 57 66-32 4 22-8 37Z" fill="#fff1cd"/>
  <path d="m0 64-7-8 43-63 81-18 45 68-13 12-78 24-38-57Z" fill="#de866b" stroke="#866459"/>
  <path d="M36-7 77 65l80-23-42-66Z" fill="#ec9a78" stroke="#866459"/>
  <path d="m53-4 35 62m-11-69 33 62m-11-69 33 62m-82-47 76-20m-65 41 75-20m-63 41 75-20" stroke="#ce7e65" stroke-width="2"/>
  <path d="m0 64 33-50 37 65" stroke="#fff0c8" stroke-width="7"/>
  <path d="M26 137V92q0-19 15-15l6 2q6 2 6 12v60Z" fill="#84b7a3" stroke="#6b8876"/><circle cx="44" cy="110" r="2.7" fill="#fcd476" stroke="none"/>
  <path d="m83 91 43-13v36l-43 13Z" fill="#a4d5d4" stroke="#fff1cf" stroke-width="6"/><path d="m104 86 .4 33m-20-10 40-12" stroke="#fff3d4" stroke-width="4"/>
  <path d="m10 128 11 7m36 17 8 4m53-28 15-5" stroke="#c49f73" stroke-width="2.3"/>
</g>`;
const fence = `<g ${stroke} stroke="#b7a47c" stroke-width="2"><path d="m-4 12 76-19v8L-4 20zm0 18 76-19v7L-4 38Z" fill="#e6d3ac"/><g fill="#fff0ca"><path d="m2 38 0-37 4-6 5 4v36Zm25-7v-37l4-6 5 4v36Zm26-6v-37l4-6 5 4v36Z"/></g></g>`;

export function playIsland() {
  return svg(
    '550 414',
    `
    <path d="M61 226C42 143 99 53 195 36 266 21 291 38 346 36 429 35 500 76 510 155 522 232 456 305 378 318 278 335 92 321 61 226Z" fill="#d7e9dc"/>
    <path d="M76 217c69-35 111-28 166-54 76-37 159-47 261-10q8 99-117 144l-212 7Z" fill="#c6dfc7"/>
    <g transform="translate(406 86)" ${stroke}><g stroke="#e7b655" stroke-width="3.7"><path d="M0-38v-9M26-26l7-7M38 0h9M-26-26l-7-7M-38 0h-9M25 26l6 6"/></g><circle r="27" fill="#f9ce70"/><path d="M-13 5q4 5 8 0m10 0q4 5 8-1" stroke="#ba8d4a" stroke-width="2.5"/></g>
    ${at(82, 77, 0.89, cloud)}${at(314, 80, 0.48, cloud)}${at(455, 122, 0.78, cloud)}
    <ellipse cx="285" cy="357" rx="225" ry="30" fill="#758d6a" opacity=".13"/>
    <g ${stroke}><path d="M49 246q-5-9 9-16l180-72q13-5 30 0l213 64q14 4 13 15l-1 30q-1 12-13 18L294 369q-15 7-31 2L60 307q-14-5-14-19Z" fill="#d1ad80" stroke="#8f936c" stroke-width="3"/>
    <path d="m50 265 217 74q13 5 27-1l195-89-1 14-198 91q-12 5-24 1l-216-73Z" fill="#e0bf91"/>
    <path d="M46 244q-2-9 15-16l179-73q14-5 28 0l212 64q20 6 14 18l-3 14q-1 6-10 10l-190 85q-13 5-27 1L58 278q-12-4-12-14Z" fill="#76a578" stroke="#77906b" stroke-width="3"/>
    <path d="M48 241q-1-8 15-14l175-73q16-6 31-1l214 65q21 6 1 16l-194 88q-12 5-25 1L63 259q-16-5-15-18Z" fill="#b6ce81" stroke="#7d9e71" stroke-width="3"/>
    <path d="m73 249 182-79 14 4-183 80Zm64 27 202-82 14 5-200 82Zm64 20 203-83 16 5-201 84Z" fill="#c3d88c"/>
    <path d="M116 241q38-19 87-9 40 8 66 1 37-10 62 3 30 17 60 15l-37 16q-22-1-51-17-10-5-26 0-32 10-77 1-34-7-60 2Z" fill="#f1d7a4"/>
    <path d="M195 237q42 9 72 1m32-.5 18 4" stroke="#d7bd8e" stroke-width="2.5" stroke-dasharray="3 7"/>
    <path d="m87 284 15 5m29 15 8 3m55 13 15 5m91 24 10-4m39-17 7-3m41-21 12-5m30-13 5-2" stroke="#b4936b" stroke-width="3"/>
    </g>
    ${at(288, 181, 0.83, tree)}${at(344, 182, 0.75, fence)}${at(394, 168, 0.62, fence)}
    ${at(141, 120, 0.76, cottage)}${at(100, 204, 0.59, tree)}${at(450, 192, 0.64, tree)}
    ${at(410, 225, 0.85, daisy)}${at(422, 220, 0.55, daisy)}${at(317, 284, 0.57, daisy)}${at(93, 243, 0.58, daisy)}
    <g transform="translate(248 169) scale(.8)" style="--paint:#93c972">${robot('mower')}</g>
    <g transform="translate(85 194) scale(.93)" style="--paint:#70cbdc">${robot('vacuum')}</g>
    ${at(62, 183, 0.8, shine)}${at(465, 274, 0.82, shine)}${at(488, 254, 0.43, shine)}${at(181, 57, 0.49, shine)}
    <g stroke="#80a37d" stroke-width="2.8" ${stroke}><path d="m370 282 3-7 2 5 5-4m45-45 3-6 2 4m-130 72 2-6 3 4"/></g>
  `,
    'r-island',
  );
}

const sofa = `<g ${stroke} stroke="#60887c" stroke-width="3"><path d="m5 75 2 11m117-7v10" stroke="#9e7f60" stroke-width="8"/><rect x="7" y="12" width="116" height="62" rx="16" fill="#7cb7a1"/><path d="M64 20v40" stroke="#679f8c"/><rect x="12" y="53" width="110" height="28" rx="10" fill="#a7d1b3"/><rect x="0" y="40" width="19" height="37" rx="8" fill="#98cbb1"/><rect x="114" y="40" width="19" height="37" rx="8" fill="#98cbb1"/><path d="m30 30 20-4 6 22-21 4Z" fill="#f5c277" stroke="#ca9e66"/></g>`;
const windowArt = `<g stroke="#fdf1cc" stroke-width="5"><rect width="58" height="56" rx="8" fill="#a5d6d5"/><path d="M29 2v52M2 28h55"/></g>`;
const plant = `<g ${stroke} stroke-width="2.5"><path d="M1 32V-3m1 20-13-13M2 9l10-17" stroke="#5c8b69"/><path d="M0 10Q-21 7-18-10-4-9 0 10Zm3-6Q1-15 18-22q5 14-15 26Z" fill="#79ac78"/><path d="M-16 24h34l-4 24h-25Z" fill="#d88f6d" stroke="#a67f66"/></g>`;
const bed = `<g ${stroke} stroke-width="3"><path d="M5 10v72m116-33v35" stroke="#ac805d" stroke-width="7"/><path d="M7 25h99q16 0 16 19v22H7Z" fill="#fff0c8" stroke="#bd9b78"/><rect x="12" y="20" width="31" height="18" rx="7" fill="#b8d7ce"/><path d="M48 26h56q17 0 17 14v20H48Z" fill="#afa7cf" stroke="#948bac"/><path d="m57 39 2-5 2 5 5 2-5 2-2 5-2-5-5-2Z" fill="#edddba"/><path d="M4 65h120" stroke="#c9956e" stroke-width="7"/></g>`;
const fridge = `<g ${stroke} stroke="#749a99" stroke-width="3"><rect width="61" height="102" rx="9" fill="#a5cbc9"/><path d="M3 42h55m-9-24v13m0 22v18"/><path d="m12 13 17 3-2 19-17-3Z" fill="#fff2cd" stroke="#d7c69b"/><circle cx="19" cy="16" r="3" fill="#e58a70" stroke="none"/></g>`;
const table = `<g ${stroke} stroke="#a87e59" stroke-width="6"><path d="m12 13-5 45m61-45 6 45"/><rect width="81" height="14" rx="6" fill="#d5aa79" stroke-width="3"/></g>`;
const pond = `<g ${stroke}><path d="M-62 7c-20-10-17-23 3-30 25-8 35-1 57-4 18-3 33-15 53-6 29 12 13 30-7 38C23 13-35 20-62 7Z" fill="#83c7c9" stroke="#88ac91" stroke-width="5"/><path d="M-45-5q12 4 21-1m27-10 13-2m11 18 12-4" stroke="#c1e3d6" stroke-width="3"/><g fill="#f4cb69" stroke="#b19769" stroke-width="1.8"><path d="M-23-15q9 3 15-1 0-11 7-10 8 1 7 11l-4 2Q2 1-10 1q-12 0-13-16Z"/><path d="m5-18 7 3-7 3" fill="#e39a64"/></g><circle cx="2" cy="-21" r="1.6" fill="#506864"/></g>`;
const swing = `<g ${stroke} stroke="#9f8061" stroke-width="5"><path d="m-12 69 16-71 21 71m52 0L60-2 47 69"/><path d="M3-2h58" stroke="#cf9769" stroke-width="7"/><path d="M21 0v42m22-42v42" stroke="#718a7e" stroke-width="2.5"/><rect x="18" y="41" width="29" height="6" rx="3" fill="#efb06f" stroke-width="2"/></g>`;

function scenery(kind: RobotKind, n: number, portrait: boolean) {
  if (kind === 'vacuum') {
    const feature =
      [
        at(84, 74, 1.1, sofa),
        at(54, 58, 0.93, fridge) + at(148, 103, 1.16, table),
        at(64, 80, 1.27, bed),
        at(99, 51, 0.76, cottage),
        at(52, 92, 0.72, sofa) + at(166, 84, 0.82, bed),
        at(38, 52, 0.72, fridge) + at(104, 100, 0.86, table) + at(182, 88, 0.66, sofa),
      ][n - 1] ?? '';
    return `<rect width="320" height="200" fill="${['#f5dba8', '#d7e7d8', '#e5daf0', '#ecd4b0', '#dfe5f3', '#eedfcb'][n - 1] ?? '#f5dfb8'}"/>
      <path d="M0 134h320v66H0Z" fill="#e5c597"/><path d="M0 132h320" stroke="#fff2cf" stroke-width="7"/>
      <g stroke="#cbae85" stroke-width="1.5" opacity=".7"><path d="M0 169h320m-300-34-27 65m95-66-12 65m79-65v65m66-65 14 64m56-65 25 64"/></g>
      ${at(25, 27, 0.88, windowArt)}${at(291, 105, 0.63, plant)}
      <ellipse cx="157" cy="161" rx="102" ry="22" fill="${n === 3 ? '#ccaeb5' : '#e0ad87'}"/><ellipse cx="157" cy="161" rx="87" ry="15" stroke="#f5d7a7" stroke-width="2.5" stroke-dasharray="5 6"/>
      ${portrait ? at(247, 92, 0.54, sofa) : feature}`;
  }
  const flowers = [0, 1, 2, 3, 4, 5]
    .map((i) => at(67 + i * 23, 128 + (i % 2) * 16, 0.76, daisy))
    .join('');
  const mailbox = `<g ${stroke}><path d="M0 0v39" stroke="#a67e56" stroke-width="6"/><path d="M-15-7q0-15 13-15h17q9 0 9 11v9h-39Z" fill="#e69a7c" stroke="#9e7b66" stroke-width="2.5"/><path d="M10-20v-9h9" stroke="#ce705e" stroke-width="3"/></g>`;
  const feature =
    [
      at(126, 79, 1.03, tree) + at(209, 117, 0.85, mailbox),
      at(98, 105, 1.07, table) + flowers,
      at(151, 149, 1.45, pond),
      at(167, 70, 1.04, swing) +
        `<g ${stroke} stroke="#8c9b83" stroke-width="3"><path d="m75 155 11-70h22l14 69" fill="none"/><path d="M87 82h20q6 30 20 44 14 15 24 15v9q-17 2-32-14-18-18-23-44H85Z" fill="#ec9c78"/></g>`,
      at(84, 84, 0.86, tree) + at(146, 70, 1.02, tree) + at(208, 88, 0.8, tree),
      at(92, 156, 0.9, pond) + at(160, 78, 0.82, swing) + at(244, 92, 0.72, tree),
    ][n - 1] ?? '';
  return `<rect width="320" height="200" fill="#d1e8e1"/>${at(27, 25, 0.72, cloud)}${at(222, 31, 0.54, cloud)}<circle cx="259" cy="40" r="17" fill="#f7cf79"/>
    <path d="M0 110q71-50 156-23 80-38 164-12v125H0Z" fill="#abcaa5"/><path d="M0 129q99-31 170-9 66-28 150-18v98H0Z" fill="#bdd086"/>
    <path d="m0 164 98-47 31 1L0 184Zm106 36 188-94 26-3-189 97Z" fill="#cbd996"/>
    ${at(236, 103, 0.82, fence)}${at(27, 115, 0.48, tree)}${portrait ? '' : feature}
    ${at(278, 159, 0.67, daisy)}${at(293, 153, 0.48, daisy)}${at(36, 161, 0.55, daisy)}`;
}

export function sceneCard(kind: RobotKind, n: number, portrait = false) {
  return svg(
    '320 200',
    scenery(kind, n, portrait) +
      (portrait ? at(41, 21, 1.19, robot(kind)) + at(267, 85, 0.64, shine) : ''),
    portrait ? 'r-portrait' : 'r-postcard',
  );
}

export function medal(kind: RobotKind) {
  return svg(
    '264 190',
    `<circle cx="133" cy="87" r="75" fill="#f7da8d"/><circle cx="133" cy="87" r="65" stroke="#fff1c5" stroke-width="2" stroke-dasharray="3 6"/>${at(38, 28, 0.94, robot(kind))}${at(34, 75, 0.9, shine)}${at(227, 111, 1, shine)}${at(211, 43, 0.66, shine)}`,
  );
}
