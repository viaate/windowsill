/**
 * windowsill · live.js
 * The live view on the home page (SPEC section 11, docs/pages/PLAN.md section 2, block 2):
 * small pictures of the window, a few a second, from the live view service. Pictures only,
 * never sound. home.js imports this file only when data/site.json has "live" (core.js has
 * checked the address) and the page isn't inside another site's frame (core.js
 * framedByOthers), and calls startLive() once the page is drawn.
 *
 *   startLive({ block, body, bar, site })   block: the window <section>; body: today's picture
 *                                      in it, in the live picture's room (the 16:9 noon
 *                                      photoFrame, class has-room, or the emptyFrame "no noon
 *                                      photo yet."); bar: the empty liveBar under it
 *   liveText(state, mode, back)        the bar's words and button (the styleguide uses it too)
 *
 * home.js gives the window its live shape from the first paint and it keeps one height in
 * every state, so the page under it never moves, whether the live view answers or not: the
 * live picture (a 16:9 photoFrame of its own, plaque "live") or today's picture in the same
 * room (body), and one line under it (liveBar, one height whatever it says): what the live view
 * is doing and a pause / watch live button. The line stays empty until the first answer, while
 * the first picture is on its way, and whenever the address doesn't answer.
 *
 * The player asks a "source" for the state and the pictures: the live view service (netSource:
 * status.json, then frame.jpg one picture at a time) or, in demo mode, the demo pictures
 * media/demo/live/01.jpg ... 08.jpg (demoSource: never any network). Both go through the same
 * player, so ?live=STATE (demo only, core.js forcedLive) tries the real logic; with ?qa=1 the
 * demo stops on picture 01 (still screenshots). Hidden tabs ask for nothing, 10 minutes of
 * watching asks "still watching?", and visitors who prefer reduced motion get a "watch live"
 * button instead of pictures that start by themselves. An address that doesn't answer, or
 * pictures that keep failing, is asked again less and less often (GONE_MS), never a few a second.
 */
import { rootURL, fmtTime, toDate, kcParts, isDemo, isQA, forcedLive, prefersReducedMotion, framedByOthers } from './core.js';
import { photoFrame, liveBar } from './ui.js';

const FETCH_TIMEOUT_MS = 8000;            // each request gives up after this (AbortController)
const WATCH_LIMIT_MS = 10 * 60e3;         // visible playing time before "still watching?"
const MAX_FRAME_BYTES = 200 * 1024;       // a bigger picture counts as an error
const RETRY_MS = { live: 60e3, paused: 15e3, asleep: 60e3, off: 60e3, busy: 30e3 };  // status checks when not playing
const GONE_MS = [30e3, 60e3, 120e3, 300e3];  // while the address can't be reached: 1st, 2nd, 3rd, then every
const FRAME_ERRORS = 3;                   // errors in a row before going back to status checks
const DEMO_FRAMES = 8;                    // media/demo/live/01.jpg .. 08.jpg

const STOPPED_MS = 60e3;                  // stopped / limit: nothing but a status check this often
const DEMO_FPS = 2;
const DEMO_BACK = [7, 21];                // the demo's "asleep": back at the next 7:21 am, Kansas City time
const STATES = ['live', 'paused', 'asleep', 'off'];        // what status.json may say
const TURNED_AWAY = ['paused', 'asleep', 'off', 'busy'];   // what a 503 from frame.jpg may say

const ERROR = { kind: 'error' };
const SAME = { kind: 'same' };

/* ----------------------------------------------------------------------
   the words (exact, lowercase: docs/pages/PLAN.md section 2)
   ---------------------------------------------------------------------- */

