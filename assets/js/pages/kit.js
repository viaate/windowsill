/**
 * windowsill · pages/kit.js (kit.html): the real-sky kit
 * The sky over the window as data for other people's pages and games (site/kit/window-sky.js,
 * its notes are in the file). The page shows it three ways:
 *   · the sky, drawn from data/now.json the way a game could draw it (a canvas, 1 canvas pixel
 *     = 1 art pixel): flat bands from sky.top to sky.bottom with dithered seams, stars on a
 *     clear night, the sun (or the moon at night) by its height and bearing (the window faces
 *     south: east at the left edge, west at the right), 0-3 clouds by the cloud cover drifting
 *     with the wind, snow, rain or fog by the weather code, trees on the skyline and the sill,
 *     snowy while it snows or lies. Today's visitors stand on the sill and hop now and then (the
 *     newest 6 kinds, then "+14"). It moves only while it shows; still under reduced motion.
 *   · a line under it: "updated 12 min ago." (+ "no visitors yet today."), "last reading 2 hr
 *     ago." (stale: the colours are the script's own model, from the clock), "no sky reading
 *     yet." or "the sky reading did not load." with a "try again" key ("trying again." while
 *     it tries; a toast when it still did not load).
 *   · folder tabs [use it | fields | rules] (?tab=fields | rules; use it is the default, never
 *     written): three steps with code to copy (the script's address written out in full from
 *     this page's own), the feed's fields with the live value beside each, the feed's rules.
 * The words are plain HTML in kit.html, so they read fine without JavaScript (the code then
 * has the script's address relative to the site); if the folder can't be built they stay as
 * they are (.kit-flat).
 * Data: now.json (strict: a server error or no connection is "did not load", a missing file
 * "no reading yet"), read with WindowSky.read() as any page using the kit would (the demo at its
 * own 3:42 pm); today.json, log.json and species.json for the visitors (core's shownVisitors:
 * never a person, never a secret not found yet). The demo's files never change.
 * A page left open keeps up: once a minute the words and a stale sky follow the clock; now.json
 * is read again every 5 minutes while the tab shows (the rules' own limit), at once when the
 * kansas city day turns over ('ws:daychange'), when the tab comes back after 5 minutes or more
 * and from the back-forward cache. When it says there was a new visitor (or a new day), today's
 * files are read again and 'ws:reread' tells the header's "♥ 14 today"; another script's
 * 'ws:reread' redraws the sill from the same copies. A read that fails keeps what shows.
 * Everything is updated in place, so the focus stays where it is.
 * Brief: scratch map brief-a-b-the-real-sky-kit · parts: docs/ui-kit.md
 */
import '../../../kit/window-sky.js';
import {
  mountChrome, loadJSON, isDemo, isQA, el, fmtRelative, fmtTime, fmtNum, todayKC, toDate, rootURL,
  pixelSize, prefersReducedMotion, speciesIndex, shownVisitors, shownSpecies, speciesShape,
} from '../core.js';
import { tabs, button, codeBlock, weatherHud, stackCount, panel, emptyState, toast } from '../ui.js';
import { color, loadSprite } from '../canvas.js';

mountChrome({ active: 'kit' });

const Sky = globalThis.WindowSky;
const main = document.getElementById('main');
const titleRow = main.querySelector('.title-row');
const room = document.getElementById('kit-room');
const statusLine = document.getElementById('kit-status');
const book = document.getElementById('kit-book');
// kit.html's "did not load" may have run first (another script's error): the scripts run after
// all, so the sky's column comes back and the folder is built as usual
document.getElementById('kit-side')?.removeAttribute('hidden');
room.closest('.kit-cols')?.classList.remove('kit-dnl');
book?.classList.remove('kit-flat');

const READ_EVERY = 5 * 60e3;          // now.json: the rules ask for no more than this
const TABS = [
  { key: 'use', label: 'use it' },
  { key: 'fields', label: 'fields' },
  { key: 'rules', label: 'rules' },
];
const KEYS = TABS.map((t) => t.key);
const MAX_BIRDS = 6;

const num = (x) => (x == null || x === '' || typeof x === 'boolean' || !Number.isFinite(Number(x)) ? null : Number(x));
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const pmod = (x, m) => ((x % m) + m) % m;

/* ----------------------------------------------------------------------
   the folder: [use it | fields | rules], built from the words in kit.html
   ---------------------------------------------------------------------- */

const wanted = () => {
  const asked = new URLSearchParams(location.search).get('tab');
  return KEYS.includes(asked) ? asked : 'use';
};
let open = wanted();

/** The open tab in the address bar, only when it isn't the default (?demo, ?empty, ?qa stay). */
function remember(key) {
  const url = new URL(location.href);
  if (key === 'use') url.searchParams.delete('tab');
  else url.searchParams.set('tab', key);
  if (url.href !== location.href) history.replaceState(history.state, '', url);
}

function buildBook() {
  const sections = Object.fromEntries(KEYS.map((k) => [k, document.getElementById(k)]));
  const steps = book?.querySelector('.kit-steps');
  if (!book || !steps || KEYS.some((k) => !sections[k])) return false;
  // each step becomes one code box with a copy key: its sentence is the box's label, in a .lbl
  // of its own as every box's words (1-bit text; the key and the copy-by-hand sheet keep the
  // code's own short name, "copy the script tag"), and the script's address is written in
  // full: the site's own, from this page's address, so it is right on any host
  const src = rootURL('kit/window-sky.js');
  const codes = [...steps.children].map((li) => {
    const pre = li.querySelector(':scope > pre[data-kit-code]');
    const said = li.querySelector(':scope > p')?.textContent.trim();
    if (!pre || !said) return null;
    const text = pre.textContent.replace('src="kit/window-sky.js"', `src="${src}"`);
    const block = codeBlock(text, { label: pre.dataset.kitCode });
    const label = block.querySelector('.code-label');
    if (!label) return null;
    label.replaceChildren(el('span', { class: 'lbl' }, said));
    // the address is longer than a phone's line: it breaks after a slash ("…/kit/" /
    // "window-sky.js"), not inside a name. A <wbr> after each (none inside "//"), so a copied
    // address has nothing added to it, and the file's name never breaks at its hyphen. A part
    // longer than the line (a long host) still breaks where it must (the kit's pre)
    const code = block.querySelector('pre > code');
    const at = text.indexOf(`src="${src}"`);
    if (code && at >= 0) {
      const bits = [text.slice(0, at + 5)];
      let from = 0;
      for (let i = 0; i < src.length; i++) {
        if (src[i] !== '/' || src[i + 1] === '/') continue;
        bits.push(src.slice(from, i + 1), el('wbr'));
        from = i + 1;
      }
      bits.push(el('span', { class: 'kit-nowrap' }, src.slice(from)), text.slice(at + 5 + src.length));
      code.replaceChildren(...bits);
    }
    return [li, block];
  });
  if (codes.some((c) => !c)) return false;
  const show = (key) => {
    for (const k of KEYS) sections[k].hidden = k !== key;
  };
  const box = tabs(TABS, {
    selected: open,
    label: 'real-sky kit',
    onChange: (key) => {
      open = key;
      show(key);
      remember(key);
    },
  });
  const frame = box.querySelector('[role="tabpanel"]');
  if (!frame) return false;
  // from here nothing can fail. The tabs name the sections now, so their titles are for
  // screen readers only
  for (const [li, block] of codes) li.replaceChildren(block);
  steps.classList.add('is-built');
  for (const s of Object.values(sections)) s.querySelector(':scope > h2')?.classList.add('sr-only');
  frame.append(el('div', { class: 'tray' }, KEYS.map((k) => sections[k])));
  show(open);
  book.replaceChildren(box);
  return true;
}

