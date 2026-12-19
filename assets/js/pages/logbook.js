/**
 * windowsill · logbook (logbook.html)
 * Every bird and critter expected at the window in a season, spotted or not yet, plus the
 * secrets (SPEC 8.8, docs/pages/PLAN.md section 3). Built from kit parts only (ui.js):
 *   badges on the sky   the picked season, one per rarity tier, "found a secret"
 *   folder              [birds | critters | secrets], one tray:
 *     tray head         season switch, meter "9 / 31 spotted", all | spotted | not yet
 *     slots             one per species, in pages of whole rows (slotPager)
 * Data: log.json + species.json, loaded strictly: a missing file means "nothing yet", a broken
 * one (cut short, a server error, no connection) shows "did not load" with a try again button.
 * The view is kept in the address bar (only values that differ from the default):
 * ?tab= ?season= ?show= ?page=
 */
import {
  mountChrome, loadJSON, speciesIndex, el, seasonOf, kcDateKey, toDate, abundanceToTier, abundanceIn,
  calm, currentSeasonKey, spottedIn, fmtNum, SEASONS,
} from '../core.js';
import {
  badge, badgeRow, tabs, seasonSwitch, meter, toggleGroup, slotPager, slot, infoCard, emptyState,
  panel, button,
} from '../ui.js';

mountChrome({ active: 'logbook' });

const main = document.getElementById('main');
const titleRow = main.querySelector('.title-row');

/* ---------------------------------------------------------------------------
   The address bar: read once, every value checked against a short list
   --------------------------------------------------------------------------- */
const TABS = ['birds', 'critters', 'secrets'];
const SHOWS = ['all', 'spotted', 'not-yet'];
const params = new URLSearchParams(location.search);
const asked = (name, list) => (list.includes(params.get(name)) ? params.get(name) : null);
const askedPage = () => {
  const n = Math.floor(Number(params.get('page')));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, 999) : 1;   // 1-based; the pager clamps the top
};

/* ---------------------------------------------------------------------------
   The tally (home's "this winter" meter is the same count, core's seasonTally()):
     expected  listed, not an unknown-* fallback, not 'absent' that season
     spotted   core's spottedIn(): the current season (log.season.key), its last sighting
               is in it; another season, seen in that season some year (by_season > 0)
   A secret seen in a season (a listed species seen where it is 'absent', or a secret
   candidate once found) joins that season's list as a secret (the first one shown wears
   the tray's one "secret!" tag, any other is marked: spottedSlot) and stays out of the meter.
   --------------------------------------------------------------------------- */
const GENERIC = new Set(['unknown-bird', 'unknown-critter']);
const RANK = { common: 0, uncommon: 1, rare: 2, legendary: 3, secret: 4 };


const isGeneric = (sp) => !!sp?.generic || GENERIC.has(sp?.id);
const seenOf = (entry) => Math.max(0, Math.floor(Number(entry?.seen) || 0));
const words = (v) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);   // text from the data, or nothing
const entryHref = (id) => `entry.html?id=${encodeURIComponent(id)}`;

/** A text cut after every ". ", "! " or "? ", each sentence keeping its mark:
 *  'Shy. Look low!' -> ['Shy.', 'Look low!']. No lookbehind: Safari before 16.4 can't read
 *  one, and a regex it can't read stops this whole page before it draws. */
const sentencesOf = (text) => {
  const bits = text.split(/([.!?])\s+/);   // [sentence, mark, sentence, mark, ..., last sentence]
  const out = [];
  for (let i = 0; i < bits.length; i += 2) out.push(bits[i] + (bits[i + 1] ?? ''));
  return out;
};