/** The bar's words and button for what the live view says (state) and what the player is doing
 *  (mode: playing | stopped | limit | waiting): { text, button }, button 'pause', 'watch live'
 *  or null. An unknown state gives { text: '', button: null } (no bar). Pure: the same answer
 *  for the same arguments (now: the moment to compare back with, default the clock's).
 *    liveText('live', 'playing')   { text: 'live now. pictures only, no sound.', button: 'pause' }
 *    liveText('asleep', 'playing', '2026-12-04T07:21:00-06:00')   '... asleep. back at 7:21 am.'
 *  back (asleep only): when it wakes up; said only when that is within the next 24 hours. */
export function liveText(state, mode = 'playing', back = null, now = Date.now()) {
  switch (state) {
    case 'live':
      if (mode === 'stopped') return { text: 'live view paused.', button: 'watch live' };
      if (mode === 'limit') return { text: 'still watching?', button: 'watch live' };
      if (mode === 'waiting') return { text: 'the live view is on.', button: 'watch live' };
      return { text: 'live now. pictures only, no sound.', button: 'pause' };
    case 'busy':
      return { text: 'lots of visitors are watching. trying again soon.', button: null };
    case 'paused':
      return { text: 'the live view is taking a short break.', button: null };
    case 'asleep': {
      const at = back ? toDate(back) : null;
      const ahead = at ? at.getTime() - Number(now) : NaN;
      // (a few minutes past still reads right: the visitor's clock may be a little ahead)
      return ahead > -5 * 60e3 && ahead <= 24 * 3600e3
        ? { text: `the live view is asleep. back at ${fmtTime(at)}.`, button: null }
        : { text: 'the live view is asleep.', button: null };
    }
    case 'off':
      return { text: 'the live view is off right now.', button: null };
    default:
      return { text: '', button: null };
  }
}

/* ----------------------------------------------------------------------
   the player
   ---------------------------------------------------------------------- */

let started = false;

/** Start the live view in the window section (once per page). block: the section; body: today's
 *  picture in it, in the live picture's room (it shows whenever the live pictures don't); bar:
 *  the line under it (made and added here when it isn't given). Never inside another site's
 *  frame (core.js framedByOthers): the page then stays as it is. */
