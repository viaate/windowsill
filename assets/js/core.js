/**
 * windowsill · core.js
 * The shared plumbing every page uses (plain ES module, no dependencies):
 *   pixel grid       keeps --px, --photo-px and the font pixels --fp1..--fp4 on whole device
 *                    pixels (SPEC §8.3), on load, resize and zoom
 *   loadJSON(name)   data/<name> once the site is live (null when that file is missing);
 *                    data/demo/<name> before the first publish or with ?demo=1 (a "demo data"
 *                    tag then hangs at the top-left). Never a mix of the two.
 *   mountChrome()    the nav (desktop bar / phone bar + "more" sheet), the lakeside footer, clouds
 *   sprite(name)     one of the pixel-art PNGs in assets/img/px/, as an <img class="spr">
 *   time helpers     always Kansas City time (America/Chicago)
 *   seasons, rarity and species helpers (SPEC §3), tiny DOM helpers (el, qs, qsa)
 *
 * URL switches for testing (the first three stay on while you click around the site):
 *   ?demo=1   always use data/demo/
 *   ?empty=1  pretend nothing is published yet: loadJSON() gives null for every file
 *   ?qa=1     after load, console.error() each layout problem found (see runQA at the bottom)
 *   ?live=STATE  demo only, home page: show the live view as STATE without any network
 *                (live | stopped | limit | waiting | paused | asleep | off | busy | offline)
 *
 *   import { mountChrome, loadJSON, sprite } from './assets/js/core.js';
 */
import { SPRITES } from '../img/px/sprites.js';

/* ======================================================================
   Paths + URL switches
   ====================================================================== */

/** The site root (the folder with index.html), worked out from this file's own address,
 *  so it is right on any sub-path (GitHub Pages serves us from /windowsill/). */
export const ROOT = new URL('../../', import.meta.url);

/** Absolute URL for a path relative to the site root: rootURL('media/a.jpg').
 *  Already-absolute URLs (https:, data:, blob:) come back unchanged. */
export function rootURL(path = '') {
  if (path == null) return '';
  const p = String(path);
  if (/^[a-z][a-z0-9+.-]*:/i.test(p) || p.startsWith('//')) return p;
  return new URL(p.replace(/^\.?\/+/, ''), ROOT).href;
}

const PARAMS = new URLSearchParams(location.search);
const flag = (name) => /^(1|true|yes)$/i.test(PARAMS.get(name) || '');
const FORCE_DEMO = flag('demo');
const EMPTY = flag('empty');
const QA = flag('qa');

/** Link to another page of the site. Keeps ?demo, ?empty and ?qa on while you click around.
 *  navHref('entry.html?id=blue-jay') */
export function navHref(path) {
  const url = new URL(rootURL(path));
  if (url.origin !== ROOT.origin) return url.href;   // other sites get the link as it is
  for (const key of ['demo', 'empty', 'qa']) {
    const v = PARAMS.get(key);
    if (v && !url.searchParams.has(key)) url.searchParams.set(key, v);
  }
  return url.href;
}

/** True when ?empty=1 is set (a fresh install with no data yet). */
export const isEmpty = () => EMPTY;
/** True when ?qa=1 is set. */
export const isQA = () => QA;

/* ======================================================================
   The pixel grid (SPEC §8.3)
   One art pixel = 2 CSS px below 700px wide, 3 from 700px, rounded to whole device pixels
   (round(base × devicePixelRatio) / devicePixelRatio) so 125 % / 150 % Windows scaling and
   phones stay crisp. The font pixels --fp1..--fp4 (1-4 CSS px) are whole device pixels too,
   so every stroke of a letter is the same width. Rounding may move a size a little, but a
   font pixel never shrinks by more than 15 %: at 125 % the 1 px font pixel becomes 2 device
   pixels (1.6 CSS px) rather than 1 (0.8), so small labels grow with the zoom like the art
   does (at 110 % nothing moves: art and type stay 3 and 1 device pixels). --dev is one
   device pixel, for rounding positions in site.css. site.css has the same values for
   before this runs.
   ====================================================================== */

const snap = (base, dpr) => Math.max(1, Math.round(base * dpr)) / dpr;
const snapFont = (n, dpr) => {
  const exact = n * dpr;                              // device pixels it should be
  let dp = Math.max(1, Math.round(exact));
  if (dp < exact * 0.85) dp = Math.ceil(exact);       // never more than 15 % smaller
  return dp / dpr;
};
let gridKey = '';

/** Set --px, --photo-px, --fp1..--fp4 and --dev for the current window. Runs by itself on
 *  load, resize and zoom; fires a 'ws:pixelgrid' event on document when anything changed. */
export function applyPixelGrid() {
  const dpr = window.devicePixelRatio || 1;
  const base = window.innerWidth >= 700 ? 3 : 2;
  const px = snap(base, dpr);
  const key = `${dpr}|${base}`;
  if (key === gridKey) return;
  gridKey = key;
  const s = document.documentElement.style;
  s.setProperty('--px', `${px}px`);
  s.setProperty('--photo-px', `${px}px`);
  for (const n of [1, 2, 3, 4]) s.setProperty(`--fp${n}`, `${snapFont(n, dpr)}px`);
  s.setProperty('--dev', `${1 / dpr}px`);
  document.dispatchEvent(new CustomEvent('ws:pixelgrid', { detail: { px, dpr } }));
}

/** One art pixel in CSS px right now (2, 3, or the snapped value). */
export function pixelSize() {
  return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--px')) || 2;
}

/** One photo pixel in CSS px right now. */
export function photoPixelSize() {
  return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--photo-px')) || pixelSize();
}

function watchPixelGrid() {
  applyPixelGrid();
  window.addEventListener('resize', applyPixelGrid);
  // moving the window to another screen changes the ratio without always resizing
  const watchRatio = () => {
    const mq = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    mq.addEventListener('change', () => {
      applyPixelGrid();
      watchRatio();
    }, { once: true });
  };
  watchRatio();
}
watchPixelGrid();

/* 1-bit text: an SVG filter that cuts each text pixel to fully on or fully off (Windows draws
   grey edge pixels around letters otherwise). site.css uses it once <html> has the class
   px-text, so a missing filter can never hide any text.
   #px-text-lt is a stricter cut for light words on a dark tag: a pixel stays only where it is
   at least 2/3 covered. At 100 % zoom the plain cut fills the one-pixel gaps between thin cream
   letters ("Gerald" ends in a block, "III" in a bar); at 125 % and up both cuts look the same. */
const PX_TEXT_FILTER = '<svg width="0" height="0" aria-hidden="true" focusable="false" '
  + 'style="position:absolute;width:0;height:0;overflow:hidden">'
  + '<filter id="px-text" x="-0.5" y="-0.5" width="2" height="2" color-interpolation-filters="sRGB">'
  + '<feComponentTransfer><feFuncA type="discrete" tableValues="0 1"/></feComponentTransfer>'
  + '</filter>'
  + '<filter id="px-text-lt" x="-0.5" y="-0.5" width="2" height="2" color-interpolation-filters="sRGB">'
  + '<feComponentTransfer><feFuncA type="discrete" tableValues="0 0 1"/></feComponentTransfer>'
  + '</filter></svg>';

function addPixelTextFilter() {
  if (document.getElementById('px-text')) return;
  const holder = document.createElement('div');
  holder.innerHTML = PX_TEXT_FILTER;   // a fixed string, no data in it
  document.body.prepend(holder.firstChild);
  document.documentElement.classList.add('px-text');
  watchTextSnap();
}

/* Text on whole device pixels. The filter above cuts each letter's edge pixels to on or off.
   When a line starts between two device pixels every edge is half covered, so some strokes
   come out a pixel thinner than others. After each layout change, snapText() nudges every
   bit of filtered text sideways by less than one device pixel, so its first letter starts
   on a whole device pixel. Only boxes of pure text move (a .lbl, a word, a heading): a nudged
   sprite or 9-slice would go blurry, so builders keep words in their own element.
   The list matches the filter list in site.css, plus the words of a name (.w) and outlined
   text (.ol). */
const SNAP_TEXT = 'p, h1, h2, h3, h4, label, td, th, dt, dd, figcaption, .lbl, .w, .ol, .slot-name, '
  + '.badge-label, .badge-progress, .meter-text, .season-name, .chat-time, .chat-words, .info-name, '
  + '.info-meta, .pixel-axis > span, .footer-note, .pager-count';
const nudged = new Set();
let snapQueued = 0;

/** The first visible letter inside n (not screen-reader-only text). */
function firstLetter(n) {
  const walk = document.createTreeWalker(n, NodeFilter.SHOW_TEXT, {
    acceptNode: (t) => (/\S/.test(t.data) && !t.parentElement.closest('.sr-only') ? 1 : 3),
  });
  const t = walk.nextNode();
  if (!t) return null;
  const range = document.createRange();
  const i = t.data.search(/\S/);
  range.setStart(t, i);
  range.setEnd(t, i + 1);
  return range.getClientRects()[0] || null;
}

/** Can this box move by part of a pixel without blurring anything? (text only: no sprite,
 *  canvas or 9-slice in it) */
function pureText(n, cs) {
  if (cs.borderImageSource !== 'none' || cs.backgroundImage !== 'none') return false;
  return !n.querySelector('img, canvas, svg, video, .tag, .btn, .slot');
}

