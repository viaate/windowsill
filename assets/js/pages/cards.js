/**
 * windowsill · pages/cards.js
 * cards.html, window cards (an extra): a pack of pixel cards each day, drawn from the
 * visitors that really came to the window this week, and a binder of the cards opened.
 *
 *   today's pack  the seed packet, and "open" in the panel's title row (in the first screen at
 *                 every size). It tears the packet open, the cards come up face down and turn
 *                 over one by one, plainest first, the best last ("skip" or a tap hurries it;
 *                 with reduced motion nothing moves). Then the fanned stack, the kit pager and
 *                 "save png"; the front card turns over to its field notes. A pack is opened
 *                 once a day: back the same day, the same cards (never dealt again), and a pack
 *                 never deals a card the binder holds.
 *   binder        one pocket per kind (a regular has its own), 9 to a page, only once a card is
 *                 held. A pocket opens a sheet: its cards, "save png", "copy gift link" and
 *                 "open entry".
 *   no pack       the empty packet and two plain lines (no visitors, only unknown ones, or every
 *                 card of the week held already): no button, no binder (unless cards are held)
 *   ?gift=<id>    "a card for you": that card, to turn over, and "open today's pack"
 *   broken        "this page did not load." and "try again" (a core file did not load)
 * Review only (?qa=1, or the demo): ?day=YYYY-MM-DD (another day's pack, nothing is saved),
 * ?reset=1 (an empty binder), ?dev=1 (every kind of card), ?export=<id>[&side=back] (the PNG).
 * The demo's today is its files' own day (as on the snow and sky pages).
 * Left open: when the kansas city day turns over, on 'ws:reread' and every 15 minutes the files
 * are read again (never the demo's); a block is drawn again only when it changed, never under an
 * open sheet or while a pack opens, and the focus stays on the same control. The pack | binder
 * columns are chosen when the page is drawn: a first binder that comes mid-visit goes under the
 * pack, so nothing on the screen jumps.
 */
import {
  mountChrome, el, fmtDate, todayKC, isQA, prefersReducedMotion, rootURL,
} from '../core.js';
import {
  panel, trayFrame, slot, slotPager, button, pager, meter, openSheet, emptyState, toast, copyText, sprite, hasRing,
  byKeys,
} from '../ui.js';
import { savePNG, exportCanvas } from '../canvas.js';
import {
  loadCards, packFor, packNote, pullNote, addPack, openedOn, seedDemoBinder, clearBinder, pockets,
  showcase, cardLabel, heldIds, weekPool, weekVisits,
} from './cards-data.js';
import {
  cardsReady, paintCard, cardArt, startShine, paintPack, packWords, paintStrip, paintSprite, thumbCanvas,
  nameLayout, CARD_W, CARD_H, PACK_H,
} from './cards-draw.js';

mountChrome({ active: 'cards' });

const main = document.getElementById('main');
const q = new URLSearchParams(location.search);
const FORCED_DEMO = /^(1|true|yes)$/i.test(q.get('demo') || '');
const DROP = 3;                                   // each card behind the front one sits 3 ap lower
const STAGE_H = CARD_H + 2 * DROP;
const PACK_Y = Math.floor((STAGE_H - PACK_H) / 2);
const READ_EVERY = 15 * 60e3;

let data = null;          // loadCards()
let today = '';           // the day whose pack shows
let keep = true;          // false under ?day=: nothing is saved
let view = null;          // { kind: 'main' | 'gift' | 'dev' | 'export' | 'broken' }
let readAt = 0;

/** Today as the page goes by it: kansas city's, or the demo files' own day (its visitors stop
 *  there, so its pack is always one of the demo's weeks). */
const nowDay = () => (data?.demo && data.fileDay) || todayKC();

/* ------------------------------------------------------------------ time that can be skipped -- */
const clock = { fast: false, waiting: new Set() };
/** True when nothing should take time: reduced motion, or the visitor asked to skip. */
const quick = () => prefersReducedMotion() || clock.fast;

function wait(ms) {
  if (quick() || ms <= 0) return Promise.resolve();
  return new Promise((ok) => {
    const t = { ok };
    t.id = setTimeout(() => {
      clock.waiting.delete(t);
      ok();
    }, ms);
    clock.waiting.add(t);
  });
}

/** Skip: the step that is waiting and every step after it happen at once. */
function hurry() {
  clock.fast = true;
  for (const t of clock.waiting) {
    clearTimeout(t.id);
    t.ok();
  }
  clock.waiting.clear();
}

/** Say something to screen readers (a polite live region). '' takes the last words away, so
 *  a screen reader reading the page later does not meet them. */
const saying = new WeakMap();
function say(region, text) {
  if (!region) return;
  clearTimeout(saying.get(region));
  region.textContent = '';
  if (text) saying.set(region, setTimeout(() => { region.textContent = text; }, 60));
}

/** Words of one or more sentences, each sentence kept whole on its own line wherever a line
 *  cannot hold them all (never "this week's visitors. a" / "new pack every day."). */
function sentences(text) {
  const out = [];
  const lines = text.split('. ');
  lines.forEach((line, i) => {
    if (i) out.push(' ');
    out.push(el('span', { class: 'cards-line' }, i < lines.length - 1 ? `${line}.` : line));
  });
  return out;
}

/* ------------------------------------------------------------------ one card -- */
/* A card is one real button holding three canvases: its front, its field notes (back) and the
   plain side every card shares while it lies face down. Only one shows at a time. */
const live = new Set();   // every card on the page or in a sheet: their shine stops with them

/** words + what to do: one full stop between them, never two (a tip ends with its own). */
const andThen = (words, more) => `${words}${/[.!?]['"’)]*$/.test(words) ? '' : '.'} ${more}`;

function labelFor(v) {
  if (v.down) return 'a window card, face down';
  return v.side === 'front'
    ? andThen(cardLabel(v.card, 'front'), 'flip it to read its field notes.')
    : andThen(cardLabel(v.card, 'back'), 'flip it to see the front.');
}

