/**
 * windowdle.html: the daily game (SPEC §10). Five window photos; guess when each was taken.
 *
 * Reads data/site.json first: features.windowdle false means nothing is published (the page
 * is out of the nav then, but still opens by its address), so the index is never asked for.
 * Then data/windowdle/index.json ({ first_date, puzzles: [{ date, number }] }; an optional
 * archive_from, the oldest archive photo's day, starts the day scale when it is there) and the
 * shown day's data/windowdle/YYYY-MM-DD.json ({ rounds: [{ img, mode, answer }] }).
 *
 *   nothing yet   no file, no puzzles, ?empty=1, or the feature off: an empty frame ("no
 *                 puzzle yet.") and a short "how it works" panel
 *   not out yet   puzzles, but none for today (just after midnight): an empty frame and a
 *                 panel with the streak and "practice"
 *   a game        the photo (16:9, pixel like every photo) and the guess panel: the time (and
 *                 the day, on a date round) on kit-made pickers (windowdle/picker.js), one
 *                 button: guess, next round, see results. Rounds swap in place; a guess
 *                 waits until the round's photo is in.
 *   results       the five photos in the kit's pager (each plaque says when it was taken) and
 *                 one panel, "your score": the score, a table of the rounds, streak / best
 *                 streak / played, "copy result", "practice"
 *   broken        "this page did not load." and "try again" (a file that did not load)
 *
 * Today's puzzle is the index's puzzle dated today in kansas city (demo data: the newest).
 * Practice replays older puzzles from a sheet (?day=YYYY-MM-DD in the address bar) and never
 * counts toward the streak. Games are kept on this device with core.store (game.js), so a
 * game picks up where it was left. The answer is decoded only once its guess is in: before
 * that the plaque says "round 2 / 5" and the photo's name says nothing about the time.
 * Left open: when the kansas city day turns over ('ws:daychange'), and every 10 minutes
 * while no puzzle for today is out, the index is read again (and site.json, while it still
 * says the game is off); a new puzzle is drawn only where nobody is playing (the focus stays
 * on the same control). A puzzle still on screen after its day says its date instead of
 * "today". Brief: build/windowdle/BRIEF.md.
 */
import {
  mountChrome, getSite, loadJSON, el, fmtDate, fmtTime, fmtNum, todayKC, isDemo, isEmpty, rootURL,
} from '../core.js';
import {
  panel, photoFrame, emptyFrame, button, hud, pips, meter, divider, pager, openSheet, closeSheet, slot,
  slotPager, trayFrame, emptyState, toast, copyText, byKeys, hasRing,
} from '../ui.js';
import {
  DATE, dayNum, puzzlesOf, roundsOf, decode, score, offWords, resultText, savesKey, readSaves,
  writeSaves, streakOf, longestOf, playedOf,
} from './windowdle/game.js';
import { picker, clockWords } from './windowdle/picker.js';

mountChrome({ active: 'windowdle' });

const main = document.getElementById('main');
const titleRow = main.querySelector('.title-row');
const READ_EVERY = 10 * 60e3;    // waiting for today's puzzle: read the index this often
const CELLS = [96, 72, 48, 36, 24, 12];   // clock cells: the 6-hour marks land on a cell's edge

let site = null;
let demo = false;
let key = 'windowdle';
let saves = { v: 1, best: 0, days: {} };
let firstDate = null;    // index.first_date
let archiveFrom = null;  // index.archive_from, when the server says it (the oldest photo's day)
let puzzles = [];        // newest first
let daily = null;        // today's puzzle, { date, number }, or null
let view = null;         // what shows: { kind: 'wait' | 'game' | 'results' | 'broken', ... }
let readAt = 0;

/* ------------------------------------------------------------------ helpers -- */

