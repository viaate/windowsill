/**
 * windowsill · pages/wrapped-data.js  (wrapped.html)
 * Window Wrapped's numbers (SPEC §10): the periods, the visits in one, and the cards they make.
 * Pure reading and counting: wrapped.js loads the files, wrapped-cards.js draws the cards (and
 * says, through makeDeck's `fit`, how many of a list's rows its card holds with every name whole).
 * Only files the site already publishes:
 *   log.json, individuals.json, sightings/index.json and the month files of the chosen period
 *   only, species.json, sky/index.json (days[]: the day's average colour, sunrise, sunset),
 *   snow/season.json (days[] only: never its badge, never snow_day) and noon/index.json (a
 *   day's weather only: no wide picture is drawn into a card).
 * Periods: this season, this year and all time, each a run of whole months (all time: every
 * file). Two periods that hold the same months and days are one, the longer: the real site's
 * first days are "all time" alone. The year is the calendar year, last year's until jan 15.
 * The page opens on this season (this year from dec 1 to jan 15), or the next longer period
 * while that has fewer than 10 visits.
 * Rules: a person is never a visit; a sighting with no species is the unknown bird (label
 * bird) or the unknown critter: counted in the visits, never in a top, a list or the rarest;
 * a secret not found yet is left out everywhere; a regular's name stays as typed. A "top" or
 * "busiest" card names a winner only when there is one (a tie leaves the card out). The snow
 * card counts what snow.html counts (mornings with snow_fell, their inches added up) and only
 * when the deck's days all fall in the snow season the file holds; the sky's shortest and
 * longest day only from a week of sky days that cover the deck.
 */
import {
  toDate, kcParts, kcDateKey, todayKC, seasonKey, seasonLabel, SEASON_META, TIER_ORDER,
  isHiddenSecret, shownSpecies, speciesShape, isRegular, fmtDate, fmtNum, fmtHour, fmtTime,
} from '../core.js';

export const PERIOD_KEYS = ['season', 'year', 'all'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-\d{2}$/;
const PICTURE = /^media\/[A-Za-z0-9._/-]+\.(jpe?g|png|webp)$/;
const HEX = /^#[0-9a-f]{6}$/i;
const GENERIC = new Set(['unknown-bird', 'unknown-critter']);
const MIN_VISITS = 10;        // a period with fewer opens on the next longer one
const LIST = 5;               // rows in a card's list (top five, new visitors)
const SKY_WEEK = 7;           // sky days it takes to name the shortest and longest day
const CAL_WEEKS = 5;          // the busiest day's calendar: five weeks (or its month, when fuller)
const NEW_ROWS = 4;           // new visitors: four rows at most (the rest are "and N more")
const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september',
  'october', 'november', 'december'];

const pad2 = (n) => String(n).padStart(2, '0');
const list = (v) => (Array.isArray(v) ? v : []);
export const isDay = (s) => typeof s === 'string' && DAY.test(s) && !!toDate(s);
/** A published picture's path (media/...), else null. */
export const picture = (v) => (typeof v === 'string' && PICTURE.test(v) && !v.includes('..') ? v : null);
const dayNo = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 864e5;
};
const fromDayNo = (n) => new Date(n * 864e5).toISOString().slice(0, 10);
/** 0 = sunday ... 6 = saturday, for a 'YYYY-MM-DD'. */
export const weekdayOf = (s) => new Date(dayNo(s) * 864e5).getUTCDay();
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
/** A number from a file, or null (as snow.js reads them: '' and true are not numbers). */
const num = (v) => (v == null || v === '' || typeof v === 'boolean' || !Number.isFinite(Number(v)) ? null : Number(v));
/** Inches the way snow.html writes them: "1.4 in", "2 in". */
const fmtIn = (v) => `${Number(v.toFixed(1))} in`;
/** At least 0.1 in (snow.html's own test before it says an amount). */
const some = (v) => v != null && Math.round(v * 10) > 0;
/** The snow season (july to june) a day is in: '2026-12-04' -> 2026. */
const snowYear = (d) => (Number(d.slice(5, 7)) >= 7 ? Number(d.slice(0, 4)) : Number(d.slice(0, 4)) - 1);
/** The one entry per date (the file's last one, as snow.js and sky.js keep them), oldest first. */
const byDate = (rows) => [...new Map(rows.map((r) => [r.date, r])).values()].sort((a, b) => (a.date < b.date ? -1 : 1));

