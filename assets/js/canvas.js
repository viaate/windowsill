/**
 * windowsill · canvas.js
 * Pictures drawn on a <canvas> to be saved or shared (window cards, wrapped, pixel peep's
 * mosaic): 1 canvas pixel = 1 art pixel, shown at the art pixel size (--px) with
 * image-rendering: pixelated, and saved as a PNG at a whole-number scale (nearest neighbour).
 *
 *   import { paintCanvas, drawText, FONT, nineSlice, loadSprite, savePNG } from '../canvas.js';
 *
 * Text is the kit's own type (Jersey 10 / Pixelify Sans) as exact 1-bit letters: each letter is
 * drawn once, 8 times too big, and read back one font pixel at a time (see glyph()), so a letter
 * on a canvas is the font's real pixel design, never a blurry or half-lit copy. Words drawn into
 * a picture are also said as text (the canvas's aria-label, or an .sr-only line beside it).
 *
 * Copied from the window cards draft (drafts/cards/final/js/card-draw.js and page.js), so a
 * card drawn with it matches the draft letter for letter. It imports only core.js and ui.js.
 */
import { pixelSize, spriteURL } from './core.js';
import { downloadBlob } from './ui.js';

/* ---- colours: the kit's tokens, read from site.css ------------------------------------------ */
const TOKENS = new Map();
/** A colour token's value for drawing: color('ink-deep') -> '#2F3A28'. */
export function color(name) {
  if (!TOKENS.has(name)) {
    const value = getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();
    if (!value) return '#000';       // site.css not in yet (or no such token): asked again next time
    TOKENS.set(name, value);
  }
  return TOKENS.get(name);
}

/* ---- images ----------------------------------------------------------------------------- */
const images = new Map();
function loadImage(url) {
  const key = String(url);
  if (!images.has(key)) {
    images.set(key, new Promise((ok, fail) => {
      const im = new Image();
      im.decoding = 'async';
      im.onload = () => ok(im);
      im.onerror = () => fail(new Error(`image failed: ${key}`));
      im.src = key;
    }));
  }
  return images.get(key);
}

/** A kit sprite (assets/img/px/<name>.png) as an image to draw: await loadSprite('heart').
 *  Rejects when it does not load (a broken name: check sprites.js). */
export function loadSprite(name) {
  return loadImage(spriteURL(name));
}

/** A photo to draw (media/...): the image, or null when it does not load (draw the silhouette
 *  or the empty state instead). Loaded once per page. */
export function loadPhoto(url) {
  if (!url) return Promise.resolve(null);
  return loadImage(url).catch(() => null);
}

/* ---- 9-slice ---------------------------------------------------------------------------- */
/**
 * Draw a kit box (a 9-slice sprite) at any size: the corners as they are, the edges and the
 * middle stretched (whole art pixels, so they stay crisp).
 *   nineSlice(ctx, await loadSprite('tray'), [3, 3, 3, 3], 0, 0, 96, 40)
 * The slice [top, right, bottom, left] is the box's own: SLICES in assets/img/px/sprites.js.
 */
export function nineSlice(ctx, im, [t, r, b, l], x, y, w, h) {
  const iw = im.width;
  const ih = im.height;
  const mw = iw - l - r;
  const mh = ih - t - b;
  const W = w - l - r;
  const H = h - t - b;
  const part = (sx, sy, sw, sh, dx, dy, dw, dh) => {
    if (sw > 0 && sh > 0 && dw > 0 && dh > 0) ctx.drawImage(im, sx, sy, sw, sh, dx, dy, dw, dh);
  };
  part(0, 0, l, t, x, y, l, t);
  part(l, 0, mw, t, x + l, y, W, t);
  part(iw - r, 0, r, t, x + w - r, y, r, t);
  part(0, t, l, mh, x, y + t, l, H);
  part(l, t, mw, mh, x + l, y + t, W, H);
  part(iw - r, t, r, mh, x + w - r, y + t, r, H);
  part(0, ih - b, l, b, x, y + h - b, l, b);
  part(l, ih - b, mw, b, x + l, y + h - b, W, b);
  part(iw - r, ih - b, r, b, x + w - r, y + h - b, r, b);
}