/** Nudge every bit of filtered text onto whole device pixels (see above). Runs by itself. */
export function snapText() {
  snapQueued = 0;
  if (!document.documentElement.classList.contains('px-text')) return;
  const dpr = window.devicePixelRatio || 1;
  // 1. undo the last nudges, so everything is measured where the layout put it
  for (const n of nudged) n.style.removeProperty(n.dataset.snap === 'left' ? 'left' : 'translate');
  nudged.clear();
  // 2. measure (outer boxes first: a box's nudge also moves the text boxes inside it)
  const moves = new Map();
  for (const n of document.body.querySelectorAll(SNAP_TEXT)) {
    const cs = getComputedStyle(n);
    if (cs.display === 'none' || cs.display === 'contents' || !pureText(n, cs)) continue;
    const inline = cs.display === 'inline';
    if (inline && cs.position !== 'static' && n.dataset.snap !== 'left') continue;
    const r = firstLetter(n);
    if (!r) continue;
    let moved = 0;
    for (let p = n.parentElement; p; p = p.parentElement) moved += moves.get(p) || 0;
    const x = r.left + moved;
    const dx = Math.round(x * dpr) / dpr - x;
    if (Math.abs(dx) > 0.001) moves.set(n, dx);
  }
  // 3. nudge: translate for boxes, position: relative + left for inline text
  for (const [n, dx] of moves) {
    if (getComputedStyle(n).display === 'inline') {
      n.dataset.snap = 'left';
      n.style.position = 'relative';
      n.style.left = `${dx.toFixed(4)}px`;
    } else {
      n.style.translate = `${dx.toFixed(4)}px 0`;
    }
    nudged.add(n);
  }
}

function queueSnap() {
  if (!snapQueued) snapQueued = requestAnimationFrame(snapText);
}

function watchTextSnap() {
  queueSnap();
  document.fonts?.ready.then(queueSnap);
  document.fonts?.addEventListener('loadingdone', queueSnap);
  window.addEventListener('resize', queueSnap);
  document.addEventListener('ws:pixelgrid', queueSnap);
  document.addEventListener('load', queueSnap, true);   // an image arriving can move text
  // anything built, shown or picked later (not 'style': snapText sets that itself)
  new MutationObserver(queueSnap).observe(document.body, {
    childList: true, subtree: true, characterData: true, attributes: true,
    attributeFilter: ['class', 'hidden', 'open', 'aria-pressed', 'aria-selected', 'aria-expanded', 'aria-current'],
  });
}

if (document.body) addPixelTextFilter();
else document.addEventListener('DOMContentLoaded', addPixelTextFilter, { once: true });

/* Phones: site.css turns off the browser's own tap highlight (a blue or grey box over the pixel
   art). This empty listener lets iPhone Safari show the kit's own pressed look (:active) on a
   tap instead. */
document.addEventListener('touchstart', () => {}, { passive: true });

/* ======================================================================
   Data loading
   ====================================================================== */

const jsonCache = new Map();
const jsonFreshAt = new Map();   // when each file was last asked for with { fresh: true }
let demoUsed = FORCE_DEMO && !EMPTY;
let liveCheck = null;

/** True once any demo data has been used on this page (or ?demo=1 is set). */
export function isDemo() {
  return demoUsed;
}

const LIVE_SWITCH = ['live', 'stopped', 'limit', 'waiting', 'paused', 'asleep', 'off', 'busy', 'offline'];

/** ?live=STATE while the page shows demo data: what the home page's live view is made to show
 *  ('' otherwise, and for any other value). Never carried to other pages (navHref leaves it).
 *  Call it once the page's data has loaded: only then is isDemo() sure (the stub site.json
 *  turns it on when loadJSON() falls back to the demo files). */
export function forcedLive() {
  const v = (PARAMS.get('live') || '').trim().toLowerCase();
  return demoUsed && LIVE_SWITCH.includes(v) ? v : '';
}

/** Is this page inside a frame of another site? GitHub Pages can't send a header that forbids
 *  framing (and a <meta> can't set one), so another site could frame the home page and crop it
 *  to the live picture: the live view never starts there (SPEC section 11). The page itself
 *  still shows. A frame of the site's own pages (tools/dev/pageshot.py's wrapper) is fine. */
export function framedByOthers() {
  try {
    for (let w = window; w !== w.parent; w = w.parent) {
      if (w.parent.location.origin !== location.origin) return true;
    }
    return false;
  } catch {
    return true;   // another site's page can't even be read
  }
}

/* { data } when the file came, { missing: true } for 404 / 403 / 410 (not published), and
   { error } for anything else (a server error, offline, a file that is not JSON) */
async function fetchJSON(url) {
  try {
    // no-cache = always ask the server, but happily reuse the copy if it hasn't changed
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) return [403, 404, 410].includes(res.status) ? { missing: true } : { error: new Error(`${res.status} for ${url}`) };
    return { data: await res.json() };
  } catch (error) {
    return { error };
  }
}

/** Is the site live? data/site.json is written on every real publish, so only that one file
 *  is probed. Until then the repo's own site/data/site.json is a stub with "demo": true (the
 *  server never publishes it), so a local preview logs no 404 for it. */
function realSite() {
  if (FORCE_DEMO) return Promise.resolve(undefined);
  liveCheck ??= (async () => {
    try {
      const res = await fetch(rootURL('data/site.json'), { cache: 'no-cache' });
      if (!res.ok) return res.status >= 500 ? {} : undefined;   // 404 (403 on some hosts): not published yet
      // the file is there but not readable JSON (cut short mid-upload, say): count the site as
      // live, so made-up demo visitors never show on the real site
      return await res.json().catch(() => ({}));
    } catch {
      return {};   // offline or blocked: count the site as live rather than show made-up visitors
    }
  })();
  return liveCheck;
}

/**
 * Load a published JSON file: loadJSON('log.json'), loadJSON('sightings/2026-12.json').
 * Live site (data/site.json without "demo": true): data/<path>, or null when that file is
 * missing; demo files are never mixed in. Before the first publish (no data/site.json, or the
 * stub) and with ?demo=1: data/demo/<path>, and the "demo data" tag shows. Cached per page.
 * Resolves to null when there is nothing (never throws), and always to null with ?empty=1.
 * strict: true tells "not published yet" from "broken": null only for a missing file (404,
 * 403, 410), and it rejects on a server error, no connection or a file that is not JSON, so a
 * page can say "did not load, try again" instead of "nothing yet".
 *   loadJSON('noon/index.json', { strict: true }).then(show, showBroken)
 * fresh: true asks the server again instead of using this page's copy (a page left open: see
 * 'ws:daychange'). Calls within 10 s of a fresh one share it, so the header and the page never
 * fetch the same file twice for one refresh.
 *   loadJSON('today.json', { fresh: true })
 */
export function loadJSON(path, { strict = false, fresh = false } = {}) {
  if (EMPTY) return Promise.resolve(null);
  const clean = String(path).replace(/^\.?\/+/, '').replace(/^data\/(?!demo\/)/, '');
  if (fresh && Date.now() - (jsonFreshAt.get(clean) ?? 0) >= 10_000) {
    jsonCache.delete(clean);
    jsonFreshAt.set(clean, Date.now());
  }
  if (!jsonCache.has(clean)) {
    jsonCache.set(clean, (async () => {
      const site = await realSite();
      const live = !!site && site.demo !== true;
      let got;
      if (live) {
        got = clean === 'site.json' ? { data: site } : await fetchJSON(rootURL(`data/${clean}`));
      } else {
        got = await fetchJSON(rootURL(`data/demo/${clean}`));
        if ('data' in got) markDemo();
      }
      if (got.data && got.data.demo === true) markDemo();
      return got;
    })());
  }
  return jsonCache.get(clean).then((got) => {
    if (strict && got.error) throw got.error;
    return got.data ?? null;
  });
}

function markDemo() {
  demoUsed = true;
  whenReady(showDemoTag);
}

/** The "demo data" tag: hangs from the top of the page at the left, links to about.html#demo. */
function showDemoTag() {
  if (document.querySelector('.demo-tag')) return;
  document.documentElement.dataset.demo = 'true';   // site.css makes room for the tag
  const tag = el('a', {
    class: 'tag-link demo-tag',
    href: navHref('about.html#demo'),
    title: FORCE_DEMO ? 'demo mode is on (?demo=1)' : 'nothing real is published yet, so these are made-up visitors',
  }, el('span', { class: 'tag' }, el('span', { class: 'lbl' }, 'demo data')));
  const header = document.querySelector('header[data-chrome]');
  if (header) header.after(tag);
  else document.body.prepend(tag);
}

function whenReady(fn) {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn, { once: true });
  else fn();
}

/* ======================================================================
   Site settings (data/site.json)
   ====================================================================== */

const SITE_DEFAULTS = {
  title: 'windowsill',
  tagline: 'a logbook of every visitor to one window',
  place: 'Kansas City',
  timezone: 'America/Chicago',
  // missing = on. The server sets one to false to hide that extra from the nav.
  features: { windowdle: true, snow: true, sky: true, wrapped: true, kit: true, shorts: true },
  youtube: { channel_url: '', latest_short_ids: [] },
  // the live view (SPEC section 11): { url, fps } when it is set up (normalizeLive), else null
  live: null,
};
let sitePromise = null;

/** data/site.json merged over safe defaults (never null). */
export function getSite() {
  sitePromise ??= loadJSON('site.json').then((s) => normalizeSite(s));
  return sitePromise;
}