function show(v) {
  const up = v.down ? 'down' : v.side;
  for (const c of v.btn.querySelectorAll('.cards-art')) {
    const mine = c.classList.contains(`is-${up}`) || (up === 'front' && c.classList.contains('is-shine'));
    c.style.visibility = mine ? '' : 'hidden';
  }
  v.btn.setAttribute('aria-label', labelFor(v));
}

async function makeCard(card, { onPress } = {}) {
  const art = (side) => el('canvas', { class: ['cards-art', `is-${side}`], 'aria-hidden': 'true' });
  const front = art('front');
  const back = art('back');
  const down = art('down');
  const btn = el('button', { type: 'button', class: 'cards-card', 'data-key': `card:${card.id}` }, front, back, down);
  const v = { card, btn, art: { front, back }, side: 'front', down: false, pos: { x: 0, y: 0 }, busy: false, stop: null };
  await Promise.all([paintCard(front, card, 'front'), paintCard(back, card, 'back'), paintCard(down, card, 'down')]);
  if (card.tier === 'legendary') {
    // the shine has its own see-through layer, over the frame only
    const shine = el('canvas', { class: 'cards-art is-shine', width: CARD_W, height: CARD_H, 'aria-hidden': 'true', 'data-pixel': '' });
    btn.append(shine);
    v.stop = startShine(shine, front);
  }
  live.add(v);
  show(v);
  btn.addEventListener('click', () => {
    if (onPress?.(v)) return;
    if (!v.down) flip(v);
  });
  return v;
}

function drop(v) {
  v.stop?.();
  live.delete(v);
}

/** Where a card sits on the stage, in art pixels (calc() keeps it right when --px changes). */
function place(v, x, y) {
  v.pos = { x, y };
  v.btn.style.transform = `translate(calc(${x} * var(--px)), calc(${y} * var(--px)))`;
}

/** Move cards together to new spots in whole-pixel steps. targets: [{ v, x, y }] */
async function moveAll(targets, steps = 5, ms = 28) {
  const from = targets.map(({ v }) => ({ ...v.pos }));
  for (let i = 1; i <= steps; i++) {
    if (quick()) break;
    targets.forEach(({ v, x, y }, k) => place(v,
      Math.round(from[k].x + ((x - from[k].x) * i) / steps),
      Math.round(from[k].y + ((y - from[k].y) * i) / steps)));
    await wait(ms);
  }
  targets.forEach(({ v, x, y }) => place(v, x, y));
}

/** Turn a card over: it narrows to a line in whole-pixel steps, changes side, widens again.
 *  change: what to show after the turn (default: the other side). */
async function flip(v, change) {
  if (v.busy) return;
  v.busy = true;
  const clip = (k) => { v.btn.style.clipPath = `inset(0 calc(${k} * var(--px)))`; };
  for (const k of [12, 26, 40, 52, 60, 62]) {
    if (quick()) break;
    clip(k);
    await wait(24);
  }
  if (change) change();
  else v.side = v.side === 'front' ? 'back' : 'front';
  show(v);
  for (const k of [60, 52, 40, 26, 12, 0]) {
    if (quick()) break;
    clip(k);
    await wait(24);
  }
  v.btn.style.clipPath = '';
  v.busy = false;
}

/** Save the side that is up as a 750 x 1050 png. */
async function saveCard(v) {
  const side = v.down ? 'front' : v.side;
  const name = `windowsill-${v.card.species}-${v.card.day}${side === 'back' ? '-back' : ''}.png`;
  const ok = await savePNG(v.art[side], name).catch(() => false);
  toast(ok ? 'card saved' : 'the card did not save. try again.');
}

/** The gift link: this page with ?gift=<sighting id> (public data only: the id). */
function giftLink(card) {
  const url = new URL(rootURL('cards.html'));
  url.searchParams.set('gift', card.variantOf || card.id);
  if (FORCED_DEMO) url.searchParams.set('demo', '1');
  return url.href;
}

/** The kit pager over a row of cards: its pages are stand-ins (the cards are elsewhere), so
 *  only its bar shows: arrow, "2 / 3", arrow. */
function cardPager(n, { label, onChange }) {
  const p = pager(Array.from({ length: n }, () => el('span', { class: 'cards-blank' })), {
    label, item: 'card', onChange, cls: 'cards-pager',
  });
  p.querySelectorAll('.pager-bar > .btn').forEach((b, i) => { b.dataset.key = i ? 'pager-next' : 'pager-prev'; });
  return p;
}

/* ------------------------------------------------------------------ the page's blocks -- */
/** Everything after the title row goes (its cards stop their shine). */
function clearMain() {
  for (const v of [...live]) if (!v.btn.closest('dialog')) drop(v);
  for (const n of [...main.children]) if (!n.matches('.title-row, noscript')) n.remove();
}

/* nothing is drawn again under an open sheet (its opener would go): that waits until it closes,
   and only the newest such draw runs */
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
      const next = waiting;
      waiting = null;
      afterSheet(next);
    }, { once: true });
  }
}

/** What has the focus, said so the same control can be found in a block drawn again. */
function focusKey(root) {
  const n = document.activeElement;
  if (!n || n === document.body || !root?.contains(n)) return null;
  return { key: n.closest('[data-key]')?.dataset.key || null, ring: hasRing(n) };
}

/** Put the focus back on the same control in the new block, else on the block's title. A
 *  control the keys were on (or one asked for, as after "start over") is brought into view: a
 *  redraw can move it under the window's edge or the phone dock. */
function focusAgain(root, f) {
  if (!f || !root?.isConnected) return;
  const same = f.key ? root.querySelector(`[data-key="${CSS.escape(f.key)}"]`) : null;
  const usable = same && !same.disabled && same.getAttribute('tabindex') !== '-1' && same.getClientRects().length > 0;
  const target = usable ? same : root.querySelector('h2');
  if (!target) return;
  if (target.matches('h2')) target.tabIndex = -1;
  target.focus({ preventScroll: true });
  if (target === same && f.ring !== false) keepInView(target);
}

