'use strict';

// Painted: Focus full screen and the date in Minimal mode.
// Focus: opens when a session starts in this tab (and after a reload while one runs): the painting, a huge timer, the one task and
// the room. "Back to the dashboard" (or Esc) only hides it: the timer runs on in the Focus button, which opens it again.
// focus.js keeps the time; this file only shows it. DASH_MODES.focus(open).
window.DASH_MODES = (() => {
  if (!DASH_LOOK.on) return null;
  const { h } = DASH, C = DASH_LOOK_CORE;
  const F = () => window.DASH_FOCUS, st = () => (F() ? F().state() : null);
  const mmss = () => F().left();
  const label = document.querySelector('.tb-focus .pt-btn-lbl');
  const AWAY = 'focus.away';   // you went back to the dashboard: a reload doesn't open it again
  const away = (v) => { try { if (v === undefined) return sessionStorage.getItem(AWAY) === '1'; sessionStorage.setItem(AWAY, v ? '1' : '0'); } catch { return false; } };

  const el = h('section', 'pt-focus');
  el.hidden = true;
  el.setAttribute('aria-label', 'Focus');
  const timer = h('div', 'pt-fo-time'), card = h('div', 'card pt-fo-card'), slot = h('div', 'pt-fo-room');
  timer.setAttribute('role', 'timer');
  const round = h('p', 'pt-fo-round'), what = h('h2', 'pt-fo-what'), txt = h('div', 'pt-fo-txt'), btns = h('div', 'pt-fo-btns');
  const button = (text, cls, fn) => { const b = h('button', `w-btn ${cls}`, text); b.type = 'button'; b.onclick = fn; return b; };
  const pause = button('Pause', 'main', () => { const s = st(); if (s) F()[s.pausedAt ? 'resume' : 'pause'](); });
  const done = button('Finished', 'ghost', () => F().finish());
  const stop = button('Stop', 'ghost', () => F().stop());
  const back = button('Back to the dashboard', 'ghost pt-fo-back', () => focus(false));
  txt.append(round, what);
  btns.append(pause, stop, done);
  card.append(txt, btns);
  el.append(timer, card, slot, back);
  document.body.append(el);

  let home = null, tick = null, shown = '', prev = null;
  function draw() {
    const s = st();
    if (label) label.textContent = s ? `${s.pausedAt ? 'Paused ' : s.phase === 'pause' ? 'Break ' : ''}${mmss()}` : 'Focus';
    if (el.hidden) return;
    if (!s) return focus(false);
    const t = mmss();
    if (t !== shown) { shown = t; timer.innerHTML = C.letters([t], { width: 1150, size: 420, fit: [...t].length > 5 ? 0.4 : 0.5 }); }
    const brk = s.phase === 'pause';
    round.textContent = s.pausedAt ? 'Paused' : brk ? `Break, then round ${s.round + 1} of ${s.rounds}` : `Round ${s.round} of ${s.rounds}`;
    what.textContent = brk ? 'Stand up for a moment' : s.task ? s.task.text : 'Focus';
    pause.textContent = s.pausedAt ? 'Resume' : 'Pause';
    done.hidden = !s.task;
  }
  // The room moves into the focus screen and back to its own place on Today
  function moveRoom(into) {
    const room = window.DASH_ROOM && DASH_ROOM.el;
    if (!room) return;
    if (into) {
      if (innerWidth <= 700 || slot.contains(room) || !room.parentNode) return;
      home = document.createComment('room');
      room.replaceWith(home);
      slot.append(room);
    } else if (home) {
      home.replaceWith(room);
      home = null;
    } else return;
    DASH_ROOM.size();
  }
  function focus(open) {
    if (open && !st()) return;
    if (open === !el.hidden) return;
    el.hidden = !open;
    document.body.classList.toggle('focus-full', open);
    if (st()) away(!open);
    shown = '';
    moveRoom(open);
    draw();
    if (open) pause.focus({ preventScroll: true });
    else document.querySelector('.tb-focus')?.focus({ preventScroll: true });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || el.hidden || document.querySelector('dialog[open]')) return;
    e.stopImmediatePropagation();
    focus(false);
  }, true);

  let first = true;
  window.addEventListener('dash:focus', () => {
    const s = st();
    clearInterval(tick);
    if (s) tick = setInterval(draw, 500);
    // Running already when the page loads: open it again, unless you had gone back
    if (first && s && !away() && !document.body.classList.contains('minimal')) setTimeout(() => focus(true), 0);
    first = false;
    if (prev && !s) focus(false);
    prev = s;
    draw();
  });
  // The room is made later than this file: get it when it's there
  window.addEventListener('load', () => setTimeout(() => { if (!el.hidden) moveRoom(true); }, 1500));
  window.addEventListener('dash:layout', () => { if (!el.hidden) setTimeout(() => moveRoom(true), 100); });

  // ---------- Minimal mode: the date on the tile, next to the search field ----------
  const date = h('b', 'pt-min-date');
  document.querySelector('.pt-strip')?.prepend(date);
  const today = () => { date.textContent = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }); };
  today();
  DASH.every(30 * 1000, today);

  return { focus };
})();
