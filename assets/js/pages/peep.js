/**
 * windowsill · pages/peep.js  (peep.html)
 * pixel peep: one bird from the logbook a day, as a mosaic 6 big pixels across. Each wrong pick
 * shows it sharper (9, 16, 24, 48, then 144 pixels: the photo at one cell per art pixel); 8 names
 * in the tray, 6 picks. The rules are pages/peep-rules.js (node checks them:
 * tools/dev/peep_rules.test.mjs). Reads data/log.json and data/species.json (both strict).
 *   a game       title row (+ "streak 4"), the photo frame (the mosaic, the step on its top
 *                corner, its plaque "pick 1 / 6") and the tray: the 8 names as slots, arrow keys
 *                between them. A wrong pick is put out, the picture sharpens and a polite line
 *                says so. A picture that will not load: a line and "try again" in its place, and
 *                no picks until it is in (a game is never spent blind). From 900px, and on a
 *                phone held sideways, the frame is on the left and the tray on the right.
 *   done         the frame shows the photo itself (pixel or clear, opens full size), its plaque
 *                the score; a panel with the bird's name, how it went, the streak, "copy
 *                result", "share" (where there is a share sheet), "open entry" and the wait for
 *                the next bird; the tray shows the picks (the bird with its photo and a hanging
 *                tag, "spotted" or "this one"; the misses out)
 *   the wait     fewer than 8 birds that can be the answer (the real site's first weeks): an
 *                empty frame saying what the game is and when it starts, the tray with the meter
 *                ("3 / 8 kinds"), the kinds so far and "not yet" silhouettes, "open the logbook"
 *   nothing yet  no logbook at all (?empty=1): one panel
 *   broken       "this page did not load." and "try again" (a file that did not load)
 * The day is kansas city's. The demo (?demo=1, or nothing published yet) plays the demo
 * logbook's birds on today's date and keeps its games apart ('peep-demo' in core.store; the
 * real ones are 'peep'). A game is kept as it goes, so it picks up where it was left. Every
 * write starts from the copy in the store (another tab may have played since): a game only
 * moves on, and a tab that would play on a game another tab moved on shows that game instead.
 * Left open: a new day brings its bird where nobody is mid-game (said, and the focus goes to
 * "how it works", never onto a name); mid-game: a toast and a "new bird" button; yesterday's
 * game finished after midnight keeps its result, with "new bird" in place of the wait. The wait
 * reads the logbook again every 15 minutes while it shows, on 'ws:reread', when the tab comes
 * back after 15 minutes and from the back-forward cache; a game played in another tab shows here
 * too ('storage'). A view is drawn again only when what it says changed, never under an open
 * sheet, with the focus on the same control. Brief: scratch map brief-pixel-peep.
 */
import {
  mountChrome, loadJSON, buildSpeciesIndex, el, rootURL, todayKC, isDemo, store,
} from '../core.js';
import {
  panel, trayFrame, slot, slotGrid, setSlotOut, button, meter, hud, emptyState, emptyFrame,
  pixelPhoto, toast, copyText, canShare, shareText, openSheet, byKeys, hasRing,
} from '../ui.js';
import { paintCanvas, loadPhoto } from '../canvas.js';
import {
  GUESSES, SIZE, WORK, READY, CHOICES, candidates, birdOfDay, waiting, waitLine, choicesFor,
  cellsAt, stateOf, pickWords, scoreText, shareLine, stepWords, wrongLine, itWas, mosaic,
  readSave, keepGame, shownStreak, msToNextDay, formatWait,
} from './peep-rules.js';

mountChrome({ active: 'peep' });

const main = document.getElementById('main');
const titleRow = main.querySelector('.title-row');
const READ_EVERY = 15 * 60e3;   // the wait reads the logbook again this often
const KEYS = 'ArrowLeft ArrowRight ArrowUp ArrowDown Home End';   // the tray's own keys
// "not yet" silhouettes: feeder shapes, the ones the kinds so far have left out
const SHAPES = ['cardinal', 'jay', 'chickadee', 'woodpecker', 'finch', 'sparrow', 'dove', 'nuthatch', 'wren', 'thrush'];

let log = null;      // log.json
let idx = null;      // species.json, indexed (core's buildSpeciesIndex)
let list = [];       // the birds that can be the answer (peep-rules candidates)
let save = null;     // the games kept on this device (peep-rules readSave), as last read
let saveKey = 'peep';
let view = null;     // what shows: { kind: 'play' | 'done' | 'wait' | 'empty' | 'broken', ... }

