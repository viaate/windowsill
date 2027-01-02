/**
 * windowsill · pages/home.js (index.html)
 * Home: what came to the window today (docs/pages/PLAN.md section 2).
 *
 *   title row   the data's date as the floating title + the weather HUD ("37°")
 *   the window  the noon photo (pixel by default) with a plaque: "noon today" / "noon yesterday",
 *               or the live view (live.js) while it plays: its picture in the photo's place
 *               (plaque "live") and one line under it ("live now. pictures only, no sound.").
 *               With a live view the window has that shape from the first paint: the line is
 *               there (empty until the live view says something) and "no noon photo yet." is
 *               in a 16:9 frame instead of the short panel
 *   today       a folder [visitors | chat]: a tray of slots (one per species, with stack counts)
 *               and the window chat, five lines a page; "updated 4 min ago." over both. No
 *               visitors yet: the empty feeder, with what the site is (a first visit may land here)
 *   this winter the season's meter + a button to the logbook
 *   #home-feeder kept empty and hidden for a later feeder panel
 *   regulars    one row of the named visitors (left out when there are none)
 *
 * From 900px the photo and the folder sit side by side; "this winter" and the regulars go
 * wherever they leave the smallest hole (see layout()).
 * URL: ?tab=visitors|chat (default visitors) and ?page=N (the open tab's page, 1-based).
 * Every data file may be missing: each block then shows its empty state or is left out. A file
 * that is there but did not load (a server error, no connection, a file cut short) gives "this
 * page did not load." instead: never "no visitors yet today." or "0 / 97" for it.
 * A page left open keeps up (keepUp()): the server publishes every 15 minutes, so it reads its
 * files again that often while it shows, and when the Kansas City day turns over its "today"
 * words go at once. Only the blocks whose words changed are drawn again; the window stays the
 * same element (live.js keeps it), only its plaque or photo changes.
 */
import {
  mountChrome, loadJSON, getSite, speciesIndex, el, isDemo, isQA, todayKC, kcDateKey, kcParts, toDate,
  fmtDate, fmtRelative, fmtNum, seasonOf, shownVisitors, seasonTally, isRegular, framedByOthers,
} from '../core.js';
import {
  panel, trayFrame, slot, regularSlot, slotPager, tabs, pager, chatLine, windowChat, meter, button,
  emptyState, emptyFrame, infoCard, photoFrame, weatherHud, liveBar, byKeys, hasRing,
} from '../ui.js';

mountChrome({ active: 'home' });

const main = document.getElementById('main');
const titleRow = main.querySelector('.title-row');
const h1 = titleRow.querySelector('h1');

/* ----------------------------------------------------------------------
   small helpers
   ---------------------------------------------------------------------- */

const TABS = ['visitors', 'chat'];
const CHAT_PER_PAGE = 5;
const NO_NOON = 'no noon photo yet.';
// what the site is (about's first line), said with "no visitors yet": on the first days, or
// early in the morning, a first visit sees no visitors and no noon photo
const PURPOSE = 'a camera in a window in kansas city watches a bird feeder.';
const GENERIC = new Set(['unknown-bird', 'unknown-critter']);
const WIDE = matchMedia('(min-width: 900px)');   // two columns from here (the kit's .cols)
const HOVER = matchMedia('(hover: hover) and (pointer: fine)');   // a mouse: slots have tooltips
// the wide layout (layout()): where "this winter" and the regulars may go, and how it chooses
const PLACES = ['L', 'R', 'B'];   // under the photo, under the folder, below both (full width)
const TALLER = 0.5;               // 1 px more page costs as much as half a px of hole
const STAY = 8;                   // another place must be this many px better before blocks move
// a page left open (keepUp()): the server publishes every 15 minutes, so the page reads its files
// again that often while it shows; a read that failed is tried again a little sooner
const READ_EVERY = 15 * 60e3;
const RETRY = 2 * 60e3;
// the longest a block with new words waits for a visitor who is using it (inUse(), overdue())
const WAIT_MAX = 2 * 60e3;

// a real calendar day: the right shape, and a day that exists ('2026-02-30' does not)
const isDay = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !!toDate(s);
const time = (x) => toDate(x)?.getTime() ?? 0;

/** Whole days from date key a to date key b ('2026-12-01' -> '2026-12-03' = 2). */
function daysBetween(a, b) {
  const utc = (k) => Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10));
  return Math.round((utc(b) - utc(a)) / 864e5);
}

/** "a" or "an" before a name: "an american goldfinch", "a european starling" ("eu" sounds like "you"). */
function article(word) {
  return /^[aeiou]/i.test(word) && !/^eu/i.test(word) ? 'an' : 'a';
}

/** Can a file made at `generated` hold the noon photo of `day`? Only once that day's noon has
 *  passed: a "noon" picture in a file from before 12:00 is a test frame or a clock gone wrong,
 *  never that day's noon photo. A file without a readable time is trusted. */
function noonPassed(day, generated) {
  const made = kcParts(generated);
  if (!made) return true;
  const madeDay = kcDateKey(generated);
  return madeDay > day || (madeDay === day && made.hour >= 12);
}

/** The URL's view state, read once and whitelisted (nothing from it is ever shown as text). */
function readURL() {
  const q = new URLSearchParams(location.search);
  const tab = TABS.includes(q.get('tab')) ? q.get('tab') : 'visitors';
  const n = parseInt(q.get('page'), 10);
  const page = Number.isFinite(n) ? Math.max(0, Math.min(999, n - 1)) : 0;
  return { tab, page };
}

