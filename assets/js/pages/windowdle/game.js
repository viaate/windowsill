/**
 * windowdle/game.js: the game's rules, with no page in them (pages/windowdle.js draws them).
 *
 *   puzzlesOf(index)        the published puzzles, newest first, every field checked
 *   roundsOf(doc)           a day file's rounds, every field checked
 *   decode(answer)          a round's answer, only once its guess is in (SPEC §10: base64 of an
 *                           ISO time with its offset): { at, min, day } in Kansas City time
 *   score(mode, guess, ans) the round's points (SPEC §10)
 *   resultText(n, pts)      "Windowdle #12 <window> 3,820/5,000" and a line of squares
 *   saves / streaks         what this device remembers (core.store only, never a cookie)
 */
import { toDate, kcParts, kcDateKey, fmtNum, store } from '../../core.js';

export const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const DAY_MIN = 1440;   // minutes in a day
export const STEP = 5;         // a time guess moves in 5 minute steps
const KEEP_DAYS = 400;         // saves older than this are dropped (the site keeps 365 days)

/** 'YYYY-MM-DD' -> a whole day number (days since 1970-01-01), or null for no real day. */
export function dayNum(key) {
  const s = String(key ?? '');
  if (!DATE.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  const t = Date.UTC(y, m - 1, d);
  const back = new Date(t);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== m - 1 || back.getUTCDate() !== d) return null;
  return t / 864e5;
}

/** A day number -> 'YYYY-MM-DD'. */
export function dayKey(n) {
  return new Date(n * 864e5).toISOString().slice(0, 10);
}

/** index.json -> [{ date, number }], newest first, one per date. */
export function puzzlesOf(index) {
  const byDate = new Map();
  for (const p of Array.isArray(index?.puzzles) ? index.puzzles : []) {
    const date = typeof p?.date === 'string' ? p.date.trim() : '';
    const number = Math.floor(Number(p?.number));
    if (dayNum(date) == null || !(number >= 1)) continue;
    byDate.set(date, { date, number });
  }
  return [...byDate.values()].sort((a, b) => (a.date < b.date ? 1 : -1));
}

/** A day file -> its rounds [{ img, mode, answer }] (a round with no picture or no answer is
 *  left out; an unknown mode counts as a time round). At most 5. */
export function roundsOf(doc) {
  const out = [];
  for (const r of Array.isArray(doc?.rounds) ? doc.rounds : []) {
    const img = typeof r?.img === 'string' ? r.img.trim() : '';
    const answer = typeof r?.answer === 'string' ? r.answer.trim() : '';
    if (!img || !answer) continue;
    out.push({ img, answer, mode: r.mode === 'datetime' ? 'datetime' : 'time' });
  }
  return out.slice(0, 5);
}

/** A round's answer: { at: Date, min: minute of the Kansas City day, day: 'YYYY-MM-DD' }, or
 *  null when it can't be read. Only ever called once that round's guess is in. */
export function decode(answer) {
  let text = '';
  try {
    text = atob(String(answer ?? '').trim());
  } catch {
    return null;
  }
  const at = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text) ? toDate(text) : null;
  if (!at) return null;
  const p = kcParts(at);
  return { at, min: p.hour * 60 + p.minute, day: kcDateKey(at) };
}

/** Minutes apart on a clock, the short way round: 11:50 pm and 12:10 am are 20 apart. */
export function clockGap(a, b) {
  const d = Math.abs(Math.round(a) - Math.round(b)) % DAY_MIN;
  return Math.min(d, DAY_MIN - d);
}

/** Days apart (two 'YYYY-MM-DD'); Infinity when either is no real day. */
export function dayGap(a, b) {
  const x = dayNum(a);
  const y = dayNum(b);
  return x == null || y == null ? Infinity : Math.abs(x - y);
}

/** Points for one round (SPEC §10). guess: { t: minute of the day, d: 'YYYY-MM-DD' | null }.
 *  time: round(1000 · e^(-minutes off / 120)). datetime: half from the time, half from the day:
 *  round(500 · e^(-minutes off / 120)) + round(500 · e^(-days off / 20)). No answer: 0. */
export function score(mode, guess, ans) {
  if (!ans) return 0;
  const off = clockGap(guess.t, ans.min);
  if (mode !== 'datetime') return Math.round(1000 * Math.exp(-off / 120));
  return Math.round(500 * Math.exp(-off / 120)) + Math.round(500 * Math.exp(-dayGap(guess.d, ans.day) / 20));
}