/** The window's own room: what html's scroll-padding keeps clear at the top and the bottom
 *  (the phone dock), in px. */
function viewRoom() {
  const cs = getComputedStyle(document.documentElement);
  const top = parseFloat(cs.scrollPaddingTop) || 0;
  const bottom = parseFloat(cs.scrollPaddingBottom) || 0;
  return { top, bottom: innerHeight - bottom, height: innerHeight - top - bottom };
}

function showBroken() {
  clearMain();
  view = { kind: 'broken' };
  main.append(panel({}, emptyState('this page did not load. try again soon.', {
    picture: 'sleepy-bird',
    action: button('try again', { kind: 'secondary', onClick: () => location.reload() }),
  })));
}

/* ------------------------------------------------------------------ today's pack -- */
const stage = {
  panel: null, head: null, date: null, host: null, note: null, controls: null, said: null,
  views: [],        // the pack's cards, plainest first
  deck: [],         // once open: the stack as it settled (the best card first): the pager's order
  order: [],        // the stack now, front first
  ids: '',          // what it shows (packState().sig: to tell when a new read differs)
  opening: false, open: false, moving: false, at: 0, want: 0,
  pager: null, after: null,
};

/* a day with no pack to open: what the packet and the two lines say ('this week' never splits
   over two lines: a no-break space) */
const NO_PACK = {
  none: {
    note: 'no visitors yet this\u00a0week, so no pack today.',
    more: 'every card is a visitor that really came. the next one brings a pack.',
  },
  unknown: {                       // only the unknown bird or critter: never a card
    note: 'only unknown visitors this\u00a0week, so no pack today.',
    more: 'a card needs a visitor with a name. the next one brings a pack.',
  },
  held: {                          // every card of the week is in the binder already
    note: 'you have every card from this\u00a0week.',
    more: 'every card is a visitor that really came. the next one brings a pack.',
    packet: 'no new cards',
  },
  opened: {                        // opened earlier today, and the site took its cards back since
    note: "today's pack is open. a new one comes tomorrow.",
    packet: 'opened',
  },
};

/** What today's pack is: { opened, cards, why, sig }. Opened earlier today: the same cards,
 *  from the binder (never dealt again; a card the site took back since is left out). Else
 *  today's deal, never a card the binder holds. why: the NO_PACK key when there is nothing to
 *  open. sig: tells two reads apart (a new deal, a card taken back, or other words). */
function packState() {
  const opened = keep ? openedOn(today, data.demo) : null;
  if (opened) {
    const cards = opened.map((id) => data.cards.get(id)).filter((c) => c && !c.generic);
    return { opened: true, cards, why: cards.length ? null : 'opened', sig: openedSig(cards) };
  }
  const cards = packFor(data, today, { held: keep ? heldIds(data.demo) : null });
  const why = cards.length ? null : weekPool(data, today).length ? 'held' : weekVisits(data, today) ? 'unknown' : 'none';
  return { opened: false, cards, why, sig: why ? `none:${why}` : cards.map((c) => c.id).join(',') };
}
const openedSig = (cards) => `opened:${cards.map((c) => c.id).join(',')}`;

/* how much of each card behind the front one shows: cards.css --cards-peek (5 ap on a 320 px
   phone). Read from the same media query, so it is right before the stage is on the page. */
const SMALL = matchMedia('(max-width: 359px)');
const peek = () => (SMALL.matches ? 5 : 12);
SMALL.addEventListener?.('change', () => {
  if (stage.open && !stage.moving && !stage.opening) spots(stage.order).forEach(({ v, x, y }) => place(v, x, y));
});
/** The fan: each card behind the front one shows `peek` ap to the right and sits DROP ap lower,
 *  the whole fan in the middle of the stage. */
function spots(order) {
  const p = peek();
  const n = order.length;
  const x0 = Math.floor(((CARD_W + 2 * p) - (CARD_W + (n - 1) * p)) / 2);
  const y0 = Math.floor((STAGE_H - (CARD_H + (n - 1) * DROP)) / 2);
  return order.map((v, i) => ({ v, x: x0 + i * p, y: y0 + i * DROP }));
}

/** Only the front card can be used: the ones behind it lie face down, out of the Tab order and
 *  hidden from screen readers (the pager says how many there are). */
function setFront(order) {
  order.forEach((v, i) => {
    v.btn.style.zIndex = String(10 - i);
    v.btn.classList.toggle('is-behind', i > 0);
    if (i > 0) {
      v.btn.tabIndex = -1;
      v.btn.setAttribute('aria-hidden', 'true');
    } else {
      v.btn.removeAttribute('tabindex');
      v.btn.removeAttribute('aria-hidden');
    }
  });
}

const rotate = (list, n) => {
  const k = ((n % list.length) + list.length) % list.length;
  return [...list.slice(k), ...list.slice(0, k)];
};

/** Bring card k of the deck to the front: the one that leaves the front turns face down, the
 *  one that arrives turns face up. Presses that come while it moves are kept: it goes on to the
 *  last one asked for. */
async function goCard(k, { focus = false } = {}) {
  stage.want = k;
  if (stage.moving || stage.opening || !stage.open) return;
  stage.moving = true;
  while (stage.want !== stage.at) {
    const to = stage.want;
    const old = stage.order[0];
    old.down = true;
    old.side = 'front';
    show(old);
    const order = rotate(stage.deck, to);
    stage.order = order;
    setFront(order);
    await moveAll(spots(order), 4, 26);
    const front = order[0];
    await flip(front, () => { front.down = false; });
    stage.at = to;
  }
  stage.moving = false;
  const front = stage.order[0];
  if (focus || stage.host.contains(document.activeElement)) front.btn.focus({ preventScroll: true });
}

/** A press on a card of the pack: while it opens, it hurries; a card behind the front one comes
 *  to the front. True when the press was used (the card does not turn over). */
