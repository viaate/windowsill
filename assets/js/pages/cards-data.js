/**
 * windowsill · pages/cards-data.js
 * The window cards' data (cards.html). Worked out in the browser from files publish already
 * writes (SPEC §5): species.json, individuals.json, log.json and the sightings months this page
 * needs. The cards have no file of their own.
 *
 * A card is one real sighting:
 *   name, tier      species.json, and the sighting's own tier (species.json's season only when
 *                   the sighting has none)
 *   hour            the hour of the visit (cardHour: '8 am', 'noon', and '12 am' for midnight,
 *                   as the card's clock prints it: 'midnight' leaves its date no room)
 *   visits          how often that bird came in "that week": the 7 kansas city days that end
 *                   with the card's own day (a named regular counts its own visits); busiest =
 *                   the most any one named kind came in those days (never the unknowns)
 *   usual hour      log.json's hours for the kind (individuals.json's for a regular): its busiest
 *                   hour, only from 5 visits on (the entry and regular pages' rule); else none
 *   first edition   the kind's first sighting ever (log.json's first)
 *   set number      the kinds in the order they were first seen: no. 1 = the first ever
 *   spot            where it perched, when the sighting says so (the demo makes one up)
 * Never on a card: a person, a secret nobody has found yet (isHiddenSecret), a kind on no list.
 *
 * Months read: this week's (and the 6 days before it: a card's visits look back a week), the
 * same for each card in the binder (it keeps the day of its pack), and for a gift link the
 * month of its sighting (the id starts with its time). The demo reads all of its 2 months, and
 * its today is the demo files' own day (as on the snow and sky pages).
 *
 * Today's pack: up to 3 cards from the week's visitors, one kind each, the same all day (seeded
 * with the date), and never a card the binder already holds. Fewer new cards that week, fewer
 * cards; none, no pack.
 * The binder (core.store, this device only): 'windowsill:cards-binder', or
 * 'windowsill:cards-binder-demo' for the demo, { v: 2, cards: [{ id, day }], opened: { day: [ids] } }.
 * A pack once opened is never dealt again: that day's cards come back from opened[day]. A
 * sighting is in the binder once, however often it was dealt.
 */
import {
  loadJSON, speciesIndex, tierFor, kcDateKey, kcParts, toDate, store, isDemo, rootURL, TIER_ORDER,
  isHiddenSecret, shownSpecies, calm, isRegular, fmtHour, fmtDate,
} from '../core.js';

const DAY = 864e5;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/* the card prints the short day ('sun'); words on the page say it whole ('sunday') */
const DAYS = { sun: 'sunday', mon: 'monday', tue: 'tuesday', wed: 'wednesday', thu: 'thursday', fri: 'friday', sat: 'saturday' };

/** The five places a visitor can perch. word = on the card's front, full = in the field notes. */
export const SPOTS = {
  tray: { word: 'tray', full: 'seed tray' },
  roof: { word: 'roof', full: 'feeder roof' },
  gutter: { word: 'gutter', full: 'gutter' },
  vine: { word: 'vine', full: 'vine' },
  hook: { word: 'hook', full: 'swan-neck hook' },
};
const SPOT_KEYS = Object.keys(SPOTS);

