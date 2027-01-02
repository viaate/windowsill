/**
 * windowsill · pages/cards-draw.js
 * Draws the window cards (cards.html) on 1x canvases, 1 art pixel = 1 canvas pixel, through the
 * kit's canvas.js (its pixel letters, 9-slice boxes, sprites and PNG saving):
 *   on the page   paintCanvas(): shown at --px with image-rendering: pixelated, painted again
 *                 when the art pixel changes or the fonts arrive
 *   save png      x6, nearest neighbour: a 125 x 175 card is 750 x 1050 px (300 dpi)
 * Only the cards' own drawing is here: the front, the field-notes back, the face-down side, the
 * seed packet, the binder thumbs. Their own art (frames, trays, the packet) is in
 * assets/img/px/cards/, made by drafts/cards/final/art/make_card_art.py from the kit's tokens.
 * Every word drawn here is also said in text: the card button's aria-label (cards-data.js
 * cardLabel), the packet's label (SPEC §8.11, as amended for window cards).
 */
import {
  color, loadSprite, loadPhoto, nineSlice, FONT, fontsReady, textWidth, drawText, wrap, fitLines,
  shorten, paintCanvas, glyph,
} from '../canvas.js';
import { pixelSilhouette } from '../ui.js';
import { SLICES, TAG_SHAPES } from '../../img/px/sprites.js';
import { CARD_SPRITES, CARD_SLICES, CARD_SHAPES } from '../../img/px/cards/sprites.js';
import { SPOTS, isNight } from './cards-data.js';

export const CARD_W = 125;
export const CARD_H = 175;
/** The art window: the bird's photo, cropped to the bird. (69 tall, so the tray sits low
 *  enough that a tag's string, looped over its top edge, keeps clear of the name's tails.) */
export const ART_W = 101;
export const ART_H = 69;
export const PACK_W = 131;
export const PACK_H = 150;

const OWN = new URL('../../img/px/cards/', import.meta.url);

function rgb(hex) {
  const h = String(hex).replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}

/* ---- the sprites a card uses ------------------------------------------------------------------ */
const KIT_SPRITES = ['tray', 'tooltip', 'knot', 'sparkle', 'heart', 'moon', 'meter', 'lakeside',
  'gem-common', 'gem-uncommon', 'gem-rare', 'gem-legendary', 'gem-secret'];

let ready = null;
/** Every sprite the cards use, loaded once: { name: image }. Rejects when one does not load
 *  (the page then says it did not load: a card with holes in it is never shown). */
export function cardsReady() {
  ready ??= (async () => {
    const own = async (n) => {
      const im = await loadPhoto(new URL(`${n}.png`, OWN).href);
      if (!im) throw new Error(`cards: the card art did not load (${n})`);
      return [n, im];
    };
    const [a, b] = await Promise.all([
      Promise.all(KIT_SPRITES.map((n) => loadSprite(n).then((im) => [n, im]))),
      Promise.all(Object.keys(CARD_SPRITES).map(own)),
      fontsReady(),
    ]);
    return Object.fromEntries([...a, ...b]);
  })();
  ready.catch(() => { ready = null; });      // a later try (the page read again) loads them anew
  return ready;
}

/** The kit fonts' letters for this text (a regular's name may use any), before it is drawn. */
async function fontsFor(text) {
  if (!document.fonts?.load || !text) return;
  await Promise.all([FONT.jersey, FONT.pix].map((f) => document.fonts.load(`${f.size}px "${f.family}"`, text))).catch(() => {});
}
const cardText = (card) => [card.name, card.regular?.name, card.sci, card.tip].filter(Boolean).join(' ');

/* ---- small text helpers ------------------------------------------------------------------- */
/** A scientific name that fits, in its real case: whole, else 'L. villosus', else 'Dryophytes sp.'. */
function fitSci(sci, max, font = FONT.pix) {
  const t = String(sci || '').replace(/\s+/g, ' ').trim();
  if (!t || textWidth(t, font) <= max) return t;
  const [genus, ...rest] = t.split('/')[0].trim().split(' ');
  const tries = [];
  if (t.includes('/')) tries.push(`${genus} sp.`);
  else if (rest.length) tries.push(`${genus[0]}. ${rest.join(' ')}`);
  tries.push(`${genus} sp.`, genus);
  return tries.find((s) => textWidth(s, font) <= max) || shorten(genus, max, font);
}

/** Does a paragraph end in a line of one word ('nearby.' alone)? */
const loneLast = (lines) => lines.length > 1 && !lines[lines.length - 1].includes(' ');

/** A paragraph in at most n lines, each at most max wide, breaking where wrap() may (at a
 *  space, or after a hyphen): never a last line of one word where any layout avoids it, then
 *  as few lines as will do, then the evenest (the last line may be short), so no word is left
 *  alone at the end and no line is a stub between two full ones. The lines always spell the
 *  whole text; null when it needs more than n lines. */
function evenLines(text, max, n, font = FONT.pix) {
  const pieces = [];                          // [piece, follows a hyphen]
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    let from = 0;
    for (let i = 1; i < word.length - 1; i++) {
      if (word[i] === '-' && /[a-z]/i.test(word[i - 1]) && /[a-z]/i.test(word[i + 1])) {
        pieces.push([word.slice(from, i + 1), from > 0]);
        from = i + 1;
      }
    }
    pieces.push([word.slice(from), from > 0]);
  }
  const P = pieces.length;
  if (!P) return [];
  const span = new Map();                     // 'i,j' -> [the line of pieces i..j-1, its width]
  const line = (i, j) => {
    const key = `${i},${j}`;
    if (!span.has(key)) {
      const s = pieces.slice(i, j).map(([p, glued], k) => (k && !glued ? ' ' : '') + p).join('');
      span.set(key, [s, textWidth(s, font)]);
    }
    return span.get(key);
  };
  const memo = new Map();
  const best = (i, left) => {                 // pieces i.. in at most `left` lines: [cost, lines]
    const key = `${i},${left}`;
    if (memo.has(key)) return memo.get(key);
    let found = null;
    for (let j = i + 1; j <= P && left > 0; j++) {
      const [s, w] = line(i, j);
      if (w > max) break;
      let cost = 1e6;                           // a line
      let rest = [];
      if (j === P) {
        if (i > 0 && !s.includes(' ')) cost += 1e9;          // one word alone at the end
      } else {
        const after = best(j, left - 1);
        if (!after) continue;
        cost += (max - w) ** 2 + (pieces[j][1] ? 400 : 0) + after[0];
        rest = after[1];
      }
      if (!found || cost < found[0]) found = [cost, [s, ...rest]];
    }
    memo.set(key, found);
    return found;
  };
  const got = best(0, n);
  return got ? got[1] : null;
}

/** A tip in at most n lines: the whole tip, else its first whole sentences, else the first
 *  sentence up to a comma or semicolon. Three dots only as the last resort. */
