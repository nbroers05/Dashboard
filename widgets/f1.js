'use strict';

// Countdown to the next F1 session via the Jolpica API (successor of Ergast).
// Circuit-omtrek: bacinger/f1-circuits (MIT-licentie). Vlag: flagcdn.com.
DASH.widget('w-f1', (card, body, guard) => {
  const { h, store, fmtTime, fmtDay } = DASH;
  const KEY = 'f1.schedule.v2';
  const CIRCUITS = 'https://cdn.jsdelivr.net/gh/bacinger/f1-circuits@master/f1-circuits.geojson';
  const SESSIONS = [
    ['FirstPractice', 'Practice 1', 60],
    ['SecondPractice', 'Practice 2', 60],
    ['ThirdPractice', 'Practice 3', 60],
    ['SprintQualifying', 'Sprint qualifying', 45],
    ['SprintShootout', 'Sprint qualifying', 45],
    ['Sprint', 'Sprint', 45],
    ['Qualifying', 'Qualifying', 60],
  ];
  // Fallback when the circuit isn't in the set
  const COUNTRY = {
    Australia: 'au', Bahrain: 'bh', China: 'cn', Japan: 'jp', 'Saudi Arabia': 'sa', USA: 'us', 'United States': 'us',
    Italy: 'it', Monaco: 'mc', Spain: 'es', Canada: 'ca', Austria: 'at', UK: 'gb', 'United Kingdom': 'gb', Hungary: 'hu',
    Belgium: 'be', Netherlands: 'nl', Azerbaijan: 'az', Singapore: 'sg', Mexico: 'mx', Brazil: 'br', Qatar: 'qa', UAE: 'ae',
    'United Arab Emirates': 'ae', Portugal: 'pt', France: 'fr', Germany: 'de', Turkey: 'tr',
  };

  let sessions = [];
  let circuits = null;
  let countdown = null;

  function toSessions(races) {
    const out = [];
    for (const r of races) {
      const gp = r.raceName.replace(/\s*Grand Prix$/i, '');
      const loc = r.Circuit.Location || {};
      const base = { gp, circuit: r.Circuit.circuitName, country: loc.country, lat: +loc.lat, lon: +loc.long };
      const add = (obj, name, min) => {
        if (!obj || !obj.date) return;
        const start = Date.parse(`${obj.date}T${obj.time || '12:00:00Z'}`);
        out.push({ ...base, name, start, end: start + min * 60000 });
      };
      for (const [k, name, min] of SESSIONS) add(r[k], name, min);
      add(r, 'Race', 120);
    }
    return out.sort((a, b) => a.start - b.start);
  }

  async function fetchYear(year) {
    const data = await DASH.getJSON(`https://api.jolpi.ca/ergast/f1/${year}/races/?format=json&limit=100`);
    return toSessions(data.MRData.RaceTable.Races || []);
  }

  const load = guard(async () => {
    const cached = store.get(KEY);
    if (cached && Date.now() - cached.at < 6 * 3600000) sessions = cached.sessions;
    else {
      try {
        const year = new Date().getFullYear();
        sessions = await fetchYear(year);
        if (!sessions.some((s) => s.end > Date.now())) sessions = sessions.concat(await fetchYear(year + 1));
        store.set(KEY, { at: Date.now(), sessions });
      } catch (e) {
        if (!cached) { setTimeout(load, 5 * 60000); throw e; }   // nothing to show yet: sooner than the hourly round
        sessions = cached.sessions;
      }
    }
    render();
    // Load the circuit shapes separately: if that fails, the rest simply stays
    if (!circuits) {
      DASH.getJSON(CIRCUITS).then((g) => { circuits = g.features || []; render(); }).catch(() => {});
    }
  });

  // The circuit closest to the race's coordinates (within ±30 km)
  function findCircuit(s) {
    if (!circuits || !Number.isFinite(s.lat)) return null;
    let best = null, bestD = Infinity;
    for (const f of circuits) {
      const pts = f.geometry.type === 'LineString' ? f.geometry.coordinates : f.geometry.coordinates.flat();
      const [lon, lat] = pts.reduce((a, p) => [a[0] + p[0] / pts.length, a[1] + p[1] / pts.length], [0, 0]);
      const d = Math.hypot((lon - s.lon) * Math.cos(lat * Math.PI / 180), lat - s.lat);
      if (d < bestD) { bestD = d; best = { f, pts }; }
    }
    return bestD < 0.3 ? best : null;
  }

  function trackSvg(pts) {
    const lat0 = pts[0][1] * Math.PI / 180;
    const xy = pts.map(([lon, lat]) => [lon * Math.cos(lat0), -lat]);
    const xs = xy.map((p) => p[0]), ys = xy.map((p) => p[1]);
    const minX = Math.min(...xs), minY = Math.min(...ys);
    const w = Math.max(...xs) - minX, hgt = Math.max(...ys) - minY;
    const S = 200 / Math.max(w, hgt);
    const pad = 10;
    const vw = w * S + pad * 2, vh = hgt * S + pad * 2;
    const d = xy.map((p, i) => `${i ? 'L' : 'M'}${((p[0] - minX) * S + pad).toFixed(1)} ${((p[1] - minY) * S + pad).toFixed(1)}`).join(' ') + 'Z';
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${vw.toFixed(0)} ${vh.toFixed(0)}`);
    svg.setAttribute('role', 'img');
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', d);
    const start = document.createElementNS(NS, 'circle');
    start.setAttribute('cx', ((xy[0][0] - minX) * S + pad).toFixed(1));
    start.setAttribute('cy', ((xy[0][1] - minY) * S + pad).toFixed(1));
    start.setAttribute('r', 5);
    svg.append(path, start);
    return svg;
  }

  // Notification when the next session starts within an hour (or is running now)
  function f1Alert() {
    const now = Date.now();
    const s = sessions.find((x) => x.end > now);
    if (!s || s.start - now > 3600000) return DASH.alert('f1', null);
    const live = s.start <= now;
    const min = Math.max(1, Math.round((s.start - now) / 60000));
    DASH.alert('f1', {
      level: live ? 'info' : 'warn',
      icon: '🏎️',
      text: live ? `${s.name} is running` : `${s.name} starts in ${min} min`,
      sub: `GP ${s.gp} · ${fmtTime(s.start)}`,
    });
  }
  DASH.every(60 * 1000, guard(f1Alert));

  // ---------- After the race: results and standings until the next session (usually FP1 of the next GP) ----------
  const RKEY = 'f1.results';
  const NAT = {
    Dutch: 'nl', British: 'gb', German: 'de', Spanish: 'es', French: 'fr', Italian: 'it', Monegasque: 'mc', Australian: 'au',
    Mexican: 'mx', Canadian: 'ca', Finnish: 'fi', Danish: 'dk', Thai: 'th', Japanese: 'jp', Chinese: 'cn', American: 'us',
    Brazilian: 'br', 'New Zealander': 'nz', Argentine: 'ar', Argentinian: 'ar', Swiss: 'ch', Austrian: 'at', Belgian: 'be',
    Polish: 'pl', Russian: 'ru', Swedish: 'se', Estonian: 'ee', Indian: 'in', Irish: 'ie',
  };
  let results = store.get(RKEY);   // { raceStart, race, at, top: [...], standings: [...] }
  // The last session that's already over: a race? Then we show the results instead of the countdown
  const lastRace = (now) => {
    const prev = sessions.filter((x) => x.end <= now).pop();
    return prev && prev.name === 'Race' && now - prev.end < 3 * 86400000 ? prev : null;   // results for 3 days, then the countdown
  };
  async function loadResults(race) {
    const cached = store.get(RKEY);
    if (cached && cached.raceStart === race.start && cached.top.length && cached.standings.length && Date.now() - cached.at < 6 * 3600000) return cached;
    const [r, st] = await Promise.all([
      DASH.getJSON('https://api.jolpi.ca/ergast/f1/current/last/results/?format=json'),
      DASH.getJSON('https://api.jolpi.ca/ergast/f1/current/driverStandings/?format=json'),
    ]);
    const rr = (r.MRData.RaceTable.Races || [])[0];
    const sl = (st.MRData.StandingsTable.StandingsLists || [])[0];
    // The API still has the previous race (results not processed yet): then the countdown a bit longer
    if (!rr || Math.abs(Date.parse(`${rr.date}T${rr.time || '12:00:00Z'}`) - race.start) > 86400000) return null;
    const driver = (d) => ({ code: d.code || d.familyName.slice(0, 3).toUpperCase(), name: `${d.givenName} ${d.familyName}`, last: d.familyName, flag: NAT[d.nationality] || null });
    const out = {
      raceStart: race.start,
      at: Date.now(),
      race: rr.raceName.replace(/\s*Grand Prix$/i, ''),
      top: rr.Results.slice(0, 10).map((x) => ({ pos: +x.position, ...driver(x.Driver), team: x.Constructor.name, gap: x.Time ? x.Time.time : x.status })),
      standings: sl ? sl.DriverStandings.slice(0, 5).map((x) => ({ pos: +x.position, points: +x.points, ...driver(x.Driver) })) : [],
    };
    store.set(RKEY, out);
    return out;
  }
  const flag = (code, cls) => DASH.img(code ? `https://flagcdn.com/w80/${code}.png` : null, cls, code ? code.toUpperCase() : '');

  function renderResults(res, next) {
    clearInterval(countdown);
    const head = h('div', 'w-row');
    const t = h('div');
    t.style.minWidth = '0';
    t.append(h('div', 'w-mid', `Results GP ${res.race}`), h('div', 'w-sub', next ? `Next: ${next.name} GP ${next.gp} · ${fmtDay(next.start)} ${fmtTime(next.start)}` : 'Last race of the season'));
    head.append(t);
    const podium = h('div', 'f1-podium');
    for (const d of res.top.slice(0, 3)) {
      const p = h('div', `f1-pod p${d.pos}`);
      p.title = `${d.pos}. ${d.name} (${d.team}) · ${d.gap}`;
      p.append(h('span', 'f1-pos', String(d.pos)), flag(d.flag, 'f1-dflag'), h('b', null, d.last), h('span', 'w-sub', d.pos === 1 ? d.team : d.gap));
      podium.append(p);
    }
    const rest = h('ol', 'f1-rest');
    rest.start = 4;
    for (const d of res.top.slice(3, 10)) {
      const li = h('li');
      li.title = `${d.pos}. ${d.name} (${d.team}) · ${d.gap}`;
      li.append(h('span', 'f1-n', String(d.pos)), flag(d.flag, 'f1-sflag'), h('span', null, d.code));
      rest.append(li);
    }
    const champ = h('div', 'f1-champ');
    champ.append(h('p', 'f1-champ-head', 'Championship'));
    for (const d of res.standings) {
      const row = h('div', 'f1-champ-row');
      row.append(h('span', 'f1-n', String(d.pos)), flag(d.flag, 'f1-sflag'), h('span', 'f1-champ-name', d.last), h('b', null, `${d.points}`));
      champ.append(row);
    }
    const foot = h('div', 'w-row');
    const vbtn = h('button', 'w-btn', '▶ Stream');
    vbtn.onclick = openVideo;
    foot.append(h('span', 'w-sub', 'Results until the next session'), vbtn);
    body.replaceChildren(head, podium, rest, champ, foot);
    body.classList.add('f1-res');
    // At the moment the next session starts: back to the countdown
    if (next) countdown = setTimeout(guard(render), Math.min(next.start - Date.now(), 2 ** 31 - 1));
  }

  // Off-season: the season's last race is over and the next session (if known) is more than 2 weeks away.
  // Then the whole tile hides; the hourly reload brings it back 2 weeks before next season's first session.
  const SHOW_BEFORE = 14 * 86400000;
  const year = (t) => new Date(t).getUTCFullYear();
  function offSeason(now, next) {
    if (next && next.start - now <= SHOW_BEFORE) return false;
    const prev = sessions.filter((x) => x.end <= now).pop();
    return !prev || !next || year(prev.start) !== year(next.start);
  }

  function render() {
    const now = Date.now();
    const s = sessions.find((x) => x.end > now);
    f1Alert();
    clearInterval(countdown);
    clearTimeout(countdown);
    body.classList.remove('f1-res');
    const off = offSeason(now, s);
    card.classList.toggle('f1-off', off);   // a class, not [hidden]: the phone's media filter sets hidden itself
    if (off) return;
    const race = lastRace(now);
    if (race && (!s || s.start > now)) {
      if (results && results.raceStart === race.start) return renderResults(results, s);
      loadResults(race).then((res) => {
        if (!res) return setTimeout(guard(render), 15 * 60000);   // no results yet: again in a quarter of an hour
        results = res;
        render();
      }).catch((e) => console.warn('[f1] uitslag', e));
    }
    if (!s) {
      body.replaceChildren(h('p', 'w-note', 'No more sessions planned. See you next season!'));
      return;
    }
    const live = s.start <= now;
    const match = findCircuit(s);
    const code = match ? match.f.properties.id.slice(0, 2) : COUNTRY[s.country];

    const head = h('div', 'f1-head');
    head.append(DASH.img(code ? `https://flagcdn.com/w320/${code}.png` : null, 'f1-flag', code ? code.toUpperCase() : '🏁'));
    const txt = h('div');
    txt.style.minWidth = '0';
    txt.append(h('div', 'w-mid', `GP ${s.gp}`), h('div', 'w-sub', `${s.name} · ${fmtDay(s.start)} ${fmtTime(s.start)}`));
    head.append(txt);

    const track = h('div', 'f1-track');
    if (match) {
      const svg = trackSvg(match.pts);
      svg.setAttribute('aria-label', match.f.properties.Name);
      track.append(svg);
      track.title = match.f.properties.Name;
    }

    const foot = h('div', 'w-row');
    const count = h('div', 'f1-count');
    foot.append(count);
    if (live) foot.append(h('span', 'w-pill live', 'Running now'));
    const vbtn = h('button', 'w-btn', '▶ Stream');
    vbtn.onclick = openVideo;
    foot.append(vbtn);
    body.replaceChildren(head, track, foot);

    // "3d 4h 35min"; seconds only on the day itself (or during the session)
    const tick = () => {
      const target = live ? s.end : s.start;
      const ms = target - Date.now();
      if (ms <= 0) return render();
      const sameDay = DASH.startOfDay(target) === DASH.startOfDay(Date.now());
      const d = Math.floor(ms / 86400000);
      const hh = Math.floor(ms / 3600000) % 24;
      const mm = Math.floor(ms / 60000) % 60;
      const ss = Math.floor(ms / 1000) % 60;
      const units = [];
      if (d) units.push([d, 'd']);
      if (d || hh) units.push([hh, 'h']);
      units.push([mm, 'min']);
      if (sameDay || live) units.push([ss, 's']);
      const parts = live ? [h('small', null, 'left ')] : [];
      for (const [v, u] of units) parts.push(document.createTextNode(v), h('small', null, u), document.createTextNode(' '));
      count.replaceChildren(...parts);
    };
    tick();
    countdown = setInterval(guard(tick), 1000);
  }

  // ---------- Stream-pop-up ----------
  // Paste a link or an embed code; it's remembered in this browser.
  const VKEY = 'f1.stream';
  let pop = null;

  // Link or embed code → a safe embed URL. We make the iframe ourselves; pasted code is never run as-is.
  function toEmbed(input) {
    let s = input.trim();
    const iframe = s.match(/<iframe[^>]*\ssrc=["']([^"']+)["']/i);
    if (iframe) s = iframe[1].replace(/&amp;/g, '&');
    let u;
    try { u = new URL(s); } catch { return null; }
    if (u.protocol !== 'https:') return null;
    const host = u.hostname.replace(/^www\.|^m\./, '');
    let m;
    if (host === 'youtu.be') return `https://www.youtube.com/embed/${u.pathname.slice(1)}${start(u)}`;
    if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      if (u.searchParams.get('v')) return `https://www.youtube.com/embed/${u.searchParams.get('v')}${start(u)}`;
      if ((m = u.pathname.match(/^\/(shorts|live)\/([\w-]+)/))) return `https://www.youtube.com/embed/${m[2]}`;
      if (u.pathname === '/playlist' && u.searchParams.get('list')) return `https://www.youtube.com/embed/videoseries?list=${u.searchParams.get('list')}`;
      if (u.pathname.startsWith('/embed/')) return u.href;
    }
    if (host === 'vimeo.com' && (m = u.pathname.match(/^\/(\d+)/))) return `https://player.vimeo.com/video/${m[1]}`;
    if (host === 'twitch.tv') {
      const parent = location.hostname;
      if ((m = u.pathname.match(/^\/videos\/(\d+)/))) return `https://player.twitch.tv/?video=${m[1]}&parent=${parent}`;
      if ((m = u.pathname.match(/^\/([\w]+)\/?$/))) return `https://player.twitch.tv/?channel=${m[1]}&parent=${parent}`;
    }
    return u.href; // other sites: the link itself (works if that site allows embedding)
  }
  function start(u) {
    const t = u.searchParams.get('t') || u.searchParams.get('start');
    if (!t) return '';
    const sec = /^\d+$/.test(t) ? t : String((+(t.match(/(\d+)h/) || [0, 0])[1]) * 3600 + (+(t.match(/(\d+)m/) || [0, 0])[1]) * 60 + (+(t.match(/(\d+)s/) || [0, 0])[1]));
    return `?start=${sec}`;
  }

  function openVideo() {
    if (!pop) buildVideo();
    pop.show();
    pop.open();
  }

  function buildVideo() {
    pop = DASH.panel('Stream', 'var(--c-f1)');
    pop.dialog.classList.add('panel-wide');
    const wrap = h('div', 'vid-body');
    const stage = h('div', 'vid-stage');
    const own = h('form', 'vid-own');
    const area = h('input');
    area.placeholder = 'Paste a link (YouTube, Vimeo, Twitch) or an embed code (<iframe …>)';
    area.setAttribute('aria-label', 'Link or embed code');
    const save = h('button', 'w-btn', 'Play');
    const clear = h('button', 'w-btn ghost', 'Clear');
    clear.type = 'button';
    const msg = h('span', 'vid-msg');
    own.append(area, save, clear, msg);
    wrap.append(stage, own);
    pop.body.append(wrap);

    const state = () => store.get(VKEY) || { src: null, input: '' };
    function frame(src) {
      const f = h('iframe', 'vid-frame');
      f.src = src;
      f.title = 'F1-video';
      f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
      f.allowFullscreen = true;
      f.referrerPolicy = 'strict-origin-when-cross-origin';
      return f;
    }
    function draw() {
      const s = state();
      area.value = s.input || '';
      if (s.src) stage.replaceChildren(frame(s.src));
      else stage.replaceChildren(h('div', 'vid-empty', 'Paste a link or embed code below and click Play.'));
    }
    own.onsubmit = (e) => {
      e.preventDefault();
      const src = toEmbed(area.value);
      if (!src) { msg.textContent = 'Not a valid https link or embed code.'; msg.className = 'vid-msg bad'; return; }
      msg.textContent = '';
      store.set(VKEY, { src, input: area.value.trim() });
      draw();
    };
    clear.onclick = () => { store.set(VKEY, { src: null, input: '' }); msg.textContent = ''; draw(); };
    // Close = stop the video
    pop.dialog.addEventListener('close', () => stage.replaceChildren());
    pop.show = draw;
  }

  DASH.every(60 * 60 * 1000, load);
  load();
});
