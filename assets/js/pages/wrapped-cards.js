/**
 * windowsill · pages/wrapped-cards.js  (wrapped.html)
 * Window Wrapped's story cards, drawn with canvas.js: 135 x 240 art pixels (9:16), saved 8 times
 * as big, 1080 x 1920. Each card is a window: the kit's wooden plaque is its frame, the sky is
 * inside (two clouds, the lakeside along the bottom, a little further along on every card), and
 * the words are set the kit's way: a title in cream with the hard outline and drop, ink on the
 * sky, ink-deep on a tray, cream on a tag. Photos are pixel sprites with a 1 ap ink-deep
 * outline; a missing photo is the species' silhouette. Big words are the 1x letters drawn 2, 3
 * or 4 times as big (whole art pixels, so the outline stays one font pixel). Every inner card's
 * title is the same size (once as big); the big word under it carries the card. Lines break
 * where they read best (no lone last word, "kansas city" never split) and a species' name is
 * never cut to its first words: a list holds the rows that fit with every name whole (fitList,
 * which makeDeck asks first), so a long name leaves a row out, never its letters. Every word
 * drawn is also in the canvas's aria-label (SPEC §11,
 * the 8.11 addendum). A demo card has the "demo data" tag drawn on it. No card carries an
 * address. Lines are stacked on the letters actually drawn (canvas.js glyphs), so a fallback
 * face (the kit's fonts blocked) gets the room its taller letters take.
 */
import {
  FONT, color, drawText, textWidth, fitLines, shorten, glyph, nineSlice, loadSprite, loadPhoto,
} from '../canvas.js';
import { rootURL, fmtNum, fmtDate } from '../core.js';
import { pixelSilhouette, nameTag, weatherHud } from '../ui.js';
import { daysBetween, weekdayOf } from './wrapped-data.js';

export const CARD_W = 135;
export const CARD_H = 240;
export const EXPORT_SCALE = 8;                     // 1080 x 1920

const J = FONT.jersey;
const P = FONT.pix;
const FRAME = 5;                                   // the plaque's edge: 1 ap outline + 4 ap of wood
const WIN = { x: FRAME, y: FRAME, w: CARD_W - 2 * FRAME, h: CARD_H - 2 * FRAME };   // 125 x 230
const COL = { x: 10, w: 115 };                     // where the words go
const MID = CARD_W / 2;
const TITLE_Y = 26;                                // the title's capitals (every inner card's, once as big)
const BODY_Y = 48;                                 // a photo, a list or a line under the title
const HERO_Y = 58;                                 // a big number's capitals under the title
const LAKE_H = 32;
const LAKE_Y = WIN.y + WIN.h - LAKE_H;             // 203: the lakeside along the window's foot
const FOOT = LAKE_Y - 2;                           // words end above this (the lakeside's treetops)
const ROW = 26;                                    // a list row: a name in one or two lines, its thumb
const ROW_GAP = 2;                                 // the most room put between two list rows (when the tray has it)
const THUMB = 20;                                  // a list row's picture (18 ap inside its outline)
const THUMB_X = COL.x + 4;                         // the tray's inset, as the stat rows'
const NAME_X = THUMB_X + THUMB + 2;
const NAME_R = COL.x + COL.w - 4;
const NAME_W = NAME_R - NAME_X;                    // 85: a list row's words ('eastern gray' fits on one line)
const PITCH = J.cap + 4;                           // one line of words under another (the kit's Jersey)

/* two clouds per card, in four arrangements (x, y inside the window) */
const SKIES = [
  [['cloud-3', 80, 24], ['cloud-2', 6, 120]],
  [['cloud-1', 4, 30], ['cloud-2', 98, 146]],
  [['cloud-2', 100, 34], ['cloud-3', 2, 156]],
  [['cloud-1', 92, 118], ['cloud-2', 10, 40]],
];

/* ----------------------------------------------------------------------
   the letters drawing now
   ---------------------------------------------------------------------- */

/** Where a line's ink reaches past its capitals and baseline, in art pixels at k times: up (an
 *  accent, the outline, a fallback face's taller letters) and down (descenders, the outline
 *  and the drop). Read from canvas.js's own glyphs. */
function reach(s, k = 1, { font = J, outline = true, drop = true } = {}) {
  let top = Infinity;
  let bottom = -Infinity;
  let rows = 0;
  for (const ch of String(s)) {
    const g = glyph(font, ch);
    if (!g.bits) continue;
    rows = g.bits.length / g.w;
    for (let i = 0; i < g.bits.length; i++) {
      if (!g.bits[i]) continue;
      const r = Math.floor(i / g.w);
      if (r < top) top = r;
      if (r > bottom) bottom = r;
    }
  }
  if (!rows) return { up: 0, down: 0 };
  const pad = (rows - font.cap) / 2;               // canvas.js keeps 4 rows over the capitals, 4 under
  const up = Math.max(0, pad - top) + (outline ? 1 : 0);
  const down = Math.max(0, bottom - (pad + font.cap - 1)) + (outline ? 1 : 0) + (outline && drop ? 1 : 0);
  return { up: up * k, down: down * k };
}

/* The face's own room, read when a card is drawn: the kit's Jersey keeps to its 10 ap capitals
   (RISE 0) with 3 ap descenders, so lines are PITCH apart; a fallback face rises above them. */
let RISE = 0;
let DESC = 3;
let LP = PITCH;
function measureFace() {
  RISE = reach('bdfhkl0123456789', 1, { outline: false }).up;
  DESC = reach('gjpqy', 1, { outline: false }).down;
  LP = Math.max(PITCH, J.cap + RISE + DESC + 1);
}
/** n plain lines, from the first one's capitals to the last one's baseline. */
const linesH = (n) => (n ? (n - 1) * LP + J.cap : 0);

/* ----------------------------------------------------------------------
   drawing helpers (all on canvas.js)
   ---------------------------------------------------------------------- */

const canvas = (w, h) => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, w);
  c.height = Math.max(1, h);
  return c;
};

