#!/usr/bin/env node
// Draws the whole profile as one animated SVG. It reads as a Luau table that starts
// out obfuscated: the name decodes letter by letter, a scan line runs down the code
// and leaves clean source behind it, then the contribution grid fills in week by week.
// CSS only, so GitHub plays it; it runs once per page load and then stays still.
//
//   node scripts/profile.mjs <dir>   write <dir>/profile.svg from profile.json and live GitHub data
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const P = JSON.parse(readFileSync(join(ROOT, 'profile.json'), 'utf8'));
const FONTS = join(ROOT, 'scripts', 'fonts');
const SANS_W = JSON.parse(readFileSync(join(FONTS, 'plus-jakarta-sans-700.json'), 'utf8')); // advance widths, in em

const face = (family, file, weight) =>
  `@font-face{font-family:${family};font-weight:${weight};src:url(data:font/woff2;base64,${readFileSync(join(FONTS, file)).toString('base64')}) format('woff2')}`;
const FONT_CSS = face('JBM', 'jetbrains-mono-500.woff2', 500) + face('JBM', 'jetbrains-mono-700.woff2', 700) + face('PJ', 'plus-jakarta-sans-700.woff2', 700);
const MONO = `JBM,ui-monospace,SFMono-Regular,Menlo,Consolas,monospace`;
const SANS = `PJ,'Plus Jakarta Sans',ui-sans-serif,system-ui,sans-serif`;

const C = {
  bg: '#0c0b10', edge: '#24212f', bar: '#121118', ink: '#f1eff8', key: '#dcd8ea', str: '#e3c18c', kw: '#b4a6ff',
  pun: '#7c7795', com: '#6d6884', num: '#86d1c6', gut: '#3f3b50', junk: '#5b5378', scan: '#cfc6ff',
};
const LEVELS = ['#18161f', '#3a3070', '#5e4fc2', '#8f7cf6', '#d6ccff'];
const W = 1000, FS = 14.5, LH = 23, GX = 30, CX = 78;

// ---------------------------------------------------------------- helpers ---
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const r2 = (v) => Math.round(v * 100) / 100;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function text(x, y, str, { size = 16, fill = C.ink, weight = 500, anchor } = {}) {
  const a = anchor ? ` text-anchor="${anchor}"` : '';
  return `<text x="${r2(x)}" y="${r2(y)}" font-family="${MONO}" font-size="${size}" font-weight="${weight}" fill="${fill}"${a} xml:space="preserve">${esc(str)}</text>`;
}
const rect = (x, y, w, h, fill, extra = '') => `<rect x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${r2(h)}" fill="${fill}" ${extra}/>`;

