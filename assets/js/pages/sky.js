/**
 * windowsill · pages/sky.js  (sky.html)
 * The sky clock (SPEC §10 "Sky"): the colour of the sky at the window, every minute. Reads
 * data/sky/index.json (strict), the year image it names and data/now.json (today's sunrise and
 * sunset, and whether the sun is up). The year image is 1440 wide, a column per minute of the
 * Kansas City day, with a row per day: row n is start_date + n days (whatever days[] lists, so
 * a day the camera missed is a see-through row). Today's row is in it as far as it goes, but not
 * on jan 1 (the index still shows last year then). See-through means no colour that minute.
 *   the clock   a round 24-hour clock: every day a ring, the newest outside, midnight at the
 *               top, clockwise; today's ring runs to now (the long tick). The rings fill the
 *               dial whatever their number, each a whole number of art pixels thick; past about
 *               45 days it shows the newest, or the days around an older picked one. Among
 *               thin rings the picked one is 6 ap with edges; thick rings have a 1 ap gap. The
 *               sun or the moon sits on a cream disc in the middle (a small dial, a phone held
 *               sideways, gives the rings that room instead). The plaque names the picked day,
 *               and a tap on a ring picks its day. Comparing two days it shows only those two:
 *               two fat rings, the older inside, the bar's day with the edges; the plaque
 *               names both, older first ("nov 20 · today").
 *   the head    from 2 days, at the top of the tray under every tab: the bar's day by its date
 *               between two arrows ("nov 20", a tap opens the days sheet), and "compare" under
 *               them. With the focus in the bar, the arrow keys step a day, page up / down a
 *               week, home / end go to the first / newest day. Compare holds the day on show
 *               and moves the bar to the day before (the day after, for the first day), so two
 *               days show at once ("with today" under the toggle): a step skips the held day,
 *               and picking it (a key, a ring, a column) swaps the two. Off: the held day goes,
 *               the bar's day stays. The rules are in pages/sky-days.js (node tests:
 *               tools/dev/sky_days.test.mjs).
 *   the sheet   "pick a day", from the date: a month a page (its arrows go between the months
 *               there are days in), sunday first, every day a key with a chip of its own sky
 *               (the average colour of the year image from sunrise to sunset, today to now;
 *               hollow without one), the month's other dates plain. ←/→ a day, ↑/↓ a week,
 *               page up / down a month, home / end; enter picks and closes it. Built on each
 *               open, so today's chip is the average so far.
 *   the tray    tabs, only when there is more than one:
 *               day       the picked day as one strip (midnight to midnight, its sunrise and
 *                         sunset marked above it), sunrise, sunset and daylight, and a short
 *                         note when one is needed. Comparing: both strips, each named, on one
 *                         hour axis; a table of the two; the difference in words
 *               pictures  (once the index names any) the day's slit-scan and time slice, each at
 *                         its own shape (the demo's strips are thinner than the server's).
 *                         Comparing: a row per kind, the two days side by side, older left
 *               year      (from 7 days) a column per day, midnight at the top; a tap picks a
 *                         day. The arrow over the columns marks the bar's day; comparing, an
 *                         arrow under them marks the held day
 * The address keeps the view: ?day (the bar's day, left out for the newest), ?with (the held
 * day, only while comparing), ?tab. Nothing else is kept.
 * Phone: the clock, then the tray. From 900px, and on a phone held sideways: side by side.
 * No colours yet (?empty=1, no index, no year image, not a minute in it): one panel.
 * A file that is there but did not load (no connection, a server error): "this page did not load."
 * A page left open keeps up: the now tick follows the clock; the files are read again when the
 * Kansas City day turns over (the kit's 'ws:daychange'), on a 'ws:reread', every 15 minutes
 * while the tab shows, when the tab comes back after 15 minutes or more and from the
 * back-forward cache. Both days stay by their dates (the newest stays the newest; a held day
 * that is gone turns compare off), and so do the tab and the focus; today's slit-scan swaps in
 * its newer copy once that has loaded. Nothing is drawn again under an open sheet. The demo's
 * files never change: its "now" is its today.updated. This page reads neither today.json nor
 * log.json, so it never fires 'ws:reread' itself (the HUD keeps its own count).
 * Brief: scratch map brief-sky, design build/sky-days/design/FINAL.md · parts: docs/ui-kit.md
 */
import {
  mountChrome, loadJSON, el, sprite, fmtDate, fmtTime, fmtRelative, fmtNum, todayKC, toDate, kcParts,
  kcDateKey, pixelSize, rootURL, isDemo,
} from '../core.js';
import {
  tabs, button, emptyState, panel, photoFrame, emptyFrame, hasRing, openSheet, closeSheet,
} from '../ui.js';
import {
  MONTHS, WEEKDAYS, WEEK, HALF_DAY, isDay, dayNo, fromDayNo, monthOf, monthWord, monthName, monthsOf, monthCells,
  calMove, keyName, pairOf, compareOn, pickTo, stepTo, edgeTo, arrowsOff, readView, keepView,
  spanWords, daylightMins, diffWords, stripTail,
} from './sky-days.js';

mountChrome({ active: 'sky' });

const main = document.getElementById('main');

const PICTURE = /^media\/[A-Za-z0-9._/-]+\.(jpe?g|png|webp)$/;
const YEAR_IMAGE = /^media\/[A-Za-z0-9._/-]+\.png$/;
const MINUTES = 1440;                 // the year image's width: a column per minute
const MAX_ROWS = 366;                 // a year of days at most
const YEAR_TAB_FROM = 7;              // the year's columns say little before a week of days
const FOCUS = 6;                      // a picked ring among thin ones: 1 ap edge, 4 ap sky, 1 ap edge
const SMALL_DIAL = 64;                // a dial under this (ap) has no sun: its rings take the room
// the day strip's widths in ap, the widest that fits its tray: 8, 9, 10, 12, 15 or 20 minutes an ap
// (160 on a 390px phone, 144 at 360, 120 at 320 and in the desktop column)
const STRIPS = [180, 160, 144, 120, 96, 72];
const READ_EVERY = 15 * 60e3;         // a page left open reads its files again this often
// today's colours older than this: no now tick, "last update". A colour reaches a visitor up to
// a render (10 min), a publish (15) and a re-read (15) later, plus the deploy: 90 minutes
// leaves room for one slow deploy or one skipped publish before it says anything
const STALE_AFTER = 90 * 60e3;
const QUIET_FROM = 30;                // minutes after midnight: no colour yet today is worth a line
// a day's chip in the days sheet: its sky from sunrise to sunset; without them, 7 am to 5 pm
const DAY_FROM = 7 * 60;
const DAY_TO = 17 * 60;

/* ----------------------------------------------------------------------
   dates and the data
   ---------------------------------------------------------------------- */

const picture = (v) => (typeof v === 'string' && PICTURE.test(v) && !v.includes('..') ? v : null);
const minuteOf = (x) => {
  const p = kcParts(x);
  return p ? p.hour * 60 + p.minute : null;
};

/** A colour token as [r, g, b]: '--ink-deep' -> [47, 58, 40]. */
function token(name) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const m = /^#([0-9a-f]{6})$/i.exec(v);
  const n = m ? parseInt(m[1], 16) : 0;
  return [n >> 16, (n >> 8) & 255, n & 255];
}

/** Decode a PNG off the page: resolves to something a canvas can draw (with its width and
 *  height), rejects when it is no picture. createImageBitmap where there is one, else an <img>
 *  on a blob: address. (A test browser that stops every address but 127.0.0.1 must let blob:
 *  through: WebKit loads both ways from a blob: address.) */
async function decode(blob) {
  const bad = () => new Error('the sky year image is not a picture');
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      return { source: bitmap, width: bitmap.width, height: bitmap.height, done: () => bitmap.close?.() };
    } catch {
      throw bad();
    }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ source: img, width: img.naturalWidth, height: img.naturalHeight, done: () => {} });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(bad());
    };
    img.src = url;
  });
}

/** The year image as { rows, data } (RGBA, 1440 a row). null when there is none: not named, not
 *  a media/*.png path, not published (404) or not 1440 wide. Rejects when it is there but did
 *  not load (no connection, a server error, a file cut short), like a strict loadJSON. */