const today = () => todayKC();
const label = (id) => idx?.label(id) ?? String(id).replace(/-/g, ' ');
const shapeOf = (id) => idx?.byId.get(id)?.shape || 'songbird';
const nextWords = () => `next bird in ${formatWait(msToNextDay())}`;

/* ----------------------------------------------------------------------
   the saved games: the copy in the store is the one that counts
   ---------------------------------------------------------------------- */

/** The saved games as they are now: the store's copy, checked (another tab may have played
 *  since this one read it), or this tab's own where the browser keeps nothing. */
function latest() {
  return readSave(store.get(saveKey) ?? save, today());
}

/** A day's game kept on top of the store's copy (peep-rules keepGame). false: the saved game
 *  had moved on in another tab; it stands, and save is now that copy. */
function keep(day, rec) {
  const now = latest();
  const ok = keepGame(now, day, rec);
  save = now;
  if (ok) store.set(saveKey, save);
  return ok;
}

/** What a game's view shows, as words: a view is drawn again only when they change. */
function keyOf(day, rec) {
  const st = stateOf(rec.guesses, rec.pick);
  return st.done
    ? `done ${day} ${rec.guesses.join(',')} ${shownStreak(save, today())}`
    : `play ${day} ${rec.guesses.join(',')}`;
}

/* ----------------------------------------------------------------------
   the page's own lines
   ---------------------------------------------------------------------- */

/** Says something to screen readers once (emptied first, so the same words are said again). */
function sayer() {
  const status = el('p', { class: 'sr-only peep-say', role: 'status' });
  let t = 0;
  status.say = (text) => {
    status.textContent = '';
    clearTimeout(t);
    t = setTimeout(() => { status.textContent = text; }, 60);
  };
  return status;
}
const pageSay = sayer();
titleRow.after(pageSay);

/* the streak beside the title, while one runs (a game and its result only; a 0 says nothing
   there, the result panel has it). Words only: the heart is the site's "visitors today", and an
   icon would push the title row onto two lines on a small phone */
let streakHud = null;
function drawStreak(n) {
  const node = n > 0 ? hud(`streak ${n}`, { icon: null, cls: 'peep-streak' }) : null;
  if (streakHud && node) streakHud.replaceWith(node);
  else {
    streakHud?.remove();
    if (node) titleRow.append(node);
  }
  streakHud = node;
}

/** Everything after the title row goes (the status line stays). */
function clearMain() {
  for (const n of [...main.children]) if (!n.matches('.title-row, noscript, .peep-say')) n.remove();
}

/* ----------------------------------------------------------------------
   the mosaic
   ---------------------------------------------------------------------- */

const pictures = new Map();   // 'path|path#n' -> Promise of { data, square } (one that failed is dropped)
let fresh = 0;                // "try again" counts up: new addresses (canvas.js keeps a failed one)

/** Where a game's picture may be: its own thumb and photo, then the logbook's current ones for
 *  that bird (the saved picture may have been taken off the site since the game began). */
function picturePaths(rec) {
  const now = list.find((c) => c.id === rec.pick);
  return [...new Set([rec.img, rec.photo, now?.thumb, now?.photo].filter(Boolean))];
}

/** The day's photo read once as a WORK x WORK square: its pixels (data) for the mosaic, or only
 *  the square when the browser will not hand them over (then it is drawn smaller instead).
 *  Each path in turn; null when none loads. */
function pictureOf(paths) {
  const key = `${paths.join('|')}#${fresh}`;
  if (!pictures.has(key)) {
    const n = fresh;
    const job = (async () => {
      for (const p of paths) {
        const url = rootURL(p);
        const img = await loadPhoto(n ? `${url}${url.includes('?') ? '&' : '?'}r=${n}` : url);
        if (img) return readPicture(img);
      }
      return null;
    })();
    pictures.set(key, job);
    job.then((pic) => {
      if (!pic) pictures.delete(key);
    });
  }
  return pictures.get(key);
}

function readPicture(img) {
  const square = document.createElement('canvas');
  square.width = WORK;
  square.height = WORK;
  const ctx = square.getContext('2d');
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  const side = Math.min(iw, ih);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, (iw - side) / 2, (ih - side) / 2, side, side, 0, 0, WORK, WORK);
  try {
    return { data: ctx.getImageData(0, 0, WORK, WORK).data, square };
  } catch {
    return { data: null, square };
  }
}