function normalizeSite(s) {
  const site = { ...SITE_DEFAULTS, ...(s || {}) };
  site.features = { ...SITE_DEFAULTS.features, ...(s?.features || {}) };
  site.youtube = { ...SITE_DEFAULTS.youtube, ...(s?.youtube || {}) };
  site.live = normalizeLive(s?.live);
  site.season ??= seasonOf(new Date());
  site.season_label ??= seasonLabel(seasonKey(new Date()));
  return site;
}

// hosts on the visitor's own machine or network, whatever the scheme: any IP address (the URL
// parser writes IPv4 as dotted digits, IPv6 in brackets), a name without a dot or ending in a
// dot, and names that only mean something on a local network (publish.py refuses them too)
const OWN_MACHINE = /^(\[.*\]|[\d.]+|[^.]+|.*\.|(.+\.)?(localhost|local|lan|internal|intranet|private|corp|home|home\.arpa|localdomain))$/i;

/** site.live: { url, fps } when the live view is set up, else null. url: https://<name>/
 *  (no port), or - only on a page that is itself served from 127.0.0.1 / localhost (local
 *  tests) - http://127.0.0.1:<port>/ / http://localhost:<port>/; nothing after the /.
 *  The public site never sends visitors' browsers to their own machine. */
function normalizeLive(v) {
  if (!v || typeof v !== 'object') return null;
  let u;
  try { u = new URL(String(v.url)); } catch { return null; }
  const isLocal = (h) => h === '127.0.0.1' || h === 'localhost';
  const local = isLocal(location.hostname) && u.protocol === 'http:' && isLocal(u.hostname);
  if (u.protocol !== 'https:' && !local) return null;
  if (!local && u.port) return null;
  if (u.username || u.password || u.search || u.hash || u.pathname !== '/') return null;
  // https://127.0.0.1/ and the like are the visitor's own machine too: local pages only
  if (OWN_MACHINE.test(u.hostname) && !isLocal(location.hostname)) return null;
  const fps = Number(v.fps);
  return { url: u.href, fps: Number.isFinite(fps) ? Math.min(5, Math.max(0.5, fps)) : 2 };
}

/* ======================================================================
   Site chrome: header + desktop hotbar, phone nav + "more" sheet, signpost footer, clouds
   ====================================================================== */

/** The four main pages (desktop hotbar + phone nav). icon = sprite name. */
export const PAGES = [
  { key: 'home', href: 'index.html', label: 'home', icon: 'home' },
  { key: 'logbook', href: 'logbook.html', label: 'logbook', icon: 'logbook' },
  { key: 'regulars', href: 'regulars.html', label: 'regulars', icon: 'regulars' },
  { key: 'timelapse', href: 'timelapse.html', label: 'timelapse', icon: 'timelapse' },
];

/** The extras that have a page on the site, one key per line. Add an extra's key here when its
 *  page ships; until then no menu, sheet or footer links to it. (about is a core page: always in.)
 *  Keys: 'windowdle' 'snow' 'sky' 'wrapped' 'kit' 'cards' 'peep' */
export const BUILT_EXTRAS = [
  'sky',
  'snow',
  'windowdle',
  'peep',
  'wrapped',
  'cards',
  'kit',
];

/** The extras (desktop "extras" menu + phone "more" sheet). `feature` = site.json features key;
 *  `built` = the page exists (about, or a key in BUILT_EXTRAS). */
export const EXTRAS = [
  { key: 'windowdle', feature: 'windowdle', href: 'windowdle.html', label: 'windowdle', icon: 'windowdle' },
  { key: 'snow', feature: 'snow', href: 'snow.html', label: 'snow', icon: 'snow' },
  { key: 'sky', feature: 'sky', href: 'sky.html', label: 'sky clock', icon: 'sky' },
  { key: 'wrapped', feature: 'wrapped', href: 'wrapped.html', label: 'wrapped', icon: 'wrapped' },
  { key: 'kit', feature: 'kit', href: 'kit.html', label: 'real-sky kit', icon: 'kit' },
  { key: 'cards', feature: 'cards', href: 'cards.html', label: 'cards', icon: 'cards' },
  { key: 'peep', feature: 'peep', href: 'peep.html', label: 'pixel peep', icon: 'peep' },
  { key: 'about', feature: null, href: 'about.html', label: 'about', icon: 'about' },
].map((x) => ({ ...x, built: x.key === 'about' || BUILT_EXTRAS.includes(x.key) }));

const PAGE_ALIASES = {
  '': 'home', index: 'home', entry: 'logbook', species: 'logbook',
  regular: 'regulars', individual: 'regulars',
};
/* pages that are not in the nav at all (they still get the chrome) */
const OFF_NAV = ['styleguide', 'silhouettes'];

/* 'entry.html?id=x' -> 'entry' (the page's own name, before PAGE_ALIASES) */
function pageName(k) {
  return String(k ?? '').toLowerCase().trim().replace(/[?#].*$/, '').replace(/^.*\//, '').replace(/\.html?$/, '');
}

function pageKey(k) {
  const s = pageName(k);
  return PAGE_ALIASES[s] ?? s;
}

/** The extras to link to: built, and not switched off in site.json (`features.<key>: false`).
 *  enabledExtras(await getSite()) -> [{ key: 'about', href: 'about.html', ... }] */
export function enabledExtras(site) {
  return EXTRAS.filter((x) => x.built && (!x.feature || site?.features?.[x.feature] !== false));
}

let chromeState = null;

/**
 * Builds the shared chrome around <main>: fills <header data-chrome> and <footer data-chrome>
 * (creating them if the page forgot), adds the phone nav and the drifting clouds.
 *   active  page key: 'home' 'logbook' 'entry' 'regulars' 'regular' 'timelapse' 'about' (or a
 *           later extra: 'windowdle' ...). entry lights up logbook, regular lights up regulars,
 *           about (and every extra) the "extras" key and "more". Leave it out to use
 *           <body data-page> or the file name.
 *   site    pass site.json data you already have (skips loading it)
 *   today   pass today.json data you already have, or false to hide the "♥ 14 today" readout
 * Returns a Promise of the site settings.
 */
export function mountChrome({ active, site, today } = {}) {
  const asked = active ?? document.body.dataset.page ?? location.pathname;
  const key = pageKey(asked);
  // the nav key of this very page says aria-current="page"; on a page under it (an entry under
  // the logbook, a regular under regulars) it says "true": the section you are in
  const current = pageName(asked) === key || pageName(asked) === '' || pageName(asked) === 'index' ? 'page' : 'true';
  if (QA && !PAGES.some((p) => p.key === key) && !EXTRAS.some((x) => x.key === key) && !OFF_NAV.includes(key)) {
    console.error(`qa: mountChrome: unknown page key "${key}" (no nav entry lights up)`);
  }
  const main = document.querySelector('main');
  if (main && !main.id) main.id = 'main';
  let header = document.querySelector('header[data-chrome]');
  if (!header) document.body.prepend(header = el('header', { 'data-chrome': '' }));
  let footer = document.querySelector('footer[data-chrome]');
  if (!footer) document.body.append(footer = el('footer', { 'data-chrome': '' }));
  chromeState = { key, current, site: site ? normalizeSite(site) : null };

  renderHeader(header, key);
  renderPhoneNav(header, key);
  if (demoUsed) whenReady(showDemoTag);   // ?demo=1 shows the tag straight away
  renderFooter(footer);
  mountClouds();
  ensureToastRegion();
  hydrate(document);
  fillExtras(chromeState.site, key);
  hudGiven = today;
  showVisitors();
  watchLeftOpen();
  // the scripts ran and the chrome is built: the page's static "did not load" panel
  // (docs/ui-kit.md §1) never shows. Not before: if building it fails, the panel can still show.
  document.getElementById('did-not-load')?.remove();

  const ready = chromeState.site ? Promise.resolve(chromeState.site) : getSite();
  return ready.then((s) => {
    chromeState.site = s;
    fillExtras(s, key);
    fillFooter(s);
    return s;
  });
}

/** Cream text in a hard outline one font pixel thick (stack counts, HUD, titles): returns
 *  <span class="ol" data-ol="...">. site.css draws the outline; data-ol lets it draw it crisp.
 *  A point between digits ("1.4 in", "1.2m") would vanish in the outline ("14 in"): that text
 *  comes back as <span class="ol-run"> with the point in its own piece, one font pixel of air
 *  each side, and the whole words once for screen readers. */
export function outlined(text, { cls, drop = false } = {}) {
  const t = String(text ?? '');
  const piece = (s, more) => el('span', { class: ['ol', drop && 'has-drop', more], 'data-ol': s }, s);
  if (!/\d\.\d/.test(t)) return piece(t, cls);
  // '1.4 in' -> ['1', '.', '4 in']. No lookbehind: Safari before 16.4 cannot read it, and one
  // such regex stops every script on the page
  const parts = [];
  let from = 0;
  for (const m of t.matchAll(/\d(\.)(?=\d)/g)) {
    const at = m.index + 1;
    parts.push(t.slice(from, at), '.');
    from = at + 1;
  }
  parts.push(t.slice(from));
  return el('span', { class: ['ol-run', cls] },
    el('span', { class: 'sr-only' }, t),
    el('span', { 'aria-hidden': 'true' }, parts.filter(Boolean).map((s) => piece(s, s === '.' ? 'ol-dot' : null))));
}

function wordmark() {
  return el('a', { class: 'wordmark', href: navHref('index.html') },
    sprite('window'), outlined('windowsill', { drop: true }));
}

/* The desktop bar (1100px and up): wordmark, the pages as a hotbar of keys (sprite + name,
   the current page with the teal ring), the extras key that opens a small menu, the HUD. */
function renderHeader(header, key) {
  header.classList.add('site-header');
  const extrasOn = EXTRAS.some((x) => x.key === key);
  // lit on about (and every extra): it says so, the way logbook says it on an entry
  const extrasBtn = el('button', {
    type: 'button', class: ['top-tab', extrasOn && 'is-active'],
    'aria-expanded': 'false', 'aria-controls': 'extras-menu', 'aria-current': extrasOn ? 'true' : null,
  }, sprite('more'), el('span', { class: 'lbl' }, 'extras'));
  const menu = el('div', { class: 'menu', id: 'extras-menu', hidden: true },
    el('div', { class: 'tray' }, el('ul', { class: 'slot-grid more-grid', 'data-extras': 'menu', 'aria-label': 'extras' })));

  header.replaceChildren(
    el('a', { class: 'btn skip-link', href: '#main' }, el('span', { class: 'lbl' }, 'skip to the page')),
    el('div', { class: 'top-bar' },
      wordmark(),
      el('nav', { class: 'top-nav', 'aria-label': 'main' },
        el('ul', { class: 'top-tabs hotbar' },
          PAGES.map((p) => el('li', {},
            el('a', { class: 'top-tab', href: navHref(p.href), 'aria-current': p.key === key ? chromeState.current : null },
              sprite(p.icon), el('span', { class: 'lbl' }, p.label)))),
          el('li', {}, extrasBtn, menu))),
      el('span', { class: 'hud', 'data-visitors': '', hidden: true })));

  const setOpen = (open, { focusButton = false } = {}) => {
    menu.hidden = !open;
    extrasBtn.setAttribute('aria-expanded', String(open));
    if (!open && focusButton) extrasBtn.focus();
  };
  extrasBtn.addEventListener('click', () => setOpen(menu.hidden));
  document.addEventListener('click', (e) => {
    if (!menu.hidden && !menu.contains(e.target) && !extrasBtn.contains(e.target)) setOpen(false);
  });
  // on the document: in Safari a click does not focus the extras key, so the header never
  // has the focus and its own keydown would not fire
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !menu.hidden) setOpen(false, { focusButton: true });
  });
  // the focus going anywhere else closes it (Safari never focused the menu, so no focusout)
  document.addEventListener('focusin', (e) => {
    if (!menu.hidden && !menu.contains(e.target) && !extrasBtn.contains(e.target)) setOpen(false);
  });
}

