/**
 * windowsill · pages/regular.js  (regular.html?id=<n>)
 * One regular, a visitor known by name, like a game's character sheet:
 *   - its cover photo in a photo frame (pixel by default), the day it was taken on the plaque
 *     when that day is known
 *   - a details panel: its name tag on the corner, its species (a link to the entry), "23 visits",
 *     "first nov 11 · last yesterday", the owner's notes, and a visit calendar: every day of a
 *     month as a pixel square (green = it came that day, teal with the cursor = it came today,
 *     hollow = no visit), a month a page, opening on the newest
 *   - a folder [visits | hours]: every visit in the newest 12 month files as slots (a tap opens
 *     the photo, or says "no photo"), and its visits by hour as pixel bars
 * From 900px: the photo and the details side by side, the folder under both at full width (so
 * the visits tray gets every column, as species trays do).
 * A page left open keeps up: the "first · last" line follows the clock, and when the Kansas City
 * day turns over or the tab comes back after a while, the files are read again and a block whose
 * words changed is drawn again, as a fresh load would draw it (refresh()).
 * URL: ?id=<digits> (must be in individuals.json), ?tab=visits|hours, ?page=N (the visits pager).
 * An unknown id, ?empty=1 or no individuals.json: "nothing here yet." and "all regulars".
 * A file that is there but did not load (no connection, a server error): "this page did not load."
 * Plan: docs/pages/PLAN.md §5 · parts: docs/ui-kit.md
 */
import {
  mountChrome, loadJSON, speciesIndex, el, toDate, kcDateKey, todayKC, fmtDate, fmtTime, fmtRelative,
  fmtHour, fmtNum, isRegular, shownSpecies, speciesShape, pixelSize,
} from '../core.js';
import {
  panel, photoFrame, nameTag, button, hud, pager, pips, tabs, slotPager, slot, openPhoto, openSheet,
  infoCard, pixelBars, emptyState, divider, fitTitle, byKeys, hasRing,
} from '../ui.js';

mountChrome({ active: 'regular' });

const main = document.getElementById('main');
const h1 = main.querySelector('h1.floating-title');

/* URL state, read once: ?id (digits only), ?tab (visits | hours), ?page (1-based, visits only).
   Anything else is ignored; writeURL() writes back only the clean, non-default values. */
const params = new URLSearchParams(location.search);
const ID = /^\d{1,15}$/.test(params.get('id') ?? '') ? String(Number(params.get('id'))) : null;

/* What the visitor has open, kept when a block is drawn again on a page left open: the folder's
   tab and the visits page (from the URL at first), and the calendar's month when it is not the
   newest (null: the newest, where a fresh page opens). */
const want = {
  tab: ['visits', 'hours'].includes(params.get('tab')) ? params.get('tab') : null,
  page: /^\d{1,4}$/.test(params.get('page') ?? '') ? Math.max(0, Number(params.get('page')) - 1) : 0,
  month: null,
};

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTHS_MAX = 12;   // the visits and the calendar read at most the newest 12 month files

const plural = (n, word) => `${fmtNum(n)} ${word}${n === 1 ? '' : 's'}`;
/** A picture path from the data, or null. */
const pic = (p) => (typeof p === 'string' && p.trim() ? p.trim() : null);

/* months as 'YYYY-MM' keys (Kansas City calendar) */
const monthOf = (x) => kcDateKey(x).slice(0, 7);   // '' for a missing or bad date
function nextMonth(key) {
  const [y, m] = key.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}