function render(log, idx, speciesFile) {
  const logSpecies = log?.species && typeof log.species === 'object' && !Array.isArray(log.species) ? log.species : {};
  const entryOf = (id) => {
    const e = Object.hasOwn(logSpecies, id) ? logSpecies[id] : null;
    return e && typeof e === 'object' ? e : null;
  };
  const curKey = currentSeasonKey(log);
  const curSeason = seasonOf(curKey);
  const dataDay = kcDateKey(log?.generated);   // "new" = first seen on the data's day ('' without a date)
  const seenIn = (entry, season) => spottedIn(entry, season, curKey);
  const shapeOf = (sp) => sp?.shape || (sp?.group === 'bird' ? 'songbird' : 'critter');

  /* secrets: secret_candidates (the server adds a confirmed off-list visitor there too) and
     listed species once seen where they are 'absent' (log secret: true). An unfound
     candidate is never named anywhere: it is a "?" slot with its hint only. A candidate may
     come without an id, name or sci (so the published file doesn't give the secret away):
     it is still one "?" slot, and only its `why` is used. A list item with none of id, name,
     why, group or shape (null, a bare string) is not a candidate. */
  const candidates = idx.secrets.filter((c) => c && typeof c === 'object' && !Array.isArray(c)
    && ['id', 'name', 'why', 'group', 'shape'].some((k) => words(c[k])));
  const unfound = candidates.filter((c) => !c.id || !entryOf(c.id));
  function foundSecrets() {
    const out = [];
    for (const id of Object.keys(logSpecies)) {
      const entry = entryOf(id);
      if (!entry) continue;
      const sp = idx.byId.get(id);
      if (isGeneric(sp ?? { id })) continue;
      const listed = !!sp && !sp.secret_candidate;
      if (!listed || entry.secret === true) out.push({ id, sp: sp ?? idx.get(id), entry });
    }
    return out.sort((a, b) => seenOf(b.entry) - seenOf(a.entry)
      || String(b.entry.last ?? '').localeCompare(String(a.entry.last ?? '')));
  }
  const found = foundSecrets();

  /* No text here may say an unfound candidate's name, scientific name, id or another name
     for it (species.json `aliases`: "Common Redpoll", an older sci name): not its own hint,
     another candidate's hint or a species tip. Compared as letters only, so "Clark's
     Nutcracker" matches "clarks-nutcracker". */
  const letters = (s) => String(s ?? '').toLowerCase().replace(/[^a-z]+/g, '');
  const unfoundIds = new Set(unfound.map((c) => c.id).filter(Boolean));
  const aliases = speciesFile?.aliases && typeof speciesFile.aliases === 'object' && !Array.isArray(speciesFile.aliases)
    ? Object.entries(speciesFile.aliases).filter(([, id]) => unfoundIds.has(id)).map(([alias]) => alias) : [];
  const unfoundNames = [...unfound.flatMap((c) => [c.name, c.sci, c.id]), ...aliases]
    .map(letters).filter((n) => n.length > 2);
  const namesASecret = (text) => unfoundNames.some((n) => letters(text).includes(n));

  /** A hint or tip as the page may say it: calm (lowercase, "!" as "."), with every sentence
   *  that names an unfound secret or a place finer than kansas city left out; '' if nothing
   *  is left. */
  const sayable = (text) => {
    const kept = sentencesOf(words(text) ?? '')
      .filter((s) => letters(s) && !namesASecret(s)).join(' ');
    return kept && !namesASecret(kept) ? calm(kept) : '';
  };
  /** The hint on a "?" slot: what may be said of the candidate's `why`, else a plain line. */
  const hintOf = (c) => sayable(c.why) || 'a secret, not found yet.';

  /** One row per species on a tab ('birds' | 'critters') in a season, in logbook order:
   *  spotted (most seen first), then not yet (feeder species first, then common to
   *  legendary, then species.json order). */
  function seasonRows(tab, season) {
    const inTab = (sp) => (sp?.group === 'bird') === (tab === 'birds');
    const rows = [];
    idx.species.forEach((sp, order) => {
      if (!sp?.id || isGeneric(sp) || !inTab(sp)) return;
      const entry = entryOf(sp.id);
      const ab = abundanceIn(sp, season);
      const spotted = seenIn(entry, season);
      if (ab === 'absent' && !spotted) return;
      rows.push({ id: sp.id, sp, entry, spotted, off: ab === 'absent', tier: abundanceToTier(ab), order });
    });
    // a secret candidate found in this season joins too (after the listed species seen as often)
    for (const f of found) {
      if (f.sp?.secret_candidate && inTab(f.sp) && seenIn(f.entry, season)) {
        rows.push({ ...f, spotted: true, off: true, tier: 'secret', order: idx.species.length });
      }
    }
    return rows.sort((a, b) => (b.spotted - a.spotted)
      || (a.spotted ? seenOf(b.entry) - seenOf(a.entry)
        : ((b.sp.feeder === true) - (a.sp.feeder === true)) || (RANK[a.tier] - RANK[b.tier]))
      || (a.order - b.order));
  }

  const tally = (rows) => {
    const counted = rows.filter((r) => !r.off);
    return [counted.filter((r) => r.spotted).length, counted.length];
  };

  /* ---------- slots ---------- */
  /** A spotted species. In a season tray every secret is marked: the first one wears the
   *  tray's one "secret!" tag (tag); any other one (mark) says "secret" in its spoken label
   *  and passes the secret tier, which the kit can show on the slot's corner. */
  function spottedSlot({ id, sp, entry, tier }, { tag = false, mark = false } = {}) {
    const name = idx.label(id);
    const best = entry.best && typeof entry.best === 'object' ? entry.best : {};
    const shape = shapeOf(sp);
    const href = entryHref(id);
    const isNew = !!dataDay && kcDateKey(entry.first) === dataDay;
    const seen = Math.max(1, seenOf(entry));   // spotted means once at least, whatever the count says
    const label = mark && !tag
      ? [name, 'secret', isNew && 'new', `seen ${fmtNum(seen)} time${seen === 1 ? '' : 's'}`].filter(Boolean).join(', ')
      : undefined;   // else the kit's own label
    return slot({
      name, thumb: words(best.thumb) ?? words(best.photo) ?? null, seen: true, shape, count: seen, isNew,
      tag: tag ? 'secret!' : undefined, tier: tag || mark ? 'secret' : undefined, label, href,
      tip: () => infoCard({
        name, sci: words(sp?.sci), tier, seen, last: toDate(entry.last) ? entry.last : undefined,
        photo: words(best.photo) ?? words(best.thumb) ?? null, shape, href,
      }),
    });
  }

  function notYetSlot({ id, sp, entry, tier }, season) {
    const name = idx.label(id);
    const shape = shapeOf(sp);
    const hint = sayable(sp.tip);
    return slot({
      name, shape,
      tip: () => infoCard({
        name, sci: words(sp.sci), tier,
        meta: season === curSeason ? `not spotted this ${season}` : `not spotted in ${season} yet`,
        hint: hint || undefined, shape, href: entry ? entryHref(id) : undefined,
      }),
    });
  }

  const mysterySlot = (c) => {
    const hint = hintOf(c);
    return slot({ mystery: true, tip: () => infoCard({ hint }) });
  };

  /* ---------- which tabs: a section with nothing in it at all is left out ---------- */
  const hasGroup = (tab) => idx.species.some((sp) => sp?.id && !isGeneric(sp) && (sp.group === 'bird') === (tab === 'birds'));
  const tabKeys = TABS.filter((t) => (t === 'secrets' ? candidates.length > 0 || found.length > 0 : t === 'birds' || hasGroup(t)));

  /* ---------- state (read once from the address bar) ---------- */
  const state = {
    tab: tabKeys.includes(asked('tab', TABS)) ? asked('tab', TABS) : tabKeys[0],
    season: asked('season', SEASONS) ?? curSeason,
    show: asked('show', SHOWS) ?? 'all',
    page: askedPage(),
  };

  /** Write the view into the address bar: only values that differ from the default (so a
   *  fresh page has a clean URL); ?demo / ?empty / ?qa stay; anything else is dropped. */
  function remember() {
    const url = new URL(location.href);
    for (const k of [...url.searchParams.keys()]) if (!['demo', 'empty', 'qa'].includes(k)) url.searchParams.delete(k);
    if (state.tab !== tabKeys[0]) url.searchParams.set('tab', state.tab);
    if (state.season !== curSeason) url.searchParams.set('season', state.season);
    if (state.show !== 'all') url.searchParams.set('show', state.show);
    if (state.page > 1) url.searchParams.set('page', String(state.page));
    if (url.href !== location.href) history.replaceState(history.state, '', url);
  }

  /* ---------- badges, on the sky above the folder (never in a tray) ----------
     One rule for all six (PLAN §3, as the style guide's "all commons 7 / 12"): a badge is
     blacked out until its first species is spotted in the season, then lit, with "7 / 12"
     under it saying how far along it is. "found a secret" lights with the season's first
     secret. The secrets tab has no season switch, so above it they are this season's. */
  let badges = null;
  const badgeSeason = () => (state.tab === 'secrets' ? curSeason : state.season);
  function drawBadges() {
    const season = badgeSeason();
    const rows = [...seasonRows('birds', season), ...seasonRows('critters', season)];
    const list = [];
    const add = (icon, label, [got, of]) => {
      if (of > 0) list.push(badge({ icon, label, progress: [got, of], locked: got === 0 }));
    };
    add(season, season, tally(rows));
    for (const [tier, label] of [['common', 'all commons'], ['uncommon', 'all uncommons'], ['rare', 'all rares'], ['legendary', 'all legendaries']]) {
      add(tier, label, tally(rows.filter((r) => !r.off && r.tier === tier)));
    }
    // a secret seen this season: a secret row above, or a visitor the species list doesn't know
    const secretsNow = rows.filter((r) => r.off && r.spotted).length
      + found.filter((f) => f.sp?.missing && seenIn(f.entry, season)).length;
    add('secret', 'found a secret', [Math.min(secretsNow, 1), 1]);
    const next = badgeRow(list, { label: `${season} badges` });
    if (badges) badges.replaceWith(next);
    badges = next;
    return next;
  }

  /* ---------- the folder: tabs on one frame, a tray inside ---------- */
  const head = el('div', { class: 'tray-head' });
  const meterBox = el('div');
  const slotsBox = el('div');
  const switcher = seasonSwitch({
    selected: state.season,
    label: 'season',
    onChange: (s) => {
      state.season = s;
      state.page = 1;
      safely(() => { drawBadges(); drawTray(); });
    },
  });
  const filter = toggleGroup([
    { key: 'all', label: 'all' }, { key: 'spotted', label: 'spotted' }, { key: 'not-yet', label: 'not yet' },
  ], {
    selected: state.show,
    label: 'show',
    onChange: (k) => {
      state.show = k;
      state.page = 1;
      safely(drawTray);
    },
  });

  function drawHead() {
    head.replaceChildren(...(state.tab === 'secrets' ? [meterBox] : [switcher, meterBox, filter]));
  }

  /* The meter: the kit picks its segments (12 on a phone, so the bar and "21 / 81 spotted"
     share a line; 30 from 700px) and redraws itself when the art pixel changes. */
  let gauge = null;   // [got, of, label] or null
  function drawMeter() {
    meterBox.hidden = !gauge;
    if (!gauge) {
      meterBox.replaceChildren();
      return;
    }
    const [got, of, label] = gauge;
    meterBox.replaceChildren(meter(got, of, { label }));
  }

  /** The meter and the slots for the open tab, season and filter. */
  function drawTray() {
    let cells;
    let gridLabel;
    gauge = null;
    if (state.tab === 'secrets') {
      // the meter counts what the tray holds: every secret found, then a "?" for each candidate
      // not found yet. No hanging "secret!" tags here: the whole tab is secrets, and a tag
      // under every found one would make a row of tags.
      const all = found.length + unfound.length;
      if (all) gauge = [found.length, all, 'found'];
      cells = [
        ...found.map((f) => spottedSlot({ ...f, tier: 'secret' })),
        ...unfound.map(mysterySlot),
      ];
      gridLabel = 'secrets';
    } else {
      const rows = seasonRows(state.tab, state.season);
      const [got, of] = tally(rows);
      if (of > 0) gauge = [got, of, 'spotted'];
      // one tag per tray (SPEC 8.5 #5): "secret!" hangs off the first secret only; another
      // secret in the same season is marked too (spottedSlot) and says "secret" on its card
      let tagged = false;
      cells = rows
        .filter((r) => state.show === 'all' || (state.show === 'spotted') === r.spotted)
        .map((r) => {
          if (!r.spotted) return notYetSlot(r, state.season);
          const tag = r.off && !tagged;
          if (tag) tagged = true;
          return spottedSlot({ ...r, tier: r.off ? 'secret' : r.tier }, { tag, mark: r.off });
        });
      gridLabel = `${state.season} ${state.tab}`;
    }
    drawMeter();
    if (!cells.length) {
      state.page = 1;
      slotsBox.replaceChildren(emptyState('nothing here yet.', { picture: 'sleepy-bird' }));
      remember();
      return;
    }
    slotsBox.replaceChildren(slotPager(cells, {
      // phone: 4 rows a page (16 slots at 390px); from 900px: 2 rows (22 slots at 1280px)
      rows: () => (window.innerWidth >= 900 ? 2 : 4),
      label: 'logbook pages',
      gridLabel,
      start: state.page - 1,
      onChange: (i) => {
        state.page = i + 1;
        remember();
      },
    }));
    remember();
  }

  const folder = tabs(tabKeys.map((key) => ({ key, label: key })), {
    selected: state.tab,
    label: 'logbook sections',
    onChange: (key) => {
      const shown = badgeSeason();
      state.tab = key;
      state.page = 1;
      safely(() => {
        if (badgeSeason() !== shown) drawBadges();
        drawHead();
        drawTray();
      });
    },
  });
  folder.querySelector('[role="tabpanel"]').append(el('div', { class: 'tray' }, head, slotsBox));

  drawHead();
  drawTray();
  titleRow.after(drawBadges(), folder);
}

