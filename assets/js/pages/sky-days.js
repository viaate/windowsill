/**
 * windowsill · pages/sky-days.js
 * The sky clock's days as plain dates, with nothing of the page in them (no DOM, no clock of
 * their own), so node can check them: tools/dev/sky_days.test.mjs. pages/sky.js draws them.
 *   the days       the model's days are every calendar day of the year image, oldest first, so
 *                  a day is its index there: 0 .. n - 1 ('YYYY-MM-DD' strings in dates)
 *   two days       the bar's day (the arrows, the days sheet, a ring or a column move it) and,
 *                  while comparing, the held day (-1 when off). Never the same day: a step skips
 *                  the held day, picking it swaps the two, and turning compare on holds the day
 *                  on show and moves the bar to the day before it (after it, for the first day)
 *   the address    ?day= the bar's day (left out for the newest), ?with= the held day
 *   the words      the difference between two days, from the minutes the table shows (clock
 *                  times for sunrise and sunset, so across the clock change it is 59 min; the
 *                  daylight is the one time from the other, so the three always add up)
 *   the sheet      a month a page, 7 x 6 cells (sunday first): a key for every day there is, the
 *                  month's other dates plain, blanks around them
 */

export const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august',
  'september', 'october', 'november', 'december'];
export const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
export const CELLS = 42;   // 6 weeks: every month fits, so the sheet never changes height
export const WEEK = 7;
export const HALF_DAY = 720;   // minutes: a day with fewer coloured ones is "part of the day"

const pad2 = (n) => String(n).padStart(2, '0');

/* ----------------------------------------------------------------------
   dates
   ---------------------------------------------------------------------- */

