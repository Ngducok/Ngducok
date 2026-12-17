#!/usr/bin/env node
// Builds README.md and the SVG parts in assets/ from profile.json.
//
//   node scripts/render.mjs                    write assets/*.svg and README.md
//   node scripts/render.mjs --activity <dir>   write <dir>/activity.svg from live GitHub data
//
// The activity card is rebuilt daily by .github/workflows/activity.yml and is
// pushed to the `output` branch, so main only ever holds your own commits.
//
// Layout: every card is a fixed 400 px wide image, so two sit side by side when
// the README is 800 px or wider and they fall into one column on narrower
// screens. Below that width the header and the project cards swap to narrow
// versions (<picture>), so everything lines up in that one column.
//
// Text is set in JetBrains Mono (SIL OFL 1.1, scripts/fonts/OFL.txt), embedded
// in every SVG so it renders the same, and sharp, on every machine.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const P = JSON.parse(readFileSync(join(ROOT, 'profile.json'), 'utf8'));
const ICONS = JSON.parse(readFileSync(join(ROOT, 'scripts', 'icons.json'), 'utf8'));

const FONT_CSS = [500, 700]
  .map((w) => {
    const data = readFileSync(join(ROOT, 'scripts', 'fonts', `jetbrains-mono-${w}.woff2`)).toString('base64');
    return `@font-face{font-family:JBM;font-weight:${w};src:url(data:font/woff2;base64,${data}) format('woff2')}`;
  })
  .join('');

// ---------------------------------------------------------------- tokens ---

const GRID = 1000;   // design units across a full row
const HALF = GRID / 2;
const PX = 0.8;      // CSS px per design unit: a full row is 800 px wide
// GitHub's README column is the viewport minus ~449 px (plus ~17 px for a
// classic scrollbar), so it drops under 800 px below about 1266 px.
const NARROW = '(max-width: 1265px)';
const M = 6;         // transparent gutter on each side of a card (half the gap)
const PAD = 28;      // inner padding of a card
const C = {
  card: '#110f17',
  tile: '#17141f',
  line: '#2b2740',
  accent: '#b4a6ff',
  accent2: '#7c6af2',
  text: '#f5f4fb',
  body: '#d9d6e6',
  muted: '#a29db8',
  faint: '#5d5876',
};
const MONO = `JBM,ui-monospace,SFMono-Regular,Menlo,Consolas,monospace`;
const ADVANCE = 0.6; // JetBrains Mono advance width, in em

// --------------------------------------------------------------- helpers ---

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const r2 = (v) => Math.round(v * 100) / 100;
const px = (units) => Math.floor(units * PX * 100) / 100;
const hex = (i) => '0x' + i.toString(16).padStart(2, '0');
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function text(x, y, str, { size = 16, fill = C.body, weight = 500, anchor, raw, opacity } = {}) {
  const a = [`x="${r2(x)}"`, `y="${r2(y)}"`, `font-family="${MONO}"`, `font-size="${size}"`, `font-weight="${weight}"`, `fill="${fill}"`];
  if (anchor) a.push(`text-anchor="${anchor}"`);
  if (opacity != null) a.push(`fill-opacity="${opacity}"`);
  return `<text ${a.join(' ')}>${raw ? str : esc(str)}</text>`;
}

const measure = (str, size) => [...str].length * ADVANCE * size;

function wrap(str, size, max) {
  const lines = [];
  let line = '';
  for (const word of str.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && measure(next, size) > max) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

// Same line count as wrap(), but with the lines as even as possible.
function wrapEven(str, size, max) {
  const n = wrap(str, size, max).length;
  let best = max;
  for (let m = max; m > 0 && wrap(str, size, m).length === n; m -= ADVANCE * size) best = m;
  return wrap(str, size, best);
}

function doc(w, h, title, body, css = '') {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${px(w)}" height="${px(h)}" viewBox="0 0 ${r2(w)} ${h}" role="img" aria-labelledby="t">` +
    `<title id="t">${esc(title)}</title>` +
    `<style>${FONT_CSS}text{text-rendering:geometricPrecision}${css}</style>` +
    body +
    '</svg>\n'
  );
}