function monthRange(from, to) {
  const out = [];
  for (let k = from; k <= to && out.length < 1200; k = nextMonth(k)) out.push(k);
  return out;
}
function daysIn(key) {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** One page of the visit calendar: "dec 2026 · 12 days" over one pip per day of the whole month
 *  (the kit's calendar, as on the styleguide): done (green) = it came that day, now (teal, with
 *  the cursor under it) = it came today, todo (hollow) = no visit. Only visit days are filled, so
 *  the filled squares always match the count. older: the newest 12 months are shown, so the first
 *  page says older ones aren't. */
function monthPage(key, visitDays, today, { older = false } = {}) {
  const [y, m] = key.split('-').map(Number);
  const name = `${MONTHS[m - 1]} ${y}`;
  const states = [];
  for (let d = 1; d <= daysIn(key); d++) {
    const day = `${key}-${String(d).padStart(2, '0')}`;
    states.push(visitDays.has(day) ? (day === today ? 'now' : 'done') : 'todo');
  }
  const n = states.filter((s) => s === 'done' || s === 'now').length;
  return el('div', { class: 'stack is-tight' },
    el('p', { class: 't1' }, `${name} · ${n ? plural(n, 'day') : 'no visits'}`),
    pips(states, { big: true, label: `visits in ${name}: ${n ? plural(n, 'day') : 'none'}` }),
    older ? el('p', { class: 'muted' }, "older months aren't shown.") : null);
}

/** A month's days stay on one line where they fit. Where they don't (a phone under 350px, the
 *  details column at 900-910px) they split into two even lines (16 + 15), never 30 + 1.
 *  Checked again when the calendar's width or the art pixel changes. cal: the calendar's pager.
 *  Returns stop(): for a calendar that is drawn again (the old one stops listening). */
function evenLines(cal) {
  const fit = () => {
    const room = cal.getBoundingClientRect().width;
    const px = pixelSize();
    for (const row of cal.querySelectorAll('.pips')) {
      const n = row.childElementCount;
      const oneLine = (5 * n - 1) * px;   // 4 ap days, 1 ap apart
      row.style.maxWidth = oneLine > room - 0.5 ? `calc(${5 * Math.ceil(n / 2)} * var(--px))` : '';
    }
  };
  fit();
  // a later width change (the scrollbar, a resize): next frame, so the observer never loops
  const ro = 'ResizeObserver' in window ? new ResizeObserver(() => requestAnimationFrame(fit)) : null;
  if (ro) ro.observe(cal);
  else window.addEventListener('resize', fit);
  document.addEventListener('ws:pixelgrid', fit);
  return () => {
    ro?.disconnect();
    window.removeEventListener('resize', fit);
    document.removeEventListener('ws:pixelgrid', fit);
  };
}

/** "first nov 11 · last yesterday"; first and last on the same day: "seen 10 hr ago". A date from
 *  another year carries its year ("first dec 3, 2025"), but `first` drops it when last's words
 *  show that same year, as on the entry page: "first apr 7 · last dec 26, 2026". In early
 *  january last's words have no year ("last 3 days ago"): then first keeps its own. */
function whenLine(r) {
  const first = toDate(r.first);
  const last = toDate(r.last);
  if (first && last && kcDateKey(first) === kcDateKey(last)) return oneLine(`seen ${fmtRelative(last)}`);
  const lastWords = last ? fmtRelative(last) : '';
  const year = (d) => kcDateKey(d).slice(0, 4);
  const sameYear = first && last && year(first) === year(last) && lastWords.includes(year(last));
  return oneLine(
    first && `first ${fmtDate(first, { weekday: false, year: sameYear ? false : 'auto' })}`,
    last && `last ${lastWords}`);
}

/** Parts joined with " · ", each kept whole (its spaces made no-break spaces, the dot tied to
 *  the part before it), so a narrow screen breaks the line only after a dot, as on the entry
 *  page: "first dec 3, 2025 ·" / "last yesterday", never "last 6" / "days ago" or "last dec" /
 *  "23, 2026". */
function oneLine(...parts) {
  return parts.filter(Boolean).map((p) => p.replace(/ /g, '\u00a0')).join('\u00a0· ');
}

/** The species' log entry, only when it really has an entry page (the entry page's own test). */
function entryOf(log, id) {
  const all = log?.species;
  if (!id || !all || typeof all !== 'object' || !Object.hasOwn(all, id)) return null;
  const s = all[id];
  if (!s || typeof s !== 'object') return null;
  return Number(s.seen) > 0 || toDate(s.first) || toDate(s.last) ? s : null;
}

/** The address bar: ?id, then ?tab only when it is not the first tab and ?page (1-based) only
 *  after page 1 of the visits. page: 0-based. */
function writeURL(tab, page) {
  const url = new URL(location.href);
  url.searchParams.set('id', ID);
  if (tab) url.searchParams.set('tab', tab);
  else url.searchParams.delete('tab');
  if (page > 0) url.searchParams.set('page', String(page + 1));
  else url.searchParams.delete('page');
  history.replaceState(null, '', url);
}

/* ----------------------------------------------------------------------
   the files
   ---------------------------------------------------------------------- */

/** What the page shows, from the files; null when there is no such regular (no id, an unknown
 *  id, ?empty=1, no individuals.json). Strict, as the logbook: a file not published yet is null,
 *  but one that did not load rejects, so the page says "did not load" instead of looking wiped
 *  (no visits, no calendar). The strict species.json shares speciesIndex()'s copy (loadJSON
 *  keeps one per file): no second request. fresh: ask the server again (a page left open). */
async function load(fresh = false) {
  const opts = { strict: true, fresh };
  const [people, idx, log, index] = await Promise.all([
    loadJSON('individuals.json', opts), speciesIndex(), loadJSON('log.json', opts),
    loadJSON('sightings/index.json', opts), loadJSON('species.json', { strict: true }),
  ]);
  const r = ID && (Array.isArray(people?.individuals) ? people.individuals : [])
    .find((x) => isRegular(x) && String(Number(x.id)) === ID);
  if (!r) return null;

  /* its visits: the month files from its first visit to its last (the newest 12 at most) */
  let from = monthOf(r.first);
  let to = monthOf(r.last);
  if (from && to && from > to) [from, to] = [to, from];
  const inRange = [...new Set((Array.isArray(index?.months) ? index.months : [])
    .map((m) => (typeof m === 'string' ? m : m?.month))
    .filter((m) => typeof m === 'string' && /^\d{4}-\d{2}$/.test(m) && (!from || m >= from) && (!to || m <= to)))]
    .sort().reverse();
  const months = inRange.slice(0, MONTHS_MAX);
  const olderFiles = inRange.length > months.length;   // older visits exist but are not read
  const files = await Promise.all(months.map((m) => loadJSON(`sightings/${m}.json`, opts)));
  const once = new Set();
  const visits = files.flatMap((f) => (Array.isArray(f?.sightings) ? f.sightings : []))
    .filter((s) => s && s.individual != null && String(Number(s.individual)) === ID
      && s.label !== 'person' && toDate(s.ts))
    .filter((s) => {
      const key = String(s.id ?? s.ts);
      if (once.has(key)) return false;
      once.add(key);
      return true;
    })
    .sort((a, b) => toDate(b.ts) - toDate(a.ts));
  return { r, idx, log, from, to, months, files, olderFiles, visits };
}

/* ----------------------------------------------------------------------
   the blocks
   ---------------------------------------------------------------------- */

/** The visit calendar: every month from the first visit's to the last's (the newest 12). A month
 *  missing from the index had no visitors at all; a month whose file did not load is left out.
 *  No visit found in the files (none kept, or none loaded): null, never a row of empty months.
 *  key: what its pages show (a new visit, or today's square moving on, changes it). make(): the
 *  pager, on the month the visitor left it on, else the newest. */
function calendarOf({ visits, months, files, from, to }, today) {
  const visitDays = new Set(visits.map((s) => kcDateKey(s.ts)).filter(Boolean));
  if (!visitDays.size) return null;
  const failed = new Set(months.filter((m, i) => !files[i]));
  const seen = [...visitDays].map((d) => d.slice(0, 7)).sort();
  const lo = from || seen[0];
  const hi = to || seen[seen.length - 1];
  let range = lo <= hi ? monthRange(lo, hi) : [];
  if (!range.length) range = [...new Set(seen)];
  const olderMonths = range.length > MONTHS_MAX;
  range = range.slice(-MONTHS_MAX).filter((m) => !failed.has(m));
  if (!range.length) return null;
  return {
    key: JSON.stringify([range, olderMonths, [...visitDays].sort(), visitDays.has(today) ? today : '']),
    make() {
      const pages = range.map((m, i) => monthPage(m, visitDays, today, { older: olderMonths && i === 0 }));
      const at = want.month && range.includes(want.month) ? range.indexOf(want.month) : pages.length - 1;
      return pager(pages, {
        label: 'visit calendar', item: 'month', start: at, cls: 'regular-cal',
        onChange: (i) => { want.month = i < pages.length - 1 ? range[i] : null; },
      });
    },
  };
}

/** One visit as a slot: its photo as a sprite, its day under it (its time when the visit before
 *  it was on the same day; the first slot of a page shows the day all the same: regular.css
 *  picks one of the two names). The name under the slot never has the year, as on the entry
 *  page (it would take two lines); the label and the sheet's title keep it. Every visit opens a
 *  sheet titled "nov 30 · 4:37 pm": its photo, full size and clear (a photo gone from the server
 *  shows its thumb instead), or with no photo kept, "no photo". */
function visitSlot(s, sameDay, { name, shape }) {
  const day = fmtDate(s.ts, { weekday: false });                    // "nov 30", "nov 30, 2026" in 2027
  const dayName = fmtDate(s.ts, { weekday: false, year: false });   // "nov 30" under the slot
  const time = fmtTime(s.ts);
  const heading = oneLine(day, time);
  const photo = pic(s.photo);
  const thumb = pic(s.thumb);
  const cell = slot({
    name: sameDay ? time : dayName,
    thumb: thumb ?? photo ?? undefined,
    seen: true,
    shape,
    label: photo || thumb ? `${day}, ${time}` : `${day}, ${time}, no photo`,
    onClick: photo || thumb
      ? (e) => openPhoto(photo ?? thumb, { alt: `${name}, ${day}, ${time}`, title: heading, shape, fallback: thumb, opener: e.currentTarget })
      : (e) => openSheet(infoCard({ meta: 'no photo' }), { title: heading, opener: e.currentTarget }),
  });
  cell.querySelector('.slot')?.setAttribute('aria-haspopup', 'dialog');
  // which visit it is: the focus finds it again when the folder is drawn again (whatIs())
  const visit = String(s.id ?? s.ts ?? '');
  if (visit) cell.querySelector('.slot')?.setAttribute('data-visit', visit);
  // it may open a page: then it shows its day, not its time (regular.css picks one)
  if (sameDay) {
    cell.querySelector('.slot-name')?.before(el('span', { class: 'slot-name regular-day', 'aria-hidden': 'true' },
      dayName.split(' ').map((w, i) => [i ? ' ' : null, el('span', { class: 'w' }, w)])));
  }
  return cell;
}

/** The folder: visits (slots, a tap opens the photo) and hours (pixel bars). An empty one is left
 *  out; no folder when both are. It opens on the tab and visits page in `want`. remember(): puts
 *  the open tab and page in `want` and the address bar. */
function makeFolder({ visits, hours, olderFiles, name, shape }) {
  const total = hours.reduce((a, b) => a + b, 0);
  const tabKeys = [visits.length && 'visits', total > 0 && 'hours'].filter(Boolean);
  let open = tabKeys.includes(want.tab) ? want.tab : (tabKeys[0] ?? null);
  let visitsPager = null;
  const remember = () => {
    const p = open === 'visits' && visitsPager ? visitsPager.page() : 0;
    want.tab = open;
    want.page = p;
    writeURL(open && open !== tabKeys[0] ? open : null, p);
  };
  if (!tabKeys.length) return { folder: null, visitsPager, remember };

  const views = {};
  if (visits.length) {
    visitsPager = slotPager(visits.map((s, i) => visitSlot(s, i > 0 && kcDateKey(visits[i - 1].ts) === kcDateKey(s.ts), { name, shape })), {
      rows: 2,
      cls: 'regular-visits',
      label: 'visit pages',
      gridLabel: 'visits, newest first',
      start: open === 'visits' ? want.page : 0,
      onChange: remember,
    });
    // the tray lists the newest 12 month files: say so when there are older ones
    views.visits = olderFiles
      ? el('div', { class: 'stack' }, visitsPager, el('p', {}, "older visits aren't listed."))
      : visitsPager;
  }
  if (total > 0) {
    const peak = hours.indexOf(Math.max(...hours));
    // as on the entry page: the busiest hour beside the bars where there is room, under them on a phone
    views.hours = el('div', { class: 'row' },
      pixelBars(hours, { label: 'visits by hour' }),
      total >= 5 ? el('p', {}, `busiest around ${fmtHour(peak)}.`) : null);
  }

  const show = (key) => {
    for (const [k, view] of Object.entries(views)) view.hidden = k !== key;
  };
  show(open);
  const folder = tabs(tabKeys.map((k) => ({ key: k, label: k })), {
    selected: open,
    label: 'visits and hours',
    onChange: (key) => {
      open = key;
      show(key);
      visitsPager?.goTo(0, { quiet: true });   // a new tab starts the visits on page 1
      remember();
    },
  });
  folder.querySelector('[role="tabpanel"]').append(el('div', { class: 'tray' }, Object.values(views)));
  return { folder, visitsPager, remember };
}

/* ----------------------------------------------------------------------
   the page
   ---------------------------------------------------------------------- */

let page = null;   // what shows: { key: 'nothing' | 'broken' }, or a regular's blocks (draw())

/* the controls in a block, in order. When a block is drawn again the focus stays on the same one,
   found by what it is (whatIs()), by its place only when nothing matches: a new visit puts one
   more slot in front of the others, so the same place is another control */
const controls = (n) => (n ? [...n.querySelectorAll('a[href], button, [tabindex]')] : []);

/** What a control is: a visit's slot by its visit, a tab by its key, a link by where it goes, an
 *  arrow by its name and its pager's ("visit pages next page"). null: nothing to tell it by. */
function whatIs(c) {
  if (c.dataset.visit) return `visit ${c.dataset.visit}`;
  if (c.dataset.key) return `key ${c.dataset.key}`;
  if (c.hasAttribute('href')) return `href ${c.getAttribute('href')}`;
  if (c.getAttribute('role') === 'tabpanel') return 'tabpanel';
  const label = c.getAttribute('aria-label');
  return label ? `${c.parentElement?.closest('[aria-label]')?.getAttribute('aria-label') ?? ''} ${label}` : null;
}

/** The control the visitor is on in a block: what it is, its place and whether it has a ring
 *  (hasRing()); null when not in it. */
function focusIn(n) {
  const a = document.activeElement;
  return a && a !== n && n?.contains(a)
    ? { what: whatIs(a), at: controls(n).indexOf(a), ring: hasRing(a) }
    : null;
}

/** Focus it again in the new block: the same control, else the one in its place. Only the keys'
 *  focus with a ring (byKeys()) follows the same control to another page (a pager turns to it);
 *  after a mouse, pen or touch press, or with no ring, the pages stay as they are and it takes
 *  what is in its place on the page showing. */
function focusAgain(n, f) {
  if (!n || !f) return;
  const list = controls(n);
  const showing = (c) => !!c?.getClientRects().length;
  const same = f.what ? list.filter((c) => whatIs(c) === f.what) : [];
  const keys = f.ring && byKeys();
  const hit = same.find(showing)
    ?? (keys ? same[0] ?? list[f.at] : [list[f.at]].find(showing) ?? list.find(showing));
  if (!hit) return;
  // the keyboard's: turn each pager around it to the page it is on (a control on a hidden page
  // can't take the focus)
  for (let p = hit.closest('.pager'); keys && p && !showing(hit); p = p.parentElement?.closest('.pager')) {
    const pages = [...p.children].filter((c) => !c.matches('.pager-bar, .slot-pager-probe'));
    const i = pages.findIndex((c) => c.contains(hit));
    if (i >= 0 && pages[i].hidden) p.goTo(i);
  }
  hit.focus({ preventScroll: true });
}

/** One regular, in three blocks: [photo | details], then the folder under both. The first time
 *  it builds them all. On a page left open (refresh()) a block is drawn again only when what it
 *  shows changed (a new visit, today's square, a date that gets its year), in its place, with the
 *  focus and the scroll where they were; the "first · last" line just gets its new words. */
function draw(d) {
  const { r, idx, log, visits } = d;
  const name = r.name.trim();
  const named = shownSpecies(r.species, idx, log);   // null for a secret not found yet
  const shape = speciesShape(r.species, idx, !!named);
  const today = todayKC();
  const was = page?.key === 'regular' ? page : null;

  /* the cover: its photo (the thumb stands in when the photo is gone), else the newest visit's.
     The plaque gives the day it was taken, when a loaded visit has that picture; else no plaque. */
  const coverTries = [pic(r.cover?.photo), pic(r.cover?.thumb)].filter(Boolean);
  const tries = coverTries.length ? coverTries : [pic(visits[0]?.photo), pic(visits[0]?.thumb)].filter(Boolean);
  const coverVisit = tries.length ? visits.find((s) => [pic(s.photo), pic(s.thumb)].some((p) => p && tries.includes(p))) : null;
  const alt = named ? `${name}, the ${named}` : name;
  const caption = coverVisit ? fmtDate(coverVisit.ts, { weekday: false }) : null;
  const coverKey = JSON.stringify([tries, alt, shape]);
  const photo = was?.coverKey === coverKey ? was.photo : photoFrame({
    src: tries[0] ?? null,
    fallback: tries.slice(1),
    alt,
    caption,
    ratio: '4 / 3',
    shape,
    eager: true,
  });
  if (photo === was?.photo) photo.setCaption(caption);   // the same picture: its plaque may get its year

  /* the details panel: who it is above the knot, when it comes below */
  const n = Math.round(Number(r.visits));
  const count = Number.isFinite(n) && n > 0 ? n : visits.length;
  const entry = entryOf(log, r.species) ? r.species : null;
  const notes = typeof r.notes === 'string' ? r.notes.trim() : '';
  const words = whenLine(r);
  const cal = calendarOf(d, today);
  const detailsKey = JSON.stringify([name, r.color, named, entry, count, notes, !!words, cal?.key ?? null]);
  const keepDetails = was?.detailsKey === detailsKey;
  let { details, when, calendar } = keepDetails ? was : { when: null, calendar: null };
  if (keepDetails) {
    if (when && words && when.textContent !== words) when.textContent = words;
  } else {
    calendar = cal?.make() ?? null;
    when = words ? el('p', { class: 'muted' }, words) : null;
    const species = !named ? null
      : entry ? button(named, { kind: 'quiet', href: `entry.html?id=${encodeURIComponent(entry)}`, iconAfter: 'arrow-right' })
        : el('p', { class: 't2' }, named);
    details = panel({ cls: 'regular-details', label: 'details' },
      // any colour that is not #rgb / #rrggbb gets the kit's teal tag; the h1 says the name aloud
      nameTag(name, { color: r.color, corner: true, hidden: true }),
      el('div', { class: 'stack' },
        species || count ? el('div', { class: 'row is-apart' }, species, count ? hud(plural(count, 'visit'), { icon: null }) : null) : null,
        when,
        notes ? el('p', {}, notes) : null,
        calendar ? divider() : null,
        calendar));
  }

  /* the folder (its slot labels carry a year that is not this year's, so a new year draws it again) */
  const hours = Array.from({ length: 24 }, (_, h) => Math.max(0, Number(r.hours?.[h]) || 0));
  const folderKey = JSON.stringify([today.slice(0, 4), name, shape, d.olderFiles, hours,
    visits.map((s) => [s.id, s.ts, s.photo, s.thumb])]);
  const keepFolder = was?.folderKey === folderKey;
  const { folder, visitsPager, remember } = keepFolder ? was : makeFolder({ visits, hours, olderFiles: d.olderFiles, name, shape });

  // phone: photo, details, folder. From 900px: [photo | details], the folder under both
  let cols = was?.cols;
  let stopCal = keepDetails ? was.stopCal : null;
  if (!was) {
    clearMain();
    cols = el('div', { class: 'cols is-side-main' }, photo, details);
    main.append(cols);
    if (folder) main.append(folder);
    if (calendar) stopCal = evenLines(calendar);
  } else {
    const y = scrollY;
    const moved = [];   // [the new block, the control the visitor was on in the old one (focusIn())]
    for (const [old, now] of [[was.photo, photo], [was.details, details]]) {
      if (old === now) continue;
      moved.push([now, focusIn(old)]);
      old.replaceWith(now);
    }
    if (was.folder !== folder) {
      moved.push([folder, focusIn(was.folder)]);
      if (was.folder && folder) was.folder.replaceWith(folder);
      else if (folder) cols.after(folder);
      else was.folder.remove();
      visitsPager?.rechunk();   // its pages now, so the page has its height before the scroll is put back
    }
    if (!keepDetails) {
      was.stopCal?.();
      if (calendar) stopCal = evenLines(calendar);
    }
    for (const [now, f] of moved) focusAgain(now, f);
    if (Math.abs(scrollY - y) > 1) scrollTo(0, y);
  }
  setTitle(name);
  page = {
    key: 'regular', r, cols, photo, coverKey, details, detailsKey, when, calendar, stopCal,
    folder, folderKey, visitsPager, remember,
  };
  remember();
}

/** Everything after the title row goes (the calendar stops listening). */
function clearMain() {
  page?.stopCal?.();
  for (const n of [...main.children]) if (!n.matches('.title-row, noscript')) n.remove();
}

/** The h1 and the tab's title: the regular's name as the owner typed it, else the page's word. */
function setTitle(name) {
  const text = name || 'regular';
  if (h1.textContent === text && h1.dataset.ol === text) return;
  h1.textContent = text;
  h1.dataset.ol = text;     // the outline is drawn from data-ol
  if (name) fitTitle(h1);   // a word too long for one line: the kit sets the title a size smaller
  else h1.classList.remove('is-long');
  document.title = `${text} · windowsill`;
}

function showNothing() {
  // the same for no id, an unknown id, ?empty=1 and no individuals.json; the id is never shown
  if (page?.key === 'nothing') return;
  clearMain();
  setTitle(null);
  main.append(panel({}, emptyState('nothing here yet.', {
    picture: 'sleepy-bird',
    action: button('all regulars', { href: 'regulars.html', kind: 'secondary' }),
  })));
  page = { key: 'nothing' };
}

function showBroken() {
  // never half a page: whatever was added goes, and the title is the page's word again
  clearMain();
  setTitle(null);
  main.append(panel({}, emptyState('this page did not load. try again soon.', {
    picture: 'sleepy-bird',
    action: button('try again', { kind: 'secondary', onClick: () => location.reload() }),
  })));
  page = { key: 'broken' };
}

/* ----------------------------------------------------------------------
   a page left open
   ---------------------------------------------------------------------- */

/* The "first · last" line follows the clock: its words are worked out again once a minute and
   when the tab comes back. When the Kansas City day turns over (the kit's 'ws:daychange'), when
   the tab comes back after 15 minutes or more and when the page comes back from the
   back-forward cache, the files are read again (refresh()): a regular that came again, today's
   square at midnight and the year in its dates on jan 1 then show as on a fresh load. A file
   that does not load then leaves the page as it was. */
function tick() {
  if (!page?.when) return;
  const words = whenLine(page.r);
  if (words && words !== page.when.textContent) page.when.textContent = words;
}

/* a block is never drawn again under an open sheet (the sheet's opener would go): that waits
   until the sheet closes, and only the newest such draw runs */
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

/* Not before the first load is in, nor twice at once. Not on "this page did not load": this
   page's copy of species.json is the failed one, and its "try again" button loads it all anew. */
let refreshing = false;
function refresh() {
  if (!page || page.key === 'broken' || refreshing) return;
  refreshing = true;
  load(true)
    .then((d) => afterSheet(() => (d ? draw(d) : showNothing())))
    // no connection now: the page stays as it was (it said the right thing a moment ago)
    .catch((err) => console.warn('regular: the files did not load again', err))
    .finally(() => { refreshing = false; });
}

setInterval(tick, 60e3);
document.addEventListener('ws:daychange', refresh);
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    hiddenAt = Date.now();
    return;
  }
  if (hiddenAt && Date.now() - hiddenAt >= 15 * 60e3) refresh();
  else tick();
  hiddenAt = 0;
});
window.addEventListener('pageshow', (e) => {
  if (e.persisted) refresh();
});

load()
  .then((d) => (d ? draw(d) : showNothing()))
  .catch((err) => {
    console.error(err);
    showBroken();
  });