/** One line, left / centre / right at x. Returns its width. */
function text(ctx, s, x, capTop, { font = J, fill = 'ink', align = 'left', outline = false, drop = false } = {}) {
  const w = textWidth(s, font);
  const left = align === 'center' ? Math.round(x - w / 2) : align === 'right' ? x - w : x;
  drawText(ctx, s, left, capTop, { font, color: color(fill), outline, drop });
  return w;
}

/** A line drawn k times as big (whole art pixels): the 1x letters, outline and drop scaled
 *  with them, so the outline is one font pixel of that size (the kit's .ol). */
function bigText(ctx, s, x, capTop, k, { font = J, fill = 'cream-hi', outline = true, drop = true, align = 'center' } = {}) {
  const w = textWidth(s, font);
  const pad = 2;
  const up = 6;                                    // rows above the capitals (accents, the outline)
  const c = canvas(w + 2 * pad, up + font.cap + 8);
  drawText(c.getContext('2d'), s, pad, up, { font, color: color(fill), outline, drop });
  const left = align === 'center' ? Math.round(x - (w * k) / 2) : align === 'right' ? x - w * k : x;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(c, left - pad * k, capTop - up * k, c.width * k, c.height * k);
  return w * k;
}

/** Outlined lines k times as big, one under another, centred, the first one's ink from y.
 *  Returns the y under the last one's ink; measure: only that, nothing drawn. */
function bigLines(ctx, list, y, k, { measure = false } = {}) {
  let at = y;
  list.forEach((s, i) => {
    const r = reach(s, k);
    if (!measure) bigText(ctx, s, MID, at + r.up, k);
    at += r.up + J.cap * k + r.down + (i < list.length - 1 ? k + 1 : 0);
  });
  return at;
}

/** The biggest whole scale (from `ks`) at which s fits `max` art pixels. */
const fitScale = (s, max, ks = [4, 3, 2, 1], font = J) => ks.find((k) => textWidth(s, font) * k <= max) ?? 1;

/** Words as one line when they fit `max`, else the parts given as lines ('78 visits' / 'in that
 *  hour'); a part too long for a line is split where its two lines are most even. */
function phrase(parts, max = COL.w, sep = ' ') {
  const one = parts.join(sep);
  if (textWidth(one, J) <= max) return [one];
  return parts.flatMap((p) => (textWidth(p, J) <= max ? [p] : fitLines(p, max, J)));
}

/* where a name may break: at a space (left out) or after a hyphen (kept: "white-" / "breasted") */
function nameBreaks(t) {
  const out = [];
  for (let i = 1; i < t.length - 1; i++) {
    if (t[i] === ' ') out.push({ end: i, start: i + 1, hyphen: 0 });
    else if (t[i] === '-' && t[i - 1] !== ' ' && t[i + 1] !== ' ') out.push({ end: i + 1, start: i + 1, hyphen: 1 });
  }
  return out;
}

/* every way t goes into n lines at its breaks */
function nameSplits(t, breaks, n) {
  const out = [];
  const pick = (from, left, chosen) => {
    if (!left) {
      let at = 0;
      const ls = chosen.map((b) => { const s = t.slice(at, b.end); at = b.start; return s; });
      out.push({ ls: [...ls, t.slice(at)], hyphens: chosen.reduce((h, b) => h + b.hyphen, 0) });
      return;
    }
    for (let i = from; i <= breaks.length - left; i++) pick(i + 1, left - 1, [...chosen, breaks[i]]);
  };
  pick(0, n - 1, []);
  return out;
}

const before = (a, b) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return false;
};

/** s cut to max with its last letters left out ('...'). */
function cutTo(s, max, font = J) {
  if (textWidth(s, font) <= max) return s;
  let t = s;
  while (t.length > 1 && textWidth(`${t}...`, font) > max) t = t.slice(0, -1);
  return `${t.trimEnd()}...`;
}

/** A name that cannot be whole in `n` lines: the first line whole, the last one losing letters. */
function cutName(t, max, tail, n, font = J) {
  const fits = nameBreaks(t).filter((b) => textWidth(t.slice(0, b.end), font) <= max);
  if (n < 2 || !fits.length) return { lines: [cutTo(t, max - tail, font)], at: 0 };
  const b = fits[fits.length - 1];
  return { lines: [t.slice(0, b.end), cutTo(t.slice(b.start), max - tail, font)], at: 1 };
}

/**
 * A name in a list row, whole: one line, else two, else three (four for the one name that needs
 * them: "northern / rough- / winged / swallow"), no line wider than max, broken at a space or
 * after a hyphen (a space first), the lines as even as they can be. tail: the count's room, at
 * the end of the last line that has it, else on a line of its own (so a long name and a big count
 * still fit). Returns { lines, at }: at is the line the count goes on. Only a name that cannot fit
 * four lines (a word wider than the row) loses letters ('...'), at the end of its second line.
 */
export function nameLines(name, max = NAME_W, tail = 0, font = J) {
  const t = String(name).replace(/\s+/g, ' ').trim();
  const breaks = nameBreaks(t);
  for (let total = 1; total <= 4; total++) {
    let best = null;
    // the name in `total` lines with the count on one of them, or in one line less and the count under it
    for (const own of [false, true]) {
      const n = own ? total - 1 : total;
      if (!n) continue;
      for (const c of nameSplits(t, breaks, n)) {
        const ws = c.ls.map((s) => textWidth(s, font));
        if (ws.some((x) => x > max)) continue;
        let at = own ? n : -1;
        for (let k = n - 1; k >= 0 && at < 0; k--) if (ws[k] + tail <= max) at = k;
        if (at < 0) continue;
        const score = [c.hyphens, at === total - 1 ? 0 : 1, Math.max(...ws)];
        if (!best || before(score, best.score)) best = { lines: own ? [...c.ls, ''] : c.ls, at, score };
      }
    }
    if (best) return { lines: best.lines, at: best.at };
  }
  return cutName(t, max, tail, 2, font);
}