// Card body. Gutter on the sides and top only: the inline line box under each
// README row already adds a few pixels below.
const frame = (w, h) =>
  `<rect x="${M + 0.5}" y="${M + 0.5}" width="${r2(w - 2 * M - 1)}" height="${h - M - 1}" rx="12" fill="${C.card}" stroke="${C.line}"/>`;

const heading = (x, y, idx, label, size = 19) =>
  text(x, y, hex(idx), { size: 14, fill: C.accent }) + text(x + 46, y, label, { size, fill: C.text, weight: 700 });

const rule = (x1, x2, y) => `<path d="M${r2(x1)} ${y}H${r2(x2)}" stroke="${C.line}"/>`;

const tile = (x, y, w, h) =>
  `<rect x="${r2(x + 0.5)}" y="${r2(y + 0.5)}" width="${r2(w - 1)}" height="${h - 1}" rx="8" fill="${C.tile}" stroke="${C.line}"/>`;

// ------------------------------------------------------------ pixel font ---
// 5 columns x 9 rows: 0-1 ascender, 2-6 x-height, 7-8 descender.

const GLYPHS = {
  0: ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
  x: ['', '', '#...#', '.#.#.', '..#..', '.#.#.', '#...#'],
  u: ['', '', '#...#', '#...#', '#...#', '#..##', '.##.#'],
  n: ['', '', '#.##.', '##..#', '#...#', '#...#', '#...#'],
  m: ['', '', '##.#.', '#.#.#', '#.#.#', '#.#.#', '#.#.#'],
  a: ['', '', '.###.', '....#', '.####', '#...#', '.####'],
  p: ['', '', '#.##.', '##..#', '#...#', '##..#', '#.##.', '#....', '#....'],
  e: ['', '', '.###.', '#...#', '#####', '#....', '.###.'],
  d: ['....#', '....#', '.##.#', '#..##', '#...#', '#..##', '.##.#'],
  z: ['', '', '#####', '...#.', '..#..', '.#...', '#####'],
  s: ['', '', '.####', '#....', '.###.', '....#', '####.'],
  t: ['', '.#...', '####.', '.#...', '.#...', '.#..#', '..##.'],
  i: ['..#..', '', '.##..', '..#..', '..#..', '..#..', '.###.'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
};

// Path for a bitmap, merging horizontal runs. Runs overlap their neighbours by
// a hair so no seams show when the image is scaled.
function bitmap(rows, x, y, s) {
  let d = '';
  rows.forEach((row, ry) => {
    for (let cx = 0; cx < row.length; ) {
      if (row[cx] !== '#') { cx++; continue; }
      let end = cx;
      while (row[end] === '#') end++;
      d += `M${r2(x + cx * s)} ${r2(y + ry * s)}h${r2((end - cx) * s + 0.4)}v${r2(s + 0.4)}h${r2(-((end - cx) * s + 0.4))}z`;
      cx = end;
    }
  });
  return d;
}

// Proportional: each glyph takes the columns it uses plus one of space.
function pixelWord(str, x, y, s) {
  let pen = x;
  const paths = [...str].map((ch) => {
    const g = GLYPHS[ch] ?? GLYPHS[ch.toLowerCase()];
    if (!g) throw new Error(`pixel font has no glyph for "${ch}"`);
    const used = g.flatMap((row) => [...row].flatMap((c, i) => (c === '#' ? [i] : [])));
    const left = Math.min(...used), right = Math.max(...used);
    const d = bitmap(g.map((row) => row.slice(left)), pen, y, s);
    pen += (right - left + 2) * s;
    return d;
  });
  paths.width = pen - x - s;
  return paths;
}

// ---------------------------------------------------------------- header ---

// ESP-IDF style serial log behind the name: boot, Wi-Fi, then the model, which
// answers a prompt. The llm lines play on a loop; the boot lines stay put.
const REPLY = "hi, i'm dustii. nice to meet you :)";
const LOG = [
  ['27', 'boot', 'ESP-IDF 2nd stage bootloader'],
  ['268', 'cpu_start', 'Pro cpu start user code'],
  ['301', 'heap_init', 'Initializing. RAM available'],
  ['402', 'wifi', 'mode : softAP'],
  ['415', 'httpd', 'web UI ready'],
  ['523', 'llm', 'model loaded', 0.5],
  ['540', 'llm', 'prompt> "hello"', 1.3],
  ['566', 'llm', 'generating...', 2.0],
  [null, null, REPLY, 2.6], // typed out, one character per TYPE_STEP
  ['2731', 'llm', 'done', 5.4],
];
const LOOP = 10, TYPE_STEP = 0.06, HOLD = 9.2, FADE = 9.6; // seconds

// One keyframe set per element: hidden until `t`, then shown until the loop
// clears the screen. Without animation support everything is simply visible.
function timeline() {
  const frames = [];
  const pct = (t) => r2((t / LOOP) * 100);
  const tail = `${pct(HOLD)}%{opacity:1}${pct(FADE)}%,100%{opacity:0}`;
  return {
    show(t, fade = 0.15) {
      const name = `k${frames.length}`;
      frames.push(`@keyframes ${name}{0%,${pct(t)}%{opacity:0}${pct(t + fade)}%,${tail}}`);
      return ` class="a" style="animation-name:${name}"`;
    },
    cursor(t, n, dx) {
      const at = pct(t), done = pct(t + n * TYPE_STEP), X = (v) => `transform:translateX(${r2(v)}px)`;
      frames.push(
        `@keyframes cm{0%,${r2(at - 0.01)}%{opacity:0;${X(0)}}${at}%{opacity:1;${X(0)};animation-timing-function:steps(${n},start)}` +
          `${done}%,${pct(HOLD)}%{opacity:1;${X(n * dx)}}${pct(FADE)}%,100%{opacity:0;${X(n * dx)}}}`,
      );
    },
    css: () =>
      `.a{animation-duration:${LOOP}s;animation-iteration-count:infinite;animation-timing-function:linear}` +
      `.cm{animation:cm ${LOOP}s linear infinite}` +
      frames.join(''),
  };
}

function logLines(lines, x, y0, step, size, tl) {
  const adv = size * ADVANCE;
  return lines
    .map(([ms, tag, msg, t], i) => {
      const y = y0 + i * step;
      const anim = t == null ? '' : tl.show(t);
      if (tag) {
        const body = `<tspan fill="${C.faint}">I (${ms})</tspan> <tspan fill="${tag === 'llm' ? C.accent : '#8f89aa'}">${tag}:</tspan> <tspan fill="#8f89aa">${esc(msg)}</tspan>`;
        return `<text x="${x}" y="${y}" font-size="${size}" xml:space="preserve"${anim}>${body}</text>`;
      }
      // the reply: a prompt mark, then one <text> per character, and a cursor
      let out = `<text x="${x}" y="${y}" font-size="${size}" fill="${C.accent}"${anim}>&gt;</text>`;
      const x0 = x + 2 * adv;
      [...msg].forEach((ch, j) => {
        if (ch === ' ') return;
        out += `<text x="${r2(x0 + j * adv)}" y="${y}" font-size="${size}" fill="#ece8ff"${tl.show(t + j * TYPE_STEP, 0.01)}>${esc(ch)}</text>`;
      });
      tl.cursor(t, msg.length, adv);
      out += `<g class="cm"><rect class="cur" x="${r2(x0)}" y="${r2(y - size * 0.8)}" width="${r2(adv - 1)}" height="${r2(size * 1.05)}" fill="${C.accent}" fill-opacity=".85"/></g>`;
      return out;
    })
    .join('');
}

function header(narrow = false) {
  const w = narrow ? HALF : GRID, h = narrow ? 330 : 292;
  const s = narrow ? 8 : Math.min(10, Math.floor(480 / (P.name.length * 6)));
  const nx = narrow ? M + PAD + 4 : 58, ny = narrow ? 54 : 130 - 7 * s;
  const glyphs = pixelWord(P.name, nx, ny, s);
  const cursorX = nx + glyphs.width + 2 * s;

  const tl = timeline();
  const llm = LOG.findIndex(([, , , t]) => t != null);
  const log = narrow
    ? logLines(LOG.slice(llm), M + PAD + 4, 216, 21, 11.5, tl)
    : logLines(LOG, 592, 44, 23, 12.5, tl);
  const beams = (narrow ? [[300, 40, 0.45], [372, 14, 0.75], [430, 64, 0.28]] : [[560, 70, 0.45], [668, 22, 0.75], [760, 120, 0.28], [890, 36, 0.55]])
    .map(([x, bw, o]) => `<path d="M${x} 0h${bw}l-${narrow ? 150 : 190} ${h}h-${bw}z" fill="url(#beam)" opacity="${o}"/>`)
    .join('');
  // desktop: the log fades in from the left, under the name
  const fade = `<linearGradient id="fade" x1="0" x2="1"><stop offset="${narrow ? 0 : 0.5}" stop-color="#fff" stop-opacity="${narrow ? 1 : 0.15}"/><stop offset="${narrow ? 1 : 0.6}" stop-color="#fff"/></linearGradient>`;
  const sub = narrow ? { y: 152, size: 19, tag: 180, tagSize: 13.5 } : { y: 196, size: 22, tag: 234, tagSize: 14 };

  const body = `
<defs>
  <clipPath id="clip"><rect x="${M}" y="${M}" width="${w - 2 * M}" height="${h - M}" rx="12"/></clipPath>
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#17131f"/><stop offset="1" stop-color="#0c0a11"/></linearGradient>
  <linearGradient id="beam" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8b6cff"/><stop offset="1" stop-color="#8b6cff" stop-opacity="0"/></linearGradient>
  <radialGradient id="halo" cx="1" cy="0" r="1"><stop offset="0" stop-color="#7c5cff" stop-opacity=".32"/><stop offset=".6" stop-color="#7c5cff" stop-opacity="0"/></radialGradient>
  ${fade}
  <mask id="fadeMask"><rect width="${w}" height="${h}" fill="url(#fade)"/></mask>
</defs>
<g clip-path="url(#clip)">
  <rect width="${w}" height="${h}" fill="url(#bg)"/>
  <rect x="${w * 0.35}" y="${-h * 0.6}" width="${w * 0.9}" height="${h * 1.6}" fill="url(#halo)"/>
  ${beams}
  <g mask="url(#fadeMask)" font-family="${MONO}" font-weight="500">${log}</g>
</g>
<rect x="${M + 0.5}" y="${M + 0.5}" width="${w - 2 * M - 1}" height="${h - M - 1}" rx="12" fill="none" stroke="${C.line}"/>
<path d="${glyphs.join('')}" fill="#f6f4ff"/>
<rect class="cur" x="${cursorX}" y="${ny + 6 * s}" width="${5 * s}" height="${s}" fill="${C.accent}"/>
${text(nx, sub.y, P.role.map(esc).join(`<tspan fill="${C.accent}"> · </tspan>`), { size: sub.size, fill: '#ebe8f5', raw: true })}
${text(nx, sub.tag, P.tagline, { size: sub.tagSize, fill: C.muted })}
`;
  const css =
    '.cur{animation:blink 1.1s steps(1) infinite}@keyframes blink{50%{opacity:0}}' +
    tl.css() +
    // reduced motion: show the finished exchange, no cursor
    `@media (prefers-reduced-motion:reduce){.cur,.a{animation:none!important}.cm{animation:none;opacity:0}}`;
  return doc(w, h, `${P.name}: ${P.role.join(', ')}. ${P.tagline}`, body, css);
}

// ------------------------------------------------------ about + highlights ---

function aboutLines() {
  const maxW = HALF - 2 * (M + PAD);
  return P.about.map((para) => wrapEven(para, 16, maxW));
}
const ABOUT_H = 92 + (aboutLines().flat().length - 1) * 27 + (P.about.length - 1) * 10 + 38;
const HIGHLIGHTS_H = 72 + P.highlights.length * 62 - 10 + 26;
const ROW_A = Math.max(ABOUT_H, HIGHLIGHTS_H);

function about() {
  const w = HALF, h = ROW_A, x = M + PAD;
  let y = 92, out = heading(x, 48, 1, 'About me');
  aboutLines().forEach((lines, i) => {
    if (i) y += 10;
    for (const line of lines) {
      out += text(x, y, line);
      y += 27;
    }
  });
  return doc(w, h, `About me. ${P.about.join(' ')}`, frame(w, h) + out);
}

function highlights() {
  const w = HALF, h = ROW_A, x = M + PAD, maxW = w - 2 * (M + PAD);
  let out = heading(x, 48, 2, 'Highlights');
  const n = P.highlights.length, th = Math.floor((h - 26 - 72 - (n - 1) * 12) / n), dy = (th - 52) / 2;
  P.highlights.forEach(({ mark, title, detail }, i) => {
    const ty = 72 + i * (th + 12);
    out += tile(x, ty, maxW, th);
    out += text(x + 16, ty + dy + 32, mark, { size: 15, fill: C.accent, weight: 700 });
    out += text(x + 78, ty + dy + 23, title, { size: 15, fill: C.text, weight: 700 });
    out += text(x + 78, ty + dy + 41, detail, { size: 13, fill: C.muted });
  });
  const title = `Highlights: ${P.highlights.map((hl) => `${hl.title} (${hl.detail}, ${hl.mark})`).join('; ')}`;
  return doc(w, h, title, frame(w, h) + out);
}

// ----------------------------------------------------------------- stack ---

const STACK_COLS = 3, STACK_TILE = 58, STACK_GAP = 12;
const STACK_ROWS = Math.max(...P.stack.map((g) => Math.ceil(g.items.length / STACK_COLS)));
const STACK_H = 72 + STACK_ROWS * STACK_TILE + (STACK_ROWS - 1) * STACK_GAP + 26;

function stack(group, idx) {
  const w = HALF, h = STACK_H, x = M + PAD, maxW = w - 2 * (M + PAD);
  const tw = (maxW - STACK_GAP * (STACK_COLS - 1)) / STACK_COLS, th = STACK_TILE, size = 24;
  let out = heading(x, 48, idx, group.title);
  group.items.forEach(({ icon, label, initials }, i) => {
    const tx = x + (i % STACK_COLS) * (tw + STACK_GAP), ty = 72 + Math.floor(i / STACK_COLS) * (th + STACK_GAP);
    const ix = tx + 14, iy = ty + (th - size) / 2;
    out += tile(tx, ty, tw, th);
    if (icon) {
      const ic = ICONS[icon];
      if (!ic) throw new Error(`no icon "${icon}" in scripts/icons.json`);
      out += `<path transform="translate(${r2(ix)} ${iy}) scale(${size / 24})" d="${ic.path}" fill="#e4dfff"/>`;
    } else {
      // no brand mark available: a plain monogram chip
      out += `<rect x="${r2(ix + 0.75)}" y="${iy + 0.75}" width="${size - 1.5}" height="${size - 1.5}" rx="5" fill="none" stroke="#e4dfff" stroke-width="1.5"/>`;
      out += text(ix + size / 2, iy + 16, initials ?? label.slice(0, 2), { size: 10, fill: '#e4dfff', weight: 700, anchor: 'middle' });
    }
    out += text(ix + size + 12, ty + th / 2 + 5, label, { size: 15, fill: C.text });
  });
  return doc(w, h, `${group.title}: ${group.items.map((it) => it.label).join(', ')}`, frame(w, h) + out);
}

// -------------------------------------------------------------- projects ---

const PROJECT_W = GRID / P.projects.length;
const PROJECT_H = 190;
const projectLines = (p, w) => wrapEven(p.description, 14.5, w - 2 * (M + 24)).slice(0, 3);
const PROJECT_NARROW_H = 84 + (Math.max(...P.projects.map((p) => projectLines(p, HALF).length)) - 1) * 23 + 74;

function project(p, i, idx, narrow = false) {
  const w = narrow ? HALF : PROJECT_W, h = narrow ? PROJECT_NARROW_H : PROJECT_H, pad = 24, x = M + pad;
  let out = heading(x, 48, idx, p.name, 17);
  projectLines(p, w).forEach((line, j) => {
    out += text(x, 84 + j * 23, line, { size: 14.5 });
  });
  out += text(x, h - 26, (p.tags ?? []).join(' · '), { size: 13, fill: C.muted });
  if (p.url) {
    const ax = w - M - pad - 10, ay = h - 36;
    out += `<path d="M${r2(ax)} ${ay + 10}L${r2(ax + 10)} ${ay}M${r2(ax + 3)} ${ay}H${r2(ax + 10)}V${ay + 7}" fill="none" stroke="${C.accent}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  return doc(w, h, `${p.name}: ${p.description}`, frame(w, h) + out);
}

// ------------------------------------------------------ activity + contact ---

const ROW_D = 250;
const ACTIVITY_IDX = 5 + P.projects.length;

async function contributions(login) {
  const ua = { 'User-Agent': `${login}-profile-readme` };
  const token = process.env.GITHUB_TOKEN;
  if (token) {
    const query = `query($l:String!){user(login:$l){contributionsCollection{contributionCalendar{weeks{contributionDays{date contributionCount contributionLevel}}}}}}`;
    const res = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: { ...ua, Authorization: `bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables: { l: login } }),
    });
    const json = await res.json();
    const cal = json.data?.user?.contributionsCollection?.contributionCalendar;
    if (!cal) throw new Error(`GraphQL: ${JSON.stringify(json.errors ?? json)}`);
    const LEVEL = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };
    return cal.weeks.flatMap((wk) =>
      wk.contributionDays.map((d) => ({ date: d.date, count: d.contributionCount, level: LEVEL[d.contributionLevel] ?? 0 })),
    );
  }
  // No token: read the public calendar fragment.
  const res = await fetch(`https://github.com/users/${login}/contributions`, { headers: ua });
  if (!res.ok) throw new Error(`contributions page: HTTP ${res.status}`);
  const html = await res.text();
  const counts = new Map();
  for (const [, id, label] of html.matchAll(/<tool-tip[^>]*\bfor="([^"]+)"[^>]*>([^<]*)<\/tool-tip>/g)) {
    counts.set(id, +(label.match(/^([\d,]+) contribution/)?.[1].replace(/,/g, '') ?? 0));
  }
  const days = [];
  for (const [tag] of html.matchAll(/<td\b[^>]*data-date="[^"]+"[^>]*>/g)) {
    const date = tag.match(/data-date="([^"]+)"/)[1];
    const level = +(tag.match(/data-level="(\d)"/)?.[1] ?? 0);
    const id = tag.match(/\bid="([^"]+)"/)?.[1];
    days.push({ date, level, count: counts.get(id) ?? (level ? 1 : 0) });
  }
  if (!days.length) throw new Error('contributions page: no calendar found');
  return days.sort((a, b) => (a.date < b.date ? -1 : 1));
}