/* ---- pixel text --------------------------------------------------------------------------- */
/** size = the font size at which one font pixel is one art pixel. cap = capital height.
 *  track: Jersey keeps its own (whole-pixel) spacing. Pixelify's side bearings are not whole
 *  pixels, so its letters are set 1 px apart instead. */
export const FONT = {
  jersey: { family: 'Jersey 10', size: 56 / 3, cap: 10, space: 4, track: null },
  pix: { family: 'Pixelify Sans', size: 11, cap: 7, space: 3, track: 1 },
};
/** Jersey with its hyphens set 1 px closer on each side (for the one name that needs it). */
FONT.jerseyTight = { ...FONT.jersey, tight: true };

/* Pixelify's comma, semicolon and quote marks have tails thinner than a pixel, so they are
   drawn by hand here (rows from the top of the capitals; '#' = on). */
const HAND = {
  'Pixelify Sans': {
    ',': { 6: '.#', 7: '#.' },
    ';': { 3: '.#', 5: '.#', 6: '#.' },
    "'": { 0: '#', 1: '#' },
    '’': { 0: '#', 1: '#' },
    '‘': { 0: '#', 1: '#' },
    '"': { 0: '#.#', 1: '#.#' },
    '“': { 0: '#.#', 1: '#.#' },
    '”': { 0: '#.#', 1: '#.#' },
  },
};
const PROBE = 8;            // letters are read from a drawing 8 times too big
const UP = 4;               // rows kept above the capitals (accents)
const DOWN = 4;             // rows kept under the baseline (descenders)
const fontCSS = (f, k) => `${f.size * k}px "${f.family}"`;

const glyphs = new Map();
const probe = document.createElement('canvas');
const pctx = probe.getContext('2d', { willReadFrequently: true });

/* Is the kit's own face here? One of its FontFaces has loaded (Google Fonts cuts a face into
   several by letter range: one is enough). document.fonts.check() can't tell: it says true for
   a face that was never defined at all (the font stylesheet blocked, a school filter). */
function faceLoaded(family) {
  for (const f of document.fonts || []) {
    if (f.status === 'loaded' && f.family.replace(/["']/g, '') === family) return true;
  }
  return false;
}
const bothFaces = () => faceLoaded(FONT.jersey.family) && faceLoaded(FONT.pix.family);

let fontWait = null;
/**
 * The kit's two faces, loaded: await it before the first drawing that has words. It waits at
 * most `cap` ms (a slow or blocked font: the fallback face draws, and every paintCanvas()
 * picture is painted again when the real faces arrive, in every browser). Resolves true when
 * both real faces loaded, false when the picture will have the fallback's letters.
 */
export function fontsReady({ cap = 2500 } = {}) {
  fontWait ??= (async () => {
    if (!document.fonts?.load) return false;
    const load = Promise.all(Object.values(FONT).map((f) => document.fonts.load(fontCSS(f, 1), 'abc 123')))
      .then(() => document.fonts.ready)
      .then(bothFaces, () => false);
    const ok = await Promise.race([load, new Promise((done) => { setTimeout(() => done(false), cap); })]);
    glyphs.clear();          // letters read before the faces came were the fallback's
    if (!ok) {
      // too slow: when they do come, draw everything again with them (Safari sends no
      // 'loadingdone', so this is its only word of it)
      load.then((late) => {
        if (!late) return;
        fontWait = Promise.resolve(true);
        repaintAll({ fonts: true });
      });
    }
    return ok;
  })();
  return fontWait;
}

/** One letter as on/off font pixels: { w, bits (w x rows), lsb, adv }. Read once, then kept. */
export function glyph(font, ch) {
  const key = font.family + ch;
  let g = glyphs.get(key);
  if (g) return g;
  const S = PROBE;
  const rows = font.cap + UP + DOWN;
  const hand = HAND[font.family]?.[ch];
  if (hand) {
    const w = Math.max(...Object.values(hand).map((r) => r.length));
    const bits = new Uint8Array(w * rows);
    for (const [r, row] of Object.entries(hand)) [...row].forEach((c, i) => { if (c === '#') bits[(UP + +r) * w + i] = 1; });
    g = { w, bits, lsb: 0, adv: w + font.track };
    glyphs.set(key, g);
    return g;
  }
  const W = 24 * S;
  const H = rows * S;
  // the real face is pixel art: a font pixel is on when half of it is inked. A fallback face
  // (fonts blocked or slow) is smooth, its strokes thinner than a pixel: a quarter keeps them
  const part = faceLoaded(font.family) ? 2 : 4;
  if (probe.width !== W || probe.height !== H) {
    probe.width = W;
    probe.height = H;
  }
  pctx.clearRect(0, 0, W, H);
  pctx.font = fontCSS(font, S);
  pctx.textBaseline = 'alphabetic';
  pctx.fillStyle = '#000';
  const ox = 4 * S;
  pctx.fillText(ch, ox, (font.cap + UP) * S);
  const natural = pctx.measureText(ch).width / S;
  const d = pctx.getImageData(0, 0, W, H).data;
  let x0 = W;
  let x1 = -1;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (d[(y * W + x) * 4 + 3] < 128) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
    }
  }
  if (x1 < 0) {
    g = { w: 0, bits: null, lsb: 0, adv: ch === ' ' ? font.space : Math.max(1, Math.round(natural)) };
  } else {
    // the font's own pixel grid: Jersey's starts at the pen, Pixelify's at the letter's left edge
    const lsb = font.track == null ? Math.round((x0 - ox) / S) : 0;
    const gx = font.track == null ? ox + lsb * S : x0;
    const w = Math.max(1, Math.round((x1 + 1 - gx) / S));
    const bits = new Uint8Array(w * rows);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < w; c++) {
        let on = 0;
        for (let j = 0; j < S; j++) {
          for (let i = 0; i < S; i++) {
            const X = gx + c * S + i;
            if (X < W && d[((r * S + j) * W + X) * 4 + 3] >= 128) on++;
          }
        }
        bits[r * w + c] = on * part >= S * S ? 1 : 0;
      }
    }
    g = { w, bits, lsb, adv: font.track == null ? Math.round(natural) : w + font.track };
  }
  glyphs.set(key, g);
  return g;
}

