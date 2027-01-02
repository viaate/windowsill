/**
 * windowsill · pages/wrapped.js  (wrapped.html)
 * Window Wrapped (SPEC §10): the window's visitors, sky and snow over a period, as story cards
 * a card at a time. Counted in the browser from files the site already publishes
 * (wrapped-data.js); each card is a canvas picture (wrapped-cards.js) that saves as a
 * 1080 x 1920 PNG, or goes to the share sheet where the browser has one for files.
 *   the period   this season / this year / all time (the kit's toggle group), only the ones
 *                that differ: two that hold the same files are one, the longer
 *   the card     tap its right half (or swipe left) for the next, its left half for the one
 *                before; the arrows under it do the same, and with the focus on an arrow the
 *                arrow keys step, home / end go to the first / last card
 *   save / share "save png" downloads the card shown; "share" (only where files can be
 *                shared) hands it to the share sheet
 * Phone: the card in the kit's tray frame, its arrows, the period switch, save and share, one
 * under another (the card and its arrows in the first screen). From 900px the framed card stands
 * on the left and the title, switch, arrows and buttons beside it.
 * ?period=season|year|all and ?card=n open there (a period that is the same as a longer one
 * opens that one); the page writes them back as you go, so a link opens the same card.
 * No files yet (?empty=1, nothing published): one panel. A file that is there but did not load:
 * "this page did not load."
 * A page left open keeps up: the files are read again when the Kansas City day turns over
 * ('ws:daychange'), on 'ws:reread', when the tab comes back after 15 minutes or more and from
 * the back-forward cache; the period, the card and the focus stay. The demo's files never change.
 * Brief: scratch map brief-wrapped-forge-a-window-w (part A) · parts: docs/ui-kit.md
 */
import { mountChrome, loadJSON, el, isDemo, speciesIndex } from '../core.js';
import { button, toggleGroup, emptyState, panel, trayFrame, pips, toast, canShare, shareFiles } from '../ui.js';
import { paintCanvas, savePNG, pngBlob, fontsReady, FONT } from '../canvas.js';
import { readFacts, pickPeriod, makeDeck, PERIOD_KEYS } from './wrapped-data.js';
import { drawCard, cardWords, fitList, CARD_W, CARD_H, EXPORT_SCALE } from './wrapped-cards.js';

mountChrome({ active: 'wrapped' });

const main = document.getElementById('main');
const READ_AFTER = 15 * 60e3;          // a tab back after this long reads its files again
const SWIPE = 30;                      // px of sideways travel that is a swipe

/* the share sheet takes files here (a phone, some desktops): only then is there a share button */
const CAN_SHARE_FILES = (() => {
  try {
    return canShare({ files: [new File([new Uint8Array(8)], 'windowsill.png', { type: 'image/png' })] });
  } catch {
    return false;
  }
})();

/* both of the kit's faces have loaded (canvas.js's own test: document.fonts.check() says true even
   for a face that was never defined) */