remember(open);
try {
  if (!buildBook()) book?.classList.add('kit-flat');
} catch (err) {
  console.error(err);
  book?.classList.add('kit-flat');
}

/* The values keep room for their widest word as it is drawn (kit.css --kit-word): a name like
   "Butterscotch" never breaks inside itself, a long name breaks after its dot instead (the names
   are in the phone's own monospace, wider on one phone than another). A word wider than 60 % of
   the list, or a narrow folder (a small phone held sideways, a big zoom: the list under 12em
   wide, 264px at its 22px), puts each value under its name, as the kit's .pairs-box lays a list
   out (kit.css). Measured here, as a page may not use container queries (Safari 15.4): when the
   list is drawn, when its width changes and when the fonts come in. A hidden tab (no width)
   keeps what it had; it is measured again when it shows, before it is painted. The list's new
   height is a change ResizeObserver cannot hand over in the same frame (it would end it with a
   "loop" error event): it watches again from the next frame, as ui.js's slotPager. */
const fieldList = document.getElementById('kit-fields');
let fieldsRO = null;

/** The widest word of the values, as drawn (a no-break space keeps two words as one, a hyphen is
 *  a place to break). */
function widestWord(list) {
  const range = document.createRange();
  let most = 0;
  for (const dd of list.querySelectorAll(':scope > dd')) {
    const walk = document.createTreeWalker(dd, NodeFilter.SHOW_TEXT);
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      for (const m of t.data.matchAll(/[^ \t\n\r\f-]+-?/g)) {
        range.setStart(t, m.index);
        range.setEnd(t, m.index + m[0].length);
        let w = 0;
        for (const r of range.getClientRects()) w += r.width;   // a word broken now: its pieces
        most = Math.max(most, w);
      }
    }
  }
  return Math.ceil(most);
}

function fitFields() {
  const w = fieldList?.clientWidth;
  if (!w) return;
  const word = widestWord(fieldList);
  const narrow = w < 12 * (parseFloat(getComputedStyle(fieldList).fontSize) || 22) || word > 0.6 * w;
  const room = `${word}px`;
  if (fieldList.classList.contains('is-stacked') === narrow && fieldList.style.getPropertyValue('--kit-word') === room) return;
  fieldList.classList.toggle('is-stacked', narrow);
  fieldList.style.setProperty('--kit-word', room);
  if (fieldsRO) {
    fieldsRO.unobserve(fieldList);
    requestAnimationFrame(() => fieldsRO.observe(fieldList));
  }
}

if (fieldList && 'ResizeObserver' in window) {
  fieldsRO = new ResizeObserver(() => fitFields());
  fieldsRO.observe(fieldList);
}
document.fonts?.ready?.then(() => fitFields());
document.fonts?.addEventListener?.('loadingdone', () => fitFields());

/* ----------------------------------------------------------------------
   colours and little helpers for the picture
   ---------------------------------------------------------------------- */

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];   // 4x4 ordered dither
const SILL = 9;                         // the sill's height in art pixels
const SPACE = 3;                        // the least room between two visitors on the sill

const rgbOf = (hex) => {
  const s = String(hex || '').trim();
  return /^#[0-9a-f]{6}$/i.test(s) ? [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)) : [0, 0, 0];
};
const mix = (a, b, w) => a.map((c, i) => Math.round(c * (1 - w) + b[i] * w));
const luma = (c) => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
const fill = (c) => `rgb(${c[0]},${c[1]},${c[2]})`;
const token = (name) => rgbOf(color(name));

/** A steady 0-1 number for n (the same stars, trees and snowflakes on every draw). */
function hash(n) {
  let x = Math.imul((n | 0) ^ 0x5bd1e995, 0x9e3779b1);
  x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d);
  x = Math.imul(x ^ (x >>> 12), 0x297a2d39);
  x ^= x >>> 15;
  return (x >>> 0) / 4294967296;
}

/** What the picture shows, from a reading (WindowSky.read), the file it came from and today's
 *  visitors. */
function lookOf(sky, json, visitors) {
  const w = sky.weather;
  const kind = sky.weather_kind;
  const code = num(w?.code);
  // the cloud cover the colours were worked out with: the reading's own, an old reading's for up
  // to 6 hours (as window-sky.js's model keeps it), else the model's own guess, 30 %
  const kept = sky.colours === 'model' && sky.age_min != null && sky.age_min <= 360 ? num(json?.weather?.cloud_cover) : null;
  const cover = num(w?.cloud_cover) ?? kept ?? 30;
  const precip = kind === 'snow' || kind === 'rain' || kind === 'storm';
  const clouds = kind === 'fog' ? 0 : precip ? 3 : cover < 10 ? 0 : cover < 40 ? 1 : cover < 75 ? 2 : 3;
  const hidden = precip || kind === 'fog' || cover >= 90;
  const alt = sky.sun.altitude;
  return {
    top: rgbOf(sky.sky.top),
    bottom: rgbOf(sky.sky.bottom),
    brightness: clamp(num(sky.sky.brightness) ?? luma(mix(rgbOf(sky.sky.top), rgbOf(sky.sky.bottom), 0.5)), 0, 1),
    phase: sky.phase,
    sun: !hidden && alt > 0 ? { alt, az: sky.sun.azimuth } : null,     // under the skyline: none
    // no real moon: at night a moon opposite the sun, as on a full-moon night
    moon: !hidden && sky.phase === 'night' ? { alt: -alt, az: pmod(sky.sun.azimuth + 180, 360) } : null,
    stars: sky.phase === 'night' && cover < 60 && !precip && kind !== 'fog',
    clouds,
    wind: num(w?.wind_kmh),
    kind,
    code,
    snowy: kind === 'snow' || (visitors?.snowDepth ?? 0) >= 0.5,   // snowing, or half an inch lies
  };
}

/* ----------------------------------------------------------------------
   the visitors on the sill: little sprites of the picture's own, standing in side view and
   facing right (1 bit: '#' is drawn, the bottom row is the feet). The site's silhouettes are
   the logbook's (some on a twig, a trunk or in flight, 24 ap): these are made for the sill, the
   size of the scene, a kind of visitor each
   ---------------------------------------------------------------------- */