/** The picture as n x n cells on an n x n canvas: each cell the average of its square. */
function cellsCanvas(pic, n) {
  const small = document.createElement('canvas');
  small.width = n;
  small.height = n;
  const ctx = small.getContext('2d');
  if (pic.data) {
    const im = ctx.createImageData(n, n);
    mosaic(pic.data, WORK, WORK, n).forEach(([r, g, b], i) => im.data.set([r, g, b, 255], i * 4));
    ctx.putImageData(im, 0, 0);
  } else {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(pic.square, 0, 0, n, n);
  }
  return small;
}

/** Paint a step into the mosaic's canvas: SIZE x SIZE art pixels, each cell a whole number of them. */
function paintStep(canvas, pic, step) {
  const small = cellsCanvas(pic, cellsAt(step));
  return paintCanvas(canvas, SIZE, SIZE, (ctx) => {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(small, 0, 0, SIZE, SIZE);
  });
}

const mysteryLabel = (step) => `the bird to name, ${stepWords(step)} across`;

/** A game's step: its words, and the mosaic once the picture is in. */
function showStep(v, step) {
  v.at = step;
  v.canvas.setAttribute('aria-label', mysteryLabel(step));
  v.step.querySelector('.lbl').textContent = stepWords(step);
  if (v.pic) paintStep(v.canvas, v.pic, step).catch((err) => console.error(err));
}

/** A game's picture. Until it is in there are no picks; one that will not load shows a line and
 *  "try again" in its place (and says so), so a game is never spent on a picture nobody saw. */
function loadPicture(v) {
  v.pic = undefined;   // on its way
  return pictureOf(v.paths).then((pic) => {
    if (!v.node.isConnected) return;
    v.pic = pic;
    setMissing(v, !pic);
    if (pic) showStep(v, v.at);
    else pageSay.say('the picture did not load. try again.');
  });
}

function setMissing(v, missing) {
  if (missing && !v.missing) {
    v.missing = el('div', { class: 'frame-empty peep-missing', style: { '--ratio': '1 / 1' } },
      emptyState('the picture did not load. try again.', {
        picture: 'sleepy-bird',
        action: keyed(button('try again', { kind: 'secondary', onClick: () => retry(v) }), 'again'),
      }));
    v.frame.stage.append(v.missing);
  }
  if (v.missing) v.missing.hidden = !missing;
  v.canvas.hidden = missing;
  v.step.hidden = missing;
  // the names stay where they are, but say they can't be picked yet
  for (const s of v.grid.querySelectorAll('.slot:not(.is-out)')) {
    if (missing) s.setAttribute('aria-disabled', 'true');
    else s.removeAttribute('aria-disabled');
  }
}

/** "try again", the browser back online or the tab shown again: the picture once more, at new
 *  addresses. When "try again" had the focus, the names get it once the picture is in. */
function retry(v) {
  if (v?.kind !== 'play' || !v.node.isConnected || v.pic !== null) return;
  const had = !!v.missing?.contains(document.activeElement);
  fresh += 1;
  loadPicture(v).then(() => {
    if (!had || !v.pic || !v.node.isConnected) return;
    const s = v.grid.querySelector('.slot[tabindex="0"]') ?? v.grid.querySelector('.slot:not(.is-out)');
    s?.focus({ preventScroll: true });
    if (byKeys()) inView(s);
  });
}

/* ----------------------------------------------------------------------
   the photo frame and the tray
   ---------------------------------------------------------------------- */

/** The kit's photo frame around a 144 ap square, its plaque words only (the kit's recipe: pips
 *  belong on cream panels, never on the wood). */
function frameNode() {
  const stage = el('div', { class: 'peep-stage' });
  const words = el('span', { class: 'lbl' });
  const plaque = el('figcaption', { class: 'caption peep-plaque' }, words);
  const fig = el('figure', { class: 'photo-frame peep-frame' }, stage, plaque);
  return { fig, stage, plaque, words };
}

function setPlaque(f, text) {
  if (f.words.textContent !== text) f.words.textContent = text;
}

