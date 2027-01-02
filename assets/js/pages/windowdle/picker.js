/**
 * windowdle/picker.js: the guess control, made of kit parts (no native input, no new look):
 *   a readout row: the kit's pager bar, an arrow key each side of a HUD readout ("3:15 pm" with
 *     the sun or the moon, "wed, nov 18" with the season's icon). Hold an arrow to repeat.
 *   a scale under it: the kit's meter bar (its cells fill up to the guess, like a slider's
 *     track), the caret-up sprite under it at the guess, the caret-down sprite over it at the
 *     answer once that is out, and an axis of t1 labels.
 * The scale is the slider for the keys and for screen readers (role="slider", aria-valuetext
 * "3:15 pm"): left / down and right / up 5 minutes (a day), page down / page up an hour (a
 * week), home / end, enter = onEnter (guess, or on to the next round; a held enter is one
 * press). A press or a drag along the scale picks the value under it: a mouse from the press,
 * a finger once it moves sideways or on a tap (an up-down swipe still scrolls the page). A
 * step made with an arrow key is said to screen readers where it stops (a polite line).
 *
 *   const p = picker({ kind: 'time', onEnter })     kind 'time' | 'date'
 *   p.node            the control
 *   p.value()         time: the minute of the day (0-1435); date: 'YYYY-MM-DD'
 *   p.set(v)          time: a minute; date: a day number (game.js dayNum)
 *   p.setRange(a, b)  date only: the first and last day (day numbers) it offers
 *   p.reset(v)        a new round: unlocked, no answer shown, at v
 *   p.reveal(a)       lock it and show the answer a (a minute / a day number); the cells step
 *                     from the guess to the answer (at once with reduced motion, and when the
 *                     two are closer the other way round the clock). A Promise.
 *                     a null: only locked.
 *   p.room()          how many cells fit the scale's width now; p.fit(n) draws n cells
 */
import { el, sprite, fmtDate, kcParts, SEASON_META, seasonOf, prefersReducedMotion } from '../../core.js';
import { button, hud } from '../../ui.js';
import { DAY_MIN, STEP, dayKey } from './game.js';

/** A minute of the day as words, like fmtTime: 735 -> "12:15 pm", 0 -> "12:00 am". */
export function clockWords(min) {
  const m = ((Math.round(min) % DAY_MIN) + DAY_MIN) % DAY_MIN;
  const h = Math.floor(m / 60);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}

/** A day number as words: "wed, nov 18"; "nov 18, 2025" in another year (it stays short). */
export function dayWords(n) {
  const key = dayKey(n);
  const other = Number(key.slice(0, 4)) !== kcParts(new Date()).year;
  return fmtDate(key, { weekday: !other });
}

/* an arrow key that steps once on a press, then again and again while it is held (faster after
   a while). The keys (enter / space on the focused arrow) step once per press, as a click. */
function holdToRepeat(btn, step) {
  let timer = 0;
  let count = 0;
  const stop = () => {
    clearTimeout(timer);
    timer = 0;
    window.removeEventListener('blur', stop);
  };
  const tick = () => {
    count++;
    if (!step(count > 12 ? 3 : 1)) return stop();   // at the end of the range: stop
    timer = setTimeout(tick, 70);
  };
  btn.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0 || btn.disabled) return;
    stop();
    count = 0;
    step(1);
    timer = setTimeout(tick, 380);
    window.addEventListener('blur', stop);   // the window losing the focus ends a hold too
  });
  // (not the button's own blur: Safari takes the focus off a button that is pressed)
  for (const type of ['pointerup', 'pointerleave', 'pointercancel']) btn.addEventListener(type, stop);
  // a pointer's click was its press (above); a click with no pointer (detail 0) is the keys'
  btn.addEventListener('click', (e) => {
    if (e.detail === 0) step(1);
  });
  btn.addEventListener('contextmenu', (e) => e.preventDefault());   // a long press is a hold
}