function tipLines(tip, n, max, font = FONT.pix) {
  const clean = String(tip || '').replace(/\s+/g, ' ').trim();
  if (!clean || n < 1) return [];
  const fits = (t) => evenLines(t, max, n, font);
  let lines = fits(clean);
  if (lines) return lines;
  const sentences = (clean.match(/[^.!?]+(?:[.!?]+["')’]*|$)/g) || [clean]).map((s) => s.trim()).filter(Boolean);
  for (let k = sentences.length - 1; k >= 1; k--) {
    lines = fits(sentences.slice(0, k).join(' '));
    if (lines) return lines;
  }
  const first = sentences[0];
  const cuts = [...first.matchAll(/[,;:]/g)].map((m) => m.index).reverse();
  for (const i of cuts) {
    lines = fits(`${first.slice(0, i)}.`);
    if (lines) return lines;
  }
  const words = first.split(' ');
  for (let k = words.length - 1; k >= 1; k--) {
    lines = fits(`${words.slice(0, k).join(' ').replace(/[,;:.]+$/, '')}...`);
    if (lines) return lines;
  }
  return [];
}

/* ---- the pixel photo: cropped to the bird, one photo pixel per art pixel ------------------ */
const birdCache = new Map();

/** Where the bird is in the photo: the pixels that differ from the background of their row
 *  (read off the left and right edges, so perches that cross the whole photo don't count).
 *  Its box in photo pixels and the pixels themselves on a 96 x 96 grid. A photo where nothing
 *  stands out gets its middle 70 %. */
function findBird(img) {
  const key = img.src;
  if (birdCache.has(key)) return birdCache.get(key);
  const N = 96;
  const c = document.createElement('canvas');
  c.width = N;
  c.height = N;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, N, N);
  const d = g.getImageData(0, 0, N, N).data;
  const px = (x, y, k) => d[(y * N + x) * 4 + k];
  const cells = [];
  for (let y = 0; y < N; y++) {
    const L = [0, 1, 2].map((k) => (px(0, y, k) + px(1, y, k) + px(2, y, k)) / 3);
    const R = [0, 1, 2].map((k) => (px(N - 1, y, k) + px(N - 2, y, k) + px(N - 3, y, k)) / 3);
    for (let x = 3; x < N - 3; x++) {
      const t = x / (N - 1);
      let diff = 0;
      for (let k = 0; k < 3; k++) diff = Math.max(diff, Math.abs(px(x, y, k) - (L[k] * (1 - t) + R[k] * t)));
      if (diff > 42) cells.push([x, y]);
    }
  }
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;
  const kx = iw / N;
  const ky = ih / N;
  let box;
  if (cells.length < 40) {
    box = { x: iw * 0.15, y: ih * 0.15, w: iw * 0.7, h: ih * 0.7 };
  } else {
    const xs = cells.map((p) => p[0]).sort((a, b) => a - b);
    const ys = cells.map((p) => p[1]).sort((a, b) => a - b);
    const q = (arr, p) => arr[Math.min(arr.length - 1, Math.max(0, Math.round(p * (arr.length - 1))))];
    const x0 = q(xs, 0.02);
    const x1 = q(xs, 0.98) + 1;
    const y0 = q(ys, 0.02);
    const y1 = q(ys, 0.995) + 1;                 // nearly everything at the bottom: feet and perch
    box = { x: x0 * kx, y: y0 * ky, w: (x1 - x0) * kx, h: (y1 - y0) * ky };
  }
  const found = { box, cells: cells.length >= 40 ? cells : [], kx, ky };
  birdCache.set(key, found);
  return found;
}

/**
 * The crop (in photo pixels) for a w x h window. The bird's whole box stays in the window, so
 * feet are never cut. `clear` = the parts of the window a tag covers ([{x0, y0, x1, y1}]): the
 * bird is moved away from them, and the photo zoomed out step by step until no bird pixel is
 * under a tag.
 */
function cropFor(img, w, h, clear = []) {
  const f = findBird(img);
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;
  const b = f.box;
  const air = 0.07;
  const P = {
    x0: Math.max(0, b.x - b.w * air), x1: Math.min(iw, b.x + b.w * (1 + air)),
    y0: Math.max(0, b.y - b.h * air), y1: Math.min(ih, b.y + b.h * (1 + air)),
  };
  const sMin = Math.max(w / iw, h / ih);                               // the whole photo
  const sFill = Math.max(sMin, Math.min(w / (P.x1 - P.x0), h / (P.y1 - P.y0)));
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const place = (s, right, down) => {
    const cw = w / s;
    const ch = h / s;
    const xl = Math.max(0, P.x1 - cw);
    const xh = Math.min(iw - cw, P.x0);
    const yl = Math.max(0, P.y1 - ch);
    const yh = Math.min(ih - ch, P.y0);
    const mid = (a, c, size) => (a + c) / 2 - size / 2;
    const sx = xl <= xh ? (right ? xl : clamp(mid(P.x0, P.x1, cw), xl, xh)) : clamp(mid(P.x0, P.x1, cw), 0, iw - cw);
    const sy = yl <= yh ? (down ? yl : clamp(mid(P.y0, P.y1, ch), yl, yh)) : clamp(P.y1 - ch, 0, ih - ch);
    return { sx, sy, sw: cw, sh: ch };
  };
  if (!clear.length || !f.cells.length) return { ...place(sFill, false, false), under: 0, zoom: 0 };
  const under = (c) => {
    let n = 0;
    for (const [cx, cy] of f.cells) {
      const wx = (((cx + 0.5) * f.kx - c.sx) / c.sw) * w;
      const wy = (((cy + 0.5) * f.ky - c.sy) / c.sh) * h;
      if (clear.some((r) => wx >= r.x0 && wx < r.x1 && wy >= r.y0 && wy < r.y1)) n++;
    }
    return n;
  };
  const ok = Math.max(2, Math.round(f.cells.length * 0.004));
  let best = null;
  for (let k = 0; k <= 16; k++) {
    const s = Math.max(sMin, sFill * (1 - 0.04 * k));
    for (const [right, down] of [[false, false], [true, false], [false, true], [true, true]]) {
      const c = place(s, right, down);
      const n = under(c);
      if (n <= ok) return { ...c, under: 0, zoom: k };
      if (!best || n < best.n) best = { n, c, k };
    }
    if (s === sMin) break;
  }
  return { ...best.c, under: best.n / f.cells.length, zoom: best.k };
}

/** Halve the photo in steps, so the small result averages its pixels (the kit's drawCover idea). */
function drawPhoto(ctx, img, crop, dx, dy, w, h) {
  let { sx, sy, sw, sh } = crop;
  let source = img;
  while (sw > w * 2 && sh > h * 2) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(sw / 2));
    c.height = Math.max(1, Math.ceil(sh / 2));
    const cx = c.getContext('2d');
    cx.imageSmoothingEnabled = true;
    cx.imageSmoothingQuality = 'high';
    cx.drawImage(source, sx, sy, sw, sh, 0, 0, c.width, c.height);
    source = c;
    sx = 0;
    sy = 0;
    sw = c.width;
    sh = c.height;
  }
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, sx, sy, sw, sh, dx, dy, w, h);
  ctx.restore();
}

/** The kit's pixel silhouette of a shape (ui.js draws the mask) as an image, `size` ap square. */
const silCache = new Map();
function silhouette(shape, size, tint = '--sil') {
  const key = `${shape}|${size}|${tint}`;
  if (!silCache.has(key)) {
    silCache.set(key, new Promise((done) => {
      const img = pixelSilhouette(shape || 'songbird', { size, color: tint });
      const check = () => {
        if (img.naturalWidth === size) done(img);
      };
      img.addEventListener('load', check);
      check();
      setTimeout(() => done(img.naturalWidth === size ? img : null), 5000);
    }));
  }
  return silCache.get(key);
}

/* ---- small parts ---------------------------------------------------------------------------- */
/* Two tags: the card's own (17 ap, Jersey, hangs on the photo) and the kit's (13 ap, the small
   face, lies on the back's notes). Both are tinted like ui.js nameTag: the fill in any colour,
   the underside at 70 %, the outline ink-deep. */