async function loadYear(path) {
  if (typeof path !== 'string' || !YEAR_IMAGE.test(path) || path.includes('..')) return null;
  const res = await fetch(rootURL(path), { cache: 'no-cache' });   // always asks; a 304 is cheap
  if ([403, 404, 410].includes(res.status)) return null;
  if (!res.ok) throw new Error(`${res.status} for ${path}`);
  const img = await decode(await res.blob());
  const h = Math.min(img.height, MAX_ROWS);
  if (img.width !== MINUTES || !h) {
    img.done();
    return null;
  }
  const c = document.createElement('canvas');
  c.width = MINUTES;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img.source, 0, 0);
  img.done();
  return { rows: h, data: ctx.getImageData(0, 0, MINUTES, h).data };
}

function colourAt(year, row, minute) {
  if (row < 0 || row >= year.rows || minute < 0 || minute >= MINUTES) return null;
  const i = (row * MINUTES + minute) * 4;
  return year.data[i + 3] > 0 ? [year.data[i], year.data[i + 1], year.data[i + 2]] : null;
}

/** The average colour of minutes [m0, m1) of a row, or null when none of them has one. */
function average(year, row, m0, m1) {
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let m = m0; m < m1; m++) {
    const c = colourAt(year, row, m);
    if (c) {
      r += c[0];
      g += c[1];
      b += c[2];
      n++;
    }
  }
  return n ? [Math.round(r / n), Math.round(g / n), Math.round(b / n)] : null;
}

/** What the page shows, from the three files: every calendar day of the year image (row 0 =
 *  start_date), oldest first. null when there is not one coloured minute (the empty state). */
function readModel(index, now, year) {
  if (!index || typeof index !== 'object' || !year || !isDay(index.start_date)) return null;
  const listed = new Map();
  for (const d of Array.isArray(index.days) ? index.days : []) {
    if (d && typeof d === 'object' && isDay(d.date)) listed.set(d.date, d);
  }
  const today = index.today && typeof index.today === 'object' ? index.today : {};
  const todayDate = isDay(today.date) ? today.date : null;
  const nowSun = now?.sun && typeof now.sun === 'object' ? now.sun : {};
  const first = dayNo(index.start_date);
  const days = [];
  for (let row = 0; row < year.rows; row++) {
    const date = fromDayNo(first + row);
    const d = listed.get(date) ?? {};
    const isToday = date === todayDate;
    // today is never in days[]: its sunrise and sunset come from now.json, when they are today's
    const sun = isToday && kcDateKey(nowSun.sunrise) === date ? nowSun : d;
    const onDay = (v) => (toDate(v) && kcDateKey(v) === date ? v : null);
    let filled = 0;
    for (let m = 0; m < MINUTES; m++) if (year.data[(row * MINUTES + m) * 4 + 3] > 0) filled++;
    days.push({
      date, row, isToday, filled,
      sunrise: onDay(sun.sunrise),
      sunset: onDay(sun.sunset),
      // pictures of the view only when the index names them; today's slit-scan is the one that
      // grows through the day, and a time slice is only made once the day is over
      slitscan: picture(isToday ? today.slitscan_partial : d.slitscan),
      timeslice: isToday ? null : picture(d.timeslice),
    });
  }
  if (!days.some((d) => d.filled)) return null;
  const when = (v) => (toDate(v) ? v : null);
  return {
    days, year, todayDate,
    demo: isDemo(),
    // the newest colour today. null: none yet today (the server says so after midnight, also
    // while the camera is down and the files still go out); a file without the key: the file's time
    updated: 'updated' in today ? when(today.updated) : when(index.generated),
    generated: when(index.generated),
    sun: nowSun,
  };
}

/** The day the words go by: today in Kansas City (the demo's own today). A visitor's clock a
 *  few minutes behind just after midnight goes by the files' today. */
function refDay(m) {
  if (m.demo) return m.todayDate ?? m.days.at(-1).date;
  const here = todayKC();
  return m.todayDate && m.todayDate > here ? m.todayDate : here;
}

/** Are the files old: their today is over (the publishing stopped), or today's newest colour
 *  is (the camera stopped)? No colour yet today is not old: see quietToday(). A file with no
 *  today goes by its own time. */
function isStale(m) {
  if (m.demo) return false;
  if (m.todayDate && m.todayDate < todayKC()) return true;
  const t = toDate(m.updated);
  return !!t && Date.now() - t.getTime() > STALE_AFTER;
}

/** Live files, but not one colour yet today, half an hour into the day (the camera is down). */
function quietToday(m) {
  if (m.demo || m.updated || m.days.at(-1).isToday || m.todayDate !== todayKC()) return false;
  return (minuteOf(new Date()) ?? 0) >= QUIET_FROM;
}

/** "1 hr ago": a time a slow clock sees ahead of itself is "just now", never "in 4 min". */
function ago(x) {
  const now = new Date();
  const t = toDate(x);
  return t ? fmtRelative(t > now ? now : t, now) : '';
}

/** Now, as a minute of the day, while today's ring is live (the demo's: its last update). */
const nowMinute = (m) => (m.demo ? minuteOf(m.updated) : isStale(m) ? null : minuteOf(new Date()));

/** The sun or the moon in the middle of the clock: now against now.json's sunrise and sunset as
 *  times of day (a day or two old, they are still right to a few minutes); without them (now.json
 *  did not load), the newest day's from the index; without any, now.json's is_day, else daytime
 *  is 7 am to 5 pm. The demo's own. */
function sunUp(m) {
  if (m.demo) return m.sun.is_day !== false;
  const at = minuteOf(new Date());
  const both = (s) => minuteOf(s?.sunrise) != null && minuteOf(s?.sunset) != null;
  const times = both(m.sun) ? m.sun : [...m.days].reverse().find(both);
  if (times && at != null) return at >= minuteOf(times.sunrise) && at < minuteOf(times.sunset);
  if (typeof m.sun.is_day === 'boolean') return m.sun.is_day;
  return at != null && at >= DAY_FROM && at < DAY_TO;
}

const tabKeys = (m) => [
  'day',
  ...(m.days.some((d) => d.slitscan || d.timeslice) ? ['pictures'] : []),
  ...(m.days.length >= YEAR_TAB_FROM ? ['year'] : []),
];

/** A day's own sky for its key in the days sheet: the average colour from its sunrise to its
 *  sunset (7 am to 5 pm without them; today only up to now), else of all its colours; null when
 *  it has none. */
function skyOfDay(m, day, nm) {
  const end = day.isToday && nm != null ? Math.min(MINUTES, nm + 1) : MINUTES;
  const m0 = minuteOf(day.sunrise) ?? DAY_FROM;
  const m1 = Math.min(minuteOf(day.sunset) ?? DAY_TO, end);
  return (m1 > m0 ? average(m.year, day.row, m0, m1) : null) ?? average(m.year, day.row, 0, end);
}

/* ----------------------------------------------------------------------
   drawing: one art pixel per canvas pixel
   ---------------------------------------------------------------------- */

/** Size a canvas to w x h art pixels (data-p: ?qa=1 checks these are art pixels), then put(x, y,
 *  [r, g, b]) colours a pixel; what is never put stays see-through. */
function paint(canvas, w, h, fn) {
  const px = pixelSize();
  canvas.width = w;
  canvas.height = h;
  canvas.style.width = `${w * px}px`;
  canvas.style.height = `${h * px}px`;
  canvas.dataset.p = String(px);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  const put = (x, y, rgb) => {
    if (!rgb || x < 0 || y < 0 || x >= w || y >= h) return;
    const i = (y * w + x) * 4;
    img.data[i] = rgb[0];
    img.data[i + 1] = rgb[1];
    img.data[i + 2] = rgb[2];
    img.data[i + 3] = 255;
  };
  fn(put);
  ctx.putImageData(img, 0, 0);
}

/** The days the dial shows: all that fit at 1 ap a ring; the newest, unless the picked day is older. */
function dialWindow(days, at, cap) {
  if (days.length <= cap) return days;
  const start = Math.max(0, Math.min(days.length - cap, at - Math.floor(cap / 2)));
  return days.slice(start, start + cap);
}

/** Ring k spans [edges[k], edges[k + 1]) art pixels out from the hole, in whole art pixels.
 *  Among thin rings the picked one is FOCUS ap and the others share what is left. */
function ringEdges(n, span, pick) {
  const focus = pick >= 0 && n > 1 && span / n < FOCUS;
  const edges = [0];
  if (!focus) {
    for (let k = 1; k <= n; k++) edges.push(Math.round((k * span) / n));
    return { edges, focus };
  }
  const rest = span - FOCUS;
  let others = 0;
  for (let k = 0; k < n; k++) {
    if (k !== pick) others++;
    edges.push((k >= pick ? FOCUS : 0) + Math.round((others * rest) / (n - 1)));
  }
  return { edges, focus };
}