function activity(days) {
  const w = HALF, h = ROW_D, x = M + PAD, maxW = w - 2 * (M + PAD);
  let out = heading(x, 48, ACTIVITY_IDX, 'Activity');
  out += text(w - M - PAD, 48, '12 months', { size: 13, fill: C.muted, anchor: 'end' });

  const LV = ['#1d1a2a', '#3b2f72', '#5b47b0', '#806be8', '#b9aaff'];
  const offset = new Date(`${days[0]?.date ?? '2000-01-02'}T00:00:00Z`).getUTCDay();
  const cols = Math.max(53, Math.ceil((days.length + offset) / 7));
  const pitch = maxW / cols, cell = pitch - 1.8, gy = 74;
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  let cells = '', months = '', lastLabel = -9;
  days.forEach((d, i) => {
    const col = Math.floor((i + offset) / 7), row = (i + offset) % 7;
    cells += `<rect x="${r2(x + col * pitch)}" y="${r2(gy + row * pitch)}" width="${r2(cell)}" height="${r2(cell)}" rx="1.6" fill="${LV[d.level] ?? LV[0]}"/>`;
    const date = new Date(`${d.date}T00:00:00Z`);
    if (date.getUTCDate() === 1 && col - lastLabel >= 4 && col < cols - 3) {
      months += text(x + col * pitch, gy + 7 * pitch + 18, MON[date.getUTCMonth()], { size: 12, fill: C.muted });
      lastLabel = col;
    }
  });
  out += cells + months;

  let total = 0, active = 0, longest = 0, run = 0;
  for (const d of days) {
    total += d.count;
    if (d.count > 0) { active++; run++; longest = Math.max(longest, run); } else run = 0;
  }
  const stats = days.length
    ? [[total, total === 1 ? 'contribution' : 'contributions'], [active, active === 1 ? 'active day' : 'active days'], [longest, 'best streak']]
    : [['-', 'contributions'], ['-', 'active days'], ['-', 'best streak']];
  stats.forEach(([v, label], i) => {
    const cx = x + i * (maxW / 3);
    out += text(cx, h - 58, String(v), { size: 26, fill: C.text, weight: 700 });
    out += text(cx, h - 32, label, { size: 13, fill: C.muted });
  });
  const title = days.length
    ? `GitHub activity, last 12 months: ${plural(total, 'contribution')} over ${plural(active, 'day')}, longest streak ${plural(longest, 'day')}.`
    : 'GitHub activity (unavailable)';
  return doc(w, h, title, frame(w, h) + out);
}