/** Today, for the game: kansas city's date (demo data: its newest puzzle's). */
const today = () => (demo ? puzzles[0]?.date ?? todayKC() : todayKC());
const dailyOf = () => (demo ? puzzles[0] ?? null : puzzles.find((p) => p.date === todayKC()) ?? null);
/** The puzzles practice offers: everything older than today's. */
const olderPuzzles = () => puzzles.filter((p) => p.date < (daily?.date ?? today()));
const sum = (list) => list.reduce((a, b) => a + b, 0);

/** When a photo was taken, in words: "5:02 pm", or "nov 3, 3:02 pm" on a date round (another
 *  year's day says its year: "dec 20, 2026, 3:02 pm"). */
function answerWords(mode, ans) {
  return mode === 'datetime' ? `${fmtDate(ans.at, { weekday: false })}, ${fmtTime(ans.at)}` : fmtTime(ans.at);
}
/** The same for a plaque, never more than 20 characters: no year ("dec 12, 11:40 am"). */
function plaqueWords(mode, ans) {
  return mode === 'datetime' ? `${fmtDate(ans.at, { weekday: false, year: false })}, ${fmtTime(ans.at)}` : fmtTime(ans.at);
}
/** A photo's name once its time is out: "the window at 3:02 pm, nov 3" (the time first). */
function answerAlt(mode, ans) {
  return mode === 'datetime' ? `the window at ${fmtTime(ans.at)}, ${fmtDate(ans.at, { weekday: false })}` : `the window at ${fmtTime(ans.at)}`;
}
function guessWords(mode, g) {
  return mode === 'datetime' && g.d ? `${fmtDate(g.d, { weekday: false })}, ${clockWords(g.t)}` : clockWords(g.t);
}

/** The days a date round offers, to the day before this one: from the archive's first day when
 *  the index says it (archive_from), else from 30 days before the first puzzle (or before this
 *  one). Date rounds use photos at least a week old from the whole archive, which started
 *  before the first puzzle. */
function dayRange(date) {
  const d = dayNum(date);
  const from = dayNum(archiveFrom);
  if (from != null && from < d) return { lo: from, hi: d - 1 };
  const first = dayNum(firstDate);
  return { lo: Math.min(first ?? d, d) - 30, hi: d - 1 };
}

/** A corner tag's words, changed in place (a puzzle still on screen once its day is over). */
function setTag(box, text) {
  const lbl = box.querySelector(':scope > .tag.is-corner > .lbl');
  if (lbl && lbl.textContent !== text) lbl.textContent = text;
}

/** ?day=YYYY-MM-DD: a practice day in the address bar (left out for today's puzzle). */
function setDayParam(date) {
  const url = new URL(location.href);
  if (date) url.searchParams.set('day', date);
  else url.searchParams.delete('day');
  if (url.href !== location.href) history.replaceState(history.state, '', url);
}

/** The ?day asked for, when it is a puzzle older than today's (anything else is tidied away). */
function askedDay() {
  const asked = new URLSearchParams(location.search).get('day');
  if (asked == null) return null;
  const ok = DATE.test(asked) && asked !== daily?.date && olderPuzzles().some((p) => p.date === asked);
  if (!ok) setDayParam(null);
  return ok ? asked : null;
}

function save(date, game) {
  saves.days[date] = game;
  if (game.kind === 'daily' && game.done) {
    saves.best = Math.max(saves.best, streakOf(puzzles, saves, daily?.date), longestOf(puzzles, saves));
  }
  writeSaves(key, saves, today());
}

/** The puzzle number beside the title: "#7" with the windowdle icon. */
let numberHud = null;
function setNumber(p) {
  const node = p ? hud(`#${p.number}`, { icon: 'windowdle', iconLabel: 'puzzle', cls: 'windowdle-number' }) : null;
  if (numberHud && node) numberHud.replaceWith(node);
  else {
    numberHud?.remove();
    if (node) titleRow.append(node);
  }
  numberHud = node;
}

/** Says something to screen readers once (emptied first, so the same words are said again). */
function sayer(cls) {
  const status = el('p', { class: ['sr-only', cls], role: 'status' });
  let t = 0;
  status.say = (text) => {
    status.textContent = '';
    clearTimeout(t);
    t = setTimeout(() => { status.textContent = text; }, 60);
  };
  return status;
}