/** The clock: size x size art pixels. days: the days it may show (every day, or the two being
 *  compared), at: the picked one among them. Returns the rings it shows (for a tap). What is
 *  drawn on the tray itself (outline, ticks) is ink-deep: amber on tan would be 1.06:1. The hole
 *  is cream-hi under the sun or the moon (the sun's amber on tan would be 1.06:1 too, so only its
 *  rays would show); a small dial has a 4 ap hole with no sprite, so its rings get the room. */
function drawDial(canvas, year, days, { size, at, nowMinute: nm }) {
  const ink = token('--ink-deep');
  const cream = token('--cream');
  const creamHi = token('--cream-hi');
  // the picked ring's edges: ink-deep, or cream where its own sky is dark (ink-deep on night is 1.3:1)
  const edgeOn = (rgb) => (rgb && 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2] < 80 ? cream : ink);
  const c = size / 2;
  const R = size / 2 - 6;             // the outline; the hour ticks and the now tick go outside it
  const r0 = size < SMALL_DIAL ? 4 : 10;   // the hole (the sun or the moon sits in a 10 ap one)
  const span = R - r0;
  const cap = Math.max(1, span - FOCUS + 1);   // thin rings stay 1 ap at least
  const shown = dialWindow(days, at, cap);
  const n = shown.length;
  const pick = shown.indexOf(days[at]);
  const { edges, focus } = ringEdges(n, span, pick);
  const ringOf = (into) => {
    let k = 0;
    while (k < n - 1 && into >= edges[k + 1]) k++;
    return k;
  };
  paint(canvas, size, size, (put) => {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = x + 0.5 - c;
        const dy = y + 0.5 - c;
        const r = Math.hypot(dx, dy);
        if (r < r0 - 1) {
          if (r0 > 4) put(x, y, creamHi);   // the sprite's disc
          continue;
        }
        if (r >= R + 1) continue;
        if (r < r0 || r >= R) {
          put(x, y, ink);
          continue;
        }
        const into = r - r0;
        const k = ringOf(into);
        const lo = into - edges[k];
        const hi = edges[k + 1] - into;
        const thick = edges[k + 1] - edges[k];
        const day = shown[k];
        const turn = (Math.atan2(dx, -dy) + 2 * Math.PI) % (2 * Math.PI);
        const minute = Math.min(MINUTES - 1, Math.floor((turn / (2 * Math.PI)) * MINUTES));
        const future = day.isToday && nm != null && minute > nm;
        const sky = future ? null : colourAt(year, day.row, minute);
        if (k === pick && n > 1 && thick >= 4 && (lo < 1 || hi <= 1)) {   // the picked ring's edges
          put(x, y, edgeOn(sky));
          continue;
        }
        if (!focus && thick >= 6 && k > 0 && lo < 1) continue;   // a 1 ap gap between thick rings
        put(x, y, sky);
      }
    }
    // a tick from R + from to R + to art pixels out; a wide one is 2 ap across
    const tick = (minute, from, to, wide) => {
      const a = (minute / MINUTES) * 2 * Math.PI;
      const sx = Math.sin(a);
      const sy = -Math.cos(a);
      for (let d = from; d <= to; d += 0.5) {
        for (const w of wide ? [-0.5, 0.5] : [0]) {
          put(Math.floor(c + sx * (R + d) - sy * w), Math.floor(c + sy * (R + d) + sx * w), ink);
        }
      }
    };
    for (let h = 0; h < 24; h++) tick(h * 60, 1, h % 6 === 0 ? 2 : 1, false);
    if (nm != null && shown.at(-1)?.isToday) tick(nm, 1, 5.5, true);   // now: the long one
  });
  return { shown, edges, r0, R, c };
}

/** One day, midnight to midnight: w x h art pixels under a 3 ap row of sunrise and sunset marks.
 *  A stretch with no colour is a 1 ap line along the bottom, so the strip's length still shows. */
function drawStrip(canvas, year, day, { w, h, nowMinute: nm }) {
  const ink = token('--ink-deep');
  const zero = token('--tan-dk');     // the kit's --bar-zero on a tray
  const per = MINUTES / w;
  paint(canvas, w, h + 3, (put) => {
    for (const iso of [day.sunrise, day.sunset]) {
      const m = minuteOf(iso);
      if (m == null) continue;
      const x = Math.min(w - 1, Math.floor(m / per));
      put(x, 0, ink);
      put(x, 1, ink);
    }
    for (let x = 0; x < w; x++) {
      const m0 = Math.floor(x * per);
      const m1 = Math.max(m0 + 1, Math.floor((x + 1) * per));
      const col = day.isToday && nm != null && m0 > nm ? null : average(year, day.row, m0, m1);
      if (col) for (let y = 0; y < h; y++) put(x, y + 3, col);
      else put(x, h + 2, zero);
    }
  });
}

/** The year: a column per day (1-6 ap wide; more days than art pixels: a column averages a few),
 *  midnight at the top. */
function drawBars(canvas, year, days, { w, h, nowMinute: nm }) {
  const n = days.length;
  const grouped = n > w;
  const cw = grouped ? 1 : Math.max(1, Math.min(6, Math.floor(w / n)));
  const cols = grouped ? w : n * cw;
  const per = MINUTES / h;
  paint(canvas, cols, h, (put) => {
    for (let x = 0; x < cols; x++) {
      const group = grouped
        ? days.slice(Math.floor((x * n) / w), Math.max(Math.floor((x * n) / w) + 1, Math.floor(((x + 1) * n) / w)))
        : [days[Math.floor(x / cw)]];
      for (let y = 0; y < h; y++) {
        const m0 = Math.floor(y * per);
        const m1 = Math.max(m0 + 1, Math.floor((y + 1) * per));
        let r = 0;
        let g = 0;
        let b = 0;
        let k = 0;
        for (const day of group) {
          if (day.isToday && nm != null && m0 > nm) continue;
          const col = average(year, day.row, m0, m1);
          if (col) {
            r += col[0];
            g += col[1];
            b += col[2];
            k++;
          }
        }
        if (k) put(x, y, [Math.round(r / k), Math.round(g / k), Math.round(b / k)]);
      }
    }
  });
  return { n, cw, cols, grouped };
}

/* ----------------------------------------------------------------------
   words
   ---------------------------------------------------------------------- */

/** The long name: 'today', 'yesterday', 'fri, nov 20'. */
function dayName(day, ref) {
  if (day.date === ref) return 'today';
  if (dayNo(ref) - dayNo(day.date) === 1) return 'yesterday';
  return fmtDate(day.date);
}

/** The short name: 'today', 'yesterday', 'nov 20' (the head, the plaque of two, the table). */
function shortName(day, ref) {
  if (day.date === ref) return 'today';
  if (dayNo(ref) - dayNo(day.date) === 1) return 'yesterday';
  return fmtDate(day.date, { weekday: false, year: false });
}

/** Daylight in minutes, from the clock times the page prints (fmtTime drops the seconds), so it
 *  always matches the sunrise and sunset beside it; null without both. */
const daylight = (rise, set) => daylightMins(minuteOf(rise), minuteOf(set));

/** '9 hr 36 min' (the kit's own 'hr' and 'min'), '10 hr' on the hour, '' without both times. */
const lengthText = (rise, set) => spanWords(daylight(rise, set));

const setText = (node, text) => {
  if (node.textContent !== text) node.textContent = text;
};

/* ----------------------------------------------------------------------
   the focus, kept through a block drawn anew (snow.js's rule, smaller)
   ---------------------------------------------------------------------- */

const FOCUSABLE = 'button, a[href], [tabindex]';
const controls = (n) => [...n.querySelectorAll(FOCUSABLE)];

/** Which control this is, in words that hold for its stand-in in a new block: its data-key
 *  first (the tabs, and the head's 'prev' 'date' 'next' 'compare'), a day's data-date. */
function whatIs(c, n) {
  if (c.dataset.key) return `key:${c.dataset.key}`;
  if (c.dataset.date) return `date:${c.dataset.date}`;
  if (c.getAttribute('role') === 'tabpanel') return 'panel';
  if (c.classList.contains('px-toggle')) return `toggle:${[...n.querySelectorAll('.px-toggle')].indexOf(c)}`;
  if (c.classList.contains('photo-open')) return `photo:${[...n.querySelectorAll('.photo-open')].indexOf(c)}`;
  return c.getAttribute('aria-label') || c.textContent.trim();
}

function focusIn(n) {
  const a = document.activeElement;
  return a && a !== document.body && n?.contains(a) ? { what: whatIs(a, n), at: controls(n).indexOf(a) } : null;
}