export function startLive({ block, body, bar = null, site } = {}) {
  if (started || !block || !body || !site?.live || framedByOthers()) return;
  started = true;
  const forced = forcedLive();   // ?live= (demo only; the data has loaded by now)
  const source = isDemo() ? demoSource(forced, isQA()) : netSource(site.live);

  // playing | stopped (pause pressed) | limit (10 minutes watched) | waiting (reduced motion)
  let mode = forced === 'waiting' || (!forced && prefersReducedMotion()) ? 'waiting' : 'playing';
  let stopAfterFirst = forced === 'stopped' || forced === 'limit' ? forced : null;
  let server = null;     // what the live view said last: null (nothing yet), 'gone' (no answer) or a state
  let back = null;       // asleep: when it is back (ISO), else null
  let fps = site.live.fps;
  let pic = 'today';     // what shows: 'today' (today's), 'live' (the pictures), 'still' (the last one, stopped)
  let have = 0;          // the number of the picture on show (0: none yet)
  let fails = 0;         // status checks that failed in a row
  let errors = 0;        // frame errors in a row
  let stalls = 0;        // times FRAME_ERRORS errors in a row sent it back to a status check, with no picture since
  let run = 0;           // every halt() starts a new run: answers from an older run are dropped
  let timer = 0;
  let ctrl = null;       // the open request
  let watched = 0;       // ms of pictures watched before watchFrom
  let watchFrom = 0;     // performance.now() since pictures play (0: not counting)
  let shownURL = null;   // the object URL on show (revoked once the next picture is in)

  // made once, loaded off the page, kept for the next time
  const frame = photoFrame({ alt: 'the window, live view', ratio: '16 / 9', caption: 'live', open: false, eager: true });
  // the plaque's room stays under today's picture even when it has no plaque (a noon photo that
  // can't load; an emptyFrame has it already), and the line is there from the start
  body.classList.add('has-room');
  bar ??= liveBar('');
  if (!bar.isConnected) block.append(bar);

  const pauseWatch = () => {
    if (watchFrom) watched += performance.now() - watchFrom;
    watchFrom = 0;
  };
  // stop whatever runs: the open request, the timer, the watch time
  const halt = () => {
    run++;
    clearTimeout(timer);
    timer = 0;
    ctrl?.abort();
    ctrl = null;
    pauseWatch();
  };
  const later = (fn, ms) => {
    clearTimeout(timer);
    timer = 0;
    if (source.still) return;   // the demo with ?qa=1: nothing more once the picture is drawn
    const mine = run;
    timer = setTimeout(() => {
      timer = 0;
      if (mine === run) fn();
    }, ms);
  };
  // stopped / limit ask for nothing but a status check a minute
  const pace = (ms) => (mode === 'stopped' || mode === 'limit' ? Math.max(ms, STOPPED_MS) : ms);

  // one request, given up after FETCH_TIMEOUT_MS or at the next halt() (the sources never throw)
  const ask = async (fn) => {
    const c = new AbortController();
    ctrl = c;
    const t = setTimeout(() => c.abort(), FETCH_TIMEOUT_MS);
    try {
      return await fn(c.signal);
    } catch {
      return null;
    } finally {
      clearTimeout(t);
      c.abort();   // a body nobody read (an error, a 429) is let go; a finished one is not touched
      if (ctrl === c) ctrl = null;
    }
  };

  // swap one picture box for the other in the same place; the focus stays in the window
  const swap = (out, inn) => {
    if (!out.isConnected) return;
    const had = out.contains(document.activeElement);
    out.replaceWith(inn);
    inn.redraw?.();   // drawn before the browser paints: never an empty frame
    if (had) (inn.querySelector('.px-toggle:not([hidden])') || (bar.isConnected ? bar : null))?.focus({ preventScroll: true });
  };

  // show what the live view says and what the player does (docs/pages/PLAN.md section 2)
  const draw = () => {
    if (server !== 'live' || mode === 'waiting') pic = 'today';
    const answered = server !== null && server !== 'gone';
    // the live picture, or today's in the same room (the window never changes height)
    const want = pic !== 'today' ? frame : body;
    if (want === frame) frame.setCaption(pic === 'live' ? 'live' : 'paused');
    const shown = [frame, body].find((n) => n.isConnected);
    if (shown && shown !== want) swap(shown, want);
    // nothing from the live view yet, or no answer: the line stays, empty (a button on it goes,
    // and the focus with it to the bar)
    if (!answered) {
      bar.set('');
      return;
    }
    // the next picture isn't in yet: the line stays as it is (the first time: empty)
    if (server === 'live' && mode === 'playing' && pic !== 'live') return;
    const { text, button } = liveText(server, mode, back);
    bar.set(text, { action: button ? { label: button, onClick: button === 'pause' ? () => stop('stopped') : watchLive } : undefined });
  };

  // the new picture into the frame (the old one stays until it has loaded)
  const put = async (got) => {
    const ok = await frame.setSrc(got.src, { keep: true }).catch(() => false);
    if (got.owned) {
      if (!ok) URL.revokeObjectURL(got.src);
      else {
        if (shownURL) URL.revokeObjectURL(shownURL);
        shownURL = got.src;
      }
    }
    if (ok) have = got.n;
    return ok;
  };

  const check = async () => {
    halt();
    if (document.visibilityState === 'hidden') return;   // asked again when the tab shows
    const mine = run;
    const got = await ask((signal) => source.status(signal));
    if (mine !== run) return;
    if (!got) {
      fails++;
      server = 'gone';
      draw();
      later(check, pace(GONE_MS[Math.min(fails, GONE_MS.length) - 1]));
      return;
    }
    fails = 0;
    server = got.state;
    back = got.back;
    fps = got.fps ?? site.live.fps;
    if (server === 'live' && mode === 'playing') {
      errors = 0;
      draw();   // the first answer: the window takes its one height now, not at the first picture
      frames();
      return;
    }
    draw();
    later(check, pace(RETRY_MS[server]));
  };

  const frames = async () => {
    if (document.visibilityState === 'hidden') return;
    const t0 = performance.now();
    if (!watchFrom) watchFrom = t0;
    if (watched + (t0 - watchFrom) >= WATCH_LIMIT_MS) {
      stop('limit');
      return;
    }
    const mine = run;
    const got = (await ask((signal) => source.frame(have, signal))) || ERROR;
    if (mine !== run) {
      if (got.owned) URL.revokeObjectURL(got.src);
      return;
    }
    if (got.kind === 'picture') {
      const ok = await put(got);
      if (mine !== run) return;
      if (ok) {
        errors = 0;
        stalls = 0;
        pic = 'live';
        draw();
        if (stopAfterFirst) {   // ?live=stopped / limit (demo): the first picture, then still
          const kind = stopAfterFirst;
          stopAfterFirst = null;
          stop(kind);
          return;
        }
      } else if (++errors >= FRAME_ERRORS) {
        stalled();
        return;
      }
    } else if (got.kind === 'same') {
      errors = 0;
    } else if (got.kind === 'state') {   // turned away: back to today's picture and status checks
      pauseWatch();
      errors = 0;
      server = got.state;
      back = got.back;
      draw();
      later(check, pace(got.retryMs ?? RETRY_MS[got.state]));
      return;
    } else if (got.kind === 'slow') {
      later(frames, got.waitMs);
      return;
    } else if (++errors >= FRAME_ERRORS) {
      stalled();
      return;
    }
    // the next one 1000 / fps ms after this one started (at once if it took longer)
    later(frames, Math.max(0, 1000 / fps - (performance.now() - t0)));
  };

  // the pictures keep failing although the status says live (a server error, a picture that
  // won't load). The first time, the status is asked again at once: a blip. Again with no picture
  // since, it counts as no answer: today's picture, an empty line, and the next try spaced out
  // like an address that doesn't answer (30 s, 1, 2, then every 5 minutes), never a few a second.
  const stalled = () => {
    errors = 0;
    if (++stalls === 1) {
      check();
      return;
    }
    halt();
    server = 'gone';
    draw();
    later(check, pace(GONE_MS[Math.min(stalls - 1, GONE_MS.length) - 1]));
  };

  function stop(kind) {
    halt();
    mode = kind;
    if (pic === 'live') pic = 'still';
    draw();
    later(check, STOPPED_MS);
  }
  function watchLive() {
    mode = 'playing';
    watched = 0;
    stopAfterFirst = null;
    check();
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') halt();
    else check();
  });
  window.addEventListener('pagehide', () => halt());
  window.addEventListener('pageshow', (e) => {
    if (e.persisted && document.visibilityState !== 'hidden') check();
  });
  if (document.visibilityState !== 'hidden') check();   // a tab that never shows asks for nothing
}