/* the page's own status line, for news that comes by itself (today's puzzle is out): it stays
   when the views change */
const pageSay = sayer('windowdle-say');
titleRow.after(pageSay);

/** Everything after the title row goes (the old view stops listening). */
function clearMain() {
  view?.stop?.();
  for (const n of [...main.children]) if (!n.matches('.title-row, noscript, .windowdle-say')) n.remove();
}

/** The focused control back in sight when it is off the screen or under the phone nav. Only a
 *  focus with its ring (the keys): a mouse or a finger put it where it is. Worked out here
 *  from html's scroll-padding (the nav's room), as not every browser keeps it when the focus
 *  moves. */
function keepInView(n = document.activeElement) {
  if (!n || !main.contains(n) || !hasRing(n)) return;
  const html = getComputedStyle(document.documentElement);
  const top = parseFloat(html.scrollPaddingTop) || 0;
  const room = window.innerHeight - (parseFloat(html.scrollPaddingBottom) || 0);
  const r = n.getBoundingClientRect();
  if (r.top < 0) window.scrollBy(0, r.top - top);
  else if (r.bottom > room) window.scrollBy(0, Math.min(r.bottom - room, r.top - top));
}
// the keys' own moves (Tab) too: after the browser's scroll, the focus is kept clear of the nav
main.addEventListener('focusin', () => requestAnimationFrame(() => keepInView()));

/** Put a new view in. focus: the visitor moved here (a button, a sheet, the keys): the focus
 *  goes to the new view's first control (the time or day scale, else "copy result", else its
 *  first button that works), and the view's top comes back into sight if the page had
 *  scrolled past it (a focus from the keys stays in sight, also under the phone nav). */
const FIRST = ['.windowdle-pick:not([hidden]) .windowdle-scale:not([aria-readonly])', '.windowdle-copy', '.btn:not(:disabled)'];
function swapIn(node, { focus = false } = {}) {
  clearMain();
  main.append(node);
  if (!focus) return;
  for (const sel of FIRST) {
    const n = node.querySelector(sel);
    if (n) {
      n.focus({ preventScroll: true });
      break;
    }
  }
  const top = node.getBoundingClientRect().top;
  if (top < 0) window.scrollBy(0, top - 16);
  keepInView();
}

/* nothing is drawn again under an open sheet (its opener would go): that waits until it closes */
function afterSheet(fn) {
  const sheet = document.querySelector('dialog[open]');
  if (sheet) sheet.addEventListener('close', () => afterSheet(fn), { once: true });
  else fn();
}

/* a held Enter is one press: its repeats never press the next button that gets the focus (a
   guess, then next round, then see results, then copy result). The step arrows keep theirs: a
   held arrow steps on. */
main.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || !e.repeat || e.target.closest?.('.windowdle-steps')) return;
  e.preventDefault();
  e.stopImmediatePropagation();
}, true);

/** The streak, the longest streak and the puzzles played, as three readouts. */
function statsBlock() {
  const streak = streakOf(puzzles, saves, daily?.date);
  const best = Math.max(saves.best, streak, longestOf(puzzles, saves));
  const item = (label, n) => el('div', {}, el('dt', {}, label), el('dd', {}, fmtNum(n)));
  return el('dl', { class: 'windowdle-stats' },
    item('streak', streak), item('best streak', best), item('played', playedOf(saves)));
}

/** The "practice" button: a sheet of older puzzles (none: no button). */
function practiceButton() {
  if (!olderPuzzles().length) return null;
  const b = button('practice', { kind: 'secondary', onClick: () => openPractice(b) });
  return b;
}

/* ------------------------------------------------------------------ states -- */

function showBroken() {
  setNumber(null);
  clearMain();
  view = { kind: 'broken' };
  main.append(panel({}, emptyState('this page did not load. try again soon.', {
    picture: 'sleepy-bird',
    action: button('try again', { kind: 'secondary', onClick: () => location.reload() }),
  })));
}