/* ----------------------------------------------------------------------
   load, then draw everything at once (the title already says "today"); then keep up while the
   page stays open
   ---------------------------------------------------------------------- */

// (the page's state comes first: the drawing below runs before the rest of this file is read)
let home = null;          // what the page shows: its files, its blocks and the words each one shows
let reading = false;      // a read of the files is on its way (check())
let weatherKey = null;    // the weather HUD beside the title, and what it shows (drawTitle())
let weatherNode = null;
let freshLine = null;     // the tray head's "updated 4 min ago." on the page (tickFresh())

/* The blocks under the window, each with a key: the words it shows. A block is built again only
   when its key changed. A visitor who is using it (inUse()) is waited for, at the next checks,
   but not past WAIT_MAX nor when its words would say another day (overdue()); a block built
   again then keeps the focus on the same control (focusAgain()). "this winter" and the feeder's
   place go in one box. */
const PARTS = {
  folder: { key: folderKey, make: (ctx) => visitorsBlock(ctx, readURL()) },
  season: { key: seasonKey, make: seasonPanel },
  regulars: { key: regularsKey, make: regularsStrip },
};

try {
  render(await readFiles());
  keepUp();
} catch (err) {
  console.error(err);
  showBroken();
}

/** Every file the page draws from: { today, now, log, idx, people, noonIndex, site }.
 *  Strict: a file that is there but did not load (a server error, no connection, a file cut
 *  short) rejects, so the page says "did not load" rather than "no visitors yet today.",
 *  "0 / 97" or "no noon photo yet."; a file not published yet (404) is null and gets its empty
 *  state. now.json (only the weather and whether it is day) and site.json (core's safe defaults)
 *  may fail quietly. species.json: speciesIndex() reads the same copy (core keeps one per file),
 *  the strict read only tells a broken file from a missing one. fresh: ask the server again (a
 *  page left open; core shares one answer between calls a few seconds apart). */
function readFiles({ fresh = false } = {}) {
  const must = (path) => loadJSON(path, { strict: true, fresh });
  return Promise.all([
    must('today.json'), loadJSON('now.json', { fresh }), must('log.json'), speciesIndex(),
    must('individuals.json'), must('noon/index.json'), getSite(),   // (getSite is cached)
    loadJSON('species.json', { strict: true }),
  ]).then(([today, now, log, idx, people, noonIndex, site]) => ({ today, now, log, idx, people, noonIndex, site }));
}

/** What every block draws from: the files, the day the data is about (today.json's date: the
 *  demo's own day, or yesterday's when stale) and whether that is an earlier day than today. */
function context(data) {
  const day = todayKC();
  const dataDay = isDay(data.today?.date) ? data.today.date : day;
  const stale = !isDemo() && !!data.today && dataDay !== day;
  const generic = (id) => GENERIC.has(id) || !!data.idx.get(id).generic;
  return { ...data, day, dataDay, stale, generic };
}

function render(data) {
  const ctx = context(data);
  drawTitle(ctx);
  // the live view (SPEC section 11): only when site.json has it, and never inside another site's
  // frame (the page then is as without it)
  const live = !!ctx.site.live && !framedByOthers();
  const pick = pickNoon(ctx);
  const windowBlock = noonBlock(pick, ctx, live);
  const feeder = el('div', { id: 'home-feeder', hidden: true });   // a later feeder panel goes here
  home = {
    data, ctx, day: ctx.day, live, win: windowBlock, pick, feeder, keys: {}, nodes: {}, drawn: {}, waiting: false,
    since: {},                       // when each block that waits for its visitor began waiting
    next: Date.now() + READ_EVERY,   // when to read the files again
  };
  const { folder, extras } = blocks(ctx);
  home.lay = layout(windowBlock, folder, extras);
  folder.remember?.();   // tidy the address (an unknown ?tab or a ?page past the end)

  // the live view: while it plays its picture takes the photo's place in the same section (so
  // layout() keeps working). noonBlock gave the window that shape already, so nothing moves when
  // the live view answers, or stops answering. Its own file, loaded now: the page stays exactly
  // as it is if that fails, or if the live view doesn't answer
  if (live) {
    import('../live.js')
      .then((m) => m.startLive({ block: windowBlock, body: windowBlock.picture, bar: windowBlock.bar, site: ctx.site }))
      .catch((err) => { if (isQA()) console.error('qa: live view', err); });
  }
}

/** The folder and the extras for these files: the blocks whose words did not change are the same
 *  nodes as before (see PARTS). back: [a block built again, the control the visitor was on in
 *  the old one (focusIn())], for focusAgain() once the new block is on the page. */
function blocks(ctx) {
  let waiting = false;
  const back = [];
  const was = home.nodes.season;
  for (const [name, part] of Object.entries(PARTS)) {
    const key = part.key(ctx);
    if (home.keys[name] !== key) {
      const old = home.nodes[name];
      if (inUse(old) && (sheetOpen() || !overdue(name, ctx))) {
        home.since[name] ??= Date.now();
        waiting = true;
        continue;
      }
      const on = focusIn(old);
      home.keys[name] = key;
      home.nodes[name] = part.make(ctx);
      if (on != null && home.nodes[name]) back.push([home.nodes[name], on]);
    }
    delete home.since[name];
    home.drawn[name] = ctx;   // the files this block shows now (its "updated 4 min ago." follows them)
  }
  home.waiting = waiting;
  const { folder, season, regulars } = home.nodes;
  if (season !== was || !home.nodes.seasonBox) {
    home.nodes.seasonBox = season ? el('div', { class: 'stack is-loose' }, season, home.feeder) : home.feeder;
  }
  return { folder, extras: [home.nodes.seasonBox, regulars].filter(Boolean), back };
}

