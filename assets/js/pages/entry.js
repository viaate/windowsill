/**
 * windowsill · the entry page (entry.html?id=<species id>)
 *
 * One visitor to the window, like a page in a game's bestiary:
 *   the name as the page title, its best photo in a frame (pixel by default),
 *   a details panel: scientific name, rarity now, "seen 52×", first and last time,
 *     its rarity in each season, the tip,
 *   a folder of three tabs: visits (the newest 96 visits as slots, two rows a page; a click opens
 *     the photo), hours (the visits by hour as pixel bars) and regulars (only when it has some).
 *     "seen 52×" and the hours count every visit; the tray stops at 96 so a busy year stays quick.
 * Phone: photo, details, folder. From 900px: [photo | details], then the folder across both.
 *
 * Only an id that is a key of log.json's species gets a page. No id, a typo, a species not
 * spotted yet and a secret not found yet all get the same "nothing here yet." panel, and the
 * id is never shown anywhere: a secret's name must not leak before it is found.
 * A data file that is there but did not load (a server error, no connection, a file cut short)
 * gets "this page did not load." with try again instead, as on the regular page: never
 * "nothing here yet." for a bird that has been seen, and never a page with its visits missing.
 *
 * The address bar keeps the view: ?id=<species> &tab=visits|hours|regulars &page=N (the visits
 * page, from 1). Only values that differ from the first view are written.
 */
import {
  mountChrome, loadJSON, speciesIndex, el, fmtDate, fmtTime, fmtRelative, fmtHour, fmtNum,
  kcDateKey, toDate, calm, isRegular, SEASONS, SEASON_META, TIER_ORDER, abundanceToTier,
} from '../core.js';
import {
  panel, rarityLabel, hud, sprite, divider, tabs, slot, slotPager, regularSlot, pixelBars, button,
  emptyState, photoFrame, openPhoto, openSheet, tooltip, infoCard,
} from '../ui.js';

mountChrome({ active: 'entry' });

const main = document.getElementById('main');
const title = main.querySelector('.floating-title');
const TAB_KEYS = ['visits', 'hours', 'regulars'];
// the visits tray holds the newest 96 visits (12 phone pages, 5 at 1280px): a busy cardinal has
// thousands a year, and every slot of every page stays on the page
const VISITS_MAX = 96;
const MONTHS_MAX = 12;   // and it reads at most the newest 12 month files

const asked = readParams();
// what the page shows now; writeURL() copies it to the address bar
const view = { id: asked.id, tab: '', first: '', page: 0 };

try {
  const data = asked.id ? await loadEntry(asked.id) : null;
  if (data) render(data);
  else showNothing();
} catch (err) {
  console.error(err);
  showBroken();
}


/* ---------------------------------------------------------------------------
   The address bar
   --------------------------------------------------------------------------- */

/** ?id, ?tab and ?page, checked once: anything else is ignored (and never shown). */
function readParams() {
  const q = new URLSearchParams(location.search);
  const id = String(q.get('id') ?? '').trim().toLowerCase();
  const page = Number.parseInt(q.get('page') ?? '', 10);
  return {
    id: id.length <= 80 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(id) ? id : '',
    tab: TAB_KEYS.includes(q.get('tab')) ? q.get('tab') : '',
    page: Number.isFinite(page) && page > 1 ? Math.min(page, 9999) - 1 : 0,   // 0-based
  };
}

/** Write the view into the address bar (it keeps ?demo, ?empty and ?qa as they are). */
function writeURL() {
  const url = new URL(location.href);
  url.searchParams.set('id', view.id);
  if (view.tab && view.tab !== view.first) url.searchParams.set('tab', view.tab);
  else url.searchParams.delete('tab');
  if (view.tab === 'visits' && view.page > 0) url.searchParams.set('page', String(view.page + 1));
  else url.searchParams.delete('page');
  if (url.href !== location.href) history.replaceState(history.state, '', url);
}


/* ---------------------------------------------------------------------------
   Data
   --------------------------------------------------------------------------- */

/** Everything the page needs, or null when this id has no page (not in the log). Strict, as on
 *  the regular page: a file not published yet is null, but one that did not load rejects, so the
 *  page says "did not load" (showBroken) instead of "nothing here yet." or a page with its
 *  visits, regulars or tip missing. The strict species.json shares speciesIndex()'s copy
 *  (loadJSON keeps one per file): no second request. */