/** The card's title: outlined, once as big, centred (the same size on every inner card). */
function title(ctx, s) {
  bigText(ctx, shorten(s, COL.w, J), MID, TITLE_Y, 1);
}

/** A big word's capitals under the title: HERO_Y, lower when a taller face needs the room. */
function heroTop(t, s, k) {
  return Math.max(HERO_Y, TITLE_Y + J.cap + reach(t, 1).down + 3 + reach(s, k).up);
}

/** The y under a big word's ink (capitals at capTop, k times as big). */
const bigBottom = (s, capTop, k) => capTop + J.cap * k + reach(s, k).down;

async function sprite(ctx, name, x, y, k = 1) {
  const im = await loadSprite(name);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(im, Math.round(x), Math.round(y), im.width * k, im.height * k);
  return im;
}

async function tray(ctx, x, y, w, h) {
  nineSlice(ctx, await loadSprite('tray'), [3, 3, 3, 3], x, y, w, h);
}

/** A 1 ap ink-deep outline with notched corners round a picture (the kit's item sprite). */
function outlineBox(ctx, x, y, w, h) {
  ctx.fillStyle = color('ink-deep');
  ctx.fillRect(x + 1, y, w - 2, 1);
  ctx.fillRect(x + 1, y + h - 1, w - 2, 1);
  ctx.fillRect(x, y + 1, 1, h - 2);
  ctx.fillRect(x + w - 1, y + 1, 1, h - 2);
  for (const [px, py] of [[x + 1, y + 1], [x + w - 2, y + 1], [x + 1, y + h - 2], [x + w - 2, y + h - 2]]) ctx.fillRect(px, py, 1, 1);
}

/** A photo shrunk to tw x th, cropped to fill (halved in steps, so it stays clear). */
function cover(img, tw, th) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  const s = Math.max(tw / iw, th / ih);
  let sw = tw / s;
  let sh = th / s;
  let sx = (iw - sw) / 2;
  let sy = (ih - sh) / 2;
  let source = img;
  while (sw > tw * 2 && sh > th * 2) {
    const c = canvas(Math.ceil(sw / 2), Math.ceil(sh / 2));
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(source, sx, sy, sw, sh, 0, 0, c.width, c.height);
    source = c;
    sx = 0;
    sy = 0;
    sw = c.width;
    sh = c.height;
  }
  const out = canvas(tw, th);
  const g = out.getContext('2d');
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(source, sx, sy, sw, sh, 0, 0, tw, th);
  return out;
}

/* the kit's pixel silhouette (ui.js), once it has drawn itself: an <img>, or null */
const silhouettes = new Map();
function silhouette(shape, size) {
  const key = `${shape}|${size}`;
  if (!silhouettes.has(key)) {
    silhouettes.set(key, new Promise((done) => {
      const img = pixelSilhouette(shape, { color: '--tan-dk', size });
      let timer = 0;
      const ready = () => {
        if (img.naturalWidth !== size) return;     // still the blank stand-in
        clearTimeout(timer);
        img.removeEventListener('load', ready);
        done(img);
      };
      img.addEventListener('load', ready);
      timer = setTimeout(() => {
        img.removeEventListener('load', ready);
        done(null);
      }, 4000);
      ready();
    }));
  }
  return silhouettes.get(key);
}

/** A picture box: the photo, or the silhouette on cream, in its outline. */
async function picture(ctx, src, shape, x, y, w, h) {
  const img = src ? await loadPhoto(rootURL(src)) : null;
  if (img && (img.naturalWidth || img.width)) {
    ctx.drawImage(cover(img, w - 2, h - 2), x + 1, y + 1);
  } else {
    ctx.fillStyle = color('cream');
    ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
    const size = Math.min(48, Math.floor((Math.min(w, h) - 6) / 2) * 2);
    const sil = await silhouette(shape || 'songbird', size);
    if (sil) ctx.drawImage(sil, x + Math.floor((w - size) / 2), y + Math.floor((h - size) / 2));
  }
  outlineBox(ctx, x, y, w, h);
}

/** A tag (13 ap tall), its words in Pixelify. corner: it hangs from the box edge above it on
 *  the kit's string, as .tag.is-corner does. Returns its width. */
async function tagAt(ctx, words, x, y, { im, name = 'tag-teal', ink = false, corner = true } = {}) {
  const t = im || await loadSprite(name);
  const w = textWidth(words, P) + 13;
  nineSlice(ctx, t, [0, 3, 0, 9], x, y, w, 13);
  drawText(ctx, words, x + 9, y + 2, { font: P, color: color(ink ? 'ink-deep' : 'cream') });
  if (corner) nineSlice(ctx, await loadSprite('tag-string'), [4, 0, 0, 0], x + 3, y - 5, 5, 11);
  return w;
}

/* a CSS value with its escapes undone: Safari gives a custom property back escaped
   ("url(data\:image\/png\;base64\,...)") */
const unescapeCSS = (s) => s.replace(/\\(?:([0-9a-fA-F]{1,6})\s?|(.))/g, (_, hex, ch) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : ch));

/** A regular's own tag: the kit's nameTag() tinted sprite (their colour, nudged until the name
 *  reads), its words ink-deep on a light colour. Anything but the sprite's data: URL is not
 *  asked for (the plain teal tag then). */