/** Width in art pixels of a line of text (its ink, the way it is drawn). */
export function textWidth(text, font = FONT.jersey) {
  let right = 0;
  for (const [g, pen] of pens(text, font)) if (g.bits) right = pen + g.lsb + g.w;
  return right;
}

/** Each letter of a line with the x its pen stands at. */
function pens(text, font) {
  const out = [];
  let pen = 0;
  for (const ch of String(text)) {
    const g = glyph(font, ch);
    const tight = font.tight && ch === '-' ? 1 : 0;
    if (tight && pen > 0) pen -= 1;
    out.push([g, pen]);
    pen += g.adv - tight;
  }
  return out;
}

/** A 1-bit mask of the text: {w, h, bits}. Row UP is the top of the capitals. */
function textMask(text, font) {
  const w = Math.max(1, textWidth(text, font));
  const h = font.cap + UP + DOWN;
  const bits = new Uint8Array(w * h);
  for (const [g, pen] of pens(text, font)) {
    if (!g.bits) continue;
    for (let r = 0; r < h; r++) {
      for (let c = 0; c < g.w; c++) {
        const X = pen + g.lsb + c;
        if (g.bits[r * g.w + c] && X >= 0 && X < w) bits[r * w + X] = 1;
      }
    }
  }
  return { w, h, bits };
}

function fillBits(ctx, mask, ox, oy, fill) {
  ctx.fillStyle = fill;
  const { w, h, bits } = mask;
  for (let y = 0; y < h; y++) {
    let run = -1;
    for (let x = 0; x <= w; x++) {
      const on = x < w && bits[y * w + x];
      if (on && run < 0) run = x;
      if (!on && run >= 0) {
        ctx.fillRect(ox + run, oy + y, x - run, 1);
        run = -1;
      }
    }
  }
}

const RING = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
const DROP = [[-1, 2], [0, 2], [1, 2]];