/* ---- small deterministic helpers ------------------------------------------------------------ */
/** FNV-1a: a stable 32-bit hash of a string. */
export function hash(str) {
  let h = 0x811c9dc5;
  for (const ch of String(str)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** mulberry32: a small seeded random generator (same seed, same numbers). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 'YYYY-MM-DD' plus n days (calendar days: noon UTC never crosses a date line). */
export function addDays(key, n) {
  const d = new Date(`${key}T12:00:00Z`);
  return new Date(d.getTime() + n * DAY).toISOString().slice(0, 10);
}

/** The months ('YYYY-MM') the days from..to touch. */
function monthsBetween(from, to) {
  const out = new Set();
  for (let d = from; d <= to; d = addDays(d, 1)) out.add(d.slice(0, 7));
  return out;
}

/** Night hours get the moon instead of the clock. */
export const isNight = (h) => h < 6 || h >= 18;

/** DEMO ONLY: the demo sightings have no spot, so one is made up from the sighting id (always
 *  the same for the same card). Real sightings show a perch only when they carry `spot`. */
function demoSpot(id) {
  return SPOT_KEYS[hash(`spot:${id}`) % SPOT_KEYS.length];
}

/** The day a gift link's sighting was on, read off its id (a Frigate id starts with the unix
 *  time it began: '1796247327.260355-23a7v3'), or '' when the id says nothing. */
function dayOfId(id) {
  const m = /^(\d{9,11})(?:\.\d+)?-/.exec(String(id || ''));
  return m ? kcDateKey(new Date(Number(m[1]) * 1000)) : '';
}

/** An hour as the card prints it: fmtHour's words ('8 am', 'noon'), but '12 am' for midnight,
 *  like the clock time on the card's back ('12:08 am'). The front prints the hour beside its
 *  date and the back prints "usually" before it, and 'midnight' is too wide for either. */
export const cardHour = (h) => (((Math.round(h) % 24) + 24) % 24 === 0 ? '12 am' : fmtHour(h));

/** The usual hour: the busiest of the 24 (the earliest on a tie), as the entry and regular
 *  pages find it, and only from 5 visits on (fewer say nothing about a habit): else null. */
const USUAL_FROM = 5;
function usualHour(hours) {
  if (!Array.isArray(hours) || hours.length !== 24) return null;
  const h = hours.map((v) => Math.max(0, Number(v) || 0));
  if (h.reduce((a, b) => a + b, 0) < USUAL_FROM) return null;
  return h.indexOf(Math.max(...h));
}

/* ---- loading ----------------------------------------------------------------------------- */
/**
 * Everything the cards need: { cards: Map(id -> card), byDay, newestDay, idx, setTotal, demo }.
 *   today  'YYYY-MM-DD': the day whose week the pack is drawn from
 *   fresh  ask the server again (a page left open)
 *   gift   a sighting id the address asks for (?gift=)
 * Core files are read with strict: a file that did not load rejects (the page says so); a file
 * that is not there yet (404) counts as empty.
 */
export async function loadCards({ today, fresh = false, gift = null } = {}) {
  const opts = { strict: true, fresh };
  const [, log, inds, index] = await Promise.all([
    loadJSON('species.json', { strict: true }),
    loadJSON('log.json', opts),
    loadJSON('individuals.json', opts),
    loadJSON('sightings/index.json', opts),
  ]);
  const idx = await speciesIndex();
  const demo = isDemo();

  // only the months this visit needs
  const listed = (Array.isArray(index?.months) ? index.months : [])
    .map((m) => String(m?.month || '')).filter((m) => /^\d{4}-\d{2}$/.test(m));
  const want = new Set();
  const week = (day) => { for (const m of monthsBetween(addDays(day, -12), day)) want.add(m); };
  if (demo) listed.forEach((m) => want.add(m));
  else {
    if (DAY_RE.test(today || '')) week(today);
    for (const e of readBinder(demo).cards) week(e.day);
    if (gift) {
      const d = dayOfId(gift);
      if (d) for (const m of monthsBetween(addDays(d, -7), addDays(d, 1))) want.add(m);
      else listed.forEach((m) => want.add(m));      // an id that does not say when: look everywhere
    }
  }
  const files = listed.filter((m) => want.has(m));
  const lists = await Promise.all(files.map((m) => loadJSON(`sightings/${m}.json`, opts)));

  // the sightings the site may show, oldest first
  const rows = [];
  const ids = new Set();
  for (const s of lists.flatMap((l) => (Array.isArray(l?.sightings) ? l.sightings : []))) {
    if (!s || typeof s !== 'object' || s.label === 'person') continue;
    const id = typeof s.id === 'string' || typeof s.id === 'number' ? String(s.id) : '';
    const when = toDate(s.ts);
    if (!id || !when || ids.has(id)) continue;
    const species = typeof s.species === 'string' && s.species ? s.species
      : (s.label === 'bird' ? 'unknown-bird' : 'unknown-critter');
    if (isHiddenSecret(species, idx, log) || !shownSpecies(species, idx, log)) continue;
    ids.add(id);
    rows.push({ s, id, species, t: when.getTime(), day: kcDateKey(when), parts: kcParts(when) });
  }
  rows.sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : 1));

  // the set: every kind ever seen (no unknowns), numbered in the order they were first seen
  const logSpecies = log?.species && typeof log.species === 'object' && !Array.isArray(log.species) ? log.species : {};
  const entryOf = (id) => (Object.hasOwn(logSpecies, id) && logSpecies[id] && typeof logSpecies[id] === 'object' ? logSpecies[id] : null);
  const firstAt = (id) => toDate(entryOf(id)?.first)?.getTime() ?? Infinity;
  const kinds = new Set();
  for (const id of Object.keys(logSpecies)) {
    if (!idx.get(id).generic && !isHiddenSecret(id, idx, log) && shownSpecies(id, idx, log)) kinds.add(id);
  }
  const firstRow = new Map();
  for (const r of rows) {
    if (!firstRow.has(r.species)) firstRow.set(r.species, r.t);
    if (!idx.get(r.species).generic) kinds.add(r.species);       // a log behind the sightings: still in the set
  }
  const order = [...kinds]
    .map((id) => ({ id, t: Math.min(firstAt(id), firstRow.get(id) ?? Infinity) }))
    .sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : 1))
    .map((k) => k.id);
  const setNo = new Map(order.map((id, i) => [id, i + 1]));

  const regulars = new Map();
  for (const r of Array.isArray(inds) ? inds : (Array.isArray(inds?.individuals) ? inds.individuals : [])) {
    if (isRegular(r)) regulars.set(String(r.id), r);
  }

  const byDay = new Map();
  for (const r of rows) {
    if (!byDay.has(r.day)) byDay.set(r.day, []);
    byDay.get(r.day).push(r);
  }

  // "that week" of a card: the 7 kansas city days that end with its own day. Visits by kind and
  // by regular, counted once per week
  const weeks = new Map();
  const weekOf = (day) => {
    if (!weeks.has(day)) {
      const kinds = new Map();
      const regs = new Map();
      for (let k = 0; k < 7; k++) {
        for (const o of byDay.get(addDays(day, -k)) || []) {
          kinds.set(o.species, (kinds.get(o.species) || 0) + 1);
          if (o.s.individual != null) regs.set(String(o.s.individual), (regs.get(String(o.s.individual)) || 0) + 1);
        }
      }
      // the busiest kind that week: a named one (the unknown bird is many kinds at once)
      let busiest = 0;
      for (const [id, n] of kinds) if (!idx.get(id).generic && n > busiest) busiest = n;
      weeks.set(day, { kinds, regs, busiest });
    }
    return weeks.get(day);
  };

  const cards = new Map();
  for (const r of rows) {
    const { s, parts, species } = r;
    const sp = idx.get(species);
    const regular = s.individual != null ? regulars.get(String(s.individual)) || null : null;
    const week = weekOf(r.day);
    const visits = Math.max(1, (regular ? week.regs.get(String(regular.id)) : week.kinds.get(species)) || 0);
    const usual = usualHour(regular ? regular.hours : entryOf(species)?.hours);
    const h12 = parts.hour % 12 || 12;
    const photo = typeof s.photo === 'string' && s.photo ? s.photo : null;
    const thumb = typeof s.thumb === 'string' && s.thumb ? s.thumb : null;
    cards.set(r.id, {
      id: r.id,
      ts: s.ts,
      t: r.t,
      day: r.day,
      species,
      name: idx.label(species),
      sci: String(sp.sci || ''),
      tip: calm(sp.tip || sp.why || ''),
      shape: sp.shape || 'songbird',
      generic: !!sp.generic,                 // the unknown bird or critter: never in a pack
      tier: TIER_ORDER.includes(s.tier) ? s.tier : tierFor(sp, s.ts),
      photo: photo || thumb ? rootURL(photo || thumb) : null,
      thumb: thumb || photo ? rootURL(thumb || photo) : null,
      regular: regular ? { id: String(regular.id), name: String(regular.name).trim(), color: regular.color } : null,
      firstEdition: firstAt(species) === r.t,
      setNo: setNo.get(species) || null,
      setTotal: order.length,
      visits,
      busiest: Math.max(visits, week.busiest),
      hour: parts.hour,                      // the visit's hour: the front's clock
      hourLabel: cardHour(parts.hour),
      usualHour: usual,                      // null below 5 visits: the back says nothing then
      usualLabel: usual == null ? null : cardHour(usual),
      spot: SPOT_KEYS.includes(s.spot) ? s.spot : (demo ? demoSpot(r.id) : null),
      dayLabel: `${MONTHS[parts.month - 1]} ${parts.day}`,
      yearLabel: String(parts.year),
      dateLabel: `${MONTHS[parts.month - 1]} ${parts.day}, ${parts.year}`,
      weekday: String(parts.weekday || '').toLowerCase(),
      weekdayLong: DAYS[String(parts.weekday || '').toLowerCase()] || String(parts.weekday || '').toLowerCase(),
      timeLabel: `${h12}:${String(parts.minute).padStart(2, '0')} ${parts.hour < 12 ? 'am' : 'pm'}`,
    });
  }
  const days = [...byDay.keys()].sort();
  const newestDay = days[days.length - 1] || null;
  // the demo's today: the day its files were made (the snow and sky pages' rule), so its pack
  // is the demo week's and never a week the demo has no visits in
  const fileDay = demo ? (kcDateKey(log?.generated) || newestDay) : null;
  return { cards, byDay, newestDay, idx, setTotal: order.length, demo, fileDay };
}