/** Is the visitor using this block right now? The keyboard's focus in it, the mouse on one of
 *  its slots (its tooltip is open, or about to open) or a sheet open (it may have come from
 *  here): it is not drawn again from under them for a while (overdue()). A mouse that only
 *  rests somewhere over the block does not stop it, nor does the focus on the empty tray (it
 *  took the focus itself, focusAgain(): there is nothing on it to keep). */
function inUse(node) {
  if (!node?.isConnected) return false;
  if (sheetOpen()) return true;
  const a = document.activeElement;
  if (a && node.contains(a) && a.matches(':focus') && hasRing(a) && !a.matches('.tray[tabindex="-1"]')) return true;
  return HOVER.matches && !!node.querySelector('.slot:hover');
}

const sheetOpen = () => !!document.querySelector('dialog[open]');

/** A block in use is drawn again all the same once its words would say another day (midnight,
 *  or the files went stale or came back: yesterday's visitors must never show under today's
 *  date) or once it has waited WAIT_MAX. Never under an open sheet (the page is under it, and
 *  the sheet gives the focus back to the slot it came from). */
function overdue(name, ctx) {
  const drawn = home.drawn[name];
  if (drawn && (drawn.dataDay !== ctx.dataDay || drawn.stale !== ctx.stale)) return true;
  return home.since[name] != null && Date.now() - home.since[name] >= WAIT_MAX;
}

/* A block built again while the visitor is in it keeps the focus on the same control, found by
   what it is (not by its place: a new visitor puts one more slot in front of the others). */
const CONTROLS = 'a[href], button, [tabindex]';

/** What a control is: a chat name by its sighting, a slot by its species, a tab by its key, a
 *  link by where it goes, an arrow by its name and its pager's ("visitor pages next page").
 *  null: nothing to find it by. */
function whatIs(c) {
  if (c.dataset.visit) return `visit ${c.dataset.visit}`;
  if (c.dataset.id) return `id ${c.dataset.id}`;
  if (c.dataset.key) return `key ${c.dataset.key}`;
  if (c.hasAttribute('href')) return `href ${c.getAttribute('href')}`;
  if (c.getAttribute('role') === 'tabpanel') return 'tabpanel';
  const label = c.getAttribute('aria-label');
  return label ? `${c.parentElement?.closest('[aria-label]')?.getAttribute('aria-label') ?? ''} ${label}` : null;
}

/** The control the visitor is on in this block: what it is ('' when it can't be told apart) and
 *  whether it has a ring (hasRing()); null when not in it. */
function focusIn(node) {
  const a = document.activeElement;
  if (!node?.isConnected || !a || a === node || !node.contains(a)) return null;
  return { what: whatIs(a) ?? '', ring: hasRing(a) };
}

const showing = (c) => !!c.getClientRects().length;

/** Focus the same control in the new block (of two links to the same place, the one showing), or
 *  else its open tab or first control; the empty tray, which has none, takes it itself: never
 *  nowhere. Only the keys' focus with a ring (byKeys()) follows its control to another page (a
 *  pager turns to it); after a mouse, pen or touch press, or with no ring, the pages stay as
 *  they are. */
function focusAgain(node, { what, ring }) {
  if (!node?.isConnected || node.contains(document.activeElement)) return;
  const all = [...node.querySelectorAll(CONTROLS)];
  const same = what ? all.filter((c) => whatIs(c) === what) : [];
  let hit = same.find(showing) ?? (ring && byKeys() ? same[0] : null);
  if (hit && !showing(hit)) turnTo(hit);
  if (!hit || hit.disabled || !showing(hit)) {
    hit = node.querySelector('[role="tab"][aria-selected="true"]')
      ?? all.find((c) => !c.disabled && c.tabIndex >= 0 && showing(c));
  }
  if (!hit) {
    hit = node.querySelector('.tray');   // its words ("no visitors yet today. ..."), no ring (site.css)
    if (hit) hit.tabIndex = -1;
  }
  hit?.focus({ preventScroll: true });
}

/** Turn each pager around a control to the page it is on. */
function turnTo(c) {
  for (let p = c.closest('.pager'); p; p = p.parentElement?.closest('.pager')) {
    const pages = [...p.children].filter((n) => !n.matches('.pager-bar, .slot-pager-probe'));
    const i = pages.findIndex((n) => n.contains(c));
    if (i >= 0 && pages[i].hidden) p.goTo(i);
  }
}

/* ----------------------------------------------------------------------
   a page left open keeps up: once a minute (the "updated 4 min ago." words too), when the tab
   shows again, when the page comes back from the back-forward cache, and on core's
   'ws:daychange' (the Kansas City day turned over: the "today" words go at once, with what the
   page has). It reads its files again when the last read is 15 minutes old, at once on a new
   day and on a back-forward-cache return; never while the tab is hidden, and never for the
   demo's files (they never change). A read that fails keeps what shows.
   ---------------------------------------------------------------------- */

function keepUp() {
  setInterval(() => check(), 60e3);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') check();
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) check({ now: true });
  });
  document.addEventListener('ws:daychange', () => check());
}