async function loadEntry(id) {
  const [log, idx] = await Promise.all([
    loadJSON('log.json', { strict: true }), speciesIndex(), loadJSON('species.json', { strict: true }),
  ]);
  const s = spotted(log, id);
  if (!s) return null;   // nothing more about this id is looked up, and nothing is shown
  const [people, index] = await Promise.all([
    loadJSON('individuals.json', { strict: true }), loadJSON('sightings/index.json', { strict: true }),
  ]);
  const visits = await loadVisits(id, s, index);
  return { id, s, idx, sp: idx.get(id), log, people, visits };
}

/** The species' log entry, only when it has really been spotted. */
function spotted(log, id) {
  const all = log?.species;
  if (!all || typeof all !== 'object' || !Object.hasOwn(all, id)) return null;
  const s = all[id];
  if (!s || typeof s !== 'object') return null;
  return Number(s.seen) > 0 || toDate(s.first) || toDate(s.last) ? s : null;
}

/** This species' newest visits (VISITS_MAX at most), newest first, from the month files between
 *  its first and last visit (the newest 12 months at most). The months are read newest first,
 *  two files at a time, and the reading stops once the tray is full: a busy bird needs only this
 *  month's file, a rare one reads further back. A month file that is missing is skipped; one
 *  that is there but did not load rejects (strict), so visits never quietly go missing. */
async function loadVisits(id, s, index) {
  const ends = [s.first, s.last].map((t) => (toDate(t) ? kcDateKey(t).slice(0, 7) : null));
  const from = ends[0] && ends[1] ? (ends[0] < ends[1] ? ends[0] : ends[1]) : ends[0] ?? '0000-00';
  const to = ends[0] && ends[1] ? (ends[0] < ends[1] ? ends[1] : ends[0]) : ends[1] ?? '9999-99';
  const months = [...new Set((Array.isArray(index?.months) ? index.months : [])
    .map((m) => (typeof m === 'string' ? m : m?.month))
    .filter((m) => typeof m === 'string' && /^\d{4}-\d{2}$/.test(m) && m >= from && m <= to))]
    .sort().reverse().slice(0, MONTHS_MAX);
  const list = [];
  const ids = new Set();   // a visit listed twice shows once
  for (let i = 0; i < months.length && list.length < VISITS_MAX; i += 2) {
    const files = await Promise.all(months.slice(i, i + 2).map((m) => loadJSON(`sightings/${m}.json`, { strict: true })));
    for (const v of files.flatMap((f) => (Array.isArray(f?.sightings) ? f.sightings : []))) {
      if (!v || v.species !== id || v.label === 'person' || !toDate(v.ts)) continue;
      const key = String(v.id ?? v.ts);
      if (ids.has(key)) continue;
      ids.add(key);
      list.push(v);
    }
  }
  return list.sort((a, b) => toDate(b.ts) - toDate(a.ts)).slice(0, VISITS_MAX);
}

/** A tip as the page may say it: calm (lowercase, "!" as "."), one space after each sentence;
 *  '' if there is none. No regex lookbehind here: Safari before 16.4 cannot read one, and a
 *  single one stops the whole page (a bare "entry" title). */
function tipText(text) {
  const kept = (typeof text === 'string' ? text.trim() : '').replace(/([.!?])\s+/g, '$1 ');
  return kept ? calm(kept) : '';
}

/** A picture path from the data, or null. */
function pic(p) {
  return typeof p === 'string' && p.trim() ? p.trim() : null;
}


/* ---------------------------------------------------------------------------
   The page
   --------------------------------------------------------------------------- */

function render({ id, s, idx, sp, log, people, visits }) {
  const name = idx.label(id);
  const shape = sp.shape || 'songbird';
  const photo = bestPhoto(s.best, name, shape, spareOf(visits, s.best));
  const details = detailsPanel(id, s, sp, idx);
  const folder = visitorFolder({ id, s, name, shape, idx, log, people, visits });

  // phone: photo, details, folder. From 900px: [photo | details], then the folder across both
  // columns, so nothing is left empty under the photo and the visits tray gets the full width
  folder?.classList.add('span-all');
  const page = el('div', { class: 'cols is-side-main' }, photo, details, folder);

  title.textContent = name;
  title.dataset.ol = name;   // the outline is drawn from data-ol
  document.title = `${name} · windowsill`;
  main.append(page);
  writeURL();
}

/** The best photo, 4:3 in a frame, its date on the plaque. If the photo has gone missing on the
 *  server, the kit tries the thumb. With no best photo, or both its files gone, the newest visit
 *  that has a picture (`spare`) stands in, with its own date on the plaque; only when nothing
 *  loads does the silhouette show (and the kit hides the plaque). Its alt is the name alone: a
 *  click opens the clear photo in a sheet titled with it. */