/** No puzzle to play: nothing published yet, or today's isn't out yet. */
function showWaiting({ focus = false } = {}) {
  setNumber(null);
  setDayParam(null);
  const older = olderPuzzles();
  const picture = emptyFrame(older.length ? "today's puzzle isn't out yet." : 'no puzzle yet.', {
    picture: 'sleepy-bird', ratio: '16 / 9',
  });
  const side = older.length
    ? panel({ label: 'while you wait' },
      el('div', { class: 'stack' },
        el('p', {}, 'it usually comes just after midnight.'),
        statsBlock(),
        el('div', { class: 'row' }, practiceButton())))
    : panel({ title: 'how it works' },
      el('p', {}, 'guess when each window photo was taken. five photos a day.'),
      el('p', { class: 'muted' }, 'each guess scores up to 1,000 points.'));
  view = { kind: 'wait', older: older.length > 0 };
  swapIn(el('div', { class: 'cols is-main-side windowdle-wait' }, picture, side), { focus });
}

/** Open a puzzle: its game where it was left, or its results. Throws when its file did not load. */
async function openPuzzle(date, { kind, focus = false } = {}) {
  const p = puzzles.find((x) => x.date === date);
  if (!p) throw new Error(`windowdle: no puzzle on ${date}`);
  const doc = await loadJSON(`windowdle/${date}.json`, { strict: true });
  const rounds = roundsOf(doc);
  if (!rounds.length) throw new Error(`windowdle: ${date} has no rounds`);
  const kept = saves.days[date];
  const game = kept && kept.guesses.length <= rounds.length
    ? { ...kept, n: p.number, done: kept.guesses.length >= rounds.length }
    : { n: p.number, kind: kind === 'daily' ? 'daily' : 'practice', guesses: [], pts: [], done: false };
  // a day's puzzle counts on its day: one left unfinished goes on as practice after that
  if (!game.done && game.kind === 'daily' && date !== daily?.date) game.kind = 'practice';
  setDayParam(date === daily?.date ? null : date);
  setNumber(p);
  if (game.done) showResults(p, rounds, game, { focus });
  else showGame(p, rounds, game, { focus });
}

/** A practice game, from the sheet (a file that did not load: a toast, the page stays). */
function startPractice(date) {
  openPuzzle(date, { kind: date === daily?.date ? 'daily' : 'practice', focus: true }).catch((err) => {
    console.error(err);
    toast('that puzzle did not load.');
  });
}

/** Back to today's puzzle (or the waiting view when there is none). */
function goToday() {
  if (!daily) {
    showWaiting({ focus: true });
    return;
  }
  openPuzzle(daily.date, { kind: 'daily', focus: true }).catch((err) => {
    console.error(err);
    toast("today's puzzle did not load.");
  });
}

/* ---- the game ---- */