/** How the game goes, in a sheet. Opened from the wait, it says how the game will go. */
function howItWorks(e, { wait = false } = {}) {
  const lines = wait ? [
    'one bird from the logbook each day, in big pixels.',
    `pick its name from ${CHOICES} names. each wrong pick shows it sharper.`,
    `you get ${GUESSES} picks. it starts the day after there are ${READY} kinds of bird to guess.`,
  ] : [
    'one bird from the logbook each day, in big pixels.',
    `pick its name from the ${CHOICES} in the tray. each wrong pick shows it sharper.`,
    `you get ${GUESSES} picks. a new bird comes at midnight, kansas city time.`,
    'by keys: tab to the names, the arrow keys move between them and enter picks.',
  ];
  openSheet(el('div', { class: 'stack' }, lines.map((t) => el('p', {}, t))), {
    title: 'how it works',
    opener: e?.currentTarget,
  });
}
const howButton = ({ wait = false } = {}) => keyed(button('how it works', {
  kind: 'quiet', onClick: (e) => howItWorks(e, { wait }),
}), 'how');

function keyed(node, key) {
  node.dataset.key = key;
  return node;
}

/* arrow keys between the tray's slots (one Tab stop for all 8): left / right go along the
   rows, up / down along the columns, Home / End to the first / last; an out slot is skipped */
const columns = (grid) => {
  const cells = [...grid.children];
  const top = cells[0]?.offsetTop;
  return Math.max(1, cells.filter((c) => c.offsetTop === top).length);
};

/* a name reached by keys: its whole cell (the slot and its name) in view, clear of the phone
   dock (block 'nearest' keeps to html's scroll-padding in all three engines; focus() alone
   does not) */
const inView = (s) => (s?.closest('.slot-cell') ?? s)?.scrollIntoView({ block: 'nearest' });

function roving(grid) {
  const slots = () => [...grid.querySelectorAll('.slot')];
  const isIn = (s) => !!s && !s.classList.contains('is-out');
  const current = (s) => {
    for (const x of slots()) if (isIn(x)) x.tabIndex = x === s ? 0 : -1;
  };
  grid.addEventListener('focusin', (e) => {
    const s = e.target.closest?.('.slot');
    if (isIn(s)) current(s);
  });
  grid.addEventListener('keydown', (e) => {
    // a held Enter repeats: one press, one pick (the focus has already moved on to the next name)
    if (e.repeat && e.key === 'Enter' && e.target.closest?.('.slot')) {
      e.preventDefault();
      return;
    }
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const s = e.target.closest?.('.slot');
    if (!s) return;
    const all = slots();
    const at = all.indexOf(s);
    const scan = (from, by) => {
      for (let j = from + by; j >= 0 && j < all.length; j += by) if (isIn(all[j])) return j;
      return -1;
    };
    const cols = columns(grid);
    const to = { ArrowRight: () => scan(at, 1), ArrowLeft: () => scan(at, -1), ArrowDown: () => scan(at, cols),
      ArrowUp: () => scan(at, -cols), Home: () => scan(-1, 1), End: () => scan(all.length, -1) }[e.key];
    if (!to) return;
    e.preventDefault();
    const j = to();
    if (j >= 0) {
      current(all[j]);
      all[j].focus({ preventScroll: true });
      inView(all[j]);
    }
  });
  /* a slot just put out: the next one in (after it, then from the start) takes its Tab stop,
     and the focus when it had it (in view when the keys moved it) */
  grid.wsOut = (s, hadFocus) => {
    const all = slots();
    const at = all.indexOf(s);
    const next = [...all.slice(at + 1), ...all.slice(0, at)].find(isIn);
    if (!next) return;
    if (!all.some((x) => isIn(x) && x.tabIndex === 0)) current(next);
    if (hadFocus) {
      current(next);
      next.focus({ preventScroll: true });
      if (byKeys()) inView(next);
    }
  };
  current(slots().find(isIn));
}

/* ----------------------------------------------------------------------
   the views
   ---------------------------------------------------------------------- */

/** A day's game: the saved one, else a new one for the day's bird (kept at once, so the 8 names
 *  never change under the visitor; another tab's when it made one first). null before the
 *  first game. */
function gameFor(day) {
  if (save.days[day]) return save.days[day];
  const bird = birdOfDay(list, day);
  if (!bird) return null;
  const now = latest();
  if (!now.days[day]) {
    now.days[day] = {
      n: bird.n, pick: bird.id, img: bird.thumb, photo: bird.photo,
      slots: choicesFor(bird.id, day, idx, log), guesses: [], done: false, step: 0,
    };
    store.set(saveKey, now);
  }
  save = now;
  return save.days[day];
}