// o outline, b body, h highlight, w paw, e closed eye, p inner ear, n nose
const CAT = [
  '..o.........o.........................',
  '..oo.......oo.........................',
  '.obpo.....opbo........................',
  '.obppoooooppbo........................',
  'obbbbbbbbbbbbbo..oooooooooooo.........',
  'obbbbbbbbbbbbboobhhhhhhhhbbboo........',
  'obebbebbbebbebobbbbbbbbbbbbbbbboo.....',
  'obbeebbbbbeebbobbbbbbbbbbbbbbbbbbo....',
  'obbbbbbnbbbbbbobbbbbbbbbbbbbbbbbbbo...',
  '.obbbbbbbbbbbobbbbbbbbbbbbbbbbbbbbo...',
  '..ooooooooooobbbbbbbbbbbbbbbbbbbbbbo..',
  '.owwwowwwobbbbbbbbbbbbbbbbbbbbbbbbbo..',
  '.oooooooooooooooooooooooooooooooobbo..',
  '.obbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbo...',
  '..oooooooooooooooooooooooooooooooo....',
];
const CAT_COLORS = { o: '#8a7ed0', b: '#2a2440', h: '#3a3258', w: '#463e68', e: '#ddd7fb', p: '#b9a0f5', n: '#e7a8d8' };