function renderPhoneNav(header, key) {
  document.querySelector('.phone-nav:not(.is-static)')?.remove();
  const moreOn = EXTRAS.some((x) => x.key === key);
  const moreBtn = el('button', {
    type: 'button', class: ['phone-tab', moreOn && 'is-active'], 'aria-haspopup': 'dialog', 'aria-expanded': 'false',
    'aria-current': moreOn ? 'true' : null,
  }, sprite('more'), el('span', { class: 'lbl' }, 'more'));
  moreBtn.addEventListener('click', () => openMoreSheet(key, moreBtn));
  // right after the header, so keyboard users reach it early; CSS pins it to the bottom
  header.after(el('nav', { class: 'phone-nav', 'aria-label': 'main' },
    el('ul', {},
      PAGES.map((p) => el('li', {},
        el('a', { class: 'phone-tab', href: navHref(p.href), 'aria-current': p.key === key ? chromeState.current : null },
          sprite(p.icon), el('span', { class: 'lbl' }, p.label)))),
      el('li', {}, moreBtn))));
}

/** The extras as slots (icon + name), for the desktop "extras" menu and the phone "more" sheet. */
function extraSlots(site, key) {
  return enabledExtras(site).map((x) => el('li', { class: 'slot-cell' },
    el('a', {
      class: ['slot', x.key === key && 'is-selected'], href: navHref(x.href), 'aria-label': x.label,
      'aria-current': x.key === key ? (chromeState?.current ?? 'page') : null,
    }, sprite(x.icon, { cls: 'is-icon' })),
    el('span', { class: 'slot-name', 'aria-hidden': 'true' }, x.label)));
}

/** The phone "more" sheet: the extras as slots in a tray. */
async function openMoreSheet(key, opener) {
  const { openSheet } = await import('./ui.js');
  opener.setAttribute('aria-expanded', 'true');
  openSheet(el('div', { class: 'tray' }, el('ul', { class: 'slot-grid more-grid' }, extraSlots(chromeState?.site, key))), {
    title: 'more', opener, onClose: () => opener.setAttribute('aria-expanded', 'false'),
  });
}

function fillExtras(site, key) {
  for (const list of document.querySelectorAll('[data-extras="menu"]')) {
    const slots = extraSlots(site, key);
    list.replaceChildren(...slots);
    list.style.setProperty('--cols', Math.max(1, Math.min(3, slots.length)));   // the menu is as wide as its slots
  }
}

/* The "♥ 14 today" HUD readout (hidden when today.json is missing or stale). It counts the
   visitors the home page lists (shownVisitors): never a person, never a secret not found yet.
   On a page left open the count goes the moment the Kansas City day turns over, and the HUD
   reads today.json again then, when the tab comes back after 15 minutes or more, and when the
   page comes back from the back-forward cache (watchLeftOpen). */
let hudGiven;          // mountChrome's today: undefined (the HUD loads today.json), data, or false
let hudDay = '';       // the day of the count showing ('' while hidden, or for demo data: never stale)
let hudRun = 0;        // the newest read wins

async function showVisitors({ fresh = false } = {}) {
  const hud = document.querySelector('[data-visitors]');
  if (!hud || hudGiven === false) return;
  const run = ++hudRun;
  let data;
  let list = null;
  try {
    const [d, log, idx] = await Promise.all([
      hudGiven === undefined ? loadJSON('today.json', { fresh }) : hudGiven, loadJSON('log.json', { fresh }), speciesIndex(),
    ]);
    data = d;
    list = Array.isArray(data?.visitors) ? shownVisitors(data, log, idx) : null;
  } catch (err) {
    console.error(err);
  }
  if (run !== hudRun) return;
  const demo = !!data?.demo || isDemo();
  const stale = data?.date && !demo && data.date !== todayKC();
  if (!list || stale) {
    hud.hidden = true;
    hudDay = '';
    return;
  }
  hudDay = demo ? '' : String(data.date || '');
  const n = list.length;
  hud.replaceChildren(sprite('heart', { cls: 'heart' }), outlined(`${fmtNum(n)} today`));
  hud.setAttribute('aria-label', `${fmtNum(n)} visitor${n === 1 ? '' : 's'} today`);
  hud.setAttribute('role', 'img');
  hud.hidden = false;
}

/* A page left open. Once a minute, when the tab comes back and when the page comes back from
   the back-forward cache: if the Kansas City day has turned over, the HUD drops yesterday's
   count at once and reads again, then 'ws:daychange' fires on document ({ detail: { day, was } },
   'YYYY-MM-DD') for the page's own words ("today", "last yesterday"). Back after 15 minutes or
   more, or from the back-forward cache, the HUD reads again too. */
let dayNow = '';
function watchLeftOpen() {
  if (dayNow) return;
  dayNow = todayKC();
  const dayTurned = () => {
    const day = todayKC();
    if (day === dayNow) return false;
    const was = dayNow;
    dayNow = day;
    const hud = document.querySelector('[data-visitors]');
    if (hud && hudDay && hudDay !== day) {
      hud.hidden = true;
      hudDay = '';
    }
    showVisitors({ fresh: true });
    document.dispatchEvent(new CustomEvent('ws:daychange', { detail: { day, was } }));
    return true;
  };
  setInterval(dayTurned, 60_000);
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now();
      return;
    }
    if (!dayTurned() && hiddenAt && Date.now() - hiddenAt >= 15 * 60_000) showVisitors({ fresh: true });
    hiddenAt = 0;
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted && !dayTurned()) showVisitors({ fresh: true });
  });
  // home has read its files again (every 15 minutes while it shows): the count follows the
  // tray, from the same copies. Not fresh: home's read has just put them in this page's cache,
  // however long it took (asked again, a slow link could bring a newer copy than the tray's)
  document.addEventListener('ws:reread', () => showVisitors());
}

/* The footer: one short line, then a wooden signpost (the links are its boards) standing on
   the pixel lakeside. */
function renderFooter(footer) {
  footer.classList.add('site-footer');
  footer.replaceChildren(
    el('p', { class: 'footer-note' }, 'all times are kansas city time'),
    el('nav', { class: 'signpost', 'aria-label': 'more links' }, el('ul', { class: 'sign-boards', 'data-footer-links': '' })),
    el('div', { class: 'lakeside', 'aria-hidden': 'true' }));
  fillFooter(chromeState?.site);
}

function fillFooter(site) {
  // on the about page its own board would lead back to itself: that board says home instead
  // (and the kit's board is left off the kit's own page)
  const onAbout = chromeState?.key === 'about';
  const links = [
    onAbout ? { href: navHref('index.html'), label: 'home' } : { href: navHref('about.html'), label: 'about' },
    enabledExtras(site).some((x) => x.key === 'kit') && chromeState?.key !== 'kit'
      ? { href: navHref('kit.html'), label: 'real-sky kit' } : null,
    site?.youtube?.channel_url ? { href: site.youtube.channel_url, label: 'youtube', external: true } : null,
  ].filter(Boolean);
  for (const ul of document.querySelectorAll('[data-footer-links]')) {
    ul.replaceChildren(...links.map((l) => el('li', {},
      el('a', { class: 'sign', href: l.href, rel: l.external ? 'noopener' : null }, el('span', { class: 'lbl' }, l.label)))));
  }
}