const TAGS = {
  big: { rows: () => CARD_SHAPES['card-tag'].rows, slice: CARD_SLICES['card-tag-teal'], h: 17, left: 9, right: 4, top: 3, font: () => FONT.jersey },
  small: { rows: () => TAG_SHAPES.tag.rows, slice: TAG_SHAPES.tag.slice, h: 13, left: 8, right: 3, top: 2, font: () => FONT.pix },
};
const tagCache = new Map();
function tagSprite(hex, kind) {
  const key = `${kind}|${hex}`;
  if (!tagCache.has(key)) {
    const rows = TAGS[kind].rows();
    const c = document.createElement('canvas');
    c.width = rows[0].length;
    c.height = rows.length;
    const g = c.getContext('2d');
    const f = rgb(hex);
    const paint = { F: `rgb(${f.join(',')})`, S: `rgb(${f.map((v) => Math.round(v * 0.7)).join(',')})`, d: color('ink-deep') };
    rows.forEach((row, y) => [...row].forEach((ch, x) => {
      if (!paint[ch]) return;
      g.fillStyle = paint[ch];
      g.fillRect(x, y, 1, 1);
    }));
    tagCache.set(key, c);
  }
  return tagCache.get(key);
}

function luminance(hex) {
  return rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
}
function darkTextOn(hex) {
  const L = luminance(hex);
  const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  return ratio(L, luminance(color('ink-deep'))) > ratio(L, luminance(color('cream')));
}

const TAG_H = TAGS.big.h;
const tagWidth = (text, kind = 'big') => TAGS[kind].left + textWidth(text, TAGS[kind].font()) + TAGS[kind].right;

/** A tag. With edgeY its string loops over the edge at that y and the tag hangs below it. */
function drawTag(ctx, text, x, y, { color: tint, edgeY, kind = 'big' } = {}) {
  const T = TAGS[kind];
  const hex = /^#[0-9a-f]{6}$/i.test(tint || '') ? tint : color('teal');
  const w = tagWidth(text, kind);
  nineSlice(ctx, tagSprite(hex, kind), T.slice, x, y, w, T.h);
  drawText(ctx, text, x + T.left, y + T.top, { font: T.font(), color: darkTextOn(hex) ? color('ink-deep') : color('cream') });
  if (edgeY != null) {
    ctx.fillStyle = color('ink-deep');
    const hx = x + 4;
    ctx.fillRect(hx, edgeY - 2, 1, y + 8 - (edgeY - 2));         // left leg down into the hole
    ctx.fillRect(hx + 1, edgeY - 3, 3, 1);                        // over the top
    ctx.fillRect(hx + 4, edgeY - 2, 1, 2);                        // right leg, stops at the edge
  }
  return w;
}

const RING = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
const rimCache = new Map();
/** A sprite with a 1 ap rim in `tint` round it (so ink-outlined sprites read on the dark card). */
function rimmed(im, tint) {
  const key = `${im.src || im.width}|${im.width}x${im.height}|${tint}`;
  if (!rimCache.has(key)) {
    const w = im.width + 2;
    const h = im.height + 2;
    const flat = document.createElement('canvas');
    flat.width = w;
    flat.height = h;
    const f = flat.getContext('2d');
    f.drawImage(im, 1, 1);
    f.globalCompositeOperation = 'source-in';
    f.fillStyle = tint;
    f.fillRect(0, 0, w, h);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    for (const [dx, dy] of RING) g.drawImage(flat, dx, dy);
    g.drawImage(im, 1, 1);
    rimCache.set(key, c);
  }
  return rimCache.get(key);
}

/** Draw a sprite; on the dark (secret) card it gets a cream rim. */
function put(ctx, im, x, y, pal) {
  if (pal?.rim) ctx.drawImage(rimmed(im, pal.rim), x - 1, y - 1);
  else ctx.drawImage(im, x, y);
}

const HANDS = (() => {
  // hour hand pixels for each hour (3 ap long), worked out once on the pixel grid
  const out = [];
  for (let h = 0; h < 12; h++) {
    const a = (h / 12) * Math.PI * 2;
    const seen = new Set();
    const pts = [];
    for (const r of [1, 2, 3]) {
      const p = [Math.round(Math.sin(a) * r), Math.round(-Math.cos(a) * r)];
      const k = p.join(',');
      if (!seen.has(k) && k !== '0,0') {
        seen.add(k);
        pts.push(p);
      }
    }
    out.push(pts);
  }
  return out;
})();

const ICON = 13;            // the readout column: sprites up to 13 ap wide

/** The hour's sprite: by day the clock with its hand on the hour, at night the kit moon. */
function hourSprite(S, hour) {
  const c = document.createElement('canvas');
  c.width = ICON;
  c.height = ICON;
  const g = c.getContext('2d');
  if (isNight(hour)) {
    g.drawImage(S.moon, 1, 1, ICON, ICON, 0, 0, ICON, ICON);    // the moon's own 13 x 13 inside its 16 x 16
    return c;
  }
  g.drawImage(S.clock, 0, 0);
  const cx = 6;
  const cy = 6;
  g.fillStyle = color('ink-soft');
  for (const r of [1, 2, 3, 4]) g.fillRect(cx, cy - r, 1, 1);     // minute hand on the 12
  g.fillStyle = color('ink-deep');
  for (const [dx, dy] of HANDS[hour % 12]) g.fillRect(cx + dx, cy + dy, 1, 1);
  g.fillRect(cx, cy, 1, 1);
  return c;
}

function dots(ctx, x0, x1, y, fill) {
  ctx.fillStyle = fill;
  for (let x = x0; x <= x1; x += 2) ctx.fillRect(x, y, 1, 1);
}

/* ---- the front ------------------------------------------------------------------------------ */
/** Layout of the front, in art pixels (one place to change it). */
const L = {
  frame: 6,                     // outline + 4 ap band + inner line
  x: 10,                        // the content column
  w: 105,
  wide: 109,                    // a very long name may use the side padding
  nameCap: 23,                  // capital top of the name's last line: it sits on the tray
  linePitch: 13,
  trayX: 9,
  trayY: 41,                    // its top edge: a tag's string loops over it (rows 38-40), one
                                // clear row under the lowest tail of the name (row 36)
  trayW: 107,
  trayH: ART_H + 8,
  artX: 12,
  artY: 45,
  tierY: 122,                   // tops of the three rows under the tray
  hourY: 136,
  perchY: 151,
  textX: 26,                    // readout words start here (sprite + 3 ap of clear card)
};

/** How a name sits in the name band: { lines, font, x, max }. Never cuts or drops a word.
 *  Every name in species.json fits the big face in one or two lines (a few set their hyphens
 *  tight or use the side padding); anything longer takes the small face. A break at a space
 *  ('golden-crowned / kinglet') comes before a break after a hyphen ('golden- / crowned
 *  kinglet'), and the column before the side padding ('orange-crowned / warbler', 'northern
 *  rough- / winged swallow'), which runs out to the frame's corner pieces (drawFront seats
 *  such a name lower on the rare and legendary cards). */
export function nameLayout(name) {
  const wideX = Math.floor((CARD_W - L.wide) / 2);
  const column = [{ font: FONT.jersey, x: L.x, max: L.w }, { font: FONT.jerseyTight, x: L.x, max: L.w }];
  const wide = [{ font: FONT.jersey, x: wideX, max: L.wide }, { font: FONT.jerseyTight, x: wideX, max: L.wide }];
  for (const [tries, atSpace] of [[column, true], [column, false], [wide, true], [wide, false]]) {
    for (const t of tries) {
      const lines = fitLines(name, t.max, t.font);
      if (!lines.every((l) => textWidth(l, t.font) <= t.max)) continue;
      if (atSpace && lines.length > 1 && lines[0].endsWith('-')) continue;
      return { lines, ...t };
    }
  }
  return { lines: wrap(name, L.w, FONT.pix), font: FONT.pix, x: L.x, max: L.w };
}