/* ----------------------------------------------------------------------
   the sources: status(signal) -> { state, fps, back } or null (no answer);
   frame(have, signal) -> { kind: 'picture', n, src, owned } | 'same' | { kind: 'state', state,
   back, retryMs } | { kind: 'slow', waitMs } | 'error'. Neither ever rejects.
   ---------------------------------------------------------------------- */

/** The live view service at live.url (core.js checked it: https://<name>/). Plain CORS GETs with
 *  no headers of our own (no preflight), no cookies, no referrer, never from the cache. */
function netSource(live) {
  const base = live.url;
  // a new id on every page load, in memory only (never stored, never shown)
  const viewer = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
  const get = (path, signal) => fetch(new URL(path, base).href, {
    mode: 'cors', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal,
  });
  return {
    still: false,
    async status(signal) {
      try {
        const res = await get('status.json', signal);
        if (!res.ok) return null;
        const j = await res.json();
        if (!j || typeof j !== 'object' || j.version !== 1 || !STATES.includes(j.state)) return null;
        return { state: j.state, fps: clampFps(j.fps), back: j.state === 'asleep' ? isoTime(j.back) : null };
      } catch {
        return null;
      }
    },
    async frame(have, signal) {
      try {
        const res = await get(`frame.jpg?viewer=${viewer}&have=${have}`, signal);
        if (res.status === 200) {
          const no = (res.headers.get('X-Live-Frame') || '').trim();
          const n = /^\d{1,10}$/.test(no) ? Number(no) : 0;
          const size = Number(res.headers.get('Content-Length') || 0);
          if (!/^image\/jpeg/i.test(res.headers.get('Content-Type') || '') || n < 1 || size > MAX_FRAME_BYTES) return ERROR;
          const blob = await res.blob();
          if (!blob.size || blob.size > MAX_FRAME_BYTES) return ERROR;
          return { kind: 'picture', n, src: URL.createObjectURL(blob), owned: true };
        }
        if (res.status === 204) return SAME;
        if (res.status === 503) {
          const j = await res.json().catch(() => null);
          const state = TURNED_AWAY.includes(j?.state) ? j.state : 'paused';
          return { kind: 'state', state, back: state === 'asleep' ? isoTime(j.back) : null, retryMs: retryAfter(res, 300) };
        }
        if (res.status === 429) return { kind: 'slow', waitMs: retryAfter(res, 10) ?? 1000 };
        return ERROR;
      } catch {
        return ERROR;
      }
    },
  };
}