function bestPhoto(best, name, shape, spare) {
  const own = [...new Set([pic(best?.photo), pic(best?.thumb)].filter(Boolean))];
  const plaque = (ts) => (toDate(ts) ? fmtDate(ts, { weekday: false }) : null);
  const first = own.length ? { tries: own, ts: best?.ts } : spare;
  const frame = photoFrame({
    src: first?.tries[0] ?? null, fallback: first?.tries.slice(1) ?? [], alt: name,
    caption: first ? plaque(first.ts) : null, ratio: '4 / 3', shape, eager: true, cls: 'entry-photo',
  });
  if (own.length && spare) {
    // the kit marks the box .is-missing once the best photo and its thumb have both failed: then
    // the newest visit's picture takes their place, and the plaque its date
    const box = frame.querySelector('.pixel-photo');
    const watch = new MutationObserver(() => {
      if (!box.classList.contains('is-missing')) return;
      watch.disconnect();
      frame.setSrc(spare.tries[0], { fallback: spare.tries.slice(1), caption: plaque(spare.ts) });
    });
    watch.observe(box, { attributes: true, attributeFilter: ['class'] });
  }
  return frame;
}

/** The newest visit with a picture that is not one of the best photo's own files, as
 *  { tries: [photo, thumb], ts }, or null. */
function spareOf(visits, best) {
  const own = new Set([pic(best?.photo), pic(best?.thumb)].filter(Boolean));
  for (const v of visits) {
    const tries = [...new Set([pic(v.photo), pic(v.thumb)].filter((p) => p && !own.has(p)))];
    if (tries.length) return { tries, ts: v.ts };
  }
  return null;
}

function detailsPanel(id, s, sp, idx) {
  const generic = sp.generic === true;
  // a found secret: a secret candidate, or a species with a visit nobody expected then (log.json's
  // `secret`). tier_now is only this season's rarity: a summer bird looked up in december is
  // "not expected" now, not a secret
  const secret = !generic && (s.secret === true || sp.secret_candidate === true);
  // the seasons rows: listed species only, and not for a secret (its rarity is "secret")
  const seasons = !generic && !secret && !sp.missing && !!sp.abundance;
  const tier = generic ? null
    : secret ? 'secret'
    : TIER_ORDER.includes(s.tier_now) ? s.tier_now   // its rarity this season
    : idx.tierFor(id);
  const seen = Math.round(Number(s.seen) || 0);
  const when = clockLine(() => whenLine(s));
  const tip = generic ? '' : tipText(sp.tip ?? sp.why);

  // now (rarity, how often, when), then the knot, then the year (its seasons) and the tip
  return panel({ label: 'details', tag: secret ? { text: 'secret!', tier: 'secret' } : null },
    el('div', { class: 'stack' },
      generic ? el('p', { class: 'muted' }, 'not named yet.')
        : sp.sci ? el('p', { class: 'muted' }, String(sp.sci)) : null,
      tier || seen > 0 ? el('div', { class: 'row entry-facts' },
        // a species that is no secret but out of its season now says so in the words of its seasons rows
        tier ? (tier === 'secret' && !secret ? rarityLabel('secret', { label: 'not expected' }) : rarityLabel(tier)) : null,
        seen > 0 ? hud(`seen ${fmtNum(seen)}×`, { icon: null }) : null) : null,
      when,
      seasons || tip ? divider() : null,
      seasons ? seasonRows(sp, tier) : null,
      tip ? el('p', {}, tip) : null));
}

/** "first nov 11 · last yesterday"; one visit: "spotted dec 3 · 12:25 am". A date from another
 *  year carries its year ("last dec 2, 2026"), but `first` drops it when last's words show that
 *  same year: "first nov 11 · last dec 2, 2026". In early january last's words have no year
 *  ("last 3 days ago"): then first keeps its own ("first jan 18, 2026"). */
function whenLine(s) {
  const first = toDate(s.first);
  const last = toDate(s.last);
  const day = (d) => fmtDate(d, { weekday: false });
  if (first && last && (Number(s.seen) === 1 || first.getTime() === last.getTime())) {
    return oneLine(`spotted ${day(last)}`, fmtTime(last));
  }
  const lastWords = last ? fmtRelative(last) : '';
  const year = (d) => kcDateKey(d).slice(0, 4);
  const sameYear = first && last && year(first) === year(last) && lastWords.includes(year(last));
  return oneLine(
    first && `first ${fmtDate(first, { weekday: false, year: sameYear ? false : 'auto' })}`,
    last && `last ${lastWords}`);
}