const SILL_ART = {
  songbird: `
    ........###..
    .......#####.
    .......#.####
    .......#####.
    ..##########.
    .###########.
    ##.########..
    ....######...
    .....#..#....`,
  sparrow: `
    .........##..
    ........####.
    ........#.###
    .......#####.
    .....#######.
    ...########..
    .#########...
    ##..#####....
    .....#..#....`,
  chickadee: `
    .....####..
    ....######.
    ....#.#####
    ....######.
    .#########.
    ##########.
    #.#######..
    ...#####...
    ....#.#....`,
  cardinal: `
    .........#...
    ........##...
    ........###..
    .......#####.
    .......#.####
    .......######
    ......######.
    ....########.
    ..#########..
    .#########...
    ##..#####....
    .....#..#....`,
  jay: `
    ..........##...
    .........###...
    .........####..
    ........######.
    ........#.#####
    ........#####..
    .....#########.
    ...##########..
    .###########...
    ##.#######.....
    .....#..#......
    .....#..#......`,
  wren: `
    #..........
    ##.....##..
    .#....####.
    .##...#.###
    ..##.#####.
    ..########.
    ...#######.
    ....#####..
    ....#..#...`,
  nuthatch: `
    .......####..
    ......######.
    ......#.#####
    .....######..
    .##########..
    ###########..
    .#..######...
    .....#..#....`,
  woodpecker: `
    ....###....
    ...#####...
    ...#.######
    ...######..
    ..#######..
    ..#######..
    ..######...
    ..######...
    .######....
    .#####.....
    ##.##......
    #..#.#.....`,
  dove: `
    ...........##..
    ..........####.
    ..........#.###
    .........####..
    .....########..
    ...##########..
    .###########...
    ##..######.....
    ......#.#......`,
  thrush: `
    .......###..
    ......#####.
    ......#.####
    ......#####.
    .....######.
    ...########.
    ..########..
    .########...
    ##.#####....
    ....#..#....
    ....#..#....`,
  blackbird: `
    ..........##..
    .........####.
    .........#.###
    ........######
    ......#######.
    ...#########..
    .##########...
    ##..######....
    .....#..#.....
    .....#..#.....`,
  crow: `
    ............###..
    ...........#####.
    ...........#.####
    ..........#######
    .........#######.
    ......#########..
    ...###########...
    .############....
    ##..#########....
    .....########....
    .......#..#......
    .......#..#......`,
  hawk: `
    .....###...
    ....#####..
    ....#.####.
    ....#######
    ....####..#
    ...######..
    ..#######..
    .########..
    .########..
    .########..
    ..#######..
    ..######...
    .######....
    ####.#.#...`,
  owl: `
    .#......#.
    .##....##.
    .########.
    ##.####.##
    ##########
    .########.
    .########.
    .########.
    .########.
    ..######..
    ..######..
    ..#.##.#..`,
  hummingbird: `
    .....##....
    ....####...
    ....#.#####
    ....###....
    ..####.....
    .####......
    ##.#.......`,
  swallow: `
    ........##...
    .......####..
    .......#.###.
    ......#####..
    ...#######...
    .########....
    ####.###.....
    #..#.#.#.....`,
  duck: `
    .........##...
    ........####..
    ........#.##..
    ........######
    ........###...
    ........##....
    ..##########..
    ###########...
    .#########....
    ...#...#......`,
  wader: `
    ......##...
    .....####..
    .....#.####
    .....###...
    .....##....
    ....###....
    ..######...
    .#######...
    ##.#####...
    ....##.....
    ....#.#....
    ....#.#....
    ....#.#....
    ....#.#....`,
  squirrel: `
    ..####........
    .######.......
    ###..###......
    ##....###..#..
    ......###.###.
    .....###.#.###
    .....###.#####
    .....###.####.
    ....###..###..
    ....#########.
    ....#########.
    ....##########
    .....###..###.`,
  rabbit: `
    ......#.#..
    ......#.#..
    ......#.#..
    .....#####.
    .....#.###.
    .....#####.
    ..#######..
    .########..
    ##########.
    .#########.
    ..##...###.`,
  cat: `
    ..#..#....
    ..####....
    .######...
    .#.##.#...
    .######...
    ..####....
    .######...
    .#######..
    ########..
    ########.#
    ########.#
    .######.##
    .#.##.###.`,
  fox: `
    ............#..#
    ............####
    ...........#.###
    ...........#####
    #.........#####.
    ##.###########..
    .##############.
    ..############..
    ..#.#......#.#..
    ..#.#......#.#..`,
  raccoon: `
    ...........#.#..
    ..........#####.
    ..........#.###.
    .##.......######
    ##.###########..
    #.############..
    ..###########...
    ..#.#......#.#..
    ..#.#......#.#..`,
  critter: `
    ......#.#.
    .....#####
    .....#.###
    ..#######.
    .########.
    #########.
    #########.
    .#######..
    ..#...#...`,
  frog: `
    ......##.
    .....#.##
    ..#######
    .########
    ##.####..
    #.##.##..`,
  turtle: `
    ....####....
    ..########..
    .##########.
    ############
    .#.#....#.#.`,
  butterfly: `
    ##.....##
    ####.####
    #########
    .#######.
    ..##.##..
    .##...##.`,
  lizard: `
    .......###.
    #.....#.###
    .#########.
    ..#.#..#.#.`,
};

/* each silhouette shape (assets/silhouettes) -> the sill sprite of its kind; anything else is
   the plain songbird, as an unnamed bird is */
const SILL_KIND = {
  finch: 'songbird', warbler: 'songbird', waxwing: 'cardinal', kingfisher: 'woodpecker',
  mockingbird: 'blackbird', gull: 'crow', turkey: 'crow', falcon: 'hawk', vulture: 'hawk',
  goose: 'duck', pelican: 'duck', cormorant: 'duck', heron: 'wader', shorebird: 'wader',
  chipmunk: 'squirrel', coyote: 'fox', dog: 'fox', deer: 'fox', opossum: 'raccoon',
  skunk: 'raccoon', armadillo: 'raccoon', bear: 'raccoon', groundhog: 'critter', mouse: 'critter',
  bat: 'critter', snake: 'lizard', bee: 'butterfly',
};

const sillArts = new Map();     // kind -> { kind, w, h, rows, feet }
const sillURLs = new Map();     // 'kind|ink' -> data: URL

/** The sill sprite for a silhouette shape: its rows, size and the columns its feet stand on. */
function sillArt(shape) {
  const kind = SILL_ART[shape] ? shape : SILL_KIND[shape] ?? 'songbird';
  if (!sillArts.has(kind)) {
    const rows = SILL_ART[kind].split('\n').map((r) => r.trim()).filter(Boolean);
    const w = Math.max(...rows.map((r) => r.length));
    const last = rows[rows.length - 1];
    const feet = [...last].flatMap((ch, x) => (ch === '#' ? [x] : []));
    sillArts.set(kind, { kind, w, h: rows.length, rows, feet });
  }
  return sillArts.get(kind);
}

/** The sprite drawn in one colour token ('sil' by day, 'tan' on a dark sky), as an image. */
function sillURL(art, ink) {
  const key = `${art.kind}|${ink}`;
  if (!sillURLs.has(key)) {
    const c = document.createElement('canvas');
    c.width = art.w;
    c.height = art.h;
    const g = c.getContext('2d');
    const img = g.createImageData(art.w, art.h);
    const [r, gr, b] = token(ink);
    art.rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) if (row[x] === '#') img.data.set([r, gr, b, 255], (y * art.w + x) * 4);
    });
    g.putImageData(img, 0, 0);
    sillURLs.set(key, c.toDataURL('image/png'));
  }
  return sillURLs.get(key);
}

/* ----------------------------------------------------------------------
   the picture: a canvas in the 16:9 room, today's visitors over it
   ---------------------------------------------------------------------- */

