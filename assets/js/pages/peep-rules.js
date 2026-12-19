/**
 * windowsill · pages/peep-rules.js
 * pixel peep's rules with nothing of the page in them (no DOM, no storage, no clock of their
 * own), so node can check them: tools/dev/peep_rules.test.mjs. pages/peep.js draws them.
 *
 *   a bird      in the logbook (log.json), a bird with a name (never unknown-bird), not a secret,
 *               with its photo (best.thumb), seen first before the day
 *   ready       8 such birds: the game starts the day after the 8th kind came (that day is #1)
 *   the bird    each kansas city day, the bird with the highest hashSeed('peep|day|id'), never
 *               one of the last 7 days' (fewer while there are few): the same bird for everyone
 *   the tray    the bird and 7 others from species.json, birds here this season, feeder birds
 *               first, 2 of the same shape and 2 from the logbook where there are, by name
 *   the steps   6, 9, 16, 24 and 48 cells across, then 144 (one cell per art pixel, as a pixel
 *               photo shows): each wrong pick shows the next one. 6 picks in all
 *   the score   "3/6" (named on the 3rd pick) or "x/6"; the streak counts days in a row named
 *   the share   "pixel peep #12 - 3/6 - streak 5" (plain letters, no link, no emoji)
 *   saved       { v, days: { 'YYYY-MM-DD': { n, pick, img, photo, slots, guesses, done, step } },
 *               streak: { count, best, last }, played, named }, 60 days kept. A game is kept on
 *               top of the copy as it is saved now (keepGame): another tab may have played since
 */

export const STEPS = Object.freeze([6, 9, 16, 24, 48]);   // cells across, a step per wrong pick
export const SIZE = 144;      // the mosaic in art pixels: every step divides it
export const WORK = 288;      // the square the photo is read at: every step divides it too
export const GUESSES = 6;     // picks in a game (the 6th sees all 144 pixels)
export const READY = 8;       // kinds of bird before the first game
export const CHOICES = 8;     // names in the tray
export const NO_REPEAT = 7;   // days before a bird can be the answer again
export const KEEP_DAYS = 60;  // saved games kept this long
export const TZ = 'America/Chicago';

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/* ----------------------------------------------------------------------
   seeds: the same numbers on every device
   ---------------------------------------------------------------------- */

/** FNV-1a: text -> a whole number 0 .. 2^32 - 1. */
export function hashSeed(text) {
  let h = 0x811c9dc5;
  for (const ch of String(text)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32: a seed (number or text) -> a function giving 0 <= x < 1, the same run each time. */
export function rng(seed) {
  let a = typeof seed === 'number' ? seed >>> 0 : hashSeed(seed);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher-Yates with the seeded rng: a new list, the old one untouched. */
export function shuffle(list, rand) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/* ----------------------------------------------------------------------
   days: 'YYYY-MM-DD' in kansas city
   ---------------------------------------------------------------------- */

const formats = new Map();
function partsOf(x, tz) {
  const d = x instanceof Date ? x : new Date(typeof x === 'number' ? x : String(x));
  if (Number.isNaN(d.getTime())) return null;
  let f = formats.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    });
    formats.set(tz, f);
  }
  const p = {};
  for (const part of f.formatToParts(d)) p[part.type] = part.value;
  return p;
}

/** A real calendar day? ('2026-02-30' is not) */
export function isDay(s) {
  const m = DAY.exec(String(s ?? ''));
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

/** The kansas city day of a moment (ISO text, Date, ms): '2026-12-03'. A bare day stays as it
 *  is. '' for nothing or no real moment. */
export function dayKey(x, tz = TZ) {
  if (x == null || x === '' || typeof x === 'boolean') return '';
  if (typeof x === 'string' && DAY.test(x.trim())) return isDay(x.trim()) ? x.trim() : '';
  const p = partsOf(x, tz);
  return p ? `${p.year}-${p.month}-${p.day}` : '';
}

/** '2026-12-31' + 1 -> '2027-01-01' */
export function addDays(day, n) {
  const m = DAY.exec(day);
  if (!m) return '';
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + n)).toISOString().slice(0, 10);
}