const times = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);

/** Who a card is, in words: 'pepper the northern cardinal' or 'the pine siskin'. */
export function whoOf(c, { the = true } = {}) {
  if (c.regular) return `${c.regular.name} the ${c.name}`;
  return the ? `the ${c.name}` : c.name;
}

/** Everything one side of the card says, in words (the card's accessible name). */
export function cardLabel(c, side = 'front') {
  const perch = c.spot && SPOTS[c.spot] ? SPOTS[c.spot].full : null;
  if (side === 'back') {
    return [
      `field notes for the ${c.name} card`,
      c.setNo ? `number ${c.setNo} of ${c.setTotal}` : null,
      `${c.weekdayLong}, ${c.dateLabel} at ${c.timeLabel}`,
      perch ? `perched on the ${perch}` : null,
      `seen ${times(c.visits)} that week`,
      c.usualLabel ? `usually around ${c.usualLabel}` : null,
      c.regular ? `a regular called ${c.regular.name}` : null,
      c.firstEdition ? 'first edition' : null,
      c.sci || null,
      c.tip || null,
    ].filter(Boolean).join(', ');
  }
  return [
    `${c.name} card`,
    c.tier,
    c.regular ? `${c.regular.name}, a regular` : null,
    c.firstEdition ? 'first edition' : null,
    `seen ${times(c.visits)} that week`,
    `spotted at ${c.hourLabel} on ${c.dateLabel}`,
    perch ? `perched on the ${perch}` : null,
  ].filter(Boolean).join(', ');
}