/** A real calendar date 'YYYY-MM-DD' ('2026-02-30' is not). */
export function isDay(s) {
  if (typeof s !== 'string' || !DATE.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** Days since 1970-01-01 (a calendar day, no time zone in it) and back. */
export const dayNo = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 864e5;
};
export const fromDayNo = (n) => new Date(n * 864e5).toISOString().slice(0, 10);

/** '2026-11' of '2026-11-20'. */
export const monthOf = (s) => s.slice(0, 7);
const monthParts = (ym) => ym.split('-').map(Number);
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** 'nov 2026' (the sheet's month word) and 'november 2026' (its grid's name). */
export const monthWord = (ym) => `${MONTHS[monthParts(ym)[1] - 1]} ${monthParts(ym)[0]}`;
export const monthName = (ym) => `${MONTH_NAMES[monthParts(ym)[1] - 1]} ${monthParts(ym)[0]}`;

/** The months from first's to last's, oldest first: ['2026-10', '2026-11', '2026-12']. */
export function monthsOf(first, last) {
  const out = [];
  let [y, m] = monthParts(monthOf(first));
  const end = monthOf(last);
  for (let ym = monthOf(first); ym <= end; ym = `${y}-${pad2(m)}`) {
    out.push(ym);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

/** A month as 42 cells, sunday first: { kind: 'blank' } before the 1st and after the last,
 *  { kind: 'key', d, date } for a day there is (first .. last), { kind: 'off', d, date } for
 *  the month's other dates. */
export function monthCells(ym, first, last) {
  const [y, m] = monthParts(ym);
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push({ kind: 'blank' });
  for (let d = 1; d <= daysIn(y, m); d++) {
    const date = `${ym}-${pad2(d)}`;
    cells.push({ kind: date >= first && date <= last ? 'key' : 'off', d, date });
  }
  while (cells.length < CELLS) cells.push({ kind: 'blank' });
  return cells;
}

/** Where a key of the days sheet moves the focus from date: ←/→ a day, ↑/↓ a week, page up /
 *  page down a month (the same date, clamped into that month's days), home / end the first /
 *  newest day; always clamped to first .. last. undefined for any other key. */
export function calMove(date, key, first, last) {
  let to;
  switch (key) {
    case 'ArrowLeft': to = dayNo(date) - 1; break;
    case 'ArrowRight': to = dayNo(date) + 1; break;
    case 'ArrowUp': to = dayNo(date) - WEEK; break;
    case 'ArrowDown': to = dayNo(date) + WEEK; break;
    case 'Home': return first;
    case 'End': return last;
    case 'PageUp':
    case 'PageDown': {
      const [y, m, d] = date.split('-').map(Number);
      const t = new Date(Date.UTC(y, m - 1 + (key === 'PageUp' ? -1 : 1), 1));
      const ty = t.getUTCFullYear();
      const tm = t.getUTCMonth() + 1;
      const ym = `${ty}-${pad2(tm)}`;
      if (ym < monthOf(first) || ym > monthOf(last)) return date;   // no days that month
      to = dayNo(`${ym}-${pad2(Math.min(d, daysIn(ty, tm)))}`);
      break;
    }
    default: return undefined;
  }
  return fromDayNo(Math.max(dayNo(first), Math.min(dayNo(last), to)));
}

/** A key's name: 'fri, nov 20' + ', today', ', no colours', ', compared' (the held day). */
export function keyName(long, { today = false, empty = false, compared = false } = {}) {
  return [long, today && 'today', empty && 'no colours', compared && 'compared'].filter(Boolean).join(', ');
}

/* ----------------------------------------------------------------------
   the bar's day and the held day (indexes into the days; held -1: not comparing)
   ---------------------------------------------------------------------- */

/** Two that meet: the bar takes the day before the held one (after it, for the first day). */
const apart = (at, held) => (held >= 0 && at === held ? (held > 0 ? held - 1 : held + 1) : at);

/** The two in date order: [older, newer]. */
export const pairOf = (at, held) => (held < at ? [held, at] : [at, held]);

/** Compare on: the day on show is held, the bar goes to the day before (after, for the first). */
export function compareOn(at, n) {
  return n < 2 ? { at, held: -1 } : { at: at > 0 ? at - 1 : 1, held: at };
}

/** A pick (a key, a ring, a column): the held day swaps the two; any other day moves the bar. */
export function pickTo(i, at, held) {
  return held >= 0 && i === held ? { at: held, held: at } : { at: i, held };
}

/** A step of `by` days (±1, ±7) from the bar's day, among n days: clamped to the ends; landing on
 *  the held day goes one further the same way, or, at an end, stops beside it (on this side). */
export function stepTo(at, by, held, n) {
  let to = Math.max(0, Math.min(n - 1, at + by));
  if (held >= 0 && to === held) {
    const dir = Math.sign(by);
    to = held + dir >= 0 && held + dir < n ? held + dir : held - dir;
  }
  return to;
}

/** Home / end: the first / newest day that is not held. */
export function edgeTo(end, held, n) {
  const i = end === 'first' ? 0 : n - 1;
  if (i !== held) return i;
  return end === 'first' ? 1 : n - 2;
}

/** Which arrows are off: no other day left that way (the held day is not one). */
export function arrowsOff(at, held, n) {
  const before = at - (held >= 0 && held < at ? 1 : 0);
  const after = n - 1 - at - (held > at ? 1 : 0);
  return { prev: before <= 0, next: after <= 0 };
}

/** The view an address asks for: ?day (the bar's day, else the newest) and ?with (the held day:
 *  a day there is, with 2 days or more; else none). */
export function readView(dates, { day, with: other } = {}) {
  const n = dates.length;
  let at = n - 1;
  if (isDay(day) && dates.includes(day)) at = dates.indexOf(day);
  const held = n >= 2 && isDay(other) ? dates.indexOf(other) : -1;
  return { at: apart(at, held), held };
}

/** The same view on newer files (was: the old dates, now: the new ones): the bar's day by its
 *  date (the newest stays the newest; a day gone: the newest), the held day by its date (gone,
 *  or fewer than 2 days: none). */
export function keepView(was, { at, held }, now) {
  const n = now.length;
  const i = now.indexOf(was[at]);
  const bar = at === was.length - 1 || i < 0 ? n - 1 : i;
  const h = held >= 0 && n >= 2 ? now.indexOf(was[held]) : -1;
  return { at: apart(bar, h), held: h };
}

/* ----------------------------------------------------------------------
   words
   ---------------------------------------------------------------------- */

/** Minutes as '9 hr 36 min', '10 hr', '14 min' (the kit's 'hr' and 'min'); '' for none. */
export function spanWords(mins) {
  if (mins == null || !Number.isFinite(mins)) return '';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (!h) return `${m} min`;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}

/** Daylight in minutes from sunrise and sunset as minutes of the clock (the times the page
 *  prints, their seconds dropped), so it always matches the two times beside it: the clock never
 *  changes between a sunrise and its sunset. null without both, or when the sunset is not after
 *  the sunrise. */
export function daylightMins(rise, set) {
  if (!Number.isFinite(rise) || !Number.isFinite(set) || set <= rise) return null;
  return set - rise;
}

/** The difference between two days in words, from what the table shows. older / newer:
 *  { name, rise, set, length }: the short name, sunrise and sunset as minutes of the clock,
 *  daylight in minutes (null: not known). present: the newer day is today ("has", "is"), else
 *  "had", "was". An unknown part is left out; nothing known, ''. The same sunrise and sunset
 *  is one sentence ("sunrise and sunset are at the same time" reads as one moment). */
export function diffWords({ older, newer, present = false }) {
  const has = present ? 'has' : 'had';
  const is = present ? 'is' : 'was';
  const part = (a, b) => {
    if (a == null || b == null) return null;
    if (a === b) return 'at the same time';
    return `${spanWords(Math.abs(b - a))} ${b > a ? 'later' : 'earlier'}`;
  };
  const rise = part(older.rise, newer.rise);
  const set = part(older.set, newer.set);
  const same = 'at the same time';
  const d = older.length != null && newer.length != null ? newer.length - older.length : null;
  const daylight = d == null ? ''
    : d ? `${newer.name} ${has} ${spanWords(Math.abs(d))} ${d > 0 ? 'more' : 'less'} daylight than ${older.name}`
      : `${newer.name} ${has} the same daylight as ${older.name}`;
  if (rise === same && set === same) {
    return daylight ? `${daylight}, and the same sunrise and sunset.` : `${newer.name} ${has} the same sunrise and sunset as ${older.name}.`;
  }
  const out = daylight ? [`${daylight}.`] : [];
  if (rise && set) out.push(`sunrise ${is} ${rise}, sunset ${set}.`);
  else if (rise) out.push(`sunrise ${is} ${rise}.`);
  else if (set) out.push(`sunset ${is} ${set}.`);
  return out.join(' ');
}

/** What a strip's label adds to the day's short name while comparing (the first that holds).
 *  day: { filled, isToday }; today: it is today; newest: the newest day; lastUpdate: when the
 *  files are old, when their newest colour was ('2 hr ago', or '9:40 pm' on a past day: never
 *  "yesterday · last update yesterday"), else ''. */
export function stripTail(day, { today = false, newest = false, lastUpdate = '' } = {}) {
  if (!day.filled) return today ? ' · no colours yet' : ' · no colours';
  if (newest && lastUpdate) return ` · last update ${lastUpdate}`;
  if (day.isToday) return ' · so far';
  if (day.filled < HALF_DAY) return ' · part of the day';
  return '';
}