function onStagePress(v) {
  if (!stage.views.includes(v)) return false;
  if (stage.opening) {
    hurry();
    return true;
  }
  if (!stage.open) return true;
  if (stage.order[0] !== v) {
    stage.pager?.goTo(stage.deck.indexOf(v));
    return true;
  }
  return stage.moving;
}

/** The row under the cards once the pack is open: the pager (more than one card) and "save png". */
function openControls() {
  const n = stage.views.length;
  stage.pager = n > 1 ? cardPager(n, { label: 'the cards in this pack', onChange: (k) => goCard(k) }) : null;
  const save = button('save png', { kind: 'secondary', icon: 'download', onClick: () => saveCard(stage.order[0]) });
  save.dataset.key = 'save';
  stage.controls.replaceChildren(...[stage.pager, save].filter(Boolean));
}

/** Scroll a control the keys are on into the window's own room: by its top edge when it is
 *  above the room or taller than it (a card's name row shows), else as little as it takes. */
function keepInView(node) {
  const room = viewRoom();
  const r = node.getBoundingClientRect();
  if (r.top >= room.top && r.bottom <= room.bottom) return;
  node.scrollIntoView({ block: r.top < room.top || r.height > room.height ? 'start' : 'nearest' });
}

/** As the pack opens: the stage into view (the reveal is the thing to see), where the window holds
 *  it whole, by as little as it takes. Then, as far as the stage's top and the title row (its
 *  "skip") stay in view, the row under it where the pager and "save png" will come (24 ap: a kit
 *  button with its icon). In a short window (a phone on its side) the stage is taller than the
 *  room: its top comes up as far as the title row stays in view, so the reveal starts in sight. */
function showStage() {
  const room = viewRoom();
  const r = stage.host.getBoundingClientRect();
  if (r.height > room.height) {
    const up = Math.min(r.top - room.top, stage.head.getBoundingClientRect().top - room.top);
    if (up > 0) window.scrollBy({ top: up, behavior: quick() ? 'auto' : 'smooth' });
    return;
  }
  const c = stage.controls.getBoundingClientRect();
  const px = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--px')) || 2;
  const under = c.top >= r.bottom - 1 ? c.top + 24 * px : r.bottom;
  const lo = r.bottom - room.bottom;            // scroll at least this: the stage's bottom in view
  const hi = r.top - room.top;                  // and at most this: its top in view
  let by = lo > 0 ? lo : hi < 0 ? hi : 0;
  const more = Math.min(under - room.bottom, hi, stage.head.getBoundingClientRect().top - room.top);
  if (more > by) by = more;
  if (by) window.scrollBy({ top: by, behavior: quick() ? 'auto' : 'smooth' });
}

/** Once it is open: the pager and "save png" into view as well (on a narrow phone they can take
 *  two rows, more than showStage kept room for), as far as the stage's top and the title row stay
 *  in view. Only while the whole stage is in view: a visitor who scrolled away keeps their place.
 *  (openPack's only: a pack opened earlier is drawn with the page and never scrolls it.) */
function showControls() {
  const room = viewRoom();
  const r = stage.host.getBoundingClientRect();
  if (!stage.controls.firstChild || r.top < room.top || r.bottom > room.bottom) return;
  // and over the kit's toast band (its region sits 8 px above the scroll-padding line, one
  // 20 px line, then 2 ap clear), so "card saved" never prints over "save png"
  const px = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--px')) || 2;
  const need = stage.controls.getBoundingClientRect().bottom - (room.bottom - 8 - 20 - 2 * px);
  const by = Math.min(need, r.top - room.top, stage.head.getBoundingClientRect().top - room.top);
  if (by > 0) window.scrollBy({ top: by, behavior: quick() ? 'auto' : 'smooth' });
}

/** The opened pack as it stays: the best card in front and face up, the others behind it, and
 *  the day back in the title row. focus: the front card gets the focus (and comes into view when
 *  the keys put it there). */
function settle({ focus = false } = {}) {
  const views = stage.views;
  const order = rotate(views, views.length - 1);
  views.forEach((v) => {
    v.down = v !== order[0];
    v.side = 'front';
    v.btn.style.visibility = '';
    v.btn.style.clipPath = '';
    show(v);
  });
  stage.deck = order;
  stage.order = order;
  stage.at = 0;
  stage.want = 0;
  stage.open = true;
  setFront(order);
  spots(order).forEach(({ v, x, y }) => place(v, x, y));
  // the pull, written only when the words change (the opening's last turn wrote it already, and a
  // polite live region would say it twice)
  const pull = pullNote(views.map((v) => v.card));
  if (stage.note.textContent.replace(/\s+/g, ' ').trim() !== pull.replace(/\s+/g, ' ')) stage.note.replaceChildren(...sentences(pull));
  say(stage.said, '');                 // "opening the pack." is over: the note says the pull
  stage.head.querySelector('.btn')?.remove();                    // the day shows again
  stage.date.classList.remove('is-under');
  openControls();
  if (focus) {
    const front = order[0].btn;
    front.focus({ preventScroll: true });
    if (hasRing(front)) keepInView(front);
  }
}