/* ---- today's pack ---------------------------------------------------------------------------- */
/** The hit: one roll over the rarer tiers that really visited that week. */
const HIT = { uncommon: 60, rare: 28, legendary: 9, secret: 3 };
export const rank = (c) => TIER_ORDER.indexOf(c.tier);

/** The week a pack is drawn from: every card of the 7 days up to `day` (never the unknowns). */
export function weekPool(data, day) {
  const out = [];
  if (!day) return out;
  for (let k = 6; k >= 0; k--) {
    for (const r of data.byDay.get(addDays(day, -k)) || []) {
      const c = data.cards.get(r.id);
      if (c && !c.generic) out.push(c);
    }
  }
  return out;
}

/** How many visits the site shows for the 7 days up to `day`, the unknown bird and critter
 *  too (the header's "♥ 3 today" counts them as well). */
export function weekVisits(data, day) {
  let n = 0;
  for (let k = 0; k < 7; k++) n += (data.byDay.get(addDays(day, -k)) || []).length;
  return n;
}

/** The ids the binder holds (a pack never deals one of them again). */
export function heldIds(demo = isDemo()) {
  return new Set(readBinder(demo).cards.map((e) => e.id));
}

/**
 * The pack for `day`, the same every time for that day, that data and that binder:
 *   the hit first (one roll over the rarer tiers that came that week; a kind's first sighting
 *   ever is preferred), then draws from the week's visits (every visit is one ticket, so busy
 *   birds come up more), one card per kind, 3 at most. held: the binder's ids, never dealt
 *   again (one visit is one card), so a rare visit is not the pull of every pack that week.
 * Returned plainest first, the best card last. A week with no new cards gives [].
 */
