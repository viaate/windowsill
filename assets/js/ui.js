/**
 * windowsill · ui.js
 * Builders for the components in SPEC §8.5, so every page looks the same. Each one returns
 * a DOM element; the look lives in site.css. Every function has an example in
 * docs/ui-kit.md, and all of them are on styleguide.html.
 *
 *   import { slot, slotGrid, tag, meter, openSheet } from './assets/js/ui.js';
 *
 * Text you pass in is always added as text (never as HTML), so data is safe to show.
 * Links you pass in (href) keep ?demo / ?empty / ?qa switched on, like the nav does.
 */
import {
  el, sprite, outlined, rootURL, navHref, tierInfo, fmtNum, fmtTime, fmtHour, fmtRelative, toDate,
  prefersReducedMotion, ensureToastRegion, store, silhouetteURL, pixelSize,
  SEASONS, SEASON_META, seasonOf, shownSpecies, speciesShape,
} from './core.js';
import { TAG_SHAPES } from '../img/px/sprites.js';

export { sprite, outlined };

let uid = 0;
const nextId = (prefix) => `ws-${prefix}-${++uid}`;

/** Site links keep the test switches; '#top', 'https://…' and 'mailto:' are left alone. */
function linkTo(href) {
  if (href == null || href === '') return null;
  return /^(#|[a-z][a-z0-9+.-]*:|\/\/)/i.test(href) ? href : navHref(href);
}

/** A colour token's value: token('--ink-deep') -> '#2F3A28'. */
function token(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function hexRGB(hex) {
  const m = String(hex).trim().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}


/* ---------------------------------------------------------------------------
   Panels, frames, trays
   --------------------------------------------------------------------------- */

/** A flat cream panel. title -> <h2>, tag -> a luggage tag hanging off its top-left corner.
 *  panel({ title: 'this season', tag: 'today' }, child, child) -> <section class="panel">
 *  tag: words, { text, tier } for a tier colour (panel({ tag: { text: 'secret!', tier: 'secret' } }))
 *  or a ready-made node (nameTag(name, { color, corner: true })).
 *  label: what screen readers call a panel that has no title (a title names it already). */
export function panel({ title, tag: tagText, label, cls } = {}, ...children) {
  const corner = tagText instanceof Node ? tagText
    : tagText && typeof tagText === 'object' ? (tagText.text ? tag(tagText.text, { corner: true, tier: tagText.tier }) : null)
    : tagText ? tag(tagText, { corner: true }) : null;
  return el('section', { class: ['panel', cls], 'aria-label': !title && label ? label : null },
    corner,
    title ? el('h2', {}, title) : null,
    children);
}

/** The tackle box: a 4 ap cream frame around a tan tray. Children go in the tray.
 *  trayFrame({ head: [meter(9, 31)] }, slotGrid(cells))
 *  head / foot: optional rows above / below the children. Returns <div class="frame">. */
export function trayFrame({ head, foot, cls } = {}, ...children) {
  return el('div', { class: ['frame', cls] },
    el('div', { class: 'tray' },
      head ? el('div', { class: 'tray-head' }, head) : null,
      children,
      foot ? el('div', { class: 'tray-foot' }, foot) : null));
}


/* ---------------------------------------------------------------------------
   Slots, stack counts
   --------------------------------------------------------------------------- */

/**
 * One inventory slot in its grid cell. Returns <li class="slot-cell"> for slotGrid().
 *   slot({ name: 'northern cardinal', thumb: 'media/s/…_thumb.jpg', count: 12, href: 'entry.html?id=northern-cardinal' })
 *   slot({ name: 'blue jay', shape: 'jay' })                  not seen yet: the pixel silhouette
 *   slot({ mystery: true, tip: () => infoCard({ hint }) })    a "?" slot (an unfound secret)
 * Options:
 *   name      lowercase name under the slot (showName: false keeps it for screen readers only)
 *   thumb     a photo path: drawn as a 24 ap pixel sprite (spriteThumb). Broken -> silhouette
 *   sprite    a sprite name instead (an icon slot)
 *   seen      seen but no thumb: the silhouette in tan-dk instead of black (true when thumb is set)
 *   shape     silhouette key, default 'songbird'
 *   count     the stack count on the bottom-right corner ("12"; a count of 1 is not shown)
 *   isNew     a first sighting: a sparkle on the top-right corner, "new" instead of the count
 *   tag       a luggage tag hanging under the slot ('secret!'); tier colours it
 *   nameColor a regular's colour: the name shows as their name tag hanging under the slot
 *   href      makes it a link; without it it's a <button> (onClick)
 *   tip       tooltip / sheet content: a function returning a Node (see tooltip())
 *             no href, onClick or tip: a plain square (a picture, role="img"), never a dead button
 *   selected  the teal ring
 *   out       a pick that is gone (a wrong guess): see setSlotOut()
 *   label     what screen readers say (worked out from the rest if left out)
 */
export function slot({
  name = '', thumb, sprite: spriteName, seen = !!(thumb || spriteName), shape = 'songbird', mystery = false,
  count, isNew = false, tag: tagText, tier, href, onClick, tip, selected = false, label, showName = true, nameColor,
  out = false,
} = {}) {
  const said = label ?? (mystery ? 'a secret, not found yet'
    : !seen ? `not spotted yet: ${name}`
    : [name, tagText, isNew ? 'new' : null, count != null && `seen ${fmtNum(count)} time${+count === 1 ? '' : 's'}`]
      .filter(Boolean).join(', '));

  const art = mystery ? sprite('question', { cls: 'is-icon' })
    : spriteName ? sprite(spriteName, { cls: 'is-icon' })
    : thumb ? spriteThumb(thumb, { shape })
    : pixelSilhouette(shape, { color: seen ? '--tan-dk' : '--sil' });

  const acts = !!(href || onClick || tip);
  const node = el(href ? 'a' : acts ? 'button' : 'div', {
    class: ['slot', !acts && 'is-static', mystery && 'is-mystery', !seen && !mystery && 'is-unseen', selected && 'is-selected'],
    href: linkTo(href), type: href || !acts ? null : 'button', role: acts ? null : 'img',
    'aria-label': said, 'aria-current': selected && href ? 'true' : null,
  },
  art,
  isNew ? [sprite('sparkle', { cls: 'slot-sparkle' }), stackCount('new', { isNew: true })]
    : count != null && +count > 1 ? stackCount(count) : null);   // like an inventory: a stack of 1 has no number

  // an out slot does nothing when pressed (no link, no onClick, no sheet): this listener comes
  // first, so it stops the others
  if (acts) {
    node.addEventListener('click', (e) => {
      if (!node.classList.contains('is-out')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    });
  }
  if (onClick) node.addEventListener('click', onClick);
  if (tip) tooltip(node, tip, { title: name || 'a secret', sheet: !onClick });

  const hanging = tagText ? tag(tagText, { hang: true, tier }) : null;
  hanging?.setAttribute('aria-hidden', 'true');   // the slot's label already says it
  const shownName = !name || !showName ? null
    : nameColor ? nameTag(name, { color: nameColor, hang: true, hidden: true })
    : el('span', { class: 'slot-name', 'aria-hidden': 'true' }, nameWords(name));
  const cell = el('li', { class: 'slot-cell' }, node, hanging, shownName);
  if (out) setSlotOut(node);
  return cell;
}

/**
 * Put a slot out (or back in): a pick that is gone, like a wrong guess. Its silhouette is drawn
 * again in tan, so it fades into the tray in the kit's own colours (a photo or a sprite keeps
 * its look), and the 12 ap cross is stamped on its middle. A slot that acts says
 * aria-disabled="true", leaves the Tab order (tabindex="-1") and does nothing when pressed: a
 * link slot puts its href aside (role="link" stays) and a tip slot shows no tooltip. A plain
 * picture slot says it in its name ("blue jay, out"). A page's own arrow keys move between
 * `.slot:not(.is-out)`, so they skip it too. Takes the slot or its cell.
 *   setSlotOut(cell)            out (a wrong guess in pixel peep)
 *   setSlotOut(cell, false)     back in, as it was: the page gives it back its tabindex if it roves
 * slot({ ..., out: true }) makes one that starts out.
 */
const OUT_WAS = new WeakMap();   // an out slot -> what it had before (its name, href, aria-haspopup)

export function setSlotOut(node, out = true) {
  const s = node?.matches?.('.slot') ? node : node?.querySelector?.('.slot');
  const go = !!out;
  if (!s || s.classList.contains('is-out') === go) return;
  s.classList.toggle('is-out', go);
  s.closest('.slot-cell')?.classList.toggle('is-out', go);
  const acts = !s.classList.contains('is-static');
  if (go) {
    const was = { label: s.getAttribute('aria-label'), href: s.getAttribute('href'), popup: s.getAttribute('aria-haspopup') };
    OUT_WAS.set(s, was);
    s.append(sprite('cross', { cls: 'slot-out' }));
    if (acts) {
      s.setAttribute('aria-disabled', 'true');
      s.setAttribute('tabindex', '-1');
      s.removeAttribute('aria-haspopup');
      if (was.href != null) {
        s.removeAttribute('href');           // no middle-click or "open in new tab" either
        s.setAttribute('role', 'link');
      }
    } else if (was.label) {
      s.setAttribute('aria-label', `${was.label}, out`);
    }
  } else {
    const was = OUT_WAS.get(s) || {};
    OUT_WAS.delete(s);
    s.querySelector(':scope > .slot-out')?.remove();
    if (acts) {
      s.removeAttribute('aria-disabled');
      s.removeAttribute('tabindex');
      if (was.href != null) {
        s.setAttribute('href', was.href);
        s.removeAttribute('role');
      }
      if (s.hasAttribute('data-ws-tip')) syncTipLink(s);
      else if (was.popup != null) s.setAttribute('aria-haspopup', was.popup);
    } else if (was.label != null) {
      s.setAttribute('aria-label', was.label);
    }
  }
  const sil = s.querySelector(':scope > img.sil');
  if (SILS.has(sil)) paintSilhouette(sil, go ? '--tan' : SILS.get(sil).color);
}

/**
 * A named regular (individuals.json) as a slot: their cover photo as the sprite, their name on
 * their own coloured tag, their visits as the stack count; it opens regular.html?id=<n>.
 *   regularSlot(r, { idx, log })   idx = await speciesIndex(), log = log.json (both may be null)
 * Check r with isRegular() (core.js) first. The species is named (in the slot's label) only
 * where shownSpecies() allows it; with no picture the silhouette is the species' own shape only
 * then too. Any other slot() option goes through (selected, tip ...).
 * Put the slots in a slotGrid / slotPager with named: true (room for the name tags).
 */
export function regularSlot(r, { idx, log, ...more } = {}) {
  const name = String(r?.name ?? '').trim();
  const named = shownSpecies(r?.species, idx, log);
  const n = Math.round(Number(r?.visits));
  const visits = Number.isFinite(n) && n > 0 ? n : null;
  const pic = (p) => (typeof p === 'string' && p.trim() ? p.trim() : null);
  return slot({
    name,
    nameColor: r?.color || 'teal',   // anything that is not #rgb / #rrggbb: the kit's teal tag
    thumb: pic(r?.cover?.thumb) ?? pic(r?.cover?.photo) ?? undefined,
    seen: true,                      // no picture: the silhouette in tan-dk (seen), never black
    shape: idx ? speciesShape(r?.species, idx, !!named) : 'songbird',
    count: visits ?? undefined,      // a count of 1 is not shown (kit rule)
    href: `regular.html?id=${encodeURIComponent(String(r?.id ?? ''))}`,
    label: [name, named, visits && `${fmtNum(visits)} visit${visits === 1 ? '' : 's'}`].filter(Boolean).join(', '),
    ...more,
  });
}

/* Long words ("hummingbird", "shouldered") can be wider than a slot. One soft hyphen per long
   word marks where it may break: "humming-bird", "shoul-dered", "north-ern", never
   "hummin-gbird" or "breas-ted". The place comes from rough English syllable rules (good
   enough for bird and critter names):
   - a compound breaks before its familiar second half: wood-pecker, red-start
   - "-ing" and "-ern" keep the consonants in front of them: mourn-ing, west-ern
   - else the syllable break nearest the middle: between double letters (spar-row), before a
     consonant + vowel (cardi-nal, vul-ture) or before a pair that starts syllables (war-bler)
   - a silent "-ed" or "-e" is no syllable, so "crowned" and "breasted" stay whole
   - 3+ letters each side, and ch, ck, sh, th ... are never split
   nameWords() puts each word in its own inline-block, so a name breaks at its spaces first
   ("downy / woodpecker", never "downy wood- / pecker") and a word only breaks at its soft
   hyphen when it can't fit a line by itself. site.css keeps slot cells 66+ font pixels wide,
   so every piece fits (the widest, "humming-", is 64). */
const SHY = String.fromCharCode(0xAD);
const TAILS = /^(\p{L}{3,})(pecker|bird|fisher|catcher|finch|hatch|hawk|beak|sucker|wing|throat|breast|tail|lark|dee|hog|fly|mouse|snake|start)$/iu;
const ENDS = /^(\p{L}{3,}?)(ing|ern)$/iu;
const STARTS = /^(bl|br|cl|cr|dr|fl|fr|gl|gr|kn|pl|pr|tr|wr)$/i;   // war-bler, kes-trel, pere-grine
const STUCK = /^(ch|ck|gh|ng|ph|sh|th|wh|qu)$/i;                    // one sound: never split

function breakAt(word) {
  if (TAILS.test(word)) return word.match(TAILS)[1].length;
  const n = word.length;
  const vowel = [...word].map((ch, i) => (/[aeiou]/i.test(ch) && !(ch === 'u' && word[i - 1] === 'q'))
    || (ch === 'y' && i > 0 && !/[aeiou]/i.test(word[i + 1] || '')));
  if (/[^aeiouy]ed$/i.test(word)) vowel[n - 2] = false;                            // crowned
  else if (/[^aeiouy]es?$/i.test(word) && !/[^aeiouy]les?$/i.test(word)) vowel[word.lastIndexOf('e')] = false;   // vulture
  const end = word.match(ENDS);
  if (end && !/(.)\1$|l$/i.test(end[1]) && !STARTS.test(end[1].slice(-2))) return end[1].length;   // mourn-ing
  let at = -1;
  for (let i = 3; i <= n - 3; i++) {
    const [a, b, c] = [word[i - 1], word[i], word[i + 1]];
    if (vowel[i] || !vowel.slice(0, i).includes(true) || !vowel.slice(i).includes(true)) continue;
    const ok = (a === b && vowel[i + 1])                                            // spar-row
      || (vowel[i + 1] && !STUCK.test(a + b) && !STARTS.test(a + b))                 // cardi-nal
      || (STARTS.test(b + c) && vowel[i + 2] && !STUCK.test(a + b))                  // war-bler
      || (c === 'l' && i + 3 === n && word[n - 1] === 'e' && !STUCK.test(a + b));   // window-dle
    if (ok && (at < 0 || Math.abs(i - n / 2) <= Math.abs(at - n / 2))) at = i;
  }
  return at;
}

function softBreak(name) {
  return String(name).split(' ').map((word) => word.split('-').map((part) => {
    const base = part.replace(/'s$/i, '');               // swain-son's
    const at = base.length < 7 ? -1 : breakAt(base);
    return at < 0 ? part : part.slice(0, at) + SHY + part.slice(at);
  }).join('-')).join(' ');
}

/* Each word in its own box; a word joined by hyphens ("yellow-bellied") is one box per part,
   with a break allowed after each hyphen, so it breaks there ("yellow- / bellied") before it
   ever breaks inside a part ("yellow-bel- / lied"). */
function nameWords(name) {
  const words = softBreak(name).split(' ');
  return words.flatMap((w, i) => {
    // 'yellow-bellied' -> ['yellow-', 'bellied'] (no lookbehind: Safari before 16.4 can't read it)
    const parts = w.split(/-(?=.)/).map((p, k, all) => (k < all.length - 1 ? `${p}-` : p));
    return [parts.flatMap((p, j) => [j ? el('wbr') : null, el('span', { class: 'w' }, p)]), i < words.length - 1 ? ' ' : null];
  });
}

/** The grid of slots inside a tray. Numbers the cells so they drop in one after another.
 *  slotGrid(species.map((s) => slot({...})), { label: 'winter birds' }) -> <ul class="slot-grid">
 *  named: the slots wear name tags (regulars): wider cells, so a name tag has room. */
export function slotGrid(cells, { label, named = false } = {}) {
  const list = el('ul', { class: ['slot-grid', named && 'is-named'], 'aria-label': label || null });
  cells.forEach((cell, i) => {
    cell.style.setProperty('--i', i);
    list.append(cell);
  });
  return list;
}

/** The stack count on a slot's corner: stackCount(12) -> "12"; stackCount('new', { isNew: true }).
 *  On a slot the sparkle goes on the other corner (slot() adds it); inline: true puts it in
 *  line, with the sparkle in front ("✦ new" in a sentence or a HUD row).
 *  Decorative: the slot's label says it for screen readers.
 *  Big numbers shrink to fit a corner: 12,345 -> "12k", 1,234,567 -> "1.2m" (rounded down,
 *  so never more than were seen); the slot's label keeps the whole number. */
export function stackCount(value, { isNew = false, inline = false } = {}) {
  const num = typeof value === 'number' ? value : /^\s*\d+\s*$/.test(String(value ?? '')) ? Number(value) : null;
  const text = num != null && Number.isFinite(num) ? shortCount(num) : String(value ?? '');
  return el('span', { class: ['stack-count', isNew && 'is-new', inline && 'is-inline'], 'aria-hidden': 'true' },
    isNew && inline ? sprite('sparkle') : null, outlined(text));
}

/* 9,999 stays whole; from 10,000 "12k"; from a million "1.2m" (one decimal, dropped when .0) */
function shortCount(n) {
  const a = Math.abs(n);
  if (a >= 1e6) return `${Math.sign(n) * Math.floor(a / 1e5) / 10}m`;
  if (a >= 1e4) return `${Math.sign(n) * Math.floor(a / 1e3)}k`;
  return fmtNum(n);
}


/* ---------------------------------------------------------------------------
   Tags, rarity, name tags
   --------------------------------------------------------------------------- */

/**
 * A luggage tag: the tag sprite (pointed end, punched hole) in teal with cream text. One per panel.
 *   tag('spotted!') · tag('today', { corner: true }) · tag('rare', { tier: 'rare' }) · tag('new!', { isNew: true })
 * corner: hangs off its panel's top-left corner, the string looped over the panel's top edge.
 * hang: hangs under the thing above it on a short string (slot() uses this).
 * tier colours it. href makes it a link (a 44px tap box around the tag; not with corner). isNew bobs it once.
 */
export function tag(text, { corner = false, hang = false, tier, href, isNew = false, cls } = {}) {
  const t = el('span', {
    class: ['tag', corner && 'is-corner', hang && 'is-hang', tier && `r-${tierInfo(tier).key}`, isNew && 'is-new', cls],
  }, el('span', { class: 'lbl' }, text));
  return href ? el('a', { class: 'tag-link', href: linkTo(href) }, t) : t;
}

const tagCache = new Map();   // '#b5523b|tag' -> data: URL

/** The tag sprite tinted with any colour (the outline stays ink-deep, the underside goes darker). */
function tintedTag(color, shape) {
  const key = `${color}|${shape}`;
  if (!tagCache.has(key)) {
    const { rows } = TAG_SHAPES[shape];
    const fill = hexRGB(color) || hexRGB(token('--teal'));
    const paint = { F: fill, S: fill.map((v) => Math.round(v * 0.7)), d: hexRGB(token('--ink-deep')) };
    const c = document.createElement('canvas');
    c.width = rows[0].length;
    c.height = rows.length;
    const ctx = c.getContext('2d');
    rows.forEach((row, y) => [...row].forEach((ch, x) => {
      if (!paint[ch]) return;
      ctx.fillStyle = `rgb(${paint[ch].join(',')})`;
      ctx.fillRect(x, y, 1, 1);
    }));
    tagCache.set(key, c.toDataURL('image/png'));
  }
  return tagCache.get(key);
}

/** A named regular's tag: the tag sprite tinted with their own colour (individuals.json `color`).
 *  Text turns dark on light colours. Options as tag() (hang, href); hidden: aria-hidden.
 *  A colour too close to its text is nudged darker (or lighter) until the name reads (4.5:1);
 *  anything that is not #rgb / #rrggbb gets the plain teal tag.
 *  nameTag('Gerald', { color: '#A63A2C', href: 'regular.html?id=1' }) */
export function nameTag(name, { color, href, hang = false, corner = false, hidden = false } = {}) {
  const ok = hexRGB(color);
  const fill = ok ? tagFill(color) : null;
  const t = el('span', {
    class: ['tag', 'name-tag', hang && 'is-hang', corner && 'is-corner', ok && needsDarkText(color) && 'on-light'],
    'aria-hidden': hidden ? 'true' : null,
    style: ok ? { '--tag-img': `url(${tintedTag(fill, 'tag')})`, '--tag-img-sm': `url(${tintedTag(fill, 'tag-sm')})` } : null,
  }, el('span', { class: 'lbl' }, name));
  return href ? el('a', { class: 'tag-link', href: linkTo(href) }, t) : t;
}

/* The colour a name tag is painted: the regular's own, mixed 5 % at a time toward ink-deep
   (under cream words) or cream-hi (under dark words) until the words have 4.5:1. -> '#rrggbb' */
function tagFill(color) {
  const rgb = hexRGB(color);
  const dark = needsDarkText(color);
  const words = hexRGB(token(dark ? '--ink-deep' : '--cream')) || (dark ? [47, 58, 40] : [255, 240, 218]);
  const toward = hexRGB(token(dark ? '--cream-hi' : '--ink-deep')) || (dark ? [255, 248, 238] : [47, 58, 40]);
  let mix = rgb;
  for (let step = 0; step <= 20 && contrast(mix, words) < 4.5; step++) {
    mix = rgb.map((v, i) => Math.round(v + (toward[i] - v) * (step / 20)));
  }
  return `#${mix.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** Rarity label: the tier's gem sprite + the tier word in the tier colour (SPEC §3).
 *  rarityLabel('rare') · rarityLabel(index.tierFor(id, 'winter')) */
export function rarityLabel(tier, { label } = {}) {
  const t = tierInfo(tier);
  return el('span', { class: ['rarity', t.cls] }, sprite(t.gem), el('span', { class: 'lbl' }, label ?? t.label));
}


/* ---------------------------------------------------------------------------
   Buttons, toggles, tabs, season switch
   --------------------------------------------------------------------------- */

/**
 * Button, or a link that looks like one (give href).
 *   button('open entry', { href: 'entry.html?id=blue-jay', iconAfter: 'arrow-right' })
 *   button('share', { kind: 'secondary', icon: 'share', onClick })
 *   button('close', { kind: 'quiet', icon: 'cross', iconOnly: true })   text becomes the label
 * kind: 'primary' (green) | 'secondary' (tan-dk) | 'quiet' (ink text, pixel underline).
 * icon / iconAfter: sprite names (arrows are sprites, never "→").
 */
export function button(text, {
  kind = 'primary', icon, iconAfter, href, onClick, iconOnly = false, disabled = false, type = 'button', cls,
} = {}) {
  const node = el(href ? 'a' : 'button', {
    class: [kind === 'quiet' ? 'btn-quiet' : 'btn', kind === 'secondary' && 'btn-secondary', iconOnly && 'is-icon', cls],
    href: linkTo(href), type: href ? null : type,
    disabled: !href && disabled, 'aria-disabled': href && disabled ? 'true' : null,
    'aria-label': iconOnly ? text : null,
  }, icon ? sprite(icon) : null, iconOnly ? null : el('span', { class: 'lbl' }, text), iconAfter ? sprite(iconAfter) : null);
  if (onClick) node.addEventListener('click', onClick);
  return node;
}

/** Toggle group (filters, speeds, periods): buttons joined edge to edge, one picked (pressed in, teal).
 *  toggleGroup([{ key: 'all', label: 'all' }, { key: 'seen', label: 'spotted' }], { selected: 'all', onChange })
 *  An item with an icon and no label is an icon-only toggle (its key is the label). */
export function toggleGroup(items, { selected, onChange, label = 'pick one' } = {}) {
  const buttons = items.map((it) => {
    const iconOnly = it.icon && !it.label;
    return el('button', {
      type: 'button', class: 'toggle', 'aria-pressed': String(it.key === selected), 'data-key': it.key,
      'aria-label': iconOnly ? it.key : null,
    }, iconOnly ? sprite(it.icon) : el('span', { class: 'lbl' }, it.label ?? it.key));
  });
  const group = el('div', { class: 'toggles', role: 'group', 'aria-label': label }, buttons);
  group.addEventListener('click', (e) => {
    const picked = e.target.closest('.toggle');
    if (!picked || picked.getAttribute('aria-pressed') === 'true') return;
    for (const b of buttons) b.setAttribute('aria-pressed', String(b === picked));
    onChange?.(picked.dataset.key);
  });
  return group;
}

/**
 * Folder tabs on top of a frame; the picked tab is cream and joins the frame. The frame is the
 * tab panel: fill it yourself. onChange(key) runs when the visitor picks a tab (not for the first one).
 *   const box = tabs([{ key: 'birds', label: 'birds' }, ...], { selected: 'birds', onChange: draw });
 *   box.querySelector('[role="tabpanel"]').append(tray)
 * A label can be text or nodes, e.g. ['type', el('span', { class: 'wide-only' }, ' + colour')].
 * Three short words fit a 360px phone. Left/right arrow keys move between tabs.
 * Returns <div class="folder">.
 */
export function tabs(items, { selected, onChange, label = 'sections' } = {}) {
  const frame = el('div', { class: 'frame', role: 'tabpanel', id: nextId('folder'), tabindex: '-1' });
  const list = items.map((it) => el('button', {
    type: 'button', class: 'tab', role: 'tab', id: nextId('tab'), 'aria-controls': frame.id, 'data-key': it.key,
  }, el('span', { class: 'lbl' }, it.label ?? it.key)));

  const pick = (key, { focus = false, quiet = false } = {}) => {
    for (const t of list) {
      const on = t.dataset.key === key;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      if (on) frame.setAttribute('aria-labelledby', t.id);
      if (on && focus) t.focus();
    }
    if (!quiet) onChange?.(key);
  };

  const bar = el('div', { class: 'tabs', role: 'tablist', 'aria-label': label }, list);
  bar.addEventListener('click', (e) => {
    const t = e.target.closest('.tab');
    if (t && t.getAttribute('aria-selected') !== 'true') pick(t.dataset.key);
  });
  bar.addEventListener('keydown', (e) => {
    const i = list.indexOf(document.activeElement);
    const j = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: list.length - 1 }[e.key];
    if (i < 0 || j === undefined) return;
    e.preventDefault();
    pick(list[(j + list.length) % list.length].dataset.key, { focus: true });
  });
  pick(selected ?? items[0]?.key, { quiet: true });

  // the panel itself is a Tab stop only while nothing in it can take the focus (a page of words),
  // so a keyboard can always reach what a tab opened (WAI-ARIA tabs pattern)
  const canFocus = (n) => {
    for (let p = n; p && p !== frame; p = p.parentElement) if (p.hidden || p.inert) return false;
    return true;
  };
  const stop = () => {
    const want = [...frame.querySelectorAll(FOCUSABLE)].some(canFocus) ? -1 : 0;
    if (frame.tabIndex !== want) frame.tabIndex = want;
  };
  stop();
  new MutationObserver(stop).observe(frame, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'disabled', 'href', 'inert'] });
  return el('div', { class: 'folder' }, bar, frame);
}

/** Season switch: four square hotbar buttons with the season sprites; the picked one has the
 *  teal ring and its name shows next to the group.
 *  seasonSwitch({ selected: 'winter', onChange: (season) => draw(season) }) */
export function seasonSwitch({ selected = seasonOf(new Date()), onChange, label = 'season' } = {}) {
  const name = el('span', { class: 'season-name', 'aria-hidden': 'true' }, selected);
  const keys = SEASONS.map((s) => el('button', {
    type: 'button', class: 'hotkey', 'aria-pressed': String(s === selected), 'aria-label': s, title: s, 'data-key': s,
  }, sprite(SEASON_META[s].icon)));
  const bar = el('div', { class: 'hotbar', role: 'group', 'aria-label': label }, keys);
  bar.addEventListener('click', (e) => {
    const k = e.target.closest('.hotkey');
    if (!k || k.getAttribute('aria-pressed') === 'true') return;
    for (const b of keys) b.setAttribute('aria-pressed', String(b === k));
    name.textContent = k.dataset.key;
    onChange?.(k.dataset.key);
  });
  return el('div', { class: 'season-switch' }, bar, name);
}

/**
 * A long list in pages (SPEC §8.7): one page shows at a time, with arrow buttons and "2 / 4"
 * between them. The arrows stop at the ends (no wrap-around), like a game's inventory pages.
 *   const p = pager([pageOne, pageTwo, pageThree], { label: 'every shape', onChange: (i) => ... })
 *   p.goTo(2)   shows the third page (onChange runs too; { quiet: true } skips it)
 *   p.page()    the page showing (0-based) · p.pages() how many pages
 * pages: elements (any kind). top: the arrows above the pages instead of under them.
 * item: what one page is, for the arrows' names ('month' -> "previous month" / "next month").
 * A tray of slots pages with slotPager() instead (whole rows, whatever the width).
 * Returns <div class="pager">.
 */
export function pager(pages, opts = {}) {
  return makePager(pages, opts).box;
}

/* pager() itself, plus setPages() for slotPager(): swap in a new set of pages. */
function makePager(pages, { start = 0, label = 'pages', item = 'page', onChange, top = false, cls } = {}) {
  const prev = button(`previous ${item}`, { kind: 'secondary', icon: 'arrow-left', iconOnly: true });
  const next = button(`next ${item}`, { kind: 'secondary', icon: 'arrow-right', iconOnly: true });
  // "2 / 6" on screen, "page 2 of 6" to a screen reader. Only a turn of the arrows is said out
  // loud (said): a re-chunk on load or when the window changes size stays quiet. said empties
  // again once it has been said, and whenever the pages change by themselves (a re-chunk, a
  // tab switch), so browsing the bar never meets an old count beside the true one.
  const digits = el('span', { 'aria-hidden': 'true' });
  const words = el('span', { class: 'sr-only' });
  const count = el('span', { class: 'pager-count' }, digits, words);
  const said = el('span', { class: 'sr-only', 'aria-live': 'polite' });
  const bar = el('div', { class: 'pager-bar' }, prev, count, next, said);
  let list = [...pages];
  const box = el('div', { class: ['pager', cls], role: 'group', 'aria-label': label }, top ? bar : null, list, top ? null : bar);
  let at = -1;
  const show = (i, quiet) => {
    const j = Math.max(0, Math.min(list.length - 1, Math.floor(Number(i)) || 0));
    list.forEach((p, k) => { p.hidden = k !== j; });
    const focused = document.activeElement;
    prev.disabled = j === 0;
    next.disabled = j >= list.length - 1;
    // the arrow you pressed may just have switched off: keep the focus on the other one
    if (focused === prev && prev.disabled && !next.disabled) next.focus();
    if (focused === next && next.disabled && !prev.disabled) prev.focus();
    digits.textContent = `${j + 1} / ${list.length}`;
    words.textContent = `${item} ${j + 1} of ${list.length}`;
    bar.hidden = list.length < 2;
    // (a turn's words still to come are not cancelled: they read the count when they are said)
    said.textContent = '';
    if (j !== at) {
      at = j;
      if (!quiet) onChange?.(j);
    }
  };
  box.goTo = (i, { quiet = false } = {}) => show(i, quiet);
  box.page = () => at;
  box.pages = () => list.length;
  let sayLater = 0;
  const turn = (step) => {
    box.goTo(at + step);
    // emptied first, so the same words are said again (back to page 2 after page 3); emptied
    // again after (emptying a polite region says nothing)
    said.textContent = '';
    clearTimeout(sayLater);
    sayLater = setTimeout(() => {
      said.textContent = words.textContent;
      sayLater = setTimeout(() => { said.textContent = ''; }, 2000);
    }, 60);
  };
  prev.addEventListener('click', () => turn(-1));
  next.addEventListener('click', () => turn(1));
  show(start, true);
  const setPages = (pagesNow, i, { quiet = false } = {}) => {
    for (const p of list) p.remove();
    list = [...pagesNow];
    if (top) bar.after(...list);
    else bar.before(...list);
    at = -1;
    show(i, quiet);
  };
  return { box, setPages };
}

/* slotPager: one shared ResizeObserver watches each pager's probe (a 0-high copy of a slot grid
   as wide as the pages), so a tray re-chunks when its width changes; 'ws:pixelgrid' (a new art
   pixel size) re-chunks every tray on the page. A tray taken off the page stays watched: put
   back (a page that moves or re-adds it), it re-chunks for its new width at once. */
const slotPagerRO = 'ResizeObserver' in window ? new ResizeObserver((entries) => {
  for (const e of entries) {
    const box = e.target.parentElement;
    if (!box?.wsChunk || !e.target.isConnected) continue;   // off the page: wait until it is back
    if (box.wsChunk.ready()) {
      requestAnimationFrame(() => box.wsChunk?.());   // a later change: next frame
      continue;
    }
    // the first layout: chunk now, before anything is painted. Its new height can add or drop
    // the page's scrollbar (the width changes again): then measure once more, and watch again
    // from the next frame so ResizeObserver never loops.
    box.wsChunk();
    if (Math.abs(e.target.getBoundingClientRect().width - e.contentRect.width) > 0.5) {
      box.wsChunk();
      slotPagerRO.unobserve(e.target);
      requestAnimationFrame(() => slotPagerRO.observe(e.target));
    }
  }
}) : null;

function rechunkAll() {
  requestAnimationFrame(() => {
    for (const box of document.querySelectorAll('.slot-pager')) box.wsChunk?.();
  });
}
document.addEventListener('ws:pixelgrid', rechunkAll);
if (!slotPagerRO) window.addEventListener('resize', rechunkAll);

/** Number of columns in a laid-out grid ("84px 84px 84px" -> 3). */
function gridColumns(node) {
  const v = getComputedStyle(node).gridTemplateColumns;
  const n = (v.match(/-?[\d.]+px/g) || []).length;
  return Math.max(1, n);
}

/**
 * A tray of slots in pages of whole rows (SPEC §8.7): a page holds the grid's live column count ×
 * rows, so the tray only changes height on its last page. When the width or the art pixel size
 * changes it re-chunks, keeping the first slot of the page you were on (or the focused slot) in
 * view.
 *   const p = slotPager(cells, { rows: 2, label: 'visitor pages', gridLabel: 'today', onChange: (i) => remember(i) })
 * cells: <li class="slot-cell">s from slot(). rows: a number, or a function asked at every
 * re-chunk (() => (innerWidth >= 900 ? 2 : 4)). start: the page to open on (0-based; past the
 * end it opens on the last page and onChange says so). keep: instead, a slot to open on (its
 * index; past the end, the last slot): the tray opens on the page that has it and keeps it in
 * view through re-chunks until a page is picked (a tray drawn again where a visitor was paging:
 * the old one's first slot showing; a page number would mean other slots once the new tray's
 * rows are another width). gridLabel: each page's slotGrid label.
 * named: slots with name tags (regulars), as slotGrid's. item: as pager's ('page').
 * onChange(i): a page turn, and after every re-chunk (the page number may have moved).
 * p.goTo(i, { quiet }), p.page(), p.pages(), p.pageOf(cellIndex): exact once the tray is on the
 * page (a tray built but not yet added counts as one page). p.rechunk(): re-page for the width
 * it has now, in this frame (after moving the tray, before measuring it). 0 cells: an empty
 * pager, no bar (show an emptyState instead). Returns pager()'s <div class="pager slot-pager">.
 */
export function slotPager(cells, {
  rows = 2, label = 'pages', gridLabel, named = false, item, start = 0, keep, onChange, top = false, cls,
} = {}) {
  const list = [...cells];
  const { box, setPages } = makePager([], { label, item, top, cls: ['slot-pager', cls], onChange });
  if (!list.length) return box;
  const probe = el('div', { class: ['slot-grid', 'slot-pager-probe', named && 'is-named'], 'aria-hidden': 'true' });
  box.append(probe);
  let size = 0;                                            // slots per page; 0 until laid out
  let want = Math.max(0, Math.floor(Number(start)) || 0);  // the page asked for before that
  let wantQuiet = true;
  // keep's slot (past the end: the last one), until a page is picked before the first layout
  let held = Number.isInteger(keep) && keep >= 0;
  // the slot kept in view: the first one of the page last picked (or the focused one, or keep's)
  let anchor = held ? Math.min(keep, list.length - 1) : 0;
  const rowsNow = () => Math.max(1, Math.floor(Number(typeof rows === 'function' ? rows() : rows)) || 1);

  // chunk the cells for the current width; false when the tray isn't laid out (yet)
  const chunk = () => {
    if (!probe.isConnected || !probe.getClientRects().length) return false;
    const n = gridColumns(probe) * rowsNow();
    if (n === size) return true;
    const focused = box.contains(document.activeElement) ? document.activeElement : null;
    const cell = focused?.closest('.slot-cell');
    const fi = cell ? list.indexOf(cell) : -1;
    const first = !size;
    if (fi >= 0) anchor = fi;
    const byPage = first && !held;   // the first layout opens on start's page, or keep's slot's
    const to = byPage ? Math.min(want, Math.ceil(list.length / n) - 1) : Math.floor(anchor / n);
    if (byPage) anchor = to * n;
    size = n;
    const grids = [];
    for (let i = 0; i < list.length; i += n) grids.push(slotGrid(list.slice(i, i + n), { label: gridLabel, named }));
    setPages(grids, to, { quiet: first && (held || (wantQuiet && to === want)) });
    if (fi >= 0 && focused.isConnected && document.activeElement !== focused) focused.focus({ preventScroll: true });
    return true;
  };
  chunk.ready = () => size > 0;
  box.wsChunk = chunk;

  // re-chunk now, in this frame (the tray does it a frame after a width change by itself): for a
  // page that moves the tray and measures it at once. False while the tray is not laid out.
  box.rechunk = () => chunk();

  const { goTo, page, pages } = box;
  const laidOut = () => size > 0 || chunk();
  box.goTo = (i, { quiet = false } = {}) => {   // the arrows come here too
    if (laidOut()) {
      goTo(i, { quiet });
      anchor = page() * size;
    } else {
      want = Math.max(0, Math.floor(Number(i)) || 0);
      wantQuiet = quiet;
      held = false;
    }
  };
  box.page = () => (laidOut() ? page() : want);
  box.pages = () => (laidOut() ? pages() : 1);
  box.pageOf = (cellIndex) => {
    const i = Math.max(0, Math.min(list.length - 1, Math.floor(Number(cellIndex)) || 0));
    return laidOut() ? Math.floor(i / size) : 0;
  };

  if (slotPagerRO) slotPagerRO.observe(probe);
  else requestAnimationFrame(function wait() { if (!chunk()) requestAnimationFrame(wait); });
  return box;
}


/* ---------------------------------------------------------------------------
   Meter, pips, HUD readouts, badges
   --------------------------------------------------------------------------- */

/** A segmented pixel bar like a health bar, with "9 / 31 spotted" beside it.
 *  meter(9, 31) · meter(9, 31, { label: 'found' }) · meter(3, 5, { segments: 5, text: '3 of 5 days' })
 *  Long totals share segments, the text always has the exact numbers. Without `segments` the
 *  bar has one per thing, at most 12 on a phone (under 700px: then "21 / 81 spotted" fits on
 *  the same line) and 30 from 700px; it redraws itself when the art pixel changes size.
 *  The bar is (3 × segments + 3) art pixels wide. */
export function meter(value, max, { label = 'spotted', segments, text } = {}) {
  const v = Math.max(0, Number(value) || 0);
  const m = Math.max(0, Number(max) || 0);
  const count = () => Math.max(1, Math.round(segments ?? Math.min(m || 1, innerWidth < 700 ? 12 : 30)));
  const bar = () => {
    const n = count();
    let filled = m ? Math.round((Math.min(v, m) / m) * n) : 0;
    if (v > 0 && filled === 0) filled = 1;            // something found always shows
    if (v < m && filled === n) filled = n - 1;        // not done never looks done
    return el('span', { class: 'meter-bar', 'aria-hidden': 'true' },
      Array.from({ length: n }, (_, i) => el('span', { class: ['meter-seg', i >= filled && 'is-empty'] })));
  };
  const words = text ?? `${fmtNum(v)} / ${fmtNum(m)}${label ? ` ${label}` : ''}`;
  const node = el('div', { class: 'meter', 'data-auto': segments == null ? '' : null }, bar(), el('span', { class: 'meter-text' }, words));
  if (segments == null) {
    node.wsRedraw = () => {
      const now = node.querySelector(':scope > .meter-bar');
      if (now && now.childElementCount !== count()) now.replaceWith(bar());
    };
  }
  return node;
}
document.addEventListener('ws:pixelgrid', () => {
  for (const m of document.querySelectorAll('.meter[data-auto]')) m.wsRedraw?.();
});

/** Progress as 3x3 ap squares: pips(['done', 'miss', 'now', 'todo', 'todo'], { label: 'round 3 of 5' })
 *  done = green, miss = filled tan-dk, now = teal with a cursor under it, todo = hollow.
 *  big: 4x4 ap squares (a calendar of days, where the pips are the content). */
export function pips(states, { label, big = false } = {}) {
  return el('div', { class: ['pips', big && 'is-big'], role: label ? 'img' : null, 'aria-label': label || null, 'aria-hidden': label ? null : 'true' },
    states.map((s) => el('span', { class: ['pip', s && s !== 'todo' && `is-${s}`] })));
}

/** HUD readout: a sprite + a number or short word, outlined like a stack count, floating on the world.
 *  hud('14 today') (heart) · hud('-2°', { icon: 'snowy', iconLabel: 'snow' }) · hud('3', { icon: 'sun', plate: true })
 *  plate: sits on a small cream plate (over busy art). small: the small size, ink-deep on a
 *  cream plate with no outline (an outline would fill in letters that small). */
export function hud(text, { icon = 'heart', iconLabel, plate = false, small = false, cls } = {}) {
  return el('span', { class: ['hud', plate && !small && 'on-plate', small && 'is-small', cls] },
    icon ? sprite(icon, { label: iconLabel, cls: icon === 'heart' ? 'heart' : 'is-icon' }) : null,
    small ? el('span', { class: 'lbl' }, text) : outlined(text));
}

/* WMO weather code -> sprite (the same table everywhere the weather shows) */
const WEATHER_WORD = { sun: 'clear', moon: 'clear', cloud: 'cloudy', fog: 'fog', rain: 'rain', snowy: 'snow' };

function weatherIcon(code, isDay) {
  const c = code == null || code === '' ? NaN : Math.round(Number(code));
  if (c === 0 || c === 1) return isDay ? 'sun' : 'moon';
  if (c === 2 || c === 3) return 'cloud';
  if (c === 45 || c === 48) return 'fog';
  if ((c >= 51 && c <= 67) || (c >= 80 && c <= 82) || (c >= 95 && c <= 99)) return 'rain';
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return 'snowy';
  return 'cloud';
}

/** The weather as a HUD readout: the sky's sprite and the temperature in °F ("28°").
 *  weatherHud(today.weather, { isDay: now.sun.is_day }) -> hud node, or null without weather.temp_f
 *  Sprite by WMO code: 0-1 sun (moon at night), 2-3 cloud, 45/48 fog, 51-67, 80-82, 95-99 rain,
 *  71-77, 85-86 snowy, anything else cloud. Its label is weather.text, lowercased ("light snow").
 *  isDay defaults to weather.is_day, else day. plate / cls as hud(). */
export function weatherHud(weather, { isDay, plate = false, cls } = {}) {
  const t = weather?.temp_f;
  if (t == null || t === '' || !Number.isFinite(Number(t))) return null;
  const day = isDay ?? weather.is_day;
  const icon = weatherIcon(weather.code, day == null ? true : Boolean(typeof day === 'string' ? Number(day) : day));
  const words = String(weather.text ?? '').trim().toLowerCase() || WEATHER_WORD[icon];
  return hud(`${Math.round(Number(t))}°`, { icon, iconLabel: words, plate, cls });
}

/**
 * Badge: a pixel hexagon (olive, navy outline, a cream pixel icon) with its label under it.
 * Returns <li> for badgeRow().
 *   badge({ icon: 'common', label: 'all commons', progress: [7, 12] })
 *   badge({ icon: 'legendary', label: 'all legendaries', progress: [0, 2], locked: true })
 * icon: winter (snowflake) spring (tulip) summer (sun) fall (leaf) common (acorn) uncommon
 * (feather) rare (binoculars) legendary (crown) secret (key). locked: blacked out with a "?".
 */
export function badge({ icon = 'common', label = '', progress, locked = false } = {}) {
  const prog = Array.isArray(progress) ? `${fmtNum(progress[0])} / ${fmtNum(progress[1])}` : progress;
  return el('li', { class: ['badge', locked && 'is-locked'] },
    sprite(`badge-${locked ? 'locked' : icon}`),
    // each word in its own box (as slot names): it breaks at spaces and every word sits on whole pixels
    el('span', { class: 'badge-label' }, locked ? el('span', { class: 'sr-only' }, 'locked: ') : null, nameWords(label)),
    prog ? el('span', { class: 'badge-progress' }, prog) : null);
}

/** A row of badges: badgeRow([badge(...), ...], { label: 'winter badges' }) -> <ul> */
export function badgeRow(badges, { label } = {}) {
  return el('ul', { class: 'badge-row', 'aria-label': label || null }, badges);
}


/* ---------------------------------------------------------------------------
   Titles, hearts, chat, divider, empty state, pixel bars, toast
   --------------------------------------------------------------------------- */

/** The page title, floating in the world (cream, hard outline, straight). One per page, as the <h1>.
 *  floatingTitle('logbook') */
export function floatingTitle(text) {
  return el('h1', { class: 'floating-title', 'data-ol': String(text ?? '') }, text);
}

/* Does a word of the title sit on two lines? (a break inside the word, not at a space or a
   hyphen: "rose-" / "breasted" is fine, "Butterscotchingto" / "n" is not) */
function breaksAWord(h1) {
  const half = parseFloat(getComputedStyle(h1).fontSize) / 2;
  const range = document.createRange();
  const walk = document.createTreeWalker(h1, NodeFilter.SHOW_TEXT);
  for (let t = walk.nextNode(); t; t = walk.nextNode()) {
    for (const m of t.data.matchAll(/[^\s-]+/g)) {
      range.setStart(t, m.index);
      range.setEnd(t, m.index + m[0].length);
      const tops = [...range.getClientRects()].map((r) => r.top);   // one per line the word is on
      if (tops.length > 1 && Math.max(...tops) - Math.min(...tops) > half) return true;
    }
  }
  return false;
}

const fittedTitles = new Set();
const refitTitles = () => {
  for (const h1 of fittedTitles) {
    if (!h1.isConnected) continue;
    h1.classList.remove('is-long');
    if (breaksAWord(h1)) h1.classList.add('is-long');
  }
};

/** A page title with a word too long for one line of it (a regular called "Butterscotchington"
 *  on a phone) would break inside the word: then it is set one kit size smaller
 *  (.floating-title.is-long: t2 under 700px, t3 from 700px). Measured on the real layout, and
 *  again once the fonts are in and when the width or the art pixel changes. Call it after the
 *  title has its words: h1.textContent = name; fitTitle(h1). */
export function fitTitle(h1) {
  if (!h1) return;
  if (!fittedTitles.size) {
    window.addEventListener('resize', refitTitles);
    document.addEventListener('ws:pixelgrid', refitTitles);
    document.fonts?.ready.then(refitTitles);
    document.fonts?.addEventListener?.('loadingdone', refitTitles);
  }
  fittedTitles.add(h1);
  refitTitles();
}

/** The 7x6 pixel heart (decorative). */
export function heart() {
  return sprite('heart', { cls: 'heart' });
}

/** Dotted line with the rope knot. Inside a tray the dots turn cream by themselves. -> <hr class="divider"> */
export function divider() {
  return el('hr', { class: 'divider' });
}

/** One line of the window chat: "12:03 pm  gerald the cardinal stopped by ♥".
 *  chatLine({ time: '2026-12-03T12:03:00-06:00', name: 'gerald', href: 'regular.html?id=1', text: 'the cardinal stopped by', heart: true })
 *  time: an ISO time or Date (shown in kansas city time), or ready-made text.
 *  The last word keeps the one before it (a no-break space), so a line never ends on a lone
 *  "by" + heart: "stopped by" and "first time" always wrap together. */
export function chatLine({ time, name, href, text = '', heart: withHeart = false } = {}) {
  const d = time instanceof Date || /^\d{4}-\d\d-\d\dT/.test(String(time ?? '')) ? toDate(time) : null;
  const words = String(text ?? '').replace(/ +(\S+)\s*$/, '\u00A0$1');
  return el('li', { class: 'chat-line' },
    d ? el('time', { class: 'chat-time', datetime: d.toISOString() }, fmtTime(d))
      : el('span', { class: 'chat-time' }, time ?? ''),
    el('span', { class: 'chat-text' },
      // the words in their own span, apart from the heart sprite (core.js snapText moves words only)
      el('span', { class: 'chat-words' },
        name ? el(href ? 'a' : 'span', { class: 'chat-name', href: linkTo(href) }, name) : null,
        // one word after a name: it stays with the name
        words ? `${name ? (/\s/.test(words) ? ' ' : '\u00A0') : ''}${words}` : null),
      withHeart ? heart() : null));
}

/** The window chat panel: windowChat(lines.map(chatLine)) or windowChat([...], { title: 'today', tag: 'spotted!' }) */
export function windowChat(lines, { title = 'window chat', tag: tagText = 'spotted!' } = {}) {
  return panel({ title, tag: tagText, cls: 'window-chat' }, el('ol', { class: 'chat-lines' }, lines));
}

/** Nothing to show yet: a pixel picture, one short line, maybe a button.
 *  emptyState('no visitors yet today.', { picture: 'sleepy-bird', action: button('open the logbook', { href: 'logbook.html', kind: 'secondary' }) })
 *  picture: 'empty-feeder' | 'sleepy-bird' | 'bare-sill' (no snow yet: one flake falling) |
 *  'snowy-sill' (snow day!) */
export function emptyState(text, { picture = 'empty-feeder', action } = {}) {
  return el('div', { class: 'empty' },
    sprite(picture),
    el('div', { class: 'empty-text' }, el('p', {}, text), action || null));
}

/** 24-hour activity as segmented pixel bars (the busiest hour in teal; inside a tray they go darker).
 *  pixelBars(log.species[id].hours, { label: 'visits by hour' }) */
export function pixelBars(hours = [], { label = 'visits by hour', steps = 7 } = {}) {
  const values = Array.from({ length: 24 }, (_, h) => Math.max(0, Number(hours[h]) || 0));
  const max = Math.max(...values);
  const peak = max > 0 ? values.indexOf(max) : -1;
  const said = max ? `${label}: busiest around ${fmtHour(peak)}` : `${label}: none yet`;
  return el('figure', { class: 'pixel-chart' },
    el('div', { class: 'pixel-bars', role: 'img', 'aria-label': said },
      values.map((v, h) => {
        const n = v ? Math.max(1, Math.round((v / max) * steps)) : 0;
        return el('span', { class: ['pixel-bar', n === 0 && 'is-zero', h === peak && 'is-peak'] },
          Array.from({ length: n }, () => el('i')));
      })),
    el('div', { class: 'pixel-axis', 'aria-hidden': 'true' },
      ['12 am', '6 am', 'noon', '6 pm'].map((t) => el('span', {}, t))));   // each fits its 30 ap column
}

/** A game pickup message above the phone nav for a moment: a heart and outlined words that rise
 *  into view and fade away, no box. toast('link copied')
 *  While a sheet is open it shows in the sheet's own live region (the page around a sheet is
 *  hidden from screen readers and covered): just above the sheet where there is room for it,
 *  else in its usual place. A toast still showing when its sheet closes stays on. */
const TOAST_BORN = new WeakMap();

export function toast(text, { timeout = 2600 } = {}) {
  const node = el('div', { class: 'toast', style: { animationDuration: `${timeout}ms` } }, heart(), outlined(text));
  TOAST_BORN.set(node, performance.now());
  const dialog = sheetNow?.dialog;
  const inSheet = dialog?.querySelector(':scope > .toast-region');
  (inSheet || ensureToastRegion()).append(node);
  if (inSheet) {
    inSheet.style.bottom = '';
    const gap = 2 * pixelSize();
    const top = dialog.getBoundingClientRect().top;
    if (top - gap - inSheet.offsetHeight - gap >= 0) {
      inSheet.style.bottom = `${Math.round(document.documentElement.clientHeight - top + gap)}px`;
    }
  }
  setTimeout(() => node.remove(), timeout);
  return node;
}

/* a sheet starting to close hands its toasts to the page's region, carrying on where they were
   (already said once: not again). At the start, not the end: while the sheet slides away it is
   moved (transformed), and a toast still inside it would be cut off by its edge */
function keepToasts(dialog) {
  for (const t of dialog.querySelectorAll(':scope > .toast-region > .toast')) {
    t.setAttribute('aria-hidden', 'true');
    t.style.animationDelay = `${-Math.round(performance.now() - (TOAST_BORN.get(t) ?? performance.now()))}ms`;
    ensureToastRegion().append(t);
  }
}


/* ---------------------------------------------------------------------------
   Copy, share, save, code
   --------------------------------------------------------------------------- */

/* The clipboard: the clipboard API first; where a browser blocks it (a page on http://, an old
   Safari, a frame, a "no" to the permission) the old select-and-copy in a hidden box. The box
   goes in the open sheet when there is one (the page around a sheet is inert: a box there
   can't take the focus, and the copy would copy nothing); no focus in the box, no copy. The
   focus goes back where it was. true = it copied. */
async function toClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const was = document.activeElement;
    const home = (was instanceof Element && was.closest('dialog[open]')) || document.querySelector('dialog[open]') || document.body;
    const box = el('textarea', { class: 'sr-only', readonly: true, 'aria-hidden': 'true', tabindex: '-1' });
    box.value = text;
    home.append(box);
    box.focus({ preventScroll: true });
    box.select();
    let ok = false;
    if (document.activeElement === box) {
      try { ok = document.execCommand('copy'); } catch { ok = false; }
    }
    box.remove();
    if (was instanceof HTMLElement && was.isConnected) was.focus({ preventScroll: true });
    return ok;
  }
}

/**
 * Copy words and say so with a toast. Where the browser will not copy, they show selected in a
 * box that can't be typed in, to copy by hand: in a sheet of their own, or (pressed in a sheet)
 * at the foot of that sheet, which stays open.
 *   copyText('pixel peep #12 - 3/6 - streak 5')                          toast "copied"
 *   copyText(giftLink, { done: 'link copied', title: 'copy gift link' })
 * done: the toast's words. title: the sheet's title (and the box's name). code: true sets the
 * box in --mono, like the code it came from. Resolves true when it copied, false when it
 * showed the box. Words with line breaks (code) get a box of several lines.
 */
export async function copyText(text, { done = 'copied', title = 'copy', code = false } = {}) {
  const words = String(text ?? '');
  const opener = document.activeElement;
  if (await toClipboard(words)) {
    toast(done);
    return true;
  }
  const lines = words.split('\n').length;
  const say = el('p', { id: nextId('by-hand') }, 'the browser did not let this page copy. it is selected below, so you can copy it by hand.');
  const named = { class: ['field', code && 'is-code'], readonly: true, spellcheck: 'false', 'aria-label': title, 'aria-describedby': say.id };
  const box = lines > 1
    ? el('textarea', { ...named, rows: Math.min(8, lines) })
    : el('input', { ...named, type: 'text' });
  box.value = words;
  const block = el('div', { class: 'by-hand' }, say, box);
  // a sheet is open: the press came from it (the page around a sheet is inert). Not "does the
  // sheet hold the focus": Safari does not focus a button that is clicked or tapped.
  const sheet = sheetNow?.dialog;
  if (sheet) {
    const body = sheet.querySelector('.sheet-body');
    body.querySelector(':scope > .by-hand')?.remove();   // pressed again: one box, the latest words
    body.append(block);
  } else {
    openSheet(block, { title, opener });
  }
  // long lines wrap: the box grows to show them all (at most 8 rows; past that it scrolls)
  if (box.tagName === 'TEXTAREA') {
    while (box.rows < 8 && box.scrollHeight > box.clientHeight) box.rows += 1;
  }
  box.focus();
  box.select();
  box.scrollTop = 0;     // selecting scrolls a long box to its end: show it from the start
  return false;
}

/**
 * Can this browser open its share sheet for this? A page shows its "share" button only when
 * it is true (its "copy" is always there).
 *   canShare({ text: line })        words or a link: phones, Safari, Chrome and Edge on a PC
 *   canShare({ files: [file] })     a picture: fewer browsers
 */
export function canShare(data = { text: 'windowsill' }) {
  if (typeof navigator.share !== 'function') return false;
  if (typeof navigator.canShare !== 'function') return !data?.files;   // an old share sheet: words only
  try {
    return navigator.canShare(data);
  } catch {
    return false;
  }
}

/**
 * Share words with the share sheet; where there is none, copyText() them (its toast, or its
 * copy-by-hand sheet). Call it straight from the click or tap: a share sheet needs the press.
 *   shareText('pixel peep #12 - 3/6 - streak 5')
 *   shareText(giftLink, { title: 'window cards', done: 'link copied' })
 * Resolves 'shared', 'cancelled' (the share sheet was closed), 'copied' or 'shown'.
 */
export async function shareText(text, { title, done = 'copied' } = {}) {
  const words = String(text ?? '');
  const data = title ? { title, text: words } : { text: words };
  if (canShare(data)) {
    try {
      await navigator.share(data);
      return 'shared';
    } catch (err) {
      if (err?.name === 'AbortError') return 'cancelled';
    }
  }
  return (await copyText(words, { done, title: title || 'copy' })) ? 'copied' : 'shown';
}

/**
 * Share files (a saved picture) with the share sheet where the browser can share files; else
 * fallback(files) runs: by default each file is downloaded (downloadBlob). Make the files
 * before the press and call this straight from the click: a share sheet needs the press.
 *   shareFiles([new File([blob], 'windowsill-wrapped-2026.png', { type: 'image/png' })])
 *   shareFiles([file], () => savePNG(art, file.name, { scale: 8 }), { title: 'my wrapped' })
 * Resolves 'shared', 'cancelled' or 'fallback'.
 */
export async function shareFiles(files, fallback = downloadFiles, { title, text } = {}) {
  const list = [...(files || [])];
  const data = { files: list };
  if (title) data.title = title;
  if (text) data.text = text;
  if (list.length && canShare(data)) {
    try {
      await navigator.share(data);
      return 'shared';
    } catch (err) {
      if (err?.name === 'AbortError') return 'cancelled';
    }
  }
  await fallback?.(list);
  return 'fallback';
}

function downloadFiles(files) {
  for (const f of files) downloadBlob(f, f.name);
}

/** Save a blob as a file (the browser's download). downloadBlob(blob, 'windowsill-blue-jay-dec-3.png') */
export function downloadBlob(blob, name = 'windowsill') {
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: name, hidden: true });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/**
 * Code to read and copy (the real-sky kit): the site's one monospace box (`pre`, site.css),
 * a label over it and a boxed "copy" key beside the label (the copy icon alone, like a sheet's
 * close key; toast "copied"; a blocked clipboard gets copyText's copy-by-hand box, in --mono).
 * Long lines wrap: nothing scrolls sideways.
 *   codeBlock(snippet, { label: 'window-sky.js' })
 *   codeBlock('python -m windowsill', { copy: false })
 * label: words over the box (and the box's name for screen readers; the key is "copy " + it);
 * copy: false leaves the key out; done: the toast's words. Returns <figure class="code-block">.
 */
export function codeBlock(code, { label, copy = true, done = 'copied' } = {}) {
  const text = String(code ?? '');
  const id = label ? nextId('code') : null;
  const copyBtn = copy ? button(label ? `copy ${label}` : 'copy', {
    kind: 'secondary', icon: 'copy', iconOnly: true, cls: 'code-copy',
    onClick: () => copyText(text, { done, title: label || 'copy', code: true }),
  }) : null;
  return el('figure', { class: 'code-block', 'aria-labelledby': id },
    label || copyBtn ? el('div', { class: 'code-head' },
      label ? el('span', { class: 'code-label', id }, label) : null,
      copyBtn) : null,
    el('pre', {}, el('code', {}, text)));
}


/* ---------------------------------------------------------------------------
   Info card, tooltip, sheet
   --------------------------------------------------------------------------- */

/**
 * What a tooltip or sheet says about a species.
 *   infoCard({ name: 'northern cardinal', sci: 'Cardinalis cardinalis', tier: 'common', seen: 12,
 *              last: '2026-12-01T08:10:00-06:00', photo: 'media/s/…_show.jpg', href: 'entry.html?id=northern-cardinal' })
 *   infoCard({ hint: 'an arctic owl that only comes south some winters.' })   for a "?" slot: the hint only
 * seen + last make "seen 12× · last 2 days ago" (or pass meta: 'any short line'). photo is a
 * pixelPhoto, pixel like every photo, with no toggle of its own (a click opens it clear); it
 * loads at once (a card is only built when it is about to be seen). In a sheet the action
 * ("open entry") sits under the part that scrolls, so it is always in view (openSheet).
 */
export function infoCard({ name, sci, tier, seen, last, meta, hint, photo, shape, href, action = 'open entry' } = {}) {
  const line = meta ?? ([seen != null && `seen ${fmtNum(seen)}×`, last && `last ${fmtRelative(last)}`].filter(Boolean).join(' · ') || null);
  return el('div', { class: 'info-card' },
    name ? el('p', { class: 'info-name' }, name) : null,
    sci ? el('p', { class: 'info-sci' }, sci) : null,
    tier ? rarityLabel(tier) : null,
    line ? el('p', { class: 'info-meta' }, line) : null,
    photo ? pixelPhoto(photo, {
      alt: name ? `${name}, the best photo` : '', shape, cls: 'info-photo', eager: true, toggle: false,
    }) : null,
    hint ? el('p', { class: 'info-hint' }, hint) : null,
    href ? button(action, { href, iconAfter: 'arrow-right', cls: 'info-action' }) : null);
}

/** Wide screens with a mouse get tooltips; phones and touch get sheets. */
export const canHover = () => matchMedia('(hover: hover) and (pointer: fine)').matches && window.innerWidth >= 600;

/** Is the visitor on the keys? false after a mouse, pen or touch press; true after a key press,
 *  and before any press (a screen reader or voice control can move the focus with no press the
 *  page sees). A lone Shift, Ctrl, Alt or Meta (or another modifier key), and a key pressed with
 *  Ctrl, Alt or Meta (switching apps or tabs, zooming), do not count: they move no focus here.
 *  Option+Tab (Alt+Tab) does when it moves the focus and no mouse, pen or touch press came after
 *  it: on a Mac it can (Safari's way to each link); elsewhere it moves none, or the system keeps
 *  it. A sheet opened from the keys gives the focus back as the keys', however it was closed
 *  (closeSheet()). A page that moves the focus by itself (a block drawn again under the visitor)
 *  turns a pager to follow it only for the keys, and only when that focus had a ring (hasRing()):
 *  a tray that turned by itself under a mouse would only seem to jump. */
let lastPress = null;    // 'key' or 'pointer'; null before any
let pointerPresses = 0;  // a press after an Option+Tab's keydown wins over its later check
const MODIFIER = /^(Alt|AltGraph|CapsLock|Control|Fn|FnLock|Hyper|Meta|NumLock|OS|ScrollLock|Shift|Super|Symbol|SymbolLock)$/;
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || MODIFIER.test(e.key)) return;
  if (e.altKey) {
    if (e.key === 'Tab') {
      const from = document.activeElement, presses = pointerPresses;
      setTimeout(() => {
        if (pointerPresses === presses && document.activeElement !== from) lastPress = 'key';
      });
    }
    return;
  }
  lastPress = 'key';
}, true);
document.addEventListener('pointerdown', () => { pointerPresses++; lastPress = 'pointer'; }, true);
export const byKeys = () => lastPress !== 'pointer';

/** Has this focus its ring (:focus-visible)? While another window is in front the page has no
 *  focus and nothing matches :focus or :focus-visible: then it is the ring the page last showed,
 *  noted as each focus came and after each key (a key can ring the focus where it is). true
 *  where the browser can't tell (no :focus-visible before Safari 15.4): byKeys() decides alone. */
let ringSeen = false;
function ringNow(a) {
  try { return a.matches(':focus') ? a.matches(':focus-visible') : null; } catch { return true; }
}
function seeRing() {
  const r = document.activeElement ? ringNow(document.activeElement) : null;
  if (r != null) ringSeen = r;
}
document.addEventListener('focusin', seeRing, true);
document.addEventListener('keyup', seeRing, true);
export const hasRing = (a) => ringNow(a) ?? ringSeen;

/* a link with a tip follows its link where there is hover, and opens a sheet where there is
   none: aria-haspopup="dialog" only in the second case, kept right when that changes (an out
   slot opens nothing: setSlotOut()) */
function syncTipLink(a, hover = canHover()) {
  if (hover || a.classList.contains('is-out')) a.removeAttribute('aria-haspopup');
  else a.setAttribute('aria-haspopup', 'dialog');
}
let hoverWas = null;
function syncTipLinks() {
  const hover = canHover();
  if (hover === hoverWas) return;
  hoverWas = hover;
  for (const a of document.querySelectorAll('a[data-ws-tip]')) syncTipLink(a, hover);
}
matchMedia('(hover: hover) and (pointer: fine)').addEventListener?.('change', syncTipLinks);
window.addEventListener('resize', syncTipLinks);

let tipNow = null;   // { node, target, timer, watch }

/**
 * Tooltip on hover AND keyboard focus (wide screens with a mouse). On phones / touch a tap opens
 * the same content in a sheet instead. A link target still follows its link on desktop; a button
 * target opens the sheet when clicked (pass sheet: false if the button does its own thing).
 *   tooltip(node, () => infoCard({...}), { title: 'northern cardinal' })
 * content: a function that returns a fresh Node (a plain Node is copied, without its listeners).
 */
export function tooltip(target, content, { title, sheet = true } = {}) {
  const make = () => (typeof content === 'function' ? content() : content.cloneNode(true));
  const out = () => target.classList.contains('is-out');   // an out slot shows no tip (setSlotOut)
  let wait = 0;
  target.addEventListener('pointerenter', (e) => {
    if (e.pointerType === 'touch' || !canHover() || out()) return;
    clearTimeout(wait);
    wait = setTimeout(() => showTip(target, make), 120);
  });
  target.addEventListener('pointerleave', () => {
    clearTimeout(wait);
    hideTipSoon();
  });
  target.addEventListener('focus', () => {
    if (canHover() && !out() && target.matches(':focus') && hasRing(target)) showTip(target, make);
  });
  target.addEventListener('blur', () => hideTip(target));
  if (target.tagName === 'BUTTON' && sheet) target.setAttribute('aria-haspopup', 'dialog');
  // a link opens the sheet only where there is no hover (phones): it says so only there
  if (target.tagName === 'A' && sheet) {
    target.setAttribute('data-ws-tip', '');
    syncTipLink(target);
  }

  target.addEventListener('click', (e) => {
    if (!sheet || (target.tagName === 'A' && canHover())) return;   // desktop: follow the link
    e.preventDefault();
    openSheet(make(), { title: title ?? target.getAttribute('aria-label') ?? '', opener: target });
  });
  return target;
}

function showTip(target, make) {
  if (tipNow?.target === target) {
    clearTimeout(tipNow.timer);
    return;
  }
  hideTip();
  const node = el('div', { class: 'tooltip', role: 'tooltip', id: nextId('tip') }, make());
  // its links are for the mouse; keyboard users press the slot itself (or get the sheet)
  for (const n of node.querySelectorAll('a, button')) n.tabIndex = -1;
  node.addEventListener('pointerenter', () => clearTimeout(tipNow?.timer));
  node.addEventListener('pointerleave', hideTipSoon);
  document.body.append(node);
  // a slot taken off the page under the mouse (a page left open draws its block again) takes
  // its tooltip with it: no leave event comes for it. Not while the mouse is in the tooltip
  // itself, moved there (on its way to "open entry"): leaving it closes it, as always. One that
  // opened under a mouse at rest (its slot focused from the keys) goes with its slot
  let came = false;
  node.addEventListener('pointermove', () => { came = true; });
  tipNow = {
    node, target, timer: 0,
    watch: setInterval(() => { if (!target.isConnected && !(came && node.matches(':hover'))) hideTip(); }, 250),
  };
  if (!placeTip(node, target)) {
    hideTip();
    return;
  }
  target.setAttribute('aria-describedby', node.id);
  // its photo may arrive later and make it taller (not when its slot has left the page: the
  // tooltip kept for the mouse stays where it is, its photo's room already kept)
  for (const img of node.querySelectorAll('img')) {
    img.addEventListener('load', () => {
      if (tipNow?.node === node && target.isConnected && !placeTip(node, target)) hideTip();
    }, { once: true });
  }
}

/** Above the target (below when there's no room above), kept inside the window sideways, the
 *  tail under the target's middle. Never over the target: the focused slot and its ring stay in
 *  view and a click still lands on the slot. A card too tall for the room on either side drops
 *  its photo; still too tall, it does not show at all (false), since the slot's own name already
 *  says what it is. Everything lands on whole art pixels. */
function placeTip(node, target) {
  const px = pixelSize();
  const dpr = window.devicePixelRatio || 1;
  const snapDev = (v) => Math.round(v * dpr) / dpr;
  const r = target.getBoundingClientRect();
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;
  const gap = 5 * px;   // the tail is 4 ap, 1 of them on the outline, plus 2 ap of air
  let h = node.offsetHeight;
  const room = () => ({ above: r.top - h - gap >= 8, below: r.bottom + gap + h <= vh - 8 });
  let fits = room();
  const photo = node.querySelector('.info-photo');
  if (!fits.above && !fits.below && photo) {
    photo.remove();
    h = node.offsetHeight;
    fits = room();
  }
  if (!fits.above && !fits.below) return false;
  const below = !fits.above;
  const w = node.offsetWidth;
  const left = snapDev(Math.max(8, Math.min(r.left + r.width / 2 - w / 2, vw - w - 8)));
  const top = snapDev(below ? r.bottom + gap : r.top - h - gap);
  node.classList.toggle('is-below', below);
  node.style.left = `${left + window.scrollX}px`;
  node.style.top = `${top + window.scrollY}px`;
  const tail = Math.round((r.left + r.width / 2 - left) / px - 3.5);
  node.style.setProperty('--tail-x', `${Math.max(4, Math.min(Math.floor(w / px) - 11, tail)) * px}px`);
  return true;
}

function hideTip(target) {
  if (!tipNow || (target && tipNow.target !== target)) return;
  clearTimeout(tipNow.timer);
  clearInterval(tipNow.watch);
  tipNow.target.removeAttribute('aria-describedby');
  tipNow.node.remove();
  tipNow = null;
}

function hideTipSoon() {
  if (!tipNow) return;
  clearTimeout(tipNow.timer);
  tipNow.timer = setTimeout(() => hideTip(), 180);   // time to move the mouse into the tooltip
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') hideTip();
});
window.addEventListener('resize', () => hideTip());

// (an out slot, setSlotOut(), is never a place for focus: not first in a sheet, not in its Tab loop)
const FOCUSABLE = 'a[href]:not(.is-out), button:not([disabled]):not(.is-out), input:not([disabled]):not([type="hidden"]), '
  + 'select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
let sheetNow = null;   // { dialog, opener, onClose, keys }

/**
 * A sheet that slides up from the bottom in art-pixel steps (phone details, the "more" menu,
 * an opened photo; on wide screens a photo opens in the middle instead). Traps focus and
 * closes on Esc, its boxed close button, a tap outside it or a swipe down on its title row.
 * One at a time.
 *   openSheet(infoCard({...}), { title: 'northern cardinal', opener: theSlot, onClose })
 * Focus goes back to `opener` (default: whatever had focus) when it closes. Returns the <dialog>.
 */
export function openSheet(content, { title = '', opener = document.activeElement, onClose, cls } = {}) {
  if (sheetNow) closeSheet(sheetNow.dialog, { instant: true });
  hideTip();
  const titleId = nextId('sheet');
  const close = button('close', { kind: 'secondary', icon: 'cross', iconOnly: true });
  const body = el('div', { class: 'sheet-body' }, content);
  // an info card's action ("open entry") goes under the part that scrolls, so a short screen
  // (a phone held sideways) never hides the only way on to the entry
  const action = body.querySelector(':scope > .info-card > .info-action');
  const foot = action ? el('div', { class: 'sheet-foot' }, action) : null;
  body.classList.toggle('has-foot', !!foot);
  // its own live region for toast(): the page's is hidden while a sheet is open
  const toasts = el('div', { class: 'toast-region', role: 'status', 'aria-live': 'polite' });
  const dialog = el('dialog', { class: ['sheet', cls], 'aria-labelledby': title ? titleId : null, 'aria-label': title ? null : 'details' },
    el('div', { class: 'sheet-head' }, el('h2', { class: 'sheet-title', id: titleId }, title), close),
    body, foot, toasts);
  document.body.append(dialog);
  sheetNow = { dialog, opener, onClose, keys: lastPress === 'key' };

  close.addEventListener('click', () => closeSheet(dialog));
  dialog.addEventListener('cancel', (e) => {   // Esc
    e.preventDefault();
    closeSheet(dialog);
  });
  dialog.addEventListener('close', () => closeSheet(dialog, { instant: true }));
  dialog.addEventListener('click', (e) => {   // a tap on the dimmed page around the sheet
    if (e.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeSheet(dialog);
  });
  dialog.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') trapTab(e, dialog);
  });
  swipeDownToClose(dialog);

  dialog.showModal();
  // focus the first thing to use; a card that starts with its photo starts at the title instead
  // (a ring round the photo as the sheet opens reads as if it were picked)
  const first = body.querySelector(FOCUSABLE) || foot?.querySelector(FOCUSABLE);
  const head = title ? dialog.querySelector('.sheet-title') : null;
  if (first?.matches('.photo-open') && head) {
    head.tabIndex = -1;
    head.focus();
  } else (first || close).focus();
  requestAnimationFrame(() => requestAnimationFrame(() => dialog.classList.add('is-open')));
  return dialog;
}

/** Close the open sheet (or the one given); it slides down, then focus goes back to its opener.
 *  A sheet opened from the keys gives it back as the keys' (byKeys()), even when the mouse
 *  closed it: the opener has its ring all the same. */
export function closeSheet(dialog = sheetNow?.dialog, { instant = false } = {}) {
  const state = sheetNow;
  if (!dialog || !state || state.dialog !== dialog) return;
  sheetNow = null;
  const finish = () => {
    if (dialog.open) dialog.close();
    dialog.remove();
    if (state.opener?.isConnected) {
      state.opener.focus({ preventScroll: true });
      if (state.keys) lastPress = 'key';
    }
    state.onClose?.();
  };
  keepToasts(dialog);
  dialog.classList.remove('is-open');
  if (instant || prefersReducedMotion()) finish();
  else setTimeout(finish, 170);
}

/** Keep Tab / Shift+Tab inside the sheet. */
function trapTab(e, box) {
  const items = [...box.querySelectorAll(FOCUSABLE)].filter((n) => n.getClientRects().length);
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  if (e.shiftKey && (document.activeElement === first || !items.includes(document.activeElement))) {   // also from the title
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

/** Drag the sheet down by its title row to close it (touch and pen). Moves in whole art pixels. */
function swipeDownToClose(dialog) {
  let startY = null;
  let dy = 0;
  dialog.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || !e.target.closest('.sheet-head') || e.target.closest('button')) return;
    startY = e.clientY;
    dy = 0;
    dialog.setPointerCapture(e.pointerId);
    dialog.style.transition = 'none';
  });
  dialog.addEventListener('pointermove', (e) => {
    if (startY == null) return;
    const px = pixelSize();
    dy = Math.max(0, e.clientY - startY);
    dialog.style.transform = `translateY(${Math.round(dy / px) * px}px)`;
  });
  const end = () => {
    if (startY == null) return;
    startY = null;
    dialog.style.transition = '';
    dialog.style.transform = '';
    if (dy > 90) closeSheet(dialog);
  };
  dialog.addEventListener('pointerup', end);
  dialog.addEventListener('pointercancel', end);
}


/* ---------------------------------------------------------------------------
   Images: lazy loading, pixel silhouettes, sprite thumbs, pixel photos, the live bar
   --------------------------------------------------------------------------- */

const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const imgCache = new Map();

/** Load (and decode) an image once per page. */
function loadImage(url) {
  if (!imgCache.has(url)) {
    imgCache.set(url, new Promise((resolve, reject) => {
      const im = new Image();
      im.decoding = 'async';
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error(`image failed to load: ${url}`));
      im.src = url;
    }));
  }
  return imgCache.get(url);
}

let lazyIO = null;
const lazyJobs = new WeakMap();

/** Run job() once node comes near the screen (one shared IntersectionObserver). */
function whenNear(node, job) {
  if (!('IntersectionObserver' in window)) {
    setTimeout(job, 0);
    return;
  }
  lazyIO ??= new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      lazyIO.unobserve(e.target);
      const fn = lazyJobs.get(e.target);
      lazyJobs.delete(e.target);
      fn?.();
    }
  }, { rootMargin: '400px 0px' });
  lazyJobs.set(node, job);
  lazyIO.observe(node);
}

/** Draw img into a tw x th context, cropped to fill (like object-fit: cover). Halves the photo
 *  in steps first, so the small result averages the pixels instead of skipping them. */
function drawCover(ctx, img, tw, th) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  const s = Math.max(tw / iw, th / ih);
  let sw = tw / s;
  let sh = th / s;
  let sx = (iw - sw) / 2;
  let sy = (ih - sh) / 2;
  let source = img;
  while (sw > tw * 2 && sh > th * 2) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(sw / 2));
    c.height = Math.max(1, Math.ceil(sh / 2));
    const cx = c.getContext('2d');
    cx.imageSmoothingEnabled = true;
    cx.imageSmoothingQuality = 'high';
    cx.drawImage(source, sx, sy, sw, sh, 0, 0, c.width, c.height);
    source = c;
    sx = 0;
    sy = 0;
    sw = c.width;
    sh = c.height;
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.clearRect(0, 0, tw, th);
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, tw, th);
}

const maskCache = new Map();   // 'shape|--sil|24' -> Promise<canvas>
const maskURLs = new Map();    // same key -> Promise<data: URL>

/** A silhouette as a 1-bit pixel mask in one token colour, drawn once per shape/colour/size. */
function silhouetteMask(shape, color = '--sil', size = 24) {
  const key = `${shape}|${color}|${size}`;
  if (!maskCache.has(key)) {
    maskCache.set(key, loadImage(rootURL(silhouetteURL(shape))).then((svg) => {
      const bits = maskBits(svg, size);
      const c = document.createElement('canvas');
      c.width = size;
      c.height = size;
      const ctx = c.getContext('2d');
      const data = ctx.createImageData(size, size);
      const [r, g, b] = hexRGB(token(color)) || [43, 42, 38];
      bits.forEach((on, i) => { if (on) data.data.set([r, g, b, 255], i * 4); });
      ctx.putImageData(data, 0, 0);
      return c;
    }));
  }
  return maskCache.get(key);
}

const SAMPLES = 4;   // each mask pixel is in when at least half of its 4x4 samples are

/** The shape as size × size on/off pixels: cropped to its own edges and scaled to fill the box
 *  (1 ap of air all round, centred), so every silhouette is the same size; then tidied. */
function maskBits(svg, size) {
  const big = 256;
  const a = document.createElement('canvas');
  a.width = big;
  a.height = big;
  const actx = a.getContext('2d', { willReadFrequently: true });
  actx.drawImage(svg, 0, 0, big, big);
  const ad = actx.getImageData(0, 0, big, big).data;
  let x0 = big, y0 = big, x1 = -1, y1 = -1;
  for (let y = 0; y < big; y++) {
    for (let x = 0; x < big; x++) {
      if (ad[(y * big + x) * 4 + 3] < 128) continue;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
  }
  const bits = new Uint8Array(size * size);
  if (x1 < 0) return bits;
  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;
  const k = (size - 2) / Math.max(bw, bh);
  const w = Math.max(1, Math.round(bw * k));
  const h = Math.max(1, Math.round(bh * k));
  const ox = Math.floor((size - w) / 2);
  const oy = Math.floor((size - h) / 2);
  const n = size * SAMPLES;
  const s = document.createElement('canvas');
  s.width = n;
  s.height = n;
  const sctx = s.getContext('2d', { willReadFrequently: true });
  sctx.drawImage(a, x0, y0, bw, bh, ox * SAMPLES, oy * SAMPLES, w * SAMPLES, h * SAMPLES);
  const sd = sctx.getImageData(0, 0, n, n).data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sum = 0;
      for (let j = 0; j < SAMPLES; j++) {
        for (let i = 0; i < SAMPLES; i++) sum += sd[((y * SAMPLES + j) * n + x * SAMPLES + i) * 4 + 3];
      }
      bits[y * size + x] = sum >= 127.5 * SAMPLES * SAMPLES ? 1 : 0;
    }
  }
  return tidyBits(bits, size);
}

/** Tidy a 1-bit mask: drop lone specks and the tips of 1 px spurs (on pixels with at most one
 *  on neighbour), then fill pinholes (off pixels walled in on all four sides). */
function tidyBits(bits, n) {
  const at = (b, x, y) => (x >= 0 && y >= 0 && x < n && y < n ? b[y * n + x] : 0);
  const out = bits.slice();
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (!bits[y * n + x]) continue;
      let around = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (i || j) around += at(bits, x + i, y + j);
      if (around <= 1) out[y * n + x] = 0;
    }
  }
  const filled = out.slice();
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (!out[y * n + x] && at(out, x - 1, y) && at(out, x + 1, y) && at(out, x, y - 1) && at(out, x, y + 1)) filled[y * n + x] = 1;
    }
  }
  return filled;
}

function silhouetteMaskURL(shape, color, size) {
  const key = `${shape}|${color}|${size}`;
  if (!maskURLs.has(key)) maskURLs.set(key, silhouetteMask(shape, color, size).then((c) => c.toDataURL('image/png')));
  return maskURLs.get(key);
}

/**
 * A silhouette as pixel art: the shape SVG rasterised to a 1-bit mask at 24 ap, in --sil,
 * scaled up pixelated (cached per shape, so 150 slots cost ~40 drawings).
 *   pixelSilhouette('jay') · pixelSilhouette('owl', { label: 'not spotted yet: snowy owl' })
 *   pixelSilhouette('cardinal', { color: '--tan-dk' })   any colour token
 * An unknown shape falls back to 'critter'. Returns <img class="spr sil">.
 */
export function pixelSilhouette(shape = 'songbird', { label, color = '--sil', size = 24, cls } = {}) {
  const img = el('img', {
    class: ['spr', 'sil', cls], src: BLANK, alt: label || '', 'aria-hidden': label ? null : 'true',
    width: size, height: size, draggable: 'false', style: { '--w': size, '--h': size },
  });
  SILS.set(img, { shape, color, size });
  paintSilhouette(img, color);
  return img;
}

/* a silhouette <img> -> { shape, color (its own), size, want (the colour last asked for) }:
   setSlotOut() draws one again in tan, then back in its own colour */
const SILS = new WeakMap();

function paintSilhouette(img, color) {
  const s = SILS.get(img);
  s.want = color;
  silhouetteMaskURL(s.shape, color, s.size)
    .catch(() => silhouetteMaskURL('critter', color, s.size))
    .then((url) => { if (s.want === color) img.src = url; })   // a later ask wins, whichever is drawn first
    .catch(() => {});
}

const THUMB = 24;

function paintThumb(canvas, img) {
  const ctx = canvas.getContext('2d');
  const inner = document.createElement('canvas');
  inner.width = THUMB - 2;
  inner.height = THUMB - 2;
  drawCover(inner.getContext('2d'), img, THUMB - 2, THUMB - 2);
  ctx.clearRect(0, 0, THUMB, THUMB);
  ctx.drawImage(inner, 1, 1);
  // a 1 ap ink-deep outline with notched corners, so it reads as an item sprite
  ctx.fillStyle = token('--ink-deep');
  ctx.fillRect(1, 0, THUMB - 2, 1);
  ctx.fillRect(1, THUMB - 1, THUMB - 2, 1);
  ctx.fillRect(0, 1, 1, THUMB - 2);
  ctx.fillRect(THUMB - 1, 1, 1, THUMB - 2);
  for (const [x, y] of [[1, 1], [THUMB - 2, 1], [1, THUMB - 2], [THUMB - 2, THUMB - 2]]) ctx.fillRect(x, y, 1, 1);
}

function paintMask(canvas, shape, color) {
  silhouetteMask(shape, color, THUMB)
    .catch(() => silhouetteMask('critter', color, THUMB))
    .then((mask) => {
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, THUMB, THUMB);
      ctx.drawImage(mask, 0, 0);
    })
    .catch(() => {});
}

/**
 * A species photo shrunk to a 24 ap pixel sprite with a 1 ap outline, so it reads as an
 * inventory item (slots use this). Loads when it comes near the screen; a missing or broken
 * photo shows the silhouette (in tan-dk: seen, but no picture).
 *   spriteThumb('media/s/…_thumb.jpg', { shape: 'cardinal', label: 'northern cardinal' })
 * Returns <canvas class="spr">.
 */
export function spriteThumb(src, { shape = 'songbird', label } = {}) {
  const c = el('canvas', {
    class: 'spr thumb', width: THUMB, height: THUMB, role: label ? 'img' : null,
    'aria-label': label || null, 'aria-hidden': label ? null : 'true', style: { '--w': THUMB, '--h': THUMB },
  });
  if (!src) {
    paintMask(c, shape, '--tan-dk');
    return c;
  }
  whenNear(c, () => {
    loadImage(rootURL(src))
      .then((img) => paintThumb(c, img))
      .catch(() => paintMask(c, shape, '--tan-dk'));
  });
  return c;
}

/* photo paths to try in turn: src, then fallback (one path or a list); empty ones dropped */
function photoTries(src, fallback) {
  const tries = [src, ...(Array.isArray(fallback) ? fallback : [fallback])].filter((s) => typeof s === 'string' && s.trim());
  return [...new Set(tries)];
}

/** <img> that swaps itself for the pixel silhouette on cream if the photo is missing or fails.
 *  Real, clear photos (info cards, the full photo). Lazy unless eager.
 *  lazyImg('media/s/abc_show.jpg', { alt: 'blue jay on the feeder', shape: 'jay', cls: 'info-photo' })
 *  fallback: another path (or a list) to try first when src fails, e.g. the thumb. */
export function lazyImg(src, { alt = '', shape = 'songbird', cls, eager = false, width, height, ratio, fallback } = {}) {
  const silhouette = () => el('span', { class: ['photo-fallback', cls], role: alt ? 'img' : null, 'aria-label': alt || null },
    pixelSilhouette(shape, { color: '--tan-dk' }));
  const tries = photoTries(src, fallback);
  if (!tries.length) return silhouette();
  const img = el('img', {
    src: rootURL(tries[0]), alt, class: cls, width, height,
    loading: eager ? 'eager' : 'lazy', decoding: 'async', style: ratio ? { aspectRatio: ratio } : null,
  });
  let at = 0;
  img.addEventListener('error', function next() {
    if (++at < tries.length) img.src = rootURL(tries[at]);
    else {
      img.removeEventListener('error', next);
      img.replaceWith(silhouette());
    }
  });
  return img;
}

/* the site-wide pixel / clear choice (SPEC §8.5 #16). Kept in memory too, so the switch works
   where storage is blocked (it is then forgotten on the next page). */
const MODE_KEY = 'photo-mode';
let modeNow = store.get(MODE_KEY, 'pixel') === 'clear' ? 'clear' : 'pixel';

/** 'pixel' (the default) or 'clear': how photos show, remembered site-wide. */
export function photoMode() {
  return modeNow;
}

/** Switch every photo on the page (and in other open tabs) to 'pixel' or 'clear'. */
export function setPhotoMode(mode) {
  modeNow = mode === 'clear' ? 'clear' : 'pixel';
  store.set(MODE_KEY, modeNow);
  applyPhotoMode();
}

function applyPhotoMode() {
  for (const box of document.querySelectorAll('.pixel-photo')) box.wsApplyMode?.();
}
window.addEventListener('storage', (e) => {
  if (e.key !== `windowsill:${MODE_KEY}`) return;
  modeNow = store.get(MODE_KEY, 'pixel') === 'clear' ? 'clear' : 'pixel';
  applyPhotoMode();
});

/* every pixel photo on the page shares one ResizeObserver and one 'ws:pixelgrid' listener
   (a photo's own size never changes when it paints, so the observer never loops) */
const photoRO = 'ResizeObserver' in window
  ? new ResizeObserver((entries) => { for (const e of entries) e.target.wsRepaint?.(); })
  : null;
document.addEventListener('ws:pixelgrid', () => {
  for (const box of document.querySelectorAll('.pixel-photo')) box.wsRepaint?.();
});
if (!photoRO) {
  window.addEventListener('resize', () => {
    for (const box of document.querySelectorAll('.pixel-photo')) box.wsRepaint?.();
  });
}

/** Load and decode a picture off the page: resolves to the <img>, or null if it fails. */
function fetchPicture(url) {
  return new Promise((done) => {
    const im = new Image();
    im.decoding = 'async';
    im.onload = () => (im.decode ? im.decode().catch(() => {}) : Promise.resolve()).then(() => done(im));
    im.onerror = () => done(null);
    im.src = url;
  });
}

/**
 * A photo, pixelated by default: drawn onto a canvas at one photo pixel per art pixel (--px)
 * and scaled up with image-rendering: pixelated. Photo pixels always match the art pixels
 * (SPEC §8.10, one pixel size per view): a frame under 160 art pixels wide shows fewer columns
 * rather than smaller pixels. Lay frames out at least 160 ap wide where you can.
 * The "pixel" toggle in its corner (a real button: pressed in and teal while photos are
 * pixelated, aria-pressed) switches every photo; the choice is remembered. Clicking the photo
 * opens it full size and clear. No src, or a src that fails: the pixel silhouette on cream
 * (the box then has class is-missing; a photoFrame hides its plaque).
 *   pixelPhoto('media/noon/2026-12-02.jpg', { alt: 'the feeder at noon', full: 'media/…_full.jpg' })
 * Options: alt, full (bigger file to open), fallback (a path, or a list, tried in turn when src
 * fails: the thumb behind a big photo), ratio ('4 / 3'), shape (fallback silhouette), eager,
 * toggle (false hides the toggle), open (false: not clickable), cls.
 * photo.setSrc(src, { alt, full, fallback, keep }) shows another picture in the same box (a
 * player, a picker): the old one stays until the new one has loaded, then both swap in one
 * frame. Returns a Promise of true once it is drawn, false if it failed (the silhouette shows; a
 * later setSrc brings a picture back) or a newer setSrc came first. alt left out keeps the old
 * one. keep: true (a player's next picture): when every path fails, the picture that showed
 * stays (no silhouette) and the Promise is false.
 * photo.redraw() draws it now (it forces a layout), in the page's current pixel / clear mode:
 * for a box just put (back) on the page whose picture loaded while it was off the page, so it
 * never shows empty for a frame. Does nothing while it isn't on the page or shows the silhouette.
 */
export function pixelPhoto(src, {
  alt = '', full, fallback: spare, ratio = '4 / 3', shape = 'songbird', eager = false, toggle = true, open = true, cls,
} = {}) {
  const box = el('div', { class: ['pixel-photo', cls], style: { '--ratio': ratio } });
  const firstTries = photoTries(src, spare);
  // what shows (and what a click opens; the picture that showed stands in if `full` is gone)
  const now = { src: firstTries[0] ?? null, alt, full: full || null };
  const canvas = el('canvas', { 'aria-hidden': 'true' });
  let img = el('img', { class: 'photo-clear', alt: '', decoding: 'async' });
  const holder = el(open ? 'button' : 'div', { type: open ? 'button' : null, class: 'photo-open' }, img, canvas);
  if (open) {
    holder.addEventListener('click', () => openPhoto(now.full || now.src, {
      alt: now.alt, shape, fallback: now.full ? now.src : null, opener: holder,
    }));
  }
  const tog = toggle ? el('button', {
    type: 'button', class: 'toggle px-toggle', 'aria-pressed': 'true', title: 'pixel or clear photos',
  }, el('span', { class: 'lbl' }, 'pixel')) : null;
  tog?.addEventListener('click', () => setPhotoMode(photoMode() === 'pixel' ? 'clear' : 'pixel'));
  box.append(holder);
  if (tog) box.append(tog);

  let fallback = null;
  let shown = false;   // the photo box shows (not the silhouette)
  let ready = false;   // img holds a loaded picture
  let dirty = true;    // the canvas needs drawing again
  let queued = 0;
  let seq = 0;         // the newest picture asked for wins

  const named = (node, a) => {   // role="img" + aria-label, or neither
    if (!node) return;
    if (a) {
      node.setAttribute('role', 'img');
      node.setAttribute('aria-label', a);
    } else {
      node.removeAttribute('role');
      node.removeAttribute('aria-label');
    }
  };
  const labels = () => {
    const a = now.alt;
    img.alt = open ? '' : a;
    if (open) holder.setAttribute('aria-label', a ? `open the photo: ${a}` : 'open the photo');
    else named(holder, a);
    named(fallback, a);
  };
  const paint = () => {
    queued = 0;
    if (!ready || !shown || !box.isConnected || photoMode() !== 'pixel') return;
    const w = box.clientWidth;
    const h = box.clientHeight;
    if (!w || !h) return;
    const p = pixelSize();
    const cols = Math.ceil(w / p);
    const rows = Math.ceil(h / p);
    if (dirty || canvas.width !== cols || canvas.height !== rows || canvas.dataset.p !== String(p)) {
      canvas.width = cols;
      canvas.height = rows;
      canvas.dataset.p = String(p);
      canvas.style.width = `${cols * p}px`;
      canvas.style.height = `${rows * p}px`;
      drawCover(canvas.getContext('2d'), img, cols, rows);
      dirty = false;
    }
  };
  const repaint = () => {
    if (!queued) queued = requestAnimationFrame(paint);
  };
  box.wsRepaint = repaint;
  box.wsApplyMode = () => {
    if (!shown) return;
    const pixel = photoMode() === 'pixel';
    box.classList.toggle('is-pixel', pixel);
    box.classList.toggle('is-clear', !pixel);
    tog?.setAttribute('aria-pressed', String(pixel));
    repaint();
  };
  const showPhoto = () => {
    shown = true;
    fallback?.remove();
    box.classList.remove('is-missing');
    holder.hidden = false;
    if (tog) tog.hidden = false;
    box.wsApplyMode();
  };
  const showFallback = () => {
    shown = false;
    ready = false;
    fallback ??= el('span', { class: 'photo-fallback' }, pixelSilhouette(shape, { color: '--tan-dk' }));
    labels();
    holder.hidden = true;
    if (tog) tog.hidden = true;
    box.classList.remove('is-pixel', 'is-clear');
    box.classList.add('is-missing');
    if (!fallback.isConnected) box.append(fallback);
  };

  box.setSrc = (next, { alt: text, full: big, fallback: more, keep = false } = {}) => {
    const mine = ++seq;
    const keepAlt = text === undefined;
    const tries = photoTries(next, more);
    if (!tries.length) {
      if (keep) return Promise.resolve(false);   // the picture that showed stays
      Object.assign(now, { src: null, full: null }, keepAlt ? {} : { alt: text ?? '' });
      showFallback();
      return Promise.resolve(false);
    }
    // each path in turn until one loads
    const load = (i) => fetchPicture(rootURL(tries[i])).then((im) => (im || i + 1 >= tries.length || mine !== seq ? [im, i] : load(i + 1)));
    return load(0).then(([im, i]) => {
      if (mine !== seq) return false;   // a newer picture was asked for
      if (!im && keep) return false;    // the picture that showed stays, as it was
      Object.assign(now, { src: tries[i], full: big || null }, keepAlt ? {} : { alt: text ?? '' });
      if (!im) {
        showFallback();
        return false;
      }
      im.className = 'photo-clear';
      img.replaceWith(im);
      img = im;
      ready = true;
      dirty = true;
      labels();
      if (!shown) showPhoto();
      paint();   // drawn now, so the old picture and the new one swap in the same frame
      return true;
    });
  };

  // a box put (back) on the page: the pixel / clear mode may have changed while it was away,
  // and the canvas must show this picture before the browser paints
  box.redraw = () => {
    if (!box.isConnected || !shown) return;
    box.wsApplyMode();   // (a picture still on its way is drawn when it arrives, as always)
    if (!ready) return;
    dirty = true;
    paint();
  };

  labels();
  if (!firstTries.length) showFallback();
  else {
    showPhoto();
    const first = seq;
    const start = () => {
      if (seq !== first) return;   // setSrc() came first
      let at = 0;
      const loaded = () => {
        if (seq !== first) return;
        now.src = firstTries[at];
        ready = true;
        dirty = true;
        repaint();
      };
      const failed = () => {
        if (seq !== first) return;
        if (++at < firstTries.length) img.src = rootURL(firstTries[at]);   // the next path
        else showFallback();
      };
      img.addEventListener('load', loaded);
      img.addEventListener('error', failed);
      img.src = rootURL(firstTries[0]);
    };
    if (eager) start();
    else whenNear(box, start);
  }
  photoRO?.observe(box);
  return box;
}

/** Open a photo full size and clear, in a sheet: openPhoto('media/s/abc_show.jpg', { alt: 'blue jay' })
 *  fallback: a path (or a list) to try when src fails (the thumb); then the silhouette (shape).
 *  opener: where the focus goes back to when it closes (default: what has the focus; Safari on
 *  a Mac doesn't focus a clicked button, so pass the slot or photo that was clicked). */
export function openPhoto(src, { alt = '', title, shape = 'songbird', fallback, opener } = {}) {
  const img = lazyImg(src, { alt, shape, fallback, cls: 'photo-full', eager: true });
  return openSheet(img, { title: title ?? alt ?? 'photo', cls: 'is-photo', opener: opener ?? document.activeElement });
}

/** A photo in a cream pixel frame (pixel by default) with its caption on a small nameplate that
 *  hangs half over the frame's bottom edge (the frame keeps room for it under itself).
 *  photoFrame({ src: 'media/now.jpg', alt: 'the feeder just now', caption: 'updated 4 min ago' })
 *  Takes every pixelPhoto() option too (fallback: the thumb to try when the photo is gone).
 *  While the silhouette shows (no photo could load) the plaque is hidden.
 *  frame.setSrc(src, { alt, caption, full, fallback, keep }): pixelPhoto's setSrc, and the
 *  caption changes with the picture (left out: kept; null or '': none; with keep, only when the
 *  new picture is in). Returns the same Promise.
 *  frame.redraw(): pixelPhoto's redraw. frame.setCaption(text): the plaque alone, now (same
 *  rules as the caption option: null or '' means none). */
export function photoFrame({ src, caption, cls, ...opts } = {}) {
  const photo = pixelPhoto(src, opts);
  const fig = el('figure', { class: ['photo-frame', cls] }, photo);
  let plate = null;
  const setCaption = (text) => {
    if (!text) {
      plate?.remove();
      plate = null;
      return;
    }
    plate ??= el('figcaption', { class: 'caption' }, el('span', { class: 'lbl' }));
    if (plate.firstChild.textContent !== text) plate.firstChild.textContent = text;
    if (!plate.isConnected) fig.append(plate);
  };
  setCaption(caption);
  let seq = 0;
  fig.setSrc = (next, { alt, caption: text, full, fallback, keep = false } = {}) => {
    const mine = ++seq;
    return photo.setSrc(next, { alt, full, fallback, keep }).then((ok) => {
      if (mine === seq && text !== undefined && (ok || !keep)) setCaption(text);
      return ok;
    });
  };
  fig.redraw = () => photo.redraw();
  fig.setCaption = (text) => setCaption(text);
  return fig;
}

/** An empty state in a picture's place: emptyState's pixel picture and line, in a box of the
 *  picture's shape inside the same cream frame as photoFrame. It keeps the room a photoFrame's
 *  plaque takes under it (no plaque shows), so one stands in for the other without moving the
 *  page (the home page's window while the live view is on: "no noon photo yet." in the live
 *  picture's room).
 *    emptyFrame('no noon photo yet.', { picture: 'bare-sill', ratio: '16 / 9' })
 *  picture: as emptyState's; ratio: the box's shape, as pixelPhoto's (default '4 / 3').
 *  A photoFrame with class has-room keeps that room too while its plaque is hidden. */
export function emptyFrame(text, { picture = 'empty-feeder', ratio = '4 / 3', cls } = {}) {
  return el('div', { class: ['photo-frame', 'has-room', 'is-empty', cls] },
    el('div', { class: 'frame-empty', style: { '--ratio': ratio } }, emptyState(text, { picture })));
}

/** The live view's line under its picture: what the live view is doing, and at most one
 *  quiet button. aria-live="polite" (state changes are read out), tabindex="-1".
 *    const bar = liveBar('live now. pictures only, no sound.', { action: { label: 'pause', onClick } });
 *    bar.set('the live view is asleep. back at 7:21 am.');                 // no button
 *    bar.set('live view paused.', { action: { label: 'watch live', onClick } });  // same button node
 *    bar.set('');                                                           // nothing to say yet
 *  The words are a plain <p>; the button is button(label, { kind: 'quiet' }), made once and
 *  reused, so the focus stays on it when its label changes. If it has the focus when it goes
 *  away, the focus moves to the bar. It is one height whatever it says (site.css), empty too,
 *  so the page under it never moves. Returns <div class="live-bar">. */
export function liveBar(text, { action } = {}) {
  const line = el('p', {});
  const bar = el('div', { class: 'live-bar', 'aria-live': 'polite', tabindex: '-1' }, line);
  let btn = null;
  let onClick = null;   // the newest action's handler (the button's own listener calls it)
  bar.set = (words, { action: act } = {}) => {
    const t = String(words ?? '');
    if (line.textContent !== t) line.textContent = t;
    if (act?.label) {
      onClick = act.onClick || null;
      if (!btn) btn = button(act.label, { kind: 'quiet', onClick: (e) => onClick?.(e) });
      const lbl = btn.querySelector('.lbl');
      if (lbl.textContent !== act.label) lbl.textContent = act.label;
      if (btn.parentNode !== bar) bar.append(btn);
    } else if (btn?.parentNode === bar) {   // (also while the bar itself is off the page)
      const had = btn.contains(document.activeElement);
      onClick = null;
      btn.remove();
      if (had) bar.focus({ preventScroll: true });
    }
    return bar;
  };
  return bar.set(text, { action });
}


/* ---------------------------------------------------------------------------
   Colour helper (for data colours like a regular's name tag)
   --------------------------------------------------------------------------- */

/* relative luminance (WCAG) of '#rrggbb' or [r, g, b] */
function luminance(color) {
  const rgb = Array.isArray(color) ? color : hexRGB(color);
  if (!rgb) return null;
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const ratioOf = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
const contrast = (a, b) => ratioOf(luminance(a) ?? 0, luminance(b) ?? 1);

/** True when dark text (--ink-deep) reads better than cream on this background colour. */
export function needsDarkText(bg) {
  const L = luminance(bg);
  if (L == null) return false;
  const cream = luminance(token('--cream')) ?? 0.92;
  const dark = luminance(token('--ink-deep')) ?? 0.04;
  return ratioOf(L, dark) > ratioOf(L, cream);
}