/** The pack panel for `today`: { node, ready } (ready: its pictures are painted). */
function buildPack() {
  for (const v of stage.views) drop(v);
  Object.assign(stage, {
    views: [], deck: [], order: [], ids: '', opening: false, open: false, moving: false, at: 0, want: 0, pager: null,
  });
  const dayLabel = fmtDate(today, { weekday: false, year: false });
  // the title row's end: the day, and over it (while the pack is closed or opening) its button
  const date = el('p', { class: 'muted cards-day' }, fmtDate(today));
  const head = el('div', { class: 'panel-head' },
    el('h2', { id: 'cards-pack-title' }, "today's pack"), el('div', { class: 'cards-head-end' }, date));
  const note = el('p', { class: 'cards-note', 'aria-live': 'polite' });
  const host = el('div', { class: 'cards-stage' });
  host.addEventListener('click', () => { if (stage.opening) hurry(); });   // a tap skips the rest
  const controls = el('div', { class: 'cards-controls' });
  const said = el('p', { class: 'sr-only', 'aria-live': 'polite' });
  const node = el('section', { class: 'panel cards-pack', 'aria-labelledby': 'cards-pack-title' },
    el('div', { class: 'cards-words' }, head, note), host, controls, said);
  Object.assign(stage, { panel: node, head, date, host, note, controls, said });

  const state = packState();
  const { cards, why } = state;
  stage.ids = state.sig;

  if (why) {
    // nothing to open: the packet and two plain lines (see NO_PACK)
    const words = NO_PACK[why];
    const opts = { dayLabel, empty: why !== 'opened', opened: why === 'opened', words: words.packet || null };
    const art = el('canvas', { 'aria-hidden': 'true' });
    host.classList.add('is-packet');
    host.append(el('div', {
      class: 'cards-packet is-empty', role: 'img', 'aria-label': `today's packet: ${packWords(opts)}`,
    }, art));
    note.replaceChildren(...sentences(words.note));
    if (words.more) controls.append(el('p', { class: 'muted cards-more' }, ...sentences(words.more)));
    node.classList.add('is-empty');
    return { node, ready: paintPack(art, opts) };
  }

  const ready = (async () => {
    for (const c of cards) {
      const v = await makeCard(c, { onPress: onStagePress });
      stage.views.push(v);
      host.append(v.btn);
    }
    if (state.opened) {
      settle();
      return;
    }
    // the closed packet, the cards waiting inside it
    const best = cards[cards.length - 1];
    const packOpts = { dayLabel, teaser: best.shape, count: cards.length };
    const art = el('canvas', { 'aria-hidden': 'true' });
    const packet = el('div', {
      class: 'cards-packet is-ready', role: 'img', 'aria-label': `today's packet: ${packWords(packOpts)}`,
    }, art);
    const strip = el('canvas', { class: 'cards-strip', 'aria-hidden': 'true' });
    strip.style.visibility = 'hidden';
    await Promise.all([paintPack(art, packOpts), paintStrip(strip)]);
    host.append(packet, strip);
    stage.views.forEach((v, i) => {
      v.btn.style.visibility = 'hidden';
      v.btn.style.zIndex = String(1 + i);
      v.btn.tabIndex = -1;
      v.btn.setAttribute('aria-hidden', 'true');
      place(v, peek(), PACK_Y + 30);
    });
    note.replaceChildren(...sentences(packNote(cards.length)));
    // "open" stands in the title row over the day (the packet shows the day), so it is in the
    // first screen at every size. Its name says it whole: "open the pack".
    const open = button('open', { onClick: () => openPack({ packet, art, strip, packOpts, openBtn: open }) });
    open.dataset.key = 'open';
    open.setAttribute('aria-label', 'open the pack');
    date.classList.add('is-under');
    date.after(open);
    packet.addEventListener('click', () => open.click());
    if (q.has('open') && review()) setTimeout(() => open.click(), 400);
  })();
  return { node, ready };
}

async function openPack({ packet, art, strip, packOpts, openBtn }) {
  if (stage.open) return;
  if (stage.opening) {
    hurry();                                       // "skip"
    return;
  }
  stage.opening = true;
  const views = stage.views;
  const cards = views.map((v) => v.card);
  // kept at once: a reload while it opens shows these same cards, opened, and a read of the files
  // finds the stage as it is (opened) and leaves it alone
  if (keep) {
    addPack(today, cards, { demo: data.demo, today: nowDay() });
    stage.ids = openedSig(cards);
  }
  openBtn.querySelector('.lbl').textContent = 'skip';
  openBtn.removeAttribute('aria-label');
  openBtn.classList.add('btn-secondary');
  openBtn.dataset.key = 'skip';
  packet.classList.remove('is-ready');
  say(stage.said, 'opening the pack.');
  // room for the taller of the two notes (what a pack is, and the pull it turns into) for the
  // whole opening, so the stage does not jump when the best card lands
  const ghost = stage.note.cloneNode(false);
  ghost.removeAttribute('id');
  ghost.removeAttribute('aria-live');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.style.cssText = `position:absolute;visibility:hidden;width:${stage.note.clientWidth}px`;
  ghost.replaceChildren(...sentences(pullNote(cards)));
  stage.note.after(ghost);
  stage.note.style.minHeight = `${Math.max(stage.note.offsetHeight, ghost.offsetHeight)}px`;
  ghost.remove();
  showStage();
  // Enter (away from a button) and Esc skip too
  const onKey = (e) => {
    if (e.repeat || (e.key !== 'Escape' && e.key !== 'Enter')) return;
    if (e.key === 'Enter' && e.target.closest?.('button, a')) return;      // that press is the button's
    if (e.key === 'Escape' && document.querySelector('dialog[open]')) return;
    hurry();
  };
  document.addEventListener('keydown', onKey);

  // a little shake, then the top tears off
  for (const dx of [-1, 1, -2, 2, -1, 1, 0]) {
    if (quick()) break;
    packet.style.transform = `translateX(calc(${dx} * var(--px)))`;
    await wait(55);
  }
  packet.style.transform = '';
  await paintPack(art, { ...packOpts, opened: true });
  if (!quick()) {
    // the torn strip lifts off and blinks out
    strip.style.visibility = '';
    for (const dy of [2, 4, 6]) {
      strip.style.transform = `translateY(calc(${-dy} * var(--px)))`;
      await wait(45);
    }
    for (const on of [false, true, false]) {
      strip.style.visibility = on ? '' : 'hidden';
      await wait(50);
    }
  }
  strip.remove();

  // the cards come up out of the packet one by one, face down (behind its front and cut off at
  // its bottom edge, so they only ever show above it)
  const p = peek();
  let packBottom = PACK_Y + PACK_H;
  const tuck = (v) => {
    const below = Math.max(0, v.pos.y + CARD_H - packBottom);
    v.btn.style.clipPath = below ? `inset(0 0 calc(${below} * var(--px)) 0)` : '';
  };
  for (const v of views) {
    v.down = true;
    show(v);
  }
  for (const [i, v] of views.entries()) {
    tuck(v);
    v.btn.style.visibility = '';
    const from = v.pos.y;
    const to = 8 - i * 4;
    for (let k = 1; k <= 9; k++) {
      if (quick()) break;
      place(v, p, Math.round(from + ((to - from) * k) / 9));
      tuck(v);
      await wait(28);
    }
    place(v, p, to);
    tuck(v);
    await wait(80);
  }
  // the packet sinks away under the cards (cut off at the stage's floor)
  for (let i = 1; i <= 9; i++) {
    if (quick()) break;
    const d = i * 20;
    packet.style.transform = `translateY(calc(${d} * var(--px)))`;
    const under = Math.max(0, PACK_Y + PACK_H + d - STAGE_H);
    packet.style.clipPath = `inset(0 0 calc(${Math.min(PACK_H, under)} * var(--px)) 0)`;
    packBottom = Math.min(STAGE_H, PACK_Y + PACK_H + d);
    views.forEach(tuck);
    await wait(32);
  }
  packet.remove();
  for (const v of views) v.btn.style.clipPath = '';

  // fan them out face down, the first card in front. Each one is turned over, looked at and put
  // behind the others, so the best card is turned last and stays in front.
  let order = views.slice();
  setFront(order);
  for (const v of views) {
    v.btn.tabIndex = -1;
    v.btn.setAttribute('aria-hidden', 'true');
  }
  await moveAll(spots(order), 5, 30);
  for (let i = 0; i < views.length; i++) {
    const v = order[0];
    const last = i === views.length - 1;
    await flip(v, () => { v.down = false; });
    if (last) {
      // the pull of the pack: a 4 ap hop, and one line about it
      stage.note.replaceChildren(...sentences(pullNote(cards)));
      const { x, y } = v.pos;
      for (const dy of [-2, -4, -2, 0]) {
        if (quick()) break;
        place(v, x, y + dy);
        await wait(45);
      }
      place(v, x, y);
    } else {
      await wait(v.card.tier === 'common' ? 420 : 640);
      v.down = true;
      show(v);
      order = rotate(order, 1);
      setFront(order);
      for (const o of views) o.btn.tabIndex = -1;
      await moveAll(spots(order), 5, 30);
    }
  }

  document.removeEventListener('keydown', onKey);
  stage.opening = false;
  clock.fast = false;
  // the front card gets the focus (and the pager and "save png" come into view) when the focus is
  // in the pack ("skip") or nowhere, as it is now: a visitor who moved on while it opened keeps
  // their place. Nowhere after a click or a tap (Safari's buttons take no focus from one), it stays
  // nowhere: put on the card by the page, Safari would ring the card for a mouse
  const active = document.activeElement;
  const nowhere = !active || active === document.body;
  const stayed = nowhere || stage.panel.contains(active);
  settle({ focus: stayed && !(nowhere && !byKeys()) });
  if (stayed) showControls();
  if (keep) afterSheet(drawBinder);
  const after = stage.after;
  stage.after = null;
  after?.();
}