const kitFaces = () => [FONT.jersey, FONT.pix].every(({ family }) => [...(document.fonts || [])]
  .some((x) => x.status === 'loaded' && x.family.replace(/["']/g, '') === family));

/* ----------------------------------------------------------------------
   the files
   ---------------------------------------------------------------------- */

/** strict: a file not published yet is null, one that did not load rejects (the page says so
 *  instead of looking empty). The sky, snow and noon files only add cards: without them the
 *  deck is shorter. */
async function load(fresh = false) {
  const [log, individuals, index, sky, snow, noon, idx] = await Promise.all([
    loadJSON('log.json', { strict: true, fresh }),
    loadJSON('individuals.json', { strict: true, fresh }),
    loadJSON('sightings/index.json', { strict: true, fresh }),
    loadJSON('sky/index.json', { fresh }),
    loadJSON('snow/season.json', { fresh }),
    loadJSON('noon/index.json', { fresh }),
    speciesIndex(),
  ]);
  return { log, individuals, index, sky, snow, noon, idx };
}

/** The month files of one period (only those: a year is read only when it is picked). */
function loadMonths(period, fresh = false) {
  return Promise.all(period.months.map((m) => loadJSON(`sightings/${m}.json`, { strict: true, fresh })));
}

/* ----------------------------------------------------------------------
   the page
   ---------------------------------------------------------------------- */

let page = null;    // { kind: 'empty' | 'broken' } or the deck: { kind: 'deck', ... }

function clearMain() {
  page?.stop?.();
  main.classList.remove('has-deck');
  for (const n of [...main.children]) if (!n.matches('.title-row, noscript')) n.remove();
}

function showEmpty() {
  if (page?.kind === 'empty') return;
  clearMain();
  main.append(panel({}, emptyState('nothing to wrap up yet. the cards fill in as the window gets visitors.', {
    picture: 'empty-feeder',
  })));
  page = { kind: 'empty' };
}

function showBroken() {
  clearMain();
  main.append(panel({}, emptyState('this page did not load. try again soon.', {
    picture: 'sleepy-bird',
    action: button('try again', { kind: 'secondary', onClick: () => location.reload() }),
  })));
  page = { kind: 'broken' };
}

const params = () => new URLSearchParams(location.search);

/** The deck: the period switch, the card, its arrows, save and share. update(files) takes newer
 *  files in place, keeping the period, the card and the focus. */
function deckPage(files, facts, period, docs) {
  let f = files;
  let facts$ = facts;
  let shown = period;
  let deck = null;
  let canvases = [];
  let paints = [];
  let at = -1;
  let shareReady = null;          // { i, file }: the shown card as a PNG, made before the press
  let busy = false;               // a period's month files are on their way
  let queued = null;              // a period picked while another loads: shown once that is done
  let built = '';                 // the periods the switch was made for (keys, words and dates)
  let docs$ = docs;               // the month files the cards were made from
  let fitted = false;             // their lists were fitted with the kit's own letters

  const periods = el('div', { class: 'wrapped-periods' });
  const stage = el('div', { class: 'wrapped-stage' });
  const frame = trayFrame({ cls: 'wrapped-frame' }, stage);     // the card in the kit's tray frame
  const prev = button('previous card', { kind: 'secondary', icon: 'arrow-left', iconOnly: true, onClick: () => step(-1) });
  const next = button('next card', { kind: 'secondary', icon: 'arrow-right', iconOnly: true, onClick: () => step(1) });
  const pipBox = el('div', { class: 'wrapped-pips' });     // the story's progress (SPEC §8.14)
  const bar = el('div', {
    class: 'pager-bar wrapped-bar', role: 'group', 'aria-label': 'cards', 'aria-keyshortcuts': 'ArrowLeft ArrowRight Home End',
  }, prev, pipBox, next);
  const save = button('save png', { kind: 'secondary', icon: 'download', onClick: () => savePressed() });
  const share = CAN_SHARE_FILES ? button('share', { kind: 'secondary', icon: 'share', onClick: () => sharePressed() }) : null;
  const actions = el('div', { class: 'wrapped-actions' }, save, share);
  const said = el('p', { class: 'sr-only', 'aria-live': 'polite' });

  /* -- the period switch: only when there is more than one -- */
  const sig = (list) => list.map((x) => `${x.key}|${x.short}|${x.start}`).join();
  function buildPeriods() {
    const list = facts$.periods;
    built = sig(list);
    periods.replaceChildren();
    periods.hidden = list.length < 2;
    if (list.length < 2) return;
    periods.append(toggleGroup(list.map((p) => ({ key: p.key, label: p.short })), {
      selected: shown.key,
      label: 'period',
      onChange: (key) => pickPeriod$(key),
    }));
  }
  function pressPeriod(key) {
    for (const b of periods.querySelectorAll('.toggle')) b.setAttribute('aria-pressed', String(b.dataset.key === key));
  }

  async function pickPeriod$(key) {
    const p = facts$.periods.find((x) => x.key === key);
    if (!p) {
      pressPeriod(shown.key);
      return;
    }
    if (busy) {
      queued = key;               // the newest pick is shown once the one loading is done
      return;
    }
    busy = true;
    try {
      const got = await loadMonths(p);
      await fontsReady();
      shown = p;
      pressPeriod(p.key);
      fill(got, { card: 0 });
      remember();
      say(`${p.long}. ${deck.cards.length} cards.`);
    } catch (err) {
      console.warn('wrapped: the month files did not load', err);
      pressPeriod(shown.key);
      toast('that did not load. try again soon.');
    } finally {
      busy = false;
    }
    const again = queued;
    queued = null;
    if (again && again !== shown.key) pickPeriod$(again);
    else pressPeriod(shown.key);
  }

  /* -- the cards: made once the kit's fonts are in (or fontsReady() gave up on them), so a list
     holds the rows that fit with every name whole, counted on the letters the cards are drawn
     with -- */
  function fill(monthDocs, { card = 0, keepKey = null } = {}) {
    docs$ = monthDocs;
    fitted = kitFaces();
    deck = makeDeck(facts$, shown, monthDocs, { idx: f.idx, log: f.log, individuals: f.individuals, demo: isDemo(), fit: fitList });
    const look = { demo: isDemo(), period: shown };
    canvases = deck.cards.map((c, i) => {
      c.index = i;
      return el('canvas', { class: 'wrapped-card', role: 'img', 'aria-label': cardWords(c, look), hidden: true });
    });
    paints = deck.cards.map((c, i) => paintCanvas(canvases[i], CARD_W, CARD_H, (ctx) => drawCard(ctx, c, look))
      .catch((err) => {
        console.error(err);
        return null;
      }));
    stage.replaceChildren(...canvases);
    const keep = keepKey ? deck.cards.findIndex((c) => c.key === keepKey) : -1;
    at = -1;
    go(keep >= 0 ? keep : card);
  }

  function go(i, { tell = false } = {}) {
    const n = deck.cards.length;
    const j = Math.max(0, Math.min(n - 1, Math.floor(Number(i)) || 0));
    const focused = document.activeElement;
    canvases.forEach((c, k) => { c.hidden = k !== j; });
    prev.disabled = j === 0;
    next.disabled = j >= n - 1;
    // the arrow just pressed may have switched off: the focus goes to the other one
    if (focused === prev && prev.disabled && !next.disabled) next.focus();
    if (focused === next && next.disabled && !prev.disabled) prev.focus();
    // seen cards green, this one teal with the cursor under it, the rest hollow
    pipBox.replaceChildren(pips(deck.cards.map((_, k) => (k < j ? 'done' : k === j ? 'now' : 'todo')), {
      label: `card ${j + 1} of ${n}`,
    }));
    bar.hidden = n < 2;
    const moved = j !== at;
    at = j;
    if (moved) {
      shareReady = null;
      makeShareFile();
    }
    if (tell) say(`card ${j + 1} of ${n}. ${canvases[j].getAttribute('aria-label')}`);
  }

  function step(d) {
    const before = at;
    go(at + d, { tell: true });
    if (at !== before) remember();
  }

  /* the screen reader hears a step: emptied first, so the same words are said again */
  let sayLater = 0;
  function say(text) {
    said.textContent = '';
    clearTimeout(sayLater);
    sayLater = setTimeout(() => {
      said.textContent = text;
      sayLater = setTimeout(() => { said.textContent = ''; }, 4000);
    }, 60);
  }

  /** ?period= and ?card= follow what is shown, so a link (or a reload) opens the same card. */
  function remember() {
    const u = new URL(location.href);
    u.searchParams.set('period', shown.key);
    u.searchParams.set('card', String(at + 1));
    history.replaceState(history.state, '', u);
  }

  /* -- save and share -- */
  const fileName = () => {
    const c = deck.cards[at];
    return `windowsill-wrapped-${shown.slug}-${String(at + 1).padStart(2, '0')}-${c.key}.png`;
  };

  async function savePressed() {
    const i = at;
    const name = fileName();
    const done = await paints[i];
    const ok = done ? await savePNG(canvases[i], name, { scale: EXPORT_SCALE }) : false;
    toast(ok ? 'saved' : 'that did not save. try again.');
  }

  /* a share sheet needs the press itself: the file is made before it, as each card shows */
  async function makeShareFile() {
    if (!share) return;
    const i = at;
    const name = fileName();
    const done = await paints[i];
    const blob = done ? await pngBlob(canvases[i], { scale: EXPORT_SCALE }) : null;
    if (i === at && blob) shareReady = { i, file: new File([blob], name, { type: 'image/png' }) };
  }

  async function sharePressed() {
    const files = shareReady && shareReady.i === at ? [shareReady.file] : [];
    const r = await shareFiles(files, () => savePressed(), { title: 'windowsill wrapped' });
    if (r === 'shared') toast('shared');
  }

  /* -- tap, swipe and keys -- */
  let down = null;
  stage.addEventListener('pointerdown', (e) => {
    if (e.button === 0) down = { x: e.clientX, y: e.clientY };
  });
  stage.addEventListener('pointerup', (e) => {
    if (!down) return;
    const dx = e.clientX - down.x;
    const dy = e.clientY - down.y;
    down = null;
    if (Math.abs(dx) >= SWIPE && Math.abs(dx) > Math.abs(dy)) {
      step(dx < 0 ? 1 : -1);
      return;
    }
    if (Math.abs(dx) < 10 && Math.abs(dy) < 10) {
      const shown = stage.querySelector('.wrapped-card:not([hidden])');
      const box = (shown || stage).getBoundingClientRect();
      step(e.clientX < box.left + box.width / 2 ? -1 : 1);
    }
  });
  stage.addEventListener('pointercancel', () => { down = null; });
  bar.addEventListener('keydown', (e) => {
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: deck.cards.length - 1 }[e.key];
    if (to == null || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const before = at;
    go(to, { tell: true });
    if (at !== before) remember();
    (at === 0 ? next : at === deck.cards.length - 1 ? prev : document.activeElement)?.focus?.();
  });

  buildPeriods();
  fill(docs, { card: Number(params().get('card')) - 1 || 0 });
  // the controls in a cream panel under the card (beside it from 900px wide and on a phone on
  // its side), in the order they show: the arrows and pips, the periods, save and share
  main.append(frame, panel({ cls: 'wrapped-controls' }, bar, periods, actions), said);
  main.classList.add('has-deck');

  return {
    kind: 'deck',
    /** the kit's faces came after the deck was made: its lists are fitted again with them, the
     *  same card shown */
    refit() {
      if (fitted || busy || !kitFaces()) return;
      fill(docs$, { keepKey: deck.cards[at]?.key, card: at });
    },
    /** newer files: the same period (or what it became) and card, the focus kept */
    async update(files2, facts2) {
      const p = pickPeriod(facts2, shown.key);
      const got = await loadMonths(p, true);
      await fontsReady();
      // where the visitor is now, after the wait (a step taken while the files came is kept)
      const key = deck.cards[at]?.key;
      const focusKey = periods.contains(document.activeElement) ? document.activeElement.dataset.key : null;
      f = files2;
      facts$ = facts2;
      // a new season or year keeps the keys but not the words: the switch is made again
      const changed = sig(facts2.periods) !== built || p.key !== shown.key;
      shown = p;
      if (changed) {
        buildPeriods();
        // the switch was made again under the focus: it goes back to the same key (or the one
        // shown, or the first control still there)
        if (focusKey) {
          [periods.querySelector(`.toggle[data-key="${focusKey}"]`), periods.querySelector(`.toggle[data-key="${p.key}"]`), next, prev, save]
            .find((b) => b && !b.disabled && !b.closest('[hidden]'))?.focus({ preventScroll: true });
        }
      }
      fill(got, { keepKey: key, card: at });
      // the address follows the card kept (a link or a reload then opens it), when it had one
      if (params().has('period') || params().has('card')) remember();
    },
  };
}

/* ----------------------------------------------------------------------
   showing the files, and a page left open
   ---------------------------------------------------------------------- */

async function show(files, { fresh = false } = {}) {
  const facts = readFacts({ ...files, demo: isDemo() });
  if (facts.empty) {
    showEmpty();
    return;
  }
  if (page?.kind === 'deck') {
    await page.update(files, facts);
    return;
  }
  const asked = params().get('period');
  const period = pickPeriod(facts, PERIOD_KEYS.includes(asked) ? asked : null);
  const docs = await loadMonths(period, fresh);
  if (!(await fontsReady())) watchLateFonts();
  clearMain();
  page = deckPage(files, facts, period, docs);
}

/* the kit's faces came after the deck was made (fontsReady() waits 2.5 s at most; canvas.js then
   draws the cards with the fallback's letters, and again when the faces come): the lists are
   fitted again with the real letters, a frame later (canvas.js has dropped the fallback's by then).
   Safari sends no 'loadingdone': there the faces' own loads say so */
const refit = () => requestAnimationFrame(() => page?.refit?.());
document.fonts?.addEventListener?.('loadingdone', refit);
let lateWatched = false;
function watchLateFonts() {
  if (lateWatched || !document.fonts?.load) return;
  lateWatched = true;
  Promise.all([FONT.jersey, FONT.pix].map((x) => document.fonts.load(`${x.size}px "${x.family}"`, 'abc 123')))
    .then(() => document.fonts.ready)
    .then(refit, () => {});
}

let reading = false;

/* nothing is drawn again under an open sheet: that waits until it closes (the newest only) */
let waiting = null;
function afterSheet(fn) {
  const sheet = document.querySelector('dialog[open]');
  if (!sheet) {
    fn();
    return;
  }
  const first = !waiting;
  waiting = fn;
  if (first) {
    sheet.addEventListener('close', () => {
      const nextFn = waiting;
      waiting = null;
      afterSheet(nextFn);
    }, { once: true });
  }
}

/** Read the files again and show what changed. Not on "did not load" (its button reloads), never
 *  twice at once, never for the demo. A read that fails leaves the page as it was. */
function refresh() {
  if (!page || page.kind === 'broken' || reading || isDemo()) return;
  reading = true;
  load(true)
    .then((files) => new Promise((done, fail) => afterSheet(() => show(files, { fresh: true }).then(done, fail))))
    .catch((err) => console.warn('wrapped: the files did not load again', err))
    .finally(() => { reading = false; });
}

document.addEventListener('ws:daychange', refresh);
document.addEventListener('ws:reread', refresh);
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    hiddenAt = Date.now();
    return;
  }
  if (hiddenAt && Date.now() - hiddenAt >= READ_AFTER) refresh();
  hiddenAt = 0;
});
window.addEventListener('pageshow', (e) => {
  if (e.persisted) refresh();
});

load()
  .then((files) => show(files))
  .catch((err) => {
    console.error(err);
    showBroken();
  });
