'use strict';

// Painted: the header. Takes over the top bar's own parts (clock, date, day line, shortcuts, search, buttons: topbar.js keeps
// running them) and adds the page title in title-card letters, one sentence about the day and the small walker.
// Other pages can set their own sentence: DASH_LOOK.setTitle('mydata', ['DATA'], 'Watched this year.').
(() => {
  if (!DASH_LOOK.on) return;
  const { h } = DASH, C = DASH_LOOK_CORE;
  const bar = document.getElementById('topbar');
  if (!bar) return;
  const $ = (s) => bar.querySelector(s);
  const phone = matchMedia('(max-width: 700px)');

  const head = h('div', 'pt-head');
  const title = h('h1', 'pt-title'), sub = h('p', 'pt-sub');
  head.append(title, sub);
  const strip = h('div', 'card pt-strip');
  const walker = h('div', 'pt-walker');
  walker.innerHTML = `<svg class="pt-walk" viewBox="0 0 170 88" aria-hidden="true"><g><path d="M113 50 105 70 99 86M117 50 124 68 133 84" stroke="#e3b48f" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M95 87h9M131 86l8-2" stroke="#f3f0e6" stroke-width="5" stroke-linecap="round"/><path d="M107 42h17l4 18-11-2-8 4-7-3z" fill="#23304a"/><path d="M106 24q9-5 17 0l3 21h-21z" fill="#f4f1e4"/><path d="M106 24q4-2 6-2l-2 22h-5z" fill="#b9cfe0"/><path d="M95 26q8-6 13 0l1 17q-8 5-15 0z" fill="#c8321f"/><path d="M95 33l13 1" stroke="#7d160d" stroke-width="2"/><path d="M119 28 128 40 136 35" stroke="#e3b48f" stroke-width="4" fill="none" stroke-linecap="round"/><circle cx="116" cy="13" r="8.5" fill="#e3b48f"/><path d="M107 18Q103 2 116 2q11 0 10 9-9-1-11 0-1 8-8 7z" fill="#1c1a20"/></g><g><path d="M22 72q4-14 18-13l10-4q9-2 10 6l7 3-8 2q-4 12-16 11l-24 6z" fill="#2b2452"/><path d="M28 73q8-8 20-5-6 9-20 5z" fill="#5a51a0"/><path d="M60 60l10 4-9 2z" fill="#ff8a2a"/><circle cx="55" cy="60" r="1.5" fill="#7dffc0"/><path d="M42 77l-1 10M48 76l2 11" stroke="#ff8a2a" stroke-width="2"/></g></svg>`;
  // On a birthday (own or in the calendar) the walker carries a balloon
  const balloon = () => walker.classList.toggle('pt-bday', !!(window.DASH_THEMES && DASH_THEMES.layers().includes('birthday')));
  walker.querySelector('g').insertAdjacentHTML('beforeend', '<g class="pt-balloon"><path d="M136 35Q141 27 138 19" stroke="#f3f0e6" fill="none"/><ellipse cx="138" cy="10" rx="7.5" ry="9.5" fill="#d8131b"/><path d="M134 6q1-3 4-3" stroke="#fff9" stroke-width="1.5" fill="none"/></g>');
  // The same elements, in another place: topbar.js and themes.js keep their references
  const words = h('p', 'pt-words');
  if ($('.tb-dayline')) words.append($('.tb-dayline'));
  strip.append(words, ...[$('.tb-links'), $('.tb-research'), $('.tb-search'), $('.tb-actions')].filter(Boolean), walker);
  bar.append(head, strip);
  // "15 December, week 51" (the weekday is already the title); the greeting of a season or holiday goes below it
  const date = h('b', 'pt-date');
  $('.tb-day').prepend(date);
  const focusBtn = $('.tb-focus');
  if (focusBtn) focusBtn.append(h('span', 'pt-btn-lbl', 'Focus'));

  const own = {};          // page → { lines, sentence }, set by the page itself
  const week = () => ($('.tb-week')?.textContent || '').toUpperCase();
  const weekday = () => new Date().toLocaleDateString('en-GB', { weekday: 'long' }).toUpperCase();

  function sentence() {
    const now = Date.now(), rain = window.DASH_DAYLINE && DASH_DAYLINE.rain, slots = (rain && rain.slots) || [];
    const wet = slots.find((s) => s.end > now && s.mmh >= DASH.RAIN_MIN), last = slots[slots.length - 1];
    const items = (window.DASH_CANVAS && DASH_CANVAS.items()) || [];
    return C.daySentence({
      next: DASH_LOOK.next(), agenda: DASH_LOOK.agenda(),
      rainFrom: wet ? Math.max(now, wet.start) : null,
      dryUntil: !wet && last && last.end > now + 30 * 60000 ? last.end : null,
      late: items.filter((i) => !i.done && i.due < now).length,
    });
  }
  function puzzles() {
    const n = window.DASH_DAILY ? DASH_DAILY.left() : 0;
    return n ? `${n} puzzle${n === 1 ? ' is' : 's are'} waiting.` : 'All puzzles are done.';
  }
  const PAGE = {
    today: () => [[weekday()], sentence()],
    planner: () => [[week()], sentence()],
    mydata: () => [['DATA'], ''],
    feeds: () => [['FEEDS'], ''],
    games: () => [['PLAY'], puzzles()],
    shop: () => [['SHOP'], (window.DASH_SHOP && DASH_SHOP.dayline && DASH_SHOP.dayline()) || ''],
  };

  let last = '';
  function draw() {
    const { page, wide } = DASH_LOOK.state;
    let [lines, text] = PAGE[page]();
    if (own[page]) { lines = own[page].lines || lines; text = own[page].sentence ?? text; }
    date.textContent = `${new Date().toLocaleDateString('en-GB', { ...(page === 'today' ? {} : { weekday: 'long' }), day: 'numeric', month: 'long' })}, ${($('.tb-week')?.textContent || '').trim()}`;
    const opts = phone.matches ? { width: Math.min(230, innerWidth - 150), size: 62 } : wide ? (innerHeight <= 820 ? { width: 420, size: 92 } : { width: 540, size: 128 }) : { width: 700, size: 172 };
    const key = JSON.stringify([lines, text, opts]);
    if (key === last) return;
    last = key;
    title.innerHTML = C.letters(lines, opts);
    title.classList.toggle('pt-low', /[,Q]/.test(lines.join('')));   // a comma hangs below the line: the sentence moves down a little
    sub.textContent = text || '';
    sub.hidden = !text;
  }
  DASH_LOOK.setTitle = (page, lines, text) => { own[page] = { lines, sentence: text }; draw(); };

  draw();
  balloon();
  window.addEventListener('dash:theme', balloon);
  for (const ev of ['dash:look', 'dash:dayline', 'dash:calendar', 'dash:canvas', 'dash:daily', 'dash:shop', 'dash:wake', 'resize']) window.addEventListener(ev, draw);
  DASH.every(30 * 1000, draw);
})();