/* ------------------------------------------------------------------ the binder -- */
const binder = { node: null, sig: '' };

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const pocketName = (p) => (p.regular ? `${p.regular.name} the ${p.name}` : p.name);

function pocketSlot(p) {
  const cell = slot({
    name: p.regular ? p.regular.name : p.name,
    shape: p.top.shape,
    seen: true,
    count: p.count,
    isNew: p.isNew,
    nameColor: p.regular?.color,
    label: [pocketName(p), p.tier, plural(p.count, 'card'), p.isNew ? 'new today' : null].filter(Boolean).join(', '),
    onClick: (e) => openPocket(p, e.currentTarget),
  });
  const box = cell.querySelector('.slot');
  box.dataset.key = `pocket:${p.key}`;
  box.querySelector(':scope > .spr')?.replaceWith(thumbCanvas(p.top));
  box.append(sprite(`gem-${p.tier}`, { cls: 'cards-gem' }));
  return cell;
}

/** The binder: null while no card is held (no "0 / 0", no empty pockets). */
function buildBinder(list, { keepKey } = {}) {
  if (!list.length) return null;
  const kinds = new Set(list.map((p) => p.species)).size;
  const cells = list.map(pocketSlot);
  const at = keepKey ? list.findIndex((p) => `pocket:${p.key}` === keepKey) : -1;
  // a regular's pocket wears its name tag: then the kit's named grid (wider cells, two a row on a
  // phone), so a name like "Butterscotch" shows whole
  const pages = slotPager(cells, {
    rows: 3, label: 'binder pages', gridLabel: 'binder', item: 'page', keep: at >= 0 ? at : undefined, cls: 'cards-pages',
    named: list.some((p) => p.regular),
  });
  pages.querySelectorAll('.pager-bar > .btn').forEach((b, i) => { b.dataset.key = i ? 'binder-next' : 'binder-prev'; });
  const total = Math.max(kinds, data.setTotal);
  const head = [
    el('h2', { id: 'cards-binder-title' }, 'binder'),
    meter(kinds, total, { label: total === 1 ? 'kind' : 'kinds', segments: 10 }),
  ];
  const foot = data.demo ? [button('start over', { kind: 'quiet', onClick: startOver })] : null;
  if (foot) foot[0].dataset.key = 'start-over';
  return el('section', { class: 'cards-binder', 'aria-labelledby': 'cards-binder-title' },
    trayFrame({ head, foot }, pages));
}

/* what the binder shows: the set's size (its meter) and every pocket */
const binderSig = (list) => `${data.setTotal}#${list.map((p) => `${p.key}:${p.count}:${p.tier}:${p.top.id}:${p.isNew ? 1 : 0}`).join('|')}`;

/** Draw the binder again (a pack went in, the day turned, the site took a card back, a new kind
 *  came). The page the visitor was on stays (its first pocket, or the focused one), and so does
 *  the focus. A first binder goes under the pack (the columns are chosen when the page is drawn,
 *  so nothing on the screen jumps); with none left, the pack has the width to itself again. */