/** The game, the result or the wait for a day (today unless it says): built anew, then swapped
 *  in for what shows. The focus stays on the same control; in another view (a new day's game,
 *  game #1 after the wait) it goes to "how it works", never onto a name, and the new game is
 *  said, so the last game's line goes. */
function draw({ focus = null, day = today() } = {}) {
  if (!log) {
    showEmpty();
    return;
  }
  const rec = gameFor(day);
  const next = !rec ? waitView() : stateOf(rec.guesses, rec.pick).done ? doneView(day, rec) : playView(day, rec);
  const was = view;
  const keepFocus = was?.node?.isConnected ? focusIn(was.node) : null;
  const moved = !was || was.kind !== next.kind || was.day !== next.day;
  clearMain();
  main.append(next.node);
  view = next;
  if (was && moved && next.kind === 'play') {
    pageSay.say(`a new bird. pick ${stateOf(rec.guesses, rec.pick).picks + 1} of ${GUESSES}.`);
  }
  if (focus) focus(next);
  else focusAgain(next.node, keepFocus, { moved });
}

function playView(day, rec) {
  const st = stateOf(rec.guesses, rec.pick);
  const stale = day !== today();   // yesterday's game, left mid-game: "new bird" leads on
  drawStreak(shownStreak(save, today()));
  const f = frameNode();
  const canvas = el('canvas', { class: 'peep-mosaic', width: SIZE, height: SIZE, role: 'img', 'aria-label': mysteryLabel(st.step) });
  const step = hud(stepWords(st.step), { icon: null, small: true, cls: 'peep-step' });
  step.setAttribute('aria-hidden', 'true');
  step.hidden = true;   // shown once the picture is in
  f.stage.append(canvas, step);
  setPlaque(f, pickWords(rec.guesses, rec.pick));

  const cells = new Map();
  const grid = slotGrid(rec.slots.map((id) => {
    const cell = slot({
      name: label(id), shape: shapeOf(id), label: label(id), onClick: () => pick(id),
      out: rec.guesses.includes(id) && id !== rec.pick,
    });
    const s = keyed(cell.querySelector('.slot'), `slot ${id}`);
    s.setAttribute('aria-keyshortcuts', KEYS);
    cells.set(id, cell);
    return cell;
  }), { label: 'pick a name' });
  roving(grid);
  const tray = trayFrame({ cls: 'peep-tray', foot: [stale ? newBirdButton() : null, howButton()] }, grid);
  const node = el('div', { class: 'peep is-play' }, f.fig, tray);
  const foot = tray.querySelector('.tray-foot');
  const v = {
    kind: 'play', day, stale, key: keyOf(day, rec), node, frame: f, canvas, step, grid, cells, foot,
    pic: undefined, at: st.step, paths: picturePaths(rec),
  };
  loadPicture(v);
  return v;
}

/** A name picked: the right one ends the game; a wrong one goes out and the picture sharpens.
 *  Never before the picture is in, and never on a game that moved on in another tab (that game
 *  shows instead, as it is saved). */
function pick(id) {
  const v = view;
  if (v?.kind !== 'play' || !v.pic) return;
  save = latest();
  const rec = save.days[v.day];
  if (!rec || keyOf(v.day, rec) !== v.key) {
    draw({ day: v.day });
    return;
  }
  if (rec.guesses.includes(id) || !rec.slots.includes(id)) return;
  if (!keep(v.day, { ...rec, guesses: [...rec.guesses, id] })) {
    draw({ day: v.day });
    return;
  }
  const now = save.days[v.day];
  const st = stateOf(now.guesses, now.pick);
  if (st.done) {
    // two short sentences: on yesterday's game the bird's name is said by the title instead,
    // which takes the focus right then
    const said = st.won ? `spotted on pick ${st.picks}.` : 'it got away.';
    pageSay.say(v.day === today() ? `${said} ${itWas(label(now.pick))}` : `${said} a new bird is ready.`);
    const next = doneView(v.day, now);
    clearMain();
    main.append(next.node);
    view = next;
    next.title.focus({ preventScroll: !byKeys() });
    return;
  }
  const cell = v.cells.get(id);
  const s = cell.querySelector('.slot');
  const hadFocus = document.activeElement === s;
  setSlotOut(cell);
  v.grid.wsOut(s, hadFocus);
  v.key = keyOf(v.day, now);
  setPlaque(v.frame, pickWords(now.guesses, now.pick));
  showStep(v, st.step);
  pageSay.say(wrongLine(label(id), st.step));
}