/** words() as a <p> that keeps up with the clock while the page stays open ("last 5 min ago",
 *  "last yesterday" and a date's year all depend on today): worked out again once a minute,
 *  when the tab comes back, on a back-forward-cache return and when the Kansas City day turns
 *  over (the kit's 'ws:daychange'). Only its words change. null when there are no words. */
function clockLine(words) {
  const first = words();
  if (!first) return null;
  const line = el('p', {}, first);
  const redo = () => {
    const w = words();
    if (w && w !== line.textContent) line.textContent = w;
  };
  setInterval(redo, 60e3);
  document.addEventListener('ws:daychange', redo);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') redo();
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) redo();
  });
  return line;
}

/** Parts joined with " · ", each kept whole (its spaces made no-break spaces, the dot tied to
 *  the part before it), so a narrow screen breaks the line only after a dot:
 *  "first nov 11 ·" / "last dec 2, 2026", never "last dec" / "2, 2026" or "10:09" / "am". */
function oneLine(...parts) {
  return parts.filter(Boolean).map((p) => p.replace(/ /g, '\u00a0')).join('\u00a0· ');
}

/** One row per rarity the species has across the year: the rarity label, then its seasons as
 *  sprites. The seasons it is not expected in share the last row. A species with the same
 *  rarity all year, the one the panel just said (most feeder birds), gets one row "all year"
 *  and its four seasons instead of that rarity label a second time. */
function seasonRows(sp, tier) {
  const byTier = new Map();
  for (const season of SEASONS) {
    const t = abundanceToTier(sp.abundance?.[season]);   // absent (or unknown): 'secret'
    if (!byTier.has(t)) byTier.set(t, []);
    byTier.get(t).push(season);
  }
  const art = (seasons) => seasons.map((season) => {
    const icon = sprite(SEASON_META[season].icon, { label: season });
    icon.title = season;
    return icon;
  });
  const rows = byTier.size === 1 && byTier.has(tier)
    ? [el('dt', { class: 't2' }, 'all year'), el('dd', {}, art(SEASONS))]
    : TIER_ORDER.filter((t) => byTier.has(t)).map((t) => [
      el('dt', {}, t === 'secret' ? rarityLabel('secret', { label: 'not expected' }) : rarityLabel(t)),
      el('dd', {}, art(byTier.get(t))),
    ]);
  return el('dl', { class: 'pairs', 'aria-label': 'rarity by season' }, rows);
}

/** The folder: [visits | hours | regulars], each tab a tray. A tab with nothing in it is left out. */
function visitorFolder({ id, s, name, shape, idx, log, people, visits }) {
  const hours = Array.from({ length: 24 }, (_, h) => Math.max(0, Number(s.hours?.[h]) || 0));
  const regulars = regularsOf(id, s, people);
  const keys = [visits.length && 'visits', hours.some((n) => n > 0) && 'hours', regulars.length && 'regulars']
    .filter(Boolean);
  if (!keys.length) return null;

  view.first = keys[0];
  view.tab = keys.includes(asked.tab) ? asked.tab : view.first;
  view.page = view.tab === 'visits' ? asked.page : 0;

  let visitPages = null;
  const trays = {};
  if (visits.length) {
    // a visit on the same day as the one before it is named by its time, so a busy day reads
    // "nov 27, 8:24 am, 7:02 am" instead of "nov 27" three times (newest first)
    const cells = visits.map((v, i) => visitSlot(v, name, shape, i > 0 && kcDateKey(v.ts) === kcDateKey(visits[i - 1].ts)));
    visitPages = slotPager(cells, {
      rows: 2, label: 'visit pages', gridLabel: 'visits, newest first', start: view.page, cls: 'entry-visits',
      onChange: (i) => {   // a page turn, or the tray re-split for a new width
        view.page = i;
        if (view.tab === 'visits') writeURL();
      },
    });
    trays.visits = el('div', { class: 'tray' }, visitPages);
  }
  if (keys.includes('hours')) trays.hours = hoursTray(hours);
  if (regulars.length) {
    trays.regulars = el('div', { class: 'tray' }, slotPager(regulars.map((r) => regularSlot(r, { idx, log })), {
      rows: 2, named: true, label: 'regular pages', gridLabel: `${name} regulars`,
    }));
  }

  const show = (key) => {
    for (const k of keys) trays[k].hidden = k !== key;
  };
  const folder = tabs(keys.map((key) => ({ key, label: key })), {
    selected: view.tab,
    label: 'entry sections',
    onChange: (key) => {   // a new tab starts on its first page
      view.tab = key;
      view.page = 0;
      show(key);
      visitPages?.goTo(0, { quiet: true });
      writeURL();
    },
  });
  // every tray stays in the frame and the others are hidden, so a tray that comes back keeps
  // re-splitting its pages when the window changes size
  folder.querySelector('[role="tabpanel"]').append(...keys.map((k) => trays[k]));
  show(view.tab);
  return folder;
}