export function packFor(data, day, { held = null } = {}) {
  const pool = weekPool(data, day).filter((c) => !held?.has(c.id));
  if (!pool.length) return [];
  const r = rng(hash(`windowsill-pack:${day}`));
  const one = (list) => list[Math.min(list.length - 1, Math.floor(r() * list.length))];
  const picked = [];
  const left = () => {
    const kinds = new Set(picked.map((c) => c.species));
    return pool.filter((c) => !kinds.has(c.species));
  };
  const tiers = Object.keys(HIT).filter((t) => pool.some((c) => c.tier === t));
  if (tiers.length) {
    const total = tiers.reduce((sum, t) => sum + HIT[t], 0);
    let roll = r() * total;
    let tier = tiers[tiers.length - 1];
    for (const t of tiers) {
      if (roll < HIT[t]) { tier = t; break; }
      roll -= HIT[t];
    }
    const of = pool.filter((c) => c.tier === tier);
    const firsts = of.filter((c) => c.firstEdition);
    picked.push(one(firsts.length ? firsts : of));
  }
  while (picked.length < 3) {
    const l = left();
    if (!l.length) break;
    picked.push(one(l));
  }
  const hit = tiers.length ? picked[0] : null;
  return picked.sort((a, b) => (rank(a) - rank(b)) || ((a === hit) - (b === hit)));
}

/** The note above a closed pack: how many cards, from where. */
export function packNote(n) {
  return `${n} card${n === 1 ? '' : 's'} from this\u00a0week's visitors. a new pack every day.`;   // 'this week's' on one line
}

/** One line about the best card of an opened pack. It says what is in the pack (not how busy
 *  the week was: a pack is three of its visits at most). */
export function pullNote(cards) {
  if (!cards.length) return '';
  const best = cards[cards.length - 1];
  if (best.tier === 'common') {
    const n = cards.length;
    return n === 1 ? 'a common card this time.' : n === 2 ? 'both cards are common this time.' : 'all three cards are common this time.';
  }
  // the kind's name stays on one line ('the pine / siskin' reads badly): its spaces don't break
  const who = whoOf({ ...best, name: best.name.replace(/ /g, '\u00a0') });
  return `${best.tier} pull: ${who} came on ${fmtDate(best.ts, { year: false })}.`;
}

/* ---- the binder (core.store: this device only) ------------------------------------------------ */
const KEEP_OPENED = 14;                       // days of opened packs kept (only today's is used)
const keyOf = (demo) => (demo ? 'cards-binder-demo' : 'cards-binder');

/** The binder as stored, checked: { v: 2, cards: [{ id, day }], opened: { day: [ids] } }.
 *  Anything else (nothing yet, an older draft's v1) is an empty binder. A sighting is held
 *  once (an earlier build could store one twice: the first stays). */