/** The focus back on the same control in the new block n (or its stand-in). A block with none
 *  (a picture gone: "no pictures yet today.", a thin strip with no button) gives it to spare(),
 *  a list of nearby controls in the same tray, so it never drops to the page itself. */
function focusAgain(n, f, spare) {
  if (!f) return;
  const usable = (c) => !!c?.isConnected && !!c.getClientRects().length && !c.disabled;
  const list = n?.isConnected ? controls(n) : [];
  const hit = list.find((c) => whatIs(c, n) === f.what && usable(c)) ?? [list[f.at]].find(usable) ?? list.find(usable)
    ?? (spare ? spare().find(usable) : null);
  hit?.focus({ preventScroll: true });
}

/** fn() once no sheet is open (now, when none is). Unlike afterSheet() below, every one runs. */
function whenNoSheet(fn) {
  const sheet = document.querySelector('dialog[open]');
  if (sheet) sheet.addEventListener('close', () => whenNoSheet(fn), { once: true });
  else fn();
}

/** A screen reader's polite line: emptied first, so the same words are said again; emptied
 *  again after (the kit pager's way). */
function sayer(node) {
  let later = 0;
  return (text) => {
    node.textContent = '';
    clearTimeout(later);
    later = setTimeout(() => {
      node.textContent = text;
      later = setTimeout(() => { node.textContent = ''; }, 2000);
    }, 60);
  };
}

/* ----------------------------------------------------------------------
   the page
   ---------------------------------------------------------------------- */

let page = null;   // { kind: 'empty' | 'broken' } or the clock: { kind: 'clock', update, redraw, stop }

/** Everything after the title row goes (the clock stops listening). */
function clearMain() {
  page?.stop?.();
  for (const n of [...main.children]) if (!n.matches('.title-row, noscript')) n.remove();
}