function check({ now = false } = {}) {
  if (todayKC() !== home.day) {
    home.next = 0;            // a new day: read again as soon as the tab shows
    redraw(home.data);
  } else if (home.waiting) {
    redraw(home.data);        // a block that was in use when its words changed
  } else {
    tickFresh();
  }
  if (reading || isDemo() || document.visibilityState === 'hidden') return;
  if (!now && Date.now() < home.next) return;
  reading = true;
  readFiles({ fresh: true }).then((data) => {
    home.next = Date.now() + READ_EVERY;
    redraw(kept(data));
    // the page has read its files again: core's "♥ 14 today" can follow from the same copies
    document.dispatchEvent(new CustomEvent('ws:reread'));
  }, (err) => {
    home.next = Date.now() + RETRY;   // what shows stays
    if (isQA()) console.error('qa: home: reading the files again failed', err);
  }).catch((err) => console.error(err)).finally(() => {
    reading = false;
  });
}

/** A file that was there and now is missing (404) keeps its last copy: a publish never takes
 *  one of these files away again. */
function kept(data) {
  const out = { ...data };
  for (const k of ['today', 'now', 'log', 'people', 'noonIndex']) if (out[k] == null) out[k] = home.data[k];
  return out;
}

/** Draw again from these files: the title and the weather, the window's plaque (and a newer noon
 *  photo), then every block whose words changed. */
function redraw(data) {
  const ctx = context(data);
  home.data = data;
  home.ctx = ctx;
  home.day = ctx.day;
  drawTitle(ctx);
  updateWindow(ctx);
  const was = home.nodes.folder;
  const { folder, extras, back } = blocks(ctx);
  home.lay.update(folder, extras);
  if (folder !== was) folder.remember?.();
  for (const [node, on] of back) focusAgain(node, on);
  tickFresh();
}

/* ----------------------------------------------------------------------
   1. the title row: the data's date, then the weather beside it
   ---------------------------------------------------------------------- */

function drawTitle(ctx) {
  const title = fmtDate(ctx.dataDay);
  if (h1.textContent !== title) {
    h1.textContent = title;
    h1.dataset.ol = title;
  }
  const weather = ctx.today?.weather ?? ctx.now?.weather ?? null;
  const isDayNow = ctx.now?.sun?.is_day ?? true;
  const key = JSON.stringify([weather, isDayNow]);
  if (key === weatherKey) return;
  weatherKey = key;
  const hud = weatherHud(weather, { isDay: isDayNow });
  if (weatherNode && hud) weatherNode.replaceWith(hud);
  else {
    weatherNode?.remove();
    if (hud) titleRow.append(hud);
  }
  weatherNode = hud;
}

/* ----------------------------------------------------------------------
   the layout. Phone (under 900px): one column, in this order: photo, folder, this winter (with
   the feeder's place), regulars. From 900px (the kit's .cols): the photo on the left and the
   folder on the right, always. "this winter" and the regulars (the extras) each go under the
   photo, under the folder, or across the whole width under both, whichever leaves the smallest
   hole under the shorter column without making the page much longer. That is measured, not
   guessed: a quiet day has one row of visitors, a busy day two, the chat tab is taller or
   shorter than the visitors, the first days have no regulars, and font sizes change with the
   screen's zoom. It is measured again whenever one of the blocks changes height (a tab, a page
   turn, the fonts arriving, a new width). Only the extras ever move: the photo and the folder
   (and the tab just clicked) stay where they are. update() puts new blocks in the old ones'
   places (a page left open: new visitors, a new day).
   ---------------------------------------------------------------------- */

/** Every way to place n extras: [['L', 'L'], ['L', 'R'], ...] (3^n; n is 2 at most). */
function plans(n) {
  let out = [[]];
  for (let i = 0; i < n; i++) out = out.flatMap((p) => PLACES.map((k) => [...p, k]));
  return out;
}

/** A block's height with its margins (0 while hidden). */
function outer(n) {
  if (n.hidden || !n.getClientRects().length) return 0;
  const cs = getComputedStyle(n);
  return n.getBoundingClientRect().height + (parseFloat(cs.marginTop) || 0) + (parseFloat(cs.marginBottom) || 0);
}