/* Kansas City's offset is a whole number of hours all year, so every moment in one UTC hour has
   the same KC day and hour: a year of sightings asks Intl at most once an hour. */
const hourCache = new Map();
function kcHour(t) {
  const b = Math.floor(t.getTime() / 36e5);
  let v = hourCache.get(b);
  if (!v) {
    const p = kcParts(t);
    v = { day: `${p.year}-${pad2(p.month)}-${pad2(p.day)}`, hour: p.hour };
    hourCache.set(b, v);
  }
  return v;
}

/* ----------------------------------------------------------------------
   the periods
   ---------------------------------------------------------------------- */

function seasonRange(ref) {
  const key = seasonKey(ref);                  // 'winter-2026'
  if (!key) return null;
  const [name, y] = key.split('-');
  const months = SEASON_META[name]?.months;
  if (!months) return null;
  const yr = Number(y);
  const endYear = months[2] < months[0] ? yr + 1 : yr;
  return {
    key: 'season',
    start: `${yr}-${pad2(months[0])}-01`,
    end: `${endYear}-${pad2(months[2])}-${pad2(daysIn(endYear, months[2]))}`,
    short: SEASON_META[name].label,             // the switch: "winter"
    long: seasonLabel(key),                      // a card: "winter 2026–27"
    slug: key,                                   // a file name: winter-2026
  };
}

function yearRange(ref) {
  const [y, m, d] = ref.split('-').map(Number);
  const year = m === 1 && d <= 15 ? y - 1 : y;
  return { key: 'year', start: `${year}-01-01`, end: `${year}-12-31`, short: String(year), long: String(year), slug: String(year) };
}

const ALL_TIME = { key: 'all', start: '0000-01-01', end: '9999-12-31', short: 'all time', long: 'all time', slug: 'all-time' };

/**
 * What the published files hold, before any month file is read: the periods there are.
 *   readFacts({ log, individuals, index, sky, snow, noon, idx, demo })
 * -> { ref, periods: [{ key, start, end, short, long, slug, visits, months }], same, months,
 *      skyDays, skyFrom, snowDays, snowSeason, firstSnow, noonDays, empty } (periods short to
 *      long; same[key] is the period that key became)
 */
