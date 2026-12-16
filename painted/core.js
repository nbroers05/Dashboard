'use strict';

// Painted (the new style, since 1.19.0): all logic without any page code, so it can be tested with
//   node --test tests/*.test.js
// Design: "Claude eigen mapje/design-language/DESIGN.md" (outside this repo).
globalThis.DASH_LOOK_CORE = (() => {
  // Which style: the link (?style=) wins, then what is saved; without a saved choice Painted.
  // styleV 3 = chosen since Painted is the standard (1.28.0); from before that only Legacy counts as a choice. Same rule in the head of index.html
  function readStyle(saved, urlStyle) {
    if (['painted', 'housestyle', 'legacy'].includes(urlStyle)) return urlStyle;
    const s = saved || {};
    return (s.styleV === 3 && s.style === 'housestyle') || (s.styleV >= 2 && s.style === 'legacy') ? s.style : 'painted';
  }

  // ---------- Time ----------
  const pad = (n) => String(n).padStart(2, '0');
  const hhmm = (t) => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const day = (d, n = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime();
  // Evening = everything between sunset and the next sunrise
  function dayPart(now, { rise, set }) {
    if (now < rise || now >= set) return 'evening';
    return now < new Date(now).setHours(12, 0, 0, 0) ? 'morning' : 'afternoon';
  }
  const unit = (part) => (part === 'evening' ? 'red' : 'blue');   // Unit 00 by day, Unit 02 at night

  // ---------- Paintings ----------
  const TODAY = { morning: 'field', afternoon: 'clouds', evening: 'water' };
  const FIXED = { planner: 'shade', mydata: 'sea', feeds: 'street', games: 'night', shop: 'market' };
  const painting = (page, part, wide) => `${FIXED[page] || TODAY[part]}${wide ? '-wide' : ''}`;

  // ---------- Lettering ----------
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // Lines of at most perLine characters; what doesn't fit ends in "…"
  function wrap(text, perLine, maxLines) {
    const words = String(text || '').trim().split(/\s+/).filter(Boolean), out = [];
    const cut = (t) => `${t.slice(0, perLine - 1).replace(/[\s.,;:–-]+$/, '')}…`;
    for (let i = 0; i < words.length; i++) {
      const line = out.length ? out[out.length - 1] : null;
      if (line != null && `${line} ${words[i]}`.length <= perLine) { out[out.length - 1] += ` ${words[i]}`; continue; }
      if (out.length === maxLines) { out[out.length - 1] = line.length < perLine ? `${line}…` : cut(line); return out; }
      if (words[i].length > perLine) { out.push(cut(words[i])); return out; }
      out.push(words[i]);
    }
    return out;
  }
  // Squeezed serif capitals like a title card, as SVG. width = the widest a line may get, size = letter height.
  // Short words keep their natural narrow width, so they aren't stretched; long ones are squeezed to fit.
  function letters(lines, { width, size, lead = 0.86, fit = 0.5 }) {
    const list = lines.map(String).filter(Boolean);
    const len = (t) => Math.min(width, [...t].length * size * fit);
    const w = Math.ceil(Math.max(1, ...list.map(len))), h = Math.ceil(size * (0.76 + lead * Math.max(0, list.length - 1)));
    return `<svg class="pt-letters" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" fill="currentColor" role="img" aria-label="${esc(list.join(' '))}">${list.map((t, i) =>
      `<text x="0" y="${(size * (0.74 + lead * i)).toFixed(1)}" font-size="${size}" textLength="${len(t).toFixed(1)}" lengthAdjust="spacingAndGlyphs">${esc(t)}</text>`).join('')}</svg>`;
  }

  // ---------- The next appointment today ----------
  // Nothing more to come, but something going on right now: that one, with `until` = when it ends.
  // Not all-day events and not deadlines. bikeMin = minutes of cycling to AH, for "leave at".
  function nextUp(events, now, { isAH = () => false, bikeMin = 0 } = {}) {
    const end = day(new Date(now), 1);
    const timed = (events || []).filter((x) => !x.allDay && !x.canvas).sort((a, b) => a.start - b.start);
    const e = timed.find((x) => x.start > now && x.start < end);
    if (!e) {
      const on = timed.filter((x) => x.start <= now && x.end > now && x.end - now < 24 * 3600000).pop();
      return on ? { name: nameOf(on, isAH), at: on.start, until: on.end, ev: on } : null;
    }
    return { name: nameOf(e, isAH), at: e.start, ...(isAH(e) && bikeMin ? { leave: e.start - bikeMin * 60000 } : {}), ev: e };
  }
  function nameOf(e, isAH) {
    if (isAH(e)) return 'Appie';
    const title = String(e.title || '').trim();
    if (/formula\s*1|\bf1\b|grand prix/i.test(title)) return 'Formula 1';
    const m = title.match(/^\S*\d\S*(?:\s*\/\s*\S+)*\s+[-–]\s+(.+)$/);   // "CODE123 - Name" → Name
    return wrap(m ? m[1] : title || 'Something', 28, 1)[0];
  }

  // ---------- Sentences ----------
  const lateText = (n) => (n === 1 ? '1 deadline is late.' : `${n} deadlines are late.`);
  // agenda: 'off' (not linked) or 'loading'; nothing when it is there
  function daySentence({ next, dryUntil, rainFrom, late, agenda } = {}) {
    if (next) return `${next.name} ${next.until ? `until ${hhmm(next.until)}` : `at ${hhmm(next.at)}`}${rainFrom ? `, and rain from ${hhmm(rainFrom)}` : dryUntil ? `, and dry until ${hhmm(dryUntil)}` : ''}.`;
    if (late) return lateText(late);
    if (agenda) return agenda === 'off' ? 'The agenda isn’t linked.' : 'The agenda is loading.';
    if (rainFrom) return `Nothing planned. Rain from ${hhmm(rainFrom)}.`;
    if (dryUntil) return `Nothing planned, and dry until ${hhmm(dryUntil)}.`;
    return 'Nothing planned today.';
  }

  // ---------- The room ----------
  // WMO weather code (Open-Meteo) → what you see through the window
  function sky(code) {
    if (code == null) return 'clouds';
    if (code <= 1) return 'clear';
    if (code <= 3) return 'clouds';
    if (code <= 48) return 'fog';
    if (code >= 95) return 'storm';
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
    return 'rain';
  }
  const HOLIDAYS = ['sinterklaas', 'christmas', 'newyear', 'halloween', 'kingsday', 'birthday', 'winter'];
  function roomState({ code, next, steps, tasks, late, layers, focus, now, agenda } = {}) {
    const cap = (n, max) => Math.max(0, Math.min(max, Math.floor(n || 0)));
    let bubble = '';
    if (focus === 'pause') bubble = 'Break. Look outside.';
    else if (focus) bubble = '';
    else if (late) bubble = lateText(late);
    else if (next && next.leave && now && next.leave > now && next.leave - now <= 30 * 60000) bubble = `Leave at ${hhmm(next.leave)}.`;
    return {
      sky: sky(code),
      monitor: !next ? [agenda === 'off' ? 'NO AGENDA' : agenda ? '...' : 'FREE'] : next.until ? [`${String(next.name).toUpperCase().slice(0, 10).trim()} UNTIL`, hhmm(next.until)]
        : [String(next.name).toUpperCase().slice(0, 10).trim(), hhmm(next.at), ...(next.leave ? [`GO ${hhmm(next.leave)}`] : [])],
      trees: cap((steps || 0) / 1000, 6), white: cap(tasks, 4), red: cap(late, 2), bubble,
      holiday: HOLIDAYS.find((x) => (layers || []).includes(x)) || null,
    };
  }

  // ---------- Days on the timeline ----------
  // Local dates, not steps of 24 hours: a day is 23 or 25 hours long when the clock changes
  function shownDays({ view, now, offset = 0 }) {
    const d = new Date(now);
    if (view === 'day') return [day(d, offset)];
    if (view === 'three') return [0, 1, 2].map((i) => day(d, i));
    const monday = -((d.getDay() + 6) % 7) + offset * 7;
    return Array.from({ length: 7 }, (_, i) => day(d, monday + i));
  }

  // At most `max` rows in a day; when there are more, the last row says how many
  const capped = (list, max) => (list.length <= max ? { show: list, more: 0 } : { show: list.slice(0, max - 1), more: list.length - max + 1 });
  // Height of one hour so the whole day fits in `room`
  const hourHeight = ({ room, over, hours, base }) => (room ? Math.max(base, Math.min(90, Math.floor((room - over) / hours))) : base);

  // ---------- Data: one big statement ----------
  function facts(t, period) {
    const list = [['films', 'FILM', 'Watched'], ['visits', 'PLACE', 'Visited'], ['songs', 'SONG', 'Played'], ['steps', 'STEP', 'Walked'],
      ['ahHours', 'HOUR', 'Worked at Appie'], ['videos', 'VIDEO', 'Watched on YouTube']];
    return list.filter(([k]) => Math.round((t || {})[k] || 0) > 0).map(([k, word, verb]) => {
      const n = Math.round(t[k]);
      return { big: `${n.toLocaleString('en-GB')} ${word}${n === 1 ? '' : 'S'}`, small: `${verb}${period ? ` ${period}` : ''}.` };
    });
  }

  // ---------- Feeds: the newest story with a picture goes on the cover ----------
  const cover = (items) => (items || []).filter((x) => x && x.img).sort((a, b) => (Date.parse(b.time) || 0) - (Date.parse(a.time) || 0))[0] || null;

  return { readStyle, hhmm, dayPart, unit, painting, esc, wrap, letters, nextUp, daySentence, roomState, shownDays, capped, hourHeight, facts, cover };
})();