function layout(photo, firstFolder, firstExtras) {
  let folder = firstFolder;
  let extras = firstExtras;
  let blocks = [photo, folder, ...extras];
  const left = el('div', { class: 'stack is-loose' }, photo);
  const right = el('div', { class: 'stack is-loose' }, folder);
  const below = el('div', { class: 'stack is-loose' });   // full width, under both columns
  main.append(el('div', { class: 'cols' }, left, right), below);
  const boxes = { L: left, R: right, B: below };
  let now = null;   // where each extra is: ['R', 'B']

  // put each extra in its place; a block already in place is not touched. Where the browser has
  // moveBefore() a moved block stays as it was: the focus stays, and its slots drop in again only
  // when the tray pages again for its new width
  const put = (box, n, at) => {
    if (box.moveBefore && n.isConnected) box.moveBefore(n, at);
    else box.insertBefore(n, at);
  };
  const place = (plan) => {
    const keep = document.activeElement;
    const want = { L: [photo], R: [folder], B: [] };
    extras.forEach((n, i) => want[plan[i]].push(n));
    for (const k of PLACES) {
      want[k].forEach((n, i) => {
        const at = boxes[k].children[i];
        if (at !== n) put(boxes[k], n, at ?? null);
      });
    }
    below.hidden = !want.B.some((n) => !n.hidden);
    now = plan;
    if (keep && keep !== document.activeElement && keep.isConnected) keep.focus({ preventScroll: true });
  };

  // a tray of slots that just changed width pages again at once (the kit would do it a frame
  // later by itself), so it is measured with the right number of rows
  const rechunk = () => {
    for (const p of main.querySelectorAll('.slot-pager')) p.rechunk?.();
  };

  // the extras' heights at a column's width (under the folder) and at the full width. Measuring
  // moves them, so a tab or a page turn, which changes only the folder, reuses the last measure
  // while the width and the pixel sizes are the same. Fonts arriving change the extras' heights,
  // also in the places they are not in: that clears it (see the end of layout())
  let sizes = null;
  const sizeKey = () => {
    const root = getComputedStyle(document.documentElement);
    return [main.clientWidth, root.getPropertyValue('--px'), root.getPropertyValue('--fp1')].join('|');
  };
  const measure = () => {
    place(extras.map(() => 'R'));
    rechunk();
    const col = extras.map(outer);
    place(extras.map(() => 'B'));
    rechunk();
    const wide = extras.map(outer);
    return { key: sizeKey(), col, wide };
  };

  let seen = [];   // the blocks' heights after the last arrange
  const arrange = ({ fresh = true } = {}) => {
    const before = now;
    if (!WIDE.matches) {
      place(extras.map(() => 'B'));
    } else {
      if (fresh || !sizes || sizes.key !== sizeKey()) sizes = measure();
      const { col, wide } = sizes;
      const g = parseFloat(getComputedStyle(left).rowGap) || 0;
      const p = outer(photo);    // the photo and the folder never move
      const f = outer(folder);
      // score every plan: the hole under the shorter column, and how long the page gets
      const scored = plans(extras.length).map((plan) => {
        let l = p;
        let r = f;
        let b = 0;
        plan.forEach((k, i) => {
          if (k === 'L' && col[i]) l += g + col[i];
          if (k === 'R' && col[i]) r += g + col[i];
          if (k === 'B' && wide[i]) b += g + wide[i];
        });
        return { plan, hole: Math.abs(l - r), tall: Math.max(l, r) + b };
      });
      const shortest = Math.min(...scored.map((s) => s.tall));
      for (const s of scored) s.cost = s.hole + TALLER * (s.tall - shortest);
      scored.sort((a, b) => a.cost - b.cost);
      // keep the places the extras had unless another plan is clearly better (no jumping
      // about on every page turn for a few pixels)
      const was = scored.find((s) => before && s.plan.join() === before.join());
      const best = scored[0];
      const pick = was && was.cost - best.cost <= STAY && was.hole - best.hole <= STAY ? was : best;
      place(pick.plan);
    }
    rechunk();
    seen = blocks.map(outer);
  };

  // measure again when a block changes height; nothing happens when nothing moved
  let busy = false;
  let runs = [];          // when the observer last asked (to stop a layout that resizes itself)
  let paused = false;
  const relayout = ({ observed = false } = {}) => {
    if (busy || blocks.every((n, i) => Math.abs(outer(n) - (seen[i] ?? -1)) <= 1)) return;
    if (observed) {
      if (paused) return;
      const t = performance.now();
      runs = runs.filter((r) => t - r < 1000);
      runs.push(t);
      // never a loop: 8 rounds in a second means the layout keeps changing its own size, so
      // it stays as it is until the visitor does something or the window changes
      if (runs.length > 8) {
        paused = true;
        return;
      }
    } else {
      paused = false;
    }
    busy = true;
    try {
      arrange({ fresh: observed });   // something other than the folder changed: measure all again
    } finally {
      busy = false;
    }
  };

  busy = true;
  try {
    // where the extras were, before the first measure: under both columns (the phone's order)
    place(extras.map(() => 'B'));
    now = null;
    arrange();
  } finally {
    busy = false;
  }
  // the folder asks at once after a tab or a page turn (so the next frame is already right);
  // anything else (a new width, a photo that failed) is seen a frame later
  folder.relayout = relayout;
  WIDE.addEventListener('change', () => {
    seen = [];
    relayout();
  });
  let ro = null;
  if ('ResizeObserver' in window) {
    let queued = false;
    ro = new ResizeObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        relayout({ observed: true });
      });
    });
    for (const n of blocks) ro.observe(n);
    // a new window size is not a loop: count again
    window.addEventListener('resize', () => {
      paused = false;
      runs = [];
    });
  } else {
    window.addEventListener('resize', () => relayout());
  }
  // the fonts arrive after the first measure (they load from the web): measure again at once, so
  // a later tab or page turn never chooses with the fallback font's heights
  document.fonts?.addEventListener?.('loadingdone', () => {
    sizes = null;
    seen = [];
    relayout();
  });

  return {
    /** The folder and the extras, new or the same: a new block takes the old one's place (the
     *  old one goes), the same block stays where it is. The photo never changes. */
    update(nextFolder, nextExtras) {
      const old = [folder, ...extras];
      const next = [nextFolder, ...nextExtras];
      if (old.length === next.length && old.every((n, i) => n === next[i])) return;
      for (const n of old) {
        if (next.includes(n)) continue;
        ro?.unobserve(n);
        // (one can be inside a new one now: the feeder's place in a new "this winter" box)
        if (!next.some((m) => m.contains(n))) n.remove();
      }
      for (const n of next) if (!old.includes(n)) ro?.observe(n);
      if (nextExtras.length !== extras.length) now = null;   // other extras: no places to keep
      folder = nextFolder;
      extras = nextExtras;
      blocks = [photo, folder, ...extras];
      folder.relayout = relayout;
      seen = [];
      busy = true;
      try {
        arrange();
      } finally {
        busy = false;
      }
    },
  };
}