/** One visit as a slot: its photo as a sprite, the day under it (the time when the visit before
 *  it was on the same day); a click opens the photo clear in a sheet titled with the day and
 *  time. A visit with no picture kept still answers: the same dated sheet saying "no photo",
 *  and on a wide screen a tooltip that says it all before the click. The name under the slot
 *  never has the year (it would wrap to two lines); the label and the sheet title keep it. */
function visitSlot(v, name, shape, sameDay) {
  const day = fmtDate(v.ts, { weekday: false });                    // "nov 30", "nov 30, 2026" in 2027
  const dayName = fmtDate(v.ts, { weekday: false, year: false });   // "nov 30" under the slot
  const time = fmtTime(v.ts);
  const when = `${day}, ${time}`;
  const heading = oneLine(day, time);   // "nov 30 · 8:14 am"
  const photo = pic(v.photo);
  const thumb = pic(v.thumb);
  const cell = slot({
    name: sameDay ? time : dayName,
    label: photo || thumb ? when : `${when}, no photo`,
    thumb: thumb ?? photo ?? undefined, seen: true, shape,
    onClick: photo || thumb
      ? () => openPhoto(photo ?? thumb, { alt: `${name}, ${when}`, title: heading, shape, fallback: thumb, opener: btn })
      : () => openSheet(infoCard({ meta: 'no photo' }), { title: heading, opener: btn }),
  });
  const btn = cell.querySelector('.slot');
  btn.setAttribute('aria-haspopup', 'dialog');
  if (!photo && !thumb) tooltip(btn, () => infoCard({ meta: `${day} · ${time} · no photo` }), { sheet: false });
  if (sameDay) {
    // the first slot of a page names its day all the same (entry.css shows one of the two
    // names): a page that starts in the middle of a busy day never starts with a bare time
    cell.querySelector('.slot-name')?.classList.add('entry-time');
    cell.append(el('span', { class: 'slot-name entry-day', 'aria-hidden': 'true' },
      dayName.split(' ').map((w, i) => [i ? ' ' : null, el('span', { class: 'w' }, w)])));
  }
  return cell;
}

/** The 24 hours as pixel bars; from 5 visits on, the busiest hour in words too. */
function hoursTray(hours) {
  const total = hours.reduce((a, b) => a + b, 0);
  const peak = hours.indexOf(Math.max(...hours));   // the bar pixelBars() draws in the peak colour
  return el('div', { class: 'tray' },
    el('div', { class: 'row' },
      pixelBars(hours, { label: 'visits by hour' }),
      total >= 5 ? el('p', {}, `busiest around ${fmtHour(peak)}.`) : null));
}

/** The named regulars of this species, the latest visit first. Only regulars the site can show
 *  (isRegular: a whole-number id and a name), so a slot never links to a regular page that
 *  cannot open. */
function regularsOf(id, s, people) {
  const ids = new Set((Array.isArray(s.individuals) ? s.individuals : []).map(String));
  return (Array.isArray(people?.individuals) ? people.individuals : [])
    .filter((r) => isRegular(r) && (ids.has(String(r.id)) || r.species === id))
    .sort((a, b) => (toDate(b.last)?.getTime() ?? 0) - (toDate(a.last)?.getTime() ?? 0));
}


/* ---------------------------------------------------------------------------
   Nothing to show
   --------------------------------------------------------------------------- */

/** No id, an id that is not in the log, ?empty=1: one panel, the same every time. */
function showNothing() {
  main.append(panel({}, emptyState('nothing here yet.', {
    picture: 'sleepy-bird',
    action: button('open the logbook', { href: 'logbook.html', kind: 'secondary' }),
  })));
}

/** Something went wrong while building the page. */
function showBroken() {
  for (const n of [...main.children]) if (!n.matches('.title-row, noscript')) n.remove();
  title.textContent = 'entry';
  title.dataset.ol = 'entry';
  document.title = 'entry · windowsill';
  main.append(panel({}, emptyState('this page did not load. try again soon.', {
    picture: 'sleepy-bird',
    action: button('try again', { kind: 'secondary', onClick: () => location.reload() }),
  })));
}