function makeScene(box, { onBirds } = {}) {
  const canvas = el('canvas', { class: 'kit-sky', 'aria-hidden': 'true', 'data-pixel': '' });
  box.prepend(canvas);
  const out = canvas.getContext('2d');
  let W = 0;            // the canvas in art pixels (whole ones; the last may be cut off)
  let H = 0;
  let VH = 0;           // the rows the room shows whole: the sill's foot is the last of them
  let VW = 0;           // the columns it shows whole: "+14" ends at the last of them
  let look = null;
  let key = '';
  let layers = null;    // { back, front, clouds, stars, drops, horizon, surface, body }
  let birds = [];       // [{ id, shape, name }], newest first
  let birdKey = '';
  let sprites = null;   // { sun, moon, clouds: [...] } once loaded
  let onScreen = true;
  let raf = 0;
  let lastDraw = -1e9;

  Promise.all(['sun', 'moon', 'cloud-3', 'cloud-1', 'cloud-2'].map((n) => loadSprite(n).catch(() => null)))
    .then(([sun, moon, ...clouds]) => {
      sprites = { sun, moon, clouds };
      rebuild();
    });

  /* ---- size: whole art pixels, from the room the page gives the picture ---- */
  function measure() {
    const p = pixelSize();
    const r = box.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    const w = Math.max(1, Math.ceil(r.width / p - 0.01));
    const h = Math.max(1, Math.ceil(r.height / p - 0.01));
    const vh = Math.max(1, Math.floor(r.height / p + 0.01));
    VW = Math.max(1, Math.floor(r.width / p + 0.01));
    canvas.dataset.p = String(p);
    if (w === W && h === H && vh === VH) return false;
    W = w;
    H = h;
    VH = vh;
    canvas.width = W;
    canvas.height = H;
    canvas.style.width = `calc(${W} * var(--px))`;
    canvas.style.height = `calc(${H} * var(--px))`;
    return true;
  }

  /* ---- the still layers: the sky (with the stars, sun and moon), and the land, fog and sill ---- */
  function paintBack(lk, horizon) {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    const img = g.createImageData(W, H);
    const d = img.data;
    const n = clamp(Math.round(horizon / 9), 8, 12);
    const bands = Array.from({ length: n }, (_, i) => mix(lk.top, lk.bottom, i / (n - 1)));
    const rowColour = [];
    for (let y = 0; y < H; y++) {
      const v = Math.min(1, y / Math.max(1, horizon - 1)) * n - 0.5;
      const i = Math.floor(v);
      const ramp = clamp((v - i - 0.5) * 3 + 0.5, 0, 1);     // flat bands, a dithered seam between
      rowColour.push(bands[clamp(Math.round(v), 0, n - 1)]);
      for (let x = 0; x < W; x++) {
        const t = BAYER[((y & 3) << 2) | (x & 3)] / 16 + 1 / 32;
        const k = i < 0 ? 0 : i >= n - 1 ? n - 1 : ramp > t ? i + 1 : i;
        const col = bands[k];
        const o = (y * W + x) * 4;
        d[o] = col[0];
        d[o + 1] = col[1];
        d[o + 2] = col[2];
        d[o + 3] = 255;
      }
    }
    const stars = [];
    if (lk.stars) {
      const hi = token('cream-hi');
      for (let y = 1; y < horizon * 0.72; y++) {
        for (let x = 0; x < W; x++) {
          const h = hash(y * 7919 + x * 104729 + 3);
          if (h > 0.011) continue;
          const col = h < 0.004 ? hi : mix(rowColour[y], hi, 0.55);
          const o = (y * W + x) * 4;
          d[o] = col[0];
          d[o + 1] = col[1];
          d[o + 2] = col[2];
          if (h < 0.006) stars.push({ x, y, off: rowColour[y], on: col, seed: Math.floor(hash(x * 31 + y) * 97) });
        }
      }
    }
    g.putImageData(img, 0, 0);
    // the sun by its height and bearing: 0 degrees on the skyline (its middle 8 ap over the sill,
    // the trees hide its lower half), 45 and up at the top. A sun or moon past the window's
    // bearings (east of 90, west of 270) rests whole at that edge, 3 art pixels in, never cut by
    // the frame. Its box goes back with the layer: the birds on the sill leave it a gap
    const place = (body, sprite) => {
      if (!body || !sprite) return null;
      const f = clamp(body.alt / 45, 0, 1);
      const half = sprite.height >> 1;
      const skyline = horizon - 8;
      const x = 3 + Math.round(clamp((body.az - 90) / 180, 0, 1) * Math.max(0, W - sprite.width - 6));
      const y = Math.round(skyline - half - f * (skyline - half - 5));
      g.drawImage(sprite, x, y);
      return { x, y, w: sprite.width, h: sprite.height };
    };
    const body = place(lk.sun, sprites?.sun)
      ?? (lk.sun ? null : place(lk.moon && lk.moon.alt > 0 ? lk.moon : null, sprites?.moon));
    return { canvas: c, stars, rowColour, body };
  }

  function paintFront(lk, horizon, rowColour) {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    const img = g.createImageData(W, H);
    const d = img.data;
    const put = (x, y, col) => {
      if (x < 0 || x >= W || y < 0 || y >= H) return;
      const o = (y * W + x) * 4;
      d[o] = col[0];
      d[o + 1] = col[1];
      d[o + 2] = col[2];
      d[o + 3] = 255;
    };
    // the skyline: low rolling hills, then two rows of pines, the far row paler in the air
    // between, the near row darker. While snow lies, it sits on the tips of their branches
    // (on a dark sky the trees are the sky's own colour, darker: ink-deep would vanish into it).
    // In fog the land fades into the air by how far off it is, in flat colours as the sky's
    // bands: the hills all but gone, the far row faint, the near row pale, a low bank of mist
    // between the two rows
    const deep = token('ink-deep');
    const dim = luma(lk.bottom) < 0.3;
    const shade = (k, w) => (dim ? lk.bottom.map((v) => Math.round(v * k)) : mix(lk.bottom, deep, w));
    const fog = lk.kind === 'fog';
    const veil = mix(lk.bottom, token('cream-hi'), 0.5);
    const hills = fog ? mix(shade(0.88, 0.14), veil, 0.85) : shade(0.88, 0.14);
    const rowsOf = fog ? [mix(shade(0.76, 0.27), veil, 0.7), mix(shade(0.6, 0.48), veil, 0.45)] : [shade(0.76, 0.27), shade(0.6, 0.48)];
    const snowOn = mix(rowsOf[1], token('cream-hi'), lk.phase === 'night' ? 0.6 : 0.8);
    for (let x = 0; x < W; x++) {
      const hill = 3 + Math.round(1.6 * Math.sin(x / 23 + 1.1) + 1.2 * Math.sin(x / 9 + 0.3));
      for (let y = horizon - hill; y < horizon; y++) put(x, y, hills);
    }
    const pine = (cx, h, col) => {
      for (let dy = 0; dy < h; dy++) {
        const tier = dy % 3 === 2;                     // each third row reaches out one more
        const half = Math.floor(dy * 0.4) + (tier ? 1 : 0);
        const y = horizon - h + dy;
        for (let x = cx - half; x <= cx + half; x++) put(x, y, col);
        if (lk.snowy && (dy === 0 || tier)) {
          put(cx - half, y, snowOn);
          put(cx + half, y, snowOn);
        }
      }
    };
    [[6, 4, 4], [9, 6, 7]].forEach(([tall, vary, gap], r) => {      // far row, then near row
      if (fog && r === 1) {                                         // the mist, a rolling bank
        for (let x = 0; x < W; x++) {
          const top = horizon - 4 - Math.round(1.2 * Math.sin(x / 11 + 2) + hash(Math.floor(x / 4) + 700));
          for (let y = top; y < horizon; y++) put(x, y, veil);
        }
      }
      for (let k = 0, cx = 2 + r * 3; cx < W + 6; k++) {
        const seed = k * 13 + r * 1000;
        if (hash(seed + 1) > 0.14) pine(cx, tall + Math.floor(hash(seed + 2) * vary), rowsOf[r]);   // a few gaps
        cx += gap + Math.floor(hash(seed + 3) * (gap + 1));
      }
    });
    // the sill: an ink-deep edge, a cream lip, the tan top, a tan-dk shadow, the wood front
    const ink = deep;
    const rows = [ink, token('cream'), token('tan'), token('tan'), token('tan-dk'), token('wood'), token('wood'), token('wood'), ink];
    const grain = token('tan-dk');
    for (let y = horizon; y < H; y++) {
      const col = rows[Math.min(rows.length - 1, y - horizon)] ?? ink;
      for (let x = 0; x < W; x++) put(x, y, col);
    }
    for (let k = 0; k < W / 9; k++) {       // a few strokes of grain on the wood
      const x0 = Math.floor(hash(k * 41 + 2) * W);
      const y = horizon + 5 + Math.floor(hash(k * 43 + 9) * 3);
      const len = 3 + Math.floor(hash(k * 47 + 4) * 5);
      if (y < VH - 1) for (let x = x0; x < x0 + len; x++) put(x, y, grain);
    }
    // snow on the sill (while it snows or lies): a white bank with a bumpy ink-deep edge. The
    // ground each column gives the visitors: the sill's edge, or the bank's
    const surface = new Array(W).fill(horizon);
    if (lk.snowy) {
      const hi = token('cream-hi');
      for (let x = 0; x < W; x++) {
        const bump = 2 + Math.round(Math.sin(x / 5 + 0.7) * 0.8 + hash(Math.floor(x / 3) + 900) * 1.2);
        const top = horizon - bump;
        surface[x] = top;
        put(x, top, ink);
        for (let y = top + 1; y <= horizon + 2; y++) put(x, y, hi);
      }
    }
    g.putImageData(img, 0, 0);
    return { canvas: c, surface, rowColour };
  }

  /** Clouds tinted to the sky: on a dark sky they come out grey, never white. Rain clouds are
   *  grey and a storm's dark (toward the kit's navy: a cool grey on a grey sky), less so as the
   *  sky gets dark. */
  function cloudLayer(lk, horizon, rowColour) {
    if (!sprites || !lk.clouds) return [];
    const k = clamp(0.3 + lk.brightness, 0.3, 1);
    const grey = (lk.kind === 'storm' ? 0.5 : lk.kind === 'rain' ? 0.28 : 0) * clamp(lk.brightness * 1.5, 0, 1);
    const slate = token('navy');
    const spots = [[0.07, 0.1, 1], [0.52, 0.3, 1.45], [0.8, 0.17, 0.75]];
    const list = [];
    for (let i = 0; i < lk.clouds; i++) {
      const img = sprites.clouds[i];
      if (!img) continue;
      const [fx, fy, speed] = spots[i];
      const y = Math.round(fy * horizon);
      const tint = document.createElement('canvas');
      tint.width = img.width;
      tint.height = img.height;
      const g = tint.getContext('2d');
      g.drawImage(img, 0, 0);
      const px = g.getImageData(0, 0, img.width, img.height);
      const behind = rowColour[clamp(y + (img.height >> 1), 0, rowColour.length - 1)];
      for (let o = 0; o < px.data.length; o += 4) {
        if (!px.data[o + 3]) continue;
        let c = mix(behind, [px.data[o], px.data[o + 1], px.data[o + 2]], k);
        if (grey) c = mix(c, slate, grey);
        px.data[o] = c[0];
        px.data[o + 1] = c[1];
        px.data[o + 2] = c[2];
        px.data[o + 3] = 255;
      }
      g.putImageData(px, 0, 0);
      // an art pixel every 1.8 s on a still day, faster with the wind (never under 0.4 s)
      const every = clamp(1800 - (lk.wind ?? 8) * 45, 400, 1800) * speed;
      list.push({ img: tint, x0: Math.round(fx * W), y, every });
    }
    return list;
  }

  /** Snow or rain: whole art pixels, the same flakes on every draw, falling with the clock. */
  function dropLayer(lk, horizon) {
    const c = lk.code;
    if (lk.kind === 'snow') {
      const per = c === 75 || c === 86 ? 90 : c === 73 ? 150 : c === 71 || c === 85 || c === 77 ? 260 : 190;
      return { snow: true, n: Math.max(6, Math.round((W * horizon) / per)), colour: token('cream-hi') };
    }
    if (lk.kind === 'rain' || lk.kind === 'storm') {
      const light = c != null && c >= 51 && c <= 57;
      const heavy = c === 65 || c === 67 || c === 82 || lk.kind === 'storm';
      return {
        snow: false,
        n: Math.max(6, Math.round((W * horizon) / (light ? 220 : heavy ? 80 : 130))),
        len: light ? 2 : heavy ? 4 : 3,
        colour: mix(lk.bottom, token('cream-hi'), lk.phase === 'night' ? 0.35 : 0.5),
      };
    }
    return null;
  }

  function rebuild() {
    if (!look || !W) return;
    const horizon = Math.max(12, VH - SILL);
    const back = paintBack(look, horizon);
    const front = paintFront(look, horizon, back.rowColour);
    layers = {
      back: back.canvas,
      stars: back.stars,
      front: front.canvas,
      clouds: cloudLayer(look, horizon, back.rowColour),
      drops: dropLayer(look, horizon),
      horizon,
      surface: front.surface,
      body: back.body,
    };
    placeBirds();
    draw(motion() ? performance.now() : 0);
    loop();
  }

  /* ---- one frame ---- */
  function draw(t) {
    if (!layers) return;
    lastDraw = t;
    out.imageSmoothingEnabled = false;
    out.drawImage(layers.back, 0, 0);
    for (const s of layers.stars) {            // a few stars blink now and then
      if (t && Math.floor(t / 700 + s.seed) % 9 === 0) {
        out.fillStyle = fill(s.off);
        out.fillRect(s.x, s.y, 1, 1);
      }
    }
    for (const c of layers.clouds) {
      const span = W + c.img.width;
      const x = pmod(c.x0 + c.img.width + Math.floor(t / c.every), span) - c.img.width;
      out.drawImage(c.img, x, c.y);
    }
    out.drawImage(layers.front, 0, 0);
    // snow and rain fall as far as the sill and end there (never over its wooden front)
    const dr = layers.drops;
    if (dr) {
      out.fillStyle = fill(dr.colour);
      const fall = layers.horizon;
      for (let i = 0; i < dr.n; i++) {
        const x0 = Math.floor(hash(i * 2 + 11) * W);
        const y0 = Math.floor(hash(i * 2 + 12) * fall);
        if (dr.snow) {
          const every = 160 + Math.floor(hash(i * 7 + 3) * 180);
          const y = pmod(y0 + Math.floor(t / every), fall);
          const sway = [0, 0, 1, 1, 1, 0, 0, -1, -1, -1][pmod(Math.floor(t / 380) + i * 3, 10)];
          const big = i % 7 === 0 ? 2 : 1;
          out.fillRect(pmod(x0 + sway, W), y, big, Math.min(big, fall - y));
        } else {
          const y = pmod(y0 + Math.floor(t / 28), fall + dr.len) - dr.len;
          const len = Math.min(dr.len, fall - y);
          if (len > 0) out.fillRect(x0, y, 1, len);
        }
      }
    }
  }

  /* ---- moving: only while the picture shows, the tab shows and motion is welcome ---- */
  const moves = () => !!layers && (layers.clouds.length > 0 || !!layers.drops || layers.stars.length > 0);
  const motion = () => !prefersReducedMotion();
  function loop() {
    const go = moves() && motion() && onScreen && document.visibilityState !== 'hidden';
    if (!go) {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      return;
    }
    if (raf) return;
    const step = (now) => {
      raf = 0;
      if (!(moves() && motion() && onScreen && document.visibilityState !== 'hidden')) return;
      if (now - lastDraw >= 90) draw(now);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }

  /** The stack count's box in art pixels, measured in the room ("+14" in its own type). */
  function countBox(text) {
    const probe = stackCount(text);
    probe.classList.add('kit-more');
    probe.style.visibility = 'hidden';
    box.append(probe);
    const p = pixelSize();
    const w = probe.offsetWidth ? Math.ceil(probe.offsetWidth / p) : Math.ceil(52 / p);
    const h = probe.offsetHeight ? Math.ceil(probe.offsetHeight / p) : Math.ceil(30 / p);
    probe.remove();
    return { w, h };
  }

  /* ---- today's visitors on the sill: the newest kinds first, as many as fit (6 at most), each
     standing on the sill's edge or on the snow. They leave a gap where the sun or the moon is
     low behind them, share the rest of the sill out evenly, and "+14" for the rest stands at the
     right end ---- */
  function placeBirds() {
    if (!layers) return;
    const ink = luma(look.bottom) < 0.3 ? 'tan' : 'sil';     // on a dark sky they show in tan
    const total = birds.length;
    const arts = birds.slice(0, MAX_BIRDS).map((v) => sillArt(v.shape));
    const { horizon, surface, body } = layers;
    const tallest = Math.max(1, ...arts.map((a) => a.h));
    // the sun or the moon low enough to come within 3 ap of their heads: they leave it its room
    const gap = body && body.y + body.h > horizon - tallest - 3 ? [body.x - 2, body.x + body.w + 2] : null;
    const stretches = (end) => (gap ? [[2, Math.min(end, gap[0])], [Math.max(2, gap[1]), end]] : [[2, end]])
      .filter(([a, z]) => z > a);
    const widths = (list) => list.reduce((sum, a) => sum + a.w, 0);
    /* the first n visitors, in order, on the stretches of sill (the first k on the first one):
       the split that leaves the most air around each, or null when they do not fit */
    const lay = (n, end) => {
      const parts = stretches(end);
      const list = arts.slice(0, n);
      let best = null;
      for (let k = parts.length > 1 ? 0 : n; k <= n; k++) {
        const groups = parts.length > 1 ? [list.slice(0, k), list.slice(k)] : [list];
        if (groups.some((g, i) => g.length && (!parts[i] || widths(g) + SPACE * (g.length - 1) > parts[i][1] - parts[i][0]))) continue;
        const air = Math.min(...groups.map((g, i) => (g.length ? (parts[i][1] - parts[i][0] - widths(g)) / (g.length + 1) : Infinity)));
        if (!best || air > best.air) best = { air, groups, parts };
      }
      return best;
    };
    let end = VW - 2;
    let n = Math.min(MAX_BIRDS, total);
    while (n > 0 && !lay(n, end)) n -= 1;
    let more = null;
    if (n < total) {
      // room for the most it could say ("+20" with all 20 kinds), then its own box for what it
      // says, so it ends 2 ap from the right edge
      end = VW - 2 - countBox(`+${fmtNum(total)}`).w - 2;
      while (n > 0 && !lay(n, end)) n -= 1;
      more = countBox(`+${fmtNum(total - n)}`);
    }
    const keyNow = JSON.stringify([birds.map((v) => v.id), n, ink, VW, horizon, surface.join(), gap, more]);
    if (keyNow === birdKey) return;
    birdKey = keyNow;
    for (const old of box.querySelectorAll('.kit-bird, .kit-more')) old.remove();
    // the ground under columns x0..x1: its highest point (the snow's bumps)
    const ground = (x0, x1) => {
      let g = horizon;
      for (let x = Math.max(0, x0); x <= Math.min(surface.length - 1, x1); x++) g = Math.min(g, surface[x]);
      return g;
    };
    const plan = n ? lay(n, end) : { groups: [], parts: [] };
    let i = 0;
    plan.groups.forEach((group, gi) => {
      const [a, z] = plan.parts[gi];
      const air = (z - a - widths(group)) / (group.length + 1);
      let x = a;
      for (const art of group) {
        const v = birds[i];
        const h = hash(i * 5 + v.id.length * 31);
        const flip = h > 0.5;
        x += air;
        const left = Math.round(x);
        // its feet on the ground (a mirrored sprite's feet are mirrored too)
        const feet = art.feet.map((f) => left + (flip ? art.w - 1 - f : f));
        const top = ground(Math.min(...feet), Math.max(...feet)) - art.h;
        const img = el('img', {
          class: ['spr', 'kit-bird', flip && 'is-flipped'], src: sillURL(art, ink), alt: '', 'aria-hidden': 'true',
          width: art.w, height: art.h, draggable: 'false', style: { '--w': art.w, '--h': art.h },
        });
        img.style.setProperty('--x', String(left));
        img.style.setProperty('--y', String(top));
        img.style.setProperty('--d', `${(-h * 3.4).toFixed(2)}s`);
        img.style.setProperty('--t', `${(2.8 + hash(i + 70) * 1.6).toFixed(2)}s`);
        box.append(img);
        x += art.w;
        i += 1;
      }
    });
    if (more) {
      const count = stackCount(`+${fmtNum(total - n)}`);
      const left = VW - 2 - more.w;
      count.classList.add('kit-more');
      count.style.setProperty('--x', String(left));
      count.style.setProperty('--y', String(ground(left, VW - 3) - more.h + 1));
      box.append(count);
    }
    onBirds?.(n);       // the picture's words name the birds that show
  }

  function resize() {
    if (measure()) rebuild();
  }

  const ro = 'ResizeObserver' in window ? new ResizeObserver(() => requestAnimationFrame(resize)) : null;
  ro?.observe(box);
  window.addEventListener('resize', () => requestAnimationFrame(resize));
  document.addEventListener('ws:pixelgrid', () => requestAnimationFrame(() => {
    W = 0;                  // the art pixel changed size: everything is drawn again
    resize();
  }));
  if ('IntersectionObserver' in window) {
    new IntersectionObserver((entries) => {
      onScreen = entries.some((e) => e.isIntersecting);
      loop();
    }).observe(box);
  }
  document.addEventListener('visibilitychange', () => loop());
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  reduce.addEventListener?.('change', () => {
    if (layers) draw(motion() ? performance.now() : 0);
    loop();
  });
  // "+14" is measured in its own type (countBox): the fonts may come in after the first draw
  // (until then a fallback face of another width stands in), so it is measured and placed again
  document.fonts?.ready?.then(() => placeBirds());
  document.fonts?.addEventListener?.('loadingdone', () => placeBirds());

  return {
    /** Show this look with these visitors ({ list, more } or null when unknown). */
    set(nextLook, nextBirds) {
      look = nextLook;
      birds = nextBirds || [];
      const k = JSON.stringify(look);
      measure();
      if (k !== key || !layers) {
        key = k;
        rebuild();
      } else {
        placeBirds();
      }
    },
  };
}

/* ----------------------------------------------------------------------
   the files
   ---------------------------------------------------------------------- */

const st = {
  json: null,           // now.json as it came (null: none)
  broken: false,        // the first read failed (a later failed read keeps what shows)
  visitors: null,       // { day, list: [{ id, name, shape }], snowDepth } or null when unknown
  idx: null,            // the species list and the log, for naming the last visitor: read
  log: null,            //   with today's files but kept apart from them (see readVisitors)
  sky: null,            // the reading as WindowSky.read gives it
  readAt: 0,
  freshAt: 0,           // when now.json was last asked for afresh
};

/** Today's visitors, one of each kind, newest first; null when the files are not there. */
async function readVisitors({ fresh = false } = {}) {
  const [today, log, idx] = await Promise.all([
    loadJSON('today.json', { strict: true, fresh }).then((data) => ({ data }), (error) => ({ error })),
    loadJSON('log.json', { fresh }),
    speciesIndex(),
  ]);
  // the names are kept even when today.json did not load: the fields' last visitor keeps its
  // name (a log that did not load keeps the last one: never a secret named too soon)
  if (idx) st.idx = idx;
  if (log) st.log = log;
  if (today.error) throw today.error;
  if (!today.data || !idx) return null;
  const seen = new Set();
  const list = [];
  for (const v of shownVisitors(today.data, log, idx)) {
    if (seen.has(v.species)) continue;
    seen.add(v.species);
    const name = shownSpecies(v.species, idx, log);
    list.push({ id: v.species, name, shape: speciesShape(v.species, idx, !!name) });
  }
  return { day: String(today.data.date || ''), list, snowDepth: num(today.data.weather?.snow_depth_in) };
}

function readNow({ fresh = false } = {}) {
  return loadJSON('now.json', { strict: true, fresh });
}

/** The moment the reading is read for: the demo's own (its files never change), else now. */
const atNow = () => (isDemo() && st.json?.generated ? st.json.generated : new Date());

/** The visitors to stand on the sill: today's only (the demo's day is its own). */
function sillBirds() {
  const v = st.visitors;
  if (!v) return null;
  const day = isDemo() ? v.day : todayKC();
  return v.day === day ? v.list : null;
}

/* ----------------------------------------------------------------------
   drawing the page from the files
   ---------------------------------------------------------------------- */

let scene = null;
let shownBirds = null;  // how many birds stand on the sill (the rest are "+14")
let said = null;        // what the picture's words were made from
let retry = null;
let weatherKey = null;
let weatherNode = null;

function drawWeather(sky) {
  const k = JSON.stringify([sky.weather, sky.sun.is_day]);
  if (k === weatherKey) return;
  weatherKey = k;
  const node = sky.weather ? weatherHud(sky.weather, { isDay: sky.sun.is_day }) : null;
  if (weatherNode && node) weatherNode.replaceWith(node);
  else {
    weatherNode?.remove();
    if (node) titleRow.append(node);
  }
  weatherNode = node;
}

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

function sceneWords(sky, look, list, standing) {
  const at = sky.colours === 'feed' ? sky.generated : atNow();
  let s = `the sky at ${fmtTime(at)}`;
  if (sky.colours === 'model') s += ', worked out from the clock';
  const bits = [];
  const text = sky.weather?.text ? String(sky.weather.text).trim().toLowerCase() : '';
  if (text) bits.push(text);
  // snow the picture draws and the weather's words leave out: falling (rain with snow in it,
  // which the feed calls snowing) or lying on the sill from before
  if (look.kind === 'snow' && !text.includes('snow')) bits.push('snowing');
  else if (look.snowy && look.kind !== 'snow') bits.push('snow on the ground');
  bits.push(sky.phase);
  if (look.sun && look.sun.alt > 0) {
    const height = look.sun.alt < 15 ? 'low ' : look.sun.alt > 40 ? 'high ' : '';
    bits.push(`the sun ${height}in the ${COMPASS[Math.round(pmod(look.sun.az, 360) / 45) % 8]}`);
  }
  s += `: ${bits.join(', ')}.`;
  if (list?.length) {
    const n = Math.min(standing ?? MAX_BIRDS, list.length);
    const names = list.slice(0, n).map((b) => b.name || 'a visitor');
    s += n ? ` on the sill: ${names.join(', ')}${list.length > n ? ` and ${fmtNum(list.length - n)} more` : ''}.`
      : ` ${fmtNum(list.length)} kinds of visitor on the sill.`;
  } else if (list) {
    s += ' no visitors on the sill.';
  }
  return s;
}

/** "12 min ago" for the reading. One made a little after this device's clock (a clock that is
 *  behind) is "just now", never "in 2 min", as on home. Its words hold together (no-break
 *  spaces), as the last words of the line under the sky do: a browser without text-wrap: pretty
 *  (firefox, safari before 26) never leaves "ago" or "today." alone on a line. */
function agoWords(sky) {
  const now = toDate(atNow()) || new Date();
  const made = toDate(sky.generated);
  return fmtRelative(made && made > now ? now : made, now).replace(/ /g, '\u00a0');
}

function statusWords(sky) {
  if (!sky.generated) {
    if (!st.broken) return 'no sky reading\u00a0yet.';
    return trying ? 'trying again.' : 'the sky reading did not load. try\u00a0again\u00a0soon.';   // never "try" / "again"
  }
  const ago = agoWords(sky);
  if (sky.stale) return `last reading ${ago}.`;
  const none = sky.today && sky.today.visitors === 0 ? ' no\u00a0visitors\u00a0yet\u00a0today.' : '';   // never "no" / "visitors"
  return `updated ${ago}.${none}`;
}

function drawStatus(sky) {
  const words = statusWords(sky);
  if (statusLine.textContent !== words) statusLine.textContent = words;
  statusLine.hidden = false;
  const want = st.broken && !sky.generated;
  if (want && !retry) {
    retry = button('try again', { kind: 'secondary', cls: 'kit-retry', onClick: () => tryAgain() });
    statusLine.after(retry);
  } else if (!want && retry) {
    const had = retry.contains(document.activeElement);
    retry.remove();
    retry = null;
    if (had) statusLine.focus({ preventScroll: true });
  }
}

function visitorWords(v) {
  if (!v) return 'none yet';
  // named only where the site may name it (never a secret not found yet). Without a name it is
  // "a visitor", and then never with a regular's name in front of it
  const name = v.species && st.idx ? shownSpecies(v.species, st.idx, st.log) : null;
  if (!name) return 'a visitor';
  // a regular by its name, as the cards say it ("Butterscotch the american goldfinch"); a
  // regular's number alone says nothing
  const who = typeof v.individual === 'string' && v.individual.trim() && !/^\d+$/.test(v.individual.trim()) ? v.individual.trim() : '';
  return who ? `${who} the ${name}` : name;
}

function drawFields(sky) {
  const dl = document.getElementById('kit-fields');
  if (!dl) return;
  const swatch = (hex) => [el('span', { class: 'kit-swatch', 'data-visual': '', style: { background: hex } }), el('span', {}, hex)];
  const w = sky.weather;
  const t = num(w?.temp_f);
  const wind = num(w?.wind_kmh);
  const observed = toDate(w?.observed);
  // no reading at all: the fields only the file can give say so, as age_min does ("none yet"
  // is for a reading that came and has nothing there). A short last word keeps to the word
  // before it (a no-break space), as on the line under the sky
  const gone = sky.generated ? null : st.broken ? 'did not\u00a0load' : 'no reading\u00a0yet';
  const n = num(sky.today?.visitors) ?? 0;
  const rows = [
    ['sky.top', swatch(sky.sky.top)],
    ['sky.bottom', swatch(sky.sky.bottom)],
    ['phase', sky.phase],
    ['colours', sky.colours === 'feed' ? 'feed' : 'model, from the\u00a0clock'],
    ...(w ? [
      ['weather.temp_f', t == null ? 'none yet' : `${Math.round(t)}°`],
      ['weather.text', String(w.text ?? '').trim().toLowerCase() || 'none yet'],
      ['weather.snowing', w.snowing === true ? 'yes' : w.snowing === false ? 'no' : 'none yet'],
      ...(wind == null ? [] : [['weather.wind_kmh', `${Math.round(wind)} km/h`]]),
      ...(observed ? [['weather.observed', fmtTime(observed)]] : []),
    ] : [['weather', gone ?? 'none right\u00a0now']]),
    ['last_visitor', gone ?? visitorWords(sky.last_visitor)],
    ['today.visitors', gone ?? `${fmtNum(n)} visitor${n === 1 ? '' : 's'}`],
    ['age_min', gone ?? `${sky.stale ? 'last reading' : 'updated'} ${agoWords(sky)}`],
  ];
  const k = JSON.stringify(rows.map(([a, b]) => [a, Array.isArray(b) ? b[1].textContent : b]));
  if (dl.dataset.key === k) return;
  dl.dataset.key = k;
  // a name may break after its dot ("weather." / "wind_kmh": kit.css), a name with no dot after
  // its underscore ("last_" / "visitor"), and a copied name has no extra character in it (a
  // <wbr>, not a zero-width space)
  const nameCode = (name) => {
    const parts = (name.includes('.') ? name.match(/[^.]*\.?/g) : name.match(/[^_]*_?/g)).filter(Boolean);
    return el('code', {}, parts.map((part, i) => (i < parts.length - 1 ? [part, el('wbr')] : part)));
  };
  dl.replaceChildren(...rows.flatMap(([name, value]) => [
    el('dt', {}, nameCode(name)),
    el('dd', {}, value),
  ]));
  fitFields();
  // above the list: no reading at all (the values are the script's own, from the clock)
  const note = document.getElementById('kit-fields-note');
  const words = !sky.generated ? (st.broken ? 'the reading did not\u00a0load.' : 'no reading\u00a0yet.') : '';
  if (words && !note) dl.before(el('p', { id: 'kit-fields-note', class: 'kit-fields-note' }, words));
  else if (note && !words) note.remove();
  else if (note && note.textContent !== words) note.textContent = words;
}

/** The picture's words: what it shows, the birds that stand on the sill by name. */
function say() {
  if (!said) return;
  room.setAttribute('role', 'img');
  const words = sceneWords(said.sky, said.look, said.list, shownBirds);
  if (room.getAttribute('aria-label') !== words) room.setAttribute('aria-label', words);
}

function draw() {
  const sky = Sky.read(st.json, { at: atNow(), since: st.sky });
  st.sky = sky;
  const list = sillBirds();
  const look = lookOf(sky, st.json, list ? st.visitors : null);
  drawWeather(sky);
  drawStatus(sky);
  said = { sky, look, list };
  scene.set(look, list);
  say();
  const plaque = fmtTime(sky.colours === 'feed' ? sky.generated : atNow());
  let cap = room.parentElement.querySelector(':scope > .caption');
  if (!cap) {
    // the plaque the kit's photoFrame hangs, in a plain div (the room's words already say the time)
    cap = el('div', { class: 'caption', 'aria-hidden': 'true' }, el('span', { class: 'lbl' }));
    room.after(cap);
  }
  if (cap.firstChild.textContent !== plaque) cap.firstChild.textContent = plaque;
  drawFields(sky);
  return sky;
}

/* ----------------------------------------------------------------------
   reading the files again (a page left open), and "try again"
   ---------------------------------------------------------------------- */

let readingNow = null;  // the read under way (a promise): a second one waits for it
let mine = false;       // this page is the one telling the others it read today's files
let trying = false;     // "try again" was pressed and its read has not answered yet
const FRESH_GAP = 10e3; // core's loadJSON shares a fresh read for 10 s: a try sooner gets its answer

function refresh({ visitorsToo = false } = {}) {
  if (!scene) return Promise.resolve();
  if (isDemo()) {
    draw();
    return Promise.resolve();
  }
  readingNow ??= (async () => {
    try {
      let json = st.json;
      try {
        st.freshAt = Date.now();
        json = await readNow({ fresh: true });
        st.broken = false;
      } catch (err) {
        if (isQA()) console.warn('kit: now.json did not load again', err);
      }
      const before = st.sky;
      const next = Sky.read(json, { at: new Date(), since: before });
      const dayTurned = st.visitors && st.visitors.day !== todayKC();
      st.json = json;
      if (visitorsToo || dayTurned || next.changes.includes('visitor') || !st.visitors) {
        try {
          st.visitors = await readVisitors({ fresh: true });
          mine = true;
          document.dispatchEvent(new CustomEvent('ws:reread'));
        } catch (err) {
          if (isQA()) console.warn('kit: today\'s files did not load again', err);
        } finally {
          mine = false;
        }
      }
      draw();
    } finally {
      st.readAt = Date.now();
    }
  })().finally(() => {
    readingNow = null;
  });
  return readingNow;
}

/** "try again": the line says "trying again." until the answer. A read already on its way
 *  answers first; a press within 10 s of the last read waits out the rest of them (it would get
 *  that read's answer again), never longer (a clock put back), and presses while a try is on its
 *  way join it. Still nothing: a toast says so (the focus stays on the key); a reading: the line
 *  gets the focus (drawStatus). */
async function tryAgain() {
  if (trying) return;
  trying = true;
  drawStatus(st.sky);
  try {
    // twice at most: a 5-minute read may start (and fail) while the first wait runs
    for (let i = 0; i < 2 && st.broken; i++) {
      await readingNow;
      const wait = Math.min(st.freshAt + FRESH_GAP - Date.now(), FRESH_GAP);
      if (!st.broken || wait < 0) break;
      await new Promise((done) => setTimeout(done, wait + 50));
    }
    await readingNow;
    if (st.broken) await refresh({ visitorsToo: true });
  } finally {
    trying = false;
  }
  if (!st.sky.generated) {
    drawStatus(st.sky);
    if (st.broken) toast('it still did not\u00a0load.');   // one line on a phone, as a toast is made for
  }
}

/** Between reads: the words ("12 min ago") and a stale sky follow the clock. */
function tick() {
  if (scene && st.sky) draw();
}

setInterval(() => {
  if (document.visibilityState === 'hidden' || !scene) return;
  if (!isDemo() && Date.now() - st.readAt >= READ_EVERY) refresh();
  else tick();
}, 60e3);
document.addEventListener('ws:daychange', () => refresh({ visitorsToo: true }));
document.addEventListener('ws:reread', () => {
  if (mine || !scene) return;
  readVisitors().then((v) => {
    st.visitors = v;
    draw();
  }, (err) => {
    if (isQA()) console.warn('kit: today\'s files did not load', err);
  });
});
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    hiddenAt = Date.now();
    return;
  }
  if (hiddenAt && Date.now() - hiddenAt >= READ_EVERY) refresh();
  else tick();
  hiddenAt = 0;
});
window.addEventListener('pageshow', (e) => {
  if (e.persisted) refresh({ visitorsToo: true });
});

/* ----------------------------------------------------------------------
   the first read
   ---------------------------------------------------------------------- */

function showBroken(err) {
  console.error(err);
  // never half a picture: the sky's column says so, the folder's words stay
  room.closest('.stack')?.replaceChildren(panel({}, emptyState('this page did not load. try again soon.', {
    picture: 'sleepy-bird',
    action: button('try again', { kind: 'secondary', onClick: () => location.reload() }),
  })));
}

(async () => {
  const [nowGot, visitors] = await Promise.all([
    readNow().then((data) => ({ data }), (error) => ({ error })),
    readVisitors().catch((err) => {
      if (isQA()) console.warn('kit: today\'s files did not load', err);
      return null;
    }),
  ]);
  st.json = nowGot.data ?? null;
  st.broken = !!nowGot.error;
  if (nowGot.error && isQA()) console.warn('kit: now.json did not load', nowGot.error);
  st.visitors = visitors;
  st.readAt = Date.now();
  scene = makeScene(room, {
    onBirds: (n) => {
      shownBirds = n;
      say();
    },
  });
  draw();
})().catch(showBroken);