/** Days from a to b ('2026-12-01', '2026-12-03' -> 2). */
export function daysBetween(a, b) {
  const ma = DAY.exec(a);
  const mb = DAY.exec(b);
  if (!ma || !mb) return NaN;
  return Math.round((Date.UTC(+mb[1], +mb[2] - 1, +mb[3]) - Date.UTC(+ma[1], +ma[2] - 1, +ma[3])) / 864e5);
}

/** The season of a day, as species.json's abundance names them. */
export function seasonOf(day) {
  const month = Number(String(day).slice(5, 7));
  if (month === 12 || month <= 2) return 'winter';
  if (month <= 5) return 'spring';
  if (month <= 8) return 'summer';
  return 'fall';
}

/* ----------------------------------------------------------------------
   the birds that can be the answer
   ---------------------------------------------------------------------- */

const media = (p) => (typeof p === 'string' && p.trim().startsWith('media/') && !p.includes('..') ? p.trim() : null);

/** Can this logbook entry be a day's bird? sp: its species.json row (undefined when it has none). */
export function playable(id, entry, sp) {
  if (!entry || typeof entry !== 'object' || !sp || typeof sp !== 'object') return false;
  if (sp.group !== 'bird' || sp.generic || sp.secret_candidate || sp.missing) return false;
  if (/^unknown-/.test(String(id))) return false;
  if (entry.secret === true) return false;
  return !!media(entry.best?.thumb);
}

/** Every bird that can be the answer, first seen first: [{ id, first, thumb, photo }].
 *  byId: Map of species.json rows (core's speciesIndex().byId). */
