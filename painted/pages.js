'use strict';

// Painted: the parts of the other pages that the old looks don't have. Each page calls its own part, only when DASH_LOOK.on:
// Data: one big fact as the title.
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

  return { data, more };
})();