function doneView(day, rec) {
  const st = stateOf(rec.guesses, rec.pick);
  const name = label(rec.pick);
  const streak = shownStreak(save, today());
  // yesterday's game, finished after midnight: the result stays, today's bird waits behind
  // "new bird" (in place of the wait for the next one)
  const stale = day !== today();
  drawStreak(streak);
  const now = list.find((c) => c.id === rec.pick);   // the logbook's current pictures, as spares

  const f = frameNode();
  f.stage.append(pixelPhoto(rec.img, {
    alt: name, full: rec.photo || now?.photo || undefined, fallback: [rec.photo, now?.thumb, now?.photo].filter(Boolean),
    ratio: '1 / 1', shape: shapeOf(rec.pick), eager: true,
  }));
  setPlaque(f, scoreText(rec.guesses, rec.pick));

  const line = shareLine(rec.n, rec.guesses, rec.pick, streak);
  const titleId = `peep-name-${day}`;
  const title = el('h2', { id: titleId, tabindex: '-1' }, name);
  const next = stale ? null : el('p', { class: 'peep-next' }, nextWords());
  const fresher = stale ? newBirdButton() : null;
  const share = canShare({ text: line })
    ? keyed(button('share', { kind: 'secondary', icon: 'share', onClick: () => shareText(line, { title: 'pixel peep' }) }), 'share')
    : null;
  const result = panel({ tag: `#${rec.n}`, cls: 'peep-result' },
    title,
    el('p', {}, st.won ? `spotted on pick ${st.picks} of ${GUESSES}.` : 'it got away this time.'),
    el('p', { class: 'peep-stats' }, `streak ${streak} · best ${save.streak.best}`),
    el('div', { class: 'row peep-share' },
      keyed(button('copy result', { icon: 'copy', onClick: () => copyText(line) }), 'copy'), share),
    el('div', { class: 'peep-next-row' },
      keyed(button('open entry', { kind: 'quiet', href: `entry.html?id=${encodeURIComponent(rec.pick)}`, iconAfter: 'arrow-right' }), 'entry'),
      next ?? fresher));
  result.setAttribute('aria-labelledby', titleId);

  const grid = slotGrid(rec.slots.map((id) => {
    const answer = id === rec.pick;
    const word = st.won ? 'spotted' : 'this one';
    // the bird wears a luggage tag with the word ("spotted" / "this one"); the tag is hidden from
    // screen readers, so the slot's label says it too
    return slot({
      name: label(id), shape: shapeOf(id), thumb: answer ? rec.img || now?.thumb || undefined : undefined, seen: answer,
      label: answer ? `${label(id)}, ${word}` : label(id), selected: answer, tag: answer ? word : undefined,
      out: !answer && rec.guesses.includes(id),
    });
  }), { label: 'the picks' });
  const tray = trayFrame({ cls: 'peep-tray', foot: [howButton()] }, grid);
  const node = el('div', { class: 'peep is-done' }, f.fig, result, tray);
  return { kind: 'done', day, stale, key: keyOf(day, rec), node, title, next };
}

function waitView() {
  drawStreak(0);
  const w = waiting(list);
  const frame = emptyFrame(waitLine(w.count), { picture: 'sleepy-bird', ratio: '1 / 1', cls: 'peep-frame' });
  const soFar = list.slice(0, CHOICES);
  const used = new Set(soFar.map((c) => shapeOf(c.id)));
  const shapes = SHAPES.filter((s) => !used.has(s));
  const cells = [
    ...soFar.map((c) => slot({
      name: label(c.id), thumb: c.thumb, shape: shapeOf(c.id), label: `${label(c.id)}, spotted`,
      href: `entry.html?id=${encodeURIComponent(c.id)}`,
    })),
    ...Array.from({ length: CHOICES - soFar.length }, (_, i) => slot({ name: 'not yet', shape: shapes[i % shapes.length], label: 'not yet' })),
  ];
  const foot = [keyed(button('open the logbook', { kind: 'secondary', href: 'logbook.html' }), 'logbook'), howButton({ wait: true })];
  // the meter counts the kinds of bird the game can use ("3 / 8 kinds", as the frame's line says
  // "8 kinds of bird to guess"): a found secret or a kind with no photo is spotted in the logbook
  // but never counts here
  const tray = trayFrame({ cls: 'peep-tray', head: [meter(Math.min(w.count, READY), READY, { label: 'kinds' })], foot },
    slotGrid(cells, { label: 'kinds of bird so far' }));
  const node = el('div', { class: 'peep is-wait' }, frame, tray);
  return { kind: 'wait', key: waitKey(), node };
}