function showGame(p, rounds, game, { focus = false } = {}) {
  const total = rounds.length;
  const isToday = p.date === daily?.date;
  const asDaily = game.kind === 'daily';   // opened as the day's puzzle (a new one may take its place)
  let i = Math.min(game.guesses.length, total - 1);   // the round showing
  let revealed = false;

  const alt = (k) => `the window, round ${k + 1} of ${total}`;
  const plaque = (k) => `round ${k + 1} / ${total}`;
  // (not eager: the photo comes through setSrc below, which says when it is in)
  const frame = photoFrame({ src: rounds[i].img, alt: alt(i), caption: plaque(i), ratio: '16 / 9' });

  const pipBox = el('div', { class: 'windowdle-pips' });
  const points = el('div', { class: 'windowdle-points' });
  const line = el('p', { class: 'windowdle-line' });
  const datePick = picker({ kind: 'date', label: 'the day it was taken', onEnter: () => act() });
  const timePick = picker({ kind: 'time', label: 'the time it was taken', onEnter: () => act() });
  const go = button('guess', { onClick: () => act(), cls: 'windowdle-go' });
  const actions = el('div', { class: 'row' }, go);
  let back = null;
  // "today's puzzle" beside the button, on any other day's game (also once a new one comes out)
  const drawBack = () => {
    if (back || !daily || daily.date === p.date) return false;
    back = button("today's puzzle", { kind: 'quiet', onClick: () => goToday() });
    actions.append(back);
    return true;
  };
  drawBack();
  const status = sayer();

  // (the heading is screen-reader only and goes inside the stack: the kit spaces the first box
  // after a corner tag, so that box must be one that shows)
  // the rounds (pips) and the round's points sit on the corner tag's band, top right (css)
  const controls = panel({ tag: isToday ? 'today' : 'practice', cls: 'windowdle-controls' },
    el('div', { class: 'stack' },
      el('h2', { class: 'sr-only' }, 'your guess'),
      el('div', { class: 'row windowdle-tally' }, pipBox, points),
      line,
      datePick.node,
      timePick.node,
      actions),
    status);
  const cols = el('div', { class: 'cols is-main-side windowdle-game' }, frame, controls);

  const setLabel = (text) => {
    go.querySelector('.lbl').textContent = text;
  };

  // the round's photo on its way: no guess before it shows (on a slow link the last round's
  // photo would still be there, or none). The button looks off only if it is slow to come,
  // so a quick one never blinks; a photo that does not come lets the game go on.
  let loading = null;
  let slowTimer = 0;
  function waitFor(photo) {
    const mine = {};
    loading = mine;
    clearTimeout(slowTimer);
    slowTimer = setTimeout(() => {
      if (loading === mine) go.setAttribute('aria-disabled', 'true');
    }, 150);
    const done = () => {
      if (loading !== mine) return;
      loading = null;
      clearTimeout(slowTimer);
      go.removeAttribute('aria-disabled');
    };
    Promise.resolve(photo).then(done, done);
    setTimeout(done, 15e3);   // never stuck: a photo that hangs is as good as one that failed
  }

  function drawPips() {
    const states = rounds.map((_, k) => {
      if (k < game.pts.length) return game.pts[k] >= 500 ? 'done' : 'miss';
      return k === i && !revealed ? 'now' : 'todo';
    });
    pipBox.replaceChildren(pips(states, { label: `round ${i + 1} of ${total}` }));
  }

  function setRound() {
    const r = rounds[i];
    const dated = r.mode === 'datetime';
    revealed = false;
    points.replaceChildren();
    line.textContent = dated ? 'what day and time was it?' : 'what time was it?';
    line.classList.add('muted');
    datePick.node.hidden = !dated;
    if (dated) {
      const { lo, hi } = dayRange(p.date);
      datePick.setRange(lo, hi);
      datePick.reset(lo + Math.floor((hi - lo) / 2));
    }
    timePick.reset(720);
    setLabel('guess');
    drawPips();
  }

  function guess() {
    const r = rounds[i];
    const g = { t: timePick.value(), d: r.mode === 'datetime' ? datePick.value() : null };
    const ans = decode(r.answer);   // the guess is in: only now is the answer read
    const pts = score(r.mode, g, ans);
    game.guesses.push(g);
    game.pts.push(pts);
    game.done = game.guesses.length >= total;
    save(p.date, game);
    revealed = true;

    const was = ans ? answerWords(r.mode, ans) : null;
    line.classList.remove('muted');
    line.textContent = was ? `it was ${was}.` : 'this photo has no time on it.';
    points.replaceChildren(hud(`+${fmtNum(pts)}`, { icon: null }));
    frame.setCaption(ans ? plaqueWords(r.mode, ans) : plaque(i));
    timePick.reveal(ans ? ans.min : null);
    if (r.mode === 'datetime') datePick.reveal(ans ? dayNum(ans.day) : null);
    setLabel(i + 1 < total ? 'next round' : 'see results');
    drawPips();
    status.say(`${was ? `it was ${was}. ` : ''}you said ${guessWords(r.mode, g)}. ${fmtNum(pts)} points.`);
    // the next photo loads now, so it swaps in at once
    if (i + 1 < total) {
      const im = new Image();
      im.decoding = 'async';
      im.src = rootURL(rounds[i + 1].img);
    }
  }

  function nextRound() {
    // the keys moved on: the focus goes to the new round's first scale (the day, on a date round)
    const keys = byKeys() && controls.contains(document.activeElement);
    i++;
    frame.setCaption(plaque(i));   // at once: the last answer never sits on the next photo
    waitFor(frame.setSrc(rounds[i].img, { alt: alt(i) }));
    setRound();
    if (keys) cols.querySelector(FIRST[0])?.focus({ preventScroll: true });
    status.say(`round ${i + 1} of ${total}. ${line.textContent}`);
    // the photo back in sight when the page had scrolled past it (a focus from the keys stays
    // in sight too)
    const top = frame.getBoundingClientRect().top;
    if (top < 0) window.scrollBy(0, top - 16);
    keepInView();
  }

  function act() {
    if (loading) return;   // the round's photo isn't in yet
    if (!revealed) guess();
    else if (i + 1 < total) nextRound();
    else showResults(p, rounds, game, { focus: true, said: true });
  }

  // the scales fill the panel's width: as many cells as fit, so the 6-hour marks land on a cell
  function refit() {
    const room = timePick.room();
    if (!room) return;
    const n = CELLS.find((c) => c <= room) ?? Math.max(4, room);
    if (n !== timePick.cellCount()) {
      timePick.fit(n);
      datePick.fit(n);
    }
  }
  const ro = 'ResizeObserver' in window ? new ResizeObserver(() => requestAnimationFrame(refit)) : null;
  const onGrid = () => requestAnimationFrame(refit);

  setRound();
  waitFor(frame.setSrc(rounds[i].img, { alt: alt(i) }));   // the first photo (the same file)
  const me = {
    kind: 'game',
    date: p.date,
    daily: asDaily,
    started: () => game.guesses.length > 0,
    drawBack,
    // its day is over (kansas city's midnight) while it shows: a game going on stays the day's
    // puzzle and says its date; one not started goes on as practice (until the new puzzle takes
    // its place: newDaily). No "today" after midnight.
    retag: () => {
      if (!isToday || p.date === today() || view !== me) return;
      if (game.kind === 'daily' && !game.guesses.length) game.kind = 'practice';
      setTag(controls, game.kind === 'daily' ? fmtDate(p.date, { weekday: false }) : 'practice');
    },
    stop: () => {
      ro?.disconnect();
      document.removeEventListener('ws:pixelgrid', onGrid);
      window.removeEventListener('resize', onGrid);
    },
  };
  view = me;
  swapIn(cols, { focus });
  refit();   // measured before the first paint
  ro?.observe(controls);
  document.addEventListener('ws:pixelgrid', onGrid);
  if (!ro) window.addEventListener('resize', onGrid);
  document.fonts?.ready.then(refit);
}