function drawBinder() {
  const cols = main.querySelector('.cards-cols');
  if (!cols) return;
  const list = pockets(data, nowDay());
  const sig = binderSig(list);
  if (sig === binder.sig && (!!binder.node === !!list.length)) return;
  binder.sig = sig;
  const old = binder.node;
  const f = focusKey(old);
  const shown = old?.querySelector('.slot-grid:not([hidden]):not(.slot-pager-probe) .slot');
  // the page follows a focused pocket only when the keys put the focus there (the kit's pager
  // rule); otherwise it stays where the visitor was looking (its first pocket)
  const next = buildBinder(list, { keepKey: f?.ring && f.key?.startsWith('pocket:') ? f.key : shown?.dataset.key });
  if (old && next) old.replaceWith(next);
  else if (old) old.remove();
  else if (next) cols.append(next);
  binder.node = next;
  if (!next) cols.classList.remove('has-binder');
  if (f) {
    if (next) {
      next.querySelector('.slot-pager')?.rechunk?.();
      focusAgain(next, f);
    } else stage.panel?.querySelector('h2') && focusAgain(stage.panel, { key: null });
  }
}

function startOver() {
  clearBinder(data.demo);
  seedDemoBinder(data, nowDay());
  showMain({ focusKey: 'open' });
}

/* a phone held sideways: the sheet's two buttons are the kit's icon keys on the pager's row
   (cards.css), so the card has the sheet's height */
const SHORT = matchMedia('(orientation: landscape) and (max-height: 540px)');
function iconKeys(buttons) {
  for (const b of buttons) {
    const lbl = b.querySelector('.lbl');
    b.classList.toggle('is-icon', SHORT.matches);
    lbl.hidden = SHORT.matches;
    if (SHORT.matches) b.setAttribute('aria-label', lbl.textContent);   // its words stay its name
    else b.removeAttribute('aria-label');
  }
}

/** A pocket in a sheet: its cards one at a time, to turn over, save or send. */
async function openPocket(p, opener) {
  const views = new Map();
  let now = 0;
  const viewOf = async (i) => {
    if (!views.has(i)) views.set(i, await makeCard(p.cards[i]));
    return views.get(i);
  };
  const first = await viewOf(0);
  const holder = el('div', { class: 'cards-holder' }, first.btn);
  const save = button('save png', { kind: 'secondary', icon: 'download', onClick: async () => saveCard(await viewOf(now)) });
  const gift = button('copy gift link', {
    kind: 'secondary', icon: 'copy', onClick: () => copyText(giftLink(p.cards[now]), { done: 'link copied', title: 'gift link' }),
  });
  // the kit's info card action: openSheet puts it under the part that scrolls, so a short
  // screen (a phone held sideways) never hides the way on to the entry
  const entry = button('open entry', {
    href: p.regular ? `regular.html?id=${encodeURIComponent(p.regular.id)}` : `entry.html?id=${encodeURIComponent(p.species)}`,
    iconAfter: 'arrow-right', cls: 'info-action',
  });
  const keys = () => iconKeys([save, gift]);
  keys();
  SHORT.addEventListener?.('change', keys);
  const pages = p.cards.length > 1 ? cardPager(p.cards.length, {
    label: p.regular ? `${p.regular.name}'s cards` : `the ${p.name} cards`,
    onChange: async (i) => {
      now = i;
      const v = await viewOf(i);
      if (now !== i) return;
      v.side = 'front';
      show(v);
      holder.replaceChildren(v.btn);
    },
  }) : null;
  const content = el('div', { class: 'info-card cards-pocket' },
    el('div', { class: 'cards-sheet' },
      holder,
      el('div', { class: 'cards-sheet-side' }, pages, el('div', { class: 'cards-sheet-actions' }, save, gift))),
    entry);
  openSheet(content, {
    title: pocketName(p),
    opener,
    cls: 'cards-sheet-dialog',
    onClose: () => {
      views.forEach(drop);
      SHORT.removeEventListener?.('change', keys);
    },
  });
}

/* ------------------------------------------------------------------ the main view -- */
async function showMain({ focusKey: wantKey = null } = {}) {
  const f = wantKey ? { key: wantKey } : focusKey(main.querySelector('.cards-cols'));
  const pack = buildPack();
  const list = pockets(data, nowDay());
  binder.sig = binderSig(list);
  const book = buildBinder(list);
  await pack.ready;
  clearMain();
  view = { kind: 'main' };
  // pack | binder (from 960px) when there is a binder now: chosen here and at a new day only
  const cols = el('div', { class: ['cards-cols', book && 'has-binder'] }, pack.node, book);
  binder.node = book;
  main.append(cols);
  book?.querySelector('.slot-pager')?.rechunk?.();
  if (f) focusAgain(cols, f);
}

/** Read the files again (a page left open) and draw what changed. Not on "did not load" (its
 *  "try again" loads it all anew), never twice at once, never while a pack opens (after it),
 *  never under a sheet (after it closes). The demo's files never change: only the day does. */
let reading = false;
async function refresh() {
  if (!data || view?.kind !== 'main' || reading) return;
  if (stage.opening) {
    stage.after = refresh;
    return;
  }
  const day = keep ? nowDay() : today;
  if (data.demo && day === today) return;
  reading = true;
  try {
    const next = data.demo ? data : await loadCards({ today: day, fresh: true });
    afterSheet(() => {
      if (view?.kind !== 'main') return;
      if (stage.opening) {
        stage.after = refresh;
        return;
      }
      const dayTurned = day !== today;
      data = next;
      today = day;
      if (data.demo && dayTurned) seedDemoBinder(data, today);
      // the pack: a new day, or it would show something else now (a closed pack dealt
      // differently, a card the site took back, other words)
      if (dayTurned || packState().sig !== stage.ids) {
        const f = focusKey(stage.panel);
        if (stage.panel) stage.panel.inert = true;          // the old one, while the new one is drawn
        const pack = buildPack();
        const swap = () => {
          const old = main.querySelector('.cards-pack');
          if (!old || view?.kind !== 'main') return;
          old.replaceWith(pack.node);
          // a new day is a new page: pack | binder again where there is a binder
          if (dayTurned) pack.node.parentNode?.classList.toggle('has-binder', !!binder.node);
          focusAgain(pack.node, f);
        };
        // a picture that did not draw: the new pack all the same (its words and buttons work;
        // the old one is inert and its buttons now belong to nothing)
        pack.ready.then(swap, (err) => {
          console.warn('cards: the pack did not draw again', err);
          swap();
        });
      }
      drawBinder();
    });
  } catch (err) {
    console.warn('cards: the files did not load again', err);
  } finally {
    reading = false;
    readAt = Date.now();
  }
}