/** Two or three pixel clouds drifting along the sky in whole-ap steps (still under reduced motion). */
function mountClouds() {
  if (document.querySelector('.sky-clouds')) return;
  const clouds = [
    { n: 3, y: 10, x: '6%', t: 420, d: -60 },
    { n: 1, y: 52, x: '62%', t: 330, d: -210 },
    { n: 2, y: 30, x: '84%', t: 270, d: -120 },
  ];
  document.body.prepend(el('div', { class: 'sky-clouds', 'aria-hidden': 'true' },
    clouds.map((c) => el('div', {
      class: 'sky-cloud',
      style: { '--y': c.y, '--x': c.x, '--t': `${c.t}s`, '--d': `${c.d}s` },
    }, sprite(`cloud-${c.n}`)))));
}

/** Fill in little bits of static HTML:
 *  <span data-sprite="heart"></span> (or <img data-sprite="heart">), <span data-silhouette="owl"
 *  data-label="not spotted yet: owl"></span>,
 *  <time datetime="2026-12-03T08:14:00-06:00" data-fmt="relative|date|time|datetime"></time> */
export function hydrate(root = document) {
  // <h1 class="floating-title">logbook</h1> and <span class="ol">12</span>: copy the text for the crisp outline
  for (const n of root.querySelectorAll('.floating-title:not([data-ol]), .ol:not([data-ol])')) {
    if (n.children.length === 0) n.dataset.ol = n.textContent;
  }
  for (const n of root.querySelectorAll('[data-sprite]')) {
    if (n.dataset.spriteDone) continue;
    n.dataset.spriteDone = '1';
    const name = n.dataset.sprite;
    if (n.tagName === 'IMG') {
      const [w, h] = SPRITES[name] || [16, 16];
      n.classList.add('spr');
      n.addEventListener('error', spriteFailed);
      n.src = spriteURL(name);
      n.style.setProperty('--w', w);
      n.style.setProperty('--h', h);
      if (!n.hasAttribute('alt')) n.alt = '';
    } else {
      n.prepend(sprite(name, { label: n.dataset.label }));
    }
  }
  const sils = [...root.querySelectorAll('[data-silhouette]')].filter((n) => !n.dataset.silDone);
  if (sils.length) {
    import('./ui.js').then(({ pixelSilhouette }) => {
      for (const n of sils) {
        n.dataset.silDone = '1';
        n.prepend(pixelSilhouette(n.dataset.silhouette, { label: n.dataset.label }));
      }
    });
  }
  for (const t of root.querySelectorAll('time[data-fmt]')) {
    const v = t.getAttribute('datetime');
    const f = { relative: fmtRelative, date: fmtDate, time: fmtTime, datetime: fmtDateTime }[t.dataset.fmt];
    if (v && f) {
      t.textContent = f(v);
      if (!t.title) t.title = fmtDateTime(v);
    }
  }
}

/* ======================================================================
   Sprites (SPEC §8.3, §8.5 #22): pixel-art PNGs drawn by tools/dev/make_pixel_art.py
   ====================================================================== */

export { SPRITES };

/** URL of a sprite PNG: spriteURL('heart'). */
export function spriteURL(name) {
  return rootURL(`assets/img/px/${encodeURIComponent(name)}.png`);
}

/**
 * A sprite as <img class="spr">, sized in whole art pixels by site.css.
 *   sprite('heart')                                   decorative (aria-hidden)
 *   sprite('snowflake', { label: 'winter' })          when the picture is the only thing saying it
 *   sprite('leaf', { cls: 'is-icon', x2: true })      x2 = drawn at twice the size (still whole pixels)
 * Names: see assets/img/px/sprites.js (or the sprite sheet on styleguide.html).
 */
export function sprite(name, { label, cls, x2 = false } = {}) {
  const size = SPRITES[name];
  if (!size && QA) console.error(`qa: unknown sprite "${name}" (not in assets/img/px/sprites.js)`);
  const [w, h] = size || [16, 16];
  return el('img', {
    class: ['spr', x2 && 'x2', cls],
    onerror: spriteFailed,
    src: spriteURL(name),
    alt: label || '',
    'aria-hidden': label ? null : 'true',
    width: w,
    height: h,
    draggable: 'false',
    decoding: 'async',
    style: { '--w': w, '--h': h },
  });
}

/* A sprite that cannot load (offline, after the first visit) leaves an empty space of its own
   size, never the browser's broken-picture box. Unseen, not hidden: a labelled sprite still
   tells a screen reader what it was. */
function spriteFailed(e) {
  e.currentTarget.style.opacity = '0';
}
// sprites a page drew itself (<img class="spr" src="...">): the same, caught on the way down
document.addEventListener('error', (e) => {
  if (e.target instanceof HTMLImageElement && e.target.classList.contains('spr')) e.target.style.opacity = '0';
}, true);

/* ======================================================================
   Time (always Kansas City: America/Chicago). Output is lowercase (SPEC §8.4).
   ====================================================================== */

export const TZ = 'America/Chicago';
const fmtCache = new Map();

function dtf(opts) {
  const key = JSON.stringify(opts);
  let f = fmtCache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: TZ, ...opts });
    fmtCache.set(key, f);
  }
  return f;
}

/** Date | ISO string | 'YYYY-MM-DD' (a KC calendar day) | unix seconds/ms -> Date (or null).
 *  Anything that is no real moment is null, never an Invalid Date: '2026-13-45', '2026-02-30',
 *  NaN, 'soon'. */
export function toDate(x) {
  if (x == null || x === '') return null;
  const ok = (d) => (Number.isNaN(d.getTime()) ? null : d);
  if (x instanceof Date) return ok(x);
  if (typeof x === 'number') return Number.isFinite(x) ? ok(new Date(x < 1e11 ? x * 1000 : x)) : null;
  const s = String(x).trim();
  // a bare date means that day in Kansas City; noon keeps it on the right day all year
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const d = ok(new Date(`${s}T12:00:00-06:00`));
    return d && kcDateKey(d) === s ? d : null;   // no rolling 'feb 30' over into march
  }
  if (/^\d{4}-\d{2}$/.test(s)) return ok(new Date(`${s}-15T12:00:00-06:00`));
  return ok(new Date(s));
}

/** Calendar parts in Kansas City: {year, month (1-12), day, hour (0-23), minute, weekday}.
 *  Nothing (or no real date) gives null: it never quietly means "now" (pass new Date() for that). */
