'use strict';

// Painted: the parts of the other pages that the old looks don't have. Each page calls its own part, only when DASH_LOOK.on:
// Data: one big fact as the title. Feeds: the newest story with a photo as a cover. Games: a menu in title-card letters.
window.DASH_PAGES = (() => {
  if (!DASH_LOOK.on) return null;
  const { h, store } = DASH, C = DASH_LOOK_CORE;
  const letters = (cls, lines, opts) => { const s = h('span', `pt-ltr ${cls}`); s.innerHTML = C.letters(lines, opts); return s; };   // letters() escapes the text

  // ---------- Data ----------
  // The next fact on each visit; "Another fact" shows the one after it.
  let n = store.get('mydata.fact') || 0, list = [], seen = false;
  const more = h('button', 'w-btn ghost md-more', 'Another fact');
  more.type = 'button';
  more.onclick = () => { n++; store.set('mydata.fact', n); say(); };
  function say() {
    more.hidden = list.length < 2;
    if (!list.length) return DASH_LOOK.setTitle('mydata', ['DATA'], 'No data for this period yet.');
    const f = list[n % list.length];
    DASH_LOOK.setTitle('mydata', [f.big], f.small);
  }
  function data(totals, label) {
    if (!seen) { seen = true; n = (n + 1) % 1000; store.set('mydata.fact', n); }
    list = C.facts(totals, label);
    say();
  }

  // ---------- Feeds ----------
  function cover(item, source) {
    const a = h('a', 'card pt-cover');
    a.href = item.link; a.target = '_blank'; a.rel = 'noopener'; a.title = item.title;
    const img = h('img');
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => img.remove();   // then the cover is plain paint
    img.src = item.img;
    const t = Date.parse(item.time);
    a.append(img, letters('pt-cover-t', C.wrap(item.title, 26, 3), { width: 1180, size: 92, lead: 0.92 }), h('span', 'pt-cover-s', [source, Number.isFinite(t) ? DASH.fmtTime(t) : ''].filter(Boolean).join(', ')));
    return a;
  }

  // ---------- Games ----------
  function gameMenu(games, current, onPick) {
    const el = h('nav', 'card pt-menu'), items = h('div', 'pt-menu-list'), count = h('p', 'pt-menu-n');
    el.setAttribute('aria-label', 'Games');
    const btns = games.map((g) => {
      const b = h('button', 'pt-menu-b'), hint = h('span', 'pt-menu-h');
      b.type = 'button';
      b.onclick = () => onPick(g.id);
      b.append(letters('', [g.label.toUpperCase()], { width: 620, size: 62, fit: 0.52 }), hint);
      items.append(b);
      return { g, b, hint };
    });
    el.append(items, count);
    function update(id) {
      for (const { g, b, hint } of btns) {
        b.setAttribute('aria-pressed', String(g.id === id));
        hint.textContent = g.hint();
      }
      const left = window.DASH_DAILY ? DASH_DAILY.left() : 0;
      count.replaceChildren(h('b', null, String(left)), h('span', null, left === 1 ? 'puzzle left' : 'puzzles left'));
    }
    update(current);
    return { el, update };
  }

  return { data, more, cover, gameMenu };
})();