export function readBinder(demo = isDemo()) {
  const b = store.get(keyOf(demo), null);
  const out = { v: 2, cards: [], opened: {} };
  if (!b || typeof b !== 'object' || b.v !== 2) return out;
  const seen = new Set();
  for (const e of Array.isArray(b.cards) ? b.cards : []) {
    if (e && typeof e.id === 'string' && e.id && DAY_RE.test(e.day) && !seen.has(e.id)) {
      seen.add(e.id);
      out.cards.push({ id: e.id, day: e.day });
    }
  }
  if (b.opened && typeof b.opened === 'object' && !Array.isArray(b.opened)) {
    for (const [day, list] of Object.entries(b.opened)) {
      if (DAY_RE.test(day) && Array.isArray(list)) out.opened[day] = list.filter((x) => typeof x === 'string' && x);
    }
  }
  return out;
}

function writeBinder(b, demo, today) {
  const oldest = addDays(today, -KEEP_OPENED);
  for (const day of Object.keys(b.opened)) if (day < oldest) delete b.opened[day];
  store.set(keyOf(demo), b);
  return b;
}

/** The ids of the pack opened on `day`, in the order it was dealt (plainest first), or null. */
export function openedOn(day, demo = isDemo()) {
  return readBinder(demo).opened[day] || null;
}

/** Put a day's pack in the binder, once per day (a card it holds already is not held twice).
 *  Returns the binder. */
export function addPack(day, cards, { demo = isDemo(), today = day } = {}) {
  const b = readBinder(demo);
  if (b.opened[day]) return b;
  b.opened[day] = cards.map((c) => c.id);
  const held = new Set(b.cards.map((e) => e.id));
  for (const c of cards) {
    if (held.has(c.id)) continue;
    held.add(c.id);
    b.cards.push({ id: c.id, day });
  }
  return writeBinder(b, demo, today > day ? today : day);
}

/** DEMO ONLY: a first visit finds the six packs before today already opened, so the binder has
 *  something in it. A real binder starts empty. */
export function seedDemoBinder(data, today) {
  if (!data.demo) return;
  const b = readBinder(true);
  if (b.cards.length || Object.keys(b.opened).length) return;
  for (let k = 6; k >= 1; k--) {
    const day = addDays(today, -k);
    addPack(day, packFor(data, day, { held: heldIds(true) }), { demo: true, today });
  }
}

export function clearBinder(demo = isDemo()) {
  store.remove(keyOf(demo));
}

/**
 * The binder as pockets, one per kind (a named regular gets its own):
 *   { key, name, regular, species, tier, top, count, cards: [card], isNew }
 * top = the card on the pocket: a first edition if one is held, else the rarest, newest.
 * count = cards held in it. isNew = it got a card from the pack opened on `today`.
 * Held cards whose sighting the site no longer shows are left out. Pockets that got a card
 * most recently come first.
 */
export function pockets(data, today) {
  const map = new Map();
  for (const e of readBinder(data.demo).cards) {             // (one entry per sighting)
    const card = data.cards.get(e.id);
    if (!card || card.generic) continue;
    const key = card.regular ? `regular:${card.regular.id}` : card.species;
    if (!map.has(key)) map.set(key, { key, name: card.name, species: card.species, regular: card.regular, cards: [], last: '' });
    const p = map.get(key);
    p.cards.push(card);
    if (e.day > p.last) p.last = e.day;
  }
  const list = [...map.values()];
  for (const p of list) {
    p.cards.sort((a, b) => (b.firstEdition - a.firstEdition) || (rank(b) - rank(a)) || (b.t - a.t));
    p.top = p.cards[0];
    p.tier = p.top.tier;
    p.count = p.cards.length;
    p.isNew = p.last === today;
  }
  return list.sort((a, b) => (a.last === b.last
    ? rank(b.top) - rank(a.top) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
    : a.last < b.last ? 1 : -1));
}

