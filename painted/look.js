'use strict';

// Painted: is the new style on, and what does it look like right now?
// - DASH_LOOK.on: the script in the head of index.html already put the class `painted` on <html>, before anything was drawn.
//   Going to or from Painted reloads the page (themes.js), so this never changes while the page is open.
// - DASH_LOOK.state = { page, part, unit, wide }: which page is open, morning/afternoon/evening, Unit 00 (blue) or 02 (red),
//   landscape layout or not. On <html> as data-page, data-part, data-unit. Event `dash:look` on every change.
// - The painting behind everything (painted/art/): on Today it follows the sun, every other page has its own.
// Testing: ?style=painted, ?part=morning|afternoon|evening.
window.DASH_LOOK = (() => {
  const root = document.documentElement, C = DASH_LOOK_CORE;
  const on = root.classList.contains('painted');
  const api = { on, state: null, next: () => null, refresh() {}, series: () => null };
  if (!on) return api;

  const params = new URLSearchParams(location.search);
  const urlPart = /^(morning|afternoon|evening)$/.test(params.get('part') || '') ? params.get('part') : null;
  const PAGES = [['agenda-open', 'planner'], ['mydata-open', 'mydata'], ['feeds-open', 'feeds'], ['games-open', 'games'], ['shop-open', 'shop']];
  const FRONT = { clouds: 1, 'clouds-wide': 1, shade: 1, 'shade-wide': 1 };   // clouds and leaves that hang in front of the title
  const src = (name) => `painted/art/${name}.webp?v=${DASH.VERSION}`;

  // Letters: Arimo for text, Archivo for numbers (the title letters are in painted.css)
  document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet',
    href: 'https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,400..900&family=Arimo:wght@400..700&display=swap' }));

  const art = document.createElement('div'), front = document.createElement('img');
  art.className = 'pt-art';
  art.setAttribute('aria-hidden', 'true');
  front.className = 'pt-front';
  front.alt = '';
  front.hidden = true;
  document.body.prepend(art);

  function part(now) {
    if (urlPart) return urlPart;
    const s = window.DASH_HOUSESTYLE ? DASH_HOUSESTYLE.sunToday(new Date(now)) : { rise: new Date(now).setHours(8, 0), set: new Date(now).setHours(17, 0) };
    return C.dayPart(now, s);
  }
  const page = () => (PAGES.find(([cls]) => document.body.classList.contains(cls)) || [0, 'today'])[1];

  // The painting covers the window; the front layer is the same picture's top strip, so it has to be scaled the same way
  let shown = null;
  const ready = {};   // paintings that are loaded and unpacked: switching pages shows them in the same moment as the tiles
  const load = (file) => ready[file] || (ready[file] = (async () => {
    const img = new Image();
    img.src = src(file);
    try { await img.decode(); } catch (e) { delete ready[file]; throw e; }
    return (ready[file].img = img);
  })());
  function fit() {
    const wide = shown && shown.endsWith('-wide'), [w, h] = wide ? [1920, 1080] : [1350, 2348];
    const k = Math.max(innerWidth / w, innerHeight / h);
    Object.assign(front.style, { width: `${w * k}px`, height: `${330 * k}px`, left: `${(innerWidth - w * k) / 2}px` });
  }
  function paint(name) {
    if (name === shown) return;
    shown = name;
    const ahead = FRONT[name] ? `${name}-front` : null;
    // Only change once the new picture is there: never an empty background in between
    const set = () => {
      if (shown !== name) return;
      art.querySelector('img')?.remove();
      art.append(ready[name].img);
      root.dataset.art = name.replace('-wide', '');
      front.hidden = !ahead;
      if (ahead) front.src = src(ahead);
      fit();
    };
    if (ready[name] && ready[name].img && (!ahead || (ready[ahead] && ready[ahead].img))) return set();
    Promise.all([load(name), ahead && load(ahead)]).then(set, () => { if (shown === name) shown = null; });   // offline: try again at the next refresh
  }
  // A few seconds after the start: get the paintings of the other pages ready, one at a time
  async function ahead() {
    if (matchMedia('(max-width: 700px)').matches) return;   // phone: save data
    const { part: p, wide } = api.state;
    for (const pg of ['today', ...PAGES.map((x) => x[1])]) {
      const n = C.painting(pg, p, wide);
      try { await load(n); if (FRONT[n]) await load(`${n}-front`); } catch { /* comes when the page opens */ }
    }
  }
  setTimeout(ahead, 4000);

  let key = '';
  function refresh() {
    const now = Date.now(), p = part(now), pg = page();
    const wide = root.classList.contains('desk-mode') || (!root.classList.contains('tall-mode') && innerWidth > innerHeight && innerWidth > 700);
    const s = { page: pg, part: p, unit: C.unit(p), wide };
    paint(C.painting(pg, p, wide));
    const k = JSON.stringify(s);
    if (k === key) return;
    key = k;
    api.state = s;
    Object.assign(root.dataset, { page: pg, part: p, unit: s.unit });
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', s.unit === 'red' ? '#0b0b0e' : '#1746c4');
    window.dispatchEvent(new CustomEvent('dash:look', { detail: s }));
  }
  api.refresh = refresh;

  // The next appointment today, for the header and the room
  api.next = () => {
    const cal = window.DASH_CALENDAR;
    if (!cal || !cal.connected) return null;
    return C.nextUp(cal.events, Date.now(), { isAH: DASH.isAH, bikeMin: (window.DASH_WEATHER_INFO || {}).bikeMin || 0 });
  };
  // Not linked or still loading is something else than an empty day
  api.agenda = () => (!window.DASH_CALENDAR ? 'loading' : DASH_CALENDAR.connected ? undefined : 'off');
  // Colors for charts with several lines, in this fixed order (checked for color blindness)
  api.series = () => (api.state.unit === 'red' ? ['#5b8cff', '#f0642a', '#1fa37f', '#c9940f'] : ['#1746c4', '#d9480f', '#0f8f6f', '#b8860b']);

  refresh();
  setInterval(refresh, 60 * 1000);
  for (const ev of ['dash:wake', 'dash:weather', 'dash:layout', 'popstate', 'resize']) window.addEventListener(ev, refresh);
  window.addEventListener('resize', fit);
  window.addEventListener('load', refresh);
  new MutationObserver(refresh).observe(document.body, { attributes: true, attributeFilter: ['class'] });   // another page opened
  const bar = document.getElementById('topbar');
  if (bar) bar.prepend(front);
  return api;
})();