export function candidates(log, byId, tz = TZ) {
  const all = log?.species && typeof log.species === 'object' ? log.species : {};
  const out = [];
  for (const id of Object.keys(all)) {
    const e = all[id];
    if (!playable(id, e, byId?.get?.(id))) continue;
    const first = dayKey(e.first, tz);
    if (!first) continue;
    out.push({ id, first, thumb: media(e.best.thumb), photo: media(e.best.photo) });
  }
  return out.sort((a, b) => (a.first < b.first ? -1 : a.first > b.first ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** The birds that count on a day: first seen before it. */
export const eligibleOn = (list, day) => list.filter((c) => c.first < day);

/** The first day with a game: the day after the 8th kind came. null with fewer than 8. */
export function firstReady(list) {
  return list.length >= READY ? addDays(list[READY - 1].first, 1) : null;
}

/** The day's bird: { n, day, id, thumb, photo, history } (history: every day's bird id from #1),
 *  or null before the first game. Walked from #1 so a bird never comes back within 7 days. */
export function birdOfDay(list, day) {
  const start = firstReady(list);
  if (!start || !isDay(day) || day < start) return null;
  const history = [];
  let bird = null;
  for (let d = start; d <= day; d = addDays(d, 1)) {
    const pool = eligibleOn(list, d);
    const window = Math.min(NO_REPEAT, pool.length - 1);
    const recent = new Set(window > 0 ? history.slice(-window) : []);
    let best = null;
    let bestH = -1;
    for (const c of pool) {
      if (recent.has(c.id)) continue;
      const h = hashSeed(`peep|${d}|${c.id}`);
      if (h > bestH || (h === bestH && c.id < best.id)) {
        best = c;
        bestH = h;
      }
    }
    bird = best;
    history.push(best.id);
  }
  return { n: history.length, day, id: bird.id, thumb: bird.thumb, photo: bird.photo, history };
}

/** How the wait stands before the first game: { count, startsOn } (startsOn: the first game's
 *  day once 8 kinds have come, else null). count is the birds that can be the answer (a found
 *  secret or a kind with no photo is in the logbook but never counts here). */
export function waiting(list) {
  return { count: list.length, startsOn: firstReady(list) };
}

/** The wait's line: what the game is and when it starts, true to what count counts. */
export function waitLine(count) {
  return count >= READY
    ? `${READY} kinds of bird have visited. the first bird to name comes tomorrow.`
    : `name the day's bird from a few big pixels. it starts once there are ${READY} kinds of bird to guess.`;
}

/* ----------------------------------------------------------------------
   the tray: the bird and 7 other names
   ---------------------------------------------------------------------- */

/** The 8 names for a day's bird, sorted by name: ids. idx: { species (species.json's birds,
 *  no secret candidates), label(id) }. Never a secret, an unknown, or a bird away this season
 *  (one in the logbook is never away); feeder birds first; at least 2 of the answer's shape and
 *  2 from the logbook when there are that many. The same 8 for everyone on that day. */
export function choicesFor(answerId, day, idx, log) {
  const label = (id) => String(idx?.label?.(id) ?? id);
  const logged = log?.species && typeof log.species === 'object' ? log.species : {};
  const inLog = (id) => Object.hasOwn(logged, id) && !!logged[id] && typeof logged[id] === 'object' && logged[id].secret !== true;
  const answer = (idx?.species || []).find((s) => s?.id === answerId) ?? idx?.byId?.get?.(answerId) ?? null;
  const season = seasonOf(day);
  const names = new Set([label(answerId)]);
  const pool = [];
  for (const s of idx?.species || []) {
    if (!s || typeof s !== 'object' || s.id === answerId) continue;
    if (s.group !== 'bird' || s.generic || s.secret_candidate || /^unknown-/.test(String(s.id))) continue;
    if (logged[s.id]?.secret === true) continue;
    if (!inLog(s.id) && s.abundance?.[season] === 'absent') continue;
    const name = label(s.id);
    if (names.has(name)) continue;     // two rows with one name would read as one choice
    names.add(name);
    pool.push(s);
  }
  const rand = rng(`peep|${day}|${answerId}`);
  const order = [...shuffle(pool.filter((s) => s.feeder === true), rand), ...shuffle(pool.filter((s) => s.feeder !== true), rand)];
  const picked = [];
  const take = (s) => {
    if (picked.length < CHOICES - 1 && !picked.includes(s)) picked.push(s);
  };
  order.filter((s) => answer && s.shape === answer.shape).slice(0, 2).forEach(take);
  order.filter((s) => inLog(s.id) && !picked.includes(s)).slice(0, 2).forEach(take);
  order.forEach(take);
  const ids = [answerId, ...picked.map((s) => s.id)];
  return ids.sort((a, b) => (label(a) < label(b) ? -1 : label(a) > label(b) ? 1 : 0));
}

/* ----------------------------------------------------------------------
   a game: picks, steps, score, words
   ---------------------------------------------------------------------- */

/** Cells across at a step (0-4), one per art pixel (SIZE) from step 5. */
export const cellsAt = (step) => (step < STEPS.length ? STEPS[Math.max(0, step)] : SIZE);

/** Where a game is: { won, lost, done, wrong, step, picks }. */
export function stateOf(guesses, answerId) {
  const list = Array.isArray(guesses) ? guesses : [];
  const won = list.includes(answerId);
  const lost = !won && list.length >= GUESSES;
  const wrong = list.filter((g) => g !== answerId).length;
  return { won, lost, done: won || lost, wrong, step: Math.min(wrong, GUESSES - 1), picks: list.length };
}

/** The plaque while a game goes on: "pick 3 / 6" (the pick to come). */
export function pickWords(guesses, answerId) {
  return `pick ${Math.min(stateOf(guesses, answerId).picks + 1, GUESSES)} / ${GUESSES}`;
}

/** "3/6", "x/6" for a game that got away, '' while it goes on. */
export function scoreText(guesses, answerId) {
  const s = stateOf(guesses, answerId);
  if (!s.done) return '';
  return s.won ? `${guesses.indexOf(answerId) + 1}/${GUESSES}` : `x/${GUESSES}`;
}

/** The line to share: "pixel peep #12 - 3/6 - streak 5". Plain letters only. */
export function shareLine(n, guesses, answerId, streak) {
  return `pixel peep #${n} - ${scoreText(guesses, answerId) || `-/${GUESSES}`} - streak ${Math.max(0, streak | 0)}`;
}

/** 'a' or 'an' before a bird's name ("an american robin", "a european starling"). */
export function article(name) {
  const s = String(name ?? '').trim().toLowerCase();
  if (/^(eu|uni|use|one)/.test(s)) return 'a';
  return /^[aeiou]/.test(s) ? 'an' : 'a';
}

/** What a step shows, in words: "6 pixels" ... "48 pixels", "144 pixels" (the last step is the
 *  photo at one cell per art pixel: the site's own "pixel" look, never called "clear"). */
export const stepWords = (step) => `${cellsAt(step)} pixels`;

/** Said after a wrong pick: "not a blue jay. 9 pixels now." */
export function wrongLine(name, step) {
  const now = step < STEPS.length ? `${STEPS[step]} pixels now.` : `last pick, ${SIZE} pixels.`;
  return `not ${article(name)} ${name}. ${now}`;
}

/** "it was a dark-eyed junco." */
export const itWas = (name) => `it was ${article(name)} ${name}.`;

/* ----------------------------------------------------------------------
   the mosaic: the photo as n x n flat cells
   ---------------------------------------------------------------------- */

/** RGBA bytes of a w x h picture -> n x n cells, row by row, each [r, g, b]: the average of its
 *  square of the picture's middle square (every cell the same size when n divides the side). */
export function mosaic(data, w, h, n) {
  const side = Math.min(w, h);
  const x0 = Math.floor((w - side) / 2);
  const y0 = Math.floor((h - side) / 2);
  const out = new Array(n * n);
  for (let cy = 0; cy < n; cy++) {
    const ya = y0 + Math.floor((cy * side) / n);
    const yb = Math.max(ya + 1, y0 + Math.floor(((cy + 1) * side) / n));
    for (let cx = 0; cx < n; cx++) {
      const xa = x0 + Math.floor((cx * side) / n);
      const xb = Math.max(xa + 1, x0 + Math.floor(((cx + 1) * side) / n));
      let r = 0;
      let g = 0;
      let b = 0;
      let k = 0;
      for (let y = ya; y < yb; y++) {
        for (let x = xa; x < xb; x++) {
          const i = (y * w + x) * 4;
          r += data[i];
          g += data[i + 1];
          b += data[i + 2];
          k++;
        }
      }
      out[cy * n + cx] = [Math.round(r / k), Math.round(g / k), Math.round(b / k)];
    }
  }
  return out;
}

/* ----------------------------------------------------------------------
   the streak and the saved games
   ---------------------------------------------------------------------- */

export const blankSave = () => ({ v: 1, days: {}, streak: { count: 0, best: 0, last: '' }, played: 0, named: 0 });

const whole = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);
const ids = (list, max) => (Array.isArray(list) ? [...new Set(list.filter((x) => typeof x === 'string' && x))].slice(0, max) : null);

/** What core.store gave back, checked: anything odd is dropped, never trusted. Days outside the
 *  last 60 (or after today: a clock set back) go. */
export function readSave(raw, today) {
  const save = blankSave();
  if (!raw || typeof raw !== 'object' || raw.v !== 1) return save;
  const from = isDay(today) ? addDays(today, -KEEP_DAYS) : '';
  for (const [day, r] of Object.entries(raw.days && typeof raw.days === 'object' ? raw.days : {})) {
    if (!isDay(day) || !r || typeof r !== 'object') continue;
    if (from && (day < from || day > today)) continue;
    const slots = ids(r.slots, CHOICES);
    const guesses = ids(r.guesses, GUESSES);
    if (!Number.isInteger(r.n) || r.n < 1 || typeof r.pick !== 'string' || !r.pick || !slots || !slots.includes(r.pick) || !guesses) continue;
    if (guesses.some((g) => !slots.includes(g))) continue;
    const s = stateOf(guesses, r.pick);
    // nothing after the right pick
    if (s.won && guesses.indexOf(r.pick) !== guesses.length - 1) continue;
    save.days[day] = { n: r.n, pick: r.pick, img: media(r.img), photo: media(r.photo), slots, guesses, done: s.done, step: s.step };
  }
  const st = raw.streak && typeof raw.streak === 'object' ? raw.streak : {};
  save.streak = { count: whole(st.count), best: Math.max(whole(st.best), whole(st.count)), last: isDay(st.last) ? st.last : '' };
  save.played = whole(raw.played);
  save.named = Math.min(whole(raw.named), save.played);
  return save;
}

/** A game just ended (won or not): the streak, played and named move on. A day older than the
 *  streak's last named day counts as played but leaves the streak as it is. Changes save. */
export function finishDay(save, day, won) {
  const s = save.streak;
  save.played += 1;
  if (won) save.named += 1;
  if (s.last && day <= s.last) return save;
  if (won) {
    s.count = s.last === addDays(day, -1) ? s.count + 1 : 1;
    s.last = day;
    s.best = Math.max(s.best, s.count);
  } else {
    s.count = 0;
  }
  return save;
}

/** One day's game kept on top of the saved games as they are now (read them from the store
 *  first: another tab may have played since this one read them). The day's game goes in, and a
 *  game that ends with it moves the streak on, once. Every other day, the streak and the counts
 *  stay as saved. A game only moves on from the saved one: when the saved game is already over,
 *  or has picks this one lacks (made in another tab), it stands, nothing changes and the answer
 *  is false (show the saved game). Changes save. */
export function keepGame(save, day, rec) {
  const was = save.days[day];
  if (was) {
    if (stateOf(was.guesses, was.pick).done) return false;
    if (was.pick !== rec.pick || was.guesses.some((g, i) => rec.guesses[i] !== g)) return false;
  }
  const s = stateOf(rec.guesses, rec.pick);
  save.days[day] = { ...rec, guesses: [...rec.guesses], slots: [...rec.slots], done: s.done, step: s.step };
  if (s.done) finishDay(save, day, s.won);
  return true;
}

/** The streak as it stands today: its count while its last named day is today or yesterday. */
export function shownStreak(save, today) {
  const s = save?.streak;
  if (!s || !s.count) return 0;
  return s.last === today || s.last === addDays(today, -1) ? s.count : 0;
}

/* ----------------------------------------------------------------------
   the wait for the next bird
   ---------------------------------------------------------------------- */

/** Milliseconds from now until the kansas city day turns over (23 or 25 hour days too). */
export function msToNextDay(now = Date.now(), tz = TZ) {
  const t = typeof now === 'number' ? now : new Date(now).getTime();
  const today = dayKey(t, tz);
  let lo = 0;
  let hi = 26 * 3600e3;
  while (hi - lo > 1000) {
    const mid = Math.floor((lo + hi) / 2);
    if (dayKey(t + mid, tz) === today) lo = mid;
    else hi = mid;
  }
  return hi;
}

/** "5 hr 20 min", "5 hr", "12 min", "under a minute" (minutes rounded up; the site's own "hr"
 *  and "min", as core's fmtRelative and windowdle write them). */
export function formatWait(ms) {
  if (!(ms >= 60e3)) return 'under a minute';
  const minutes = Math.ceil(ms / 60e3);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}