function showEmpty() {
  if (page?.kind === 'empty') return;
  clearMain();
  main.append(panel({}, emptyState('no sky colours yet. they start a minute after the camera does.', {
    picture: 'sleepy-bird',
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

/** The clock and its tray, drawn from model m; update(m) takes newer files in place. */
function clockPage(first) {
  let m = first;
  const params = new URLSearchParams(location.search);
  const dates = () => m.days.map((d) => d.date);
  // the bar's day and the held day (-1: not comparing): pages/sky-days.js keeps them apart
  let { at, held } = readView(dates(), { day: params.get('day'), with: params.get('with') });
  let tab = tabKeys(m).includes(params.get('tab')) ? params.get('tab') : 'day';
  /** The two days in date order (older, newer), or null when not comparing. */
  const pair = () => (held >= 0 ? pairOf(at, held).map((i) => m.days[i]) : null);

  /* the clock: the dial in a tray, its four hour words around it, the picked day on the plaque
     (its name says how many days it shows: draw() sets it) */
  const canvas = el('canvas', { class: 'sky-dial-canvas', role: 'img' });
  const face = el('div', { class: 'sky-face' }, canvas);
  const hour = (cls, text) => el('span', { class: `lbl t1 ${cls}`, 'aria-hidden': 'true' }, text);
  const left = hour('sky-h-left', '6 pm');
  const right = hour('sky-h-right', '6 am');
  const dial = el('div', { class: 'sky-dial' }, hour('sky-h-top', '12 am'), left, face, right, hour('sky-h-bottom', 'noon'));
  const clockTray = el('div', { class: 'tray' }, dial);
  const plaque = el('span', { class: 'lbl' });
  const clock = el('figure', { class: 'photo-frame sky-clock', 'data-visual': '' },
    clockTray, el('figcaption', { class: 'caption' }, plaque));
  let centre = null;
  let rings = null;

  /* the day: one strip, or two (each named) on one hour axis */
  const label = el('span', { class: 'lbl t1', hidden: true });
  const strip = el('canvas', { class: 'sky-strip', role: 'img' });
  const label2 = el('span', { class: 'lbl t1', hidden: true });
  const strip2 = el('canvas', { class: 'sky-strip', role: 'img', hidden: true });
  const stripFig = el('figure', { class: 'pixel-chart sky-day', 'data-visual': '' }, label, strip, label2, strip2,
    el('div', { class: 'pixel-axis', 'aria-hidden': 'true' }, ['12 am', '6 am', 'noon', '6 pm'].map((t) => el('span', {}, t))));
  const facts = el('dl', { class: 'pairs' });
  const versus = el('table', { class: 'table sky-vs', hidden: true });
  const note = el('p', {});
  // comparing with the newest day while today has no colour yet: the one-day note's words, on a
  // line of their own under the difference (today is no day of the year image yet then)
  const quiet = el('p', { hidden: true });
  const dayBlock = el('div', { class: 'stack' }, stripFig, facts, versus, note, quiet);
  let factsKey = '';
  let versusKey = '';

  /* the day's pictures (or the two days') */
  const picBlock = el('div', { class: 'stack' });
  const shapes = new Map();       // a picture's address -> [width, height], once it has loaded
  const framedAs = new WeakMap(); // a frame -> the shape it shows (width / height)
  let picKey = '';
  let grown = null;               // today's slit-scan: { fig, src, opts, date }, for its newer copies

  /* the year (its name says how its columns go: drawYear() sets it); an arrow over the bar's
     day, and under the held one while comparing */
  const bars = el('canvas', { class: 'sky-bars', role: 'img' });
  const pointer = el('div', { class: 'sky-pointer', 'aria-hidden': 'true' }, sprite('arrow-down'));
  const under = el('div', { class: 'sky-pointer is-under', 'aria-hidden': 'true', hidden: true }, sprite('arrow-up'));
  const months = el('div', { class: 'sky-months', 'aria-hidden': 'true' });
  const yearBlock = el('div', { class: 'stack is-tight', 'data-visual': '' }, pointer, bars, under, months);
  let barGeo = null;
  let monthKey = '';

  /* the head: the bar's day by its date between the kit's pager-bar arrows (its pager() swaps
     whole pages, so only its look), and the compare toggle under them. Made once: a page drawn
     again keeps the focus on them */
  const prev = button('previous day', { kind: 'secondary', icon: 'arrow-left', iconOnly: true, onClick: () => step(-1) });
  const next = button('next day', { kind: 'secondary', icon: 'arrow-right', iconOnly: true, onClick: () => step(1) });
  const date = button('', { kind: 'quiet', iconAfter: 'caret-down', onClick: () => openDays() });
  prev.dataset.key = 'prev';
  next.dataset.key = 'next';
  date.dataset.key = 'date';
  date.setAttribute('aria-haspopup', 'dialog');
  const dateWords = date.querySelector('.lbl');
  // the date sits over hidden copies of the widest it can say, so the arrows never move
  const count = el('span', { class: 'sky-count' }, date);
  let widestKey = '';
  // the bar's polite line sits beside the head, not in it: newer files that leave one day hide
  // the head, and "showing ..." is still said
  const said = el('span', { class: 'sr-only sky-said', 'aria-live': 'polite' });
  const say = sayer(said);
  const bar = el('div', {
    class: 'pager-bar', role: 'group', 'aria-label': 'days',
    'aria-keyshortcuts': 'ArrowLeft ArrowRight PageUp PageDown Home End',
  }, prev, count, next);
  const compare = el('button', { type: 'button', class: 'toggle', 'aria-pressed': 'false', 'data-key': 'compare' },
    el('span', { class: 'lbl' }, 'compare'));
  const withLine = el('p', { class: 't2', id: 'sky-with', hidden: true });
  const head = el('div', { class: 'stack is-tight is-center sky-head' }, bar, el('div', { class: 'toggles' }, compare), withLine);

  // with the focus in the bar (an arrow or the date): a day, a week, or the first or the newest
  // day in one press (the timelapse player's keys), so a long year is not hundreds of presses away
  bar.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const n = m.days.length;
    let to;
    switch (e.key) {
      case 'ArrowLeft': to = stepTo(at, -1, held, n); break;
      case 'ArrowRight': to = stepTo(at, 1, held, n); break;
      case 'PageUp': to = stepTo(at, -WEEK, held, n); break;
      case 'PageDown': to = stepTo(at, WEEK, held, n); break;
      case 'Home': to = edgeTo('first', held, n); break;
      case 'End': to = edgeTo('last', held, n); break;
      default: return;
    }
    e.preventDefault();
    go(to);
  });

  compare.addEventListener('click', () => {
    const ref = refDay(m);
    if (held >= 0) {
      held = -1;
      draw();
      remember();
      say(`showing ${dayName(m.days[at], ref)}`);
      return;
    }
    if (m.days.length < 2) return;
    ({ at, held } = compareOn(at, m.days.length));
    draw();
    remember();
    say(`comparing ${dayName(m.days[at], ref)} with ${dayName(m.days[held], ref)}`);
  });

  const slot = el('div', {});
  const tray = el('div', { class: 'tray' }, el('div', { class: 'stack' }, head, said, slot));
  let folder = null;
  let keys = [];

  /** Where the focus goes when its control is gone and nothing stands in for it: the picked tab,
   *  else the date. */
  const spare = () => [folder?.querySelector('[role="tab"][aria-selected="true"]'), date];

  /** The tabs (or a plain frame for the day alone) around the tray. */
  function buildFolder() {
    keys = tabKeys(m);
    if (!keys.includes(tab)) tab = 'day';
    let made;
    if (keys.length > 1) {
      made = tabs(keys.map((k) => ({ key: k, label: k })), {
        selected: tab,
        label: 'sky clock',
        onChange: (k) => {
          tab = k;
          fill();
          remember();
        },
      });
      made.querySelector('[role="tabpanel"]').append(tray);
    } else {
      made = el('div', { class: 'frame' }, tray);
    }
    folder?.replaceWith(made);
    folder = made;
  }

  function fill() {
    const block = tab === 'year' ? yearBlock : tab === 'pictures' ? picBlock : dayBlock;
    if (slot.firstChild !== block) slot.replaceChildren(block);
    draw();
  }

  /** The content width of a tray, in CSS px. */
  const roomIn = (n) => {
    const cs = getComputedStyle(n);
    return n.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  };

  /** The dial: what is left beside the hour words, at most 150 ap and half the window's height
   *  (less the 4 ap of air kept over the plaque: sky.css), 60 ap at least where that fits. Even,
   *  so the 16 ap sun sits on whole art pixels. */
  function dialSize() {
    const px = pixelSize();
    const side = Math.max(left.getBoundingClientRect().width, right.getBoundingClientRect().width);
    const room = Math.floor((roomIn(clockTray) - 2 * side) / px) - 6;   // the two 2 ap gaps, and air
    const tall = Math.floor((window.innerHeight * 0.5) / px) - 4;
    const size = Math.max(40, Math.min(room, 150, Math.max(60, tall)));
    return size - (size % 2);
  }

  /** The hidden copies under the date: "today", "yesterday" and "nov 00" for each month there
   *  are days in, each with its caret (only when the months change: the date keeps its node). */
  function widestCopies() {
    const all = dates();
    const list = monthsOf(all[0], all.at(-1));
    const key = list.join();
    if (key === widestKey) return;
    widestKey = key;
    for (const n of count.querySelectorAll('.sky-widest')) n.remove();
    const words = ['today', 'yesterday', ...list.map((ym) => `${MONTHS[+ym.slice(5) - 1]} 00`)];
    count.append(...words.map((w) => el('span', { class: 'btn-quiet sky-widest', 'aria-hidden': 'true' },
      el('span', { class: 'lbl' }, w), sprite('caret-down'))));
  }

  function draw() {
    const { days } = m;
    const day = days[at];
    const ref = refDay(m);
    const nm = nowMinute(m);
    const two = pair();

    // the dial: every day, or the two being compared (two fat rings say so)
    rings = two
      ? drawDial(canvas, m.year, two, { size: dialSize(), at: two.indexOf(day), nowMinute: nm })
      : drawDial(canvas, m.year, days, { size: dialSize(), at, nowMinute: nm });
    const n = rings.shown.length;
    if (two) {
      canvas.setAttribute('aria-label',
        `the sky clock: ${shortName(two[0], ref)} inside, ${shortName(two[1], ref)} outside, midnight at the top`);
    } else {
      canvas.setAttribute('aria-label', n > 1
        ? `the sky clock: ${fmtNum(n)} days as rings, the newest outside, midnight at the top`
        : 'the sky clock: one day as a ring, midnight at the top');
    }
    setText(plaque, two ? `${shortName(two[0], ref)} · ${shortName(two[1], ref)}` : dayName(day, ref));
    const body = sunUp(m) ? 'sun' : 'moon';
    if (centre?.dataset.name !== body) {
      const s = sprite(body);
      s.dataset.name = body;
      if (centre) centre.replaceWith(s);
      else face.append(s);
      centre = s;
    }
    centre.hidden = rings.r0 < 10;   // a small dial's hole has no room for it

    // the head: the bar's day, its arrows, compare
    head.hidden = days.length < 2;
    const short = shortName(day, ref);
    setText(dateWords, short);
    date.setAttribute('aria-label', `${short}, pick a day`);
    widestCopies();
    const focused = document.activeElement;
    const off = arrowsOff(at, held, days.length);
    prev.disabled = off.prev;
    next.disabled = off.next;
    // the arrow just pressed may have switched off: the focus goes to the other one (or the date)
    if (focused === prev && prev.disabled) (next.disabled ? date : next).focus();
    if (focused === next && next.disabled) (prev.disabled ? date : prev).focus();
    compare.setAttribute('aria-pressed', String(!!two));
    if (two) compare.setAttribute('aria-describedby', 'sky-with');
    else compare.removeAttribute('aria-describedby');
    setText(withLine, two ? `with ${shortName(days[held], ref)}` : '');
    withLine.hidden = !two;

    if (tab === 'pictures') drawPictures(ref);
    else if (tab === 'year') drawYear(ref, nm);
    else drawDay(ref, nm);
  }

  /** A strip's name for a screen reader ("today so far: the sky from midnight to now"). */
  function stripName(day, ref, nm) {
    const name = dayName(day, ref);
    if (!day.filled) return `${name}: no colours`;
    // today's strip stops at now (or at the newest colour, when the files are old)
    let span = 'from midnight to midnight';
    if (day.isToday) span = nm != null ? 'from midnight to now' : m.updated ? `from midnight to ${fmtTime(m.updated)}` : 'from midnight';
    else if (name === 'today') span = 'from midnight';   // a newer image than its index, just after midnight
    return `${name === 'today' ? 'today so far' : name}: the sky ${span}`;
  }

  function paintStrip(c, day, ref, nm, w) {
    drawStrip(c, m.year, day, { w, h: 12, nowMinute: day.isToday ? nm : null });
    c.setAttribute('aria-label', stripName(day, ref, nm));
  }

  /** A strip's label while comparing: the short name and what holds for it ("today · so far").
   *  Old files say when their newest colour was: how long ago on today's strip ("today · last
   *  update 2 hr ago"), its time on a past day's own strip ("yesterday · last update 9:40 pm"). */
  function stripLabel(day, ref) {
    const newest = day === m.days.at(-1);
    const last = newest && isStale(m) ? m.updated ?? m.generated : null;
    const lastUpdate = !last ? '' : day.date !== ref && kcDateKey(last) === day.date ? fmtTime(last) : ago(last);
    return shortName(day, ref) + stripTail(day, { today: day.isToday || day.date === ref, newest, lastUpdate });
  }

  function drawDay(ref, nm) {
    const px = pixelSize();
    const room = Math.floor(roomIn(tray) / px);
    const w = STRIPS.find((s) => s <= room) ?? STRIPS.at(-1);
    stripFig.style.setProperty('--sky-q', String(w / 4));
    const two = pair();
    label.hidden = !two;
    label2.hidden = !two;
    strip2.hidden = !two;
    facts.hidden = !!two;
    if (two) {
      drawTwoDays(two, ref, nm, w);
      return;
    }
    versus.hidden = true;
    quiet.hidden = true;
    const day = m.days[at];
    stripFig.hidden = !day.filled;
    paintStrip(strip, day, ref, nm, w);

    const rows = [];
    if (day.sunrise) rows.push(['sunrise', fmtTime(day.sunrise)]);
    if (day.sunset) rows.push(['sunset', fmtTime(day.sunset)]);
    const length = lengthText(day.sunrise, day.sunset);
    if (length) rows.push(['daylight', length]);
    const key = JSON.stringify(rows);
    if (key !== factsKey) {
      factsKey = key;
      facts.replaceChildren(...rows.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)]));
    }
    facts.hidden = !rows.length;

    // one line at most. The newest day says when the files are old (no now tick then either), or
    // that today has no colour yet; a finished day with under 12 hours of colour says so (the
    // page can't know why: the camera, the PC, a night on IR)
    const newest = at === m.days.length - 1;
    let text = '';
    if (!day.filled) text = 'no colours that day.';
    else if (newest && isStale(m) && (m.updated || m.generated)) text = `last update ${ago(m.updated ?? m.generated)}.`;
    else if (newest && quietToday(m)) text = 'no sky colours yet today.';
    else if (!day.isToday && day.filled < HALF_DAY) text = 'only part of that day has colours.';
    setText(note, text);
    note.hidden = !text;
  }

  /** Two days: both strips (a day with no colours is its flat line), a table of their sunrise,
   *  sunset and daylight, and the difference in words, from the table's own minutes. */
  function drawTwoDays([a, b], ref, nm, w) {
    stripFig.hidden = false;
    setText(label, stripLabel(a, ref));
    setText(label2, stripLabel(b, ref));
    paintStrip(strip, a, ref, nm, w);
    paintStrip(strip2, b, ref, nm, w);

    const cells = (d) => [d.sunrise ? fmtTime(d.sunrise) : '', d.sunset ? fmtTime(d.sunset) : '', lengthText(d.sunrise, d.sunset)];
    const ca = cells(a);
    const cb = cells(b);
    const rows = ['sunrise', 'sunset', 'daylight'].map((k, i) => [k, ca[i], cb[i]]).filter((r) => r[1] || r[2]);
    const heads = [shortName(a, ref), shortName(b, ref)];
    const key = JSON.stringify([heads, rows]);
    if (key !== versusKey) {
      versusKey = key;
      const td = (v) => el('td', {}, v || el('span', { class: 'sr-only' }, 'not known'));
      versus.replaceChildren(
        el('caption', { class: 'sr-only' }, 'sunrise, sunset and daylight'),
        el('thead', {}, el('tr', {}, el('td', {}), heads.map((h) => el('th', { scope: 'col' }, h)))),
        el('tbody', {}, rows.map(([k, x, y]) => el('tr', {}, el('th', { scope: 'row' }, k), td(x), td(y)))));
    }
    versus.hidden = !rows.length;

    const factsOf = (d) => ({
      name: shortName(d, ref),
      rise: minuteOf(d.sunrise),
      set: minuteOf(d.sunset),
      length: daylight(d.sunrise, d.sunset),
    });
    const text = diffWords({ older: factsOf(a), newer: factsOf(b), present: b.date === ref });
    setText(note, text);
    note.hidden = !text;
    const none = b === m.days.at(-1) && quietToday(m) ? 'no sky colours yet today.' : '';
    setText(quiet, none);
    quiet.hidden = !none;
  }

  /** today's slit-scan grows all day at one address: the time of the newest colour in its
   *  query fetches the newer copy each time the files are read again (the server ignores it) */
  const slitOf = (day) => (day.isToday && day.slitscan && m.updated
    ? `${day.slitscan}?v=${encodeURIComponent(m.updated)}` : day.slitscan);

  /** Short names, as the core pages' photos have ("the window at noon, wed, dec 2"): the photo
   *  sheet's title is the name, and the plaque already says how the picture goes. */
  function slitAlt(day, ref) {
    const name = dayName(day, ref);
    if (day.isToday && day.date === ref) return 'the window so far today';   // (the files' "today" can be yesterday by now)
    if (day.isToday && m.updated) return `the window until ${fmtTime(m.updated)}, ${name}`;
    return `the window all day, ${name}`;
  }
  const sliceAlt = (day, ref) => `the window from dawn to dusk, ${dayName(day, ref)}`;

  /** The day's slit-scan and time slice, or the two days' side by side. Each opens at the
   *  server's shape (2:1, 16:9) and takes its picture's own shape once that has loaded, so a
   *  thinner strip is never cropped. */
  function drawPictures(ref) {
    const two = pair();
    const shown = two ?? [m.days[at]];
    const words = shown.map((d) => [d.date, d.slitscan, d.timeslice, d.isToday, dayName(d, ref), shortName(d, ref), slitAlt(d, ref)]);
    const key = JSON.stringify([!!two, words]);
    if (key === picKey) {
      // the same pictures: a newer copy of today's slit-scan takes the old one's place once it
      // has loaded (the kit's setSrc keeps the old one until then), at its own shape
      const day = grown && shown.find((d) => d.date === grown.date);
      const slit = day ? slitOf(day) : null;
      if (slit && grown.src !== slit && picBlock.contains(grown.fig)) {
        const { fig, opts } = grown;
        grown.src = slit;
        fig.setSrc(slit, { keep: true }).then((ok) => {
          if (ok && grown?.fig === fig) fit(fig, slit, 2, opts);
        });
      }
      return;
    }
    picKey = key;
    grown = null;
    const parts = two ? twoDaysPictures(two, ref) : oneDayPictures(shown[0], ref);
    const f = focusIn(picBlock);
    picBlock.replaceChildren(...parts);
    focusAgain(picBlock, f, spare);
  }

  function oneDayPictures(day, ref) {
    const live = day.isToday && day.date === ref;
    const slit = slitOf(day);
    const slitOpts = { caption: live ? 'so far today' : 'a strip a minute', alt: slitAlt(day, ref) };
    const sliceOpts = { caption: 'dawn to dusk', alt: sliceAlt(day, ref) };
    const parts = [];
    if (slit) {
      const fig = framed(slit, 2, slitOpts);
      if (day.isToday) grown = { fig, src: slit, opts: slitOpts, date: day.date };
      parts.push(fig);
    }
    if (day.timeslice) parts.push(framed(day.timeslice, 16 / 9, sliceOpts));
    if (!parts.length) {
      const none = dayName(day, ref) === 'today' ? 'no pictures yet today.' : 'no pictures that day.';
      parts.push(emptyFrame(none, { picture: 'sleepy-bird', ratio: '2 / 1' }));
    }
    return parts;
  }

  /** A row per kind of picture either day has (its name over it), the older day on the left;
   *  the plaques name the days. No room for the pixel switch beside each: the one-day view has
   *  it, and a click still opens a picture full size. */
  function twoDaysPictures(two, ref) {
    const kinds = [
      { words: 'a strip a minute', ratio: 2, src: slitOf, alt: slitAlt },
      { words: 'dawn to dusk', ratio: 16 / 9, src: (d) => d.timeslice, alt: sliceAlt },
    ];
    const parts = [];
    for (const kind of kinds) {
      if (!two.some((d) => kind.src(d))) continue;
      const cells = two.map((d) => {
        const src = kind.src(d);
        // a screen reader hears whose cell it is (the eye has its place under the other's plaque)
        if (!src) {
          return el('p', { class: 't1' }, el('span', { class: 'sr-only' }, `${shortName(d, ref)}: `),
            d.isToday ? 'not made yet' : 'none that day');
        }
        const opts = { caption: shortName(d, ref), alt: kind.alt(d, ref), toggle: false };
        const fig = framed(src, kind.ratio, opts);
        if (d.isToday && kind.ratio === 2) grown = { fig, src, opts, date: d.date };
        return fig;
      });
      parts.push(el('p', { class: 't1' }, kind.words), el('div', { class: 'sky-pairs' }, cells));
    }
    if (!parts.length) parts.push(emptyFrame('no pictures those days.', { picture: 'sleepy-bird', ratio: '2 / 1' }));
    return parts;
  }

  /** A picture in the kit's photo frame, at its own shape once that is known. A thin one (more
   *  than 4 times wider than tall: the demo's strips) has no room for the pixel switch or a
   *  44px tap target, so it is only a picture: the other one switches both, and opening it
   *  would show the same thin strip. opts.toggle false: no pixel switch (two days side by side). */
  function framed(src, ratio, opts) {
    const known = shapes.get(src);
    const thin = !!known && known[0] / known[1] > 4;
    const fig = photoFrame({
      src, caption: opts.caption, alt: opts.alt,
      ratio: known ? `${known[0]} / ${known[1]}` : ratio === 2 ? '2 / 1' : '16 / 9',
      toggle: !thin && opts.toggle !== false,
      open: !thin,
    });
    framedAs.set(fig, known ? known[0] / known[1] : ratio);
    if (!known) fit(fig, src, ratio, opts);
    return fig;
  }

  /** Once the picture has loaded (it is in the cache then): when its shape is not the frame's,
   *  the frame again at the picture's own, where it stands, with the focus where it was. Never
   *  under an open sheet (its photo opened it, and the focus goes back to that photo): that
   *  waits until the sheet has closed. */
  function fit(fig, src, ratio, opts) {
    const probe = new Image();
    probe.onload = () => {
      const w = probe.naturalWidth;
      const h = probe.naturalHeight;
      if (!w || !h) return;
      shapes.set(src, [w, h]);
      whenNoSheet(() => {
        const was = framedAs.get(fig) ?? ratio;
        if (Math.abs(w / h - was) / was <= 0.02 || !picBlock.contains(fig)) return;
        const f = focusIn(fig);
        const again = framed(src, ratio, opts);
        fig.replaceWith(again);
        if (grown?.fig === fig) grown.fig = again;
        focusAgain(again, f, spare);
      });
    };
    probe.src = rootURL(src);
  }

  function drawYear(ref, nm) {
    const px = pixelSize();
    const w = Math.max(7, Math.min(MAX_ROWS, Math.floor(roomIn(tray) / px)));
    barGeo = drawBars(bars, m.year, m.days, { w, h: 60, nowMinute: nm });
    const { n, cols, cw, grouped } = barGeo;
    const two = pair();
    bars.setAttribute('aria-label', (grouped
      ? `the year: ${fmtNum(n)} days in ${fmtNum(cols)} columns, midnight at the top`
      : 'the year: a column for each day, midnight at the top')
      + (two ? `. ${shortName(two[0], ref)} and ${shortName(two[1], ref)} are marked.` : ''));
    // the column drawBars draws day i in (grouped: the last whose days begin at or before it)
    const colOf = (i) => (grouped ? Math.ceil(((i + 1) * cols) / n) - 1 : i * cw);
    const middle = (i) => (grouped ? colOf(i) : i * cw + Math.floor(cw / 2));
    // an arrow's tip (its 4th column) over (or under) the day's column, at the ends too: it may
    // stand out 3 ap past the columns, into the tray's padding (5 ap at least)
    const place = (arrow, i) => {
      arrow.style.left = `calc(${Math.max(-3, Math.min(cols - 4, middle(i) - 3))} * var(--px))`;
    };
    place(pointer.firstChild, at);
    under.hidden = held < 0;
    if (held >= 0) {
      place(under.firstChild, held);
      // both days in one column (a long year): only the arrow over it
      under.firstChild.style.visibility = grouped && colOf(held) === colOf(at) ? 'hidden' : '';
    }
    // month words at the 1sts (22 ap apart at least, never past the end); the first day's month
    // too, when its 1st is off the left edge and there is room
    const key = `${barGeo.cols}|${barGeo.cw}|${barGeo.n}|${m.days[0].date}`;
    if (key === monthKey) return;
    monthKey = key;
    const starts = m.days.map((d, i) => [i, d]).filter(([, d]) => d.date.endsWith('-01'));
    if (!m.days[0].date.endsWith('-01') && (!starts.length || colOf(starts[0][0]) >= 22)) starts.unshift([0, m.days[0]]);
    const marks = [];
    let last = -99;
    for (const [i, d] of starts) {
      const mx = colOf(i);
      if (mx - last < 22 || mx > barGeo.cols - 14) continue;
      last = mx;
      marks.push(el('span', { class: 'lbl', style: { left: `calc(${mx} * var(--px))` } }, MONTHS[+d.date.slice(5, 7) - 1]));
    }
    months.replaceChildren(...marks);
  }

  /** The view in the address bar: only what differs from a fresh page, always in the same order
   *  (?day, ?with, ?tab after anything else), so a link to the same view reads the same. */
  function remember() {
    const url = new URL(location.href);
    for (const k of ['day', 'with', 'tab']) url.searchParams.delete(k);
    if (at !== m.days.length - 1) url.searchParams.set('day', m.days[at].date);
    if (held >= 0) url.searchParams.set('with', m.days[held].date);
    if (tab !== 'day') url.searchParams.set('tab', tab);
    if (url.href !== location.href) history.replaceState(history.state, '', url);
  }

  /** Where the bar is, for a screen reader: "fri, nov 20" or "fri, nov 20, with today". */
  function where() {
    const ref = refDay(m);
    const name = dayName(m.days[at], ref);
    return held >= 0 ? `${name}, with ${shortName(m.days[held], ref)}` : name;
  }

  /** Pick day i (a key, a ring, a column, a step): another day moves the bar, the held day swaps
   *  the two, the bar's own changes nothing. A screen reader hears where it went. */
  function go(i, { quiet = false } = {}) {
    const v = pickTo(Math.max(0, Math.min(m.days.length - 1, i)), at, held);
    if (v.at !== at || v.held !== held) {
      ({ at, held } = v);
      draw();
      remember();
    }
    if (!quiet) say(where());
  }
  const step = (by) => go(stepTo(at, by, held, m.days.length));

  /** The days sheet: a month a page, a key for every day there is. Built on each open (today's
   *  chip is its colour so far), never drawn again while it is open; a pick lands once it has
   *  closed (the page's own words are hidden under a sheet). */
  function openDays() {
    if (m.days.length < 2) return;
    const ref = refDay(m);
    const nm = nowMinute(m);
    const all = dates();
    const firstDate = all[0];
    const lastDate = all.at(-1);
    const list = monthsOf(firstDate, lastDate);
    const indexOf = (d) => dayNo(d) - dayNo(firstDate);
    let shown = monthOf(all[at]);
    let picked = -1;

    const prevM = button('previous month', { kind: 'secondary', icon: 'arrow-left', iconOnly: true, onClick: () => turn(-1) });
    const nextM = button('next month', { kind: 'secondary', icon: 'arrow-right', iconOnly: true, onClick: () => turn(1) });
    const word = el('span', {});
    const monthSaid = el('span', { class: 'sr-only', 'aria-live': 'polite' });
    const sayMonth = sayer(monthSaid);
    const grid = el('div', {
      class: 'sky-grid', role: 'group',
      'aria-keyshortcuts': 'ArrowLeft ArrowRight ArrowUp ArrowDown PageUp PageDown Home End',
    });
    const week = el('div', { class: 'sky-week', 'aria-hidden': 'true' }, WEEKDAYS.map((w) => el('span', { class: 'lbl' }, w)));
    const cal = el('div', { class: 'sky-cal' },
      el('div', { class: 'pager-bar' }, prevM,
        el('span', { class: 'pager-count sky-count' }, word,
          list.map((ym) => el('span', { class: 'sky-widest', 'aria-hidden': 'true' }, monthWord(ym)))),
        nextM, monthSaid),
      week,
      grid);

    const sky = new Map(all.map((d, i) => [d, skyOfDay(m, m.days[i], nm)]));
    const keyOf = ({ d, date: on }) => {
      const i = indexOf(on);
      const rgb = sky.get(on);
      return el('button', {
        type: 'button', class: 'toggle sky-key', 'aria-pressed': String(i === at || i === held), 'data-date': on,
        'aria-label': keyName(fmtDate(on), { today: on === ref, empty: !m.days[i].filled, compared: i === held }),
      }, el('span', { class: 'lbl sky-n' }, String(d)),
      el('span', { class: 'sky-chip', 'data-visual': '', style: rgb ? { '--c': `rgb(${rgb.join(', ')})` } : null }));
    };

    function fillMonth(ym) {
      shown = ym;
      setText(word, monthWord(ym));
      grid.setAttribute('aria-label', monthName(ym));
      grid.replaceChildren(...monthCells(ym, firstDate, lastDate).map((c) => {
        if (c.kind === 'key') return keyOf(c);
        if (c.kind === 'off') return el('span', { class: 'sky-off', 'aria-hidden': 'true' }, el('span', { class: 'lbl' }, String(c.d)));
        return el('span', { 'aria-hidden': 'true' });
      }));
      const k = list.indexOf(ym);
      const focused = document.activeElement;
      prevM.disabled = k <= 0;
      nextM.disabled = k >= list.length - 1;
      // the arrow just pressed may have switched off (the kit hides it, its spot kept): the other
      if (focused === prevM && prevM.disabled && !nextM.disabled) nextM.focus();
      if (focused === nextM && nextM.disabled && !prevM.disabled) prevM.focus();
    }

    function turn(by) {
      const k = list.indexOf(shown) + by;
      if (k < 0 || k >= list.length) return;
      fillMonth(list[k]);
      sayMonth(monthName(list[k]));
    }

    /** n (a day's key, a month arrow) whole in the part of the sheet that scrolls (a phone held
     *  sideways), with room for its focus ring, moved by hand: the sheet may still be sliding in.
     *  The top edge never cuts the month bar or the weekdays in half: it goes to the nearest
     *  clean edge that keeps n whole (the sheet's top, the weekdays' top, the keys' top). */
    function inView(n) {
      const box = cal.closest('.sheet-body');
      if (!box) return;
      const air = 3 * pixelSize();   // the focus ring's room
      const br = box.getBoundingClientRect();
      const top = br.top + box.clientTop;
      const left = br.left + box.clientLeft;
      const r = n.getBoundingClientRect();
      const fits = (y) => r.top - air >= y - 0.5 && r.bottom + air <= y + box.clientHeight + 0.5;
      let y = top;   // where the top edge goes, measured where everything is now
      if (r.top - air < top) y = r.top - air;
      else if (r.bottom + air > top + box.clientHeight) y = r.bottom + air - box.clientHeight;
      const first = top - box.scrollTop;
      const wr = week.getBoundingClientRect();
      if (y > first + 0.5 && y < wr.bottom - 0.5) {
        const clean = [first, wr.top, wr.bottom].filter(fits).sort((a, b) => Math.abs(a - y) - Math.abs(b - y));
        if (clean.length) [y] = clean;
      }
      if (Math.abs(y - top) >= 0.5) box.scrollTop += y - top;
      if (r.left - air < left) box.scrollLeft -= left - (r.left - air);
      else if (r.right + air > left + box.clientWidth) box.scrollLeft += r.right + air - (left + box.clientWidth);
    }

    /** The focus on a day's key, the key in view. */
    function focusKey(on) {
      const k = grid.querySelector(`[data-date="${on}"]`);
      if (!k) return;
      k.focus({ preventScroll: true });
      inView(k);
    }

    grid.addEventListener('click', (e) => {
      const k = e.target.closest('.sky-key');
      if (!k) return;
      picked = indexOf(k.dataset.date);
      closeSheet();
    });
    // whatever the keys bring the focus to (Tab onto a day's key or a month arrow): whole in view
    // with its ring (Firefox leaves it half under the edge). Never under a press: the key would
    // move from under the finger
    cal.addEventListener('focusin', (e) => {
      if (hasRing(e.target)) inView(e.target);
    });
    // moving never picks: enter or space does (the key is a button)
    grid.addEventListener('keydown', (e) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const k = e.target.closest?.('.sky-key');
      if (!k) return;
      const to = calMove(k.dataset.date, e.key, firstDate, lastDate);
      if (to === undefined) return;
      e.preventDefault();
      if (monthOf(to) !== shown) fillMonth(monthOf(to));
      focusKey(to);
    });

    fillMonth(shown);
    openSheet(cal, {
      title: 'pick a day',
      opener: date,
      onClose: () => {
        if (picked >= 0 && picked !== at && picked < m.days.length) go(picked);
      },
    });
    // the part that scrolls is no Tab stop of its own (Firefox makes one of a box that scrolls):
    // the keys bring themselves into view
    cal.closest('.sheet-body')?.setAttribute('tabindex', '-1');
    focusKey(all[at]);
  }

  // a tap on a ring picks its day (comparing: the held ring swaps the two)
  canvas.addEventListener('click', (e) => {
    if (!rings) return;
    const box = canvas.getBoundingClientRect();
    const scale = box.width / canvas.width;
    const r = Math.hypot((e.clientX - box.left) / scale - rings.c, (e.clientY - box.top) / scale - rings.c);
    if (r < rings.r0 || r >= rings.R) return;
    let k = 0;
    while (k < rings.shown.length - 1 && r - rings.r0 >= rings.edges[k + 1]) k++;
    go(m.days.indexOf(rings.shown[k]));
  });
  // a tap on a column picks its day
  bars.addEventListener('click', (e) => {
    if (!barGeo) return;
    const box = bars.getBoundingClientRect();
    const x = Math.floor((e.clientX - box.left) / (box.width / bars.width));
    go(barGeo.grouped ? Math.floor((x * barGeo.n) / barGeo.cols) : Math.floor(x / barGeo.cw));
  });

  buildFolder();
  const cols = el('div', { class: 'cols is-main-side sky-cols' }, clock, folder);
  main.append(cols);
  // a photo reached from the keys comes all the way into view, its ring clear of the phone nav:
  // Firefox brings a focus in without the page's scroll-padding and stops when part of it shows
  cols.addEventListener('focusin', (e) => {
    const box = e.target.closest?.('.pixel-photo');
    if (!box || !hasRing(e.target)) return;
    const pad = parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom) || 0;
    const r = box.getBoundingClientRect();
    if (r.bottom > window.innerHeight - pad) box.scrollIntoView({ block: 'nearest' });
  });
  slot.replaceChildren(tab === 'year' ? yearBlock : tab === 'pictures' ? picBlock : dayBlock);
  draw();
  if (params.has('day') || params.has('with') || params.has('tab')) remember();   // tidy what was off

  // a new width (the window, the scrollbar, the art pixel size) draws again, next frame, so the
  // observer never loops
  let queued = 0;
  const later = () => {
    if (!queued) queued = requestAnimationFrame(() => {
      queued = 0;
      draw();
    });
  };
  let widths = '';
  const ro = 'ResizeObserver' in window ? new ResizeObserver(() => {
    const now = `${clockTray.clientWidth}|${tray.clientWidth}`;
    if (now !== widths) {
      widths = now;
      later();
    }
  }) : null;
  ro?.observe(clockTray);
  ro?.observe(tray);
  window.addEventListener('resize', later);
  document.addEventListener('ws:pixelgrid', later);
  // the dial's room is what the hour words leave: drawn again once the pixel fonts are in
  document.fonts?.addEventListener('loadingdone', later);

  return {
    kind: 'clock',
    redraw: draw,
    /** Newer files: both days stay by their dates (the newest stays the newest; a held day that
     *  is gone turns compare off, and says so), and the same tab. */
    update(newer) {
      const had = held >= 0;
      const wasIn = !!folder?.contains(document.activeElement);
      ({ at, held } = keepView(dates(), { at, held }, newer.days.map((d) => d.date)));
      m = newer;
      monthKey = '';
      if (tabKeys(m).join() !== keys.join()) {
        const f = focusIn(folder);
        buildFolder();
        fill();
        focusAgain(folder, f, spare);
      } else {
        draw();
      }
      // one day left: the head went with the focus in it. The picked tab takes it, else the tray
      // (home's way: no ring there, site.css), never the page
      const a = document.activeElement;
      if (wasIn && (!a || a === document.body || !a.getClientRects().length)) {
        const t = folder.querySelector('[role="tab"][aria-selected="true"]');
        if (t?.getClientRects().length) t.focus({ preventScroll: true });
        else {
          tray.tabIndex = -1;
          tray.focus({ preventScroll: true });
        }
      }
      remember();
      if (had && held < 0) say(`showing ${dayName(m.days[at], refDay(m))}`);
    },
    stop() {
      ro?.disconnect();
      window.removeEventListener('resize', later);
      document.removeEventListener('ws:pixelgrid', later);
      document.fonts?.removeEventListener('loadingdone', later);
    },
  };
}