/** One line of a name, as drawText draws it. Set tight (FONT.jerseyTight), a hyphen stands 1 px
 *  closer on each side and would meet the letters ('golden-crowned' read as one long word): it is
 *  drawn 2 px shorter instead, a clear pixel each side, and the line keeps its measured width. */
function drawNameLine(ctx, text, x, capTop, opts) {
  if (opts.font !== FONT.jerseyTight || !text.includes('-')) return drawText(ctx, text, x, capTop, opts);
  const font = FONT.jersey;
  const dash = glyph(font, '-');
  const rows = dash.bits ? dash.bits.length / dash.w : 0;
  const up = (rows - font.cap) / 2;                       // the letters' rows above the capitals
  const paint = (fill, list) => {
    ctx.fillStyle = fill;
    for (const [px, py] of list) ctx.fillRect(px, py, 1, 1);
  };
  let pen = 0;
  let start = 0;
  let run = '';
  const flush = () => {
    if (run) drawText(ctx, run, x + start, capTop, { ...opts, font });
    run = '';
  };
  for (const ch of text) {
    if (ch !== '-') {
      run += ch;
      pen += glyph(font, ch).adv;
      continue;
    }
    flush();
    if (pen > 0) pen -= 1;
    const bar = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 1; c < dash.w - 1; c++) if (dash.bits[r * dash.w + c]) bar.push([x + pen + dash.lsb + c, capTop - up + r]);
    }
    if (opts.outline) {
      const ring = [];
      for (const [px, py] of bar) {
        for (let dy = -1; dy <= (opts.drop ? 2 : 1); dy++) for (let dx = -1; dx <= 1; dx++) ring.push([px + dx, py + dy]);
      }
      paint(color('ink-deep'), ring);
    }
    paint(opts.color || color(opts.outline ? 'cream-hi' : 'ink'), bar);
    pen += dash.adv - 1;
    start = pen;
  }
  flush();
}

/**
 * The tags that hang on the photo: a regular's name tag, and a short '1st' for a first edition
 * (both when it is both). There are a few places they can hang; drawFront picks the one that
 * covers the least of the bird. [{ tags: [{ text, color, x, y, w, edgeY }], clear }], the usual
 * place first. clear = the parts of the art window the tags cover.
 */
function tagLayouts(card) {
  const items = [];
  if (card.regular) {
    const max = L.trayW - 4;                     // the kit's corner tag: its box less 4 ap ('Butterscotch' whole)
    const text = shorten(card.regular.name, max - TAGS.big.left - TAGS.big.right);
    items.push({ text, color: card.regular.color, w: tagWidth(text) });
  }
  if (card.firstEdition) items.push({ text: '1st', color: null, w: tagWidth('1st') });
  if (!items.length) return [{ tags: [], clear: [] }];
  const left = L.trayX - 2;
  const right = L.trayX + L.trayW + 2;                           // the first column a tag may not use
  const y = L.trayY + 2;
  const y2 = y + TAG_H + 1;
  const at = (it, x, yy) => ({ ...it, x, y: yy, edgeY: yy === y ? L.trayY : yy });
  const [a, b] = items;
  const rows = [];
  if (!b) rows.push([at(a, left, y)], [at(a, right - a.w, y)]);
  else {
    const beside = a.w + 2 + b.w <= right - left;
    if (beside) rows.push([at(a, left, y), at(b, left + a.w + 2, y)]);
    if (beside) rows.push([at(a, left, y), at(b, right - b.w, y)]);          // one in each top corner
    if (beside) rows.push([at(a, right - b.w - 2 - a.w, y), at(b, right - b.w, y)]);
    rows.push([at(a, left, y), at(b, left, y2)], [at(a, right - a.w, y), at(b, right - b.w, y2)]);
  }
  return rows.map((tags) => ({
    tags,
    clear: tags.map((t) => ({
      x0: t.x - L.artX - 2, y0: Math.max(0, t.y - L.artY - 2), x1: t.x + t.w - L.artX + 2, y1: t.y + TAG_H - L.artY + 2,
    })),
  }));
}

function palette(tier) {
  if (tier === 'secret') {
    return { text: color('cream'), soft: color('tan'), rule: color('ink-soft'), tier: color('cream-hi'), rim: color('cream') };
  }
  return { text: color('ink'), soft: color('ink-soft'), rule: color('tan-dk'), tier: color(`r-${tier}`), rim: null };
}

/** Recolour the card's body pixels inside a box, row by row (the legendary name plaque is the
 *  card itself turned gold, so the corner caps and the frame stay on top of it). The canvas is
 *  read once for the whole box. rowColours(r) -> [from, to] for row r of the box. */
function tint(ctx, x, y, w, h, rowColours) {
  const img = ctx.getImageData(x, y, w, h);
  const d = img.data;
  for (let r = 0; r < h; r++) {
    const [fr, fg, fb] = rgb(rowColours(r)[0]);
    const [tr, tg, tb] = rgb(rowColours(r)[1]);
    for (let i = r * w * 4; i < (r + 1) * w * 4; i += 4) {
      if (d[i] === fr && d[i + 1] === fg && d[i + 2] === fb && d[i + 3] === 255) {
        d[i] = tr;
        d[i + 1] = tg;
        d[i + 2] = tb;
      }
    }
  }
  ctx.putImageData(img, x, y);
}

/** What sits on the frame between the corners: gold clasps (legendary), glints (secret). */
const GLINTS = [[38, 0], [84, 0], [0, 52], [0, 118], [120, 34], [120, 100], [30, 170], [90, 170]];
function edgeOrnaments(ctx, S, tier) {
  if (tier === 'legendary') {
    const h = S['clasp-legendary'];
    const v = S['clasp-legendary-v'];
    const cx = Math.floor((CARD_W - h.width) / 2);
    const cy = Math.floor((CARD_H - v.height) / 2);
    ctx.drawImage(h, cx, 0);
    ctx.drawImage(h, cx, CARD_H - h.height);
    ctx.drawImage(v, 0, cy);
    ctx.drawImage(v, CARD_W - v.width, cy);
  } else if (tier === 'secret') {
    for (const [x, y] of GLINTS) ctx.drawImage(S.sparkle, x, y);
  }
}

