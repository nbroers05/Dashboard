'use strict';

// Episodes you still have to watch, passed on by the Episodes Left extension (v0.1.2+).
// Covers come from AniList (free, no key needed) and are kept for a month.
// Since 1.32.0: when the server bridge writes the Supabase row `_server.anime` (what comes out the next 7 days from the
// own anime app on the home server), the tile shows Today and Tomorrow from that row, with the LiveChart count next to
// it. Without the row (or older than 2 days) the tile is as before.
DASH.widget('w-episodes', (card, body, guard) => {
  const { h, store, img } = DASH;
  const KEY = 'episodes.data';
  const COVERS = 'anilist.covers.v3';   // v3: search again after the fix for curly apostrophes (0.46.4)
  const MONTH = 30 * 86400000;
  const DAY = 86400000;

  let current = null;
  let lastJson = null;
  let inflight = null;
  let retryTimer = null;

  const ANIME_ROW = '_server.anime';
  const ANIME_OLD = 2 * DAY;
  let anime = null;   // { at, items: [{ title, ep, at, cover, url }] }

  const usable = (row) => !!row && Array.isArray(row.items) && Date.now() - Date.parse(row.at) < ANIME_OLD;
  const safeUrl = (u) => (/^https:\/\//.test(u || '') ? u : null);

  function release(item, withDay) {
    const url = safeUrl(item.url);
    const a = h(url ? 'a' : 'div', 'ep-rel');
    if (url) { a.href = url; a.target = '_blank'; a.rel = 'noopener'; }
    const txt = h('span', 'ep-rel-txt');
    const t = Date.parse(item.at);
    txt.append(h('b', null, item.title), h('span', 'w-sub', `${item.ep != null ? `ep ${item.ep} · ` : ''}${withDay ? `${DASH.fmtDay(t)} ` : ''}${DASH.fmtTime(t)}`));
    a.append(img(safeUrl(item.cover), 'ep-rel-cover', ''), txt);
    return a;
  }

  function animeView(rows) {
    const today = DASH.startOfDay(Date.now()), tomorrow = DASH.addDays(today, 1), after = DASH.addDays(today, 2);
    const items = anime.items.filter((i) => i && i.title && Date.parse(i.at) >= today).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    const grid = h('div', 'ep-days');
    const column = (title, from, to) => {
      const c = h('div', 'ep-day');
      c.append(h('p', 'ep-head', title));
      const list = items.filter((i) => Date.parse(i.at) >= from && Date.parse(i.at) < to);
      list.slice(0, 3).forEach((i) => c.append(release(i)));
      if (list.length > 3) c.append(h('p', 'w-sub', `+${list.length - 3} more`));
      if (!list.length) c.append(h('p', 'w-sub', 'Nothing comes out'));
      return c;
    };
    const first = column('Today', today, tomorrow), second = column('Tomorrow', tomorrow, after);
    grid.append(first, second);
    // Nothing in either day: show what's next, so the tile still says something
    const next = items.find((i) => Date.parse(i.at) >= after);
    if (next && !items.some((i) => Date.parse(i.at) < after)) second.append(h('p', 'ep-head ep-next', 'Next up'), release(next, true));
    if (rows.length) {
      const c = h('div', 'ep-day');
      const total = rows.reduce((a, r) => a + r.left, 0);
      c.append(h('p', 'ep-head', `${total} ${total === 1 ? 'episode' : 'episodes'} to go`));
      rows.slice(0, 5).forEach((r) => {
        const line = h('p', 'ep-left');
        line.append(h('span', null, r.title), h('b', null, `+${r.left}`));
        c.append(line);
      });
      grid.append(c);
    }
    return grid;
  }

  function emptyState() {
    const box = h('div', 'w-empty');
    box.append(h('p', null, 'No episodes yet. They come from the Episodes Left extension in Firefox.'));
    const a = h('a', 'w-btn', 'Open LiveChart');
    a.href = 'https://www.livechart.me/users/library';
    a.target = '_blank';
    a.rel = 'noopener';
    box.append(a);
    body.replaceChildren(box);
  }

  // A found cover is kept for a month; "not found" only for a day, so it's tried again by itself
  const fresh = (c) => c && Date.now() - c.at < (c.img ? MONTH : DAY);

  // Without "Season 2", "3rd Season", "(2024)" etc. AniList often does find a title
  const simplify = (t) => t.replace(/\(\d{4}\)|\b(\d+(st|nd|rd|th)\s+season|season\s+\d+|part\s+\d+|cour\s+\d+)\b/gi, '').replace(/\s+/g, ' ').trim();

  // Note: with Media(search) one unknown title empties the WHOLE request (404).
  // Page(...){ media(...) } then only gives an empty list for that one title.
  // AniList doesn't find curly apostrophes ("JoJo’s"), straight ones it does: so we search for those with '.
  async function anilist(titles) {
    const term = (t) => JSON.stringify(t.replace(/[‘’]/g, "'"));
    const query = `{ ${titles.map((t, i) => `a${i}: Page(perPage: 1) { media(search: ${term(t)}, type: ANIME) { coverImage { large color } siteUrl } }`).join(' ')} }`;
    const res = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query }),
    });
    const json = await res.json().catch(() => ({}));
    // No data = really failed (e.g. too many requests): then remember nothing
    if (!res.ok || !json.data) throw new Error(`AniList ${res.status}`);
    return titles.map((t, i) => (json.data[`a${i}`] && json.data[`a${i}`].media[0]) || null);
  }

  // Fetch covers for all titles in one request (only what we don't have yet); never two requests at the same time
  function loadCovers(titles) {
    if (inflight) return inflight;
    inflight = (async () => {
      const cache = store.get(COVERS) || {};
      const missing = titles.filter((t) => !fresh(cache[t])).slice(0, 20);
      if (!missing.length) return cache;
      let found = await anilist(missing);
      // Not found: once more with a shorter title
      const retry = missing.filter((t, i) => !found[i] && simplify(t) !== t);
      if (retry.length) {
        const second = await anilist(retry.map(simplify)).catch(() => []);
        found = found.map((m, i) => m || second[retry.indexOf(missing[i])] || null);
      }
      missing.forEach((t, i) => {
        const m = found[i];
        cache[t] = { at: Date.now(), img: m && m.coverImage.large, color: m && m.coverImage.color, url: m && m.siteUrl };
      });
      store.set(COVERS, cache);
      return cache;
    })().finally(() => { inflight = null; });
    return inflight;
  }

  // Notification for a new episode: more are open than the last time you looked.
  // The first time is only remembered. ✕ (seen) or watching yourself moves the counter along.
  const SEEN = 'episodes.seen';
  function newEpisodeAlerts(all) {
    const now = Object.fromEntries(all.map((r) => [r.title, r.left]));
    let seen = store.get(SEEN);
    if (!seen) { store.set(SEEN, now); seen = now; }
    // Watched (fewer left): update right away, that's not a notification
    let changed = false;
    for (const [t, left] of Object.entries(now)) if (seen[t] != null && left < seen[t]) { seen[t] = left; changed = true; }
    if (changed) store.set(SEEN, seen);
    const fresh = all.filter((r) => r.left > (seen[r.title] ?? 0));
    DASH.alert('episodes', fresh.map((r) => {
      const extra = r.left - (seen[r.title] ?? 0);
      return {
        level: 'info',
        icon: '📺',
        text: extra === 1 ? `New episode: ${r.title}` : `${extra} new episodes: ${r.title}`,
        sub: `Episodes Left · ${r.left} still to watch`,
        onDismiss: () => { const s = store.get(SEEN) || {}; s[r.title] = r.left; store.set(SEEN, s); newEpisodeAlerts(current.rows); },
      };
    }));
  }

  function render(data, covers = store.get(COVERS) || {}) {
    current = data;
    if (usable(anime)) {
      const rows = data && data.rows ? data.rows.filter((r) => r.left > 0).sort((a, b) => b.left - a.left || a.title.localeCompare(b.title)) : [];
      if (data && data.rows) newEpisodeAlerts(data.rows);
      body.replaceChildren(animeView(rows));
      return;
    }
    if (!data || !data.rows) return emptyState();
    const rows = data.rows.filter((r) => r.left > 0).sort((a, b) => b.left - a.left || a.title.localeCompare(b.title));
    if (!rows.length) {
      const box = h('div', 'w-empty');
      box.append(h('div', 'w-big', '✓'), h('p', null, 'All caught up.'));
      body.replaceChildren(box);
      return;
    }
    newEpisodeAlerts(data.rows);
    const total = rows.reduce((a, r) => a + r.left, 0);
    const head = h('div', 'w-big', String(total));
    head.append(h('small', null, total === 1 ? 'episode to go' : 'episodes to go'));

    const strip = h('div', 'ep-covers');
    for (const r of rows) {
      const c = covers[r.title] || {};
      const a = h('a', 'ep-cover');
      a.href = r.url || c.url || '#';
      a.target = '_blank';
      a.rel = 'noopener';
      a.title = `${r.title}: ${r.left} left`;
      a.append(img(c.img, '', r.title, c.color), h('span', 'ep-badge', `+${r.left}`), h('span', 'ep-name', r.title));
      strip.append(a);
    }
    body.replaceChildren(head, strip);

    const missing = rows.some((r) => !fresh(covers[r.title]));
    if (missing) {
      loadCovers(rows.map((r) => r.title))
        .then((cv) => { if (current === data) render(data, cv); })
        // Failed (e.g. AniList busy)? Try again in 2 minutes
        .catch(() => { clearTimeout(retryTimer); retryTimer = setTimeout(() => current && render(current), 120000); });
    }
  }

  window.addEventListener('message', guard((e) => {
    if (e.source !== window || !e.data || e.data.source !== 'episodes-left') return;
    const data = { rows: e.data.rows, updatedAt: e.data.updatedAt };
    // The extension often sends the same list several times: only redraw when something changed
    const json = JSON.stringify(data.rows);
    if (json === lastJson) return;
    lastJson = json;
    store.set(KEY, data);
    render(data);
  }));

  const loadAnime = guard(async () => {
    const S = window.DASH_SB;
    if (!S || !S.linked()) return;
    const had = usable(anime);
    try { anime = await S.flag(ANIME_ROW); } catch (e) { S.fail(e); }   // keep what was there
    if (usable(anime) || had) render(current);
  });

  if (DASH.DEMO) {
    const at = (day, hour) => { const d = new Date(DASH.addDays(DASH.startOfDay(Date.now()), day)); d.setHours(hour, 30); return d.toISOString(); };
    anime = {
      at: new Date().toISOString(),
      items: [
        { title: 'Frieren: Beyond Journey\'s End Season 2', ep: 5, at: at(0, 17) },
        { title: 'Dandadan', ep: 8, at: at(0, 19) },
        { title: 'The Apothecary Diaries', ep: 3, at: at(1, 18) },
      ],
    };
    return render({
      updatedAt: new Date().toISOString(),
      rows: [
        { title: 'Frieren: Beyond Journey\'s End Season 2', left: 4 },
        { title: 'Dandadan', left: 3 },
        { title: 'The Apothecary Diaries', left: 2 },
        { title: 'Spy x Family', left: 1 },
        { title: 'Kaiju No. 8', left: 1 },
      ],
    });
  }

  render(store.get(KEY));
  window.addEventListener('dash:sb-linked', loadAnime);
  loadAnime();
  DASH.every(5 * 60000, loadAnime);
  window.postMessage({ type: 'episodes-left:request' }, location.origin);
});
