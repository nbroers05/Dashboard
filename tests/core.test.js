const test = require('node:test'), assert = require('node:assert/strict');
require('../painted/core.js');
const C = globalThis.DASH_LOOK_CORE;

test('saved style', () => {
  assert.equal(C.readStyle({ style: 'painted', styleV: 2 }, null), 'painted');
  assert.equal(C.readStyle({ style: 'legacy', styleV: 2 }, null), 'legacy');
  assert.equal(C.readStyle({}, null), 'housestyle');
  assert.equal(C.readStyle({ style: 'modern' }, null), 'housestyle');
  assert.equal(C.readStyle({ style: 'legacy', styleV: 2 }, 'painted'), 'painted');
});

// ---------- Time, paintings, lettering ----------
const at = (h, m = 0) => new Date(2026, 11, 15, h, m).getTime(), sun = { rise: at(8, 40), set: at(16, 30) };
test('day parts and units', () => {
  assert.deepEqual([at(7), at(9), at(12), at(16, 29), at(16, 30)].map((t) => C.dayPart(t, sun)),
    ['evening', 'morning', 'afternoon', 'afternoon', 'evening']);
  assert.equal(C.unit('morning'), 'blue'); assert.equal(C.unit('evening'), 'red');
});
test('paintings', () => {
  assert.equal(C.painting('today', 'morning', false), 'field');
  assert.equal(C.painting('today', 'afternoon', true), 'clouds-wide');
  assert.equal(C.painting('today', 'evening', false), 'water');
  assert.deepEqual(['planner', 'mydata', 'feeds', 'games', 'shop'].map((p) => C.painting(p, 'evening', false)),
    ['shade', 'sea', 'street', 'night', 'market']);
});
test('lettering stays in its box', () => {
  assert.deepEqual(C.wrap('Reading about the history of public health', 16, 2), ['Reading about', 'the history of…']);
  assert.deepEqual(C.wrap('Donaudampfschifffahrtsgesellschaft', 16, 2), ['Donaudampfschif…']);
  assert.deepEqual(C.wrap('', 16, 2), []);
  const svg = C.letters(['A <b> & "C"'], { width: 300, size: 80 });
  assert.ok(!svg.includes('<b>')); assert.ok(!/NaN|undefined/.test(svg));
  for (const m of svg.matchAll(/textLength="([\d.]+)"/g)) assert.ok(+m[1] <= 300);
});
test('the sentence about the day', () => {
  assert.equal(C.daySentence({ next: { name: 'Appie', at: at(17) }, dryUntil: at(18, 25), late: 0 }), 'Appie at 17:00, and dry until 18:25.');
  assert.equal(C.daySentence({ next: null, dryUntil: null, late: 2 }), '2 deadlines are late.');
  assert.equal(C.daySentence({ next: null, late: 1 }), '1 deadline is late.');
  assert.equal(C.daySentence({ next: null, rainFrom: at(15), late: 0 }), 'Nothing planned. Rain from 15:00.');
  assert.equal(C.daySentence({}), 'Nothing planned today.');
});

// ---------- The room ----------
test('the room shows the real day', () => {
  const r = C.roomState({ code: 61, next: { name: 'Appie', at: at(17), leave: at(16, 35) }, steps: 6234, tasks: 9, late: 2, layers: ['christmas'] });
  assert.deepEqual(r, { sky: 'rain', monitor: ['APPIE', '17:00', 'GO 16:35'], trees: 6, white: 4, red: 2, bubble: '2 deadlines are late.', holiday: 'christmas' });
  const e = C.roomState({});
  assert.deepEqual(e, { sky: 'clouds', monitor: ['FREE'], trees: 0, white: 0, red: 0, bubble: '', holiday: null });
  assert.equal(C.roomState({ late: 2, focus: 'work' }).bubble, '');
  assert.equal(C.roomState({ late: 2, focus: 'pause' }).bubble, 'Break. Look outside.');
  assert.ok(C.roomState({ next: { name: 'A very long appointment name', at: at(9) } }).monitor[0].length <= 10);
  assert.equal(C.roomState({ now: at(16, 20), next: { name: 'Appie', at: at(17), leave: at(16, 35) } }).bubble, 'Leave at 16:35.');
  assert.deepEqual([0, 3, 45, 71, 80, 86, 95].map((code) => C.roomState({ code }).sky), ['clear', 'clouds', 'fog', 'snow', 'rain', 'snow', 'storm']);
});

// ---------- Days on the timeline ----------
test('which days are shown', () => {
  const d = (n) => new Date(2026, 11, n).getTime();
  assert.deepEqual(C.shownDays({ view: 'three', now: at(23, 59), offset: 0 }), [d(15), d(16), d(17)]);
  assert.equal(C.shownDays({ view: 'three', now: d(16), offset: 0 })[0], d(16));
  assert.equal(C.shownDays({ view: 'week', now: at(12), offset: 0 })[0], d(14));
  assert.equal(C.shownDays({ view: 'week', now: at(12), offset: 1 }).length, 7);
  assert.deepEqual(C.shownDays({ view: 'day', now: at(12), offset: -1 }), [d(14)]);
  const dst = C.shownDays({ view: 'three', now: new Date(2027, 2, 27, 12).getTime(), offset: 0 });
  assert.deepEqual(dst.map((t) => new Date(t).getHours()), [0, 0, 0]);
});

// ---------- Data and Feeds ----------
test('one big fact', () => {
  assert.deepEqual(C.facts({ films: 92, visits: null, videos: 0 }, 'this year'), [{ big: '92 FILMS', small: 'Watched this year.' }]);
  assert.deepEqual(C.facts({ films: 1 }, 'this month')[0], { big: '1 FILM', small: 'Watched this month.' });
  assert.equal(C.facts({ videos: 12345 }, '')[0].big, '12,345 VIDEOS');
  assert.equal(C.facts({ videos: 5 }, '')[0].small, 'Watched on YouTube.');
  assert.deepEqual(C.facts({}, 'this year'), []);
});
test('cover story', () => {
  const a = { title: 'A', img: 'x', time: '2026-12-15T10:00:00Z' }, b = { title: 'B', time: '2026-12-15T12:00:00Z' }, c = { title: 'C', img: 'y' };
  assert.equal(C.cover([c, b, a]).title, 'A'); assert.equal(C.cover([c]).title, 'C');
  assert.equal(C.cover([b]), null); assert.equal(C.cover([]), null);
});
test('the next appointment today', () => {
  const ev = (title, h, o = {}) => ({ title, start: at(h), end: at(h + 1), ...o }), isAH = (e) => /^AH/.test(e.title);
  const list = [ev('Quiz [X1]', 13, { canvas: true }), ev('Birthday', 0, { allDay: true }), ev('ESSB-1 - Statistics and Methods', 14), ev('AH Somewhere', 17), ev('Tomorrow', 30)];
  assert.deepEqual(C.nextUp(list, at(12), { isAH, bikeMin: 25 }), { name: 'Statistics and Methods', at: at(14), ev: list[2] });
  assert.deepEqual(C.nextUp(list, at(15), { isAH, bikeMin: 25 }), { name: 'Appie', at: at(17), leave: at(16, 35), ev: list[3] });
  assert.equal(C.nextUp(list, at(18), { isAH }), null); assert.equal(C.nextUp(undefined, at(18), { isAH }), null);
  assert.equal(C.nextUp([ev('FORMULA 1 GRAND PRIX - Race', 14)], at(12), { isAH }).name, 'Formula 1');
});