function contact() {
  const w = HALF, h = ROW_D, x = M + PAD;
  let out = heading(x, 48, ACTIVITY_IDX + 1, 'Get in touch');
  const rows = [['github', `github.com/${P.github}`], ['email', P.email]].filter(([, v]) => v);
  rows.forEach(([k, v], i) => {
    out += text(x, 96 + i * 30, k, { size: 15, fill: C.muted });
    out += text(x + 80, 96 + i * 30, v, { size: 15, fill: C.text });
  });

  const s = 3.5, catW = CAT[0].length * s, cx = w - M - PAD - catW - 4, cy = h - 26 - CAT.length * s;
  const layers = {};
  CAT.forEach((row, ry) =>
    [...row].forEach((ch, rx) => {
      if (ch === '.') return;
      layers[ch] = (layers[ch] ?? '') + `M${r2(cx + rx * s)} ${r2(cy + ry * s)}h${s + 0.3}v${s + 0.3}h-${s + 0.3}z`;
    }),
  );
  out += Object.entries(layers).map(([k, d]) => `<path d="${d}" fill="${CAT_COLORS[k]}"/>`).join('');
  out += [
    [cx + 15 * s, cy - 4, 1.4],
    [cx + 19 * s, cy - 18, 1.8],
    [cx + 24 * s, cy - 36, 2.2],
  ]
    .map(([zx, zy, zs], i) => `<path class="z" style="animation-delay:${i * 1.1}s" d="${bitmap(GLYPHS.z.slice(2), zx, zy, zs)}" fill="${C.accent}"/>`)
    .join('');
  const css =
    '.z{opacity:0;animation:z 3.3s ease-out infinite}' +
    '@keyframes z{0%{opacity:0;transform:translate(0,4px)}30%{opacity:.9}100%{opacity:0;transform:translate(6px,-8px)}}' +
    '@media (prefers-reduced-motion:reduce){.z{animation:none;opacity:.7}}';
  const title = `Get in touch: GitHub ${P.github}${P.email ? `, email ${P.email}` : ''}.`;
  return doc(w, h, title, frame(w, h) + out, css);
}

