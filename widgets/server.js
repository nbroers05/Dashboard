'use strict';

// Server (since 1.30.0): the home server, as the server bridge writes it into the Supabase row `_server.status`
// every few minutes. Tall only, one more part of the rotating tile (desk.js). No row, no tile: it never shows a
// login screen or an error. Problems also go to notifications (DASH.alert), in every layout.
// The server is quiet when the row is older than an hour (the bridge writes at least every 15 minutes).
// The item fields in the row are Dutch words (soort, titel, tekst), the night check too (goed, meldingen, niveau).
DASH.widget('w-server', (card, body, guard) => {
  const { h, fmtTime, fmtDay } = DASH;
  const ROW = '_server.status';
  const STALE = 60 * 60000;   // the bridge writes at least every 15 minutes
  let data = null;
  let reached = true;   // could the last round fetch the row at all? If not, nobody knows whether the server is quiet

  const when = (at) => {
    const t = Date.parse(at);
    return Number.isNaN(t) ? '' : `${fmtDay(t)} ${fmtTime(t)}`;
  };
  const size = (b) => (b >= 1e12 ? `${DASH.dec(b / 1e12)} TB` : `${Math.round(b / 1e9)} GB`);
  const stale = () => !(Date.now() - Date.parse(data.at) < STALE);
  const quietFor = () => {
    const min = Math.round((Date.now() - Date.parse(data.at)) / 60000);
    if (!(min >= 60)) return '';
    const hr = Math.round(min / 60);
    return hr < 48 ? `${hr} ${hr === 1 ? 'hour' : 'hours'}` : `${Math.round(hr / 24)} days`;
  };
  // Tips and new series that other server programs put in the row (events of soort tip/series)
  const tips = () => (data.events || []).filter((e) => e && (e.soort === 'tip' || e.soort === 'series') && e.titel);
  const problems = () => (data.events || []).filter((e) => e && e.soort === 'problem');

  function column(title) {
    const c = h('div', 'srv-col');
    c.append(h('p', 'srv-head', title));
    return c;
  }
  function line(main, sub, cls) {
    const row = h('p', `srv-line ${cls || ''}`.trim());
    row.append(h('b', null, main));
    if (sub) row.append(h('span', 'w-sub', sub));
    return row;
  }

  function newColumn() {
    const c = column('New on the server');
    const extra = tips().slice(0, 2);
    const items = (data.new || []).slice(0, 5 - extra.length);
    if (!data.new) c.append(h('p', 'w-sub', 'Not known right now'));
    else if (!items.length) c.append(h('p', 'w-sub', 'Nothing new yet'));
    items.forEach((i) => c.append(line(i.titel, i.tekst)));
    extra.forEach((e) => c.append(line(e.titel, e.tekst || (e.soort === 'series' ? 'new series' : 'tip'), 'srv-tip')));
    return c;
  }

  function nowColumn() {
    const c = column(stale() ? 'Last known' : 'Right now');
    const box = data.containers;
    if (box) {
      const down = box.stopped || [];
      c.append(down.length ? line(`Stopped: ${down.join(', ')}`, null, 'srv-bad') : line('Everything is running', `${box.total} apps`, 'srv-good'));
    }
    (data.disks || []).forEach((d) => {
      if (!d.total) return;
      const used = Math.min(100, Math.round(100 * (1 - d.free / d.total)));
      const bar = h('span', 'srv-bar');
      const fill = h('i');
      fill.style.width = `${used}%`;
      bar.append(fill);
      const row = line(`${size(d.free)} free`, d.name);
      row.append(bar);
      c.append(row);
    });
    // What the TV stack (Radarr, Sonarr) is fetching right now
    const dl = data.downloads || [];
    dl.slice(0, 3).forEach((d) => c.append(line(d.titel, `downloading ${d.procent}%`)));
    if (dl.length > 3) c.append(h('p', 'w-sub', `+${dl.length - 3} more downloading`));
    else if (data.downloads && !dl.length && !stale()) c.append(h('p', 'w-sub', 'Nothing downloading'));
    return c;
  }

  function checkColumn() {
    const c = column('Last night\'s check');
    const check = data.check;
    if (!check) {
      c.append(h('p', 'w-sub', 'No check yet'));
      return c;
    }
    const bad = (check.meldingen || []).filter((m) => m.niveau !== 'info');
    c.append(line(check.goed ? 'All good' : `${bad.length || 'Some'} ${bad.length === 1 ? 'thing' : 'things'} to look at`, when(check.tijd), check.goed ? 'srv-good' : 'srv-bad'));
    bad.slice(0, 3).forEach((m) => c.append(h('p', `srv-msg ${m.niveau === 'fout' ? 'srv-bad' : ''}`.trim(), m.tekst)));
    if (bad.length > 3) c.append(h('p', 'w-sub', `+${bad.length - 3} more`));
    return c;
  }

  // Only the portrait screen has a place for it (the rotating tile)
  function place() {
    const tall = !!card.closest('.dashboard.tall');
    const show = !!data && tall;
    if (card.hidden === !show) return;
    card.hidden = !show;
    window.dispatchEvent(new CustomEvent('dash:server'));
  }

  function alerts() {
    if (!data) return DASH.alert('server', null);
    const list = stale()
      ? (reached ? [{ level: 'warn', icon: '🖥️', text: 'The server stopped reporting', sub: `Last news ${when(data.at)}` }] : null)
      : problems().map((e) => ({ level: 'warn', icon: '🖥️', text: e.titel, sub: e.tekst }));
    DASH.alert('server', list);
  }

  function render() {
    alerts();
    if (data) {
      const grid = h('div', 'srv-grid');
      grid.append(newColumn(), nowColumn(), checkColumn());
      const parts = [grid];
      if (stale()) {
        const text = reached ? `The server has been quiet for ${quietFor() || 'a while'}` : 'Can\'t check on the server right now';
        const note = h('p', 'srv-quiet');
        note.append(h('b', null, text), h('span', null, `What you see is from ${when(data.at) || 'an unknown time'}.`));
        grid.classList.add('srv-old');
        parts.unshift(note);
      }
      body.replaceChildren(...parts);
    }
    place();
  }

  function demo() {
    const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
    const quiet = new URLSearchParams(location.search).get('server') === 'quiet';   // demo: how a silent server looks
    return {
      at: ago(quiet ? 200 : 3), ok: false,
      containers: { total: 9, stopped: [] },
      disks: [{ name: 'Media', free: 2.6e12, total: 4e12 }, { name: 'System', free: 41e9, total: 64e9 }],
      check: { tijd: ago(540), goed: false, meldingen: [{ niveau: 'waarschuwing', tekst: 'Container sonarr is 2 keer herstart sinds de vorige controle.' }] },
      new: [
        { soort: 'episode', titel: 'Frieren', tekst: 'S02E03 · A made-up title', at: ago(40) },
        { soort: 'film', titel: 'Perfect Blue', tekst: '1997', at: ago(300) },
        { soort: 'episode', titel: 'Dandadan', tekst: 'S02E07', at: ago(1500) },
        { soort: 'film', titel: 'Heat', tekst: '1995', at: ago(1700) },
      ],
      downloads: [{ titel: 'Ran', procent: 45 }],
      events: [{ id: 'tip-demo', soort: 'tip', titel: 'Tonight: Ran', tekst: 'on your watchlist', at: ago(30) }, { id: 'problem-demo', soort: 'problem', titel: 'Night check', tekst: 'Container sonarr is 2 keer herstart sinds de vorige controle.', at: ago(540) }],
    };
  }

  const load = guard(async () => {
    if (DASH.DEMO) data = demo();
    else {
      const S = window.DASH_SB;
      if (S && S.linked()) {
        try {
          const row = await S.flag(ROW);
          data = row && row.at ? row : null;
          reached = true;
        } catch (e) { reached = false; S.fail(e); }   // keep what was there; alerts() still notices when it gets old
      } else data = null;
    }
    render();
  });

  window.addEventListener('dash:layout', guard(place));
  window.addEventListener('dash:sb-linked', load);
  load();
  DASH.every(5 * 60000, load);
});