/** The demo's live view: the 8 demo pictures in turn at 2 a second, status "live", never any
 *  network. forced (?live=): paused / asleep / off are said as they are; busy turns every
 *  picture away; offline never answers; the others play (the player itself stops after the
 *  first picture for stopped / limit, and waits for watch live with waiting).
 *  still (?qa=1): picture 01 only, and the player sets no timers. */
function demoSource(forced, still) {
  const state = ['paused', 'asleep', 'off'].includes(forced) ? forced : 'live';
  let n = 0;
  return {
    still,
    async status() {
      if (forced === 'offline') return null;
      return { state, fps: DEMO_FPS, back: state === 'asleep' ? nextKC(...DEMO_BACK) : null };
    },
    async frame(have) {
      if (forced === 'busy') return { kind: 'state', state: 'busy', back: null, retryMs: null };
      n = still ? 1 : n + 1;
      if (n === have) return SAME;
      const file = String(((n - 1) % DEMO_FRAMES) + 1).padStart(2, '0');
      return { kind: 'picture', n, src: rootURL(`media/demo/live/${file}.jpg`), owned: false };
    },
  };
}

/* ----------------------------------------------------------------------
   small helpers
   ---------------------------------------------------------------------- */

const clampFps = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(5, Math.max(0.5, v)) : null);
const isoTime = (v) => (typeof v === 'string' && toDate(v) ? v : null);

/** Retry-After in ms (whole seconds, clamped to 1..max s), or null when there is none. */
function retryAfter(res, max) {
  const s = (res.headers.get('Retry-After') || '').trim();
  return /^\d{1,6}$/.test(s) ? Math.min(max, Math.max(1, Number(s))) * 1000 : null;
}

/** The next hour:minute in Kansas City, as an ISO time (always within the next 24 hours). */
function nextKC(hour, minute, now = new Date()) {
  const p = kcParts(now);
  for (let add = 0; add < 3; add++) {
    let t = Date.UTC(p.year, p.month - 1, p.day + add, hour + 6, minute);   // that day at UTC-6 (CST)...
    const q = kcParts(new Date(t));
    t -= ((q.hour - hour) * 60 + (q.minute - minute)) * 60e3;               // ...an hour less in CDT
    if (t > now.getTime()) return new Date(t).toISOString();
  }
  return null;
}