/** The front of a card on ctx at (0, 0), 1 art px = 1 canvas px. */
export async function drawFront(ctx, card, { photo } = {}) {
  const S = await cardsReady();
  const t = card.tier;
  const pal = palette(t);
  ctx.clearRect(0, 0, CARD_W, CARD_H);
  ctx.imageSmoothingEnabled = false;
  nineSlice(ctx, S[`card-frame-${t}`], CARD_SLICES[`card-frame-${t}`], 0, 0, CARD_W, CARD_H);
  edgeOrnaments(ctx, S, t);

  // the name: the card's title, seated on the tray
  const name = nameLayout(card.name);
  const pitch = name.font === FONT.pix ? 10 : L.linePitch;
  let capTop = L.nameCap - (name.lines.length - 1) * pitch + (name.font === FONT.pix ? 3 : 0);
  if (t === 'legendary') {
    // the whole name band is a gold plaque, the name centred on it
    const top = L.frame;
    const bottom = L.trayY - 2;                                  // the plaque's ink line
    // gold down to the plaque's lit edge (r-legendary) and its ink line
    const rows = bottom - top + 1;
    const [cream, gold, edge, ink] = ['cream', 'amber', 'r-legendary', 'ink-deep'].map(color);
    tint(ctx, L.frame, top, CARD_W - 2 * L.frame, rows,
      (r) => [cream, r < rows - 2 ? gold : r === rows - 2 ? edge : ink]);
    const block = (name.lines.length - 1) * pitch + name.font.cap;
    // in the middle; a half row goes below, so a first line keeps clear of the corner caps
    // (its tails still keep a clear row over the plaque's lit edge)
    capTop = top + Math.ceil((bottom - 1 - top - block) / 2);
  } else if (name.lines.length === 1 && name.font !== FONT.pix) {
    // a one-line name leaves the top of the band free: a dotted rule (the kit's sparkle on it
    // from uncommon up)
    const ry = 14;
    dots(ctx, L.x, L.x + L.w - 1, ry, pal.rule);
    if (t !== 'common') {
      const sx = Math.floor((CARD_W - 5) / 2);
      ctx.fillStyle = color(t === 'secret' ? 'ink-deep' : 'cream');
      ctx.fillRect(sx - 2, ry, 9, 1);
      ctx.drawImage(S.sparkle, sx, ry - 2);
    }
  }
  // two lines out in the side padding ('orange-crowned / warbler') would meet the corner pieces
  // of the rare and legendary frames: they sit 1 and 2 ap lower there, where the last line has
  // no tails that need the rows under it (the tags' strings, the plaque's lit edge)
  const lower = { rare: 1, legendary: 2 }[t];
  if (lower && name.x < L.x && name.lines.length > 1 && !/[gjpqy,;]/.test(name.lines[name.lines.length - 1])) capTop += lower;
  const big = name.font !== FONT.pix;
  name.lines.forEach((ln, i) => drawNameLine(ctx, ln, name.x, capTop + i * pitch, big
    ? { font: name.font, outline: true, drop: t !== 'legendary' }
    : { font: name.font, color: t === 'secret' ? color('cream-hi') : color('ink-deep') }));

  // the photo in its tray
  const tray = t === 'rare' || t === 'legendary' ? S[`card-tray-${t}`] : S.tray;
  nineSlice(ctx, tray, SLICES.tray, L.trayX, L.trayY, L.trayW, L.trayH);
  const ax = L.artX;
  const ay = L.artY;
  ctx.fillStyle = color('ink-deep');
  ctx.fillRect(ax, ay - 1, ART_W, 1);
  ctx.fillRect(ax, ay + ART_H, ART_W, 1);
  ctx.fillRect(ax - 1, ay, 1, ART_H);
  ctx.fillRect(ax + ART_W, ay, 1, ART_H);
  // the tags hang where they cover the least of the bird (the usual place wins a tie)
  const layouts = tagLayouts(card);
  let tags = layouts[0].tags;
  if (photo) {
    let best = null;
    layouts.forEach((lay, i) => {
      const crop = cropFor(photo, ART_W, ART_H, lay.clear);
      const score = Math.round(crop.under * 1000) * 100 + crop.zoom * 10 + i;
      if (!best || score < best.score) best = { score, crop, lay };
    });
    tags = best.lay.tags;
    drawPhoto(ctx, photo, best.crop, ax, ay, ART_W, ART_H);
  } else {
    // no photo: the kind's silhouette on the tray, like a slot that has no picture yet
    ctx.fillStyle = color('tan');
    ctx.fillRect(ax, ay, ART_W, ART_H);
    const size = 56;
    const sil = await silhouette(card.shape, size, '--tan-dk');
    if (sil) ctx.drawImage(sil, ax + Math.floor((ART_W - size) / 2) + (tags.length ? 12 : 0), ay + Math.floor((ART_H - size) / 2) + (tags.length ? 6 : 0));
  }
  ctx.fillStyle = color('ink-deep');
  for (const [px, py] of [[ax, ay], [ax + ART_W - 1, ay], [ax, ay + ART_H - 1], [ax + ART_W - 1, ay + ART_H - 1]]) ctx.fillRect(px, py, 1, 1);

  // each tier adds one thing to the tray: sparkles (uncommon), a blue rim (rare, in its
  // sprite), a gold rim and studs all round (legendary). A sparkle or stud a tag or its string
  // would touch is left off (the tag hangs there instead).
  const taken = tags.flatMap((g) => [[g.x, g.y, g.x + g.w - 1, g.y + TAG_H - 1], [g.x + 4, g.edgeY - 3, g.x + 8, g.y + 8]]);
  const free = (x, y, s = 5) => !taken.some(([x0, y0, x1, y1]) => x <= x1 + 1 && x + s - 1 >= x0 - 1 && y <= y1 + 1 && y + s - 1 >= y0 - 1);
  const deco = (im, x, y) => { if (free(x, y)) ctx.drawImage(im, x, y); };
  const corners = [[L.trayX - 1, L.trayY - 1], [L.trayX + L.trayW - 4, L.trayY - 1],
    [L.trayX - 1, L.trayY + L.trayH - 4], [L.trayX + L.trayW - 4, L.trayY + L.trayH - 4]];
  if (t === 'uncommon') for (const [x, y] of corners) deco(S.sparkle, x, y);
  if (t === 'legendary') {
    const stud = S['stud-legendary'];
    for (const [x, y] of corners) deco(stud, x, y);
    for (const fx of [0.25, 0.5, 0.75]) {
      const x = L.trayX + Math.round((L.trayW - 5) * fx);
      deco(stud, x, L.trayY - 2);
      deco(stud, x, L.trayY + L.trayH - 3);
    }
    for (const fy of [1 / 3, 2 / 3]) {
      const y = L.trayY + Math.round((L.trayH - 5) * fy);
      deco(stud, L.trayX - 2, y);
      deco(stud, L.trayX + L.trayW - 3, y);
    }
  }

  // visits: the kit heart + the count, on the tray's bottom-right corner
  const count = String(card.visits);
  const cw = textWidth(count);
  const right = L.trayX + L.trayW - 2;
  const countTop = L.trayY + L.trayH - 7;
  drawText(ctx, count, right - cw, countTop, { outline: true });
  ctx.drawImage(S.heart, right - cw - 2 - S.heart.width, countTop + 2);

  // tags hang off the tray's top edge
  for (const tag of tags) drawTag(ctx, tag.text, tag.x, tag.y, tag);

  // rarity: the kit gem + the tier word in the tier colour
  put(ctx, S[`gem-${t}`], L.x, L.tierY, pal);
  drawText(ctx, t, L.x + 15, L.tierY + 1, { color: pal.tier });

  // two plain readouts (the hour of the visit, the perch), and the date on the right
  const rightEdge = L.x + L.w;
  put(ctx, hourSprite(S, card.hour), L.x, L.hourY, pal);
  const hourW = drawText(ctx, card.hourLabel, L.textX, L.hourY + 2, { color: pal.text });
  if (card.spot && SPOTS[card.spot]) {
    put(ctx, S[`spot-${card.spot}`], L.x, L.perchY, pal);
    const word = SPOTS[card.spot].word;
    const perchW = drawText(ctx, word, L.textX, L.perchY + 2, { color: pal.text });
    // the date stamp: day over year, right-aligned (it never meets the readouts)
    const dw = textWidth(card.dayLabel);
    const yw = textWidth(card.yearLabel);
    if (L.textX + hourW + 4 <= rightEdge - dw) drawText(ctx, card.dayLabel, rightEdge - dw, L.hourY + 2, { color: pal.text });
    if (L.textX + perchW + 4 <= rightEdge - yw) drawText(ctx, card.yearLabel, rightEdge - yw, L.perchY + 2, { color: pal.text });
  } else {
    // no perch in the data: the date takes the third row
    drawText(ctx, card.dateLabel, L.x, L.perchY + 2, { color: pal.text });
  }
}

