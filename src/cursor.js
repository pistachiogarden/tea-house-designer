/**
 * The mouse pointer: a clean red arrow with two facets, lit from the left. A hand in the same red takes over on what can be
 * clicked; it presses down on a click, and closes while something is dragged.
 * They are small drawings (32 px, the largest a browser shows everywhere) handed to the style sheet as --cur-*.
 * vite.config.js writes them into the page itself, so the pointer is red from the first moment, before the game has loaded.
 */
const INK = '#1c0a0c', RIM = '#ffd0bf', S = 32;
const rect = (x, y, w, h, r, turn = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"${turn && ` transform="rotate(${turn})"`}/>`;
const line = (d, color, w, more = '') => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${more}/>`;
const fade = (id, x2, y2, a, b) => `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
/** `shape` gets a soft shadow and one dark outline around all its parts; `face` goes on top. */
const draw = (shape, face, defs) => `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}"><defs>${defs}</defs>
<g transform="translate(.7 1.2)" fill="#000" stroke="#000" stroke-width="2.6" stroke-linejoin="round" opacity=".28">${shape}</g>
<g fill="${INK}" stroke="${INK}" stroke-width="2.6" stroke-linejoin="round">${shape}</g>${face}</svg>`;

const arrow = draw('<path d="M4 3 5.2 25.6 11.6 18.8 21.4 17.6Z"/>',
  `<path d="M4 3 5.2 25.6 11.6 18.8Z" fill="url(#a)"/><path d="M4 3 11.6 18.8 21.4 17.6Z" fill="url(#b)"/>${line('M5.2 25.6 4 3 21.4 17.6', RIM, 0.7, ' opacity=".85"')}`,
  fade('a', 0, 1, '#ff6a55', '#e02a2c') + fade('b', 1, 1, '#d4222a', '#8e0f1d'));
/** The hands: one red from light to dark across the whole hand, fine creases, a rim of light and a dark cuff. */
const glove = (body, cuff, creases, light, extra = '') => draw(body + cuff,
  `${extra}<g fill="#54121b">${cuff}</g><clipPath id="c">${body}</clipPath><g clip-path="url(#c)"><rect width="${S}" height="${S}" fill="url(#h)"/></g>${line(creases, '#7d0d1a', 0.9)}${line(light, RIM, 0.8, ' opacity=".85"')}`,
  `<linearGradient id="h" gradientUnits="userSpaceOnUse" x1="6" y1="5" x2="25" y2="27"><stop offset="0" stop-color="#ff6a55"/><stop offset=".5" stop-color="#dc2a2d"/><stop offset="1" stop-color="#8e0f1d"/></linearGradient>`);
/** A hand with one finger out; `down` is how far that finger is pressed in. */
const hand = (down, extra) => glove(
  rect(8.8, 6 + down, 5, 16 - down, 2.5) + rect(13.4, 13, 4.6, 9, 2.2) + rect(17.6, 13.8, 4.4, 9, 2.1) + rect(21.6, 15, 4, 8, 2) + rect(4.4, 15, 4.6, 9.5, 2.3, '-28 6.6 19.8') + rect(8.8, 17.5, 16.8, 8.6, 4),
  rect(10.8, 25.4, 12.6, 3.4, 1.2), 'M13.7 15.4V19M17.9 16.2V19.3M21.8 17V19.6', `M9.7 ${15 - down / 2}V${8.6 + down}`, extra);
const spark = 'M11.3 1.8V3.8M5.4 4 7 5.8M17.2 4 15.6 5.8';
const point = hand(0), press = hand(2.2, line(spark, INK, 2.6) + line(spark, '#ffe3d6', 1.1));
const cuff = rect(9.8, 24.6, 12.6, 3.6, 1.2), row = (list, h) => list.map(([x, y]) => rect(x, y, 4.7, h, 2.3)).join('');
const open = glove(row([[6.2, 7.5], [11, 4.6], [15.8, 5], [20.6, 7.8]], 14) + rect(6.2, 14, 19.1, 11, 4.5) + rect(3.7, 13.6, 4.6, 9.5, 2.3, '-26 6 18'), cuff, 'M10.9 11.4V16M15.7 11V16M20.5 11.8V16', 'M11.9 12V7');
const fist = glove(row([[6.6, 10], [11.2, 9], [15.8, 9.3], [20.4, 10.4]], 11) + rect(6.6, 14, 18.5, 11, 4.5) + rect(4, 15.4, 9.3, 4.6, 2.3, '18 8 18'), cuff, 'M11.2 12.4V16M15.8 12V16.4M20.4 12.6V16.4', 'M6.4 16.7 10.4 18');

export const CURSORS = { arrow: [arrow, 4, 3, 'default'], point: [point, 11, 6, 'pointer'], press: [press, 11, 6, 'pointer'], open: [open, 16, 16, 'grab'], fist: [fist, 16, 16, 'grabbing'] };

export const cursorCSS = () => `:root{${Object.entries(CURSORS).map(([id, [svg, x, y, plain]]) => `--cur-${id}:url("data:image/svg+xml,${encodeURIComponent(svg)}") ${x} ${y}, ${plain}`).join(';')}}html{cursor:var(--cur-arrow)}`;

/** The hand presses while a button is down, and closes once the mouse moves with it. */
export function pressCursors() {
  const on = (c, v) => document.body.classList.toggle(c, v);
  let from = null;
  const up = () => { from = null; on('pressing', false); on('dragging', false); };
  window.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') { from = [e.clientX, e.clientY]; on('pressing', true); } }, true);
  window.addEventListener('pointermove', (e) => { if (!from) return; if (!e.buttons) up(); else if (Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 5) on('dragging', true); }, true);
  for (const t of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(t, up, true);
}