setInterval(() => {
  if (document.visibilityState === 'hidden') return;
  if (Date.now() - readAt >= READ_EVERY) refresh();
}, 60e3);
document.addEventListener('ws:daychange', () => refresh());
document.addEventListener('ws:reread', () => refresh());   // another script read the site's files again
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    hiddenAt = Date.now();
    return;
  }
  if (hiddenAt && Date.now() - hiddenAt >= READ_EVERY) refresh();
  else if (keep && nowDay() !== today) refresh();
  hiddenAt = 0;
});
window.addEventListener('pageshow', (e) => {
  if (e.persisted) refresh();
});

/* ------------------------------------------------------------------ a gift -- */
async function notFound(words = 'this link does not match a card in the set.') {
  const pic = el('canvas', { 'aria-hidden': 'true' });
  await paintSprite(pic, 'card-missing');
  return panel({ cls: 'cards-gift' },
    el('div', { class: 'empty' }, pic,
      el('div', { class: 'empty-text' },
        el('h2', {}, 'card not found'),
        el('p', {}, ...sentences(words)),
        button("open today's pack", { kind: 'secondary', href: 'cards.html' }))));
}

async function showGift(id) {
  const card = data.cards.get(id);
  const node = !card || card.generic ? await notFound() : panel({ cls: 'cards-gift', title: 'a card for you' },
    el('p', {}, ...sentences('someone sent you this card. flip it to read its field notes.')),
    el('div', { class: 'cards-holder' }, (await makeCard(card)).btn),
    button("open today's pack", { kind: 'secondary', href: 'cards.html' }));
  clearMain();
  view = { kind: 'gift' };
  main.append(node);
}

/* ------------------------------------------------------------------ review only -- */
const review = () => isQA() || !!data?.demo;

/** ?dev=1: every kind of card, the awkward ones and their backs, and a check of every name. */
async function showDev() {
  const parts = [];
  for (const g of showcase(data)) {
    const items = [];
    for (const it of g.items) {
      const v = await makeCard(it.card);
      if (it.side === 'back') {
        v.side = 'back';
        show(v);
      }
      const caption = it.note || [it.card.tier, it.card.firstEdition ? 'first edition' : null, it.card.regular ? 'a regular' : null].filter(Boolean).join(', ');
      items.push(el('li', {}, el('div', { class: 'cards-holder' }, v.btn), el('p', { class: 'cards-caption' }, caption)));
    }
    parts.push(panel({ title: g.title, cls: 'cards-dev' }, g.note ? el('p', { class: 'muted' }, g.note) : null, el('ul', { class: 'cards-dev-list' }, items)));
  }
  // every name in species.json, laid out the way a card would
  const rows = data.idx.all.filter((sp) => !sp.generic).map((sp) => {
    const name = String(sp.name).toLowerCase();
    const n = nameLayout(name);
    const whole = n.lines.join(' ').replace(/- /g, '-') === name;
    return { name, lines: n.lines, bad: n.lines.length > 2 || !whole || n.max > 109 };
  });
  const bad = rows.filter((r) => r.bad);
  if (bad.length && isQA()) for (const r of bad) console.error(`qa: card name does not fit: ${r.name} (${r.lines.join(' / ')})`);
  parts.push(panel({ title: 'every name', cls: 'cards-dev' },
    el('p', {}, `${rows.length} names laid out. ${bad.length ? `${bad.length} do not fit.` : 'all fit, nothing cut.'}`)));
  clearMain();
  view = { kind: 'dev' };
  main.append(...parts);
}

/** ?export=<id>[&side=back]: the 750 x 1050 png and nothing else. */
async function showExport(id) {
  const card = data.cards.get(id);
  if (!card) {
    clearMain();
    view = { kind: 'export' };
    main.append(await notFound('no card has that id.'));
    return;
  }
  const side = q.get('side') === 'back' ? 'back' : 'front';
  const art = await cardArt(card, side);
  const img = el('img', { class: 'cards-export', alt: cardLabel(card, side), width: 750, height: 1050 });
  img.src = exportCanvas(art, 6).toDataURL('image/png');
  document.documentElement.classList.add('cards-export-page');
  document.body.replaceChildren(img);
  view = { kind: 'export' };
}

/* ------------------------------------------------------------------ start -- */
try {
  const askedDay = /^\d{4}-\d{2}-\d{2}$/.test(q.get('day') || '') ? q.get('day') : null;
  const gift = q.get('gift');
  today = todayKC();
  // (the demo reads all its months anyway; on real data only ?qa=1 may ask for another day)
  const [d] = await Promise.all([loadCards({ today: askedDay && isQA() ? askedDay : today, gift }), cardsReady()]);
  data = d;
  today = nowDay();                 // the demo's: its files' own day
  readAt = Date.now();
  if (askedDay && review()) {
    today = askedDay;
    keep = false;
  }
  if (gift != null) await showGift(gift);
  else if (review() && q.get('export')) await showExport(q.get('export'));
  else if (review() && q.has('dev')) await showDev();
  else {
    if (review() && q.has('reset')) clearBinder(data.demo);
    else seedDemoBinder(data, nowDay());
    await showMain();
  }
} catch (err) {
  console.error(err);
  showBroken();
}