export function picker({ kind = 'time', label, onEnter } = {}) {
  const isTime = kind === 'time';
  let lo = 0;
  let hi = isTime ? DAY_MIN - STEP : 0;
  let v = isTime ? 720 : 0;
  let segs = 24;
  let cells = [];
  let locked = false;
  let shown = null;        // the answer shown (a value), or null
  let anim = 0;            // the reveal's steps (requestAnimationFrame id)
  let fill = null;         // the fraction the cells show while the reveal steps (null: the value)

  const small = isTime ? STEP : 1;
  const big = isTime ? 60 : 7;
  const prev = button(isTime ? '5 minutes earlier' : 'a day earlier', { kind: 'secondary', icon: 'arrow-left', iconOnly: true });
  const next = button(isTime ? '5 minutes later' : 'a day later', { kind: 'secondary', icon: 'arrow-right', iconOnly: true });
  const readout = el('span', { class: 'windowdle-readout', 'aria-hidden': 'true' });
  const steps = el('div', { class: 'pager-bar windowdle-steps' }, prev, readout, next);
  // what an arrow key's step came to, for screen readers (the readout is hidden from them): said
  // once the steps stop, so a held arrow says only where it ends (emptied first: the same words
  // are said again)
  const said = el('span', { class: 'sr-only', 'aria-live': 'polite' });
  let sayLater = 0;

  const bar = el('span', { class: 'meter-bar windowdle-bar' });
  const guessMark = sprite('caret-up', { cls: 'windowdle-mark' });
  const answerMark = sprite('caret-down', { cls: 'windowdle-mark' });
  answerMark.hidden = true;
  const over = el('div', { class: 'windowdle-marks is-over' }, answerMark);
  const under = el('div', { class: 'windowdle-marks' }, guessMark);
  const axis = el('div', { class: ['windowdle-axis', !isTime && 'is-ends'], 'aria-hidden': 'true' });
  const scale = el('div', {
    class: 'windowdle-scale',
    role: 'slider',
    tabindex: '0',
    'aria-label': label ?? (isTime ? 'the time of day' : 'the day'),
    'aria-orientation': 'horizontal',
  }, over, bar, under, axis);
  const node = el('div', { class: ['windowdle-pick', `is-${kind}`] }, steps, scale, said);

  /* ---- values and fractions ---- */
  const wrap = (x) => ((x % DAY_MIN) + DAY_MIN) % DAY_MIN;
  const clamp = (x) => Math.max(lo, Math.min(hi, x));
  const norm = (x) => (isTime ? wrap(Math.round(x / STEP) * STEP) : clamp(Math.round(x)));
  // where a value sits along the scale: 0 = the left end, 1 = the right end (the clock's right
  // end is midnight again)
  const frac = (x) => (isTime ? wrap(x) / DAY_MIN : hi > lo ? (clamp(x) - lo) / (hi - lo) : 0.5);
  const words = (x) => (isTime ? clockWords(x) : dayWords(x));
  const icon = (x) => (isTime ? (x >= 360 && x < 1080 ? 'sun' : 'moon') : SEASON_META[seasonOf(dayKey(x))]?.icon ?? 'sun');

  /* ---- drawing ---- */
  const barAp = () => 3 * segs + 3;   // the kit's bar: 2 ap cells, 1 ap gaps, a 2 ap rim each side
  // the left edge of a 7 ap caret centred on fraction f, in whole art pixels
  const caretAt = (f) => Math.max(0, Math.min(barAp() - 7, Math.round(2 + f * (3 * segs - 1) - 3.5)));

  // the cells fill up to the guess; while the reveal steps, to where it has got; after it, to the
  // answer (also when they are drawn again, at a new width)
  function drawCells() {
    const f = fill ?? (shown != null && !answerMark.hidden ? frac(shown) : frac(v));
    const filled = Math.round(f * segs);
    cells.forEach((c, i) => c.classList.toggle('is-empty', i >= filled));
  }

  function drawAxis() {
    const words2 = isTime ? ['12 am', '6 am', 'noon', '6 pm'] : [dayWords(lo), dayWords(hi)];
    axis.replaceChildren(...words2.map((w) => el('span', { class: 'lbl' }, w)));
  }

  function draw() {
    readout.replaceChildren(hud(words(v), { icon: icon(v) }));
    scale.setAttribute('aria-valuemin', String(lo));
    scale.setAttribute('aria-valuemax', String(hi));
    scale.setAttribute('aria-valuenow', String(v));
    scale.setAttribute('aria-valuetext', words(v));
    guessMark.style.setProperty('--x', caretAt(frac(v)));
    if (shown != null) answerMark.style.setProperty('--x', caretAt(frac(shown)));
    drawCells();
    const focused = document.activeElement;
    prev.disabled = locked || (!isTime && v <= lo);
    next.disabled = locked || (!isTime && v >= hi);
    // an arrow that just went away hands the focus on (to the other one, or to the scale)
    if ((focused === prev || focused === next) && focused.disabled) {
      (focused === prev && !next.disabled ? next : focused === next && !prev.disabled ? prev : scale).focus({ preventScroll: true });
    }
  }

  function fit(n) {
    segs = Math.max(4, Math.floor(n));
    cells = Array.from({ length: segs }, () => el('span', { class: 'meter-seg' }));
    bar.replaceChildren(...cells);
    node.style.setProperty('--bar', barAp());
    draw();
  }

  /** How many cells fit the scale's width now (0 before it is laid out). */
  function room() {
    const px = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--px')) || 2;
    const w = scale.clientWidth;
    return w ? Math.floor((Math.floor(w / px) - 3) / 3) : 0;
  }

  /** Move the guess to x (snapped). False when it could not move (an end of the range). */
  function moveTo(x) {
    if (locked) return false;
    const to = norm(x);
    if (to === v) return false;
    v = to;
    draw();
    return true;
  }

  // an arrow key's step: the new value is said once the steps stop
  const stepBy = (dx) => {
    if (!moveTo(v + dx)) return false;
    clearTimeout(sayLater);
    said.textContent = '';
    sayLater = setTimeout(() => { said.textContent = words(v); }, 300);
    return true;
  };
  holdToRepeat(prev, (k) => stepBy(-small * k));
  holdToRepeat(next, (k) => stepBy(small * k));

  /* ---- keys (on the scale) ---- */
  scale.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!e.repeat) onEnter?.();   // a held enter is one press (it never runs through the rounds)
      return;
    }
    const to = {
      ArrowLeft: v - small, ArrowDown: v - small, ArrowRight: v + small, ArrowUp: v + small,
      PageDown: v - big, PageUp: v + big, Home: lo, End: hi,
    }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    moveTo(to);   // the clock goes round past midnight; home and end are its two ends
  });

  /* ---- a press or a drag along the scale ---- */
  let press = null;
  const valueAt = (x) => {
    const r = bar.getBoundingClientRect();
    const px = r.width / barAp();
    const inner = (3 * segs - 1) * px;   // from the first cell's left edge to the last one's right
    const f = Math.max(0, Math.min(1, (x - r.left - 2 * px) / inner));
    return isTime ? Math.min(DAY_MIN - STEP, f * DAY_MIN) : lo + f * (hi - lo);
  };
  scale.addEventListener('pointerdown', (e) => {
    if (locked || press || !e.isPrimary || e.button !== 0) return;
    try {
      scale.setPointerCapture(e.pointerId);
    } catch {
      return;   // the press is already over
    }
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, live: e.pointerType === 'mouse' };
    if (press.live) moveTo(valueAt(e.clientX));
  });
  scale.addEventListener('pointermove', (e) => {
    if (!press || e.pointerId !== press.id) return;
    if (!press.live && Math.abs(e.clientX - press.x) > 8) press.live = true;
    if (press.live) moveTo(valueAt(e.clientX));
  });
  const end = (e) => {
    if (!press || e.pointerId !== press.id) return;
    const { live, x, y } = press;
    press = null;
    // a tap: the value under the finger
    if (!live && e.type === 'pointerup' && Math.abs(e.clientX - x) <= 8 && Math.abs(e.clientY - y) <= 8) moveTo(valueAt(e.clientX));
  };
  scale.addEventListener('pointerup', end);
  scale.addEventListener('pointercancel', end);
  scale.addEventListener('lostpointercapture', end);

  /* ---- the round's life ---- */
  function reset(x) {
    cancelAnimationFrame(anim);
    clearTimeout(sayLater);
    said.textContent = '';
    locked = false;
    shown = null;
    fill = null;
    answerMark.hidden = true;
    scale.removeAttribute('aria-readonly');
    node.classList.remove('is-locked');
    v = norm(x);
    draw();
  }

  function reveal(a) {
    cancelAnimationFrame(anim);
    locked = true;
    press = null;
    scale.setAttribute('aria-readonly', 'true');
    node.classList.add('is-locked');
    if (a == null || !Number.isFinite(a)) {   // no answer to show: only locked
      draw();
      return Promise.resolve();
    }
    shown = isTime ? wrap(a) : clamp(a);
    const from = frac(v);
    const to = frac(shown);
    draw();
    const done = () => {
      fill = null;
      answerMark.hidden = false;
      drawCells();   // the cells now show the answer
    };
    const cellsToGo = Math.abs(Math.round(to * segs) - Math.round(from * segs));
    // the short way from the guess to the answer is across midnight (11:55 pm for 12:02 am): the
    // bar can't step that way round (it would sweep the long way), so the answer shows at once
    const roundMidnight = isTime && Math.abs(shown - v) > DAY_MIN / 2;
    if (prefersReducedMotion() || cellsToGo === 0 || roundMidnight) {
      done();
      return Promise.resolve();
    }
    // a game bar: the cells step one at a time from the guess to the answer (at most 0.6 s)
    const ms = Math.min(600, cellsToGo * 40);
    return new Promise((ok) => {
      const t0 = performance.now();
      const frame = (t) => {
        const k = Math.min(1, (t - t0) / ms);
        fill = from + (to - from) * k;
        drawCells();
        if (k < 1) anim = requestAnimationFrame(frame);
        else {
          done();
          ok();
        }
      };
      anim = requestAnimationFrame(frame);
    });
  }

  function setRange(a, b) {
    lo = Math.min(a, b);
    hi = Math.max(a, b);
    drawAxis();
    v = clamp(v);
    draw();
  }

  if (isTime) drawAxis();
  fit(segs);

  return {
    node,
    scale,
    value: () => (isTime ? v : dayKey(v)),
    set: (x) => {
      v = norm(x);
      draw();
    },
    setRange,
    reset,
    reveal,
    room,
    fit,
    cellCount: () => segs,
  };
}
