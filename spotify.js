'use strict';

(() => {
  const CLIENT_ID = (window.DASHBOARD_CONFIG || {}).spotifyClientId || '';
  const CONFIGURED = CLIENT_ID && !/PLAK_HIER|_HERE/.test(CLIENT_ID);
  const SCOPES = [
    'user-read-currently-playing',
    'user-read-playback-state',
    'user-modify-playback-state',
    'user-library-read',
    'user-library-modify',
    'user-top-read',   // monthly overview (widgets/spotify-top.js); older logins lack this and have to log in again
  ].join(' ');
  const AUTH_URL = 'https://accounts.spotify.com/authorize';
  const TOKEN_URL = 'https://accounts.spotify.com/api/token';
  const API = 'https://api.spotify.com/v1';
  // Must be exactly equal to a Redirect URI in the Spotify dashboard
  const REDIRECT_URI = location.origin + location.pathname.replace(/index\.html$/, '');
  const DEMO = new URLSearchParams(location.search).has('demo');

  // How often we ask Spotify what's playing (ms). In between the bar ticks on locally.
  const POLL_PLAYING = 5000;
  const POLL_PAUSED = 10000;
  const POLL_IDLE = 15000;
  const POLL_ERROR = 20000;

  const KEY = { tokens: 'spotify.tokens', verifier: 'spotify.verifier', state: 'spotify.state' };

  const $ = (id) => document.getElementById(id);
  const card = $('spotify');
  const el = {
    album: $('album'), title: $('title'), artist: $('artist'), cover: $('cover'),
    bar: $('bar'), fill: $('fill'), pos: $('pos'), dur: $('dur'),
    prev: $('prev'), play: $('play'), next: $('next'),
    shuffle: $('shuffle'), repeat: $('repeat'), save: $('save'),
    device: $('device'), devices: $('devices'),
    idleTitle: $('idle-title'), idleMsg: $('idle-msg'), loginMsg: $('login-msg'),
    login: $('login'), toast: $('toast'),
  };

  // ---------- Opslag ----------
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
    del(k) { try { localStorage.removeItem(k); } catch {} },
  };

  class AuthError extends Error {}
  class ApiError extends Error {
    constructor(status, message, reason) { super(message); this.status = status; this.reason = reason; }
  }

  // ---------- Logging in (Authorization Code + PKCE) ----------
  function randomString(len) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    return Array.from(crypto.getRandomValues(new Uint8Array(len)), (x) => chars[x % chars.length]).join('');
  }

  async function codeChallenge(verifier) {
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    return btoa(String.fromCharCode(...new Uint8Array(hash)))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  async function login() {
    const verifier = randomString(64);
    const state = randomString(16);
    store.set(KEY.verifier, verifier);
    store.set(KEY.state, state);
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: CLIENT_ID,
      scope: SCOPES,
      code_challenge_method: 'S256',
      code_challenge: await codeChallenge(verifier),
      redirect_uri: REDIRECT_URI,
      state,
    });
    location.assign(`${AUTH_URL}?${params}`);
  }

  // Return from Spotify after logging in: ?code=... or ?error=...
  async function handleRedirect() {
    const q = new URLSearchParams(location.search);
    const code = q.get('code');
    const error = q.get('error');
    if (!code && !error) return;
    history.replaceState(null, '', REDIRECT_URI);

    if (error) throw new AuthError(error === 'access_denied' ? 'Login cancelled.' : `Login failed (${error}).`);
    if (q.get('state') !== store.get(KEY.state)) throw new AuthError('Login failed, please try again.');

    const verifier = store.get(KEY.verifier);
    store.del(KEY.verifier);
    store.del(KEY.state);
    await tokenRequest({
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT_URI,
      client_id: CLIENT_ID,
      code_verifier: verifier,
    });
  }

  // secret: only for a login from the bundle (vault.js): that key was made with the Client Secret and doesn't expire on use
  async function tokenRequest(params, secret) {
    const res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        ...(secret ? { Authorization: `Basic ${btoa(`${CLIENT_ID}:${secret}`)}` } : {}),
      },
      body: new URLSearchParams(params),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 400 || res.status === 401) {
      throw new AuthError(data.error_description || data.error || 'Login failed.');
    }
    if (!res.ok) throw new ApiError(res.status, data.error_description || 'Token error');
    const old = store.get(KEY.tokens) || {};
    const tokens = {
      access: data.access_token,
      refresh: data.refresh_token || old.refresh,
      expires: Date.now() + data.expires_in * 1000,
      scope: data.scope || old.scope || '',
      ...(secret ? { secret } : {}),
    };
    store.set(KEY.tokens, tokens);
    return tokens;
  }

  let refreshing = null;
  function refreshTokens() {
    if (!refreshing) {
      const t = store.get(KEY.tokens);
      if (!t || !t.refresh) return Promise.reject(new AuthError('Not logged in.'));
      refreshing = tokenRequest(t.secret ? { grant_type: 'refresh_token', refresh_token: t.refresh } : { grant_type: 'refresh_token', refresh_token: t.refresh, client_id: CLIENT_ID }, t.secret)
        .finally(() => { refreshing = null; });
    }
    return refreshing;
  }

  async function accessToken() {
    const t = store.get(KEY.tokens);
    if (!t) throw new AuthError('Not logged in.');
    if (Date.now() > t.expires - 60000) return (await refreshTokens()).access;
    return t.access;
  }

  // ---------- Web API ----------
  let backoffUntil = 0;

  let lastTiming = null;          // { sent, got } of the last GET /me/player: the position belongs to the middle of that
  async function api(method, path, body, retry = true) {
    if (DEMO) return demoApi(method, path);
    const token = await accessToken();
    const sent = Date.now();
    const res = await fetch(API + path, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (method === 'GET' && path.startsWith('/me/player')) lastTiming = { sent, got: Date.now() };
    if (res.status === 401 && retry) {
      await refreshTokens();
      return api(method, path, body, false);
    }
    if (res.status === 429) {
      backoffUntil = Date.now() + (Number(res.headers.get('Retry-After')) || 10) * 1000;
    }
    if (res.status === 204) return null;
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch {}
    if (!res.ok) {
      const err = (data && data.error) || {};
      throw new ApiError(res.status, err.message || res.statusText, err.reason);
    }
    return data;
  }

  // ---------- Toestand ----------
  let playback = null;           // last answer from /me/player
  let base = { progress: 0, at: 0, duration: 0, playing: false };
  let currentTrackId = null;
  let currentCover = null;
  let saved = false;
  let libMode = null;            // 'new' (/me/library) or 'old' (/me/tracks)
  let pollTimer = null;
  let resync = 0;                // number of quick checks after a new track or after starting
  let endPollFired = false;
  let lastSec = -1;
  let dragging = false;

  const position = () => {
    const p = base.playing ? base.progress + (Date.now() - base.at) : base.progress;
    return Math.max(0, Math.min(p, base.duration || 0));
  };

  const fmt = (ms) => {
    const s = Math.floor(ms / 1000);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = String(s % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
  };

  function setState(name) {
    card.dataset.state = name;
  }

  // ---------- Pollen ----------
  function schedule(ms) {
    clearTimeout(pollTimer);
    if (!document.hidden) pollTimer = setTimeout(poll, ms);
  }

  function nextDelay() {
    if (!playback || !playback.item) return POLL_IDLE;
    if (!base.playing) return POLL_PAUSED;
    if (resync > 0) { resync--; return 2000; }   // just a new track or just started: check again quickly
    const left = base.duration - position();
    return Math.max(1500, Math.min(POLL_PLAYING, left + 700));
  }

  async function poll() {
    clearTimeout(pollTimer);
    if (document.hidden) return;
    if (Date.now() < backoffUntil) return schedule(backoffUntil - Date.now());
    try {
      render(await api('GET', '/me/player?additional_types=episode'));
      schedule(nextDelay());
    } catch (e) {
      if (e instanceof AuthError) return authTrouble();
      if (card.dataset.state === 'loading') {
        el.idleTitle.textContent = 'Spotify not reachable';
        el.idleMsg.textContent = e instanceof ApiError ? `Spotify says: ${e.message}` : 'Check your internet connection.';
        setState('idle');
      }
      schedule(POLL_ERROR);
    }
  }

  // ---------- Weergave ----------
  function render(d) {
    playback = d;
    if (!d || !d.item) return renderIdle(d);

    const it = d.item;
    const isEpisode = it.type === 'episode';
    const artists = isEpisode ? (it.show && it.show.publisher) || '' : it.artists.map((a) => a.name).join(', ');

    el.album.textContent = isEpisode ? (it.show && it.show.name) || 'Podcast' : (it.album && it.album.name) || '';
    el.title.textContent = it.name;
    el.title.title = it.name;
    el.artist.textContent = artists;
    el.dur.textContent = fmt(it.duration_ms);
    el.device.textContent = d.device ? `On ${d.device.name}` : '';
    // The page title always stays "Dashboard" (also when music is playing)

    const images = isEpisode ? it.images : it.album && it.album.images;
    setCover(images && images[0] && images[0].url);

    // The position Spotify gives belongs to the moment Spotify got the request, not the moment the answer
    // arrived: the first request (cold connection) can take seconds, and then the lyrics lagged the whole first track.
    const t = lastTiming;
    const at = t && t.got - t.sent < 10000 ? Math.round((t.sent + t.got) / 2) : Date.now();
    const remote = (d.progress_ms || 0) + (d.is_playing ? Date.now() - at : 0);
    // Ignore small differences, otherwise the bar jumps back and forth (stricter right after a new track or start)
    const sameTrack = it.id === currentTrackId;
    const started = base.playing !== d.is_playing;
    const drift = Math.abs(position() - remote);
    if (!sameTrack || started) resync = 2;
    if (!sameTrack || started || drift > (resync > 0 ? 300 : 1200)) {
      base = { progress: d.progress_ms || 0, at: d.is_playing ? at : Date.now(), duration: it.duration_ms, playing: d.is_playing };
    }
    base.duration = it.duration_ms;
    endPollFired = false;

    card.classList.toggle('playing', d.is_playing);
    el.play.setAttribute('aria-label', d.is_playing ? 'Pause' : 'Play');
    el.shuffle.setAttribute('aria-pressed', String(!!d.shuffle_state));
    el.repeat.dataset.mode = d.repeat_state || 'off';

    // Buttons always stay (no jumping layout); what can't be done right now is dimmed, with an explanation on hover
    const dis = (d.actions && d.actions.disallows) || {};
    setOff(el.prev, dis.skipping_prev && dis.seeking, 'Back isn\'t possible right now (Spotify doesn\'t allow it)');
    setOff(el.next, dis.skipping_next, 'Skipping isn\'t possible right now (e.g. during an ad)');
    setOff(el.play, d.is_playing ? dis.pausing : dis.resuming, 'Spotify doesn\'t allow this right now');
    setOff(el.shuffle, dis.toggling_shuffle, 'Shuffle isn\'t possible right now (e.g. with a podcast or ad)');
    setOff(el.repeat, dis.toggling_repeat_context && dis.toggling_repeat_track, 'Repeat isn\'t possible right now (e.g. with a podcast or ad)');
    setOff($('lyrics-btn'), isEpisode, 'No lyrics for a podcast');

    if (!sameTrack) {
      currentTrackId = it.id;
      setSaved(false);
      checkSaved(it);
    }
    setState('player');
    publish(it.type === 'track' ? {
      id: it.id, name: it.name, artist: (it.artists[0] || {}).name || '', album: (it.album && it.album.name) || '', duration: it.duration_ms,
    } : null);
  }

  // The lyrics tile (lyrics.js) reads the current track and the position from this
  window.spotifyPosition = () => position();
  let publishedId = undefined;
  function publish(track) {
    window.DASH_TRACK = track;
    const id = track && track.id;
    if (id !== publishedId) {
      publishedId = id;
      window.dispatchEvent(new CustomEvent('dash:track', { detail: track }));
    }
  }

  async function renderIdle(d) {
    currentTrackId = null;
    base = { progress: 0, at: 0, duration: 0, playing: false };
    card.classList.remove('playing');
    document.title = 'Dashboard';
    if (d) {
      el.idleTitle.textContent = 'Nothing playing';
      el.idleMsg.textContent = d.device ? `Spotify is open on ${d.device.name}. Start something there.` : 'Start something in Spotify.';
      el.devices.replaceChildren();
      here.hidden = true;
    } else {
      here.hidden = !matchMedia('(pointer: fine)').matches;   // not on a phone
      el.idleTitle.textContent = 'No active device';
      el.idleMsg.textContent = 'Open Spotify on your phone, PC or speaker, or pick a device below.';
      loadDevices();
    }
    setState('idle');
    publish(null);
  }

  // "Open Spotify on this computer": the spotify: link starts the installed app (the browser may ask once). As soon as
  // Spotify lists this computer as a device, the music goes on there.
  const here = $('sp-here');
  let opening = false;
  const hereText = here.textContent;
  here.onclick = async () => {
    if (opening) return;
    opening = true;
    here.disabled = true;
    here.textContent = 'Opening Spotify…';
    const computers = async () => (((await api('GET', '/me/player/devices')) || {}).devices || []).filter((d) => d.type === 'Computer' && !d.is_restricted);
    try {
      const before = (await computers().catch(() => [])).map((d) => d.id);
      if (!DEMO) location.href = 'spotify:';
      for (let i = 0; i < 15; i++) {
        await new Promise((r) => setTimeout(r, 2000));
        if (card.dataset.state !== 'idle' || here.hidden) return;   // already playing
        const list = await computers().catch(() => []);
        // A computer that just appeared; after 10 seconds also one that was already in the list
        const d = list.find((x) => !before.includes(x.id)) || (i >= 4 && list.length === 1 ? list[0] : null);
        if (d) return await action(() => api('PUT', '/me/player', { device_ids: [d.id], play: true }), null, 1200);
      }
      toast('Spotify didn\'t show up. Is it open and logged in on this computer?');
    } finally {
      opening = false;
      here.disabled = false;
      here.textContent = hereText;
    }
  };

  async function loadDevices() {
    try {
      const res = await api('GET', '/me/player/devices');
      const devices = (res && res.devices) || [];
      el.devices.replaceChildren(...devices.filter((dv) => !dv.is_restricted).map((dv) => {
        const b = document.createElement('button');
        b.textContent = `▶ ${dv.name}`;
        b.onclick = () => action(() => api('PUT', '/me/player', { device_ids: [dv.id], play: true }), null, 1200);
        return b;
      }));
    } catch {
      el.devices.replaceChildren();
    }
  }

  function setCover(url) {
    if (url === currentCover) return;
    currentCover = url;
    // Blurred cover as the background of the whole tile
    card.style.setProperty('--cover', url ? `url("${url}")` : 'none');
    if (!url) { el.cover.removeAttribute('src'); return; }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (currentCover !== url) return;
      const swap = () => { el.cover.src = url; applyColor(img); };
      // A new cover flows over the old one (View Transitions); without support or with "reduce motion" it just switches
      const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (document.startViewTransition && el.cover.getAttribute('src') && !calm && !document.hidden) document.startViewTransition(swap);
      else swap();
    };
    img.onerror = () => { if (currentCover === url) el.cover.src = url; };
    img.src = url;
  }

  // Background color from the cover (calculated in dash.js); the front card in the media stack decides the color
  function applyColor(img) {
    const c = DASH.coverTint(img);
    if (c) DASH.tint('spotify', c);
  }

  // Tick the progress on locally
  function tick() {
    requestAnimationFrame(tick);
    if (!base.duration || dragging) return;
    const pos = position();
    el.fill.style.transform = `scaleX(${pos / base.duration})`;
    const sec = Math.floor(pos / 1000);
    if (sec !== lastSec) {
      lastSec = sec;
      el.pos.textContent = fmt(pos);
      el.bar.setAttribute('aria-valuetext', `${fmt(pos)} of ${fmt(base.duration)}`);
    }
    if (base.playing && pos >= base.duration && !endPollFired) {
      endPollFired = true;
      setTimeout(poll, 600);
    }
  }

  // ---------- Bibliotheek ----------
  function setSaved(v) {
    saved = v;
    el.save.setAttribute('aria-pressed', String(v));
    el.save.setAttribute('aria-label', v ? 'Remove from library' : 'Save to library');
  }

  // In 2026 Spotify replaced the library endpoints; we try the new ones first.
  async function libContains(it) {
    if (libMode !== 'old') {
      try {
        const r = await api('GET', `/me/library/contains?uris=${encodeURIComponent(it.uri)}`);
        libMode = 'new';
        return !!(r && r[0]);
      } catch (e) {
        if (e instanceof AuthError || libMode === 'new') throw e;
        libMode = 'old';
      }
    }
    if (it.type !== 'track') throw new ApiError(0, 'Not supported');
    const r = await api('GET', `/me/tracks/contains?ids=${it.id}`);
    return !!(r && r[0]);
  }

  function libSet(it, save) {
    const method = save ? 'PUT' : 'DELETE';
    return libMode === 'old'
      ? api(method, `/me/tracks?ids=${it.id}`)
      : api(method, `/me/library?uris=${encodeURIComponent(it.uri)}`);
  }

  async function checkSaved(it) {
    try {
      const v = await libContains(it);
      setOff(el.save, false);
      if (currentTrackId === it.id) setSaved(v);
    } catch {
      setOff(el.save, true, 'Saving isn\'t possible for this track (e.g. a podcast or local file)');
    }
  }

  // Dimmed button: stays in its place, clicking does nothing, the tooltip says why
  function setOff(btn, off, why) {
    if (!btn) return;
    btn.disabled = false;
    btn.classList.toggle('off', !!off);
    btn.setAttribute('aria-disabled', off ? 'true' : 'false');
    if (off) btn.title = why;
    else btn.removeAttribute('title');
  }
  card.addEventListener('click', (e) => {
    if (e.target.closest('[aria-disabled="true"]')) { e.stopImmediatePropagation(); e.preventDefault(); }
  }, true);

  // ---------- Bediening ----------
  async function action(fn, optimistic, refreshAfter = 700) {
    if (optimistic) optimistic();
    try {
      await fn();
    } catch (e) {
      handleActionError(e);
    }
    setTimeout(poll, refreshAfter);
  }

  function handleActionError(e) {
    if (e instanceof AuthError) return authTrouble();
    if (e instanceof ApiError) {
      if (e.status === 404 || e.reason === 'NO_ACTIVE_DEVICE') return toast('No active device. Open Spotify somewhere.');
      if (e.status === 403) return toast('Spotify doesn\'t allow that right now.');
      if (e.status === 429) return toast('Easy now, Spotify is slowing us down.');
      return toast(`Spotify error: ${e.message}`);
    }
    toast('No connection with Spotify.');
  }

  function rebase(playing) {
    base = { ...base, progress: position(), at: Date.now(), playing };
  }

  el.play.onclick = () => {
    const playing = base.playing;
    action(
      () => api('PUT', `/me/player/${playing ? 'pause' : 'play'}`),
      () => { rebase(!playing); card.classList.toggle('playing', !playing); }
    );
  };

  el.next.onclick = () => action(() => api('POST', '/me/player/next'));

  // Like in the car: after 3 seconds back to the start first
  el.prev.onclick = () => {
    if (position() > 3000) {
      action(() => api('PUT', '/me/player/seek?position_ms=0'), () => { base = { ...base, progress: 0, at: Date.now() }; });
    } else {
      action(() => api('POST', '/me/player/previous'));
    }
  };

  el.shuffle.onclick = () => {
    const on = el.shuffle.getAttribute('aria-pressed') !== 'true';
    action(() => api('PUT', `/me/player/shuffle?state=${on}`), () => el.shuffle.setAttribute('aria-pressed', String(on)));
  };

  el.repeat.onclick = () => {
    const order = ['off', 'context', 'track'];
    const mode = order[(order.indexOf(el.repeat.dataset.mode) + 1) % 3];
    action(() => api('PUT', `/me/player/repeat?state=${mode}`), () => { el.repeat.dataset.mode = mode; });
  };

  el.save.onclick = async () => {
    const it = playback && playback.item;
    if (!it) return;
    const target = !saved;
    setSaved(target);
    try {
      await libSet(it, target);
      toast(target ? 'Saved to your library' : 'Removed from your library');
    } catch (e) {
      setSaved(!target);
      handleActionError(e);
    }
  };

  // Seek by tapping or dragging on the bar
  function seekRatio(ev) {
    const rect = el.bar.getBoundingClientRect();
    return Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
  }
  el.bar.addEventListener('pointerdown', (ev) => {
    if (!base.duration) return;
    dragging = true;
    el.bar.setPointerCapture(ev.pointerId);
    el.fill.style.transform = `scaleX(${seekRatio(ev)})`;
  });
  el.bar.addEventListener('pointermove', (ev) => {
    if (!dragging) return;
    const r = seekRatio(ev);
    el.fill.style.transform = `scaleX(${r})`;
    el.pos.textContent = fmt(r * base.duration);
  });
  el.bar.addEventListener('pointerup', (ev) => {
    if (!dragging) return;
    dragging = false;
    const ms = Math.round(seekRatio(ev) * base.duration);
    action(() => api('PUT', `/me/player/seek?position_ms=${ms}`), () => { base = { ...base, progress: ms, at: Date.now() }; lastSec = -1; });
  });
  el.bar.addEventListener('pointercancel', () => { dragging = false; });

  // For the lyrics tile: click on a line = seek there
  window.spotifySeek = (ms) => action(() => api('PUT', `/me/player/seek?position_ms=${ms}`), () => { base = { ...base, progress: ms, at: Date.now() }; lastSec = -1; });
  el.bar.addEventListener('keydown', (ev) => {
    if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
    const ms = Math.max(0, Math.min(base.duration, position() + (ev.key === 'ArrowRight' ? 10000 : -10000)));
    action(() => api('PUT', `/me/player/seek?position_ms=${ms}`), () => { base = { ...base, progress: ms, at: Date.now() }; });
  });

  // ---------- Overig ----------
  let toastTimer = null;
  function toast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove('show'), 3200);
  }

  // Spotify refuses the key (since 0.59.0, 1.0 self-recovery): don't log out and wipe the key anymore, because it's often
  // temporary (sleep in the middle of a request, a Spotify outage) and you can't put the key from the login bundle back yourself.
  // So: a login screen with an explanation, keep the key and quietly try again every 5 minutes. If it works, the player is back.
  const AUTH_RETRY = 5 * 60 * 1000;
  function authTrouble() {
    clearTimeout(pollTimer);
    if (!store.get(KEY.tokens)) return showLogin();
    showLogin('Spotify is refusing the login for now. The dashboard tries again every 5 minutes; if that doesn\'t work, log in again.');
    pollTimer = setTimeout(poll, AUTH_RETRY);
  }

  function logout(msg) {
    clearTimeout(pollTimer);
    store.del(KEY.tokens);
    showLogin(msg);
  }

  function showLogin(msg) {
    if (!CONFIGURED) {
      el.loginMsg.textContent = 'Fill in your Spotify Client ID in config.js first.';
      el.login.disabled = true;
    } else {
      el.loginMsg.textContent = msg || 'Log in to see your player here.';
    }
    document.title = 'Dashboard';
    setState('login');
  }

  el.login.onclick = login;
  document.querySelectorAll('.logout').forEach((b) => {
    b.onclick = () => (DEMO ? location.assign(REDIRECT_URI) : logout());
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearTimeout(pollTimer);
    else if (card.dataset.state !== 'login' || store.get(KEY.tokens)) poll();
  });
  // After sleep or when the internet is back (dash.js): check right away
  window.addEventListener('dash:wake', () => { if (!DEMO && store.get(KEY.tokens)) poll(); });

  // ---------- Demo (?demo): fake data to test the look ----------
  const demo = {
    device: { name: 'Demo-apparaat' },
    is_playing: true,
    progress_ms: 47000,
    shuffle_state: false,
    repeat_state: 'off',
    saved: false,
    actions: { disallows: {} },
    item: {
      id: 'demo', uri: 'spotify:track:demo', type: 'track', name: 'Night drive on the A2', duration_ms: 214000,
      artists: [{ name: 'Example band' }, { name: 'Guest singer' }],
      album: {
        name: 'City lights',
        images: [{ url: 'data:image/svg+xml,' + encodeURIComponent(
          '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
          '<stop offset="0" stop-color="#ff7a59"/><stop offset=".55" stop-color="#c2366b"/><stop offset="1" stop-color="#3a1c71"/></linearGradient></defs>' +
          '<rect width="300" height="300" fill="url(#g)"/><circle cx="210" cy="95" r="42" fill="#ffd7a8" opacity=".9"/></svg>') }],
      },
    },
  };
  let demoAt = Date.now();
  // Fake monthly overview: color blocks as cover/photo
  const swatch = (a, b) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="200" height="200" fill="url(#g)"/></svg>`)}`;
  const DEMO_COLORS = [['#ff7a59', '#3a1c71'], ['#36d1dc', '#5b86e5'], ['#f7971e', '#ffd200'], ['#ee0979', '#ff6a00'], ['#11998e', '#38ef7d']];
  function demoTop(artists) {
    const names = artists ? ['Example band', 'The Guest Singers', 'Night Bus', 'Moonlight', 'Rotterdam Rhythm'] : ['Night drive on the A2', 'Quay by night', 'Rain on the window', 'Last tram', 'Morning light'];
    return { items: names.map((name, i) => ({
      name,
      external_urls: { spotify: 'https://open.spotify.com/' },
      images: [{ url: swatch(...DEMO_COLORS[i]) }],
      ...(artists ? { genres: ['indie'] } : { artists: [{ name: 'Example band' }], album: { images: [{ url: swatch(...DEMO_COLORS[i]) }] } }),
    })) };
  }

  let demoNoDevice = new URLSearchParams(location.search).has('nodevice') ? {} : null;
  function demoApi(method, path) {
    const now = Date.now();
    if (demo.is_playing) demo.progress_ms = Math.min(demo.progress_ms + (now - demoAt), demo.item.duration_ms);
    demoAt = now;
    const q = new URLSearchParams(path.split('?')[1] || '');
    // ?demo&nodevice: nothing open yet, this computer appears 5 seconds after the start button
    if (demoNoDevice) {
      if (opening && !demoNoDevice.at) demoNoDevice.at = now;
      const pc = demoNoDevice.at && now - demoNoDevice.at > 5000;
      if (path.startsWith('/me/player?')) return Promise.resolve(null);
      if (path === '/me/player/devices') return Promise.resolve({ devices: [{ id: 'tv', name: '43" QLED', type: 'TV' }, ...(pc ? [{ id: 'pc', name: 'This PC', type: 'Computer' }] : [])] });
      if (path === '/me/player' && method === 'PUT') { demoNoDevice = null; return Promise.resolve(null); }
    }
    if (path.startsWith('/me/player?')) return Promise.resolve(JSON.parse(JSON.stringify(demo)));
    if (path === '/me/player/pause') demo.is_playing = false;
    else if (path === '/me/player/play') demo.is_playing = true;
    else if (path === '/me/player/next' || path === '/me/player/previous') demo.progress_ms = 0;
    else if (path.startsWith('/me/player/seek')) demo.progress_ms = Number(q.get('position_ms'));
    else if (path.startsWith('/me/player/shuffle')) demo.shuffle_state = q.get('state') === 'true';
    else if (path.startsWith('/me/player/repeat')) demo.repeat_state = q.get('state');
    else if (path.startsWith('/me/library/contains')) return Promise.resolve([demo.saved]);
    else if (path.startsWith('/me/top/')) return Promise.resolve(demoTop(path.includes('artists')));
    else if (path.startsWith('/me/library')) demo.saved = method === 'PUT';
    return Promise.resolve(null);
  }

  // For other tiles (monthly overview, focus mode): the same login and the same API call
  window.DASH_SPOTIFY = {
    api: (method, path, body) => api(method, path, body),
    connected: () => DEMO || !!store.get(KEY.tokens),
    // Does this login have permission for scope? (an old login without scope information: unknown = null)
    hasScope: (scope) => { if (DEMO) return true; const t = store.get(KEY.tokens); return t && t.scope ? t.scope.split(' ').includes(scope) : null; },
    login: () => login(),
  };

  // ---------- Start ----------
  async function start() {
    requestAnimationFrame(tick);
    if (DEMO) return poll();
    if (!CONFIGURED) return showLogin();
    try {
      await handleRedirect();
    } catch (e) {
      return showLogin(e.message);
    }
    if (!store.get(KEY.tokens)) return showLogin();
    poll();
  }

  start();
})();
