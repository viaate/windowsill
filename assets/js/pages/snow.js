/**
 * windowsill · pages/snow.js  (snow.html)
 * Snow at the window each morning, next to the snow-day forecast from the evening before
 * (SPEC §10 "Snow"). Reads data/snow/season.json (strict) and data/now.json (the weather now).
 *   title row     the page's word and the weather now as a HUD readout, as on home
 *   this morning  the newest reading, titled with its day when it isn't today's: the sill as a
 *                 picture, the new snow in words, the snow on the ground as a HUD readout (as on
 *                 the timelapse) with "on the ground" beside it, that morning's forecast (once the
 *                 season has one), "see the photo" when the server kept one, "snowing right
 *                 now.", how things stand ("the next reading is at 8:15 am.") and where the
 *                 numbers come from (open-meteo.com, and the stake when there is one: open-meteo's
 *                 CC BY credit sits next to its numbers)
 *   the forecast  right N of M, worked out here from the days with snow.py score()'s rule (50 %
 *                 or more says snow; 0.1 in or more of new snow at the reading is snow), the
 *                 newest misses, and "how it's scored": a sheet with the rule, the brier score and
 *                 how often it snowed after each chance. Left out until a forecast has been scored.
 *   this winter   first snow, snow so far, and the mornings as a calendar: a month a page, one
 *                 big pip a day (green: new snow, the cursor under today's; filled tan: read, no
 *                 new snow; hollow: no reading), opening on the newest month
 * Phone: one column in that order. From 900px: this morning | the forecast, and this winter
 * across both (its numbers | its calendar: a month of days needs the room); no forecast yet:
 * this morning | this winter.
 * Never shown: badge.text (the server's own words) or snow_day (never read at all).
 * No readings (?empty=1, or a season with none yet): one panel, "no snow readings yet."
 * A file that is there but did not load (no connection, a server error): "this page did not load."
 * A page left open keeps up: the clock's words follow the clock (8:15 am comes and goes), and
 * the files are read again when the Kansas City day turns over (the kit's 'ws:daychange'), every
 * 15 minutes while the tab shows (the 8:15 reading arrives), when the tab comes back after 15
 * minutes or more and from the back-forward cache. Only a block whose words changed is drawn
 * again, in its place, with the focus on the same control and the calendar on the same month.
 * This page reads neither today.json nor log.json, so it never fires 'ws:reread' (the HUD
 * keeps its own count). Brief: scratch map brief-snow · parts: docs/ui-kit.md
 */
import {
  mountChrome, loadJSON, el, sprite, fmtDate, fmtNum, todayKC, kcDateKey, kcParts, toDate, isDemo,
  pixelSize,
} from '../core.js';
import {
  panel, button, meter, pips, hud, weatherHud, emptyState, divider, pager, openSheet, openPhoto,
  byKeys, hasRing,
} from '../ui.js';

mountChrome({ active: 'snow' });

const main = document.getElementById('main');
const titleRow = main.querySelector('.title-row');

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const SNOW_MONTHS = [10, 11, 12, 1, 2, 3, 4];   // the reading's months (the server's [firstflake].months)
const READING = 8 * 60 + 15;                    // 8:15 am, Kansas City (windowsill-snow.timer)
// by 10 am a morning's reading is on the site (the run, a publish every 15 min, the page's own
// read); one that hasn't come by then won't: the timer never catches up a missed morning
const LATE = 10 * 60;
const READ_EVERY = 15 * 60e3;                   // a page left open reads its files again this often
const WEATHER_FRESH = 2 * 3600e3;               // "snowing right now." only from a now.json this new

const num = (v) => (v == null || v === '' || typeof v === 'boolean' || !Number.isFinite(Number(v)) ? null : Number(v));
const flag = (v) => (v === true || v === false ? v : null);
const plural = (n, word) => `${fmtNum(n)} ${word}${n === 1 ? '' : 's'}`;
const inches = (v) => `${Number(v.toFixed(1))} in`;           // "1.4 in", "2 in"
const some = (v) => v != null && Math.round(v * 10) > 0;      // at least 0.1 in
const day = (date) => fmtDate(date, { weekday: false });      // "dec 1" (its year when not this year's)