/* ---- the back: field notes ------------------------------------------------------------------- */
const B = {
  x: 11,                        // the notes' text column
  w: 103,
  paperX: 8,
  paperY: 44,
  paperW: 109,
  paperH: 113,
  stripY: 159,                  // the lakeside strip: 10 ap, down to the frame
  stripH: 10,
};

function drawMeter(ctx, S, x, y, w, value, max) {
  const h = 8;
  nineSlice(ctx, S.meter, SLICES.meter, x, y, w, h);
  const n = Math.floor((w - 3) / 3);
  const on = Math.max(1, Math.min(n, Math.round((n * value) / Math.max(1, max))));
  for (let i = 0; i < n; i++) {
    const sx = x + 2 + i * 3;
    if (i < on) {
      ctx.fillStyle = color('green');
      ctx.fillRect(sx, y + 2, 2, 4);
    } else {
      ctx.fillStyle = color('tan-dk');
      ctx.fillRect(sx, y + 4, 2, 2);
    }
  }
}

/** The sky and lakeside strip from the site's footer art, 10 ap tall: the far bank and its
 *  bushes, a band of water, the near grass. Rows are taken from the kit's lakeside sprite. */
function lakeStrip(ctx, S, x, y, w) {
  const im = S.lakeside;
  ctx.fillStyle = color('sky');
  ctx.fillRect(x, y, w, B.stripH);
  const SRC_X = 44;             // a stretch of bank with no posts or cattails
  const SRC_W = 105;
  let dy = y;
  for (const [sy, n] of [[9, 5], [15, 2], [20, 3]]) {
    for (let dx = 0; dx < w; dx += SRC_W) {
      const part = Math.min(SRC_W, w - dx);
      ctx.drawImage(im, SRC_X, sy, part, n, x + dx, dy, part, n);
    }
    dy += n;
  }
}

/** The lines of the back, top to bottom, as the card prints them. */
function backNotes(card) {
  const setLine = card.setNo ? [`no. ${card.setNo} of ${card.setTotal}`, `${card.setNo} of ${card.setTotal}`] : [];
  return {
    setLine,
    dateParts: [card.dayLabel, card.yearLabel],
    time: `${card.weekday} ${card.timeLabel}`.trim(),
    perch: card.spot && SPOTS[card.spot] ? SPOTS[card.spot].full : null,
    visits: String(card.visits),
    hour: card.usualLabel,              // null under 5 visits: no "usually" row, the tip gets the room
    regular: card.regular ? card.regular.name : null,
    first: !!card.firstEdition,
    sci: card.sci,
    tip: card.tip,
  };
}

/**
 * How the notes are spaced. The usual spacing comes first; the tighter one is only used when it
 * lets more of the tip be printed.
 * top: first row under the paper's edge, row: pitch of the rows, a / b: clear rows above and
 * below the name plaque, tip: pitch of the tip's lines. A line of the small face is 9 rows (7 of
 * capitals, 2 of tails), so the tip's lines are always 10 apart: one clear row, and a tail never
 * meets the capital or the tall letter under it (the g of 'gray' on the h of 'flashes').
 */
const BACK_FITS = [
  { top: 3, row: 13, a: 2, b: 2, tip: 10 },       // 4 lines of tip under 4 rows, 5 under 3, 6 under 2
  { top: 2, row: 12, a: 1, b: 1, tip: 10 },       // 7 lines under 2 rows
];
const PLAQUE_H = 13;
const SMALL_ROWS = 9;           // a line of the small face: 7 rows of capitals, 2 of tails
const GEM = 12;

/** Where everything on the notes paper goes for one spacing: the y of each part and the tip's lines. */
function backFlow(N, f) {
  let y = B.paperY + f.top;
  const at = {};
  for (const key of ['time', N.perch ? 'perch' : null, 'visits', N.hour ? 'hour' : null]) {
    if (!key) continue;
    at[key] = y;
    y += f.row;
  }
  y += Math.max(0, 13 - f.row);                                 // the row sprites are 13 ap tall
  at.plaque = y + f.a;
  at.tip = at.plaque + PLAQUE_H + f.b;
  const last = B.paperY + B.paperH - 3 - (SMALL_ROWS - 1);       // the lowest a tip line may start
  const room = at.tip > last ? 0 : Math.floor((last - at.tip) / f.tip) + 1;
  const lines = tipLines(N.tip, room, B.w);
  return { N, f, at, lines, shown: squash(lines.join('')).length };     // letters, however broken
}

/** Do the printed lines start the tip with a whole sentence (or the whole tip)? */
const squash = (s) => String(s || '').replace(/\s+/g, '');
const wholeStart = (lines, tip) => !squash(tip) || (lines.length > 0 && squash(tip).startsWith(squash(lines.join(''))));

/** The spacing that prints the most of the tip (the roomiest one that does, and one that does
 *  without a word alone at its end where there is one). The tip always starts with a whole
 *  sentence: where the "usually" row leaves room for less (a cut at a comma, or three dots),
 *  that row gives way to it, and then the perch row (the front prints the perch; the card's
 *  label still says both). The rows it prints: plan.N. */
function backPlan(N) {
  const best = (notes) => {
    let b = null;
    for (const f of BACK_FITS) {
      const flow = backFlow(notes, f);
      if (!b || flow.shown > b.shown || (flow.shown === b.shown && loneLast(b.lines) && !loneLast(flow.lines))) b = flow;
    }
    return b;
  };
  const plan = best(N);
  if (wholeStart(plan.lines, N.tip)) return plan;
  const roomier = [N.hour && { ...N, hour: null }, N.perch && { ...N, hour: null, perch: null }].filter(Boolean);
  return roomier.map(best).find((p) => wholeStart(p.lines, N.tip)) || plan;
}