export function kcParts(x) {
  const d = toDate(x);
  if (!d) return null;
  const p = {};
  for (const part of dtf({ year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', weekday: 'short', hourCycle: 'h23' }).formatToParts(d)) {
    p[part.type] = part.value;
  }
  return { year: +p.year, month: +p.month, day: +p.day, hour: +p.hour % 24, minute: +p.minute, weekday: p.weekday };
}

const pad2 = (n) => String(n).padStart(2, '0');

/** 'YYYY-MM-DD' of a moment, in Kansas City; '' for nothing or no real date (never today:
 *  todayKC() is today). */
export function kcDateKey(x) {
  const p = kcParts(x);
  return p ? `${p.year}-${pad2(p.month)}-${pad2(p.day)}` : '';
}

/** Today's date in Kansas City, 'YYYY-MM-DD'. */
export function todayKC() {
  return kcDateKey(new Date());
}

function dayNumber(x) {
  const p = kcParts(x);
  return Date.UTC(p.year, p.month - 1, p.day) / 864e5;
}

/** 'wed, dec 3' (adds the year when it isn't this year). Options: {weekday, year: 'auto'|true|false, month: 'short'|'long'}. */
export function fmtDate(x, { weekday = true, year = 'auto', month = 'short' } = {}) {
  const d = toDate(x);
  if (!d) return '';
  const showYear = year === true || (year === 'auto' && kcParts(d).year !== kcParts(new Date()).year);
  return dtf({ weekday: weekday ? 'short' : undefined, month, day: 'numeric', year: showYear ? 'numeric' : undefined })
    .format(d).toLowerCase();
}

/** '8:14 am' */
export function fmtTime(x) {
  const d = toDate(x);
  if (!d) return '';
  return dtf({ hour: 'numeric', minute: '2-digit' }).format(d)
    .replace(/\s*([AP])M$/i, (_, a) => ` ${a.toLowerCase()}m`);
}

/** 'wed, dec 3 · 8:14 am' */
export function fmtDateTime(x, opts) {
  const d = toDate(x);
  return d ? `${fmtDate(d, opts)} · ${fmtTime(d)}` : '';
}

/** 'just now', '5 min ago', '3 hr ago', 'yesterday', '4 days ago', then 'nov 3'. Future works too. */
export function fmtRelative(x, now = new Date()) {
  const d = toDate(x);
  const n = toDate(now) || new Date();
  if (!d) return '';
  const secs = (n - d) / 1000;
  const abs = Math.abs(secs);
  const future = secs < 0;
  if (abs < 45) return future ? 'in a moment' : 'just now';
  if (abs < 3600) {
    const m = Math.max(1, Math.round(abs / 60));
    return future ? `in ${m} min` : `${m} min ago`;
  }
  const days = dayNumber(n) - dayNumber(d);
  if (days === 0 || (abs < 6 * 3600)) {
    const h = Math.max(1, Math.round(abs / 3600));
    return future ? `in ${h} hr` : `${h} hr ago`;
  }
  if (days === 1) return 'yesterday';
  if (days === -1) return 'tomorrow';
  if (days > 1 && days < 7) return `${days} days ago`;
  if (days < -1 && days > -7) return `in ${-days} days`;
  return fmtDate(d, { weekday: false });
}

/** Label for an hour 0-23: 'midnight', 'noon', '8 am', '3 pm'. */
export function fmtHour(h) {
  const n = ((Math.round(h) % 24) + 24) % 24;
  if (n === 0) return 'midnight';
  if (n === 12) return 'noon';
  return n < 12 ? `${n} am` : `${n - 12} pm`;
}

/** 1234 -> '1,234' */
export function fmtNum(n) {
  return Number.isFinite(+n) ? (+n).toLocaleString('en-US') : String(n ?? '');
}

/* ======================================================================
   Seasons (meteorological, SPEC §2)
   ====================================================================== */

export const SEASONS = ['winter', 'spring', 'summer', 'fall'];
/** icon = season sprite (the season switch), badge = badge sprite. */
export const SEASON_META = {
  winter: { key: 'winter', label: 'winter', icon: 'snowflake', badge: 'badge-winter', months: [12, 1, 2] },
  spring: { key: 'spring', label: 'spring', icon: 'flower', badge: 'badge-spring', months: [3, 4, 5] },
  summer: { key: 'summer', label: 'summer', icon: 'sun', badge: 'badge-summer', months: [6, 7, 8] },
  fall: { key: 'fall', label: 'fall', icon: 'leaf', badge: 'badge-fall', months: [9, 10, 11] },
};

/** 'winter' | 'spring' | 'summer' | 'fall' for a date/ISO string (KC calendar).
 *  Also accepts a season name or key ('winter-2026'). */
export function seasonOf(x = new Date()) {
  if (typeof x === 'string') {
    const m = x.trim().toLowerCase().match(/^(winter|spring|summer|fall|autumn)(-\d{4})?$/);
    if (m) return m[1] === 'autumn' ? 'fall' : m[1];
  }
  const p = kcParts(x);
  if (!p) return null;
  const mo = p.month;
  if (mo === 12 || mo <= 2) return 'winter';
  if (mo <= 5) return 'spring';
  if (mo <= 8) return 'summer';
  return 'fall';
}

/** 'winter-2026' (Dec 2026 - Feb 2027 all belong to winter-2026), 'spring-2027', ...
 *  null for nothing or no real date (seasonKey(new Date()) for this season). */
export function seasonKey(x) {
  const p = kcParts(x);
  if (!p) return null;
  const s = seasonOf(x);
  return `${s}-${s === 'winter' && p.month <= 2 ? p.year - 1 : p.year}`;
}

/** 'winter-2026' -> 'winter 2026–27', 'spring-2027' -> 'spring 2027', 'fall' -> 'fall'. */
export function seasonLabel(key) {
  if (!key) return '';
  const [s, y] = String(key).toLowerCase().split('-');
  const name = SEASON_META[s]?.label ?? s;
  if (!y) return name;
  const yr = Number(y);
  return s === 'winter' ? `${name} ${yr}–${String(yr + 1).slice(-2)}` : `${name} ${yr}`;
}

/* ======================================================================
   Rarity (SPEC §3)
   ====================================================================== */

function tierMeta(key, stars, order) {
  return Object.freeze({
    key, label: key, stars, order, cls: `r-${key}`, color: `var(--r-${key})`,
    gem: `gem-${key}`, badge: `badge-${key}`,
    symbol: stars ? '★'.repeat(stars) : '✦',   // for windowdle share text only; the UI uses the gem sprite
  });
}

/** TIERS.rare -> {key: 'rare', label: 'rare', stars: 3, cls: 'r-rare', color: 'var(--r-rare)', gem: 'gem-rare', badge: 'badge-rare', order: 2} */
export const TIERS = Object.freeze({
  common: tierMeta('common', 1, 0),
  uncommon: tierMeta('uncommon', 2, 1),
  rare: tierMeta('rare', 3, 2),
  legendary: tierMeta('legendary', 4, 3),
  secret: tierMeta('secret', 0, 4),
});
export const TIER_ORDER = ['common', 'uncommon', 'rare', 'legendary', 'secret'];

/** TIERS entry for a tier key (unknown keys -> common). */
export function tierInfo(tier) {
  return TIERS[tier] || TIERS.common;
}

const ABUNDANCE_TIER = {
  abundant: 'common', common: 'common', fairly_common: 'uncommon', uncommon: 'rare',
  rare: 'legendary', very_rare: 'legendary', absent: 'secret',
};

/** 'fairly_common' -> 'uncommon' (anything unknown or 'absent' -> 'secret'). */
export function abundanceToTier(abundance) {
  const k = String(abundance ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  return ABUNDANCE_TIER[k] || 'secret';
}

/** Rarity tier of a species in a season. `season` may be 'winter', 'winter-2026', a Date or
 *  an ISO time (defaults to now). Secret candidates and off-list species are 'secret'. */
export function tierFor(species, season = new Date()) {
  if (!species || species.secret_candidate || !species.abundance) return 'secret';
  const s = seasonOf(season) || seasonOf(new Date());
  return abundanceToTier(species.abundance[s]);
}

/* ======================================================================
   Species
   ====================================================================== */

const ALL_COMMON = { winter: 'common', spring: 'common', summer: 'common', fall: 'common' };
const GENERIC_SPECIES = [
  { id: 'unknown-bird', name: 'Unknown Bird', group: 'bird', shape: 'songbird', generic: true, abundance: ALL_COMMON,
    tip: 'Not named yet.' },
  { id: 'unknown-critter', name: 'Unknown Critter', group: 'mammal', shape: 'critter', generic: true, abundance: ALL_COMMON,
    tip: 'Not named yet.' },
];

let speciesPromise = null;

/** Loads species.json once and returns an index:
 *  { species, secrets, all, byId, get(id), has(id), name(id), label(id), shape(id), number(id), tierFor(id, season) }.
 *  label(id) is the lowercase name the UI shows ('northern cardinal').
 *  Includes secret_candidates (flag secret_candidate: true) and unknown-bird / unknown-critter. */
export function speciesIndex() {
  speciesPromise ??= loadJSON('species.json').then(buildSpeciesIndex);
  return speciesPromise;
}

/** Same as speciesIndex() but from an object you already have (handy for tests). */
export function buildSpeciesIndex(data) {
  const species = (data?.species || []).map((s) => ({ ...s }));
  const secrets = (data?.secret_candidates || []).map((s) => ({ ...s, secret_candidate: true }));
  const byId = new Map();
  for (const s of [...species, ...secrets]) byId.set(s.id, s);
  for (const g of GENERIC_SPECIES) if (!byId.has(g.id)) byId.set(g.id, { ...g });
  const numbers = new Map(species.map((s, i) => [s.id, i + 1]));
  const get = (id) => byId.get(id) || stubSpecies(id);
  return {
    region: data?.region || 'Kansas City metro',
    seasons: data?.seasons || { winter: [12, 1, 2], spring: [3, 4, 5], summer: [6, 7, 8], fall: [9, 10, 11] },
    species,
    secrets,
    all: [...byId.values()],
    byId,
    get,
    has: (id) => byId.has(id),
    name: (id) => get(id).name,
    label: (id) => String(get(id).name || id).toLowerCase(),
    shape: (id) => get(id).shape,
    number: (id) => numbers.get(id) ?? null,
    tierFor: (id, season) => tierFor(byId.get(id), season),
  };
}

function stubSpecies(id) {
  const name = String(id || 'visitor').replace(/[-_]+/g, ' ');
  return { id, name, group: 'unknown', shape: 'critter', missing: true };
}

/** Relative path of a silhouette SVG: silhouetteURL('owl') -> 'assets/silhouettes/owl.svg'.
 *  On the page they are drawn as pixel masks: pixelSilhouette() in ui.js. */
export function silhouetteURL(shape) {
  return `assets/silhouettes/${encodeURIComponent(shape || 'critter')}.svg`;
}

/* ======================================================================
   The same rules on every page: the season tally, today's visitors, regulars, hints
   ====================================================================== */

const ABUNDANCE_WORDS = ['abundant', 'common', 'fairly_common', 'uncommon', 'rare', 'very_rare', 'absent'];
const SEASON_KEY_RE = /^(winter|spring|summer|fall)-\d{4}$/;
const isGenericSpecies = (sp) => !!sp?.generic || GENERIC_SPECIES.some((g) => g.id === sp?.id);
const logEntry = (log, id) => {
  const all = log?.species && typeof log.species === 'object' ? log.species : {};
  const e = id != null && Object.hasOwn(all, id) ? all[id] : null;
  return e && typeof e === 'object' ? e : null;
};

/** A species' abundance in a season as species.json says it ('common', 'absent' ...). Missing
 *  or unreadable counts as 'uncommon', as the server counts it, so the numbers match log.json. */
export function abundanceIn(sp, season) {
  const w = String(sp?.abundance?.[season] ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  return ABUNDANCE_WORDS.includes(w) ? w : 'uncommon';
}

/** The season the data is in: log.season.key ('winter-2026'), else the season of
 *  log.generated, else this season. */
export function currentSeasonKey(log) {
  const k = String(log?.season?.key ?? '');
  if (SEASON_KEY_RE.test(k)) return k;
  return seasonKey(log?.generated) ?? seasonKey(new Date());
}

/** Was this log.json species entry spotted in `season`? The current season (curKey, from
 *  currentSeasonKey(log)): its last sighting is in it. Another season: seen then, some year. */
export function spottedIn(entry, season, curKey) {
  if (!entry) return false;
  if (season === seasonOf(curKey)) return seasonKey(entry.last) === curKey;
  return Number(entry.by_season?.[season]) > 0;
}

/** The season meter (the logbook's rule; home's "this winter" is the same count):
 *    expected  listed species, not the unknown bird / critter, not 'absent' in `season`
 *    spotted   those of them spottedIn() that season
 *  group: 'bird' for the birds, 'critter' for everything else; left out: all of them.
 *  seasonTally(log, idx, 'winter') -> { spotted: 21, expected: 81 } */
export function seasonTally(log, idx, season, { group } = {}) {
  const curKey = currentSeasonKey(log);
  let spotted = 0;
  let expected = 0;
  for (const sp of idx?.species ?? []) {
    if (!sp?.id || isGenericSpecies(sp)) continue;
    if (group && (sp.group === 'bird') !== (group === 'bird')) continue;
    if (abundanceIn(sp, season) === 'absent') continue;
    expected++;
    if (spottedIn(logEntry(log, sp.id), season, curKey)) spotted++;
  }
  return { spotted, expected };
}

/** A secret candidate with no log entry yet: its name must never show, anywhere. */
export function isHiddenSecret(id, idx, log) {
  return !!idx?.byId?.get(id)?.secret_candidate && !logEntry(log, id);
}

/** today.json's visitors as the site may show them, newest first: never a person; a sighting
 *  with no species is the unknown bird (label 'bird') or the unknown critter; a secret not
 *  found yet is left out. The "♥ 14 today" readout counts these too.
 *  shownVisitors(today, log, idx) -> [{ ts, species, label, photo, thumb, ... }] */
export function shownVisitors(today, log, idx) {
  return (Array.isArray(today?.visitors) ? today.visitors : [])
    .filter((s) => s && typeof s === 'object' && s.label !== 'person')
    .map((s) => ({
      ...s,
      species: typeof s.species === 'string' && s.species ? s.species : (s.label === 'bird' ? 'unknown-bird' : 'unknown-critter'),
    }))
    .filter((s) => !isHiddenSecret(s.species, idx, log))
    .sort((a, b) => (toDate(b.ts)?.getTime() ?? 0) - (toDate(a.ts)?.getTime() ?? 0));
}

/** A tip or hint as the site says it: lowercase and calm ("Look up!" -> "look up."). A "!" that
 *  closes a quote in the middle of a sentence is dropped, not made a point: "says 'drink-your-tea!'
 *  and scratches" -> "says 'drink-your-tea' and scratches", never "'drink-your-tea.' and". */
export function calm(text) {
  return String(text ?? '').trim().toLowerCase()
    .replace(/!+(?=['\u2019"]\s+\S)/g, '')
    .replace(/!+/g, '.');
}

/** A regular the site can show (individuals.json): a whole-number id and a name. */
export function isRegular(r) {
  return !!r && /^\d+$/.test(String(r.id ?? '')) && typeof r.name === 'string' && r.name.trim() !== '';
}

/** A species' lowercase name where it may be said, else null: a secret not found yet is never
 *  named, and an id that is on no list and not in the log says nothing. */
export function shownSpecies(id, idx, log) {
  if (!id || !idx) return null;
  const known = idx.byId.get(id);
  const found = !!logEntry(log, id);
  if ((!known && !found) || (known?.secret_candidate && !found)) return null;
  return idx.label(id);
}

/** The silhouette for a species' missing picture: its own shape only where it may be named
 *  (named: shownSpecies() gave a name), else a plain songbird or critter that gives nothing away. */
export function speciesShape(id, idx, named = true) {
  const known = idx?.byId?.get(id);
  if (named) return known?.shape || idx?.shape(id) || 'songbird';
  return known?.group && known.group !== 'bird' ? 'critter' : 'songbird';
}

/* ======================================================================
   DOM helpers
   ====================================================================== */

const SVG_NS = 'http://www.w3.org/2000/svg';

function isAttrs(a) {
  return a != null && typeof a === 'object' && !Array.isArray(a) && !(a instanceof Node);
}

function applyAttrs(node, attrs) {
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class' || k === 'className') {
      const cls = Array.isArray(v) ? v.flat(Infinity).filter(Boolean).join(' ') : String(v);
      if (cls) node.setAttribute('class', cls);
    } else if (k === 'style') {
      if (typeof v === 'string') node.style.cssText = v;
      else for (const [sk, sv] of Object.entries(v)) if (sv != null) node.style.setProperty(sk.startsWith('--') ? sk : sk.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`), String(sv));
    } else if (k === 'dataset') {
      for (const [dk, dv] of Object.entries(v)) if (dv != null) node.dataset[dk] = dv;
    } else if (k === 'on') {
      for (const [ev, fn] of Object.entries(v)) node.addEventListener(ev, fn);
    } else if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else if (k === 'html') {
      node.innerHTML = v; // trusted strings only
    } else if (k === 'text') {
      node.textContent = v;
    } else if (['value', 'checked', 'selected', 'indeterminate', 'inert'].includes(k)) {
      node[k] = v;
    } else if (v === true) {
      node.setAttribute(k, '');
    } else {
      node.setAttribute(k, String(v));
    }
  }
}

function appendKids(node, kids) {
  for (const c of kids) {
    if (c == null || c === false || c === true) continue;
    if (Array.isArray(c)) appendKids(node, c);
    else node.append(c instanceof Node ? c : String(c));
  }
}

/** el('a', {class: 'btn', href: 'x.html', onclick: fn}, 'text', childNode, [more]) -> Element.
 *  attrs: class (string|array), style (string|object, '--vars' ok), dataset, on: {event: fn},
 *  onclick etc., text, html (trusted only), booleans. Skip attrs: el('p', 'hi'). */
export function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  if (isAttrs(attrs)) applyAttrs(node, attrs);
  else children.unshift(attrs);
  appendKids(node, children);
  return node;
}

/** Same as el() but for SVG elements (data visuals): svgEl('rect', {x: 0, y: 0, width: 4, height: 4}). */
export function svgEl(tag, attrs, ...children) {
  const node = document.createElementNS(SVG_NS, tag);
  if (isAttrs(attrs)) applyAttrs(node, attrs);
  else children.unshift(attrs);
  appendKids(node, children);
  return node;
}

export const qs = (sel, root = document) => root.querySelector(sel);
export const qsa = (sel, root = document) => [...root.querySelectorAll(sel)];

export function escapeHTML(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/* ======================================================================
   Small utilities
   ====================================================================== */

export function prefersReducedMotion() {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** localStorage with JSON + a 'windowsill:' prefix, never throws.
 *  store.get('streak', 0), store.set('streak', 3) */
export const store = {
  get(key, fallback = null) {
    try {
      const v = localStorage.getItem(`windowsill:${key}`);
      return v == null ? fallback : JSON.parse(v);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try { localStorage.setItem(`windowsill:${key}`, JSON.stringify(value)); return true; } catch { return false; }
  },
  remove(key) {
    try { localStorage.removeItem(`windowsill:${key}`); } catch { /* ignore */ }
  },
};

/** The live region toasts use (created early so screen readers notice it). */
export function ensureToastRegion() {
  let r = document.querySelector('body > .toast-region');   // the page's (a sheet has its own: ui.js)
  if (!r) {
    r = el('div', { class: 'toast-region', role: 'status', 'aria-live': 'polite' });
    whenReady(() => document.body.append(r));
  }
  return r;
}

/* ======================================================================
   ?qa=1 - layout checks for page builders
   After load, console.error()s one "qa: ..." line per problem:
     · anything sticking out sideways past the viewport (names the element)
     · images that failed to load (<img> and CSS url()s), unknown sprite names
     · any rounded corner (border-radius) outside [data-allow-radius]
     · rotate / skew outside a data visual ([data-visual])
     · pixel art (sprites, border-images, pixel canvases) without image-rendering: pixelated
     · a font other than Jersey 10 / Pixelify Sans (ui-monospace is fine in code/pre and a code field)
     · box-shadow, filter shadows/blur, backdrop-filter, and gradients outside
       [data-visual] / [data-allow-gradient]
     · text arrows ("→") and emoji used as icons (emoji are fine inside [data-allow-emoji])
     · visible text under 14px
     · links/buttons smaller than 44x44 when the window is under 600px wide
       (a link inside a sentence is exempt, as in WCAG 2.5.8)
   Run it again any time from the console: windowsillQA()
   ====================================================================== */

const TAPPABLE = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, '
  + '[role="button"], [role="tab"], [role="link"], [role="switch"], [role="checkbox"]';
const FACES = new Set(['jersey 10', 'pixelify sans']);
const qaSeen = new Set();
const qaImages = new Set();   // CSS image urls already being checked

function describe(n) {
  let s = n.tagName.toLowerCase();
  if (n.id) s += `#${n.id}`;
  const cls = [...n.classList].slice(0, 2);
  if (cls.length) s += `.${cls.join('.')}`;
  const text = (n.getAttribute('aria-label') || n.textContent || '').trim().replace(/\s+/g, ' ');
  if (text) s += ` "${text.slice(0, 30)}${text.length > 30 ? '…' : ''}"`;
  const p = n.parentElement;
  if (p && p !== document.body) s = `${p.tagName.toLowerCase()}${p.classList[0] ? `.${p.classList[0]}` : ''} > ${s}`;
  return s;
}

function shown(n, cs) {
  if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return false;
  if (!n.getClientRects().length) return false;
  return !n.closest('.sr-only');
}

/** Is n inside a scroller / clipping box that itself fits the window? (then it can't push the page) */
function containedSideways(n, vw) {
  for (let p = n.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
    const cs = getComputedStyle(p);
    if (cs.overflowX !== 'visible') {
      const r = p.getBoundingClientRect();
      if (r.left >= -1 && r.right <= vw + 1) return true;
    }
  }
  return false;
}

function ownText(n) {
  for (const c of n.childNodes) if (c.nodeType === 3 && c.textContent.trim()) return true;
  return false;
}

function ownTextContent(n) {
  let s = '';
  for (const c of n.childNodes) if (c.nodeType === 3) s += c.textContent;
  return s;
}

function inSentence(n) {
  if (n.tagName !== 'A' || getComputedStyle(n).display !== 'inline') return false;
  return ownText(n.parentElement || n);
}

function fontPx(n, cs) {
  const size = parseFloat(cs.fontSize) || 0;
  const svg = n.ownerSVGElement;
  if (!svg) return size;
  const vb = svg.viewBox?.baseVal;
  const w = svg.getBoundingClientRect().width;
  return vb && vb.width && w ? size * (w / vb.width) : size;
}

function rounded(s) {
  return ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomLeftRadius', 'borderBottomRightRadius']
    .some((p) => parseFloat(s[p]) > 0);
}

/** Does this computed style rotate or skew? (scale and translate are fine) */
function turns(s) {
  if (s.rotate && s.rotate !== 'none' && !/^0(deg|rad|turn)?$/.test(s.rotate.trim())) return true;
  const m = String(s.transform || '').match(/matrix(3d)?\(([^)]+)\)/);
  if (!m) return false;
  const v = m[2].split(',').map(Number);
  const off = m[1] ? [v[1], v[2], v[4], v[6], v[8], v[9]] : [v[1], v[2]];
  return off.some((x) => Math.abs(x) > 1e-6);
}

const isPixelURL = (u) => /\/img\/px\//.test(String(u || ''));

function pixelArt(n, cs) {
  if (n.tagName === 'IMG') return n.classList.contains('spr') || isPixelURL(n.currentSrc || n.src) || !!n.closest('[data-pixel]');
  if (n.tagName === 'CANVAS') return n.classList.contains('spr') || !!n.closest('.pixel-photo, [data-pixel]');
  return isPixelURL(cs.borderImageSource) || isPixelURL(cs.backgroundImage);
}

/** Run the layout checks now. Returns the list of problems (also printed). */
export function runQA() {
  const found = [];
  const vw = document.documentElement.clientWidth;
  const narrow = window.innerWidth < 600;
  const out = [];
  const urls = new Set();
  let count = 0;

  const docW = document.documentElement.scrollWidth;
  if (docW > vw + 1) found.push(`the page scrolls sideways: it is ${docW}px wide in a ${vw}px window`);
  if (document.fonts?.check) {
    if (!document.fonts.check('20px "Jersey 10"')) found.push('the Jersey 10 font did not load (check the Google Fonts <link>)');
    if (!document.fonts.check('22px "Pixelify Sans"')) found.push('the Pixelify Sans font did not load (check the Google Fonts <link>)');
  }

  for (const n of document.body.querySelectorAll('*')) {
    const cs = getComputedStyle(n);
    if (!shown(n, cs)) continue;
    count++;
    const inSvg = !!n.ownerSVGElement;

    if (!inSvg) {
      const r = n.getBoundingClientRect();
      if ((r.right > vw + 1 || r.left < -1) && r.width > 0 && !out.some((o) => o.contains(n)) && !containedSideways(n, vw)) {
        out.push(n);
        found.push(`sticks out ${Math.round(Math.max(r.right - vw, -r.left))}px past the ${r.left < -1 ? 'left' : 'right'} edge: ${describe(n)}`);
      }

      if (n.tagName === 'IMG' && n.complete && n.naturalWidth === 0 && n.getAttribute('src')) {
        found.push(`image failed to load: ${n.getAttribute('src')}`);
      }

      if (pixelArt(n, cs) && cs.imageRendering !== 'pixelated' && cs.imageRendering !== 'crisp-edges') {
        found.push(`pixel art drawn smooth (needs image-rendering: pixelated): ${describe(n)}`);
      }
      // a pixel photo's pixels are art pixels (SPEC §8.10: one pixel size per view)
      if (n.tagName === 'CANVAS' && n.dataset.p && Math.abs(parseFloat(n.dataset.p) - pixelSize()) > 0.001) {
        found.push(`photo pixels (${n.dataset.p}px) are not art pixels (${pixelSize()}px): ${describe(n)}`);
      }
      // tiled pixel-art backgrounds start on a whole art pixel (a % position can land between pixels)
      if (isPixelURL(cs.backgroundImage) && cs.backgroundImage.startsWith('url')) {
        const pos = `${cs.backgroundPositionX} ${cs.backgroundPositionY}`;
        const off = pos.split(/[\s,]+/).filter((v) => v && !/^0(px|%)?$/.test(v));
        if (off.some((v) => v.endsWith('%') || Math.abs(parseFloat(v) / pixelSize() - Math.round(parseFloat(v) / pixelSize())) > 0.01)) {
          found.push(`pixel-art background not on whole art pixels (background-position ${pos}): ${describe(n)}`);
        }
      }

      const visual = n.closest('[data-visual]');
      for (const pseudo of [null, '::before', '::after']) {
        const s = pseudo ? getComputedStyle(n, pseudo) : cs;
        if (pseudo && (s.content === 'none' || s.content === 'normal')) continue;
        const where = describe(n) + (pseudo || '');
        if (rounded(s) && !n.closest('[data-allow-radius]')) found.push(`rounded corners (never; all rounding is stepped pixel art): ${where}`);
        if (turns(s) && !visual) found.push(`rotated or skewed (never outside a [data-visual]): ${where}`);
        if (s.boxShadow && s.boxShadow !== 'none') found.push(`box-shadow (never, SPEC 8.10): ${where}`);
        if (/gradient/i.test(s.backgroundImage) && !visual && !n.closest('[data-allow-gradient]')) {
          found.push(`gradient (only data-driven colour inside [data-visual] may use one): ${where}`);
        }
        if (s.backdropFilter && s.backdropFilter !== 'none') found.push(`backdrop-filter (never): ${where}`);
        if (/drop-shadow|blur\(/.test(s.filter || '')) found.push(`filter shadow/blur (never): ${where}`);
        for (const prop of ['backgroundImage', 'maskImage', 'webkitMaskImage', 'borderImageSource']) {
          for (const m of String(s[prop] || '').matchAll(/url\("?([^")]+)"?\)/g)) urls.add(m[1]);
        }
      }

      if (narrow && n.matches(TAPPABLE) && !n.disabled && !n.closest('[inert]') && !inSentence(n)) {
        if (r.width < 43.5 || r.height < 43.5) {
          found.push(`tap target under 44x44 (${Math.round(r.width)}x${Math.round(r.height)}): ${describe(n)}`);
        }
      }
    }

    const hasText = ownText(n) || /^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(n.tagName);
    if (hasText && !/^(SCRIPT|STYLE|TITLE|OPTION|NOSCRIPT|TEMPLATE)$/i.test(n.tagName)) {
      const px = fontPx(n, cs);
      if (px < 13.95) found.push(`text under 14px (${px.toFixed(1)}px): ${describe(n)}`);
      const first = cs.fontFamily.split(',')[0].trim().replace(/^["']|["']$/g, '').toLowerCase();
      const code = n.closest('code, pre, kbd, samp, .is-code');
      if (!FACES.has(first) && !(code && /^(ui-monospace|monospace)$/.test(first)) && !inSvg) {
        found.push(`font "${first}" (only Jersey 10 and Pixelify Sans; ui-monospace in code): ${describe(n)}`);
      }
      const words = ownTextContent(n);
      if (/[→⟶➜➔⇒]|->/.test(words) && !code) found.push(`text arrow (use the arrow sprite): ${describe(n)}`);
      if (/\p{Extended_Pictographic}/u.test(words.replace(/[©®™]/g, '')) && !n.closest('[data-allow-emoji]')) {
        found.push(`emoji as an icon (use a sprite; emoji only in windowdle share text): ${describe(n)}`);
      }
    }
  }

  // CSS images (border-images, the lakeside, masks): load each once and report failures
  for (const url of urls) {
    if (qaImages.has(url)) continue;
    qaImages.add(url);
    const img = new Image();
    img.onerror = () => console.error(`qa: image failed to load (css): ${url}`);
    img.src = url;
  }

  for (const msg of found) {
    const line = `qa: ${msg}`;
    if (qaSeen.has(line)) continue;
    qaSeen.add(line);
    console.error(line);
  }
  console.info(`qa: checked ${count} elements at ${vw}px wide (1 ap = ${pixelSize()}px): ${found.length ? `${found.length} problem(s)` : 'no problems'}`);
  return found;
}

if (QA) {
  window.windowsillQA = runQA;
  const go = () => (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => {
    setTimeout(runQA, 1200);   // after the page has drawn its data...
    setTimeout(runQA, 3200);   // ...and again for anything that arrived late
  });
  if (document.readyState === 'complete') go();
  else window.addEventListener('load', go, { once: true });
}