export function readFacts({ log, index, sky, snow, noon, demo }) {
  const ref = (demo && kcDateKey(log?.generated)) || todayKC();
  const months = new Map();
  for (const m of list(index?.months)) {
    const key = String(m?.month ?? '');
    const n = Number(m?.count);
    if (MONTH.test(key) && Number.isFinite(n) && n > 0) months.set(key, (months.get(key) || 0) + Math.round(n));
  }
  const skyDays = byDate(list(sky?.days).filter((d) => isDay(d?.date))).map((d) => ({
    date: d.date,
    avg: HEX.test(String(d.avg ?? '')) ? String(d.avg).toLowerCase() : null,
    rise: toDate(d.sunrise),
    set: toDate(d.sunset),
  }));
  // snow/season.json, its days[] only: the season it holds (july to june) is its newest day's,
  // and that season's first snow is its first morning with snow_fell (the server's first_snow)
  const snowAll = byDate(list(snow?.days).filter((d) => isDay(d?.date)));
  const newest = snowAll[snowAll.length - 1];
  const snowSeason = newest
    ? { start: `${snowYear(newest.date)}-07-01`, end: `${snowYear(newest.date) + 1}-06-30` }
    : null;
  const snowDays = snowAll.filter((d) => snowSeason && d.date >= snowSeason.start).map((d) => ({
    date: d.date,
    fell: d.snow_fell === true,
    newIn: num(d.new_snow_in),
  }));
  const firstSnow = snowDays.find((d) => d.fell)?.date ?? null;
  const noonDays = new Map();
  for (const d of list(noon?.days)) {
    if (isDay(d?.date) && d.weather && typeof d.weather === 'object') noonDays.set(d.date, d.weather);
  }
  const days = new Set([...skyDays.map((d) => d.date), ...snowDays.map((d) => d.date), ...noonDays.keys()]);

  const ranges = [seasonRange(ref), yearRange(ref), ALL_TIME].filter(Boolean);
  const unitsOf = (r) => {
    const u = [];
    for (const m of months.keys()) if (m >= r.start.slice(0, 7) && m <= r.end.slice(0, 7)) u.push(m);
    for (const d of days) if (d >= r.start && d <= r.end) u.push(d);
    return u.sort().join(',');
  };
  const byUnits = new Map();          // the same months and days: the longer period wins
  for (const r of ranges) {
    const u = unitsOf(r);
    if (u) byUnits.set(u, r);
  }
  const kept = new Set(byUnits.values());
  const periods = ranges.filter((r) => kept.has(r)).map((r) => {
    const ms = [...months.keys()].filter((m) => m >= r.start.slice(0, 7) && m <= r.end.slice(0, 7)).sort();
    return { ...r, months: ms, visits: ms.reduce((n, m) => n + months.get(m), 0) };
  });
  const same = {};
  for (const r of ranges) {
    const u = unitsOf(r);
    same[r.key] = u ? byUnits.get(u).key : null;
  }
  return {
    ref, periods, same, months, skyDays, skyFrom: skyDays[0]?.date ?? null, snowDays, snowSeason, firstSnow,
    noonDays, empty: !periods.length,
  };
}

/** The period to open on: the one asked for (?period=), else this season (this year from
 *  dec 1 to jan 15), stepping to a longer one while it has fewer than 10 visits. */
export function pickPeriod(facts, asked) {
  const { periods, same, ref } = facts;
  if (!periods.length) return null;
  const has = (k) => periods.find((p) => p.key === k) ?? null;
  if (PERIOD_KEYS.includes(asked) && same[asked]) return has(same[asked]);
  const [, m, d] = ref.split('-').map(Number);
  const want = m === 12 || (m === 1 && d <= 15) ? 'year' : 'season';
  let p = null;
  for (let i = PERIOD_KEYS.indexOf(want); i < PERIOD_KEYS.length && !p; i++) p = same[PERIOD_KEYS[i]] ? has(same[PERIOD_KEYS[i]]) : null;
  p ??= periods[periods.length - 1];
  while (p.visits < MIN_VISITS && periods.indexOf(p) < periods.length - 1) p = periods[periods.indexOf(p) + 1];
  return p;
}

/* ----------------------------------------------------------------------
   the visits in a period
   ---------------------------------------------------------------------- */

/** The month files' sightings in the period, as the site may show them, oldest first. */
function readRows(docs, period, idx, log) {
  const rows = [];
  const ids = new Set();
  for (const doc of docs) {
    for (const r of list(doc?.sightings)) {
      if (!r || typeof r !== 'object' || r.label === 'person') continue;
      const t = toDate(r.ts);
      if (!t) continue;
      const id = r.id == null ? null : String(r.id);
      if (id && ids.has(id)) continue;          // a sighting is one visit, whatever the files say
      if (id) ids.add(id);
      const { day, hour } = kcHour(t);
      if (day < period.start || day > period.end) continue;
      const species = typeof r.species === 'string' && r.species ? r.species : (r.label === 'bird' ? 'unknown-bird' : 'unknown-critter');
      if (isHiddenSecret(species, idx, log)) continue;
      rows.push({
        id, t, day, hour, species, label: r.label,
        individual: r.individual == null ? null : String(r.individual),
        tier: r.tier, fav: r.fav === true,
        photo: picture(r.photo), thumb: picture(r.thumb),
      });
    }
  }
  return rows.sort((a, b) => a.t - b.t);
}