/** How far off a guess was, in words: "2 min", "1 hr 5 min", "3 days, 20 min", "spot on". */
export function offWords(mode, guess, ans) {
  if (!ans) return '';
  const off = clockGap(guess.t, ans.min);
  const h = Math.floor(off / 60);
  const m = off % 60;
  const clock = off === 0 ? '' : [h ? `${h} hr` : '', m ? `${m} min` : ''].filter(Boolean).join(' ');
  const days = mode === 'datetime' ? dayGap(guess.d, ans.day) : 0;
  const cal = !days ? '' : Number.isFinite(days) ? `${fmtNum(days)} day${days === 1 ? '' : 's'}` : 'no day';
  return [cal, clock].filter(Boolean).join(', ') || 'spot on';
}

/* the share squares (SPEC §10): the only emoji on the site, and only in the copied text */
const SQUARES = [[800, '\u{1F7E9}'], [500, '\u{1F7E8}'], [200, '\u{1F7E7}'], [-Infinity, '\u{1F7E5}']];
const WINDOW = '\u{1FA9F}';

/** The words "copy result" copies (ui.js copyText): "Windowdle #12 <window> 3,820/5,000" and,
 *  on the next line, one square per round (green from 800 points, yellow from 500, orange
 *  from 200, red under 200). */
export function resultText(number, pts, rounds = pts.length) {
  const total = pts.reduce((a, b) => a + b, 0);
  const squares = pts.map((p) => SQUARES.find(([min]) => p >= min)[1]).join('');
  return `Windowdle #${number} ${WINDOW} ${fmtNum(total)}/${fmtNum(rounds * 1000)}\n${squares}`;
}

/* ------------------------------------------------------------------ saves -- */

/** The saves' key: demo games never touch the real streak. */
export const savesKey = (demo) => (demo ? 'windowdle-demo' : 'windowdle');

/** What this device remembers: { v: 1, best, days: { DATE: game } }, never null. */
export function readSaves(key) {
  const s = store.get(key, null);
  const days = {};
  if (s && typeof s === 'object' && s.days && typeof s.days === 'object') {
    for (const [date, g] of Object.entries(s.days)) {
      const game = cleanGame(g);
      if (dayNum(date) != null && game) days[date] = game;
    }
  }
  const best = Math.floor(Number(s?.best));
  return { v: 1, best: best > 0 ? best : 0, days };
}

/* a saved game, every field checked: { n, kind, guesses: [{ t, d }], pts: [...], done } */
function cleanGame(g) {
  if (!g || typeof g !== 'object') return null;
  const guesses = [];
  const pts = [];
  const list = Array.isArray(g.guesses) ? g.guesses : [];
  for (let i = 0; i < Math.min(5, list.length); i++) {
    const t = Math.round(Number(list[i]?.t));
    const p = Math.round(Number(g.pts?.[i]));
    if (!(t >= 0 && t < DAY_MIN) || !(p >= 0 && p <= 1000)) break;
    guesses.push({ t, d: dayNum(list[i]?.d) != null ? list[i].d : null });
    pts.push(p);
  }
  const n = Math.floor(Number(g.n));
  return {
    n: n >= 1 ? n : 0,
    kind: g.kind === 'daily' ? 'daily' : 'practice',
    guesses,
    pts,
    done: g.done === true && guesses.length > 0,
  };
}

/** Write the saves back (and drop games older than KEEP_DAYS before `today`). */
export function writeSaves(key, saves, today) {
  const t = dayNum(today);
  if (t != null) {
    for (const date of Object.keys(saves.days)) {
      if (dayNum(date) < t - KEEP_DAYS) delete saves.days[date];
    }
  }
  return store.set(key, saves);
}

const counts = (g) => g?.kind === 'daily' && g.done;

/** The streak: puzzles (newest first) played as the day's puzzle on the run, from the newest
 *  back. The day's puzzle not played yet (`skip`, its date) doesn't break it; gaps in the
 *  index don't either (a day with no puzzle asked nothing of anyone). */
export function streakOf(puzzles, saves, skip) {
  let run = 0;
  for (const p of puzzles) {
    if (counts(saves.days[p.date])) run++;
    else if (p.date === skip && run === 0) continue;
    else break;
  }
  return run;
}

/** The longest run in the index (old days leave the index: saves.best keeps the record). */
export function longestOf(puzzles, saves) {
  let best = 0;
  let run = 0;
  for (const p of [...puzzles].reverse()) {
    run = counts(saves.days[p.date]) ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}

/** Day's puzzles finished on their day, on this device. */
export function playedOf(saves) {
  return Object.values(saves.days).filter(counts).length;
}