/* ----------------------------------------------------------------------
   a page left open
   ---------------------------------------------------------------------- */

/** strict: a file not published yet is null (no colours yet), but one that did not load
 *  rejects, so the page says "did not load" instead of looking wiped. now.json only adds today's
 *  sunrise and sunset and the sun or the moon. */
async function load(fresh = false) {
  const [index, now] = await Promise.all([
    loadJSON('sky/index.json', { strict: true, fresh }),
    loadJSON('now.json', { fresh }),
  ]);
  const year = index && typeof index === 'object' ? await loadYear(index.year_image) : null;
  return { index, now, year };
}

function show(d) {
  const model = readModel(d.index, d.now, d.year);
  if (!model) showEmpty();
  else if (page?.kind === 'clock') page.update(model);
  else {
    clearMain();
    page = clockPage(model);
  }
}

let readAt = 0;     // when the files were read
let reading = false;

/* nothing is drawn again under an open sheet (the photo's own button would go, and the focus
   could not go back to it; the days sheet's keys would no longer match the page): that waits
   until the sheet closes, and only the newest such draw runs (newer files are never lost to
   it: catchUp() below shows them) */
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

/* newer files read while a sheet was open wait in their own place, so a plain draw queued after
   them (the minute tick) never takes their place: whichever runs shows them */
let pending = null;
function catchUp() {
  const d = pending;
  pending = null;
  if (d) show(d);
  else if (page?.kind === 'clock') page.redraw();
}

/** Draw again from the files there are: the now tick moves, the day's words follow the clock. */
function redraw() {
  if (page?.kind === 'clock') afterSheet(catchUp);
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
      pending = d;
      afterSheet(catchUp);
    })
    .catch((err) => console.warn('sky: the files did not load again', err))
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
document.addEventListener('ws:reread', refresh);   // another script read the site's files again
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
    readAt = Date.now();
    show(d);   // built in one go, then added: never half a page
  })
  .catch((err) => {
    console.error(err);
    showBroken();
  });
