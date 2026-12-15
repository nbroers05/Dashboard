'use strict';

// Painted: the room. A low-poly desk in a frame, next to the player on Today (desk.js and focus.js put DASH_ROOM.el in its place).
// Everything in it is real: the window shows the weather, the monitor the next appointment, the trees today's steps (1 per 1000),
// the white animals open tasks, the red ones late deadlines, the picture on the wall the cover of the music. What has to be in
// the room is worked out in core.js (roomState). Click: tank = closer, monitor = Planner, window = weather, crow = all
// notifications, picture = player. The same five as hidden buttons for the keyboard.
// three.js (3D) loads only when the room is really on screen; until then, and when 3D doesn't work, there is a still picture.
window.DASH_ROOM = (() => {
  const { h, store } = DASH, C = DASH_LOOK_CORE;
  if (!DASH_LOOK.on) return null;

  const lyClose = document.getElementById('lyrics-close');   // the lyrics get the same small x
  if (lyClose) { lyClose.textContent = '×'; lyClose.className = 'pt-x'; lyClose.title = 'Close the lyrics'; lyClose.setAttribute('aria-label', 'Close the lyrics'); }

  // Off since 15-12-2026 (it took up space and wasn't useful). Set this to true to bring the room back everywhere.
  const ROOM_ON = false;
  if (!ROOM_ON) { document.documentElement.classList.add('no-room'); return null; }

  const el = h('section', 'pt-room');
  el.id = 'w-room';
  const still = h('img', 'pt-still'), bubble = h('p', 'pt-bub'), keys = h('div', 'pt-keys');
  still.alt = 'A small desk with a glass tank, a monitor and a crow';
  bubble.hidden = true;
  // Small x: hide the room; "Show room" on the player brings it back. Remembered in this browser. Focus always shows the room.
  const HIDE = 'room.hidden', root = document.documentElement;
  const x = h('button', 'pt-x', '×'), back = h('button', 'pt-back', 'Show room');
  x.type = back.type = 'button';
  x.title = 'Hide the room';
  x.setAttribute('aria-label', 'Hide the room');
  function hide(on) {
    store.set(HIDE, on);
    root.classList.toggle('no-room', on);
    window.dispatchEvent(new Event('resize'));
  }
  x.onclick = () => { hide(true); back.focus({ preventScroll: true }); };
  back.onclick = () => { hide(false); sync(); x.focus({ preventScroll: true }); };
  root.classList.toggle('no-room', store.get(HIDE) === true);
  document.querySelector('.media-stack')?.append(back);
  el.append(still, bubble, keys, x);
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- What is in the room right now ----------
  const coverOf = () => {
    const card = document.querySelector('.media-stack > .player[data-pos="0"]') || document.querySelector('.player');
    const img = card && card.querySelector('.cover');
    return img && img.getAttribute('src') ? img.currentSrc || img.src : '';
  };
  function read() {
    const root = document.documentElement, now = Date.now(), wx = window.DASH_WEATHER;
    const steps = ((window.DASH_HEALTH || {}).steps || []).find((s) => s.day === DASH.startOfDay(now));
    const canvas = (window.DASH_CANVAS && DASH_CANVAS.items()) || [];
    const focus = root.classList.contains('focus-pause') ? 'pause' : root.classList.contains('focus-on') ? 'work' : null;
    return {
      ...C.roomState({
        code: wx && wx.current ? wx.current.weather_code : null, next: DASH_LOOK.next(), agenda: DASH_LOOK.agenda(), steps: steps ? steps.count : 0,
        tasks: window.DASH_TASKS ? DASH_TASKS.list().filter((t) => !t.done).length : 0,
        late: canvas.filter((i) => !i.done && i.due < now).length, layers: window.DASH_THEMES ? DASH_THEMES.layers() : [], focus, now,
      }),
      evening: DASH_LOOK.state.unit === 'red', focus, cover: coverOf(), winter: !!window.DASH_THEMES && DASH_THEMES.layers().includes('winter'),
    };
  }

  // ---------- Clicks ----------
  let scene = null, zoomed = false;
  const GO = {
    tank: () => { zoomed = !zoomed; if (scene) scene.zoom(zoomed); },
    monitor: () => { if (window.DASH_RAIL && DASH_RAIL.agenda) DASH_RAIL.agenda(); },
    window: () => { const w = document.getElementById('w-weather'); if (w) w.click(); },
    crow: () => window.dispatchEvent(new Event('dash:open-alerts')),
    picture: () => {
      const p = document.querySelector('.media-stack');
      if (!p) return;
      p.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
      const b = p.querySelector('.player[data-pos="0"] button:not([hidden])');
      if (b) b.focus({ preventScroll: true });
    },
  };
  for (const [k, label] of [['tank', 'Look closer at the tank'], ['monitor', 'Next appointment: open Planner'], ['window', 'Weather'], ['crow', 'All notifications'], ['picture', 'Go to the player']]) {
    const b = h('button', null, label);
    b.type = 'button';
    b.onclick = GO[k];
    keys.append(b);
  }

  // ---------- Sync: only redraw what changed ----------
  let last = '';
  function sync() {
    const s = read();
    still.src = `painted/art/room-${s.evening ? 'evening' : 'day'}.webp?v=${DASH.VERSION}`;
    bubble.textContent = s.bubble;
    bubble.hidden = !s.bubble || zoomed;
    const key = JSON.stringify(s);
    if (!scene || key === last) return;
    last = key;
    scene.set(s);
  }
  for (const ev of ['dash:look', 'dash:weather', 'dash:calendar', 'dash:canvas', 'dash:tasks', 'dash:health', 'dash:track', 'dash:focus', 'dash:theme', 'dash:wake']) window.addEventListener(ev, () => setTimeout(sync, 60));
  DASH.every(30 * 1000, sync);
  sync();

  // ---------- 3D: only when the frame is really on screen ----------
  const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';
  // import() can't check a hash itself: fetch it, compare the SHA-384 and import it from a blob (the same as room.js)
  const THREE_SHA384 = 'GY5FqjttLCFRt/McQbyaVdCk2O1IQtOeX8Py6NfD89BIAsIyJFRl4UgSXrk2vXAk';
  async function importChecked(url, sha384) {
    const buf = await (await fetch(url, { mode: 'cors', credentials: 'omit' })).arrayBuffer();
    const hash = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-384', buf))));
    if (hash !== sha384) throw new Error('three.js integrity check failed');
    const blob = URL.createObjectURL(new Blob([buf], { type: 'text/javascript' }));
    try { return await import(blob); } finally { URL.revokeObjectURL(blob); }
  }
  // It went wrong (no internet, or the graphics card let go after sleep): the still picture, and later another try.
  // At most 5 in a row, every 5 minutes; waking up or getting the internet back starts counting again.
  let seen = false, started = false, three = null, tries = 0, retry = 0;
  function failed(why) {
    console.info('[room] Still picture instead of 3D:', why);
    if (scene) scene.stop();
    scene = null;
    started = false;
    zoomed = false;
    el.classList.remove('live');
    sync();
    clearTimeout(retry);
    if (++tries <= 5) retry = setTimeout(again, 5 * 60000);
  }
  function again() { if (seen && !started) start(); }
  window.addEventListener('dash:wake', () => { tries = 0; again(); });
  async function start() {
    started = true;
    try {
      three = three || await importChecked(THREE_URL, THREE_SHA384);
      scene = build(three);
      last = '';
      sync();
    } catch (e) {
      failed(e.message);
    }
  }
  new IntersectionObserver((es) => {
    seen = es[es.length - 1].isIntersecting;
    if (seen && !started) (window.requestIdleCallback || setTimeout)(start, { timeout: 4000 });
  }).observe(el);

  // ---------- The scene (from the approved mock-up) ----------
  function build(T) {
    const R = new T.WebGLRenderer({ antialias: true });   // throws without 3D: start() then keeps the still picture
    R.shadowMap.enabled = true;
    const cv = R.domElement;
    cv.className = 'pt-gl';
    cv.setAttribute('aria-hidden', 'true');
    let sd=7;const rnd=()=>(sd=(sd*16807)%2147483647)/2147483647;
    const noise=(c,k=.16,n=32)=>{const q=document.createElement('canvas');q.width=q.height=n;const x=q.getContext('2d');x.fillStyle=c;x.fillRect(0,0,n,n);for(let i=0;i<n*n;i++){x.fillStyle=`rgba(${rnd()>.5?'255,255,255':'0,0,0'},${rnd()*k})`;x.fillRect(i%n,i/n|0,1,1)}const t=new T.CanvasTexture(q);t.magFilter=T.NearestFilter;t.colorSpace=T.SRGBColorSpace;t.wrapS=t.wrapT=T.RepeatWrapping;return t};
    const mat=(c,k=.16)=>k?new T.MeshLambertMaterial({map:noise(c,k),flatShading:true}):new T.MeshLambertMaterial({color:c,flatShading:true});
    const add=(g,geo,m,x=0,y=0,z=0,r=[0,0,0],s=[1,1,1])=>{const o=new T.Mesh(geo,typeof m==='string'?mat(m):m);o.position.set(x,y,z);o.rotation.set(...r);o.scale.set(...s);o.castShadow=o.receiveShadow=true;g.add(o);return o};
    const box=(g,w,h,d,m,x,y,z,r)=>add(g,new T.BoxGeometry(w,h,d),m,x,y,z,r);
    const glow=c=>new T.MeshBasicMaterial({color:c});
    const sun=(s,c,i,x,y,z,r=8)=>{const l=new T.DirectionalLight(c,i);l.position.set(x,y,z);l.castShadow=true;l.shadow.mapSize.set(1024,1024);Object.assign(l.shadow.camera,{left:-r,right:r,top:r,bottom:-r,far:40});l.shadow.bias=-.002;l.shadow.normalBias=.03;s.add(l);return l};
    const canvTex=(w,h,f)=>{const q=document.createElement('canvas');q.width=w;q.height=h;f(q.getContext('2d'),w,h);const t=new T.CanvasTexture(q);t.colorSpace=T.SRGBColorSpace;t.magFilter=T.NearestFilter;return t};
    const crow=()=>{const g=new T.Group(),i=new T.IcosahedronGeometry(1,1),d=mat('#3b3468',.07),l=mat('#5a51a0',.07),k=mat('#262046',.07),o=mat('#ff7a1a',.07);
     add(g,i,d,0,0,0,[0,0,-.5],[1.4,.84,.78]);add(g,i,d,-.75,.62,0,[0,0,-.9],[.8,.6,.6]);add(g,i,l,-1.2,1.08,0,[.3,.4,0],[.62,.56,.52]);
     add(g,new T.ConeGeometry(.25,1.05,4),o,-2.05,.98,0,[0,0,1.66],[1,1,.8]);
     [1,-1].forEach(s=>{add(g,i,l,.42,-.02,s*.66,[0,s*.1,-.56],[1.35,.5,.2]);add(g,new T.ConeGeometry(.3,1.5,4),k,1.6,-.72,s*.5,[0,0,-2.1],[1,1,.35]);box(g,.15,.15,.08,glow('#3dff9a'),-1.46,1.2,s*.44,[0,s*-.5,.2]);add(g,new T.CylinderGeometry(.05,.05,1,5),o,-.02,-1.15,s*.26);box(g,.5,.07,.12,o,-.14,-1.62,s*.26)});
     add(g,new T.ConeGeometry(.45,1.9,4),k,2,-1.05,0,[0,0,-2.08],[1,1,.35]);return g};
    const beast=c=>{const g=new T.Group(),m=mat(c,.14);box(g,.5,.32,.32,m,0,.34,0);box(g,.26,.26,.26,m,.33,.52,0);box(g,.05,.06,.28,glow('#111'),.42,.56,0);[-.17,.17].forEach(x=>[-.1,.1].forEach(z=>box(g,.09,.2,.09,m,x,.1,z)));return g};
    const island=()=>{const g=new T.Group();const rock=(a,b,h,n,c,y)=>{const e=new T.CylinderGeometry(a,b,h,n,1),p=e.attributes.position;for(let i=0;i<p.count;i++){const q=Math.atan2(p.getZ(i),p.getX(i));if(Math.hypot(p.getX(i),p.getZ(i))>.1){const k=1+.13*Math.sin(q*3+1)+.07*Math.cos(q*5);p.setX(i,p.getX(i)*k);p.setZ(i,p.getZ(i)*k)}}e.computeVertexNormals();return add(g,e,mat(c,.12),0,y,0)};
     rock(3.5,3.9,.3,22,'#f0d58c',.1);rock(3,3.3,.35,20,'#4fb35f',.38);rock(1.1,1.9,.5,9,'#3c9650',.75);g.children[2].position.set(-1.2,.78,-1);
     [[-1.8,1,-1.2,1.2],[-1,1,-.6,1],[-.9,1.02,-1.6,1.3],[1.6,.55,-1.4,1],[2.2,.55,-.6,.8],[-2.3,.55,.7,.8]].forEach(p=>{add(g,new T.CylinderGeometry(.09,.12,.5,5),'#6a4029',p[0],p[1]+.2,p[2]);add(g,new T.ConeGeometry(.5*p[3],1*p[3],6),'#2f8f58',p[0],p[1]+.8,p[2]);add(g,new T.ConeGeometry(.36*p[3],.8*p[3],6),'#46b06c',p[0],p[1]+1.25,p[2])});
     [[0,1.1,.4,'#f5f2e6'],[.9,.3,2.2,'#f5f2e6'],[1.8,1,4,'#e0452f'],[-1,1.6,1,'#f5f2e6'],[.5,-.8,3.4,'#f5f2e6']].forEach(p=>{const b=beast(p[3]);b.position.set(p[0],.55,p[1]);b.rotation.y=p[2];g.add(b);(g.beasts??=[]).push(b)});return g};
    const s=new T.Scene(),hemi=new T.HemisphereLight('#fff','#fff',1);s.add(hemi);const key=sun(s,'#fff',1,-3,6,4,7);
    const wd=mat('#9a6238',.2),dw=mat('#6e4226',.2);const wall=box(s,11,5,.2,mat('#66639a',.07),0,2,-3.2);wall.material.map.repeat.set(3,1.4);box(s,11,.2,8,wd,0,-.1,0);
    box(s,6.6,.14,1.35,wd,.75,1.12,-2.45).material.map.repeat.set(4,1);box(s,6.6,.5,.08,dw,.75,.82,-1.85);
    // The window: a small canvas with the painting (day) or the city (evening), and the real weather in front of it
    const wq = document.createElement('canvas'); wq.width = 192; wq.height = 121;
    const wx = wq.getContext('2d'), wtex = new T.CanvasTexture(wq); wtex.colorSpace = T.SRGBColorSpace; wtex.magFilter = T.NearestFilter;
    const pic = new Image(); pic.onload = () => { wdirty = true; }; pic.src = `painted/art/clouds.webp?v=${DASH.VERSION}`;
    const drops = Array.from({ length: 70 }, () => [rnd() * 192, rnd() * 121, .5 + rnd()]);
    let wdirty = true, state = null;
    function city() {
      const g = wx.createLinearGradient(0, 0, 0, 121);
      g.addColorStop(0, '#081048'); g.addColorStop(.7, '#37439a'); g.addColorStop(1, '#d0664a');
      wx.fillStyle = g; wx.fillRect(0, 0, 192, 121);
      if (state.sky !== 'clear') { wx.fillStyle = '#6a74b8'; [[28, 87, 23], [60, 76, 28], [100, 87, 25], [144, 83, 26], [176, 91, 23]].forEach((q) => { wx.beginPath(); wx.arc(...q, 0, 7); wx.fill(); }); }
      else { wx.fillStyle = '#fff'; drops.slice(0, 26).forEach((d) => wx.fillRect(d[0], d[1] * .6, 1, 1)); }
      [[0, 95, 28], [24, 83, 18], [48, 98, 36], [88, 87, 20], [112, 96, 32], [148, 79, 16], [168, 94, 24]].forEach((q) => {
        wx.fillStyle = '#0a0f30'; wx.fillRect(q[0], q[1], q[2], 60);
        wx.fillStyle = '#ffc46a'; for (let i = 0; i < 4; i++) wx.fillRect(q[0] + 4 + (i % 2) * 8, q[1] + 6 + (i >> 1) * 10, 3, 3);
      });
    }
    function drawWindow(t) {
      if (state.evening) city();
      else if (pic.complete && pic.naturalWidth) { wx.imageSmoothingQuality = 'high'; wx.drawImage(pic, 470, 10, 500, 315, 0, 0, 192, 121); } else { wx.fillStyle = '#5f8fd0'; wx.fillRect(0, 0, 192, 121); }
      const k = state.sky;
      const veil = { rain: '#33445ca0', storm: '#1c2238c0', fog: '#c6ccd4c0', snow: '#b9c6d880' }[k];
      if (veil) { wx.fillStyle = state.evening && k === 'fog' ? '#6a7088a0' : veil; wx.fillRect(0, 0, 192, 121); }
      if (k === 'rain' || k === 'storm') { wx.strokeStyle = '#cfe3ffb0'; wx.beginPath(); for (const d of drops) { const y = (d[1] + t * 150 * d[2]) % 130; wx.moveTo(d[0], y); wx.lineTo(d[0] - 2, y + 8); } wx.stroke(); }
      if (k === 'snow') { wx.fillStyle = '#fff'; for (const d of drops) wx.fillRect((d[0] + Math.sin(t + d[1]) * 6 + 192) % 192, (d[1] + t * 14 * d[2]) % 121, 2, 2); }
      // Winter: a layer of snow on the sill, whatever the weather does
      if (state.winter) { wx.fillStyle = state.evening ? '#aab6d6' : '#f7f9ff'; wx.beginPath(); wx.moveTo(0, 121); for (let x = 0; x <= 192; x += 12) wx.lineTo(x, 112 - 4 * Math.sin(x / 23) - 2 * Math.sin(x / 7)); wx.lineTo(192, 121); wx.fill(); }
      wtex.needsUpdate = true;
    }
    const win = new T.Group(); add(win, new T.PlaneGeometry(1.9, 1.2), new T.MeshBasicMaterial({ map: wtex })).castShadow = false;
    const wf = mat('#e9e5da', .06); [-.62, .62].forEach((y) => box(win, 2.1, .1, .16, wf, 0, y, .04)); [-1, 0, 1].forEach((x) => box(win, x ? .1 : .06, 1.2, .14, wf, x, 0, .04)); box(win, 2.3, .07, .34, wf, 0, -.68, .14); win.position.set(.4, 3.05, -3.05); s.add(win);

    // The picture on the wall: the cover that is playing
    const pq = document.createElement('canvas'); pq.width = pq.height = 64;
    const px = pq.getContext('2d'), ptex = new T.CanvasTexture(pq); ptex.colorSpace = T.SRGBColorSpace; ptex.magFilter = T.NearestFilter;
    let coverUrl = null;
    const noCover = () => { px.fillStyle = '#2b2452'; px.fillRect(0, 0, 64, 64); px.fillStyle = '#ffb45a'; px.beginPath(); px.arc(42, 24, 10, 0, 7); px.fill(); ptex.needsUpdate = true; };
    function setCover(url) {
      if (url === coverUrl) return;
      coverUrl = url;
      if (!url) return noCover();
      const img = new Image(); img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (coverUrl !== url) return;
        px.drawImage(img, 0, 0, 64, 64);
        try { px.getImageData(0, 0, 1, 1); ptex.needsUpdate = true; } catch { pq.width = 64; noCover(); }   // not allowed to read it: WebGL would refuse
        if (calm) draw(1);
      };
      img.onerror = () => { if (coverUrl === url) noCover(); };
      img.src = url;
    }
    const cg = new T.Group(); add(cg, new T.PlaneGeometry(.8, .8), new T.MeshLambertMaterial({ map: ptex }), 0, 0, .04); box(cg, .9, .9, .06, '#16161c', 0, 0, 0); cg.position.set(-1.35, 3.05, -3.06); s.add(cg);

    const mq = document.createElement('canvas'); mq.width = 112; mq.height = 84;
    const mx = mq.getContext('2d'), mtex = new T.CanvasTexture(mq); mtex.colorSpace = T.SRGBColorSpace; mtex.magFilter = T.NearestFilter;
    const monitorMat = new T.MeshBasicMaterial({ map: mtex });
    function drawMonitor([name, time, go]) {
      const line = (t, y, size, c) => { mx.fillStyle = c; do { mx.font = `bold ${size}px monospace`; } while (mx.measureText(t).width > 104 && --size > 8); mx.fillText(t, 56, y); };
      mx.fillStyle = '#041a10'; mx.fillRect(0, 0, 112, 84); mx.textAlign = 'center';
      if (!time) line(name, 54, 34, '#3dff9a');
      else { line(name, go ? 18 : 26, 14, '#3dff9a'); line(time, go ? 50 : 60, 34, '#3dff9a'); if (go) line(go, 73, 13, '#ff9a3c'); }
      mtex.needsUpdate = true;
    }
    // monitor: text is the next appointment
    const mg=new T.Group();box(mg,1.35,1.05,.9,mat('#d8d2bd',.08),0,.62,0);box(mg,.7,.12,.6,mat('#bdb7a2',.08),0,.06,.05);add(mg,new T.PlaneGeometry(1.1,.82),monitorMat,0,.66,.456).castShadow=false;mg.position.set(2.2,1.19,-2.5);mg.rotation.y=-.14;s.add(mg);box(s,1.1,.06,.36,mat('#cfc9b4',.2),2.1,1.22,-1.92,[0,-.1,0]);
    const cl=new T.PointLight('#4dffa5',2,3.5);cl.position.set(2,1.9,-1.5);s.add(cl);
    const cr=crow();cr.scale.setScalar(.26);cr.position.set(2.2,2.76,-2.45);s.add(cr);
    ['#1746c4','#e6e6e6','#c4161c','#ff7a1a'].forEach((c,i)=>box(s,.17,.62+.07*(i%3),.5,mat(c,.2),3.12+i*.18,1.52,-2.6));
    // tank
    const tk=new T.Group(),isl=island();isl.scale.setScalar(.25);isl.position.y=.08;tk.add(isl);add(tk,new T.BoxGeometry(2.15,.06,1.2),new T.MeshLambertMaterial({color:'#2f86d8',emissive:'#0d3a78'}),0,.07,0);const gl=new T.Mesh(new T.BoxGeometry(2.2,1.05,1.24),new T.MeshPhongMaterial({color:'#bfe6ff',transparent:true,opacity:.12,shininess:200,depthWrite:false}));gl.position.y=.55;tk.add(gl);
    const ed=mat('#22242c',.05);[0,1.08].forEach(y=>{[-.62,.62].forEach(z=>box(tk,2.26,.06,.06,ed,0,y+.02,z));[-1.1,1.1].forEach(x=>box(tk,.06,.06,1.3,ed,x,y+.02,0))});[-1.1,1.1].forEach(x=>[-.62,.62].forEach(z=>box(tk,.05,1.1,.05,ed,x,.55,z)));const tl=new T.PointLight('#fff2cf',4,3);tl.position.set(0,1.08,.15);tk.add(tl);tk.position.set(.4,1.19,-2.42);s.add(tk);
    const bs=isl.beasts,x2=beast('#e0452f');x2.position.set(-.3,.55,2.1);x2.rotation.y=1;isl.add(x2);bs[4].visible=false;const white=[bs[0],bs[1],bs[3],bs[4]],red=[bs[2],x2],trees=[0,1,2,3,4,5].map(i=>isl.children.slice(3+i*3,6+i*3));bs.push(x2);
    // lamp
    const lg=new T.Group();add(lg,new T.CylinderGeometry(.2,.24,.07,8),'#c4161c',0,.04,0);add(lg,new T.CylinderGeometry(.03,.03,.7,5),'#888888',0,.4,0);const shade=new T.MeshBasicMaterial({color:'#ffb45a',side:2});add(lg,new T.ConeGeometry(.32,.36,8,1,true),shade,0,.82,0);lg.position.set(-1.35,1.19,-2.4);s.add(lg);const lp=new T.PointLight('#ff9a3c',12,7);lp.position.set(-1.35,1.85,-2);s.add(lp);
    // Holidays: small things on the desk, only on the day itself
    const party = {}; const extra = (names, g) => { g.visible = false; names.forEach((n) => (party[n] ??= []).push(g)); return g; };
    const lights = new T.Group();
    for (let i = 0; i < 22; i++) { const a = i / 22, side = a < .5 ? 1 : -1, x = (a < .5 ? a : a - .5) * 4.4 - 1.1; box(lights, .06, .06, .06, glow(['#ff4d3d', '#ffd23d', '#4dff8a', '#5ab4ff'][i % 4]), x, 1.2 + (i % 2) * .03, side * .64).castShadow = false; }
    tk.add(extra(['sinterklaas', 'christmas'], lights));
    const hat = (c1, c2) => { const g = new T.Group(); add(g, new T.ConeGeometry(.42, .8, 8), c1, 0, .4, 0); add(g, new T.CylinderGeometry(.5, .5, .16, 8), c2, 0, 0, 0); add(g, new T.IcosahedronGeometry(.14, 1), c2, 0, .84, 0); g.position.set(-1.2, 1.6, 0); return g; };
    cr.add(extra(['sinterklaas', 'christmas'], hat('#c4161c', '#f5f2e6')), extra(['kingsday'], hat('#ff7a1a', '#ff7a1a')));
    const pump = new T.Group(); add(pump, new T.IcosahedronGeometry(.26, 1), '#f0731a', 0, .2, 0, [0, 0, 0], [1.15, .85, 1.15]); box(pump, .06, .14, .06, '#3c7a3a', 0, .46, 0); [[-.1, .24], [.1, .24], [0, .12]].forEach((q) => box(pump, q[1] < .2 ? .2 : .07, .06, .04, glow('#ffd23d'), q[0], q[1], .28)); pump.position.set(-.95, 1.19, -2.05); s.add(extra(['halloween'], pump));

    // ---------- Camera, light and drawing ----------
    const GS = [[win, 'window'], [mg, 'monitor'], [cr, 'crow'], [cg, 'picture'], [tk, 'tank']];
    const cm = new T.PerspectiveCamera(37, 1, .1, 60);
    const A = [new T.Vector3(.75, 2.75, 2.35), new T.Vector3(.72, 2.2, -2.6)], B = [new T.Vector3(.4, 2.75, .1), new T.Vector3(.4, 1.42, -2.45)], look = new T.Vector3();
    let lean = 0, at = 0, W = 0, H = 0;
    function size() {
      const w = el.clientWidth, hh = el.clientHeight;
      if (!w || !hh) return;
      const nw = Math.round(w / 1.9), nh = Math.round(hh / 1.9);   // few pixels on purpose: the 16-bit look, and light work
      if (nw === W && nh === H) return;
      W = nw; H = nh;
      R.setSize(W, H, false);
      cm.aspect = W / H;
      cm.fov = cm.aspect < 1.5 ? 44 : 37;
      cm.updateProjectionMatrix();
      draw(1);
    }
    function draw(t) {
      if (!state || !W) return;
      at = calm ? lean : at + (lean - at) * .14;
      cm.position.lerpVectors(A[0], B[0], at);
      cm.lookAt(look.lerpVectors(A[1], B[1], at));
      if (wdirty || /rain|storm|snow/.test(state.sky)) { wdirty = false; drawWindow(t); }
      bs.forEach((b, i) => { b.position.y = .55 + Math.abs(Math.sin(t * 2 + i)) * .08; if (!calm) b.rotation.y += .004 * (i % 2 ? 1 : -1); });
      cr.rotation.y = .25 + (state.focus === 'work' ? 0 : Math.sin(t * .7) * .25);
      cl.intensity = (state.evening ? 2 : .35) + (calm ? 0 : Math.sin(t * 13) * .1);
      R.render(s, cm);
    }
    function set(st) {
      state = st;
      const ev = st.evening;
      hemi.color.set(ev ? '#7a86d8' : '#f2f6ff'); hemi.groundColor.set(ev ? '#3a2a40' : '#a08c80'); hemi.intensity = ev ? 1.7 : 2.9;
      key.color.set(ev ? '#8fa8ff' : '#fff4e0'); key.intensity = ev ? .9 : /rain|storm|fog/.test(st.sky) ? 1.1 : 2;
      lp.intensity = ev ? 13 : 0; shade.color.set(ev ? '#ffb45a' : '#d8763a'); tl.intensity = ev ? 5 : .8;
      white.forEach((b, i) => { b.visible = i < st.white; });
      red.forEach((b, i) => { b.visible = i < st.red; });
      trees.forEach((tr, i) => tr.forEach((m) => { m.visible = i < st.trees; }));
      for (const gs of Object.values(party)) gs.forEach((g) => { g.visible = false; });
      (party[st.holiday] || []).forEach((g) => { g.visible = true; });
      drawMonitor(st.monitor);
      setCover(st.cover);
      wdirty = true;
      size();
      draw(1);
    }
    cv.onclick = (e) => {
      if (lean) return GO.tank();
      const r = cv.getBoundingClientRect(), ray = new T.Raycaster();
      ray.setFromCamera(new T.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), cm);
      let o = (ray.intersectObjects(GS.map((g) => g[0]))[0] || {}).object;
      while (o && !GS.some((g) => g[0] === o)) o = o.parent;
      if (o) GO[GS.find((g) => g[0] === o)[1]]();
    };
    let stopped = false;
    cv.addEventListener('webglcontextlost', () => { if (!stopped) failed('the graphics card let go'); });
    const ro = new ResizeObserver(() => size());
    ro.observe(el);
    el.prepend(cv);
    el.classList.add('live');
    if (!calm) {
      // At most 20 times a second, and not when nobody can see it
      let before = 0;
      const loop = (n) => {
        if (stopped) return;
        requestAnimationFrame(loop);   // also while the room is out of the page (a narrow window): it comes back
        if (!seen || !cv.isConnected || document.hidden || document.querySelector('dialog[open]') || n - before < 50) return;
        before = n;
        draw(1 + n / 1000);
      };
      requestAnimationFrame(loop);
    }
    return { set, stop() { stopped = true; ro.disconnect(); cv.remove(); R.dispose(); }, zoom(on) { lean = on ? 1 : 0; bubble.hidden = on || !bubble.textContent; if (calm) draw(1); } };
  }

  return { el, sync, size() { window.dispatchEvent(new Event('resize')); } };
})();
