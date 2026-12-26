/**
 * timelapse.html: the window at noon, day after day, like a flip-book (docs/pages/PLAN.md §6).
 *
 * Reads data/noon/index.json only: { days: [{ date, photo, thumb, weather, caption }] }, oldest
 * first. A day with no real date, or with neither a photo nor a thumb, is skipped. Old days keep
 * only their thumb (photo: null): those show the thumb, and so does a day whose photo is gone.
 *
 *   no file   one panel: "no noon photos yet."
 *   broken    one panel: "this page did not load." and a "try again" button (a server error,
 *             no connection, or a file that is not JSON)
 *   one day   the photo as a still, with a short note (nothing to play yet)
 *   more      the player: one photo frame that changes its picture in place (setSrc), and a
 *             panel of controls: play / pause and the speed (1× 2× 4× = 2, 4 or 8 days a
 *             second), the day steps around a meter ("12 / 22") that is also a scrubber, the
 *             month steps, then the shown day's weather, snow on the ground and caption.
 *
 * Play never starts by itself. While playing it shows the small thumbs (the next 3 load ahead);
 * paused or stepping it shows the full photo. It stops on the newest day, and play there starts
 * again from the first day.
 * The scrubber: a press or a drag along the meter's bar picks the day under it (thumbs while
 * dragging, the full photo on letting go). A finger scrubs once it moves sideways or taps; an
 * up-down swipe beside the bar still scrolls the page. Where not even one cell of the bar fits
 * beside the count, the bar is left out and the count stands alone between the arrows.
 * Keys work while the focus is inside the player: left / right a day, page up / page down a
 * month, home / end the first / newest day, space plays or pauses (on a focused button, space
 * and enter just press that button).
 * A day whose photo and thumb are both gone shows the kit's silhouette, which hides the date
 * plaque: the date then heads the day's info instead, so the day is always named.
 * Address bar: ?day=YYYY-MM-DD (left out on the newest day; a day that isn't there opens the
 * nearest earlier one) and ?speed=1|2|4 (left out at 1). ?day is never written while playing
 * or scrubbing.
 * A phone held sideways gets the photo beside the controls (assets/css/pages/timelapse.css).
 */
import { mountChrome, loadJSON, el, sprite, fmtDate, fmtNum, pixelSize, rootURL, toDate } from '../core.js';
import {
  panel, photoFrame, button, toggleGroup, meter, hud, weatherHud, emptyState, divider,
} from '../ui.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SPEEDS = { 1: 2, 2: 4, 4: 8 };   // speed -> days a second
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const main = document.getElementById('main');