/* ----------------------------------------------------------------------
   dates: 'YYYY-MM-DD' days and 'YYYY-MM' months, Kansas City calendar
   ---------------------------------------------------------------------- */

function addDays(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
function nextMonth(key) {
  const [y, m] = key.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}
function daysIn(key) {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
/** '2026-27': snow seasons run July to June (the server's timeutil.snow_season). */
function snowSeason(date) {
  const y = Number(date.slice(0, 4));
  const first = Number(date.slice(5, 7)) >= 7 ? y : y - 1;
  return `${first}-${String((first + 1) % 100).padStart(2, '0')}`;
}

/* ----------------------------------------------------------------------
   the files
   ---------------------------------------------------------------------- */

/** season.days with every field checked, one per date, oldest first. snow_day is never read,
 *  nor badge.text: the page says things in its own words. */
function cleanDays(season) {
  const byDate = new Map();
  for (const d of Array.isArray(season?.days) ? season.days : []) {
    const date = typeof d?.date === 'string' ? d.date.trim() : '';
    if (!DATE.test(date) || !toDate(date)) continue;
    const pct = num(d.predicted_pct);
    const photo = typeof d.photo === 'string' && d.photo.trim().startsWith('media/') ? d.photo.trim() : null;
    byDate.set(date, {
      date,
      pct: pct == null ? null : Math.round(Math.min(100, Math.max(0, pct))),
      fell: flag(d.snow_fell),
      newIn: num(d.new_snow_in),
      depthIn: num(d.depth_in),
      photo,
    });
  }
  return [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** right (true), wrong (false) or not scored (null): a forecast of 50 % or more says snow. */
const verdict = (d) => (d.pct == null || d.fell == null ? null : (d.pct >= 50) === d.fell);

/** The report card from the days (snow.py score()'s rule, so it always matches stats). */
function scoreOf(days) {
  const scored = days.filter((d) => verdict(d) != null);
  const n = scored.length;
  if (!n) return null;
  const bins = [];
  for (let lo = 0; lo < 100; lo += 10) {
    const hi = lo + 10;
    const inside = scored.filter((d) => (d.pct >= lo && d.pct < hi) || (hi === 100 && d.pct === 100));
    if (inside.length) bins.push({ lo, hi, n: inside.length, snowed: inside.filter((d) => d.fell).length });
  }
  return {
    n,
    hits: scored.filter((d) => verdict(d)).length,
    brier: scored.reduce((s, d) => s + (d.pct / 100 - (d.fell ? 1 : 0)) ** 2, 0) / n,
    bins,
    misses: scored.filter((d) => !verdict(d)).reverse().map((d) => ({ date: d.date, pct: d.pct, fell: d.fell, newIn: d.newIn })),
  };
}

/** What the page shows, from the files and the clock. */
function context(season, now) {
  const days = cleanDays(season);
  const demo = isDemo();
  const last = days[days.length - 1] ?? null;
  // the demo's files are one day's (they never say "no reading since ..."); live, it is today
  const today = demo ? (kcDateKey(season?.generated) || last?.date || todayKC()) : todayKC();
  const fileSeason = /^\d{4}-\d{2}$/.test(String(season?.season ?? '')) ? season.season : (last ? snowSeason(last.date) : '');
  const t = kcParts(new Date());
  const clock = t ? t.hour * 60 + t.minute : null;   // minutes into the Kansas City day
  const firstSnow = DATE.test(String(season?.first_snow ?? '')) && toDate(season.first_snow)
    ? season.first_snow : (days.find((d) => d.fell)?.date ?? null);
  const weatherAge = Date.now() - (toDate(now?.generated)?.getTime() ?? 0);
  const inSeason = SNOW_MONTHS.includes(Number(today.slice(5, 7)));
  // the file holds an earlier snow season than today's (none read yet this winter, or summer)
  const oldSeason = !demo && !!fileSeason && fileSeason < snowSeason(today);
  return {
    days,
    last,
    demo,
    today,
    beforeReading: clock != null && clock < READING,
    readingLate: clock != null && clock >= LATE,
    inSeason,
    oldSeason,
    // a winter that is over: its blocks say "that winter", not "so far"
    past: oldSeason || !inSeason,
    seasonName: fileSeason.replace('-', '–'),
    stake: season?.stake?.configured === true,
    firstSnow,
    // a now.json from hours ago (the PC was off) says nothing about right now
    snowingNow: now?.weather?.snowing === true && (demo || weatherAge < WEATHER_FRESH),
    anyForecast: days.some((d) => d.pct != null),
    weather: now?.weather ?? null,
    isDay: now?.sun?.is_day,
  };
}

/* ----------------------------------------------------------------------
   the blocks: each is worked out as plain words first (its view), so a page left open draws a
   block again only when its words change
   ---------------------------------------------------------------------- */

/** The newest morning. */
function morningView(ctx) {
  const d = ctx.last;
  const isToday = d.date >= ctx.today;
  // the panel's title says which morning ("this morning", "thu, dec 3"): the words don't again
  let headline = 'new snow was not measured.';
  if (d.fell === true) headline = some(d.newIn) ? `${inches(d.newIn)} of new snow.` : 'new snow overnight.';
  else if (d.fell === false) headline = some(d.depthIn) ? 'no new snow.' : 'no snow.';
  return {
    title: isToday ? 'this morning' : fmtDate(d.date),
    tag: d.fell && d.date === ctx.firstSnow ? 'first snow' : null,
    snowy: d.fell === true || some(d.depthIn),
    headline,
    depth: some(d.depthIn) ? inches(d.depthIn) : null,
    // that morning's forecast, once the season has one (no "none logged" every morning before)
    forecast: ctx.anyForecast ? { pct: d.pct, verdict: verdict(d) } : null,
    // (also the photo sheet's title: "snow at the window, dec 4")
    photo: d.photo ? { src: d.photo, alt: `snow at the window, ${day(d.date)}` } : null,
    snowingNow: ctx.snowingNow,
    state: isToday || ctx.demo ? '' : stateWords(ctx),
    stake: ctx.stake,
  };
}

/** How things stand when the newest reading isn't today's (live only). */
function stateWords(ctx) {
  if (!ctx.inSeason) return 'the snow season is over. readings start again in october.';
  if (ctx.oldSeason) return 'no reading yet this winter. they come each morning at 8:15 am.';
  if (ctx.last.date === addDays(ctx.today, -1)) {
    if (ctx.beforeReading) return 'the next reading is at 8:15 am.';
    return ctx.readingLate ? 'no reading this morning.' : 'no reading yet this morning.';
  }
  return `no reading since ${day(ctx.last.date)}.`;
}

/* the page behind an open sheet stays where it is: an arrow, Page, Home or End key pressed on the
   sheet's close button (in no part that scrolls) scrolls it in every browser, and the focus would
   come back off the screen when the sheet closes. Keys in the sheet's words are theirs. (Kit
   proposal; until then this page's two sheets.) */
const SCROLL_KEYS = ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'];
function holdPage(sheet) {
  sheet?.addEventListener('keydown', (e) => {
    if (SCROLL_KEYS.includes(e.key) && !e.altKey && !e.metaKey && !e.target.closest?.('.sheet-body')) e.preventDefault();
  });
  return sheet;
}

function morningPanel(v) {
  const f = v.forecast;
  const verdictWords = !f || f.pct == null ? null
    : f.verdict == null ? el('span', { class: 'muted' }, 'not scored')
      : el('span', { class: 'row' }, sprite(f.verdict ? 'check' : 'cross'), el('span', { class: 't1' }, f.verdict ? 'right' : 'wrong'));
  const photo = v.photo && button('see the photo', {
    kind: 'quiet',
    onClick: (e) => holdPage(openPhoto(v.photo.src, { alt: v.photo.alt, opener: e.currentTarget })),
  });
  if (photo) {
    photo.dataset.key = 'photo';
    photo.setAttribute('aria-haspopup', 'dialog');
  }
  return panel({ title: v.title, tag: v.tag, cls: 'snow-morning' },
    el('div', { class: 'stack' },
      // the sill at the page's one pixel size (as the empty state's): the words beside it say it
      el('div', { class: 'row' },
        sprite(v.snowy ? 'snowy-sill' : 'bare-sill'),
        el('div', { class: 'stack is-tight snow-says' },
          el('p', { class: 't2' }, v.headline),
          // the snow lying there, a second amount under the new snow's: its words say which
          // (as "72% right" under it does), and the icon's name doesn't say them again
          v.depth ? el('div', { class: 'row' },
            hud(v.depth, { icon: 'snowflake', iconLabel: 'snow' }),
            el('span', { class: 't1' }, 'on the ground')) : null)),
      f ? el('dl', { class: 'pairs' },
        el('dt', { class: 't1' }, 'forecast'),
        el('dd', {}, f.pct == null ? el('span', { class: 'muted' }, 'none logged')
          : el('span', { class: 'row' }, el('span', { class: 't2' }, `${f.pct}%`), verdictWords))) : null,
      photo ? el('div', { class: 'row' }, photo) : null,
      el('div', {},
        v.snowingNow ? el('p', {}, 'snowing right now.') : null,
        v.state ? el('p', { class: 'muted' }, v.state) : null,
        // where the numbers come from. open-meteo's always (with a stake, new snow is the larger
        // of the stake's and open-meteo's, and the depth is open-meteo's whenever the stake can't
        // be read: snow.py), so its CC BY credit stays beside them (the server's
        // weather.ATTRIBUTION_HTML; the same words as on about)
        el('p', { class: 'muted' }, v.stake ? 'snow amounts from a snow stake by the window and ' : 'snow amounts from ',
          el('a', { class: 'snow-nowrap', href: 'https://open-meteo.com/' }, 'open-meteo.com'), '.'))));
}

/** The report card, or null while nothing is scored. */
function forecastView(ctx) {
  const sc = scoreOf(ctx.days);
  // a winter that is over keeps its score, said as that winter's ("that winter" beside it)
  return sc && { ...sc, brier: sc.brier.toFixed(2), past: ctx.past };
}

function missWords(d) {
  const what = d.fell ? (some(d.newIn) ? `${inches(d.newIn)} fell` : 'snow fell') : 'no snow';
  return `said ${d.pct}%, ${what}.`;
}

function scoringSheet(v) {
  return el('div', { class: 'stack' },
    el('div', {},
      el('p', {}, 'each evening the snow-day forecast gives a chance. 50% or more counts as saying snow.'),
      // what it is scored against (snow.py: 0.1 in or more of new snow at the morning's reading),
      // so a dusting after a low chance reads as the miss it is
      el('p', {}, 'a morning counts as snow when its 8:15 am reading finds 0.1 in or more of new snow.'),
      el('p', {}, `brier score ${v.brier}. 0 is perfect, and always saying 50% scores 0.25.`)),
    divider(),
    el('p', { class: 't1' }, 'how often it snowed'),
    el('div', { class: 'pairs-box' }, el('dl', { class: 'pairs' }, v.bins.flatMap((b) => [
      el('dt', { class: 't1' }, `said ${b.lo}-${b.hi === 100 ? 100 : b.hi - 1}%`),
      el('dd', {}, meter(b.snowed, b.n, { segments: 10, text: `snowed ${b.snowed} of ${b.n}` })),
    ]))));
}

function forecastPanel(v) {
  const shown = v.misses.slice(0, 3);
  const how = button("how it's scored", {
    kind: 'quiet',
    iconAfter: 'arrow-right',
    onClick: (e) => {
      const words = scoringSheet(v);
      const sheet = holdPage(openSheet(words, { title: "how it's scored", opener: e.currentTarget }));
      // words taller than the sheet (a phone held sideways, a zoomed window) hold no control, so
      // the keys could not scroll them from the close button (the kit's first stop): opened from
      // the keys, the words are the first stop, named as the sheet, and the arrows scroll them
      const body = words.parentElement;
      if (byKeys() && body && body.scrollHeight > body.clientHeight + 1) {
        words.tabIndex = 0;
        words.setAttribute('role', 'region');
        words.setAttribute('aria-labelledby', sheet.getAttribute('aria-labelledby'));
        words.focus({ preventScroll: true });   // (from the top: its ring whole, in the body's room for rings)
        // at either end of the words a scroll key stops there: an older Safari carries it on to
        // the page behind the sheet, and the opener would come back off the screen
        words.addEventListener('keydown', (e) => {
          if (e.ctrlKey || e.metaKey || e.altKey) return;
          const space = e.key === ' ' || e.key === 'Spacebar';
          const down = ['ArrowDown', 'PageDown', 'End'].includes(e.key) || (space && !e.shiftKey);
          const up = ['ArrowUp', 'PageUp', 'Home'].includes(e.key) || (space && e.shiftKey);
          if ((down && body.scrollTop >= body.scrollHeight - body.clientHeight - 1) || (up && body.scrollTop <= 0)) e.preventDefault();
        });
      }
    },
  });
  how.dataset.key = 'scoring';
  how.setAttribute('aria-haspopup', 'dialog');
  // a winter that is over says so beside its score (the meter's own words never wrap, so a long
  // season's "124 / 151 right" keeps them short; these go under it where there's no room)
  const score = meter(v.hits, v.n, { label: 'right' });
  return panel({ title: 'the forecast', cls: 'snow-forecast' },
    el('div', { class: 'stack' },
      v.past ? el('div', { class: 'row' }, score, el('span', { class: 't1' }, 'that winter')) : score,
      el('p', {}, 'a forecast of 50% or more counts as snow.'),
      shown.length ? el('div', { class: 'stack is-tight' },
        el('p', { class: 't1' }, v.misses.length > 3 ? `wrong on ${plural(v.misses.length, 'morning')}, the newest:` : 'wrong on'),
        el('dl', { class: 'pairs' }, shown.map((d) => [el('dt', { class: 't1' }, day(d.date)), el('dd', {}, missWords(d))]))) : null,
      el('div', { class: 'row' }, how)));
}

/** The winter: its first snow, the snow so far, and a page of mornings for each month from the
 *  first reading to the newest (the newest 12). A season that is over says so in its words. */
function winterView(ctx) {
  const { past } = ctx;
  const total = ctx.days.filter((d) => d.fell && d.newIn != null).reduce((s, d) => s + d.newIn, 0);
  const byDate = new Map(ctx.days.map((d) => [d.date, d]));
  const keys = [];
  const end = ctx.last.date.slice(0, 7);
  for (let k = ctx.days[0].date.slice(0, 7); k <= end; k = nextMonth(k)) keys.push(k);
  const months = keys.slice(-12).map((key) => {
    const [y, m] = key.split('-').map(Number);
    const name = `${MONTHS[m - 1]} ${y}`;
    const states = [];
    const snowDays = [];
    let read = 0;
    for (let i = 1; i <= daysIn(key); i++) {
      const date = `${key}-${String(i).padStart(2, '0')}`;
      const d = byDate.get(date);
      if (d && d.fell != null) read++;
      if (d?.fell) {
        snowDays.push(`${MONTHS[m - 1]} ${i}`);
        states.push(date === ctx.today ? 'now' : 'done');
      } else {
        // a reading with no new snow is filled (the kit's miss), so both numbers of "snow on 2
        // of 4 mornings" can be counted; hollow: no reading (a missed morning, one to come)
        states.push(d?.fell === false ? 'miss' : 'todo');
      }
    }
    const words = !read ? 'no readings'
      : snowDays.length ? `snow on ${snowDays.length} of ${plural(read, 'morning')}` : `no snow on ${plural(read, 'morning')}`;
    // a screen reader hears which mornings had snow (the squares show them)
    const label = `${name}: ${snowDays.length ? `snow on ${snowDays.join(', ')}` : words}`;
    return { key, name, words, label, states };
  });
  return {
    title: past && ctx.seasonName ? `winter ${ctx.seasonName}` : 'this winter',
    // the title says which winter, so its first snow needs no year: "oct 19", never "oct 19," with
    // "2026" alone on a second line beside a past winter's longer "snow that winter"
    first: ctx.firstSnow ? fmtDate(ctx.firstSnow, { weekday: false, year: false }) : null,
    none: past ? 'none' : 'not yet',
    total: some(total) ? inches(total) : null,
    totalWords: past ? 'snow that winter' : 'snow so far',
    months,
  };
}

/* the calendar's month when it isn't the newest (null: the newest, where a fresh page opens): a
   block drawn again keeps the visitor's month */
const want = { month: null };

function winterPanel(v, { wide }) {
  const rows = [
    ['first snow', v.first ? el('span', { class: 't2' }, v.first) : el('span', { class: 'muted' }, v.none)],
    v.total ? [v.totalWords, el('span', { class: 't2' }, v.total)] : null,
  ].filter(Boolean);
  const pages = v.months.map((m) => el('div', { class: 'stack is-tight' },
    el('p', { class: 't1' }, `${m.name} · ${m.words}`),
    pips(m.states, { big: true, label: m.label })));
  const kept = v.months.findIndex((m) => m.key === want.month);
  const cal = pager(pages, {
    label: 'snow calendar',
    item: 'month',
    start: kept >= 0 ? kept : pages.length - 1,
    cls: 'snow-cal',
    onChange: (i) => { want.month = i < pages.length - 1 ? v.months[i].key : null; },
  });
  const pairs = el('dl', { class: 'pairs' }, rows.map(([k, val]) => [el('dt', { class: 't1' }, k), el('dd', {}, val)]));
  // across the page (from 900px), the numbers | the calendar side by side (2 : 3, so a month's
  // days stay on one line from 900px: snow.css), the row's width used and the panel short; on a
  // phone, and in a half column, one under the other
  const node = panel({ title: v.title, cls: ['snow-winter', wide && 'span-all'] },
    el('div', { class: wide ? 'cols snow-winter-cols' : 'stack' }, pairs, cal));
  node.calendar = cal;
  return node;
}

/** A month's days stay on one line where they fit. Where they don't (a phone under 330px, big
 *  font pixels) they split into two even lines (16 + 15), never 30 + 1: regular.js's rule.
 *  Checked again when the calendar's width or the art pixel changes. Returns stop(). */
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

/* ----------------------------------------------------------------------
   the page
   ---------------------------------------------------------------------- */

let page = null;   // what shows: { kind: 'snow', cols, nodes, keys, stopCal } | { kind: 'empty' | 'broken' }

/* the controls in a block, in order. When a block is drawn again the focus stays on the same one,
   found by what it is (whatIs()), by its place only when nothing matches */
const controls = (n) => (n ? [...n.querySelectorAll('a[href], button, [tabindex]:not([tabindex="-1"])')] : []);

/** What a control is: a button of this page by its key, a link by where it goes, an arrow by its
 *  name and its pager's ("snow calendar next month"). null: nothing to tell it by. */
function whatIs(c) {
  if (c.dataset.key) return `key ${c.dataset.key}`;
  if (c.hasAttribute('href')) return `href ${c.getAttribute('href')}`;
  const label = c.getAttribute('aria-label');
  return label ? `${c.parentElement?.closest('[aria-label]')?.getAttribute('aria-label') ?? ''} ${label}` : null;
}

/** The control the visitor is on in a block: what it is, its place and whether it has a ring
 *  (hasRing()); { title: true } on the block's title (given the focus at an earlier draw); null
 *  when not in it. */
function focusIn(n) {
  const a = document.activeElement;
  if (!a || a === n || !n?.contains(a)) return null;
  if (a.matches('h2')) return { title: true };
  return { what: whatIs(a), at: controls(n).indexOf(a), ring: hasRing(a) };
}

/** Focus it again in the new block: the same control, else the one in its place. Only the keys'
 *  focus with a ring (byKeys()) follows the same control to another month (the pager turns to
 *  it); after a mouse, pen or touch press the months stay as they are. (regular.js's rule.) */
function focusAgain(n, f) {
  if (!n?.isConnected || !f) return;
  // nothing there to take it (the block's only control went, a pager down to one month): the
  // block's title takes the focus (not a control: no ring, snow.css), so the keys and a screen
  // reader go on from where they were, never from the top of the page
  const toTitle = () => {
    const title = n.querySelector('h2');
    if (!title) return;
    title.tabIndex = -1;
    title.focus({ preventScroll: true });
  };
  if (f.title) {
    toTitle();
    return;
  }
  const list = controls(n);
  const showing = (c) => !!c?.getClientRects().length;
  const usable = (c) => showing(c) && !c.disabled;   // a pager's arrow at its end is disabled
  const same = f.what ? list.filter((c) => whatIs(c) === f.what) : [];
  const keys = f.ring && byKeys();
  const hit = same.find(usable)
    ?? (keys ? same.find((c) => !c.disabled) ?? list[f.at] : [list[f.at]].find(usable) ?? list.find(usable));
  if (!hit) {
    toTitle();
    return;
  }
  for (let p = hit.closest('.pager'); keys && p && !showing(hit); p = p.parentElement?.closest('.pager')) {
    const pages = [...p.children].filter((c) => !c.matches('.pager-bar'));
    const i = pages.findIndex((c) => c.contains(hit));
    if (i >= 0 && pages[i].hidden) p.goTo(i);
  }
  hit.focus({ preventScroll: true });
  if (document.activeElement !== hit) toTitle();
}

/** Everything after the title row goes (the calendar stops listening). */
function clearMain() {
  page?.stopCal?.();
  for (const n of [...main.children]) if (!n.matches('.title-row, noscript')) n.remove();
}

/* the weather now, beside the title (as on home); drawn again only when it changes */
let weatherKey = null;
let weatherNode = null;
function drawWeather(ctx) {
  const key = JSON.stringify([ctx.weather, ctx.isDay]);
  if (key === weatherKey) return;
  weatherKey = key;
  const node = weatherHud(ctx.weather, { isDay: ctx.isDay });
  if (weatherNode && node) weatherNode.replaceWith(node);
  else {
    weatherNode?.remove();
    if (node) titleRow.append(node);
  }
  weatherNode = node;
}

const MAKERS = {
  morning: (v) => morningPanel(v),
  forecast: (v) => forecastPanel(v),
  winter: (v, wide) => winterPanel(v, { wide }),
};

/** The page from these files. The first time it builds every block; on a page left open a block
 *  is drawn again only when its words changed, in its place, with the focus and the scroll where
 *  they were. Phone: this morning, the forecast, this winter. From 900px (the kit's .cols): this
 *  morning | the forecast (3:2), this winter across both under them; with no forecast yet, this
 *  morning | this winter (1:1). */
function draw(season, now) {
  const ctx = context(season, now);
  drawWeather(ctx);
  if (!ctx.days.length) {
    showEmpty();
    return;
  }
  const views = { morning: morningView(ctx), forecast: forecastView(ctx), winter: winterView(ctx) };
  const keys = Object.fromEntries(Object.entries(views).map(([k, v]) => [k, JSON.stringify(v)]));
  const wide = !!views.forecast;
  const was = page?.kind === 'snow' && page.wide === wide ? page : null;
  if (!was) {
    const f = page ? focusIn(main) : null;
    clearMain();
    const nodes = Object.fromEntries(Object.entries(views).map(([k, v]) => [k, v && MAKERS[k](v, wide)]));
    const cols = el('div', { class: wide ? 'cols is-main-side' : 'cols' }, nodes.morning, nodes.forecast, nodes.winter);
    main.append(cols);
    page = { kind: 'snow', wide, cols, nodes, keys, stopCal: evenLines(nodes.winter.calendar) };
    focusAgain(cols, f);
    return;
  }
  const y = scrollY;
  const moved = [];
  for (const k of Object.keys(views)) {
    if (keys[k] === was.keys[k]) continue;
    const old = was.nodes[k];
    const node = MAKERS[k](views[k], wide);
    moved.push([node, focusIn(old)]);
    old.replaceWith(node);
    was.nodes[k] = node;
    was.keys[k] = keys[k];
    if (k === 'winter') {
      was.stopCal?.();
      was.stopCal = evenLines(node.calendar);
    }
  }
  for (const [node, f] of moved) focusAgain(node, f);
  if (moved.length && Math.abs(scrollY - y) > 1) scrollTo(0, y);
}

function showEmpty() {
  if (page?.kind === 'empty') return;
  clearMain();
  main.append(panel({}, emptyState('no snow readings yet. they come each morning at 8:15 am, october to april.', {
    picture: 'bare-sill',
  })));
  page = { kind: 'empty' };
}

function showBroken() {
  // never half a page: whatever was added goes
  clearMain();
  main.append(panel({}, emptyState('this page did not load. try again soon.', {
    picture: 'sleepy-bird',
    action: button('try again', { kind: 'secondary', onClick: () => location.reload() }),
  })));
  page = { kind: 'broken' };
}

/* ----------------------------------------------------------------------
   a page left open
   ---------------------------------------------------------------------- */

/** strict: a file not published yet is null (no readings yet), but one that did not load
 *  rejects, so the page says "did not load" instead of looking wiped. now.json only adds the
 *  weather: without it the page is the same, less the HUD and "snowing right now." */
async function load(fresh = false) {
  const [season, now] = await Promise.all([
    loadJSON('snow/season.json', { strict: true, fresh }),
    loadJSON('now.json', { fresh }),
  ]);
  return { season, now };
}

let data = null;      // the files showing
let readAt = 0;       // when they were read
let reading = false;

/* a block is never drawn again under an open sheet (the sheet's opener would go): that waits
   until the sheet closes, and only the newest such draw runs */
let waiting = null;   // { sheet, fn }: the draw waiting for that sheet to close
function afterSheet(fn) {
  const sheet = document.querySelector('dialog[open]');
  if (!sheet) {
    waiting = null;
    fn();
    return;
  }
  if (waiting?.sheet === sheet) {
    waiting.fn = fn;
    return;
  }
  waiting = { sheet, fn };
  sheet.addEventListener('close', () => {
    if (waiting?.sheet !== sheet) return;   // drawn already
    const next = waiting.fn;
    waiting = null;
    afterSheet(next);   // (another sheet may be open by now)
  }, { once: true });
}

/** Draw again from the files there are: the clock's words may have changed. */
function redraw() {
  if (data && page && page.kind !== 'broken') afterSheet(() => draw(data.season, data.now));
}

/** Read the files again, then draw what changed. Not on "this page did not load" (its "try
 *  again" button loads it all anew), never twice at once, never for the demo (its files never
 *  change). A read that fails leaves the page as it was (it said the right thing a moment ago). */
function refresh() {
  if (!page || page.kind === 'broken' || reading) return;
  if (isDemo()) {
    redraw();
    return;
  }
  reading = true;
  load(true)
    .then((d) => {
      data = d;
      redraw();
    })
    .catch((err) => console.warn('snow: the files did not load again', err))
    .finally(() => {
      reading = false;
      readAt = Date.now();
    });
}

setInterval(() => {
  if (document.visibilityState === 'hidden') return;
  if (Date.now() - readAt >= READ_EVERY) refresh();
  else redraw();
}, 60e3);
document.addEventListener('ws:daychange', refresh);
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    hiddenAt = Date.now();
    return;
  }
  if (hiddenAt && Date.now() - hiddenAt >= READ_EVERY) refresh();
  else redraw();
  hiddenAt = 0;
});
window.addEventListener('pageshow', (e) => {
  if (e.persisted) refresh();
});

load()
  .then((d) => {
    data = d;
    readAt = Date.now();
    draw(d.season, d.now);   // built in one go, then added: never half a page
  })
  .catch((err) => {
    console.error(err);
    showBroken();
  });