/* ----------------------------------------------------------------------
   2. the window: the noon photo
   ---------------------------------------------------------------------- */

/** The newest noon photo: today's, else the newest day in noon/index.json (mornings). A day's
 *  photo counts only in a file made after that day's noon (noonPassed). */
function pickNoon({ today, noonIndex, dataDay }) {
  const n = today?.noon;
  if (n && (n.photo || n.thumb) && noonPassed(dataDay, today.generated)) {
    return { date: dataDay, photo: n.photo || null, thumb: n.thumb || null };
  }
  const days = (Array.isArray(noonIndex?.days) ? noonIndex.days : [])
    .filter((d) => d && isDay(d.date) && (d.photo || d.thumb) && noonPassed(d.date, noonIndex.generated))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const d = days.at(-1);
  return d ? { date: d.date, photo: d.photo || null, thumb: d.thumb || null } : null;
}

function samePick(a, b) {
  return (!a && !b) || (!!a && !!b && a.date === b.date && a.photo === b.photo && a.thumb === b.thumb);
}

function noonAlt(pick) {
  return `the window at noon, ${fmtDate(pick.date)}`;
}

/** The plaque compares the photo's day with today (the demo's own day in demo mode). */
function plaque(pick, { dataDay }) {
  const ref = isDemo() ? dataDay : todayKC();
  const ago = daysBetween(pick.date, ref);
  return ago === 0 ? 'noon today'
    : ago === 1 ? 'noon yesterday'
    : `noon, ${fmtDate(pick.date, { weekday: false })}`;
}

/** Today's picture: the noon photo in a frame with its plaque, or "no noon photo yet." (live: in
 *  the live picture's 16:9 room, an emptyFrame, instead of the short panel). */
function noonBody(pick, ctx, live) {
  if (!pick) {
    return live
      ? emptyFrame(NO_NOON, { picture: 'bare-sill', ratio: '16 / 9' })
      : panel({}, emptyState(NO_NOON, { picture: 'bare-sill' }));
  }
  // the big photo gone from the server: the kit tries the thumb, then hides the plaque
  // (has-room: with a live view the plaque's room stays even when the photo can't load)
  return photoFrame({
    src: pick.photo ?? pick.thumb, fallback: pick.thumb, full: pick.photo ?? undefined,
    alt: noonAlt(pick), ratio: '16 / 9', caption: plaque(pick, ctx), eager: true,
    cls: live ? 'has-room' : undefined,
  });
}

/** The window section. live: the live view will start in it (live.js), so it has the live
 *  picture's shape from the first paint: today's picture in a 16:9 frame that keeps the plaque's
 *  room (with no photo, "no noon photo yet." in an emptyFrame instead of the short panel) and
 *  the live view's line under it, empty (section.picture, section.bar). */
function noonBlock(pick, ctx, live = false) {
  const body = noonBody(pick, ctx, live);
  const section = el('section', { 'aria-labelledby': 'home-window' },
    el('h2', { id: 'home-window', class: 'sr-only' }, 'the window'), body);
  section.picture = body;
  if (live) {
    section.bar = liveBar('');
    section.append(section.bar);
  }
  return section;
}

/** The window on a page left open: the plaque follows the clock ("noon today" turns "noon
 *  yesterday" at midnight), and a newer noon photo comes into the same frame. With the live view
 *  the picture is never a new element (live.js keeps this one and puts it back itself): its
 *  very first noon photo then shows on the next visit. */
function updateWindow(ctx) {
  const pick = pickNoon(ctx);
  const body = home.win.picture;
  if (samePick(pick, home.pick)) {
    if (pick) body.setCaption?.(plaque(pick, ctx));
    return;
  }
  if (pick && body.setSrc) {
    body.setSrc(pick.photo ?? pick.thumb, {
      alt: noonAlt(pick), caption: plaque(pick, ctx), full: pick.photo ?? undefined, fallback: pick.thumb,
    });
    home.pick = pick;
    return;
  }
  if (home.live) return;
  const next = noonBody(pick, ctx, false);
  body.replaceWith(next);
  home.win.picture = next;
  home.pick = pick;
}

/* ----------------------------------------------------------------------
   3. today: the folder [visitors | chat]
   ---------------------------------------------------------------------- */

/** How fresh the list is, over the tray: "updated 4 min ago.", or "last update yesterday."
 *  when the data is from an earlier day. Nothing for the demo (its day is long gone) or
 *  without a time. The words follow the clock while the page stays open (tickFresh). */
function freshWords({ today, dataDay, stale }) {
  if (isDemo() || !today) return '';
  const made = toDate(today.generated);
  const now = new Date();
  const when = made ? fmtRelative(made > now ? now : made, now)   // a clock ahead: "just now"
    : stale ? fmtRelative(dataDay, now) : '';
  return when ? (stale ? `last update ${when}.` : `updated ${when}.`) : '';
}

function freshness(ctx) {
  const first = freshWords(ctx);
  if (!first) return null;
  freshLine = el('p', {}, first);
  return el('div', { class: 'tray-head' }, freshLine);
}

function tickFresh() {
  if (!freshLine?.isConnected) return;
  // a folder still waiting for its visitor (inUse()) keeps the time of the list it shows
  const w = freshWords(home.drawn.folder ?? home.ctx);
  if (w && w !== freshLine.textContent) freshLine.textContent = w;
}