async function nameTagSprite(name, hex) {
  const t = nameTag(name, { color: hex, hidden: true });
  const v = unescapeCSS(t.style.getPropertyValue('--tag-img').trim());
  const m = /^url\((['"]?)(.*)\1\)$/.exec(v);
  const src = m && m[2].startsWith('data:image/png') ? m[2] : null;
  const im = src ? await loadPhoto(src) : null;
  return { im, ink: Boolean(im) && t.classList.contains('on-light') };
}

/** The kit's weather sprite for a noon reading (weatherHud's own pick), or null. */
function weatherSprite(weather) {
  const hud = weatherHud(weather, { isDay: true });
  const src = hud?.querySelector('img')?.getAttribute('src') || '';
  const m = /\/([a-z0-9-]+)\.png(\?.*)?$/.exec(src);
  return m ? m[1] : null;
}

/** Lines one under another, centred on x; returns the y under the last (its capitals + pitch). */
function lines(ctx, list, x, capTop, { font = J, fill = 'ink', pitch = font === J ? LP : font.cap + 4, align = 'center' } = {}) {
  list.forEach((s, i) => text(ctx, s, x, capTop + i * pitch, { font, fill, align }));
  return capTop + list.length * pitch;
}

/* stat rows: label and value side by side with the kit's dotted leader between. A tray never
   mixes: when one row is too long for a line, every row puts its value under its label */
const STAT = 15;                                   // a row
const STAT_IN = 4;                                 // the words' inset from the tray's edge
const STAT_INNER = COL.w - 2 * STAT_IN;            // 107
const statFits = ([label, value]) => textWidth(label, J) + 6 + textWidth(String(value), J) <= STAT_INNER;
const statSplit = (rows) => !rows.every(statFits);
/** The height of statTray(rows). */
const statTrayH = (rows) => rows.length * (STAT + (statSplit(rows) ? 13 : 0)) + 7;

/** Label ... value rows in a tray. Returns the y under it. */
async function statTray(ctx, rows, y) {
  const h = statTrayH(rows);
  const split = statSplit(rows);
  await tray(ctx, COL.x, y, COL.w, h);
  const dot = await loadSprite('dot-cream');
  const left = COL.x + STAT_IN;
  const right = COL.x + COL.w - STAT_IN;
  let cy = y + 5;
  for (const [label, value] of rows) {
    const lw = text(ctx, shorten(label, STAT_INNER, J), left, cy, { fill: 'ink-deep' });
    if (split) cy += 13;
    const vw = text(ctx, shorten(String(value), STAT_INNER, J), right, cy, { fill: 'ink-deep', align: 'right' });
    const from = split ? left : left + lw + 3;
    for (let x = from; x + 1 <= right - vw - 3; x += 2) ctx.drawImage(dot, x, cy + 9);
    cy += STAT;
  }
  return y + h;
}

/* a list row's lines, one under another: 13 ap in the kit's Jersey, so one clear row of tan
   lies between a line's descenders and the next line's ascenders and i-dots (a fallback face's
   taller letters get more) */
const rowPitch = () => J.cap + RISE + DESC + 1;
/* a row's height: n lines of name (and the date under them, sub), never less than the thumb's */
const rowH = (n, sub) => Math.max(ROW, sub ? (n === 1 ? 2 : 0) + RISE + n * rowPitch() + P.cap + 3 : RISE + (n - 1) * rowPitch() + J.cap + DESC + 1);
/* "and 3 more" under a list's rows: one line */
const moreH = () => 2 + RISE + J.cap + DESC;
/* "top five" for a list of five, "top four" for four... */
const COUNT_WORDS = ['none', 'one', 'two', 'three', 'four', 'five'];

/** A list row: the name whole in its lines (nameLines), the count on the line that has the room
 *  (sub: the date under the name instead), and the row's height. */
function layRow(r, sub) {
  const { lines, at } = nameLines(r.name, NAME_W, sub ? 0 : textWidth(r.right, J) + 4);
  return { r, lines, at, h: rowH(lines.length, sub) };
}

/** A tray round these rows, `gap` between them and the "more" line under them when there is one. */
const trayH = (laid, more, gap = 0) => laid.reduce((n, l) => n + l.h, 0) + Math.max(0, laid.length - 1) * gap
  + (more ? moreH() : 0) + 8;

/** The highest a list's tray may start: under the title (a list card), or under the number at its
 *  smallest and "critter visits" (critters). */
function listTop({ kind, title: words = '', visits = 0 }) {
  if (kind === 'critters') {
    const num = fmtNum(visits);
    return bigBottom(num, heroTop(words, num, 1), 1) + 4 + RISE + LP + 2;
  }
  return TITLE_Y + J.cap + reach(words, 1).down + 3;
}

/** How many of the laid rows (the first ones) fit `room`, never under `least`. fold: the rows left
 *  out go into "and N more" (more: the ones in it already). */
function fitCount(laid, room, { more = 0, fold = false, least = 1 } = {}) {
  const low = Math.min(least, laid.length);
  for (let n = laid.length; n > low; n--) {
    if (trayH(laid.slice(0, n), more + (fold ? laid.length - n : 0)) <= room) return n;
  }
  return low;
}

/**
 * How many of a list's rows its card holds with every name whole: rows are left out, never
 * letters (a top five becomes a top four; with fold, a new visitor that does not fit goes into
 * "and N more"). Never under `least`. Counted on the letters the cards are drawn with: ask once
 * canvas.js's fontsReady() has resolved (makeDeck asks through its `fit` option).
 *   fitList(rows, { title: 'top five', least: 3 })
 *   fitList(rows, { title: 'new visitors', sub: true, fold: true, more: 2 })
 *   fitList(rows, { kind: 'critters', title: 'critters', visits: 51 })
 */
export function fitList(rows, { kind = 'list', title: words = '', visits = 0, sub = false, fold = false, more = 0, least = 1 } = {}) {
  measureFace();
  return fitCount(rows.map((r) => layRow(r, sub)), FOOT - listTop({ kind, title: words, visits }), { more, fold, least });
}

/**
 * A card's list laid out for listTray(): the rows that fit `room` (fitList's count: a card from
 * makeDeck holds only those already), each name whole in its lines. Only when even `least` rows
 * will not fit (a fallback face's bigger letters) do the last names give up lines, losing letters
 * at the end ('...').
 */
function layList(card, room, { least = 1 } = {}) {
  const sub = card.key === 'new';
  const given = Number(card.more) || 0;
  const all = card.rows.map((r) => layRow(r, sub));
  const n = fitCount(all, room, { more: given, fold: sub, least });
  const more = given + (sub ? all.length - n : 0);
  const laid = all.slice(0, n);
  for (const most of [4, 3, 2]) {
    for (let i = laid.length - 1; i >= 0 && trayH(laid, more) > room; i--) {
      if (laid[i].lines.length < most) continue;
      const { r } = laid[i];
      const { lines, at } = cutName(String(r.name).replace(/\s+/g, ' ').trim(), NAME_W, sub ? 0 : textWidth(r.right, J) + 4, most - 1);
      laid[i] = { r, lines, at, h: rowH(lines.length, sub) };
    }
  }
  return { laid, more, sub, gap: 0, h: trayH(laid, more) };
}

/** The room a laid list has to spare in `room`, put between its rows (ROW_GAP at most), so
 *  stacked names do not run together. */
function spread(list, room) {
  const n = list.laid.length;
  const gap = n > 1 ? Math.max(0, Math.min(ROW_GAP, Math.floor((room - list.h) / (n - 1)))) : 0;
  return { ...list, gap, h: trayH(list.laid, list.more, gap) };
}

/** List rows in a tray: the thumb, the whole name in its lines, the count at the right of the
 *  line that has the room (sub: the date under the name instead, in Pixelify), the list's gap
 *  between two rows and "and N more" under them. */
async function listTray(ctx, list, y) {
  await tray(ctx, COL.x, y, COL.w, list.h);
  const p = rowPitch();
  let ry = y + 5;
  for (const [i, { r, lines: ls, at, h }] of list.laid.entries()) {
    if (i) ry += list.gap;
    await picture(ctx, r.thumb, r.shape, THUMB_X, ry + 2 + Math.floor((h - ROW) / 2), THUMB, THUMB);
    if (list.sub) {
      const top = ry + (ls.length === 1 ? 2 : 0) + RISE;
      ls.forEach((s, k) => text(ctx, s, NAME_X, top + k * p, { fill: 'ink-deep' }));
      text(ctx, r.right, NAME_X, top + ls.length * p, { font: P, fill: 'ink-deep' });
    } else if (ls.length === 1) {
      text(ctx, ls[0], NAME_X, ry + 7, { fill: 'ink-deep' });
      text(ctx, r.right, NAME_R, ry + 7, { fill: 'ink-deep', align: 'right' });
    } else {
      ls.forEach((s, k) => text(ctx, s, NAME_X, ry + RISE + k * p, { fill: 'ink-deep' }));
      text(ctx, r.right, NAME_R, ry + RISE + at * p, { fill: 'ink-deep', align: 'right' });
    }
    ry += h;
  }
  if (list.more) text(ctx, `and ${fmtNum(list.more)} more`, MID, ry + 2 + RISE, { fill: 'ink-deep', align: 'center' });
  return y + list.h;
}

/* ----------------------------------------------------------------------
   the window every card is
   ---------------------------------------------------------------------- */

async function drawWindow(ctx, card, deck) {
  const [plaque, lake] = await Promise.all([loadSprite('plaque'), loadSprite('lakeside')]);
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = color('sky');
  ctx.fillRect(0, 0, CARD_W, CARD_H);           // the corners the frame rounds off
  nineSlice(ctx, plaque, [5, 5, 5, 5], 0, 0, CARD_W, CARD_H);
  ctx.fillStyle = color('sky');
  ctx.fillRect(WIN.x, WIN.y, WIN.w, WIN.h);
  for (const [name, x, y] of SKIES[card.index % SKIES.length]) await sprite(ctx, name, WIN.x + x, WIN.y + y);
  const shift = (card.index * 29) % (lake.width - WIN.w + 1);
  ctx.drawImage(lake, shift, 0, WIN.w, LAKE_H, WIN.x, LAKE_Y, WIN.w, LAKE_H);
  // the frame's inner edge
  ctx.fillStyle = color('ink-deep');
  ctx.fillRect(WIN.x, WIN.y, WIN.w, 1);
  ctx.fillRect(WIN.x, WIN.y, 1, WIN.h);
  ctx.fillRect(WIN.x + WIN.w - 1, WIN.y, 1, WIN.h);
  ctx.fillRect(WIN.x, WIN.y + WIN.h - 1, WIN.w, 1);
  const right = WIN.x + WIN.w - 5;
  const tagEnd = deck.demo ? WIN.x - 2 + await tagAt(ctx, 'demo data', WIN.x - 2, WIN.y + 2) : WIN.x;
  if (card.kind !== 'cover' && card.kind !== 'end') {
    text(ctx, shorten(deck.period.long, right - tagEnd - 6, J), right, WIN.y + 4, { align: 'right' });
  }
}

/** The words at an end card's foot: "windowsill · kansas city" on one line when it fits, else
 *  "windowsill" over "kansas city" (the city is never split). */
const footLines = () => (textWidth('windowsill · kansas city', J) <= COL.w ? ['windowsill · kansas city'] : ['windowsill', 'kansas city']);

/** A period's dates: one line, else broken before the dash ("dec 3, 2026" / "– jan 9, 2027"),
 *  so a date is never split. */
function rangeLines(s) {
  if (textWidth(s, J) <= COL.w) return [s];
  const i = s.indexOf(' – ');
  const pair = i > 0 ? [s.slice(0, i), s.slice(i + 1)] : null;
  return pair && pair.every((p) => textWidth(p, J) <= COL.w) ? pair : fitLines(s, COL.w, J);
}

/* ----------------------------------------------------------------------
   the cards
   ---------------------------------------------------------------------- */

const CARDS = {
  async cover(ctx, card) {
    // the gift, "windowsill" over "wrapped" twice as big, then the period on a little wooden
    // plaque and the dates and the city under it (all of it higher when the dates take two lines
    // or the letters are taller, so nothing runs into the plaque or the lakeside)
    const k = fitScale('wrapped', COL.w, [2, 1]);
    const kick = reach('windowsill', 1);
    const head = reach('wrapped', k);
    const words = [...rangeLines(card.range), 'kansas city'];
    const top = Math.min(168, FOOT - linesH(words.length));       // the dates' capitals
    const plaqueY = top - 28;
    const stack = 32 + 8 + kick.up + J.cap + kick.down + 5 + head.up + J.cap * k + head.down;
    const giftY = Math.max(22, Math.min(36, plaqueY - 4 - stack));
    await sprite(ctx, 'wrapped', MID - 16, giftY, 2);              // 32 x 32
    let y = giftY + 32 + 8 + kick.up;
    bigText(ctx, 'windowsill', MID, y, 1);
    y += J.cap + kick.down + 5 + head.up;
    bigText(ctx, 'wrapped', MID, y, k);
    const label = shorten(card.period, COL.w - 14, J);
    const pw = textWidth(label, J) + 14;
    const px = Math.round(MID - pw / 2);
    nineSlice(ctx, await loadSprite('plaque'), [5, 5, 5, 5], px, plaqueY, pw, 20);
    drawText(ctx, label, px + 7, plaqueY + 5, { font: J, color: color('cream-hi') });
    lines(ctx, words, MID, top);
  },

  async visits(ctx, card) {
    title(ctx, card.title);
    const num = fmtNum(card.visits);
    const rows = card.stats.map(([label, n]) => [label, fmtNum(n)]);
    const room = FOOT - 2 - statTrayH(rows);       // the tray's top, at the lowest
    const at = (s) => heroTop(card.title, num, s) + 2;
    const k = [4, 3, 2, 1].find((s) => textWidth(num, J) * s <= COL.w - 4 && bigBottom(num, at(s), s) + 6 <= room) ?? 1;
    bigText(ctx, num, MID, at(k), k);
    await statTray(ctx, rows, Math.min(bigBottom(num, at(k), k) + 6, room));
  },

  async photo(ctx, card) {
    title(ctx, card.title);
    const w = 88;
    const h = 66;
    const x = Math.round(MID - w / 2);
    await picture(ctx, card.photo, card.shape, x, BODY_Y, w, h);
    // a found secret's tag says "secret!" (the kit's tag everywhere else), the other tiers their name
    if (card.tier) await tagAt(ctx, card.tier === 'secret' ? 'secret!' : card.tier, x - 2, BODY_Y + 1, { name: `tag-${card.tier}` });
    // the name twice as big (one or two lines) when it and the words under it fit, else once
    const words = phrase(card.lines, COL.w, card.join || ' ');
    const below = FOOT - linesH(words.length);                     // the words' capitals, at the lowest
    const y0 = BODY_Y + h + 6;
    const two = fitLines(card.name, Math.floor(COL.w / 2), J);
    let y;
    if (two.length <= 2 && two.every((s) => textWidth(s, J) * 2 <= COL.w) && bigLines(ctx, two, y0, 2, { measure: true }) + 4 + RISE <= below) {
      y = bigLines(ctx, two, y0, 2);
    } else {
      y = bigLines(ctx, fitLines(card.name, COL.w, J).map((s) => shorten(s, COL.w, J)), y0, 1);
    }
    lines(ctx, words, MID, Math.min(y + 4 + RISE, below));
  },

  async list(ctx, card) {
    // the rows that fit with every name whole (a card from makeDeck holds only those): a top five
    // showing fewer says how many. The tray under the title, higher when its rows need the room
    // (never into the title), the room it has to spare between its rows
    const top = listTop(card);
    const laid = layList(card, FOOT - top, { least: card.key === 'top-five' ? 3 : 1 });
    const n = laid.laid.length;
    title(ctx, card.key === 'top-five' && n < card.rows.length ? `top ${COUNT_WORDS[n] ?? n}` : card.title);
    const list = spread(laid, FOOT - top);
    await listTray(ctx, list, Math.max(top, Math.min(BODY_Y, FOOT - list.h)));
  },

  async hour(ctx, card) {
    title(ctx, card.title);
    // the hour big, then "78 visits in that hour" (two lines when it is too long for one), then
    // the bars; the hour is smaller when the bars would reach the lakeside
    const words = phrase(card.lines, COL.w);
    const under = (k) => bigBottom(card.big, heroTop(card.title, card.big, k), k) + 6 + RISE;
    const k = [3, 2, 1].find((s) => textWidth(card.big, J) * s <= COL.w && under(s) + linesH(words.length) + 6 + 68 <= FOOT) ?? 1;
    bigText(ctx, card.big, MID, heroTop(card.title, card.big, k), k);
    const y = lines(ctx, words, MID, under(k));
    // the kit's pixel bars, on a tray: 24 bars of 3 ap, segments 2 ap tall, the busiest darkest
    const ty = Math.min(Math.max(124, y + 2), FOOT - 68);
    await tray(ctx, COL.x, ty, COL.w, 68);
    const max = Math.max(...card.hours);
    const steps = 12;
    const x0 = COL.x + Math.round((COL.w - (24 * 4 - 1)) / 2);
    const base = ty + 50;
    card.hours.forEach((v, h) => {
      const x = x0 + h * 4;
      const n = v ? Math.max(1, Math.round((v / max) * steps)) : 0;
      if (!n) {
        ctx.fillStyle = color('tan-dk');
        ctx.fillRect(x, base - 1, 3, 1);
        return;
      }
      ctx.fillStyle = color(h === card.hour ? 'ink-deep' : 'ink');
      for (let s = 0; s < n; s++) ctx.fillRect(x, base - (s + 1) * 3 + 1, 3, 2);
    });
    const caret = await loadSprite('caret-down');
    const top = base - Math.max(1, Math.round((card.hours[card.hour] / max) * steps)) * 3 + 1;
    ctx.drawImage(caret, x0 + card.hour * 4 - 2, top - 7);
    // the axis (the card's own words, in its aria-label too) under their bars; one that would
    // touch the one before is left out
    let edge = -Infinity;
    for (const [h, label] of card.axis) {
      const w = textWidth(label, P);
      const left = Math.round(x0 + h * 4 + 1 - w / 2);
      if (left < edge + 3) continue;
      text(ctx, label, left, base + 4, { font: P, fill: 'ink-deep' });
      edge = left + w;
    }
  },

  async day(ctx, card) {
    title(ctx, card.title);
    const k = fitScale(card.big, COL.w, [2, 1]);
    const top = heroTop(card.title, card.big, k);
    bigText(ctx, card.big, MID, top, k);
    let y = lines(ctx, [card.line], MID, bigBottom(card.big, top, k) + 5 + RISE);
    if (card.weather) {
      const icon = weatherSprite(card.weather);
      const words = phrase([card.weatherLine], COL.w - (icon ? 20 : 0));
      const w = Math.max(...words.map((s) => textWidth(s, J))) + (icon ? 20 : 0);
      const x = Math.round(MID - w / 2);
      if (icon) await sprite(ctx, icon, x, y + 1);
      words.forEach((s, i) => text(ctx, s, x + (icon ? 20 : 0), y + 4 + i * LP));
      y += Math.max(18, words.length * LP) + 4;
    }
    // the calendar (five weeks round the busiest day, or its month when that has more days with
    // visits), sunday first: a dark square a day with visits, a hollow one a day without, the
    // heart on the busiest, a dot a day before the first visit or after the last
    const days = daysBetween(card.cal.from, card.cal.to);
    const lead = weekdayOf(days[0]);
    const weeks = Math.ceil((lead + days.length) / 7);
    const head = 10;                                // the weekdays' letters
    const tall = LAKE_Y - 4 - (y + 2) - 10;
    const s = [9, 7, 5, 4].find((c) => weeks * (c + 1) - 1 + head <= tall) ?? 4;
    const gw = 7 * (s + 1) - 1;
    const gh = weeks * (s + 1) - 1 + head;
    const ty = Math.min(y + 2, LAKE_Y - 6 - gh - 10);
    await tray(ctx, COL.x, ty, COL.w, gh + 10);
    const gx = Math.round(MID - gw / 2);
    const gy = ty + 5 + head;
    [...'smtwtfs'].forEach((ch, i) => text(ctx, ch, gx + i * (s + 1) + Math.floor(s / 2) + 1, ty + 4, { font: P, fill: 'ink-deep', align: 'center' }));
    const heart = await loadSprite('heart');
    days.forEach((d, i) => {
      const n = lead + i;
      const x = gx + (n % 7) * (s + 1);
      const cy = gy + Math.floor(n / 7) * (s + 1);
      if (d === card.day) {
        if (s >= 7) ctx.drawImage(heart, x + Math.floor((s - 7) / 2), cy + Math.floor((s - 6) / 2));
        else {
          ctx.fillStyle = color('heart');
          ctx.fillRect(x, cy, s, s);
        }
      } else if (d < card.from || d > card.to) {
        ctx.fillStyle = color('tan-dk');
        ctx.fillRect(x + Math.floor(s / 2), cy + Math.floor(s / 2), 1, 1);
      } else if (card.perDay.get(d)) {
        ctx.fillStyle = color('ink');
        ctx.fillRect(x, cy, s, s);
      } else {
        ctx.fillStyle = color('tan-dk');
        ctx.fillRect(x, cy, s, 1);
        ctx.fillRect(x, cy + s - 1, s, 1);
        ctx.fillRect(x, cy, 1, s);
        ctx.fillRect(x + s - 1, cy, 1, s);
      }
    });
  },

  async regular(ctx, card) {
    title(ctx, card.title);
    const w = 88;
    const h = 66;
    const x = Math.round(MID - w / 2);
    await picture(ctx, card.photo, card.shape, x, BODY_Y, w, h);
    const { im, ink } = card.color ? await nameTagSprite(card.name, card.color) : { im: null, ink: false };
    await tagAt(ctx, shorten(card.name, w - 16, P), x - 2, BODY_Y + 1, { im, ink });
    // the regular's name is the big word (twice as big when it fits), the species and the visits
    // under it
    const visits = `${fmtNum(card.visits)} ${card.visits === 1 ? 'visit' : 'visits'}`;
    const words = [...(card.species ? fitLines(card.species, COL.w, J) : []), visits];
    const below = FOOT - linesH(words.length);
    const y0 = BODY_Y + h + 6;
    let y;
    if (textWidth(card.name, J) * 2 <= COL.w && bigLines(ctx, [card.name], y0, 2, { measure: true }) + 5 + RISE <= below) {
      y = bigLines(ctx, [card.name], y0, 2);
    } else {
      y = bigLines(ctx, fitLines(card.name, COL.w, J).map((s) => shorten(s, COL.w, J)), y0, 1);
    }
    lines(ctx, words, MID, Math.min(y + 5 + RISE, below));
  },

  async critters(ctx, card) {
    title(ctx, card.title);
    // the number big (smaller when the tray's rows need the room), "critter visits", the tray: the
    // rows that fit under the number at its smallest (a card from makeDeck holds only those), the
    // room the number leaves to spare between them
    const num = fmtNum(card.visits);
    const laid = card.rows.length ? layList(card, FOOT - listTop(card)) : null;
    const under = (s) => bigBottom(num, heroTop(card.title, num, s), s) + 4 + RISE;
    const k = [3, 2, 1].find((s) => textWidth(num, J) * s <= COL.w && under(s) + LP + 2 + (laid ? laid.h : 0) <= FOOT) ?? 1;
    bigText(ctx, num, MID, heroTop(card.title, num, k), k);
    const y = lines(ctx, ['critter visits'], MID, under(k));
    if (laid) {
      const list = spread(laid, FOOT - (y + 2));
      await listTray(ctx, list, Math.min(y + 2, FOOT - list.h));
    }
  },

  async sky(ctx, card) {
    title(ctx, card.title);
    let y = lines(ctx, [card.line], MID, BODY_Y + RISE) + 2;
    const n = card.days.length;
    const fmt = (d) => fmtDate(d, { weekday: false, year: false });
    if (n <= 7) {
      // a week or less: a swatch a day, its date (or weekday) under it
      const size = n === 1 ? 44 : n === 2 ? 32 : n <= 4 ? 22 : 14;
      const gap = n <= 4 ? 6 : 2;
      const total = n * size + (n - 1) * gap;
      card.days.forEach((d, i) => {
        const x = Math.round(MID - total / 2) + i * (size + gap);
        ctx.fillStyle = d.avg;
        ctx.fillRect(x + 1, y + 1, size - 2, size - 2);
        outlineBox(ctx, x, y, size, size);
        const label = n <= 4 ? fmt(d.date) : 'smtwtfs'[weekdayOf(d.date)];
        text(ctx, label, x + size / 2, y + size + 3, { font: P, align: 'center' });
      });
      y += size + 14;
    } else {
      // the stripe: the days in order, each its average colour (grouped when there are more
      // days than columns), the first and last date under it (lower when the notes need room)
      const w = COL.w;
      const h = Math.max(24, Math.min(44, FOOT - 4 - (card.notes.length ? statTrayH(card.notes) : 0) - 15 - y));
      const x = COL.x;
      const cols = w - 2;
      const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      for (let c = 0; c < cols; c++) {
        const a = Math.floor((c * n) / cols);
        const b = Math.max(a + 1, Math.floor(((c + 1) * n) / cols));
        const mix = [0, 0, 0];
        for (let i = a; i < b; i++) rgb(card.days[i].avg).forEach((v, j) => { mix[j] += v; });
        ctx.fillStyle = `rgb(${mix.map((v) => Math.round(v / (b - a))).join(',')})`;
        ctx.fillRect(x + 1 + c, y + 1, 1, h - 2);
      }
      outlineBox(ctx, x, y, w, h);
      y += h + 3;
      text(ctx, fmt(card.from), x, y, { font: P });
      text(ctx, fmt(card.to), x + w, y, { font: P, align: 'right' });
      y += 12;
    }
    if (card.notes.length) await statTray(ctx, card.notes, Math.min(y, FOOT - 4 - statTrayH(card.notes)));
  },

  async snow(ctx, card) {
    title(ctx, card.title);
    // the snowy sill, the amount big under it ("snow fell" when no amount was read) and the
    // tray; when the tray needs the room the amount is smaller, then the sill is left out
    const room = FOOT - 2 - statTrayH(card.stats);
    const wide = (k) => textWidth(card.big, J) * k <= COL.w;
    const at = (sill, k) => Math.max(HERO_Y + sill, heroTop(card.title, card.big, k));
    const fits = (sill, k) => bigBottom(card.big, at(sill, k), k) + 6 <= room;
    let sill = 34;
    let k = [3, 2].find((s) => wide(s) && fits(34, s));
    if (!k) {
      sill = 0;
      k = [3, 2, 1].find((s) => wide(s) && fits(0, s)) ?? 1;
    }
    if (sill) await sprite(ctx, 'snowy-sill', MID - 24, HERO_Y);
    bigText(ctx, card.big, MID, at(sill, k), k);
    await statTray(ctx, card.stats, Math.min(bigBottom(card.big, at(sill, k), k) + 6, room));
  },

  async end(ctx, card) {
    // the words at the foot: the dates (or "they will show up here.") and the window's name;
    // the whole card starts higher when they take more room
    const foot = footLines();
    if (card.visits) {
      const range = rangeLines(card.range);
      const k = fitScale('at the window', COL.w, [2, 1]);
      const see = reach('see you', 2);
      const at = reach('at the window', k);
      const tail = 8 + RISE + linesH(range.length) + 8 + RISE + linesH(foot.length) + DESC;
      const body = 32 + 10 + see.up + J.cap * 2 + see.down + 4 + at.up + J.cap * k + at.down + tail;
      const top = Math.max(22, Math.min(40, FOOT - body));
      await sprite(ctx, 'wrapped', MID - 16, top, 2);
      let y = top + 32 + 10 + see.up;
      bigText(ctx, 'see you', MID, y, 2);
      y += J.cap * 2 + see.down + 4 + at.up;
      bigText(ctx, 'at the window', MID, y, k);
      y += J.cap * k + at.down + 8 + RISE;
      y = lines(ctx, range, MID, y) - LP + J.cap;
      lines(ctx, foot, MID, y + 8 + RISE);
    } else {
      // the empty feeder (twice as big, or as it is when the words need its room), "no visitors
      // yet." on one line, "they will" / "show up here." and the window's name
      const said = phrase(['they will', 'show up here.']);
      const head = reach('no visitors yet.', 1);
      const words = 12 + head.up + J.cap + head.down + 4 + RISE + linesH(said.length) + 8 + RISE + linesH(foot.length) + DESC;
      const f = FOOT - 22 - words >= 66 ? 2 : 1;
      const top = Math.max(22, Math.min(30, FOOT - words - 33 * f));
      await sprite(ctx, 'empty-feeder', MID - 12 * f, top, f);
      let y = top + 33 * f + 12 + head.up;
      bigText(ctx, shorten('no visitors yet.', COL.w, J), MID, y, 1);
      y += J.cap + head.down + 4 + RISE;
      y = lines(ctx, said, MID, y) - LP + J.cap;
      lines(ctx, foot, MID, y + 8 + RISE);
    }
  },
};

/** Draw one card (135 x 240) into ctx. card.index picks its clouds and how far along the
 *  lakeside is. deck: { demo, period }. */
export async function drawCard(ctx, card, deck) {
  ctx.imageSmoothingEnabled = false;
  measureFace();
  await drawWindow(ctx, card, deck);
  await (CARDS[card.kind] ?? CARDS.cover)(ctx, card, deck);
}

/** The card's words, as its aria-label says them: all the words drawn on it (SPEC §11, the
 *  8.11 addendum), the period in its top corner and the demo tag included. */
export function cardWords(card, deck) {
  const corner = card.kind !== 'cover' && card.kind !== 'end' ? ` ${deck.period.long}.` : '';
  return `${card.say}${corner}${deck.demo ? ' demo data.' : ''}`;
}