/**
 * Draw one line of text. (x, capTop) is the top-left of the capitals. Returns the width.
 *   drawText(ctx, 'no. 12', 6, 5, { outline: true })                cream-hi, 1 px ink-deep ring
 *   drawText(ctx, 'seed tray', 6, 20, { font: FONT.pix })            ink
 * font: FONT.jersey (t1's letters) | FONT.pix (Pixelify) | FONT.jerseyTight. color: any CSS
 * colour (color('teal')). outline: the kit's stack-count / floating-title look; drop: one more
 * pixel of ink-deep under it.
 */
export function drawText(ctx, text, x, capTop, { font = FONT.jersey, color: fill, outline = false, drop = false } = {}) {
  const m = textMask(text, font);
  const oy = capTop - UP;
  if (outline) {
    for (const [dx, dy] of drop ? [...RING, ...DROP] : RING) fillBits(ctx, m, x + dx, oy + dy, color('ink-deep'));
    fillBits(ctx, m, x, oy, fill || color('cream-hi'));
  } else {
    fillBits(ctx, m, x, oy, fill || color('ink'));
  }
  return m.w;
}

/** The parts of a word that may go on different lines: it may break after a hyphen that
 *  joins two letters ('orange-and-' / 'black'). */
function hyphenParts(word) {
  const parts = [];
  let from = 0;
  for (let i = 1; i < word.length - 1; i++) {
    if (word[i] === '-' && /[a-z]/i.test(word[i - 1]) && /[a-z]/i.test(word[i + 1])) {
      parts.push(word.slice(from, i + 1));
      from = i + 1;
    }
  }
  parts.push(word.slice(from));
  return parts;
}

/** Greedy wrap into lines at most `max` art pixels wide: breaks at spaces and after hyphens.
 *  A piece wider than `max` gets its own line. wrap(tip, 101, FONT.pix) -> ['a big gold-and-', ...] */