/* ---------------------------------------------------------------------------
   Load, render once, never break
   --------------------------------------------------------------------------- */
function clearPage() {
  while (titleRow.nextElementSibling) titleRow.nextElementSibling.remove();
}

function showBroken() {
  clearPage();
  titleRow.after(panel({}, emptyState('this page did not load. try again soon.', {
    picture: 'sleepy-bird',
    action: button('try again', { kind: 'secondary', onClick: () => location.reload() }),
  })));
}

/** Run a redraw; if it throws, say so instead of leaving half a page. */
function safely(fn) {
  try {
    fn();
  } catch (err) {
    console.error(err);
    showBroken();
  }
}

try {
  // strict: a file that is not there yet is null (no log.json: everything is "not yet"; no
  // species.json: the empty logbook), but a broken one rejects, so the page says "did not
  // load" instead of looking wiped. loadJSON keeps one copy per file, so speciesIndex()
  // reads the same species.json (no second request).
  const [log, speciesFile, idx] = await Promise.all([
    loadJSON('log.json', { strict: true }),
    loadJSON('species.json', { strict: true }),
    speciesIndex(),
  ]);
  clearPage();
  if (!idx?.species?.length) {
    // nothing published yet (or ?empty=1): no badges, no folder
    titleRow.after(panel({}, emptyState('the logbook is empty for now.', { picture: 'sleepy-bird' })));
  } else {
    render(log, idx, speciesFile);
  }
} catch (err) {
  console.error(err);
  showBroken();
}