/* the wait's key, worked out as waitView() does, without drawing it */
function waitKey() {
  return `wait ${waitLine(waiting(list).count)} ${list.slice(0, CHOICES).map((c) => c.id).join(',')}`;
}

function showEmpty() {
  if (view?.kind === 'empty') return;
  drawStreak(0);
  clearMain();
  main.append(panel({}, emptyState(`no birds yet. pixel peep starts once there are ${READY} kinds of bird to guess.`, {
    picture: 'sleepy-bird',
    action: button('open the logbook', { kind: 'secondary', href: 'logbook.html' }),
  })));
  view = { kind: 'empty' };
}

function showBroken() {
  // never half a page: whatever was added goes
  drawStreak(0);
  clearMain();
  main.append(panel({}, emptyState('this page did not load. try again soon.', {
    picture: 'sleepy-bird',
    action: button('try again', { kind: 'secondary', onClick: () => location.reload() }),
  })));
  view = { kind: 'broken' };
}

/* ----------------------------------------------------------------------
   the focus, kept when a view is drawn again (snow.js's way)
   ---------------------------------------------------------------------- */

const controls = (n) => (n ? [...n.querySelectorAll('a[href], button, [tabindex]:not([tabindex="-1"])')] : []);
const whatIs = (c) => (c.dataset.key ? `key ${c.dataset.key}` : c.hasAttribute('href') ? `href ${c.getAttribute('href')}` : null);

function focusIn(n) {
  const a = document.activeElement;
  if (!a || a === n || !n?.contains(a)) return null;
  return { what: whatIs(a), at: controls(n).indexOf(a), ring: hasRing(a) };
}

/** The focus back on the control it was on. In the same view, the control in its place when that
 *  one is gone. In another view (moved: a new day's game, game #1 after the wait) a name never
 *  keeps the focus and "how it works" takes it, so a key pressed out of habit never spends a pick. */
function focusAgain(n, f, { moved = false } = {}) {
  if (!n?.isConnected || !f) return;
  const all = controls(n);
  const usable = (c) => !!c?.getClientRects().length && !c.disabled && c.getAttribute('aria-disabled') !== 'true';
  const same = f.what && !(moved && f.what.startsWith('key slot ')) ? all.find((c) => whatIs(c) === f.what && usable(c)) : null;
  const instead = moved ? all.find((c) => c.dataset.key === 'how' && usable(c)) : [all[f.at]].find(usable);
  const hit = same ?? instead ?? all.find(usable);
  if (!hit) return;
  hit.focus({ preventScroll: true });
  // in another view the control sits elsewhere: one reached by keys (its ring showed) is brought
  // into view, clear of the phone dock (block 'nearest' keeps to html's scroll-padding)
  if (moved && f.ring) hit.scrollIntoView({ block: 'nearest' });
}

/* ----------------------------------------------------------------------
   a page left open
   ---------------------------------------------------------------------- */

/** strict: a file not published yet is null (nothing yet), but one that did not load rejects,
 *  so the page says "did not load" instead of looking wiped. */
async function load(fresher = false) {
  const [l, s] = await Promise.all([
    loadJSON('log.json', { strict: true, fresh: fresher }),
    loadJSON('species.json', { strict: true }),
  ]);
  return { log: l, species: s };
}

function take(d) {
  log = d.log && typeof d.log === 'object' ? d.log : null;
  idx = buildSpeciesIndex(d.species);
  list = log ? candidates(log, idx.byId) : [];
}

/* a view is never drawn again under an open sheet (its opener would go): that waits until the
   sheet closes, and only the newest such draw runs */