/** The back: the cream frame and tan tray, the window and the knot, then the field notes. */
export async function drawBack(ctx, card) {
  const S = await cardsReady();
  const N = backNotes(card);
  const ink = color('ink');
  const deep = color('ink-deep');
  ctx.clearRect(0, 0, CARD_W, CARD_H);
  ctx.imageSmoothingEnabled = false;
  nineSlice(ctx, S['card-back-frame'], CARD_SLICES['card-back-frame'], 0, 0, CARD_W, CARD_H);

  // header: the window, the number in the set, and what this card is. The number's outline keeps
  // a clear row to the frame's line over it and to the tags under it (rows 7-18, then 20-32)
  const win = S['window-small'];
  ctx.drawImage(win, 9, 8);
  const hx = 9 + win.width + 1;               // (the window's own picture ends 2 ap inside its box)
  const hmax = CARD_W - 7 - hx;               // to x = 117: one clear pixel before the frame's line
  const setLine = N.setLine.find((s) => textWidth(s) <= hmax);
  if (setLine) drawText(ctx, setLine, hx, 8, { outline: true });
  // under it: 'field notes', or the same tags as the front, small
  const ty = setLine ? 20 : 13;
  if (N.regular || N.first) {
    const firstW = tagWidth('1st', 'small');
    let tx = hx;
    if (N.regular) {
      const room = hmax - (N.first ? firstW + 2 : 0);
      const text = shorten(N.regular, room - TAGS.small.left - TAGS.small.right, FONT.pix);
      tx += drawTag(ctx, text, tx, ty, { color: card.regular.color, kind: 'small' }) + 2;
    }
    if (N.first) {
      tx += drawTag(ctx, '1st', tx, ty, { kind: 'small' }) + 3;
      if (!N.regular) drawText(ctx, 'edition', tx, ty + 3, { font: FONT.pix, color: deep });
    }
  } else {
    drawText(ctx, 'field notes', hx, ty + 3, { font: FONT.pix, color: deep });
  }

  // the date around the knot, on a dotted rule: "nov 22 (knot) 2026"
  const ky = 34;
  const [dl, dr] = N.dateParts;
  const wl = textWidth(dl, FONT.pix);
  const wr = textWidth(dr, FONT.pix);
  const group = wl + 4 + S.knot.width + 4 + wr;
  const kx = Math.floor((CARD_W - S.knot.width) / 2);            // the knot stays in the middle
  const gx = kx - 4 - wl;
  dots(ctx, 11, gx - 4, ky + 4, color('tan-dk'));
  drawText(ctx, dl, gx, ky + 1, { font: FONT.pix, color: deep });
  ctx.drawImage(S.knot, kx, ky);
  drawText(ctx, dr, kx + S.knot.width + 4, ky + 1, { font: FONT.pix, color: deep });
  dots(ctx, gx + group + 3 + ((gx + group + 3 - 11) % 2), CARD_W - 12, ky + 4, color('tan-dk'));

  // the notes: a cream paper with dotted rules
  nineSlice(ctx, S.tooltip, SLICES.tooltip, B.paperX, B.paperY, B.paperW, B.paperH);
  const plan = backPlan(N);
  const { f, at, lines } = plan;
  const X = B.x;
  const R = B.x + B.w;                                           // right edge (exclusive)
  const TX = X + ICON + 3;                                       // words after a sprite
  const rule = (y) => dots(ctx, X, R - 1, y + f.row - 1, color('tan'));
  const small = (text, x, y, fill = ink) => drawText(ctx, text, x, y + 4, { font: FONT.pix, color: fill });

  // time of the visit, the rarity gem at the end of the line
  rule(at.time);
  drawText(ctx, N.time, X, at.time + 1, { color: ink });
  ctx.drawImage(S[`gem-${card.tier}`], R - GEM, at.time);

  // where it perched, in words (left out when the sighting has no spot, or for a whole sentence)
  if (plan.N.perch) {
    rule(at.perch);
    ctx.drawImage(S[`spot-${card.spot}`], X, at.perch);
    small(N.perch, TX, at.perch);
  }

  // seen N times that week (the 7 days that end with the card's day): heart, count, and the kit
  // meter against that week's busiest named visitor: 4 cells as the kit draws them (2 ap cells
  // 1 ap apart inside its 2 ap edge: 15 ap), the same on every card with a one-digit count,
  // whatever the digit's width ('3' is 1 ap wider than '5'); two digits leave it no room
  rule(at.visits);
  ctx.drawImage(S.heart, X + 3, at.visits + 3);
  const px = TX + drawText(ctx, N.visits, TX, at.visits + 1, { color: ink }) + 4;
  const mx = px + small('that week', px, at.visits) + 5;
  const meterW = 15;
  if (R - mx >= meterW) drawMeter(ctx, S, R - meterW, at.visits + 2, meterW, card.visits, card.busiest);

  // the usual hour: only from 5 visits on (and while it leaves the tip a whole sentence)
  if (plan.N.hour) {
    rule(at.hour);
    ctx.drawImage(hourSprite(S, card.usualHour), X, at.hour);
    drawText(ctx, N.hour, TX + small('usually', TX, at.hour) + 4, at.hour + 1, { color: ink });
  }

  // the scientific name, in its real case, on a tan-dk plaque
  nineSlice(ctx, S['card-plaque'], CARD_SLICES['card-plaque'], X, at.plaque, B.w, PLAQUE_H);
  const sci = fitSci(N.sci, B.w - 8);
  if (sci) drawText(ctx, sci, X + Math.floor((B.w - textWidth(sci, FONT.pix)) / 2), at.plaque + 3, { font: FONT.pix, color: color('cream') });

  // the tip, by whole sentences, in the lines that are left
  lines.forEach((ln, i) => drawText(ctx, ln, X, at.tip + i * f.tip, { font: FONT.pix, color: ink }));

  // the lakeside strip along the bottom
  ctx.fillStyle = deep;
  ctx.fillRect(L.frame, B.stripY - 1, CARD_W - 2 * L.frame, 1);
  lakeStrip(ctx, S, L.frame, B.stripY, CARD_W - 2 * L.frame);
}

/* ---- face down: what a card shows before it is turned over ---------------------------------- */
/** The plain back every card shares while it lies face down (in the pack, or behind the front
 *  card): the window, the knot and the set's name. Nothing on it gives the card away. */
export async function drawDown(ctx) {
  const S = await cardsReady();
  ctx.clearRect(0, 0, CARD_W, CARD_H);
  ctx.imageSmoothingEnabled = false;
  nineSlice(ctx, S['card-back-frame'], CARD_SLICES['card-back-frame'], 0, 0, CARD_W, CARD_H);
  nineSlice(ctx, S.tooltip, SLICES.tooltip, 24, 30, 77, 104);
  const win = S['window-big'];
  ctx.drawImage(win, Math.floor((CARD_W - win.width) / 2), 42);
  const ky = 90;
  const kx = Math.floor((CARD_W - S.knot.width) / 2);
  dots(ctx, 32, kx - 4, ky + 4, color('tan'));
  ctx.drawImage(S.knot, kx, ky);
  dots(ctx, kx + S.knot.width + 3 + ((kx + S.knot.width + 3 - 32) % 2), 92, ky + 4, color('tan'));
  ['window', 'cards'].forEach((ln, i) => {
    drawText(ctx, ln, Math.floor((CARD_W - textWidth(ln)) / 2), 104 + i * 13, { color: color('ink') });
  });
  for (const [x, y] of [[13, 13], [CARD_W - 18, 13], [13, CARD_H - 18], [CARD_W - 18, CARD_H - 18]]) ctx.drawImage(S.sparkle, x, y);
}

/* ---- canvases ------------------------------------------------------------------------------ */
/** Paint one side of a card ('front', 'back' or 'down') into a page canvas (paintCanvas: at the
 *  art pixel size, painted again when it changes or the fonts arrive). Resolves the canvas. */
export function paintCard(canvas, card, side = 'front') {
  return paintCanvas(canvas, CARD_W, CARD_H, async (ctx) => {
    if (side === 'down') return drawDown(ctx);
    await fontsFor(cardText(card));
    if (side === 'back') return drawBack(ctx, card);
    return drawFront(ctx, card, { photo: await loadPhoto(card.photo) });
  });
}

/** A fresh 1x canvas with one side of a card on it, off the page (?export=). */
export async function cardArt(card, side = 'front') {
  const c = document.createElement('canvas');
  c.width = CARD_W;
  c.height = CARD_H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = false;
  await fontsReady();
  await fontsFor(cardText(card));
  if (side === 'back') await drawBack(ctx, card);
  else await drawFront(ctx, card, { photo: await loadPhoto(card.photo) });
  return c;
}

/* ---- the legendary shine: light that walks the frame ---------------------------------------- */
/**
 * The pixels the shine may light: the gold of the frame band, its corner caps and clasps, and
 * the tray's studs. Never the photo, the name or any other words. Bucketed by diagonal (x + y),
 * worked out once per card.
 */
