/**
 * windowsill · pages/regulars.js  (regulars.html)
 * The visitors known by name, like a party roster: one tray of slots. Each slot is the
 * regular's cover photo as a pixel sprite, its name on a luggage tag in its own colour and its
 * visits as the stack count; a tap opens regular.html?id=<n>. Latest visit first.
 * The slots come from the kit (regularSlot): it names the species only where that is allowed (a
 * secret not found yet is never named) and gives a missing cover the right silhouette.
 * A long roster pages inside the tray (3 rows a page on phones, 2 from 900px); ?page=N keeps
 * the page in the address bar. No regulars yet (the real first day, ?empty=1): an empty state.
 * A file that is there but did not load (no connection, a server error): "this page did not load."
 * Under 700px a row holds two regulars, so their names show whole (the kit's named grid).
 * Plan: docs/pages/PLAN.md §5 · parts: docs/ui-kit.md
 */
import { mountChrome, loadJSON, speciesIndex, el, toDate, isRegular } from '../core.js';
import { trayFrame, slotPager, regularSlot, emptyState, button, panel } from '../ui.js';

mountChrome({ active: 'regulars' });

const main = document.getElementById('main');

/* ?page=N, 1-based. Read once; anything that is not a page number is dropped. */
const url = new URL(location.href);
const pageParam = url.searchParams.get('page');
const startPage = /^\d{1,4}$/.test(pageParam ?? '') && Number(pageParam) > 1 ? Number(pageParam) - 1 : 0;
if (pageParam !== null && !startPage) {
  url.searchParams.delete('page');
  history.replaceState(null, '', url);
}

/** Write the open page into the address bar (page 1 = no ?page, so a fresh page stays clean). */
function remember(page) {
  const now = new URL(location.href);
  if (page > 0) now.searchParams.set('page', String(page + 1));
  else now.searchParams.delete('page');
  history.replaceState(null, '', now);
}

/** Newest last visit first; no date goes to the end; ties: more visits first. */
function byLastVisit(a, b) {
  const t = (r) => toDate(r.last)?.getTime() ?? -Infinity;
  return (t(b) - t(a)) || ((Number(b.visits) || 0) - (Number(a.visits) || 0));
}

function render(people, idx, log) {
  const list = (Array.isArray(people?.individuals) ? people.individuals : []).filter(isRegular).sort(byLastVisit);
  if (!list.length) {
    if (startPage) remember(0);   // no pages to keep in the address bar
    // two short sentences already say what a regular is, so no head line here
    return trayFrame({}, emptyState('no regulars yet. a visitor gets a name once it can be told apart.', {
      picture: 'sleepy-bird',
      action: button('open the logbook', { href: 'logbook.html', kind: 'secondary' }),
    }));
  }
  // named: wider cells, so every name tag has room (the kit puts 2 a row under 700px)
  const roster = slotPager(list.map((r) => regularSlot(r, { idx, log })), {
    rows: () => (innerWidth >= 900 ? 2 : 3),
    named: true,
    label: 'regular pages',
    gridLabel: 'regulars',
    start: startPage,
    onChange: remember,
  });
  return trayFrame({ head: [el('p', {}, 'the visitors known by name.')] }, roster);
}

function showBroken() {
  main.append(panel({}, emptyState('this page did not load. try again soon.', {
    picture: 'sleepy-bird',
    action: button('try again', { kind: 'secondary', onClick: () => location.reload() }),
  })));
}

try {
  // strict, as the logbook: a file not published yet is null ("no regulars yet"), but one that did
  // not load rejects, so the roster never looks wiped. The strict species.json shares
  // speciesIndex()'s copy (loadJSON keeps one per file): no second request.
  const [people, idx, log] = await Promise.all([
    loadJSON('individuals.json', { strict: true }), speciesIndex(), loadJSON('log.json', { strict: true }),
    loadJSON('species.json', { strict: true }),
  ]);
  main.append(render(people, idx, log));   // built in one go, then added: never half a page
} catch (err) {
  console.error(err);
  showBroken();
}