/* ---- results ---- */

function showResults(p, rounds, game, { focus = false, said = false } = {}) {
  const total = rounds.length;
  const isToday = p.date === daily?.date;
  const answers = rounds.map((r) => decode(r.answer));   // every guess is in
  const score5 = sum(game.pts);

  const frames = rounds.map((r, k) => photoFrame({
    src: r.img,
    alt: answers[k] ? answerAlt(r.mode, answers[k]) : `the window, round ${k + 1}`,
    caption: answers[k] ? plaqueWords(r.mode, answers[k]) : null,
    ratio: '16 / 9',
    eager: k === 0,
  }));
  const shots = pager(frames, { label: total === 5 ? 'the five photos' : 'the photos', item: 'round', cls: 'windowdle-shots' });

  const rows = rounds.map((r, k) => el('tr', {},
    el('td', {}, String(k + 1)),
    el('td', {}, answers[k] ? offWords(r.mode, game.guesses[k], answers[k]) : ''),
    el('td', { class: 'is-num' }, fmtNum(game.pts[k] ?? 0))));
  const table = el('table', { class: 'table windowdle-table' },
    el('thead', {}, el('tr', {},
      el('th', { scope: 'col' }, 'round'), el('th', { scope: 'col' }, 'off by'),
      el('th', { scope: 'col', class: 'is-num' }, 'points'))),
    el('tbody', {}, rows));

  // the words go to the clipboard (a toast says so); where the browser won't copy, the kit's
  // sheet shows them selected, to copy by hand
  const copy = button('copy result', {
    icon: 'copy',
    cls: 'windowdle-copy',
    onClick: () => copyText(resultText(p.number, game.pts, total), { title: 'your result' }),
  });
  const practice = game.kind !== 'daily';
  const foot = el('div', { class: 'stack is-tight windowdle-foot' });
  // "play #8" while today's puzzle is newer than this one and not finished yet (a finished one
  // is only its results again)
  const drawFoot = () => {
    const newer = !!daily && daily.date !== p.date && !saves.days[daily.date]?.done;
    const had = foot.contains(document.activeElement);   // "play #7" had the focus: "play #8" gets it
    foot.replaceChildren(
      newer ? button(`play #${daily.number}`, { kind: 'quiet', onClick: () => goToday() })
        : el('p', { class: 'muted' }, practice ? "practice doesn't count toward your streak." : 'a new puzzle comes just after midnight.'));
    if (had) foot.querySelector('button')?.focus({ preventScroll: true });
    return newer;
  };
  drawFoot();

  // the tag: today's, a practice game, or an older day's puzzle played on its day (its date)
  const tag = isToday ? 'today' : practice ? 'practice' : fmtDate(p.date, { weekday: false });
  const status = sayer();
  const board = panel({ title: 'your score', tag, cls: 'windowdle-board' },
    el('div', { class: 'stack' },
      // ten cells: one for every 500 points
      meter(score5, total * 1000, { segments: 2 * total, text: `${fmtNum(score5)} / ${fmtNum(total * 1000)}` }),
      table,
      divider(),
      isToday || !practice ? statsBlock() : null,
      el('div', { class: 'row' }, copy, practiceButton()),
      foot),
    status);

  const me = {
    kind: 'results',
    date: p.date,
    drawFoot,
    // drawn as today's, still on screen after midnight: it says its date (as an older day's does)
    retag: () => {
      if (isToday && p.date !== today() && view === me) setTag(board, fmtDate(p.date, { weekday: false }));
    },
  };
  view = me;
  swapIn(el('div', { class: 'cols is-main-side windowdle-results' }, shots, board), { focus });
  if (said) status.say(`done. ${fmtNum(score5)} of ${fmtNum(total * 1000)} points.`);
}