/** The picture for a species (or a regular) in the period: the log's best one when it is in the
 *  period, else a favourite, else the newest. { photo, thumb } (either may be null). */
function pictureOf(rows, best) {
  const withPic = rows.filter((r) => r.photo || r.thumb);
  const pick = (best?.sighting && withPic.find((r) => r.id === String(best.sighting)))
    || [...withPic].reverse().find((r) => r.fav)
    || withPic[withPic.length - 1];
  if (pick) return { photo: pick.photo || pick.thumb, thumb: pick.thumb || pick.photo };
  return { photo: null, thumb: null };
}

function tierOf(r, idx, log) {
  if (TIER_ORDER.includes(r.tier)) return r.tier;
  const now = log?.species?.[r.species]?.tier_now;
  if (TIER_ORDER.includes(now)) return now;
  return idx.tierFor(r.species, r.day);
}

const plural = (n, one, many = `${one}s`) => `${fmtNum(n)} ${n === 1 ? one : many}`;

/** A tier as its card's tag says it, ended: a found secret "secret!" (the kit's tag), the
 *  others "rare." */
const tierWords = (t) => (t === 'secret' ? 'secret!' : `${t}.`);

/** A day key as the cards say it: 'tue, dec 1' (the year only when it is not this one). */
const dayWords = (d, opts) => fmtDate(d, opts);

/** "nov 11 – dec 2, 2026" (years on both ends when they differ). */
export function rangeWords(first, last) {
  if (!first) return '';
  const y1 = first.slice(0, 4);
  const y2 = last.slice(0, 4);
  const a = fmtDate(first, { weekday: false, year: false });
  const b = fmtDate(last, { weekday: false, year: false });
  if (first === last) return `${a}, ${y1}`;
  return y1 === y2 ? `${a} – ${b}, ${y2}` : `${a}, ${y1} – ${b}, ${y2}`;
}

/** "9 hr 36 min", "10 hr": the sky page's words (sky.js lengthText), the minutes rounded first. */
function lengthWords(min) {
  const t = Math.round(min);
  const h = Math.floor(t / 60);
  const m = t % 60;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}

/** The one key whose count is above every other's and at least `least`, else null (a tie
 *  names no winner). counts: [[key, n], ...]. */
function winner(counts, least = 1) {
  let best = null;
  let next = 0;
  for (const [key, n] of counts) {
    if (!best || n > best.n) {
      if (best) next = Math.max(next, best.n);
      best = { key, n };
    } else next = Math.max(next, n);
  }
  return best && best.n >= least && best.n > next ? best : null;
}

/**
 * The deck for a period: its cards in order, each only when it has something to say.
 *   makeDeck(facts, period, monthDocs, { idx, log, individuals, demo, fit })
 * A card: { key, kind, title, say (its words, for its aria-label), ... what it draws }.
 * fit: wrapped-cards.js fitList, asked once the kit's fonts are in (how many of a list's rows its
 * card holds with every name whole); without it a list keeps all its rows.
 */