export function wrap(text, max, font = FONT.pix) {
  const lines = [];
  let line = '';
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    hyphenParts(word).forEach((piece, i) => {
      const next = line ? `${line}${i ? '' : ' '}${piece}` : piece;      // no space after a hyphen
      if (!line || textWidth(next, font) <= max) line = next;
      else {
        lines.push(line);
        line = piece;
      }
    });
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * A name on one line, or split in two balanced lines: at a space first, after a hyphen only
 * when no space will do ('northern rough- / winged swallow'). Nothing is ever dropped: the
 * lines always spell the whole name. They may still be wider than `max`.
 */
export function fitLines(text, max, font = FONT.jersey) {
  const t = String(text).replace(/\s+/g, ' ').trim();
  if (textWidth(t, font) <= max) return [t];
  const best = { space: null, hyphen: null };
  for (let i = 1; i < t.length - 1; i++) {
    let kind = null;
    let pair = null;
    if (t[i] === ' ') {
      kind = 'space';
      pair = [t.slice(0, i), t.slice(i + 1)];
    } else if (t[i] === '-' && t[i + 1] !== ' ') {
      kind = 'hyphen';
      pair = [t.slice(0, i + 1), t.slice(i + 1)];
    }
    if (!kind) continue;
    const w = Math.max(textWidth(pair[0], font), textWidth(pair[1], font));
    if (!best[kind] || w < best[kind].w) best[kind] = { w, lines: pair };
  }
  if (best.space && best.space.w <= max) return best.space.lines;
  if (best.hyphen && best.hyphen.w <= max) return best.hyphen.lines;
  const any = [best.space, best.hyphen].filter(Boolean).sort((a, b) => a.w - b.w)[0];
  return any ? any.lines : [t];
}

/** Cut a label to `max`: whole words first, then letters and three dots. Capitals are kept. */
export function shorten(text, max, font = FONT.jersey) {
  const t = String(text).replace(/\s+/g, ' ').trim();
  if (textWidth(t, font) <= max) return t;
  const words = t.split(' ');
  for (let n = words.length - 1; n >= 1; n--) {
    const s = words.slice(0, n).join(' ');
    if (textWidth(s, font) <= max) return s;
  }
  let s = words[0];
  while (s.length > 1 && textWidth(`${s}...`, font) > max) s = s.slice(0, -1);
  return `${s}...`;
}

/* ---- on the page --------------------------------------------------------------------------- */
const painted = new Set();          // WeakRefs to every paintCanvas() canvas
const jobs = new WeakMap();         // canvas -> { w, h, put, run }

/**
 * Paint a picture into a canvas at 1 canvas pixel = 1 art pixel, shown w x h art pixels big
 * (CSS: w * --px), crisp. put(ctx, { w, h }) draws it (it may be async: await loadSprite()
 * there); each paint starts from a clear canvas and shows only once put() is done, so a
 * slow paint never shows half drawn. The picture is painted again when the art pixel
 * changes ('ws:pixelgrid') and when the kit's fonts arrive. Sets data-pixel (pixel art, for
 * ?qa=1) and data-p (the art pixel in CSS px: ?qa=1 checks it is --px).
 *   paintCanvas(el('canvas', { role: 'img', 'aria-label': 'no. 12, northern cardinal' }), 125, 175, drawCard)
 * The words drawn in it must also be in its aria-label (or an .sr-only line beside it).
 * Resolves the canvas once it is painted.
 */
export async function paintCanvas(canvas, w, h, put) {
  const W = Math.max(1, Math.round(w));
  const H = Math.max(1, Math.round(h));
  canvas.width = W;
  canvas.height = H;
  canvas.setAttribute('data-pixel', '');
  canvas.style.width = `calc(${W} * var(--px))`;
  canvas.style.height = `calc(${H} * var(--px))`;
  canvas.dataset.p = String(pixelSize());
  if (!jobs.has(canvas)) painted.add(new WeakRef(canvas));
  jobs.set(canvas, { w: W, h: H, put, run: 0 });
  await paint(canvas);
  return canvas;
}

async function paint(canvas) {
  const job = jobs.get(canvas);
  if (!job) return;
  const run = ++job.run;
  canvas.dataset.p = String(pixelSize());
  await fontsReady();
  const art = document.createElement('canvas');
  art.width = job.w;
  art.height = job.h;
  const ctx = art.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  await job.put(ctx, { w: job.w, h: job.h });
  if (run !== job.run || jobs.get(canvas) !== job) return;     // a newer paint is on its way
  const out = canvas.getContext('2d');
  out.clearRect(0, 0, job.w, job.h);
  out.drawImage(art, 0, 0);
}

let repaintQueued = false;
function repaintAll({ fonts = false } = {}) {
  if (fonts) glyphs.clear();
  if (repaintQueued) return;
  repaintQueued = true;
  requestAnimationFrame(() => {
    repaintQueued = false;
    for (const ref of painted) {
      const c = ref.deref();
      if (!c) painted.delete(ref);
      else paint(c).catch((err) => console.error(err));
    }
  });
}
document.addEventListener('ws:pixelgrid', () => repaintAll());
document.fonts?.addEventListener?.('loadingdone', () => repaintAll({ fonts: true }));

/* ---- saving ----------------------------------------------------------------------------- */
/** A copy of a 1x picture `scale` times as big, nearest neighbour (every art pixel a crisp
 *  square): exportCanvas(card, 6) is 750 x 1050 for a 125 x 175 card. */
export function exportCanvas(art, scale = 6) {
  const k = Math.max(1, Math.round(scale));
  const c = document.createElement('canvas');
  c.width = art.width * k;
  c.height = art.height * k;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.drawImage(art, 0, 0, c.width, c.height);
  return c;
}

/** The picture as a PNG blob, `scale` times as big (null if the browser could not make one).
 *  Make it before the press when it is to be shared: new File([blob], name, { type: 'image/png' }). */
export function pngBlob(art, { scale = 6 } = {}) {
  return new Promise((done) => { exportCanvas(art, scale).toBlob(done, 'image/png'); });
}

/**
 * Save the picture as a PNG file (a download), `scale` times as big.
 *   await savePNG(card, 'windowsill-northern-cardinal-2026-12-03.png')        750 x 1050
 *   await savePNG(story, 'windowsill-wrapped-2026.png', { scale: 8 })          1080 x 1920
 * Resolves true when it saved, false when the browser could not make the file. Say so on
 * the page (the button's label "saved", or a toast).
 */
export async function savePNG(art, name = 'windowsill.png', { scale = 6 } = {}) {
  const blob = await pngBlob(art, { scale });
  if (!blob) return false;
  downloadBlob(blob, name);
  return true;
}