// ---------------------------------------------------------------- readme ---

function readme(files) {
  const raw = `https://raw.githubusercontent.com/${P.github}/${P.repo}`;
  const img = (src, units, alt) => `<img src="${esc(src)}" width="${px(units)}" alt="${esc(alt)}">`;
  const link = (href, inner) => (href ? `<a href="${esc(href)}">${inner}</a>` : inner);
  // No width attribute: each version brings its own size. GitHub only rewrites
  // relative paths in src, so the narrow srcset is an absolute raw URL.
  const picture = (narrowSrc, src, alt) =>
    `<picture><source media="${NARROW}" srcset="${esc(narrowSrc)}"><img src="${esc(src)}" alt="${esc(alt)}"></picture>`;
  const views = `https://komarev.com/ghpvc/?username=${P.github}&label=visitors&color=7c6af2&style=flat-square`;
  // Cards in a row touch (no whitespace) and rows end in <br>, so a row that
  // no longer fits wraps into one column and nothing joins the row above.
  const rows = [
    picture(`${raw}/main/assets/header-narrow.svg`, 'assets/header.svg', `${P.name}: ${P.role.join(', ')}. ${P.tagline}`),
    img('assets/about.svg', HALF, `About me. ${P.about.join(' ')}`) + img('assets/highlights.svg', HALF, 'Highlights'),
    P.stack.map((g, i) => img(`assets/stack-${i + 1}.svg`, HALF, `${g.title}: ${g.items.map((it) => it.label).join(', ')}`)).join(''),
    P.projects
      .map((p, i) => link(p.url, picture(`${raw}/main/assets/${files[i].replace('.svg', '-narrow.svg')}`, `assets/${files[i]}`, `${p.name}: ${p.description}`)))
      .join(''),
    img(`${raw}/output/activity.svg`, HALF, 'GitHub activity') +
      link(P.email ? `mailto:${P.email}` : '', img('assets/contact.svg', HALF, 'Get in touch')),
    `<img src="${esc(views)}" alt="visitor count">`,
  ];
  return `<!-- Generated by scripts/render.mjs from profile.json. Edit those, not this file. -->\n<div align="center">\n${rows.join('<br>\n')}\n</div>\n`;
}