/* ---- the practice sheet ---- */

function openPractice(opener) {
  const list = olderPuzzles();
  let picked = null;
  const cells = list.map((p) => {
    const g = saves.days[p.date];
    const done = !!g?.done;
    const state = done ? `${fmtNum(sum(g.pts))} points` : g?.guesses.length ? 'started' : 'not played yet';
    // each slot says its day ("dec 1"); the number, the year and how it went are in its name
    return slot({
      name: fmtDate(p.date, { weekday: false, year: false }),
      sprite: done ? 'check' : 'windowdle',
      selected: p.date === view?.date,
      label: `${fmtDate(p.date, { weekday: false })}, #${p.number}, ${state}`,
      onClick: () => {
        picked = p.date;
        closeSheet();
      },
    });
  });
  const tray = trayFrame({}, slotPager(cells, {
    rows: () => (innerHeight < 500 ? 1 : 2), label: 'older puzzles', gridLabel: 'older puzzles',
  }));
  openSheet(el('div', { class: 'stack' }, el('p', {}, "older puzzles. they don't count toward your streak."), tray), {
    title: 'practice',
    opener,
    onClose: () => {
      if (picked) startPractice(picked);
    },
  });
}

/* ------------------------------------------------------------------ left open -- */

/** The index's fields the page keeps (index: null when there is none). */
function takeIndex(index) {
  firstDate = index?.first_date ?? null;
  archiveFrom = typeof index?.archive_from === 'string' ? index.archive_from : null;
  puzzles = puzzlesOf(index);
}