let waitingDraw = null;   // { sheet, fn }
function afterSheet(fn) {
  const sheet = document.querySelector('dialog[open]');
  if (!sheet) {
    waitingDraw = null;
    fn();
    return;
  }
  if (waitingDraw?.sheet === sheet) {
    waitingDraw.fn = fn;
    return;
  }
  waitingDraw = { sheet, fn };
  sheet.addEventListener('close', () => {
    if (waitingDraw?.sheet !== sheet) return;
    const next = waitingDraw.fn;
    waitingDraw = null;
    afterSheet(next);
  }, { once: true });
}

/** What today should show, from the files there are and the games as saved now (another tab may
 *  have played): the same view stays (only its clock words change); a new day's bird is drawn
 *  where nobody is mid-game; mid-game the visitor is told, once, with a "new bird" button. */
function update() {
  if (!view || view.kind === 'broken' || !save) return;
  const day = today();
  if (!log) {
    showEmpty();
    return;
  }
  save = latest();   // (a new day: games older than 60 days go)
  if (view.kind === 'done' && view.stale) return;   // its "new bird" button moves on
  if (view.kind === 'play' && view.day !== day) {
    const old = save.days[view.day];
    if (old && old.guesses.length && !stateOf(old.guesses, old.pick).done) {
      if (keyOf(view.day, old) !== view.key) draw({ day: view.day });   // played on in another tab
      else if (!view.stale && gameFor(day)) {
        view.stale = true;
        view.foot.prepend(newBirdButton());
        toast('a new bird is ready.');   // the toasts' region is a polite live region: said once
      }
      return;
    }
  }
  const rec = gameFor(day);
  if (!rec) {
    if (view.kind !== 'wait' || waitKey() !== view.key) draw();
    return;
  }
  if ((view.kind === 'play' || view.kind === 'done') && view.day === day && keyOf(day, rec) === view.key) {
    if (view.next) view.next.textContent = nextWords();
    return;
  }
  draw();
}

const firstSlot = (v) => {
  const s = v.node.querySelector('.slot:not(.is-out)');
  s?.focus({ preventScroll: true });
  inView(s);
};
/* today's bird, from yesterday's game (left mid-game, or finished after midnight) */
const newBirdButton = () => keyed(button('new bird', {
  kind: 'secondary', iconAfter: 'arrow-right', onClick: () => draw({ focus: firstSlot }),
}), 'new');

let readAt = 0;
let reading = false;

/** Read the logbook again (not the demo's: it never changes), then show what changed. A read
 *  that fails leaves the page as it was. */
function refresh({ fresh: fresher = true } = {}) {
  if (!view || view.kind === 'broken' || reading) return;
  if (isDemo()) {
    afterSheet(update);
    return;
  }
  reading = true;
  load(fresher)
    .then(take)
    .catch((err) => console.warn('peep: the logbook did not load again', err))
    .finally(() => {
      reading = false;
      readAt = Date.now();
      afterSheet(update);
    });
}

setInterval(() => {
  if (document.visibilityState === 'hidden') return;
  // past midnight: as on 'ws:daychange' (which may come a minute later), without a read, so the
  // wait never says "next bird in 23 hr"
  if (view?.day && view.day !== today()) afterSheet(update);
  else if (view?.next) view.next.textContent = nextWords();
  if (view?.kind === 'wait' && Date.now() - readAt >= READ_EVERY) refresh();
}, 60e3);
document.addEventListener('ws:daychange', () => refresh());
document.addEventListener('ws:reread', () => refresh({ fresh: false }));   // another script read the files again
// a game played (or begun) in another tab of the site: this one shows it as it is saved
window.addEventListener('storage', (e) => {
  if (e.key !== null && e.key !== `windowsill:${saveKey}`) return;
  if (save) afterSheet(update);
});
// a picture that did not load: once more when the browser is back online or the tab is shown
const retryShown = () => {
  if (view?.kind === 'play' && view.pic === null) retry(view);
};
window.addEventListener('online', retryShown);
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    hiddenAt = Date.now();
    return;
  }
  retryShown();
  if (hiddenAt && Date.now() - hiddenAt >= READ_EVERY) refresh();
  else if (view?.next) view.next.textContent = nextWords();
  hiddenAt = 0;
});
window.addEventListener('pageshow', (e) => {
  if (e.persisted) refresh();
});

load()
  .then((d) => {
    take(d);
    saveKey = isDemo() ? 'peep-demo' : 'peep';
    save = readSave(store.get(saveKey), today());
    readAt = Date.now();
    draw();
  })
  .catch((err) => {
    console.error(err);
    showBroken();
  });