function shineMask(art) {
  const ctx = art.getContext('2d', { willReadFrequently: true });
  const d = ctx.getImageData(0, 0, CARD_W, CARD_H).data;
  const gold = [rgb(color('amber')), rgb(color('r-legendary'))];
  const stone = rgb(color('heart'));
  const is = (i, c) => d[i] === c[0] && d[i + 1] === c[1] && d[i + 2] === c[2] && d[i + 3] === 255;
  const buckets = Array.from({ length: CARD_W + CARD_H }, () => []);
  const f = L.frame;
  for (let y = 0; y < CARD_H; y++) {
    for (let x = 0; x < CARD_W; x++) {
      const i = (y * CARD_W + x) * 4;
      const band = x < f || y < f || x >= CARD_W - f || y >= CARD_H - f;
      const cap = (x < 12 || x >= CARD_W - 12) && (y < 12 || y >= CARD_H - 12);
      const rim = Math.abs(x - L.trayX) <= 2 || Math.abs(x - (L.trayX + L.trayW - 1)) <= 2
        || Math.abs(y - L.trayY) <= 2 || Math.abs(y - (L.trayY + L.trayH - 1)) <= 2;
      const inTray = x >= L.trayX - 2 && x < L.trayX + L.trayW + 2 && y >= L.trayY - 2 && y < L.trayY + L.trayH + 2;
      if (((band || cap) && gold.some((c) => is(i, c))) || (inTray && rim && is(i, stone))) buckets[x + y].push(x, y);
    }
  }
  return buckets;
}

/**
 * Walk the shine round a legendary card: one band of light, 5 ap wide, 4 ap a step along the
 * diagonal, only on the frame. Painted on `overlay`, a see-through canvas on the card, so the
 * card's own drawing never changes. Nothing moves under prefers-reduced-motion. Returns stop().
 */
export function startShine(overlay, art) {
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ctx = overlay.getContext('2d');
  let buckets = null;
  let stopped = false;
  let timer = 0;
  const STEP = 4;
  const WIDE = 5;
  const FRAME = 60;
  const REST = 3400;
  const later = (fn, ms) => { timer = setTimeout(fn, ms); };
  const tick = (k) => {
    if (stopped) return;
    ctx.clearRect(0, 0, CARD_W, CARD_H);
    if (!overlay.isConnected || still() || document.hidden || k >= CARD_W + CARD_H) {
      later(() => tick(-WIDE), REST);
      return;
    }
    buckets ??= shineMask(art);
    ctx.fillStyle = color('cream-hi');
    for (let s = Math.max(0, k); s < Math.min(buckets.length, k + WIDE); s++) {
      const b = buckets[s];
      for (let i = 0; i < b.length; i += 2) ctx.fillRect(b[i], b[i + 1], 1, 1);
    }
    later(() => tick(k + STEP), FRAME);
  };
  later(() => tick(-WIDE), 900);
  return () => {
    stopped = true;
    clearTimeout(timer);
    ctx.clearRect(0, 0, CARD_W, CARD_H);
  };
}

/* ---- today's pack: the seed packet with its words on the label ------------------------------ */
/**
 * The packet (closed or torn open) with "window cards", the day and, in a little tray, the
 * silhouette of the best card inside (a teaser). empty: the tan packet of a week with no new
 * cards, its tray empty: "no cards yet" (or `words`). opened with no teaser: today's pack,
 * opened already ("opened").
 */
export async function drawPack(ctx, { dayLabel = '', opened = false, teaser = null, empty = false, count = 3, words = null } = {}) {
  const S = await cardsReady();
  const P = CARD_SHAPES.pack;
  const [lx, , lw] = P.label;
  ctx.clearRect(0, 0, PACK_W, PACK_H);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(S[empty ? 'pack-empty' : opened ? 'pack-open' : 'pack'], 0, 0);
  const mid = (w) => lx + Math.floor((lw - w) / 2);
  const title = 'window cards';
  drawText(ctx, title, mid(textWidth(title)), P.title, { outline: true, drop: true });
  const line2 = packLine({ empty, count, words });
  const slot = P.slot;
  const tw = Math.max(textWidth(dayLabel), textWidth(line2, FONT.pix));
  const gx = mid(slot + 5 + tw);
  nineSlice(ctx, S.tray, SLICES.tray, gx, P.row, slot, slot);
  if (teaser && !empty) {
    const sil = await silhouette(teaser, slot - 4);
    if (sil) ctx.drawImage(sil, gx + 2, P.row + 2);
  }
  const tx = gx + slot + 5;
  drawText(ctx, dayLabel, tx, P.row + 1, { color: color('ink') });
  drawText(ctx, line2, tx, P.row + 14, { font: FONT.pix, color: color('ink-soft') });
}

/** The packet's second line: '3 cards', 'no cards yet', or the words asked for ('opened'). */
function packLine({ empty = false, count = 3, words = null } = {}) {
  if (words) return words;
  return empty ? 'no cards yet' : `${count} card${count === 1 ? '' : 's'}`;
}

/** The words on the packet, for its label. */
export function packWords({ dayLabel = '', ...opts } = {}) {
  return `window cards, ${dayLabel}, ${packLine(opts)}`;
}

export function paintPack(canvas, opts) {
  return paintCanvas(canvas, PACK_W, PACK_H, (ctx) => drawPack(ctx, opts));
}

/** The torn-off top strip of the packet, on its own (it flies off when the pack opens). */
export function paintStrip(canvas) {
  return paintCanvas(canvas, PACK_W, CARD_SPRITES['pack-strip'][1], async (ctx) => {
    const S = await cardsReady();
    ctx.drawImage(S['pack-strip'], 0, 0);
  });
}

/** One of the cards' own sprites (the "card not found" picture) in a page canvas. */
export function paintSprite(canvas, name) {
  const [w, h] = CARD_SPRITES[name];
  return paintCanvas(canvas, w, h, async (ctx) => {
    const S = await cardsReady();
    ctx.drawImage(S[name], 0, 0);
  });
}

/* ---- the binder's slot sprite: the same bird finder, 24 ap, a 1 ap outline (the kit's look) --- */
const THUMB = 24;
/** A 24 x 24 sprite of the bird for a kit slot. Returned at once, painted when the photo loads. */
export function thumbCanvas(card) {
  const c = document.createElement('canvas');
  c.width = THUMB;
  c.height = THUMB;
  c.className = 'spr thumb';
  c.style.setProperty('--w', THUMB);
  c.style.setProperty('--h', THUMB);
  c.setAttribute('aria-hidden', 'true');
  loadPhoto(card.thumb || card.photo).then(async (img) => {
    const g = c.getContext('2d');
    if (img) drawPhoto(g, img, cropFor(img, THUMB - 2, THUMB - 2), 1, 1, THUMB - 2, THUMB - 2);
    else {
      g.fillStyle = color('tan');
      g.fillRect(1, 1, THUMB - 2, THUMB - 2);
      const sil = await silhouette(card.shape, THUMB - 4, '--tan-dk');
      if (sil) g.drawImage(sil, 2, 2);
    }
    g.fillStyle = color('ink-deep');
    g.fillRect(1, 0, THUMB - 2, 1);
    g.fillRect(1, THUMB - 1, THUMB - 2, 1);
    g.fillRect(0, 1, 1, THUMB - 2);
    g.fillRect(THUMB - 1, 1, 1, THUMB - 2);
    for (const [x, y] of [[1, 1], [THUMB - 2, 1], [1, THUMB - 2], [THUMB - 2, THUMB - 2]]) g.fillRect(x, y, 1, 1);
  }).catch((err) => console.warn('cards: a binder picture did not draw', err));
  return c;
}