// ------------------------------------------------------------------- main ---

const args = process.argv.slice(2);
const write = (path, data) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
};

if (args[0] === '--activity') {
  const dir = args[1] ?? 'dist';
  let days = [];
  try {
    days = await contributions(P.github);
  } catch (err) {
    console.error(String(err));
    process.exitCode = 1;
  }
  write(join(dir, 'activity.svg'), activity(days));
  console.log(`wrote ${join(dir, 'activity.svg')} (${days.length} days)`);
} else {
  const A = join(ROOT, 'assets');
  const out = {
    'header.svg': header(),
    'header-narrow.svg': header(true),
    'about.svg': about(),
    'highlights.svg': highlights(),
    'contact.svg': contact(),
  };
  P.stack.forEach((g, i) => (out[`stack-${i + 1}.svg`] = stack(g, 3 + i)));
  const files = P.projects.map((_, i) => `project-${i + 1}.svg`);
  P.projects.forEach((p, i) => {
    out[files[i]] = project(p, i, 3 + P.stack.length + i);
    out[files[i].replace('.svg', '-narrow.svg')] = project(p, i, 3 + P.stack.length + i, true);
  });
  for (const [name, svg] of Object.entries(out)) write(join(A, name), svg);
  write(join(ROOT, 'README.md'), readme(files));
  console.log(`wrote README.md and ${Object.keys(out).length} files in assets/`);
}