/* ---- ?dev=1 (qa or demo only): one card of each kind, and the awkward ones -------------------- */
/** A copy of a card with some fields changed. */
function variant(card, tag, patch) {
  return { ...card, ...patch, id: `${card.id}~${tag}`, variantOf: card.id };
}

/** Groups of cards for review: [{ title, note, items: [{ card, side, note }] }]. */
export function showcase(data) {
  const list = [...data.cards.values()];
  const used = new Set();
  const find = (fn) => {
    const c = list.slice().reverse().find((x) => !used.has(x.id) && !x.generic && x.photo && fn(x));
    if (c) used.add(c.id);
    return c;
  };
  const groups = [];
  const tiers = TIER_ORDER.map((t) => find((c) => c.tier === t && !c.firstEdition && !c.regular) || find((c) => c.tier === t)).filter(Boolean);
  const first = find((c) => c.firstEdition && !c.regular && c.tier === 'common') || find((c) => c.firstEdition && !c.regular);
  const regular = find((c) => c.regular && !c.firstEdition);
  groups.push({
    title: 'every kind of card',
    note: 'common, uncommon, rare, legendary and secret, then a first edition and a regular.',
    items: [...tiers, first, regular].filter(Boolean).map((card) => ({ card, side: 'front' })),
  });
  const plain = tiers[0] || regular || first;
  if (!plain) return groups;
  const pool = list.filter((c) => !c.generic && c.photo && !c.regular && !c.firstEdition && c.tier === 'common');
  const any = (i) => pool[(i * 37) % Math.max(1, pool.length)] || plain;
  const base = regular || plain;
  const who = (name) => ({ ...(base.regular || { id: '0', color: null }), name });
  const named = (name) => {
    const sp = data.idx.all.find((s) => s.name === name);
    return sp ? { name: sp.name.toLowerCase(), sci: sp.sci || '', tip: calm(sp.tip || sp.why || ''), shape: sp.shape } : { name: name.toLowerCase() };
  };
  const odd = [
    [variant(base, 'both', { firstEdition: true }), 'a regular who is also a first edition'],
    [variant(base, 'longtag', { regular: who('Captain Featherbottom') }), 'a long name tag'],
    [variant(any(1), 'midnight', { hour: 0, hourLabel: cardHour(0), usualHour: 0, usualLabel: cardHour(0), spot: 'gutter' }), 'midnight on the gutter'],
    [variant(any(3), 'noon', { hour: 12, hourLabel: cardHour(12), usualHour: 12, usualLabel: cardHour(12), spot: 'hook' }), 'noon on the hook'],
    [variant(any(2), 'nousual', { usualHour: null, usualLabel: null }), 'under 5 visits: no usual hour'],
    [variant(any(4), 'busy', { visits: 128, busiest: 128 }), '128 visits'],
    [variant(any(5), 'nophoto', { photo: null, thumb: null }), 'no photo'],
    [variant(any(6), 'nospot', { spot: null }), 'no perch in the data'],
    [variant(any(7), 'long1', named('Northern Rough-winged Swallow')), 'the longest name'],
    [variant(any(8), 'long2', named('Orange-crowned Warbler')), 'the widest word'],
    [variant(any(12), 'longtip', named('Brambling')), 'the longest tip'],
  ];
  groups.push({
    title: 'the awkward ones',
    note: 'tags, hours, a busy week, no photo, no perch and the longest names.',
    items: odd.map(([card, note]) => ({ card, side: 'front', note })),
  });
  groups.push({
    title: 'the backs',
    note: 'number in the set, date and time, perch, visits against the week\'s busiest, the usual hour, the scientific name, the tip.',
    items: [tiers[0], tiers[3] || tiers[2], tiers[4], first, regular, odd[0][0], odd[2][0], odd[4][0], odd[7][0], odd[8][0], odd[10][0]]
      .filter(Boolean).map((card) => ({ card, side: 'back' })),
  });
  return groups;
}