export function makeDeck(facts, period, docs, { idx, log, individuals, demo, fit = null }) {
  const rows = readRows(docs, period, idx, log);
  const named = (id) => !GENERIC.has(id) && !idx.byId.get(id)?.generic && shownSpecies(id, idx, log) != null;
  const nameOf = (id) => shownSpecies(id, idx, log);
  const shapeOf = (id) => speciesShape(id, idx, true);
  const isBird = (r) => {
    const g = idx.byId.get(r.species)?.group;
    return g ? g === 'bird' : r.label === 'bird';
  };
  const inPeriod = (d) => d >= period.start && d <= period.end;
  /* a list's row with its count, and how many of a list's rows its card holds */
  const countRow = (s) => ({ name: s.name, shape: s.shape, thumb: s.thumb, right: fmtNum(s.n) });
  const fits = (rows, opts) => (fit ? fit(rows, opts) : rows.length);

  /* the counts */
  const visits = rows.length;
  const birds = rows.filter(isBird).length;
  const critters = visits - birds;
  const perSpecies = new Map();
  for (const r of rows) {
    if (!named(r.species)) continue;
    let s = perSpecies.get(r.species);
    if (!s) perSpecies.set(r.species, s = { id: r.species, n: 0, rows: [] });
    s.n++;
    s.rows.push(r);
  }
  const ranked = [...perSpecies.values()].sort((a, b) => b.n - a.n || a.rows[0].t - b.rows[0].t);
  for (const s of ranked) {
    s.name = nameOf(s.id);
    s.shape = shapeOf(s.id);
    Object.assign(s, pictureOf(s.rows, log?.species?.[s.id]?.best));
  }
  const perDay = new Map();
  for (const r of rows) perDay.set(r.day, (perDay.get(r.day) || 0) + 1);
  const hours = Array(24).fill(0);
  for (const r of rows) hours[r.hour]++;

  const skyDays = facts.skyDays.filter((d) => inPeriod(d.date));
  const snowDays = facts.snowDays.filter((d) => inPeriod(d.date));
  const noonIn = [...facts.noonDays.keys()].filter(inPeriod);
  const dataDays = [...perDay.keys(), ...skyDays.map((d) => d.date), ...snowDays.map((d) => d.date), ...noonIn].sort();
  const first = dataDays[0] ?? null;
  const last = dataDays[dataDays.length - 1] ?? null;
  const range = rangeWords(first, last);

  const cards = [];
  const add = (card) => cards.push(card);

  /* cover */
  add({
    key: 'cover', kind: 'cover', title: 'windowsill wrapped',
    period: period.long, range,
    say: `windowsill wrapped. ${period.long}. ${range}. kansas city.`,
  });

  /* visits (kinds only when a visit has a species' name) */
  if (visits > 0) {
    const days = perDay.size;
    const stats = [
      birds ? ['birds', birds] : null,
      critters ? ['critters', critters] : null,
      ranked.length ? ['kinds', ranked.length] : null,
      ['days', days],
    ].filter(Boolean);
    add({
      key: 'visits', kind: 'visits', title: 'visits', visits, stats,
      say: `${plural(visits, 'visit')}. ${stats.map(([k, n]) => `${k} ${fmtNum(n)}`).join(', ')}.`,
    });
  }

  /* top visitor: only a kind seen more often than every other (a tie leaves the card out; the
     top five then shows the shared counts) */
  const top = winner(ranked.map((s) => [s, s.n]))?.key;
  if (top) {
    const tier = tierOf(top.rows[top.rows.length - 1], idx, log);
    add({
      key: 'top-visitor', kind: 'photo', title: 'top visitor',
      name: top.name, shape: top.shape, photo: top.photo, tier,
      lines: [`seen ${plural(top.n, 'time')}`],
      say: `top visitor: ${top.name}, seen ${plural(top.n, 'time')}. ${tierWords(tier)}`,
    });
  }

  /* top five: as many of the five as the card holds with every name whole, never under three (a
     long name takes more lines: the card is then a top four or a top three) */
  if (ranked.length >= 3) {
    const five = ranked.slice(0, LIST);
    const shown = five.slice(0, fits(five.map(countRow), { title: 'top five', least: 3 }));
    add({
      key: 'top-five', kind: 'list', title: `top ${shown.length === 5 ? 'five' : shown.length === 4 ? 'four' : 'three'}`,
      rows: shown.map(countRow),
      say: `top ${shown.length}: ${shown.map((s, i) => `${i + 1}, ${s.name}, ${plural(s.n, 'visit')}`).join('. ')}.`,
    });
  }

  /* busiest hour: one hour above every other, with 2 visits or more (a tie names none) */
  const peak = visits >= 5 ? winner(hours.map((n, h) => [h, n]), 2) : null;
  if (peak) {
    const h = peak.key;
    // the hours under the bars: the card draws these words (one that would touch is left out).
    // 6 am and 6 pm: "noon" between them would sit 1 ap from both in the kit's Pixelify (six
    // bars are 24 ap, each word 22-23 ap wide), so it was never drawn and must not be said
    const axis = [6, 18].map((x) => [x, fmtHour(x)]);
    add({
      key: 'busiest-hour', kind: 'hour', title: 'busiest hour', hour: h, hours, axis,
      big: fmtHour(h), lines: [plural(hours[h], 'visit')],
      say: `busiest hour: ${fmtHour(h)}, ${plural(hours[h], 'visit')} in that hour.`
        + ` a bar for each hour, ${axis.map(([, w]) => w).join(', ').replace(/, ([^,]*)$/, ' and $1')} marked.`,
    });
  }

  /* busiest day: one day above every other, with 2 visits or more */
  const top1 = visits >= 5 && perDay.size >= 2 ? winner([...perDay], 2) : null;
  if (top1) {
    const best = { day: top1.key, n: top1.n };
    const weather = facts.noonDays.get(best.day) ?? null;
    const temp = Number(weather?.temp_f);
    const sky = weather && Number.isFinite(temp)
      ? `${Math.round(temp)}° at noon${weather.text ? `, ${String(weather.text).trim().toLowerCase()}` : ''}`
      : '';
    const visitDays = [...perDay.keys()].sort();
    const from = visitDays[0];
    const to = visitDays[visitDays.length - 1];
    const count = (a, b) => visitDays.filter((d) => d >= a && d <= b).length;
    // the card's calendar: the five weeks round the busiest day that hold the most days with
    // visits (then the fewest days outside the log, the fewest after its last day, the busiest
    // day nearest the middle week), or the day's own month when that holds as many
    const sunday = dayNo(best.day) - weekdayOf(best.day);
    const rank = (c) => [-c.n, c.before + c.after, c.after, c.mid];
    const better = (a, b) => {
      const x = rank(a);
      const y = rank(b);
      const i = x.findIndex((v, k) => v !== y[k]);
      return i >= 0 && x[i] < y[i];
    };
    let cal = null;
    for (let j = 0; j < CAL_WEEKS; j++) {
      const s = sunday - 7 * j;
      const e = s + 7 * CAL_WEEKS - 1;
      const c = { from: fromDayNo(s), to: fromDayNo(e), month: false };
      c.n = count(c.from, c.to);
      c.before = Math.max(0, dayNo(from) - s);
      c.after = Math.max(0, e - dayNo(to));
      c.mid = Math.abs(j - Math.floor(CAL_WEEKS / 2));
      if (!cal || better(c, cal)) cal = c;
    }
    const [yy, mm] = best.day.split('-').map(Number);
    const month = { from: `${yy}-${pad2(mm)}-01`, to: `${yy}-${pad2(mm)}-${pad2(daysIn(yy, mm))}`, month: true };
    month.n = count(month.from, month.to);
    if (month.n >= cal.n) cal = month;
    const calWords = cal.month
      ? `${MONTH_NAMES[mm - 1]}: ${plural(cal.n, 'day')} with visits.`
      : `${fmtDate(cal.from, { weekday: false })} to ${fmtDate(cal.to, { weekday: false })}: ${plural(cal.n, 'day')} with visits.`;
    add({
      key: 'busiest-day', kind: 'day', title: 'busiest day',
      big: dayWords(best.day, { year: 'auto' }), line: plural(best.n, 'visit'),
      weather: sky ? weather : null, weatherLine: sky,
      day: best.day, perDay, from, to, cal,
      say: `busiest day: ${fmtDate(best.day, { year: true })}, ${plural(best.n, 'visit')}.${sky ? ` ${sky}.` : ''} ${calWords}`,
    });
  }

  /* rarest visit: the rarest tier seen (uncommon or rarer); of the kinds at that tier the one
     seen least in the period, then the first; its first visit */
  let rare = null;
  for (const r of rows) {
    if (!named(r.species)) continue;
    const t = tierOf(r, idx, log);
    const rank = TIER_ORDER.indexOf(t);
    if (rank < 1) continue;
    const n = perSpecies.get(r.species).n;
    if (!rare || rank > rare.rank || (rank === rare.rank && n < rare.n)) rare = { r, t, rank, n };
  }
  if (rare) {
    const s = perSpecies.get(rare.r.species);
    const pic = rare.r.photo || rare.r.thumb ? { photo: rare.r.photo || rare.r.thumb } : { photo: s.photo };
    const when = [fmtDate(rare.r.t, { year: 'auto' }), fmtTime(rare.r.t)];
    add({
      key: 'rarest', kind: 'photo', title: 'rarest visit',
      name: s.name, shape: s.shape, photo: pic.photo, tier: rare.t, lines: when, join: ' · ',
      say: `rarest visit: ${s.name}, ${tierWords(rare.t)} ${when.join(', ')}.`,
    });
  }

  /* new visitors: kinds seen here for the first time ever in this period (not in "all time",
     and only when there are visits from before it). A row holds a name in its lines and its
     date: up to four rows, as many as the card holds with every name whole; the rest are "and
     N more" (named in the card's words) */
  const earlier = [...facts.months.keys()].some((m) => m < period.start.slice(0, 7));
  if (period.key !== 'all' && earlier) {
    const fresh = ranked.filter((s) => {
      const f = kcDateKey(log?.species?.[s.id]?.first);
      return f && inPeriod(f);
    }).sort((a, b) => a.rows[0].t - b.rows[0].t);
    if (fresh.length) {
      const date = (s) => fmtDate(s.rows[0].day, { weekday: false, year: false });
      const dateRow = (s) => ({ name: s.name, shape: s.shape, thumb: s.thumb, right: date(s) });
      const four = fresh.slice(0, NEW_ROWS);
      const shown = four.slice(0, fits(four.map(dateRow), {
        title: 'new visitors', sub: true, fold: true, more: fresh.length - four.length,
      }));
      const more = fresh.length - shown.length;
      add({
        key: 'new', kind: 'list', title: 'new visitors',
        rows: shown.map(dateRow), more,
        say: `new visitors, seen here for the first time: ${shown.map((s) => `${s.name}, ${date(s)}`).join('. ')}.`
          + `${more ? ` and ${fmtNum(more)} more: ${fresh.slice(shown.length).map((s) => s.name).join(', ')}.` : ''}`,
      });
    }
  }

  /* top regular: one regular seen more often than every other, twice or more */
  const regulars = list(individuals?.individuals).filter(isRegular);
  if (regulars.length) {
    const count = new Map();
    for (const r of rows) if (r.individual) count.set(r.individual, (count.get(r.individual) || 0) + 1);
    const best = winner(regulars
      .filter((g) => !isHiddenSecret(g.species, idx, log))
      .map((g) => [g, count.get(String(g.id)) || 0]), 2);
    if (best) {
      const g = best.key;
      const name = g.name.trim();
      const sp = typeof g.species === 'string' ? nameOf(g.species) : null;
      const mine = rows.filter((r) => r.individual === String(g.id));
      const pic = picture(g.cover?.photo) || picture(g.cover?.thumb) || pictureOf(mine, null).photo;
      add({
        key: 'regular', kind: 'regular', title: 'top regular',
        name, color: HEX.test(String(g.color ?? '')) ? g.color : null, species: sp,
        shape: sp ? shapeOf(g.species) : 'songbird', photo: pic, visits: best.n,
        say: `top regular: ${name}${sp ? `, ${/^[aeiou]/.test(sp) ? 'an' : 'a'} ${sp}` : ''}. ${plural(best.n, 'visit')}.`,
      });
    }
  }

  /* critters: the visits and the kinds seen most (three at most, as many as the card holds with
     every name whole) */
  if (critters >= 2) {
    const three = ranked.filter((s) => !isBird(s.rows[0])).slice(0, 3);
    const kinds = three.slice(0, three.length ? fits(three.map(countRow), { kind: 'critters', title: 'critters', visits: critters }) : 0);
    add({
      key: 'critters', kind: 'critters', title: 'critters', visits: critters,
      rows: kinds.map(countRow),
      say: `critters: ${plural(critters, 'visit')}.${kinds.length ? ` ${kinds.map((s) => `${s.name}, ${fmtNum(s.n)}`).join('. ')}.` : ''}`,
    });
  }

  /* the sky: a swatch or a stripe of each day's average colour. Its shortest and longest day
     only from a week of sky days that cover the whole deck (the sky file starting on its first
     day or before), else the newest day's sunrise and sunset */
  const coloured = skyDays.filter((d) => d.avg);
  if (coloured.length) {
    const lit = skyDays.filter((d) => d.rise && d.set && d.set > d.rise)
      .map((d) => ({ date: d.date, min: (d.set - d.rise) / 6e4, rise: d.rise, set: d.set }));
    let notes = [];
    let noteWords = '';
    if (lit.length >= SKY_WEEK && facts.skyFrom && first >= facts.skyFrom) {
      const short = lit.reduce((a, b) => (b.min < a.min ? b : a));
      const long = lit.reduce((a, b) => (b.min > a.min ? b : a));
      notes = lengthWords(short.min) === lengthWords(long.min)
        ? [['daylight', lengthWords(short.min)]]
        : [['shortest day', lengthWords(short.min)], ['longest day', lengthWords(long.min)]];
      noteWords = `${notes.map(([k, v]) => `${k} ${v}`).join(', ')}.`;
    } else if (lit.length) {
      const day = lit[lit.length - 1];
      notes = [['sunrise', fmtTime(day.rise)], ['sunset', fmtTime(day.set)]];
      noteWords = `${fmtDate(day.date, { weekday: false })}: ${notes.map(([k, v]) => `${k} ${v}`).join(', ')}.`;
    }
    const from = coloured[0].date;
    const to = coloured[coloured.length - 1].date;
    const span = from === to
      ? `on ${fmtDate(from, { weekday: false })}`
      : `from ${fmtDate(from, { weekday: false })} to ${fmtDate(to, { weekday: false })}`;
    add({
      key: 'sky', kind: 'sky', title: 'the sky', line: 'a colour a day',
      days: coloured, from, to, notes,
      say: `the sky, a colour a day: ${plural(coloured.length, 'day')}, ${span}.${noteWords ? ` ${noteWords}` : ''}`,
    });
  }

  /* snow: what snow.html counts (mornings with snow_fell, their inches added up and rounded
     once), and only when the deck's days all fall in the snow season the file holds */
  const season = facts.snowSeason;
  const snowy = snowDays.filter((d) => d.fell);
  if (snowy.length && season && first >= season.start && last <= season.end) {
    const amounts = snowy.filter((d) => d.newIn != null && d.newIn > 0);
    const total = amounts.reduce((n, d) => n + d.newIn, 0);
    const most = amounts.reduce((a, b) => (!a || b.newIn > a.newIn ? b : a), null);
    const stats = [
      facts.firstSnow && inPeriod(facts.firstSnow) ? ['first snow', fmtDate(facts.firstSnow, { weekday: false, year: false })] : null,
      snowy.length >= 2 && most && some(most.newIn) ? ['most in a day', fmtIn(most.newIn)] : null,
      ['snowy days', fmtNum(snowy.length)],
    ].filter(Boolean);
    const big = some(total) ? fmtIn(total) : 'snow fell';
    add({
      key: 'snow', kind: 'snow', title: 'snow', big, stats,
      say: `snow: ${some(total) ? `${big} fell` : big}. ${stats.map(([k, v]) => `${k} ${v}`).join(', ')}.`,
    });
  }

  /* the end */
  add({
    key: 'end', kind: 'end', title: visits ? 'see you at the window' : 'no visitors yet.',
    visits, period: period.long, range,
    say: visits
      ? `see you at the window. ${range}. windowsill, kansas city.`
      : 'no visitors yet. they will show up here. windowsill, kansas city.',
  });

  return { cards, rows: rows.length, demo, period };
}

/** The days from `from` to `to` (both 'YYYY-MM-DD'), in order. */
export function daysBetween(from, to) {
  const out = [];
  for (let n = dayNo(from), end = dayNo(to); n <= end && out.length < 400; n++) out.push(fromDayNo(n));
  return out;
}