/** The folder's key: the words it shows (not the "updated 4 min ago." line: tickFresh). */
function folderKey({ today, log, idx, people, dataDay, stale }) {
  const shown = shownVisitors(today, log, idx);
  const ids = [...new Set(shown.map((s) => s.species))];
  const regs = (Array.isArray(people?.individuals) ? people.individuals : []).filter(isRegular).map((r) => [r.id, r.name]);
  return JSON.stringify([dataDay, stale, !!today, !!toDate(today?.generated), shown,
    ids.map((id) => log?.species?.[id] ?? null), regs]);
}

function visitorsBlock(ctx, state) {
  const { today, log, idx, people, dataDay, stale, generic } = ctx;

  // today's sightings, newest first, as the site may show them (core: never a person, never a
  // secret not found yet; the "♥ 14 today" readout counts the same list)
  const sightings = shownVisitors(today, log, idx);

  // one group per species, in the order of each one's newest sighting
  const groups = new Map();
  for (const s of sightings) {
    if (!groups.has(s.species)) groups.set(s.species, []);
    groups.get(s.species).push(s);
  }

  // "new" = first seen on the data's day; never for the unknown bird / critter
  const isNew = (id) => !generic(id) && !!log?.species?.[id] && kcDateKey(log.species[id].first) === dataDay;
  // the tier on the data's day (without species.json every species would look "secret": use the log's)
  const tierOn = (id) => (idx.species.length ? idx.tierFor(id, dataDay) : log?.species?.[id]?.tier_now ?? null);
  // a found secret: the log or the sighting says so, or it is not expected this season
  const found = (id, s) => !generic(id) && (log?.species?.[id]?.secret === true
    || log?.species?.[id]?.tier_now === 'secret' || s?.secret === true || s?.tier === 'secret'
    || tierOn(id) === 'secret');

  const head = freshness(ctx);

  if (!groups.size) {
    // old data says so above: then "yet today" would not be true
    const none = stale ? 'no visitors that day.' : 'no visitors yet today.';
    const box = trayFrame({}, emptyState(`${none} ${PURPOSE}`, { picture: 'empty-feeder' }));
    if (head) box.querySelector('.tray').prepend(head);
    box.remember = () => writeURL(null, 0);
    return box;
  }

  // visitors: one slot per species
  const cells = [...groups].map(([id, list]) => {
    const entry = log?.species?.[id] ?? null;
    const sp = idx.get(id);
    const name = idx.label(id);
    const shape = idx.shape(id) || 'songbird';
    const newest = list[0];
    const secret = found(id, newest);
    const fresh = isNew(id);
    const href = entry ? `entry.html?id=${encodeURIComponent(id)}` : undefined;
    const n = list.length;
    const plain = generic(id);
    const cell = slot({
      name, shape, seen: true, count: n, isNew: fresh, href,
      thumb: list.find((s) => s.thumb)?.thumb ?? entry?.best?.thumb ?? null,
      tag: secret ? 'secret!' : undefined, tier: secret ? 'secret' : undefined,
      label: [name, secret && 'secret!', fresh && 'new', `seen ${fmtNum(n)} time${n === 1 ? '' : 's'}${stale ? '' : ' today'}`]
        .filter(Boolean).join(', '),
      tip: () => infoCard({
        name,
        sci: plain ? undefined : sp.sci,
        tier: plain ? undefined : (secret ? 'secret' : tierOn(id) ?? undefined),
        seen: entry?.seen,
        last: entry?.last ?? newest.ts,
        photo: entry?.best?.photo ?? entry?.best?.thumb ?? newest.photo ?? newest.thumb ?? null,
        shape,
        hint: plain ? 'not named yet.' : undefined,
        href,
      }),
    });
    cell.querySelector('.slot')?.setAttribute('data-id', id);   // its species: found again when drawn again (whatIs())
    return cell;
  });

  // chat: one line per sighting, newest first, five a page. "for the first time" goes on the
  // oldest sighting today that has a real time (one with a broken time says nothing about order)
  const firsts = new Set();
  for (const [id, list] of groups) if (isNew(id)) firsts.add(list.findLast((s) => toDate(s.ts)) ?? list.at(-1));
  const regs = new Map((Array.isArray(people?.individuals) ? people.individuals : [])
    .filter(isRegular)
    .map((r) => [String(r.id), r]));
  const lines = sightings.map((s) => {
    const name = idx.label(s.species);
    const tail = firsts.has(s) ? ' for the first time' : '';
    const reg = s.individual != null ? regs.get(String(s.individual)) : null;
    const at = toDate(s.ts) ?? '';   // a broken time shows no time, never the raw text
    if (reg) {
      const line = chatLine({
        time: at, name: String(reg.name).trim(), href: `regular.html?id=${encodeURIComponent(reg.id)}`,
        text: `the ${name} stopped by${tail}`, heart: true,
      });
      // its sighting: this line found again when drawn again, not another one of the same regular (whatIs())
      const visit = String(s.id ?? s.ts ?? '');
      if (visit) line.querySelector('.chat-name')?.setAttribute('data-visit', visit);
      return line;
    }
    return chatLine({ time: at, text: `${article(name)} ${name} stopped by${tail}` });
  });
  const chatPages = [];
  for (let i = 0; i < lines.length; i += CHAT_PER_PAGE) {
    // no title (the folder tab says "chat"); the kit's "spotted!" tag hangs on its corner
    chatPages.push(windowChat(lines.slice(i, i + CHAT_PER_PAGE), { title: '', tag: 'spotted!' }));
  }

  const open = { tab: state.tab };
  // a page turn or a new tab can change the folder's height: the layout looks again at once
  const turned = () => {
    remember();
    folder.relayout?.();
  };
  const pagers = {
    visitors: slotPager(cells, {
      rows: 2, label: 'visitor pages', gridLabel: "today's visitors",
      start: state.tab === 'visitors' ? state.page : 0, onChange: turned,
    }),
    chat: pager(chatPages, {
      label: 'chat pages', start: state.tab === 'chat' ? state.page : 0, onChange: turned,
    }),
  };
  const show = (key) => {
    for (const k of TABS) pagers[k].hidden = k !== key;
  };
  const remember = () => writeURL(open.tab, pagers[open.tab].page());

  const folder = tabs([{ key: 'visitors', label: 'visitors' }, { key: 'chat', label: 'chat' }], {
    selected: open.tab,
    label: 'today at the window',
    onChange: (key) => {
      open.tab = key;
      pagers[key].goTo(0, { quiet: true });   // a new tab starts on its first page
      show(key);
      turned();
    },
  });
  show(open.tab);
  folder.querySelector('[role="tabpanel"]').append(el('div', { class: 'tray' }, head, pagers.visitors, pagers.chat));
  folder.remember = remember;
  return folder;
}

