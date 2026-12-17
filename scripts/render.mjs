#!/usr/bin/env node
// Builds README.md and the SVG parts in assets/ from profile.json.
//
//   node scripts/render.mjs                    write assets/*.svg and README.md
//   node scripts/render.mjs --activity <dir>   write <dir>/activity.svg from live GitHub data
//
// The activity card is rebuilt daily by .github/workflows/activity.yml and is
// pushed to the `output` branch, so main only ever holds your own commits.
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

const GRID = 1000; // every row of the README is laid out on a 1000-unit grid
const M = 6;       // transparent gutter on each side of a card (half the gap)
const PAD = 28;    // inner padding of a card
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
const JP = `'Hiragino Sans','Yu Gothic UI','Yu Gothic','Noto Sans JP','Noto Sans CJK JP',sans-serif`;
const ADVANCE = 0.6; // JetBrains Mono advance width, in em

// --------------------------------------------------------------- helpers ---

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const r2 = (v) => Math.round(v * 100) / 100;
const hex = (i) => '0x' + i.toString(16).padStart(2, '0');
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function text(x, y, str, { size = 16, fill = C.body, weight = 500, font = MONO, anchor, raw } = {}) {
  const a = [`x="${r2(x)}"`, `y="${r2(y)}"`, `font-family="${font}"`, `font-size="${size}"`, `font-weight="${weight}"`, `fill="${fill}"`];
  if (anchor) a.push(`text-anchor="${anchor}"`);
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
    `<svg xmlns="http://www.w3.org/2000/svg" width="${r2(w)}" height="${h}" viewBox="0 0 ${r2(w)} ${h}" role="img" aria-labelledby="t">` +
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

const heading = (x, y, idx, label) =>
  text(x, y, hex(idx), { size: 14, fill: C.accent }) + text(x + 46, y, label, { size: 19, fill: C.text, weight: 700 });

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

function header() {
  const w = GRID, h = 292, s = Math.min(10, Math.floor(480 / (P.name.length * 6)));
  const nx = 58, ny = 130 - 7 * s;
  const glyphs = pixelWord(P.name, nx, ny, s);
  const split = P.name.startsWith('0x') ? 2 : 0;
  const cursorX = nx + glyphs.width + 2 * s;

  // Hex dump fading in from the right: the last page is not mapped.
  const code = [
    '48 89 5c 24 08 57 48 83 ec 20 48 8b d9 e8 3b 02',
    '00 00 48 8b cb ff 15 b2 4e 01 00 48 8b 5c 24 30',
    '48 83 c4 20 5f c3 cc cc cc cc cc cc cc cc cc cc',
    '40 53 48 83 ec 20 48 8b d9 48 8d 05 51 7e 01 00',
    '48 89 01 f6 c2 01 74 0a ba 18 00 00 00 e8 9a 0f',
    '00 00 48 8b c3 48 83 c4 20 5b c3 cc cc cc cc cc',
  ];
  const unmapped = Array(16).fill('??').join(' ');
  let dump = '';
  const top = 40, step = 19, right = w - 40;
  for (let i = 0; i < 12; i++) {
    const addr = (0x7ff6a2c41fa0 + i * 16).toString(16).padStart(12, '0');
    const bytes = (code[i] ?? unmapped).split(' ');
    const mapped = i < code.length;
    const row = `<tspan fill="${C.faint}">${addr}</tspan>  <tspan fill="${mapped ? '#8f89aa' : C.accent}" fill-opacity=".55">${bytes.slice(0, 8).join(' ')}  ${bytes.slice(8).join(' ')}</tspan>`;
    dump += `<text x="${right}" y="${top + i * step}" text-anchor="end" xml:space="preserve">${row}</text>`;
  }
  const boundary = top + (code.length - 1) * step + 7;

  const beams = [
    [560, 70, 0.45],
    [668, 22, 0.75],
    [760, 120, 0.28],
    [890, 36, 0.55],
  ]
    .map(([x, bw, o]) => `<path d="M${x} 0h${bw}l-190 ${h}h-${bw}z" fill="url(#beam)" opacity="${o}"/>`)
    .join('');

  const body = `
<defs>
  <clipPath id="clip"><rect x="${M}" y="${M}" width="${w - 2 * M}" height="${h - M}" rx="12"/></clipPath>
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#17131f"/><stop offset="1" stop-color="#0c0a11"/></linearGradient>
  <linearGradient id="beam" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8b6cff"/><stop offset="1" stop-color="#8b6cff" stop-opacity="0"/></linearGradient>
  <radialGradient id="halo" cx="1" cy="0" r="1"><stop offset="0" stop-color="#7c5cff" stop-opacity=".32"/><stop offset=".6" stop-color="#7c5cff" stop-opacity="0"/></radialGradient>
  <linearGradient id="fade" x1="0" x2="1"><stop offset=".48" stop-color="#fff" stop-opacity="0"/><stop offset=".8" stop-color="#fff"/></linearGradient>
  <mask id="fadeMask"><rect width="${w}" height="${h}" fill="url(#fade)"/></mask>
</defs>
<g clip-path="url(#clip)">
  <rect width="${w}" height="${h}" fill="url(#bg)"/>
  <rect x="${w * 0.35}" y="${-h * 0.6}" width="${w * 0.9}" height="${h * 1.6}" fill="url(#halo)"/>
  ${beams}
  <g mask="url(#fadeMask)" font-family="${MONO}" font-size="12" font-weight="500">
    ${dump}
    <path d="M${w * 0.45} ${boundary}H${right}" stroke="${C.accent}" stroke-opacity=".45" stroke-dasharray="3 4"/>
  </g>
</g>
<rect x="${M + 0.5}" y="${M + 0.5}" width="${w - 2 * M - 1}" height="${h - M - 1}" rx="12" fill="none" stroke="${C.line}"/>
<path d="${glyphs.slice(0, split).join('')}" fill="${C.accent}"/>
<path d="${glyphs.slice(split).join('')}" fill="#f6f4ff"/>
<rect class="cur" x="${cursorX}" y="${ny + 6 * s}" width="${5 * s}" height="${s}" fill="${C.accent}"/>
${text(nx, 196, P.role.map(esc).join(`<tspan fill="${C.accent}"> · </tspan>`), { size: 22, fill: '#ebe8f5', raw: true })}
${text(nx, 234, P.tagline ?? `${P.location} · ${P.timezone}`, { size: 14, fill: C.muted })}
`;
  const css =
    '.cur{animation:blink 1.1s steps(1) infinite}@keyframes blink{50%{opacity:0}}' +
    '@media (prefers-reduced-motion:reduce){.cur{animation:none}}';
  return doc(w, h, `${P.name}: ${P.role.join(', ')}`, body, css);
}

// ----------------------------------------------------------------- about ---

function about() {
  const w = GRID, x = M + PAD, maxW = w - 2 * (M + PAD);
  let y = 92, out = heading(x, 48, 1, 'About me');
  P.about.forEach((para, i) => {
    if (i) y += 10;
    for (const line of wrapEven(para, 16, maxW)) {
      out += text(x, y, line);
      y += 27;
    }
  });
  const ruleY = y - 27 + 26, h = ruleY + 56;
  out += rule(x, w - M - PAD, ruleY);
  out += text(x, ruleY + 30, `<tspan fill="${C.muted}">focus</tspan>   ${esc(P.focus.join(' · '))}`, { size: 14, raw: true });
  return doc(w, h, `About me. ${P.about.join(' ')}`, frame(w, h) + out);
}

// ---------------------------------------------------- activity + highlights ---

const ROW3_H = 272;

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
  const w = GRID / 2, h = ROW3_H, x = M + PAD, maxW = w - 2 * (M + PAD);
  let out = heading(x, 48, 2, 'Activity');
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

function highlights() {
  const w = GRID / 2, h = ROW3_H, x = M + PAD, maxW = w - 2 * (M + PAD);
  let out = heading(x, 48, 3, 'Highlights');
  P.highlights.forEach(({ mark, title, detail }, i) => {
    const ty = 72 + i * 62;
    out += tile(x, ty, maxW, 52);
    out += text(x + 16, ty + 32, mark, { size: 15, fill: C.accent, weight: 700 });
    out += text(x + 78, ty + 23, title, { size: 15, fill: C.text, weight: 700 });
    out += text(x + 78, ty + 41, detail, { size: 13, fill: C.muted });
  });
  const title = `Highlights: ${P.highlights.map((hl) => `${hl.title} (${hl.detail}, ${hl.mark})`).join('; ')}`;
  return doc(w, h, title, frame(w, h) + out);
}

// ----------------------------------------------------------------- stack ---

function stack() {
  const w = GRID, x = M + PAD, maxW = w - 2 * (M + PAD);
  const cols = 6, gap = 12, tw = (maxW - gap * (cols - 1)) / cols, th = 58, size = 24;
  const rows = Math.ceil(P.stack.length / cols), h = 72 + rows * th + (rows - 1) * gap + 26;
  let out = heading(x, 48, 4, 'Tech stack');
  P.stack.forEach(({ icon, label, initials }, i) => {
    const tx = x + (i % cols) * (tw + gap), ty = 72 + Math.floor(i / cols) * (th + gap);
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
  return doc(w, h, `Tech stack: ${P.stack.map((st) => st.label).join(', ')}`, frame(w, h) + out);
}

// -------------------------------------------------------------- projects ---

const PROJECT_H = 190;

function project(p, i) {
  const w = GRID / P.projects.length, h = PROJECT_H, pad = 24, x = M + pad, maxW = w - 2 * (M + pad);
  let out = text(x, 48, hex(5 + i), { size: 14, fill: C.accent }) + text(x + 46, 48, p.name, { size: 17, fill: C.text, weight: 700 });
  wrapEven(p.description, 14.5, maxW).slice(0, 3).forEach((line, j) => {
    out += text(x, 84 + j * 23, line, { size: 14.5 });
  });
  out += text(x, h - 26, (p.tags ?? []).join(' · '), { size: 13, fill: C.muted });
  if (p.url) {
    const ax = w - M - pad - 10, ay = h - 36;
    out += `<path d="M${r2(ax)} ${ay + 10}L${r2(ax + 10)} ${ay}M${r2(ax + 3)} ${ay}H${r2(ax + 10)}V${ay + 7}" fill="none" stroke="${C.accent}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  return doc(w, h, `${p.name}: ${p.description}`, frame(w, h) + out);
}

// --------------------------------------------------------------- contact ---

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
  const w = GRID, h = 168, x = M + PAD;
  let out = heading(x, 48, 5 + P.projects.length, 'Get in touch');
  const rows = [['github', `github.com/${P.github}`], ['email', P.email]].filter(([, v]) => v);
  rows.forEach(([k, v], i) => {
    out += text(x, 96 + i * 30, k, { size: 15, fill: C.muted });
    out += text(x + 80, 96 + i * 30, v, { size: 15, fill: C.text });
  });
  const s = 3.5, catW = CAT[0].length * s, cx = w - M - PAD - catW - 8, cy = h - 22 - CAT.length * s;
  if (P.quote) out += text(cx - 36, 112, `“${P.quote}”`, { size: 16, fill: C.body, anchor: 'end' });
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
  const title = `Get in touch: GitHub ${P.github}${P.email ? `, email ${P.email}` : ''}. ${P.quote ?? ''}`;
  return doc(w, h, title, frame(w, h) + out, css);
}

// ---------------------------------------------------------------- readme ---

function readme(files) {
  const img = (src, width, alt) => `<img src="${esc(src)}" width="${width}" alt="${esc(alt)}">`;
  const link = (href, inner) => (href ? `<a href="${esc(href)}">${inner}</a>` : inner);
  const activityUrl = `https://raw.githubusercontent.com/${P.github}/${P.repo}/output/activity.svg`;
  const views = `https://komarev.com/ghpvc/?username=${P.github}&label=visitors&color=7c6af2&style=flat-square`;
  const third = `${r2(100 / P.projects.length)}%`;
  const rows = [
    img('assets/header.svg', '100%', `${P.name}: ${P.role.join(', ')}. ${P.tagline ?? ''}`),
    img('assets/about.svg', '100%', `About me. ${P.about.join(' ')}`),
    img(activityUrl, '50%', 'GitHub activity') + img('assets/highlights.svg', '50%', 'Highlights'),
    img('assets/stack.svg', '100%', `Tech stack: ${P.stack.map((st) => st.label).join(', ')}`),
    P.projects.map((p, i) => link(p.url, img(`assets/${files[i]}`, third, `${p.name}: ${p.description}`))).join(''),
    link(P.email ? `mailto:${P.email}` : '', img('assets/contact.svg', '100%', 'Get in touch')),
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
  const parts = { header, about, highlights, stack, contact };
  for (const [name, render] of Object.entries(parts)) write(join(A, `${name}.svg`), render());
  const files = P.projects.map((_, i) => `project-${i + 1}.svg`);
  P.projects.forEach((p, i) => write(join(A, files[i]), project(p, i)));
  write(join(ROOT, 'README.md'), readme(files));
  console.log(`wrote README.md and ${Object.keys(parts).length + files.length} files in assets/`);
}
