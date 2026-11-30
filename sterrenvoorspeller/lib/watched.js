// Welke films heb je gezien? Uit /<jij>/films/by/date/ (gezien, nieuwste eerst), bewaard als
// { t, full, slugs }. De eerste keer alle pagina's; daarna alleen de nieuwste pagina's tot een
// film die al bekend is. Eens per week alles opnieuw (dan vallen ontlogde films er ook uit).
// Gezien = uit de watchlist-ranglijst (popup, Sterren-venster en dashboard).
(function (root) {
  const S = root.LBV_SEL;
  const KEY = 'watched';
  const CHECK = 2 * 60 * 1000, FULL = 7 * 864e5;
  const pageUrl = p => `https://letterboxd.com/${S.watchlistUser}/films/by/date/page/${p}/`;
  let running = null;

  async function page(p) {
    const r = await fetch(pageUrl(p), { credentials: 'include' });
    if (!r.ok) throw new Error('films ' + r.status);
    const doc = new DOMParser().parseFromString(await r.text(), 'text/html');
    return [...doc.querySelectorAll(S.watchlistItems)].map(e => e.getAttribute('data-item-slug'));
  }

  async function update() {
    const hit = (await browser.storage.local.get(KEY))[KEY];
    const now = Date.now();
    if (hit && now - hit.t < CHECK) return hit;
    let slugs;
    if (!hit || now - (hit.full || 0) > FULL) {
      slugs = [];
      for (let p = 1; p <= 100; p++) { const s = await page(p); if (!s.length) break; slugs.push(...s); }
      const res = { t: now, full: now, slugs: [...new Set(slugs)] };
      await browser.storage.local.set({ [KEY]: res });
      return res;
    }
    const known = new Set(hit.slugs), fresh = [];
    for (let p = 1; p <= 20; p++) {
      const s = await page(p);
      fresh.push(...s.filter(x => !known.has(x)));
      if (!s.length || s.some(x => known.has(x))) break;
    }
    const res = { t: now, full: hit.full, slugs: fresh.length ? [...new Set([...fresh, ...hit.slugs])] : hit.slugs };
    await browser.storage.local.set({ [KEY]: res });
    return res;
  }

  // Set met slugs; null als er (nog) niets bekend is.
  root.LBVwatchedStored = async () => {
    try { const h = (await browser.storage.local.get(KEY))[KEY]; return h ? new Set(h.slugs) : null; } catch (e) { return null; }
  };
  // Bijwerken (hooguit eens per 2 minuten echt ophalen); geeft de Set terug, null bij een fout.
  // Alleen in de extensie zelf en op letterboxd.com; de kopie op het dashboard krijgt de lijst via de bridge.
  const canFetch = /-extension:$/.test(location.protocol) || location.hostname === 'letterboxd.com';
  root.LBVwatchedUpdate = () => !canFetch ? Promise.resolve(null) : (running = running || update()
    .then(h => new Set(h.slugs), () => null)
    .finally(() => { running = null; }));
})(globalThis);