/** The days that have a picture: oldest first, one per date, every field checked. */
function noonDays(index) {
  const text = (v) => (typeof v === 'string' ? v.trim() : '');
  const byDate = new Map();
  for (const d of Array.isArray(index?.days) ? index.days : []) {
    const date = text(d?.date);
    const photo = text(d?.photo) || null;
    const thumb = text(d?.thumb) || null;
    // toDate() is null for a day that can't be ('2026-02-30'): skipped, never an empty plaque
    if (!DATE.test(date) || !toDate(date) || (!photo && !thumb)) continue;
    byDate.set(date, {
      date,
      photo,
      thumb,
      weather: d.weather && typeof d.weather === 'object' ? d.weather : null,
      caption: text(d.caption),
    });
  }
  return [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

const plaque = (d) => fmtDate(d.date);                          // "wed, dec 2"
const said = (d) => `the window at noon, ${fmtDate(d.date)}`;   // the photo's alt text

/** The shown day: its weather and the snow on the ground as HUD readouts, then its caption.
 *  (hud() gives the point in "1.4 in" its own room, so the outline never closes it up.) */
function dayInfo(d) {
  const snow = Number(d.weather?.snow_depth_in);
  const huds = [
    weatherHud(d.weather, { isDay: true }),   // noon is always daytime
    Number.isFinite(snow) && Math.round(snow * 10) > 0
      ? hud(`${Number(snow.toFixed(1))} in`, { icon: 'snowflake', iconLabel: 'snow on the ground' })
      : null,
  ].filter(Boolean);
  return [
    huds.length ? el('div', { class: 'row' }, huds) : null,
    d.caption ? el('p', {}, d.caption) : null,
  ].filter(Boolean);
}

/** The noon photo in its frame. A day's full photo may be gone from the site (the size budget):
 *  the kit then tries the thumb, and only then shows the silhouette. */
function noonFrame(d) {
  return photoFrame({
    src: d.photo ?? d.thumb, fallback: d.thumb, alt: said(d), caption: plaque(d), ratio: '16 / 9', eager: true,
  });
}

/** The date as a line of the day's info, shown only while the frame shows the silhouette (the
 *  kit hides the plaque then, and nothing else would name the day). It follows the photo box's
 *  `is-missing` class, whichever way the picture came or went. onSwitch runs after it shows or
 *  hides. Fill it with plaque(d). */
function dateWhenMissing(frame, onSwitch) {
  const box = frame.querySelector('.pixel-photo');
  const line = el('p', { class: 't2', hidden: true });
  const sync = () => {
    const missing = !!box?.classList.contains('is-missing');
    if (line.hidden !== missing) return;
    line.hidden = !missing;
    onSwitch?.();
  };
  if (box) new MutationObserver(sync).observe(box, { attributes: true, attributeFilter: ['class'] });
  sync();
  return line;
}

function showEmpty() {
  main.append(panel({}, emptyState('no noon photos yet.', { picture: 'sleepy-bird' })));
}

function showBroken() {
  main.append(panel({}, emptyState('this page did not load. try again soon.', {
    picture: 'sleepy-bird',
    action: button('try again', { kind: 'secondary', onClick: () => location.reload() }),
  })));
}

/** The first day: one photo, nothing to play yet. */
function showStill(d) {
  const frame = noonFrame(d);
  const date = dateWhenMissing(frame);
  date.textContent = plaque(d);
  main.append(el('div', { class: 'cols is-main-side timelapse-player' },
    frame,
    panel({}, el('div', { class: 'stack' },
      date,
      dayInfo(d),
      el('p', { class: 'muted' }, 'one noon photo so far. a new one comes every day at noon.')))));
}

/** Two days or more: the flip-book. */
function showPlayer(days) {
  const n = days.length;
  const params = new URLSearchParams(location.search);

  // where to start: ?day (or the nearest earlier day), else the newest
  let at = n - 1;
  const askedDay = params.get('day') ?? '';
  if (DATE.test(askedDay)) {
    at = 0;
    days.forEach((d, i) => { if (d.date <= askedDay) at = i; });
  }
  let speed = ['1', '2', '4'].includes(params.get('speed')) ? Number(params.get('speed')) : 1;
  let playing = false;
  let run = 0;            // each press of play starts a run; a pause or a step ends it
  let seq = 0;            // the newest picture asked for wins
  let scrub = null;       // a press on the day bar being followed (the scrubber, below)
  let segs = 20;          // meter segments: a first guess, fitted to the row before the first paint (0: no bar)

  // the months that have days, each with its first day: the month steps go there
  const months = [];
  days.forEach((d, i) => {
    const key = d.date.slice(0, 7);
    if (months[months.length - 1]?.key !== key) months.push({ key, at: i });
  });
  const monthOf = (i) => {
    let m = 0;
    while (m + 1 < months.length && months[m + 1].at <= i) m++;
    return m;
  };

  // one frame for the whole run: setSrc() swaps its picture in place, with no flicker
  const frame = noonFrame(days[at]);

  /* ---- the controls ---- */
  const playBtn = button('play', { icon: 'play', onClick: () => (playing ? pause() : play()) });
  const speeds = toggleGroup([
    { key: '1', label: '1×' }, { key: '2', label: '2×' }, { key: '4', label: '4×' },
  ], {
    selected: String(speed),
    label: 'speed',
    onChange: (k) => {
      speed = Number(k);
      remember();
    },
  });
  // what a speed means, for screen readers ("2× speed, 4 days a second"): the name starts with
  // the words on the key, so voice control still finds it by "2×"
  for (const t of speeds.querySelectorAll('.toggle')) {
    t.setAttribute('aria-label', `${t.dataset.key}× speed, ${SPEEDS[t.dataset.key]} days a second`);
  }

  const prev = button('previous day', { kind: 'secondary', icon: 'arrow-left', iconOnly: true, onClick: () => jump(at - 1) });
  const next = button('next day', { kind: 'secondary', icon: 'arrow-right', iconOnly: true, onClick: () => jump(at + 1) });
  // the count, numbers through fmtNum like every count on the site: "12 / 22", "1,101 / 1,101".
  // short: not even the whole count fits between the arrows (years of days on a phone held
  // sideways): the day's number alone ("1,100"). A screen reader still hears "1,100 of 1,101"
  // there (drawMeter()), and the status line says it after every step
  let short = false;
  const count = () => (short ? fmtNum(at + 1) : `${fmtNum(at + 1)} / ${fmtNum(n)}`);
  let gauge = meter(at + 1, n, { text: count(), segments: segs });
  // a pager bar: an arrow at its end goes away and keeps its spot, so nothing jumps
  const steps = el('div', { class: 'pager-bar' }, prev, gauge, next);

  const back = button('', { kind: 'quiet', icon: 'arrow-left', onClick: () => monthStep(-1) });
  const on = button('', { kind: 'quiet', iconAfter: 'arrow-right', onClick: () => monthStep(1) });
  const monthRow = el('div', { class: 'row is-apart', hidden: months.length < 2 }, back, on);

  const rule = divider();
  const dayBox = el('div', { class: 'stack' });
  const date = dateWhenMissing(frame, () => fitDay());   // heads dayBox while the silhouette shows
  const status = el('p', { class: 'sr-only', role: 'status' });   // says the day after a step

  const controls = panel({},
    el('h2', { class: 'sr-only' }, 'play the noon photos'),
    el('div', { class: 'stack' },
      el('div', { class: 'row is-apart' }, playBtn, speeds),
      steps,
      monthRow,
      rule,
      dayBox),
    status);

  // the player: keys work while the focus is anywhere inside it (or on it: click or tab to it)
  const player = el('div', {
    class: 'cols is-main-side timelapse-player',
    role: 'group',
    'aria-label': 'noon photos, day by day',
    tabindex: '0',
    'aria-keyshortcuts': 'ArrowLeft ArrowRight PageUp PageDown Home End Space',
  }, frame, controls);

  /* ---- drawing ---- */
  let countWidth = '';   // the count's box, as wide as the widest count: the arrows never shift
  function drawMeter() {
    const m = meter(at + 1, n, { text: count(), segments: Math.max(1, segs) });
    // no room for even one cell beside the count (a narrow column, a long count): the count
    // alone between the arrows, as in the kit's own pager bar, never a lone cell above it
    if (!segs) m.querySelector('.meter-bar')?.remove();
    const label = m.querySelector('.meter-text');
    if (label) label.style.minWidth = countWidth;
    // the short count's total, for screen readers only (it takes no room)
    if (label && short) label.append(el('span', { class: 'sr-only' }, ` of ${fmtNum(n)}`));
    gauge.replaceWith(m);
    gauge = m;
  }

  // a month step names the month it goes to ("nov"), with its year only across a gap of years
  function monthName(to, from) {
    const [y, mo] = to.split('-').map(Number);
    const [fy, fmo] = from.split('-').map(Number);
    const apart = Math.abs(y * 12 + mo - (fy * 12 + fmo));
    return `${MONTHS[mo - 1]}${apart > 1 && y !== fy ? ` ${y}` : ''}`;
  }

  function setMonth(btn, target, from, words) {
    btn.style.visibility = target ? '' : 'hidden';   // left out, but keeps its spot
    if (!target) return;
    const name = monthName(target.key, from.key);
    btn.querySelector('.lbl').textContent = name;
    btn.setAttribute('aria-label', `${words} ${name}`);
  }

  function drawControls() {
    const focused = document.activeElement;
    drawMeter();
    prev.disabled = at === 0;
    next.disabled = at === n - 1;
    const m = monthOf(at);
    setMonth(back, months[m - 1], months[m], 'back to');
    setMonth(on, months[m + 1], months[m], 'on to');
    // a button that just went away hands the focus to its partner (or to the player)
    const gone = (b) => focused === b && (b.disabled || b.style.visibility === 'hidden');
    const keep = (a, b) => (a.disabled || a.style.visibility === 'hidden' ? b : a);
    if (gone(prev) || gone(next)) keep(gone(prev) ? next : prev, player).focus();
    if (gone(back) || gone(on)) keep(gone(back) ? on : back, player).focus();
  }

  function drawDay(d) {
    date.textContent = plaque(d);
    dayBox.replaceChildren(date, ...dayInfo(d));
    fitDay();
  }

  // the rule and the day's box go away when there is nothing to show under them (a day with no
  // weather and no caption, and its picture showing)
  function fitDay() {
    rule.hidden = dayBox.hidden = ![...dayBox.children].some((c) => !c.hidden);
  }

  /** The view in the address bar: only what differs from a fresh page. */
  function remember() {
    const url = new URL(location.href);
    if (!playing) {
      if (at === n - 1) url.searchParams.delete('day');
      else url.searchParams.set('day', days[at].date);
    }
    if (speed === 1) url.searchParams.delete('speed');
    else url.searchParams.set('speed', String(speed));
    if (url.href !== location.href) history.replaceState(history.state, '', url);
  }

  /** Show day i: the controls at once; the picture as soon as it is drawn, with the plaque,
   *  weather and caption that belong to it. Thumbs while playing, else the full photo. */
  async function go(i, { thumb = false } = {}) {
    at = Math.max(0, Math.min(n - 1, i));
    const d = days[at];
    const mine = ++seq;
    drawControls();
    if (scrub?.live) scrub.moved = true;   // letting go then shows the full photo
    else if (!playing) {   // where it stops, not at every frame (Safari limits replaceState)
      remember();
      status.textContent = `${plaque(d)}, ${fmtNum(at + 1)} of ${fmtNum(n)}`;
    }
    // playing: the thumb (the full photo if the thumb is gone), and a click on the photo still
    // opens the full one; else the full photo (the thumb if the photo is gone)
    const [src, spare] = thumb ? [d.thumb ?? d.photo, d.photo] : [d.photo ?? d.thumb, d.thumb];
    await frame.setSrc(src, { alt: said(d), caption: plaque(d), full: thumb ? d.photo : null, fallback: spare });
    if (mine === seq) drawDay(d);
  }

  /** A step (buttons, keys): stops playing, then shows that day's full photo. */
  function jump(i) {
    const to = Math.max(0, Math.min(n - 1, i));
    if (!playing && to === at) return;
    halt();
    go(to);
  }

  function monthStep(dir) {
    const m = monthOf(at) + dir;
    if (m >= 0 && m < months.length) jump(months[m].at);
  }

  /* ---- play ---- */
  const wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
  const warm = new Set();
  function preload(from) {   // the next 3 thumbs, so play rarely waits for the network
    for (let k = from; k < Math.min(n, from + 3); k++) {
      const src = days[k].thumb ?? days[k].photo;
      if (!warm.has(src)) {
        warm.add(src);
        const im = new Image();
        im.decoding = 'async';
        im.src = rootURL(src);
      }
    }
  }

  function setPlaying(on) {
    playing = on;
    playBtn.querySelector('.spr')?.replaceWith(sprite(on ? 'pause' : 'play'));
    playBtn.querySelector('.lbl').textContent = on ? 'pause' : 'play';
  }

  async function play() {
    const mine = ++run;
    setPlaying(true);
    let i = at >= n - 1 ? 0 : at + 1;   // on the newest day, play starts again from the first
    for (;;) {
      const t = performance.now();
      preload(i + 1);
      await go(i, { thumb: true });
      if (mine !== run) return;
      if (at >= n - 1) break;
      await wait(Math.max(0, 1000 / SPEEDS[speed] - (performance.now() - t)));
      if (mine !== run) return;
      i = at + 1;
    }
    pause();   // it reached the newest day
  }

  /** Stop playing without drawing anything (the step that follows shows its own day). */
  function halt() {
    if (!playing) return;
    run++;
    setPlaying(false);
  }

  /** Pause: stop, then show the day it stopped on as the full photo. */
  function pause() {
    run++;
    setPlaying(false);
    go(at);
  }

  // a click on the photo while playing pauses first (the clear photo then opens on that day)
  frame.addEventListener('click', (e) => {
    if (playing && e.target.closest('.photo-open')) pause();
  }, true);

  player.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    switch (e.key) {
      case 'ArrowLeft': jump(at - 1); break;
      case 'ArrowRight': jump(at + 1); break;
      case 'PageUp': monthStep(-1); break;
      case 'PageDown': monthStep(1); break;
      case 'Home': jump(0); break;
      case 'End': jump(n - 1); break;
      case ' ':
        // a focused button (play, a speed, the photo, an arrow) keeps its own space
        if (e.target.closest('button, a[href], input, select, textarea')) return;
        if (playing) pause();
        else play();
        break;
      default: return;
    }
    e.preventDefault();
  });

  /* ---- the scrubber: a press or a drag along the day bar ---- */
  // The bar spans every day, oldest on the left; a press counts in the bar's own width, from the
  // bar or from the row just above or below it. A mouse scrubs from the press. A finger scrubs
  // once it moves sideways, or on a tap. On the bar a finger only scrubs (touch-action: none);
  // beside it in the row an up-down swipe is the page scrolling (pan-y), and the browser then
  // cancels the press. The listeners sit on the row, which stays put while the meter inside it
  // is redrawn at every step. A row with no room for the bar has nothing to scrub: the arrows,
  // the month steps and the keys still reach every day.
  const barBox = () => gauge.querySelector('.meter-bar')?.getBoundingClientRect();
  const dayAt = (x) => {
    const r = barBox();
    return r?.width ? Math.min(n - 1, Math.max(0, Math.floor(((x - r.left) / r.width) * n))) : at;
  };

  function scrubTo(x) {
    const i = dayAt(x);
    if (i !== at) go(i, { thumb: true });   // thumbs while scrubbing, like play
  }

  function scrubStart(x) {
    scrub.live = true;
    scrub.thumb = playing;   // play left a thumb in the frame
    halt();
    scrubTo(x);
  }

  steps.addEventListener('pointerdown', (e) => {
    if (scrub || !e.isPrimary || e.button !== 0 || e.target.closest('button')) return;
    const r = barBox();
    if (!r || e.clientX < r.left || e.clientX > r.right) return;   // beside the bar: nothing
    try {
      steps.setPointerCapture(e.pointerId);   // the row gets the moves and the letting go
    } catch {
      return;   // the press is already over
    }
    const press = { id: e.pointerId, x: e.clientX, y: e.clientY, live: false };
    scrub = press;
    // A mouse scrubs from the press, a frame later: the browser first moves the focus to the
    // player itself (so the keys work next), and the meter it was pressed on must still be
    // there for that. (A quick click lets go before then: it counts as a tap.)
    if (e.pointerType === 'mouse') {
      requestAnimationFrame(() => {
        if (scrub === press && !press.live) scrubStart(press.x);
      });
    }
  });

  steps.addEventListener('pointermove', (e) => {
    if (!scrub || e.pointerId !== scrub.id) return;
    if (scrub.live) scrubTo(e.clientX);
    else if (Math.abs(e.clientX - scrub.x) > 8) scrubStart(e.clientX);
  });

  // Letting go shows that day's full photo (and writes ?day, and says the day), like a step. A
  // tap (a finger that hardly moved) is a step to the day under it.
  function scrubEnd(e) {
    if (!scrub || e.pointerId !== scrub.id) return;
    const { live, moved, thumb, x, y } = scrub;
    scrub = null;
    if (live) {
      if (moved || thumb) go(at);
    } else if (e.type === 'pointerup' && Math.abs(e.clientX - x) <= 8 && Math.abs(e.clientY - y) <= 8) {
      jump(dayAt(e.clientX));
    }
  }
  steps.addEventListener('pointerup', scrubEnd);
  steps.addEventListener('pointercancel', scrubEnd);
  steps.addEventListener('lostpointercapture', scrubEnd);

  /* ---- the meter fills the row between the arrows ---- */
  // As many segments as fit beside the widest count ("22 / 22", "1,101 / 1,101" with its
  // comma), so the bar is as wide on the second day as on the hundredth; the bar is 3 ap a
  // segment + 3 ap (2 ap cells, 1 ap gaps, a 2 ap rim each side). None when not even one fits
  // (a phone held sideways, a long count): drawMeter() then leaves the bar out.
  const ruler = document.createElement('canvas').getContext('2d');
  function fitSegments() {
    const label = gauge.querySelector('.meter-text');
    if (!label || !steps.clientWidth) return segs;
    const cs = getComputedStyle(label);
    ruler.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const widest = [...'0123456789'].reduce((a, b) => (ruler.measureText(b).width > ruler.measureText(a).width ? b : a));
    const most = fmtNum(n).replace(/\d/g, widest);   // the total as shown, every digit the widest
    const px = pixelSize();
    const whole = (s) => Math.ceil(ruler.measureText(s).width / px) * px;   // whole ap
    const between = steps.clientWidth - prev.offsetWidth - next.offsetWidth
      - 2 * (parseFloat(getComputedStyle(steps).columnGap) || 0) - 2;
    // the arrows may reach into the panel's padding, never past its edge: else the short count
    const pad = parseFloat(getComputedStyle(steps.closest('.panel') ?? steps).paddingLeft) || 0;
    short = between + 2 * pad < whole(`${most} / ${most}`);
    const text = whole(short ? most : `${most} / ${most}`);
    countWidth = `${text}px`;
    const room = between - (parseFloat(getComputedStyle(gauge).columnGap) || 0) - text;
    return Math.max(0, Math.min(60, Math.floor((room / px - 3) / 3)));   // 0: no room, no bar
  }
  function refit() {
    const was = countWidth;
    const s = fitSegments();
    if (s !== segs || countWidth !== was) {
      segs = s;
      drawMeter();
    }
  }

  /* ---- first draw ---- */
  drawControls();
  drawDay(days[at]);
  main.append(player);
  refit();   // measured before the first paint
  if (params.has('day') || params.has('speed')) remember();   // tidy a ?day or ?speed that was off

  // later width changes (rotation, resize, zoom) and the pixel font arriving: fit again, a
  // frame later (re-drawing inside the observer would make it report itself again)
  let lastWidth = steps.clientWidth;
  if ('ResizeObserver' in window) {
    new ResizeObserver(() => {
      if (steps.clientWidth === lastWidth) return;
      lastWidth = steps.clientWidth;
      requestAnimationFrame(refit);
    }).observe(steps);
  } else {
    window.addEventListener('resize', () => requestAnimationFrame(refit));
  }
  document.addEventListener('ws:pixelgrid', () => requestAnimationFrame(refit));
  document.fonts?.ready.then(refit);
  document.fonts?.addEventListener('loadingdone', () => requestAnimationFrame(refit));
}


/* ---- the page: chrome first, then the noon photos (helpers above are ready by now) ---- */
mountChrome({ active: 'timelapse' });
try {
  // strict: a missing file is null ("no noon photos yet."); a server error, no connection or a
  // file that is not JSON throws, and the page says it did not load
  const days = noonDays(await loadJSON('noon/index.json', { strict: true }));
  if (days.length === 0) showEmpty();
  else if (days.length === 1) showStill(days[0]);
  else showPlayer(days);
} catch (err) {
  console.error(err);
  showBroken();
}
