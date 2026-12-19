/**
 * windowsill · pages/about.js (about.html)
 * The words are plain HTML in about.html, so the page reads fine without JavaScript. This
 * module only arranges them:
 *   · the three sections go into folder tabs [how | rarity | credits] (one frame, one tray)
 *   · each tier word becomes its gem label, and a sample "?" slot (with a made-up hint, never
 *     a real secret's) sits in front of the line that explains it
 *   · the credits get a last row, "species list" with a "species sources" button: a sheet of
 *     species.json `sources` (lowercase; a page at a time when they don't all fit, packed again
 *     when the window turns, resizes or zooms), only when species.json is there
 *   · while the site shows demo data, the note that explains the "demo data" tag shows (the
 *     tag links to about.html#demo; there is no tag, and no note, on the live site)
 * URL: ?tab=rarity | credits (how is the default, so it is never written). #demo opens how at
 * the note. Back and forward keep the open tab in step with the address bar.
 * If the tabs can't be built, the static words stay, all three sections one after another
 * (.about-flat; about.css shows only "how" until then): nothing gets hidden.
 */
import { mountChrome, loadJSON, isDemo, el, qs, qsa } from '../core.js';
import { tabs, rarityLabel, slot, slotGrid, infoCard, button, openSheet, pager } from '../ui.js';

const TABS = [
  { key: 'how', label: 'how' },
  { key: 'rarity', label: 'rarity' },
  { key: 'credits', label: 'credits' },
];
const KEYS = TABS.map((t) => t.key);
const HINT = 'each secret has a hint like this one.';   // a sample: no real secret is named here

const book = document.getElementById('about-book');
/** All three sections, one after another: the page as it is without JavaScript. */
const flat = () => book?.classList.add('about-flat');

try {
  mountChrome({ active: 'about' });
} catch (err) {
  console.error(err);   // the words below don't need the chrome
}

/* ---- which tab: #demo means how, then ?tab=… (whitelisted), else how ---- */
const hashTab = () => (location.hash === '#demo' ? 'how' : null);
const wanted = () => {
  const asked = new URLSearchParams(location.search).get('tab');
  return hashTab() ?? (KEYS.includes(asked) ? asked : 'how');
};
let open = wanted();

/** The open tab in the address bar, only when it isn't the default (?demo, ?empty and ?qa
 *  stay). dropHash: a picked tab ends a #demo jump. */
function remember(key, { dropHash = false } = {}) {
  const url = new URL(location.href);
  if (key === 'how') url.searchParams.delete('tab');
  else url.searchParams.set('tab', key);
  if (dropHash) url.hash = '';
  if (url.href !== location.href) history.replaceState(null, '', url);
}
remember(open);   // a clean URL from the start: no ?tab=how, nothing off the list

/* ---- the folder ---- */
const sections = Object.fromEntries(KEYS.map((k) => [k, document.getElementById(k)]));
let folder = null;

function show(key) {
  for (const k of KEYS) sections[k].hidden = k !== key;
}

/** Open a tab as if it were clicked (the folder's own onChange does the rest). */
function pick(key) {
  if (folder && key !== open) qs(`.tab[data-key="${key}"]`, folder)?.click();
}

/** true once the sections are in the folder */
function buildFolder() {
  if (!book || KEYS.some((k) => !sections[k])) return false;

  // tier words -> the kit's gem labels (the word stays: it is the label's own text)
  for (const dt of qsa('dt[data-tier]', sections.rarity)) dt.replaceChildren(rarityLabel(dt.dataset.tier));

  // a sample "?" slot: hover or focus shows its hint, a tap opens it in a sheet
  qs('[data-about="secret-slot"]', sections.rarity)?.replaceWith(el('div', { class: 'tray' },
    slotGrid([slot({ mystery: true, tip: () => infoCard({ hint: HINT }) })], { label: 'a sample secret' })));

  const box = tabs(TABS, {
    selected: open,
    label: 'about',
    onChange: (key) => {
      open = key;
      show(key);
      remember(key, { dropHash: true });
    },
  });
  const frame = qs('[role="tabpanel"]', box);
  if (!frame) return false;
  // from here nothing can fail: move the sections in, show the open one. The tab names rarity
  // and credits now; "how it works" is the title of how's first panel, so it stays.
  for (const s of Object.values(sections)) qs(':scope > h2', s)?.classList.add('sr-only');
  frame.append(el('div', { class: 'tray' }, KEYS.map((k) => sections[k])));
  show(open);
  book.replaceChildren(box);
  folder = box;
  return true;
}

try {
  if (!buildFolder()) flat();
} catch (err) {
  console.error(err);
  flat();
}

/* ---- credits: the species list's sources, in a sheet (left out without species.json) ---- */

/** A source in the site's voice: lowercase, and commas for brackets (in the body face "(" reads
 *  like "{"). "Project FeederWatch (Cornell Lab / Birds Canada), Missouri" becomes
 *  "project feederwatch, cornell lab / birds canada, missouri". */