/* site.json asked again, past core's copy (kept for the page's life): is the game still off?
   null when it could not be read */
function siteNow() {
  return fetch(rootURL('data/site.json'), { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
}

let reading = false;
async function refresh() {
  if (reading || demo || isEmpty() || !site || view?.kind === 'broken') return;
  reading = true;
  try {
    // the game was off when the page opened (nothing published yet, so the index was never
    // asked for): only site.json is asked, until it turns the game on
    if (site.features?.windowdle === false) {
      const now = await siteNow();
      if (!now || now.features?.windowdle === false) return;
      site = { ...site, features: { ...site.features, windowdle: true } };
    }
    const index = await loadJSON('windowdle/index.json', { strict: true, fresh: true });
    takeIndex(index);
    const was = daily?.date;
    daily = dailyOf();
    view?.retag?.();
    if (daily && daily.date !== was) newDaily();
    else if (view?.kind === 'wait' && !daily && view.older !== (olderPuzzles().length > 0)) {
      // the first puzzles are out, none of them today's: the wait gets the streak and practice
      afterSheet(() => {
        if (view?.kind === 'wait') showWaiting({ focus: main.contains(document.activeElement) });
      });
    }
  } catch (err) {
    console.warn('windowdle: the puzzles did not load again', err);
  } finally {
    reading = false;
    readAt = Date.now();
  }
}

/** Today's puzzle is out: drawn where nobody is playing (the wait, or an older day's puzzle
 *  not started). A game in progress or a practice game stays as it is, with a way to the new
 *  puzzle beside its button (results: under them, while it isn't finished). Screen readers
 *  are told. */
function newDaily() {
  afterSheet(() => {
    if (!view || !daily || view.date === daily.date) return;
    const said = () => pageSay.say("today's puzzle is out.");
    if (view.kind === 'results') {
      if (view.drawFoot()) said();
    } else if (view.kind === 'wait' || (view.kind === 'game' && view.daily && !view.started())) {
      const focus = main.contains(document.activeElement);
      openPuzzle(daily.date, { kind: 'daily', focus }).then(said, (err) => console.warn('windowdle: today did not load', err));
    } else if (view.kind === 'game' && view.drawBack()) said();
  });
}

setInterval(() => {
  if (document.visibilityState === 'hidden' || daily) return;   // only while today's isn't out
  if (Date.now() - readAt >= READ_EVERY) refresh();
}, 60e3);
document.addEventListener('ws:daychange', () => {
  view?.retag?.();   // at once: no "today" on yesterday's puzzle while the index is read
  refresh();
});
document.addEventListener('ws:reread', () => refresh());
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    hiddenAt = Date.now();
    return;
  }
  if (hiddenAt && Date.now() - hiddenAt >= READ_EVERY) refresh();
  hiddenAt = 0;
});
window.addEventListener('pageshow', (e) => {
  if (e.persisted) refresh();
});

/* ------------------------------------------------------------------ start -- */

try {
  site = await getSite();
  demo = isDemo();
  key = savesKey(demo);
  saves = readSaves(key);
  // features.windowdle false: nothing is published, so the index isn't asked for (a 404)
  const index = site.features?.windowdle === false ? null : await loadJSON('windowdle/index.json', { strict: true });
  readAt = Date.now();
  takeIndex(index);
  daily = dailyOf();
  const asked = askedDay();
  if (asked) await openPuzzle(asked, { kind: 'practice' });
  else if (daily) await openPuzzle(daily.date, { kind: 'daily' });
  else showWaiting();
} catch (err) {
  console.error(err);
  showBroken();
}