/** ?tab and ?page in the address bar (only when not the default), keeping ?demo / ?empty / ?qa. */
function writeURL(tab, page) {
  const url = new URL(location.href);
  if (tab && tab !== 'visitors') url.searchParams.set('tab', tab);
  else url.searchParams.delete('tab');
  if (tab && page > 0) url.searchParams.set('page', String(page + 1));
  else url.searchParams.delete('page');
  if (url.href !== location.href) history.replaceState(history.state, '', url);
}

/* ----------------------------------------------------------------------
   4. this winter: the season's meter (core's seasonTally: the logbook's own count)
   ---------------------------------------------------------------------- */

function seasonKey({ log, idx, dataDay }) {
  const season = seasonOf(dataDay);
  const { spotted, expected } = seasonTally(log, idx, season);
  return JSON.stringify([season, spotted, expected]);
}

function seasonPanel({ log, idx, dataDay }) {
  const season = seasonOf(dataDay);
  const { spotted, expected } = seasonTally(log, idx, season);
  if (!season || !expected) return null;
  return panel({ title: `this ${season}` },
    el('div', { class: 'row is-apart' },
      meter(spotted, expected),
      button('open the logbook', { href: 'logbook.html', kind: 'secondary', iconAfter: 'arrow-right' })));
}

/* ----------------------------------------------------------------------
   6. regulars: one row of name tags, latest visit first
   ---------------------------------------------------------------------- */

/** The strip's key: the regulars as listed, and whether each one's species is in the log (a
 *  slot names its species only where that may be said). */
function regularsKey({ people, log }) {
  const list = (Array.isArray(people?.individuals) ? people.individuals : []).filter(isRegular);
  return JSON.stringify([list, list.map((r) => !!log?.species?.[r.species])]);
}

function regularsStrip({ people, idx, log }) {
  const list = (Array.isArray(people?.individuals) ? people.individuals : [])
    .filter(isRegular)
    .sort((a, b) => time(b.last) - time(a.last));
  if (!list.length) return null;
  // the kit's regular slot: cover thumb, their own name tag, visits; the species named only where
  // allowed. Each slot says who it is (keepOf())
  const cells = list.map((r) => {
    const cell = regularSlot(r, { idx, log });
    cell.querySelector('.slot')?.setAttribute('data-regular', String(r.id ?? ''));
    return cell;
  });
  // drawn again on a page left open (a regular came again): on page 1 it stays there, the newest
  // in front; on a later page it opens on the regulars the old strip showed, never back on page
  // 1 under a visitor paging through it. Not by the page number: the new strip is measured in
  // another place first, with rows of another width (layout()). By a slot (slotPager's keep):
  // the place of one of them in the new list
  const keep = keepOf(home?.nodes.regulars, list);
  return trayFrame({
    head: [el('h2', {}, 'regulars'), button('all regulars', { kind: 'quiet', href: 'regulars.html', iconAfter: 'arrow-right' })],
  }, slotPager(cells, { rows: 1, named: true, label: 'regular pages', gridLabel: 'regulars', keep }));
}

/** The slot a strip drawn again keeps in view: the place in the new list of the first regular
 *  the old strip showed who did not move up. A regular who came again goes to the front (page
 *  1), and each one who was in front of them moves one place on, so the old strip's first place
 *  may now hold one from the page before. Else that first place. 0 (page 1) for no strip, nothing
 *  showing, or a strip on page 1: it stays there with the newest in front, as many as came. */
function keepOf(node, list) {
  const slots = node ? [...node.querySelectorAll('.slot-pager .slot')] : [];
  const first = slots.findIndex((s) => s.getClientRects().length > 0);
  if (first <= 0) return 0;
  const at = new Map(list.map((r, j) => [String(r.id ?? ''), j]));
  for (let i = first; i < slots.length && slots[i].getClientRects().length > 0; i++) {
    const j = at.get(slots[i].dataset.regular ?? '');
    if (j != null && j >= i) return j;
  }
  return first;
}

/* ----------------------------------------------------------------------
   something went wrong: one calm panel, the title stays
   ---------------------------------------------------------------------- */

function showBroken() {
  for (const n of [...main.children]) if (n !== titleRow && n.tagName !== 'NOSCRIPT') n.remove();
  main.append(panel({}, emptyState('this page did not load. try again soon.', {
    picture: 'sleepy-bird',
    action: button('try again', { kind: 'secondary', onClick: () => location.reload() }),
  })));
}