/** Break a string into lines of at most max px of monospace text. */
function wrap(str, size, max) {
  const lines = [];
  let line = '';
  for (const word of str.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && next.length * 0.6 * size > max) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

// deterministic noise, so the same profile always gives the same SVG
let seed = 11;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const JUNK = 'Il1_lI1Il0xX9fA3e\\';
const junkOf = (s) => [...s].map((ch) => (ch === ' ' ? ' ' : JUNK[Math.floor(rnd() * JUNK.length)])).join('');

// --------------------------------------------------------------- activity ---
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

function stats(days) {
  let total = 0, active = 0, longest = 0, run = 0;
  for (const d of days) {
    total += d.count;
    if (d.count > 0) { active++; run++; longest = Math.max(longest, run); } else run = 0;
  }
  return { total, active, longest };
}

// ----------------------------------------------------------------- source ---
/** The profile as Luau source, one array of [text, colour] tokens per line. */
function source() {
  const q = (s) => [`"${s}"`, C.str];
  const k = (s) => [s, C.key], p = (s) => [s, C.pun], w = (s) => [s, C.kw], c = (s) => [s, C.com];
  const list = (xs) => xs.flatMap((x, i) => (i ? [p(', '), q(x)] : [q(x)]));
  const f = (key) => k(`  ${key.padEnd(9)}`);
  // string rows with their comments lined up in one column
  const rows = (items) => {
    const col = Math.max(...items.map(([s]) => s.length)) + 3; // quotes and comma
    return items.map(([s, note]) => [p('    '), q(s), p(','), c(`${' '.repeat(col - s.length - 1)}-- ${note}`)]);
  };
  const L = [];
  L.push([w('local '), k('profile'), p(' = {')]);
  L.push([f('name'), p('= '), q(P.name), p(',')]);
  L.push([f('role'), p('= { '), ...list(P.role), p(' },')]);
  L.push([f('about'), p('= [[')]);
  for (const para of P.about) for (const ln of wrap(para, FS, 800)) L.push([[`    ${ln}`, C.str]]);
  L.push([p('  ]],')]);
  const keys = P.stack.map((g) => g.title.toLowerCase().match(/[a-z0-9]+/)[0]);
  const kw = Math.max(...keys.map((x) => x.length));
  L.push([f('stack'), p('= {')]);
  P.stack.forEach((g, i) => L.push([k(`    ${keys[i].padEnd(kw)} `), p('= { '), ...list(g.items.map((s) => s.label)), p(' },')]));
  L.push([p('  },')]);
  L.push([f('projects'), p('= {')], ...rows(P.projects.map((x) => [x.name, x.tags.join(', ')])), [p('  },')]);
  const mw = Math.max(...P.highlights.map((h) => h.mark.length));
  L.push([f('wins'), p('= {')], ...rows(P.highlights.map((h) => [`${h.mark.padEnd(mw)}  ${h.title}`, h.detail])), [p('  },')]);
  const contact = [['github', P.github], ['discord', P.discord], ['email', P.email]].filter(([, v]) => v);
  L.push([f('contact'), p('= { '), ...contact.flatMap(([key, v], i) => [...(i ? [p(', ')] : []), k(key), p(' = '), q(v)]), p(' },')]);
  L.push([p('}')]);
  L.push([w('return '), k('profile'), ...(P.tagline ? [c(`  -- ${P.tagline}`)] : [])]);
  return L;
}

// ------------------------------------------------------------------- draw ---
function profile(days) {
  seed = 11;
  let o = '', css = '';
  // tab bar
  o += rect(1, 1, W - 2, 43, C.bar, 'rx="11"') + rect(1, 30, W - 2, 14, C.bar);
  o += `<path d="M1 44.5H${W - 1}" stroke="${C.edge}"/>`;
  o += text(GX, 28, 'profile.luau', { size: 12.5, fill: C.com });
  o += rect(GX + 108, 13, 150, 31, C.bg) + rect(GX + 108, 13, 150, 2, C.kw);
  o += text(GX + 122, 34, 'profile.clean.luau', { size: 12.5, weight: 700 });
  o += text(W - GX, 30, 'luau-deobf · constants decrypted', { size: 12, fill: C.com, anchor: 'end' });

  // name: each letter cycles through junk glyphs, then settles
  const NS = 60, ny = 122, LS = -1.8, step = 0.07, chars = [...P.name];
  const glyph = (x, ch, fill, style, cls) =>
    `<text class="${cls}" x="${r2(x)}" y="${ny}" text-anchor="middle" font-family="${SANS}" font-size="${NS}" font-weight="700" fill="${fill}" style="${style}">${esc(ch)}</text>`;
  let nx = GX - 2, tEnd = 0;
  chars.forEach((ch, i) => {
    const cw = (SANS_W[ch] ?? 0.55) * NS + LS;
    const cx = nx + cw / 2, t0 = 0.1 + i * 0.05, n = 7 + (i % 3);
    for (let j = 0; j < n; j++) {
      const g = JUNK[Math.floor(rnd() * JUNK.length)];
      // the first junk glyph is there from t=0, so the name never starts blank
      o += glyph(cx, g, C.junk, j ? `animation-delay:${(t0 + j * step).toFixed(3)}s` : `animation-delay:0s;animation-duration:${(t0 + step).toFixed(3)}s`, 'fl');
    }
    tEnd = t0 + n * step;
    o += glyph(cx, ch, C.ink, `animation-delay:${tEnd.toFixed(3)}s`, 'st');
    nx += cw;
  });
  // caret after the name: appears once the last letter lands, then blinks
  o += rect(nx + 8, ny - 44, 5, 52, C.kw, `class="cu" style="animation-delay:${tEnd.toFixed(3)}s,${tEnd.toFixed(3)}s"`);
  o += text(GX, 154, `${P.role.join(' · ')}  —  github.com/${P.github}`, { size: 14, fill: C.com });

  // code: an obfuscated layer and a clean layer, swapped by one scan line
  const lines = source();
  const top = 190, codeH = lines.length * LH;
  const y0 = top - 16, y1 = top + codeH - 12;
  const ease = '2.4s cubic-bezier(.45,0,.25,1) .9s both';
  css += `.sc{transform-box:fill-box;transform-origin:top;animation:sc ${ease}}@keyframes sc{from{transform:scaleY(0)}}`;
  css += `.sj{transform-box:fill-box;transform-origin:bottom;transform:scaleY(0);animation:sj ${ease}}@keyframes sj{from{transform:scaleY(1)}to{transform:scaleY(0)}}`;
  css += `.sl{opacity:0;animation:sl ${ease}}@keyframes sl{0%{opacity:0;transform:translateY(0)}3%{opacity:1}92%{opacity:1}100%{opacity:0;transform:translateY(${r2(y1 - y0)}px)}}`;
  o += `<clipPath id="cc"><rect class="sc" x="0" y="${y0}" width="${W}" height="${r2(y1 - y0)}"/></clipPath>`;
  o += `<clipPath id="cj"><rect class="sj" x="0" y="${y0}" width="${W}" height="${r2(y1 - y0)}"/></clipPath>`;
  let clean = '', junk = '', gutter = '';
  lines.forEach((toks, i) => {
    const y = top + i * LH;
    gutter += text(GX + 24, y, String(i + 1), { size: 12.5, fill: C.gut, anchor: 'end' });
    clean += `<text x="${CX}" y="${y}" font-family="${MONO}" font-size="${FS}" font-weight="500" xml:space="preserve">${toks.map(([s, col]) => `<tspan fill="${col}">${esc(s)}</tspan>`).join('')}</text>`;
    junk += text(CX, y, junkOf(toks.map((t) => t[0]).join('')), { size: FS, fill: C.junk });
  });
  o += gutter + `<g clip-path="url(#cj)">${junk}</g><g clip-path="url(#cc)">${clean}</g>`;
  o += `<g class="sl"><rect x="${CX - 8}" y="${y0 - 1}" width="${W - CX - GX + 8}" height="2" fill="${C.scan}"/><rect x="${CX - 8}" y="${y0 - 10}" width="${W - CX - GX + 8}" height="9" fill="${C.scan}" fill-opacity=".08"/></g>`;

  // activity, filling in week by week after the scan
  let y = top + codeH + 22;
  const s = stats(days);
  o += text(CX, y, days.length ? `-- activity: ${s.total} contributions, ${s.active} active days, best streak ${s.longest}` : '-- activity: unavailable', { size: FS, fill: C.com });
  const offset = new Date(`${days[0]?.date ?? '2000-01-02'}T00:00:00Z`).getUTCDay();
  const cols = Math.max(53, Math.ceil((days.length + offset) / 7));
  const pitch = (W - CX - GX) / cols, cell = pitch - 2.4, gy = y + 16;
  css += `.cl{transform-box:fill-box;transform-origin:center;animation:cl .35s cubic-bezier(.3,1.4,.5,1) both}@keyframes cl{from{transform:scale(0)}}`;
  o += days.map((d, i) => {
    const col = Math.floor((i + offset) / 7), row = (i + offset) % 7;
    return `<rect class="cl" x="${r2(CX + col * pitch)}" y="${r2(gy + row * pitch)}" width="${r2(cell)}" height="${r2(cell)}" rx="2" fill="${LEVELS[d.level] ?? LEVELS[0]}" style="animation-delay:${(3.3 + col * 0.022 + row * 0.01).toFixed(3)}s"/>`;
  }).join('');
  y = gy + 7 * pitch + 22;

  // status bar
  const H = y + 34;
  o += rect(1, H - 33, W - 2, 32, C.bar, 'rx="11"') + rect(1, H - 33, W - 2, 12, C.bar) + `<path d="M1 ${H - 33.5}H${W - 1}" stroke="${C.edge}"/>`;
  o += `<text x="${GX}" y="${H - 12}" font-family="${MONO}" font-size="12" font-weight="500" xml:space="preserve"><tspan fill="${C.num}">0 errors</tspan><tspan fill="${C.com}">   Ln ${lines.length}, Col 1   UTF-8   Luau</tspan></text>`;
  o += text(W - GX, H - 12, `${P.github}/${P.repo} · main`, { size: 12, fill: C.com, anchor: 'end' });

  css += `.fl{opacity:0;animation:fl .07s steps(1)}@keyframes fl{0%,100%{opacity:1}}`;
  css += `.st{animation:st .01s steps(1) both}@keyframes st{from{opacity:0}}`;
  css += `.cu{animation:st .01s steps(1) both,cu 1.1s steps(1) infinite}@keyframes cu{50%{opacity:0}}`;
  css += `@media (prefers-reduced-motion:reduce){.sc,.sj,.sl,.cl,.fl,.st,.cu{animation:none}}`;

  const activity = days.length
    ? `GitHub activity, last 12 months: ${plural(s.total, 'contribution')} over ${plural(s.active, 'day')}, longest streak ${plural(s.longest, 'day')}.`
    : 'GitHub activity unavailable.';
  const title = `${P.name}: ${P.role.join(', ')}. ${P.about.join(' ')} ${activity}`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${r2(H)}" viewBox="0 0 ${W} ${r2(H)}" role="img" aria-labelledby="t">` +
    `<title id="t">${esc(title)}</title><style>${FONT_CSS}text{text-rendering:geometricPrecision}${css}</style>` +
    rect(0.5, 0.5, W - 1, H - 1, C.bg, `rx="12" stroke="${C.edge}"`) + o + '</svg>\n'
  );
}

// ------------------------------------------------------------------- main ---
const dir = process.argv[2] ?? 'dist';
let days = [];
try {
  days = await contributions(P.github);
} catch (err) {
  // still write the card, but fail the run so the workflow keeps the last good one
  console.error(String(err));
  process.exitCode = 1;
}
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'profile.svg'), profile(days));
console.log(`wrote ${join(dir, 'profile.svg')} (${days.length} days)`);