function plain(s) {
  return s.toLowerCase()
    .replace(/\s*\(\s*/g, ', ')                  // "a (b) c" -> "a, b) c"
    .replace(/\s*\)\s*(?=[^\s,.;:])/g, ', ')     // -> "a, b, c"
    .replace(/\s*\)/g, '')                       // "a (b)" -> "a, b"
    .replace(/^[\s,]+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The sources in their sheet. If they don't all fit, they go in pages of whole lines under the
 *  pager's arrows, as few pages as fit and filled as evenly as they go, so the list never
 *  scrolls (a cut-off last line reads as broken, and pixel text in a scroller blurs at 125 %).
 *  A turned phone, a resized window, a new zoom or a late font packs them again (once a frame at
 *  most), on the page that holds the line that was first on screen. */
function openSources(list, opener) {
  const lines = list.map((s) => el('li', {}, el('p', {}, s)));
  const all = el('ul', { class: 'about-sources' }, lines);
  let frame = 0;
  const later = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(layout);
  };
  const stop = () => {
    cancelAnimationFrame(frame);
    window.removeEventListener('resize', later);
    document.removeEventListener('ws:pixelgrid', later);
    document.fonts?.removeEventListener?.('loadingdone', later);
  };
  const dialog = openSheet(all, { title: 'species sources', opener, onClose: stop });
  const body = all.parentElement;   // the sheet's body, as tall as the window lets it be
  if (!body) return;

  function layout() {
    frame = 0;
    if (!body.isConnected) return;
    // where it was: the first line of the open page, and an arrow that had the focus
    const keep = Math.max(0, lines.findIndex((li) => !li.parentElement?.hidden));
    const focused = body.contains(document.activeElement) ? document.activeElement : null;
    // every line back in one list, to measure the room and the lines
    all.replaceChildren(...lines);
    body.replaceChildren(all);
    if (body.scrollHeight > body.clientHeight + 1) {
      const pad = getComputedStyle(body);
      const room = body.clientHeight - parseFloat(pad.paddingTop) - parseFloat(pad.paddingBottom);
      const gap = parseFloat(getComputedStyle(all).rowGap) || 0;
      const heights = lines.map((li) => li.getBoundingClientRect().height);
      // what the arrows take: a pager of two empty pages is just its bar and the gap above it
      const probe = pager([el('div'), el('div')]);
      body.replaceChildren(probe);
      const fits = room - probe.getBoundingClientRect().height - 1;
      // pages of whole lines, none taller than limit: [[line indexes], ...]
      const pack = (limit) => {
        const pages = [];
        let used = Infinity;
        heights.forEach((size, i) => {
          if (used + gap + size > limit) {
            pages.push([]);
            used = size;
          } else used += gap + size;
          pages[pages.length - 1].push(i);
        });
        return pages;
      };
      const n = pack(fits).length;
      let lo = 0;
      let hi = fits;
      for (let k = 0; k < 24; k++) {   // the lowest page height that still needs only n pages
        const mid = (lo + hi) / 2;
        if (pack(mid).length <= n) hi = mid;
        else lo = mid;
      }
      // every page as tall as the tallest, so the sheet and its title stay put while paging
      const pages = pack(hi);
      const tall = Math.max(...pages.map((page) => page.reduce((sum, i) => sum + heights[i], gap * (page.length - 1))));
      const style = { minHeight: `${Math.ceil(tall)}px` };
      body.replaceChildren(pager(pages.map((page) => el('ul', { class: 'about-sources', style }, page.map((i) => lines[i]))), {
        label: 'species sources pages',
        start: Math.max(0, pages.findIndex((page) => page.includes(keep))),
      }));
    }
    // an arrow that had the focus was rebuilt: the same arrow again, else the other, else close
    if (focused && !body.contains(document.activeElement)) {
      const arrows = qsa('.pager-bar .btn', body).filter((b) => !b.disabled && b.getClientRects().length);
      const same = arrows.find((b) => b.getAttribute('aria-label') === focused.getAttribute('aria-label'));
      (same ?? arrows[0] ?? qs('.sheet-head .btn', dialog))?.focus({ preventScroll: true });
    }
  }

  layout();
  window.addEventListener('resize', later);
  document.addEventListener('ws:pixelgrid', later);
  document.fonts?.addEventListener?.('loadingdone', later);
}

/** The last credits row: "species list" and the button that opens the sources. */
function addSources(species) {
  const list = (Array.isArray(species?.sources) ? species.sources : [])
    .map((s) => (typeof s === 'string' ? plain(s) : ''))
    .filter(Boolean);
  const credits = document.getElementById('about-credits-list');
  if (!list.length || !credits) return;
  credits.append(
    el('dt', { class: 't2' }, 'species list'),
    el('dd', {}, button('species sources', {
      kind: 'secondary', onClick: (e) => openSources(list, e.currentTarget),
    })));
}

/* ---- how: the note about the "demo data" tag ---- */
function goToDemo() {
  pick('how');
  const note = document.getElementById('demo');
  if (!note || note.hidden) return;
  note.scrollIntoView({ block: 'center' });
  const t = qs('.tag', note);   // its tag bobs once, so the eye lands on it
  if (t) {
    t.classList.remove('is-new');
    void t.offsetWidth;
    t.classList.add('is-new');
  }
}

/** Back, forward and #demo: the open tab follows the address bar. */
function follow() {
  if (location.hash === '#demo') goToDemo();
  else pick(wanted());
}
window.addEventListener('hashchange', follow);
window.addEventListener('popstate', follow);

const species = await loadJSON('species.json');   // null with ?empty=1 or before it is published
try {
  addSources(species);
  const note = document.getElementById('demo');
  if (note && isDemo()) note.hidden = false;
} catch (err) {
  console.error(err);
}

if (location.hash === '#demo') goToDemo();
