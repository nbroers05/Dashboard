'use strict';

// Shop (since 1.17.0): Noah's Vinted shop, which Claude runs. Replaces the separate Vinted Shop app on the PC.
// A page of its own: the Shop tab in the dock/rail, the bag icon in the top bar, or address #shop.
// Data:
//   on the PC   the helper (helper/shop.py, 127.0.0.1:8765): /shop/state and POST /shop/<action>, instant.
//   elsewhere   Supabase row `_vinted.state` (pushed by the helper every 2 min); actions go as rows `_vinted.cmd.<id>`
//               that the helper picks up within ~20 s (same as the Vinted phone app). Runs started this way are
//               remote runs: no purchases.
// ?demo shows a made-up shop and sends nothing.
// Also: a red badge on Shop with the open to-dos, and "N Vinted parcels to ship" in the day line (DASH_SHOP.dayline()).
window.DASH_SHOP = (() => {
  const { h, store } = DASH;
  const HELPER = 'http://127.0.0.1:8765';
  const bar = document.getElementById('topbar');
  const btn = bar && bar.querySelector('.tb-shop');
  if (!btn) return null;

  let S = null, source = null, lastJson = '', drawn = {}, filter = store.get('shop.filter') || 'listed', busy = false;

  // ---------- Page ----------
  const page = h('section', 'feeds-page shop-page');
  page.id = 'shop';
  page.setAttribute('aria-label', 'Shop');
  page.hidden = true;
  const grid = h('div', 'sh-grid');
  page.append(grid);
  document.body.append(page);
  const place = () => { page.style.top = `${Math.round(bar.getBoundingClientRect().bottom + 12)}px`; };
  for (const ev of ['resize', 'dash:layout', 'load']) window.addEventListener(ev, () => { if (!page.hidden) place(); });
  new ResizeObserver(() => { if (!page.hidden) place(); }).observe(bar);

  // Cards: [id, eyebrow, Huisstijl window name, Japanese word]
  function card(id, title, exe, kanji) {
    const c = h('section', 'card tile sh-card');
    c.id = id;
    c.style.setProperty('--c', '#09b1ba');
    const eb = h('p', 'eyebrow', title);
    const body = h('div', 'w-body sh-body');
    c.append(eb, body);
    Object.assign(c.dataset, { nhExe: exe, nhName: exe.replace(/\.exe$/, ''), nhKanji: kanji });
    Object.assign(eb.dataset, { nhExe: exe, nhName: exe.replace(/\.exe$/, ''), nhKanji: kanji });
    grid.append(c);
    return body;
  }
  const C = {
    status: card('sh-status', 'Shop', 'shop.exe', '店'),
    todo: card('sh-todo', 'To-do', 'your_todo.txt', '用事'),
    activity: card('sh-activity', 'Activity', 'activity.log', '記録'),
    money: card('sh-money', 'Money', 'money.xls', 'お金'),
    items: card('sh-items', 'Items', 'inventory.db', '在庫'),
    // Control (billing, phone sync, price changes, notes) lives in Settings › Shop since 1.17.1
    control: h('div', 'sh-body sh-settings'),
  };
  // Painted: a slim status bar, then what you have to do next to the activity, the long list of items last
  if (DASH_LOOK.on) grid.append(...['sh-status', 'sh-todo', 'sh-activity', 'sh-money', 'sh-items'].map((id) => grid.querySelector(`#${id}`)));
  if (window.DASH_SETTINGS) DASH_SETTINGS.add({ id: 'shop', label: 'Shop', order: 55, render(el) {
    el.append(C.control);
    if (S) { try { renderControl(); } catch (e) { C.control.replaceChildren(note(`Couldn't show this: ${e.message}`)); } }
    else C.control.replaceChildren(note('Loading the shop…'));
    load(true);
  } });

  // ---------- Small helpers ----------
  const note = (t) => h('p', 'w-note', t);
  const eur = (n) => (n == null || n === '' ? '-' : `€${(Math.round(Number(n) * 100) / 100).toLocaleString('nl-NL', { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 })}`);
  const ago = (t) => {
    if (!t) return 'never';
    const m = Math.round((Date.now() - new Date(t)) / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return `${m} min ago`;
    const hr = Math.round(m / 60);
    return hr < 24 ? `${hr} h ago` : `${Math.round(hr / 24)} days ago`;
  };
  // Dates the same way as the rest of the dashboard: "Mon 7 Dec" (+ ", 10:00" when there's a time) (1.18.0)
  const p2 = (n) => String(n).padStart(2, '0');
  const fmtDay = (s) => {
    const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/);
    if (!m) return String(s || '');
    const day = new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
    return m[4] && `${m[4]}:${m[5]}` !== '00:00' ? `${day}, ${m[4]}:${m[5]}` : day;
  };
  const dayLabel = (t) => {
    const diff = Math.round((DASH.startOfDay(Date.now()) - DASH.startOfDay(new Date(`${t.slice(0, 10)}T12:00:00`).getTime())) / 86400000);
    return diff === 0 ? 'Today' : diff === 1 ? 'Yesterday' : new Date(`${t.slice(0, 10)}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  };
  const button = (text, cls, onClick) => { const b = h('button', `w-btn ${cls || ''}`, text); b.type = 'button'; b.onclick = onClick; return b; };
  const vlink = (url, text) => {
    const a = h('a', 'sh-link', text);
    a.href = url; a.target = '_blank'; a.rel = 'noopener';
    // On the PC: open in Noah's normal Chrome profile, where he's logged in to Vinted
    if (source === 'pc') a.onclick = (e) => { e.preventDefault(); send('open', { url }, true).then((ok) => { if (!ok) window.open(url, '_blank', 'noopener'); }); };
    return a;
  };
  const toastEl = document.getElementById('toast');
  let toastTimer = null;
  function toast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 3500);
  }
  const itemTitle = (id) => ((S.items || []).find((i) => i.id === id) || {}).title || '';
  const pcOnline = () => source === 'pc' || (S && S.at && Date.now() - Date.parse(S.at) < 6 * 60000);
  // When the home server keeps the shop (row version "server"), it does what you send while the PC is off; `at` is then
  // when the PC was last heard of. Runs still wait for the PC.
  const byServer = () => source === 'cloud' && !!S && S.version === 'server';

  // ---------- Loading ----------
  async function fromHelper() {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2500);
    try {
      const res = await fetch(`${HELPER}/shop/state`, { signal: ctrl.signal, cache: 'no-store' });
      if (!res.ok) return null;
      return await res.text();
    } catch { return null; } finally { clearTimeout(timer); }
  }
  async function fromSupabase() {
    if (!window.DASH_SB || !DASH_SB.configured || !DASH_SB.linked()) return null;
    const rows = await DASH_SB.rest('dashboard_settings?select=value&key=eq._vinted.state');
    return rows && rows[0] ? JSON.stringify(rows[0].value) : null;
  }
  // While the page is open it asks every 5 s; Supabase only needs that every 30 s (the row changes every 2 minutes)
  const CLOUD_EVERY = 30000;
  let cloud = { at: 0, txt: null };
  async function load(force) {
    if (busy && !force) return;
    busy = true;
    try { await fetchState(force); } finally { busy = false; }
  }
  async function fetchState(force) {
    let txt = null, src = null;
    if (DASH.DEMO) { txt = JSON.stringify(demo()); src = 'demo'; }
    else {
      txt = await fromHelper();
      src = txt ? 'pc' : null;
      if (!txt) {
        try {
          if (force || Date.now() - cloud.at >= CLOUD_EVERY) cloud = { at: Date.now(), txt: await fromSupabase() };
          txt = cloud.txt;
          src = txt ? 'cloud' : null;
        } catch (e) { console.warn('[shop] supabase', e); }
      }
    }
    if (!txt) {
      if (!S) { source = null; renderEmpty(); }
      return;
    }
    // The helper puts the time in every answer; only a real change counts
    const same = txt.replace(/^\{"now": ?"[^"]*", ?/, '{');
    if (!force && same === lastJson && src === source) { if (!page.hidden) draw(); return; }
    // Don't redraw under someone's typing
    const a = document.activeElement;
    if (!force && !page.hidden && a && page.contains(a) && a.matches('input:not([type=checkbox]), select') && (a.value || a.tagName === 'SELECT')) return;
    lastJson = same;
    source = src;
    S = JSON.parse(txt);
    S.items = S.items || []; S.todos = S.todos || []; S.expenses = S.expenses || []; S.activity = S.activity || []; S.control = S.control || {};
    render();
  }

  // ---------- Actions ----------
  async function send(type, body, quiet) {
    if (DASH.DEMO) { toast('Demo: nothing was sent'); return false; }
    if (source === 'pc') {
      try {
        const res = await fetch(`${HELPER}/shop/${type}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) { if (!quiet) toast(j.error || 'That didn\'t work. Try again.'); return false; }
        await load(true);
        return true;
      } catch { if (!quiet) toast('The helper on the PC isn\'t reachable.'); return false; }
    }
    if (source === 'cloud' && ['note', 'pause', 'price', 'todo', 'model', 'run', 'expense'].includes(type)) {
      try {
        const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        await DASH_SB.upsert('dashboard_settings', [{ key: `_vinted.cmd.${id}`, value: { type, via: 'dashboard', ...body }, updated_at: new Date().toISOString() }], 'user_id,key');
        return true;
      } catch (e) { toast(`Not sent: ${e.message}`); return false; }
    }
    toast('That only works on the PC.');
    return false;
  }
  const sentMsg = (local, remote) => (source === 'pc' ? local : byServer() && !/^Run /.test(remote) ? `${remote} The server picks it up within a minute.` : `${remote} The PC picks it up within a minute${pcOnline() ? '' : ' once it\'s on'}.`);

  // ---------- Money ----------
  function money() {
    const sold = S.items.filter((i) => ['sold', 'shipped'].includes(i.status));
    const revenue = sold.reduce((a, i) => a + Number(i.soldPrice ?? i.price ?? 0), 0);
    const itemCosts = S.items.reduce((a, i) => a + Number(i.cost || 0), 0);
    const expenses = S.expenses.reduce((a, e) => a + Number(e.amount || 0), 0);
    return { sold, revenue, costs: itemCosts + expenses, profit: revenue - itemCosts - expenses };
  }

  // ---------- Render ----------
  function renderEmpty() {
    drawn = {};
    for (const b of Object.values(C)) b.replaceChildren();
    C.status.append(note(window.DASH_SB && DASH_SB.linked && DASH_SB.linked()
      ? 'The shop hasn\'t been shared yet. Start the helper on the PC (helper/start.bat) and the shop shows up here.'
      : 'The shop only shows on the PC with the helper running, or in a browser that\'s linked to Supabase (Settings › Log in).'));
    badge();
  }

  function renderStatus() {
    const c = S.control, run = c.lastRun, m = money();
    const open = S.todos.filter((t) => !t.done).length;
    const row = h('div', 'sh-stats');
    const stat = (label, value, sub, hi) => { const s = h('div', `sh-stat${hi ? ' hi' : ''}`); s.append(h('span', 'w-sub', label), h('b', null, value), h('span', 'w-sub', sub || '')); row.append(s); };
    stat('Shop', c.paused ? 'Paused' : 'Open', c.paused && c.pausedAt ? `since ${c.pausedAt.slice(0, 16).replace('T', ' ')}` : 'Claude works during runs');
    stat('Last run', run ? ago(run.end || run.start) : 'never', run ? (run.summary || (run.actions != null ? `${run.actions} actions` : '')) : '');
    if (!DASH_LOOK.on) {   // Painted shows these right below, in To-do and Money
      stat('To-do', String(open), open ? 'waiting on you' : 'nothing waiting');
      stat('Profit', eur(m.profit), m.revenue ? `${eur(m.revenue)} sold` : 'no sales yet', true);
    }
    const where = source === 'demo' ? 'Demo shop (made up)' : source === 'pc' ? 'On this PC' : byServer() ? `Kept by the server · PC last seen ${ago(S.at)}` : pcOnline() ? `PC online · synced ${ago(S.at)}` : `PC offline since ${S.at ? ago(S.at) : '?'}: what you do here waits until it's back`;
    const acts = h('div', 'sh-actions');
    acts.append(
      button(c.paused ? '▶ Reopen shop' : '❚❚ Pause shop', c.paused ? '' : 'ghost', async () => {
        if (await send('pause', { paused: !c.paused })) toast(sentMsg(c.paused ? 'Shop reopened' : 'Shop paused', c.paused ? 'Reopening the shop.' : 'Pausing the shop.'));
      }),
      button('▶ Start run', '', async () => {
        if (c.paused) return toast('The shop is paused. Reopen it first.');
        if (source !== 'pc' && !confirm('Start a run from here? It runs on the PC as a remote run: no purchases.')) return;
        if (await send('run', {})) toast(sentMsg('Run started in a terminal window', 'Run requested.'));
      }),
    );
    const model = h('select', 'sh-select');
    model.setAttribute('aria-label', 'Model for runs');
    for (const [v, t] of [['auto', 'Auto: quick Haiku check, Sonnet when needed'], ['sonnet', 'Always Sonnet'], ['haiku', 'Always Haiku (cheapest)']]) {
      const o = h('option', null, t); o.value = v; o.selected = (c.runModel || 'auto') === v; model.append(o);
    }
    model.onchange = async () => { if (await send('model', { model: model.value })) toast(sentMsg(`Runs now use ${model.value}`, 'Model change sent.')); };
    acts.append(model, button('Settings ›', 'ghost', () => { if (window.DASH_SETTINGS) DASH_SETTINGS.open('shop'); }));
    C.status.replaceChildren(row, acts);
    if (!DASH_LOOK.on || source !== 'pc') C.status.append(h('p', `w-sub sh-where${pcOnline() || source === 'demo' || byServer() ? '' : ' bad'}`, where));
  }

  function renderTodo() {
    const open = S.todos.filter((t) => !t.done), done = S.todos.filter((t) => t.done).slice(-5).reverse();
    const list = h('div', 'sh-list');
    const row = (t) => {
      const r = h('div', `sh-todo${t.done ? ' done' : ''}`);
      if (t.kind !== 'approve') {
        const box = h('input');
        box.type = 'checkbox';
        box.checked = !!t.done;
        box.setAttribute('aria-label', `Done: ${t.text}`);
        box.onchange = async () => { if (!(await send('todo', { id: t.id, done: box.checked }))) box.checked = !box.checked; else if (source !== 'pc') toast(sentMsg('', 'Sent.')); };
        r.append(box);
      } else r.append(h('span', 'sh-kind', '€'));
      const txt = h('div', 'sh-txt');
      txt.append(h('b', null, t.text));
      const sub = [t.due ? `by ${fmtDay(t.due)}` : '', t.item ? itemTitle(t.item) : '', t.kind === 'approve' && t.price != null ? eur(t.price) : '', t.reason || ''].filter(Boolean).join(' · ');
      const subEl = h('span', 'w-sub', sub);
      if (t.url) { subEl.append(sub ? ' · ' : '', vlink(t.url, 'view ↗')); }
      if (sub || t.url) txt.append(subEl);
      r.append(txt);
      if (t.kind === 'approve' && !t.done) {
        const a = h('div', 'sh-row-btns');
        a.append(button('Approve', '', async () => { if (await send('todo', { id: t.id, decision: 'approved' })) toast(sentMsg('Approved. Claude confirms the total with you at the PC before paying.', 'Approval sent.')); }),
          button('No', 'ghost', async () => { if (await send('todo', { id: t.id, decision: 'rejected' })) toast(sentMsg('Declined', 'Sent.')); }));
        r.append(a);
      } else if (t.decision) r.append(h('span', 'sh-tag', t.decision));
      return r;
    };
    if (open.length) open.forEach((t) => list.append(row(t)));
    else list.append(note('Nothing to do. Sold items to pack and purchases to approve land here.'));
    if (done.length) { list.append(h('p', 'sh-sub', 'Done')); done.forEach((t) => list.append(row(t))); }
    C.todo.replaceChildren(list);
  }

  function noteForm(placeholder) {
    const f = h('form', 'sh-form');
    const inp = h('input', 'sh-input');
    Object.assign(inp, { placeholder, maxLength: 2000 });
    inp.setAttribute('aria-label', 'Note to Claude');
    f.append(inp, h('button', 'w-btn', 'Send'));
    f.onsubmit = async (e) => {
      e.preventDefault();
      const text = inp.value.trim();
      if (!text) return toast('Write a note first');
      if (await send('note', { text })) { inp.value = ''; toast(sentMsg('Note saved. Claude reads it next run.', 'Note sent.')); }
    };
    return f;
  }

  function renderActivity() {
    const acts = [...S.activity].sort((a, b) => (b.t > a.t ? 1 : -1)).slice(0, 80);
    const list = h('div', 'sh-list sh-scroll');
    let day = '';
    for (const a of acts) {
      const d = dayLabel(a.t);
      if (d !== day) { list.append(h('p', 'sh-sub', d)); day = d; }
      const r = h('div', `sh-act${a.who === 'noah' ? ' you' : ''}`);
      r.append(h('time', 'w-sub', a.t.slice(11, 16)));
      const txt = h('div', 'sh-txt');
      // Older lines say "Quiet run, nothing new" with why "Not run: …": the run never happened (1.18.0)
      const skipped = a.type === 'system' && /^Not run\b/.test(a.why || '');
      txt.append(h('span', null, skipped ? 'Run skipped' : a.text));
      if (a.why || a.link) {
        const why = h('span', 'w-sub', skipped ? a.why.replace(/^Not run:?\s*/, '') : a.why || '');
        if (a.link) why.append(a.why ? ' · ' : '', vlink(a.link, 'open on Vinted ↗'));
        txt.append(why);
      }
      r.append(txt, h('span', `sh-tag t-${a.type}`, a.type));
      list.append(r);
    }
    if (!acts.length) list.append(note('Every listing, reply and price change shows up here, with the reason why.'));
    C.activity.replaceChildren(list, noteForm('Leave Claude a note: "price the jeans higher, they\'re vintage"'));
  }

  // Every photo is loaded once and then kept, so another tab (listed, shipped, all) shows it right away
  const photos = new Map();
  function photo(i) {
    if (!photos.has(i.cover)) {
      const box = DASH.img(`${HELPER}/shop/photo/${i.cover.split('/').map(encodeURIComponent).join('/')}`, 'sh-thumb', '');
      const im = box.querySelector('img'), gone = im && im.onerror;
      if (im) im.onerror = () => { gone(); photos.delete(i.cover); };   // try again at the next redraw
      photos.set(i.cover, box);
    }
    return photos.get(i.cover);
  }
  function renderItems() {
    if (source === 'pc') for (const i of S.items) if (i.cover) photo(i);
    const counts = {};
    for (const i of S.items) counts[i.status] = (counts[i.status] || 0) + 1;
    const tabs = h('div', 'fd-tabs sh-tabs');
    for (const s of ['listed', 'reserved', 'sold', 'shipped', 'all']) {
      const b = h('button', null, `${s} ${s === 'all' ? S.items.length : counts[s] || 0}`);
      b.type = 'button';
      b.setAttribute('aria-pressed', filter === s);
      b.onclick = () => { filter = s; store.set('shop.filter', s); renderItems(); };
      tabs.append(b);
    }
    const pending = Object.fromEntries((S.control.priceChanges || []).filter((p) => !p.applied).map((p) => [p.item, p]));
    const rows = S.items.filter((i) => filter === 'all' || i.status === filter)
      .sort((a, b) => (`${b.listed || b.sold || ''}${b.id}` > `${a.listed || a.sold || ''}${a.id}` ? 1 : -1));
    const list = h('div', 'sh-items sh-scroll');
    for (const i of rows) {
      const r = h('div', 'sh-item');
      if (source === 'pc' && i.cover) r.append(photo(i));
      else r.append(h('span', 'sh-thumb sh-nothumb', (i.title || '?').slice(0, 1)));
      const txt = h('div', 'sh-txt');
      txt.append(i.url ? vlink(i.url, i.title) : h('b', null, i.title));
      txt.append(h('span', 'w-sub', [i.status, i.listed ? `listed ${fmtDay(i.listed.slice(0, 10))}` : '', `${i.views ?? '-'} ${i.views === 1 ? 'view' : 'views'} · ${i.likes ?? '-'} ${i.likes === 1 ? 'like' : 'likes'}`, i.relist ? 'relist queued' : ''].filter(Boolean).join(' · ')));
      r.append(txt);
      const price = h('div', 'sh-price');
      price.append(h('b', null, ['sold', 'shipped'].includes(i.status) ? eur(i.soldPrice ?? i.price) : eur(i.price)));
      if (pending[i.id]) price.append(h('span', 'w-sub', `→ ${eur(pending[i.id].to)} next run`));
      r.append(price);
      if (['listed', 'reserved'].includes(i.status)) {
        const f = h('form', 'sh-pform');
        const inp = h('input', 'sh-input');
        Object.assign(inp, { type: 'number', min: 1, step: 0.5, placeholder: '€' });
        inp.setAttribute('aria-label', `New price for ${i.title}`);
        f.append(inp, h('button', 'w-btn ghost', 'Set'));
        f.onsubmit = async (e) => {
          e.preventDefault();
          const to = Number(inp.value);
          if (!(to > 0)) return toast('Enter a price above €0');
          if (await send('price', { item: i.id, to })) { inp.value = ''; toast(sentMsg('New price queued for the next run', 'New price sent.')); }
        };
        r.append(f);
      }
      list.append(r);
    }
    if (!rows.length) list.append(note(S.items.length ? 'Nothing with this status.' : 'No items yet.'));
    const extra = (S.inbox || []).length ? h('p', 'w-sub', `Waiting in the inbox: ${S.inbox.join(', ')}`) : null;
    C.items.replaceChildren(...[tabs, extra, list].filter(Boolean));
  }

  function renderMoney() {
    const m = money();
    const listedNow = S.items.filter((i) => i.status === 'listed');
    const row = h('div', 'sh-stats');
    const stat = (label, value, sub, hi) => { const s = h('div', `sh-stat${hi ? ' hi' : ''}`); s.append(h('span', 'w-sub', label), h('b', null, value), h('span', 'w-sub', sub)); row.append(s); };
    stat('Sold', eur(m.revenue), `${m.sold.length} item${m.sold.length === 1 ? '' : 's'}`);
    stat('Costs', eur(m.costs), 'stock, packaging, API');
    stat('Profit', eur(m.profit), m.revenue ? `${Math.round((m.profit / m.revenue) * 100)}% margin` : 'no sales yet', true);
    stat('Listed now', eur(listedNow.reduce((a, i) => a + Number(i.price || 0), 0)), `${listedNow.length} items`);
    // Sales per week, last 8 weeks
    const start = DASH.startOfWeek(Date.now());
    const weeks = [];
    for (let k = 7; k >= 0; k--) weeks.push({ from: DASH.addDays(start, -7 * k), sum: 0 });
    for (const i of m.sold) {
      if (!i.sold) continue;
      const w = DASH.startOfWeek(new Date(i.sold).getTime());
      const hit = weeks.find((x) => x.from === w);
      if (hit) hit.sum += Number(i.soldPrice ?? i.price ?? 0);
    }
    const max = Math.max(1, ...weeks.map((w) => w.sum));
    const chart = h('div', 'sh-chart');
    chart.setAttribute('aria-label', 'Sales per week, last 8 weeks');
    for (const w of weeks) {
      const col = h('div', 'sh-col');
      const bar = h('i', w === weeks[weeks.length - 1] ? 'now' : '');
      bar.style.height = `${(w.sum / max) * 100}%`;
      const d = new Date(w.from);
      col.append(h('span', 'w-sub', w.sum ? eur(w.sum) : ''), bar, h('span', 'w-sub', d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })));
      chart.append(col);
    }
    // Costs form + list
    const f = h('form', 'sh-form sh-cost');
    const what = h('input', 'sh-input'); Object.assign(what, { placeholder: 'What (API credit, packaging…)', maxLength: 200 }); what.setAttribute('aria-label', 'What the cost was');
    const amt = h('input', 'sh-input sh-amt'); Object.assign(amt, { type: 'number', min: 0.01, step: 0.01, placeholder: '€' }); amt.setAttribute('aria-label', 'Amount in euros');
    const vatL = h('label', 'w-sub sh-vat'); const vat = h('input'); vat.type = 'checkbox'; vatL.append(vat, ' +21% VAT');
    const date = h('input', 'sh-input sh-date'); const now = new Date(); Object.assign(date, { placeholder: 'dd-mm-yyyy', value: `${p2(now.getDate())}-${p2(now.getMonth() + 1)}-${now.getFullYear()}` }); date.setAttribute('aria-label', 'Date (dd-mm-yyyy)');
    f.append(what, amt, vatL, date, h('button', 'w-btn', 'Add'));
    f.onsubmit = async (e) => {
      e.preventDefault();
      const amount = Number(amt.value);
      if (!what.value.trim() || !(amount > 0)) return toast('Enter what it was and an amount');
      const dm = date.value.trim().match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
      if (!dm) return toast('Write the date as dd-mm-yyyy');
      if (await send('expense', { what: what.value.trim(), amount, vat: vat.checked, date: `${dm[3]}-${p2(dm[2])}-${p2(dm[1])}` })) { what.value = ''; amt.value = ''; vat.checked = false; toast(sentMsg('Cost added', 'Cost sent.')); }
    };
    const costs = h('div', 'sh-list');
    for (const e of [...S.expenses].reverse().slice(0, 12)) {
      const r = h('div', 'sh-cost-row');
      r.append(h('span', 'w-sub', fmtDay(e.date)), h('span', 'sh-txt', e.what), h('b', null, eur(e.amount)));
      if (e.id) {
        const x = button('✕', 'ghost sh-x', async () => { if (confirm(`Remove "${e.what}"?`) && await send('expense', { remove: e.id })) toast(sentMsg('Cost removed', 'Sent.')); });
        x.setAttribute('aria-label', `Remove ${e.what}`);
        r.append(x);
      }
      costs.append(r);
    }
    if (!S.expenses.length) costs.append(note('No costs yet. Add API credit, packaging or stock you bought.'));
    const cols = h('div', 'sh-mcols');
    const left = h('div', 'sh-mcol'), right = h('div', 'sh-mcol');
    left.append(h('p', 'sh-sub', 'Sales per week'), chart);
    right.append(h('p', 'sh-sub', 'Costs'), f, costs);
    cols.append(left, right);
    C.money.replaceChildren(row, cols);
  }

  function renderControl() {
    const c = S.control;
    const parts = [];
    // Billing: Noah's Claude plan since 1.28.1 (run.ps1 never uses an API key)
    const bill = h('div', 'sh-box');
    bill.append(h('p', 'sh-sub', 'Billing'), note('Runs use your Claude plan, so they share its limits with your own chats. No API key is used.'));
    parts.push(bill);
    // Sync with the phone app and other devices (only managed on the PC)
    if (source === 'pc' && S.sync) {
      const sy = h('div', 'sh-box');
      sy.append(h('p', 'sh-sub', 'Phone sync'));
      if (!S.sync.linked) {
        sy.append(h('p', 'sh-dot bad', 'Not linked'), note('Link with your dashboard passphrase so the Vinted phone app and the dashboard on other devices can see and steer the shop.'));
        const f = h('form', 'sh-form');
        const inp = h('input', 'sh-input');
        Object.assign(inp, { type: 'password', autocomplete: 'off', placeholder: 'Dashboard passphrase' });
        inp.setAttribute('aria-label', 'Dashboard passphrase');
        f.append(inp, h('button', 'w-btn', 'Link'));
        f.onsubmit = async (e) => { e.preventDefault(); if (!inp.value.trim()) return; toast('Linking… this takes a few seconds'); const p = inp.value; inp.value = ''; if (await send('sync/link', { passphrase: p })) toast('Linked'); };
        sy.append(f);
      } else {
        const ok = S.sync.ok !== false;
        sy.append(h('p', `sh-dot${ok ? '' : ' bad'}`, ok ? `Linked · synced ${ago(S.sync.lastPush)}` : 'Linked, but not syncing'));
        if (S.sync.error) sy.append(note(S.sync.error));
        sy.append(button('Unlink', 'ghost', async () => { if (confirm('Unlink? The phone app stops seeing the shop.') && await send('sync/unlink', {})) toast('Unlinked'); }));
      }
      parts.push(sy);
    }
    // Price changes waiting + notes
    const pend = (c.priceChanges || []).filter((p) => !p.applied);
    const pc = h('div', 'sh-box');
    pc.append(h('p', 'sh-sub', 'Price changes waiting'));
    if (pend.length) for (const p of pend) { const r = h('div', 'sh-cost-row'); r.append(h('span', 'sh-txt', p.title || itemTitle(p.item)), h('span', 'w-sub', eur(p.from)), h('b', null, `→ ${eur(p.to)}`)); pc.append(r); }
    else pc.append(note('Set a new price under Items and it waits here until the next run.'));
    parts.push(pc);
    const nb = h('div', 'sh-box');
    nb.append(h('p', 'sh-sub', 'Your notes to Claude'), noteForm('Advice, rules, ideas: Claude reads them at the start of every run'));
    for (const n of [...(c.notes || [])].reverse().slice(0, 6)) {
      const r = h('div', 'sh-note');
      r.append(h('span', 'w-sub', `${n.t.slice(0, 16).replace('T', ' ')} · ${n.read ? 'read by Claude' : 'unread'}`), h('span', null, n.text));
      nb.append(r);
    }
    parts.push(nb);
    C.control.replaceChildren(...parts);
  }

  function render() {
    if (!S) return renderEmpty();
    badge();
    window.dispatchEvent(new CustomEvent('dash:shop'));
    // Settings › Shop open: keep it up to date too
    if (C.control.isConnected) { try { renderControl(); } catch (e) { console.warn('[shop]', e); } }
    if (!page.hidden) draw();
  }
  // Only redraw the cards whose own data changed: no flashing photos, no lost scroll position
  function draw() {
    const keep = page.scrollTop, today = DASH.startOfDay(Date.now()), c = S.control, run = c.lastRun || {};
    for (const [fn, el, ...uses] of [
      [renderStatus, C.status, c, S.todos, S.items, S.expenses, ago(run.end || run.start), source === 'pc' ? '' : ago(S.at), pcOnline()],
      [renderTodo, C.todo, S.todos, S.items.map((i) => i.title)],
      [renderActivity, C.activity, S.activity],
      [renderMoney, C.money, S.items, S.expenses],
      [renderItems, C.items, S.items, S.inbox, c.priceChanges],
    ]) {
      const key = JSON.stringify([source, today, ...uses]);
      if (drawn[el.parentElement.id] === key) continue;
      const list = el.querySelector('.sh-scroll'), top = list ? list.scrollTop : 0;
      try { fn(); drawn[el.parentElement.id] = key; } catch (e) { console.warn('[shop]', e); el.replaceChildren(note(`Couldn't show this part: ${e.message}`)); }
      const now = el.querySelector('.sh-scroll');
      if (now) now.scrollTop = top;
    }
    page.scrollTop = keep;
  }

  // ---------- Badge (open to-dos) and day line ----------
  const open = () => (S ? S.todos.filter((t) => !t.done) : []);
  function badge() {
    const n = open().length;
    let b = btn.querySelector('.tb-shop-badge');
    if (!b) { b = h('span', 'tb-shop-badge'); btn.append(b); }
    b.hidden = !n;
    b.textContent = String(n);
    btn.title = n ? `Shop · ${n} to-do` : 'Shop';
  }
  function dayline() {
    const ship = open().filter((t) => t.kind === 'ship').length;
    const approve = open().filter((t) => t.kind === 'approve').length;
    return [ship ? `${ship} Vinted parcel${ship === 1 ? '' : 's'} to ship` : '', approve ? `${approve} Vinted buy${approve === 1 ? '' : 's'} to approve` : ''].filter(Boolean).join(' · ');
  }

  // ---------- Opening and closing ----------
  let pushed = false, fast = null;
  function setOpen(isOpen, fromHash) {
    page.hidden = !isOpen;
    document.body.classList.toggle('shop-open', isOpen);
    btn.setAttribute('aria-pressed', isOpen);
    clearInterval(fast);
    if (isOpen) {
      window.dispatchEvent(new CustomEvent('dash:page', { detail: 'shop' }));
      if (!S) renderEmpty(); else render();
      load(true);
      fast = setInterval(() => load(false), 5000);   // only while the page is open
      if (!fromHash && location.hash !== '#shop') {
        if (['#mydata', '#agenda'].includes(location.hash)) history.replaceState(null, '', '#shop');
        else { history.pushState(null, '', '#shop'); pushed = true; }
      }
      page.scrollTop = 0;
      place();
    } else if (!fromHash && location.hash === '#shop') {
      if (pushed) history.back();
      else history.replaceState(null, '', location.pathname + location.search);
      pushed = false;
    }
  }
  btn.onclick = () => setOpen(page.hidden);
  window.addEventListener('dash:page', (e) => { if (e.detail !== 'shop' && !page.hidden) setOpen(false, true); });
  window.addEventListener('popstate', () => setOpen(location.hash === '#shop', true));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !page.hidden && !document.querySelector('dialog[open]') && !['INPUT', 'SELECT'].includes(document.activeElement.tagName)) setOpen(false);
  });
  DASH.every(2 * 60 * 1000, () => { if (page.hidden) load(false); });
  window.addEventListener('dash:wake', () => load(false));
  if (location.hash === '#shop') setOpen(true, true);
  else setTimeout(() => load(false), 2000);

  // ---------- Demo shop (?demo): made up, nothing real ----------
  function demo() {
    const d = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 19);
    return {
      at: new Date().toISOString(),
      control: { paused: false, runModel: 'auto', lastRun: { start: d(0.05), end: d(0.04), actions: 2, summary: 'Replied to 1 buyer, lowered 1 price' }, notes: [{ id: 'n1', t: d(1), text: 'Bundle discount 10% for 2+ items', read: true }], priceChanges: [{ id: 'p1', item: 'd2', title: 'Denim jacket', from: 18, to: 15, t: d(0.2), applied: false }] },
      items: [
        { id: 'd1', title: 'Wool scarf, grey', status: 'listed', price: 8, views: 41, likes: 3, listed: d(6) },
        { id: 'd2', title: 'Denim jacket', status: 'listed', price: 18, views: 120, likes: 9, listed: d(9) },
        { id: 'd3', title: 'Running shoes 43', status: 'reserved', price: 22, views: 64, likes: 5, listed: d(12) },
        { id: 'd4', title: 'Band T-shirt M', status: 'sold', price: 7, soldPrice: 6.5, cost: 0, sold: d(2), listed: d(15) },
        { id: 'd5', title: 'Winter coat L', status: 'shipped', price: 35, soldPrice: 32, cost: 12, sold: d(10), listed: d(20) },
      ],
      todos: [
        { id: 't1', kind: 'ship', text: 'Pack and ship: Band T-shirt M', item: 'd4', due: d(-2).slice(0, 10), done: false },
        { id: 't2', kind: 'approve', text: 'Buy: vintage windbreaker to resell', price: 9, reason: 'Sells for ~€25', done: false },
      ],
      expenses: [{ id: 'e1', date: d(5).slice(0, 10), what: 'API credit (incl. 21% VAT)', amount: 6.05 }, { id: 'e2', date: d(3).slice(0, 10), what: 'Shipping bags', amount: 3.5 }],
      activity: [
        { t: d(0.04), type: 'chat', who: 'claude', text: 'Replied to a buyer about the denim jacket', why: 'Asked about the size; answered with the measurements.' },
        { t: d(0.045), type: 'price', who: 'claude', text: 'Lowered Wool scarf to €8', why: '6 days, 3 likes, no offers.' },
        { t: d(1), type: 'note', who: 'noah', text: 'Left Claude a note', why: 'Bundle discount 10% for 2+ items' },
        { t: d(2), type: 'sale', who: 'claude', text: 'Sold Band T-shirt M for €6.50', why: '' },
      ],
      inbox: [], apiKeyOk: true,
    };
  }

  return { dayline, count: () => open().length, open: () => setOpen(true), load };
})();
