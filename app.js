/* Cue — show cues for a solo performer.
   One remote click plays your audio and sets your lights.
   Audio stays on the phone (IndexedDB). Lights go to the Cue Lights box (ESP32) over its own Wi-Fi. */
'use strict';
(function(){
const VERSION = '1.0.0';
const $ = (s, el) => (el || document).querySelector(s);
const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fmtTime = s => { if (!isFinite(s) || s < 0) s = 0; s = Math.round(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const sec = ms => (Math.round((ms || 0) / 100) / 10);

/* ------------------------------------------------------------------ storage */
const DB = {
  db: null,
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('cue', 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        ['shows', 'audio', 'looks'].forEach(n => { if (!d.objectStoreNames.contains(n)) d.createObjectStore(n, { keyPath: 'id' }); });
        if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta', { keyPath: 'key' });
      };
      r.onsuccess = () => { DB.db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  },
  tx(store, mode, fn) {
    return new Promise((res, rej) => {
      const t = DB.db.transaction(store, mode); const s = t.objectStore(store);
      let out; const q = fn(s); if (q) q.onsuccess = () => { out = q.result; };
      t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    });
  },
  get: (s, k) => DB.tx(s, 'readonly', st => st.get(k)),
  all: (s) => DB.tx(s, 'readonly', st => st.getAll()),
  put: (s, v) => DB.tx(s, 'readwrite', st => st.put(v)),
  del: (s, k) => DB.tx(s, 'readwrite', st => st.delete(k)),
  async meta(k, d) { const r = await DB.get('meta', k); return r ? r.value : d; },
  setMeta: (k, v) => DB.put('meta', { key: k, value: v })
};

/* ------------------------------------------------------------------ state */
const DEFAULT_KEYS = {
  go: ['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'],
  back: ['ArrowLeft', 'ArrowUp', 'PageUp'],
  stop: ['b', 'B', '.', 'Escape']
};
const FX = [
  ['off', 'Blackout'], ['solid', 'Solid'], ['breathe', 'Breathe'], ['heartbeat', 'Heartbeat'],
  ['candle', 'Candle flicker'], ['smoke', 'Drifting smoke'], ['chase', 'Spirit chase'],
  ['sparkle', 'Sparkle'], ['lightning', 'Lightning']
];
const FXNAME = Object.fromEntries(FX);
const S = {
  tab: 'show', shows: [], show: null, audio: [], looks: [],
  keys: DEFAULT_KEYS, zones: ['Strip 1', 'Strip 2', 'Strip 3'], screenGo: true,
  armed: false, standby: 0, live: -1, lastKey: null, learn: null, lastGoAt: 0
};

function seedLooks() {
  const L = (name, fx, c1, c2, bri, speed) => ({ id: uid(), name, layers: [{ zone: -1, fx, c1, c2, bri, speed }] });
  return [
    L('Blackout', 'off', '#000000', '#000000', 0, 50),
    L('Ghost light', 'solid', '#ffb35c', '#000000', 60, 50),
    L('Candlelight', 'candle', '#ff8a2a', '#3a0c00', 170, 55),
    L('Séance', 'breathe', '#7a3cff', '#0a0018', 150, 30),
    L('Spirit chase', 'chase', '#6fe0c8', '#020806', 160, 45),
    L('Blood moon', 'smoke', '#c0141e', '#2a0006', 150, 25),
    L('Lightning', 'lightning', '#d8e4ff', '#06081a', 220, 50),
    L('Heartbeat', 'heartbeat', '#ff2030', '#000000', 170, 50)
  ];
}
function seedShow(looks) {
  const by = n => (looks.find(l => l.name === n) || {}).id || '';
  const C = (name, note, lookName, fade) => ({ id: uid(), name, note, audio: { mode: 'none', fileId: '', vol: 85, fadeIn: 0, loop: false, stopOthers: true, fadeOthers: 2000 }, light: { lookId: by(lookName), fade } });
  return { id: uid(), name: 'My Show', updated: Date.now(), cues: [
    C('House to half', 'Walk-in music fades. Wait for the room to settle.', 'Ghost light', 3000),
    C('Opening', 'Step out on the first beat.', 'Candlelight', 1500),
    C('The séance', 'Hands on the table. Lights breathe.', 'Séance', 2500),
    C('Reveal', 'On the word "now".', 'Lightning', 0),
    C('Bow', 'Thank them. Exit stage left.', 'Ghost light', 2000),
    C('Blackout', 'End of show.', 'Blackout', 3000)
  ] };
}
const newCue = () => ({ id: uid(), name: 'New cue', note: '', audio: { mode: 'none', fileId: '', vol: 85, fadeIn: 0, loop: false, stopOthers: true, fadeOthers: 2000 }, light: { lookId: '', fade: 1000 } });

async function load() {
  await DB.open();
  S.looks = await DB.all('looks');
  if (!S.looks.length) { S.looks = seedLooks(); for (const l of S.looks) await DB.put('looks', l); }
  S.shows = await DB.all('shows');
  if (!S.shows.length) { const sh = seedShow(S.looks); await DB.put('shows', sh); S.shows = [sh]; }
  S.audio = (await DB.all('audio')).map(a => ({ id: a.id, name: a.name, type: a.type, size: a.size, duration: a.duration }));
  S.keys = await DB.meta('keys', DEFAULT_KEYS);
  S.zones = await DB.meta('zones', S.zones);
  S.screenGo = await DB.meta('screenGo', true);
  const cur = await DB.meta('currentShow', S.shows[0].id);
  S.show = S.shows.find(s => s.id === cur) || S.shows[0];
  const run = await DB.meta('run', null);
  if (run && run.showId === S.show.id) { S.standby = clamp(run.standby, 0, S.show.cues.length); S.live = clamp(run.live, -1, S.show.cues.length - 1); }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}
async function saveShow() { S.show.updated = Date.now(); await DB.put('shows', S.show); }
const saveRun = () => DB.setMeta('run', { showId: S.show.id, standby: S.standby, live: S.live });
const lookById = id => S.looks.find(l => l.id === id);
const audioById = id => S.audio.find(a => a.id === id);

/* ------------------------------------------------------------------ audio engine
   iOS ignores <audio>.volume, so every channel runs through Web Audio for fades.
   iOS also only lets an element play after a tap, so "Arm" unlocks a pool of channels. */
const CH_COUNT = 4;
const Sound = {
  ctx: null, chans: [], urls: new Map(), silent: null,
  silentUrl() {
    if (this.silent) return this.silent;
    const n = 800, b = new ArrayBuffer(44 + n * 2), v = new DataView(b);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 16000, true);
    v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
    this.silent = URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
    return this.silent;
  },
  // must be called straight from a tap
  arm() {
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!this.ctx && AC) { try { this.ctx = new AC(); } catch (e) { this.ctx = null; } }
    if (this.ctx && this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
    if (!this.chans.length) {
      for (let i = 0; i < CH_COUNT; i++) {
        const el = new Audio(); el.preload = 'auto'; el.setAttribute('playsinline', ''); el.src = this.silentUrl();
        const ch = { el, gain: null, fileId: '', label: '', timer: 0, startedAt: 0, target: 1 };
        if (this.ctx) {
          try { const src = this.ctx.createMediaElementSource(el); ch.gain = this.ctx.createGain(); src.connect(ch.gain); ch.gain.connect(this.ctx.destination); } catch (e) { ch.gain = null; }
        }
        el.addEventListener('ended', () => { if (!el.loop) { ch.fileId = ''; ch.label = ''; } });
        this.chans.push(ch);
      }
    }
    // unlock every channel inside the same tap
    this.chans.forEach(ch => { if (ch.fileId) return; const p = ch.el.play(); if (p && p.then) p.then(() => { if (!ch.fileId) ch.el.pause(); }).catch(() => {}); });
  },
  async preload(ids) {
    for (const id of ids) {
      if (!id || this.urls.has(id)) continue;
      const rec = await DB.get('audio', id);
      if (rec && rec.blob) this.urls.set(id, URL.createObjectURL(rec.blob));
    }
  },
  forget(id) { const u = this.urls.get(id); if (u) { URL.revokeObjectURL(u); this.urls.delete(id); } },
  busy(ch) { return !!ch.fileId && !ch.el.paused; },
  pick() {
    const idle = this.chans.find(c => !this.busy(c));
    if (idle) return idle;
    return this.chans.slice().sort((a, b) => a.startedAt - b.startedAt)[0];
  },
  setGain(ch, target, ms, then) {
    clearTimeout(ch.timer); clearInterval(ch.iv); ch.target = target;
    if (ch.gain && this.ctx) {
      const g = ch.gain.gain, now = this.ctx.currentTime;
      g.cancelScheduledValues(now); g.setValueAtTime(g.value, now);
      if (ms > 0) g.linearRampToValueAtTime(target, now + ms / 1000); else g.setValueAtTime(target, now);
    } else {
      const start = ch.el.volume, t0 = Date.now();
      if (ms > 0) ch.iv = setInterval(() => { const k = Math.min(1, (Date.now() - t0) / ms); ch.el.volume = clamp(start + (target - start) * k, 0, 1); if (k >= 1) clearInterval(ch.iv); }, 40);
      else ch.el.volume = clamp(target, 0, 1);
    }
    if (then) ch.timer = setTimeout(then, (ms || 0) + 60);
  },
  async play(fileId, opt) {
    if (!this.chans.length) return null;
    if (!this.urls.has(fileId)) await this.preload([fileId]);
    const url = this.urls.get(fileId); if (!url) return null;
    if (this.ctx && this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
    const ch = this.pick();
    clearTimeout(ch.timer); clearInterval(ch.iv);
    ch.el.pause(); ch.el.loop = !!opt.loop; ch.el.src = url;
    ch.fileId = fileId; ch.label = opt.label || ''; ch.startedAt = Date.now();
    const vol = clamp((opt.vol == null ? 85 : opt.vol) / 100, 0, 1);
    this.setGain(ch, opt.fadeIn > 0 ? 0 : vol, 0);
    try { ch.el.currentTime = 0; } catch (e) {}
    const p = ch.el.play(); if (p && p.catch) p.catch(err => toast('Audio was blocked. Tap Arm again.'));
    if (opt.fadeIn > 0) this.setGain(ch, vol, opt.fadeIn);
    return ch;
  },
  fadeOut(ch, ms) {
    if (!ch.fileId) return;
    this.setGain(ch, 0, ms, () => { ch.el.pause(); ch.fileId = ''; ch.label = ''; });
  },
  fadeAll(ms, except) { this.chans.forEach(ch => { if (ch !== except && this.busy(ch)) this.fadeOut(ch, ms); }); },
  playing() { return this.chans.filter(c => this.busy(c)); },
  stopNow() { this.chans.forEach(ch => { clearTimeout(ch.timer); clearInterval(ch.iv); ch.el.pause(); ch.fileId = ''; ch.label = ''; }); }
};

/* ------------------------------------------------------------------ lights client
   The Cue Lights box serves this app at http://192.168.4.1 and takes looks at /api/look.
   A secure (https) page can't reach it from Safari, so the GitHub Pages copy is for building and rehearsing. */
const Lights = {
  online: false, info: null, last: null, timer: 0, sent: 0,
  canReach() { return location.protocol === 'http:' || location.protocol === 'file:' || window.CUE_TEST; },
  async probe() {
    if (!this.canReach()) { this.online = false; renderPill(); return; }
    try {
      const ctl = window.AbortController ? new AbortController() : null;
      const to = setTimeout(() => ctl && ctl.abort(), 1800);
      const r = await fetch('api/status', { cache: 'no-store', signal: ctl ? ctl.signal : undefined });
      clearTimeout(to);
      const j = r.ok ? await r.json() : null;
      this.online = !!(j && j.ok); this.info = j;
    } catch (e) { this.online = false; }
    renderPill();
  },
  encode(look, fade) {
    const lines = ['fade=' + Math.round(fade || 0)];
    (look ? look.layers : [{ zone: -1, fx: 'off', c1: '#000000', c2: '#000000', bri: 0, speed: 50 }]).forEach(l => {
      lines.push(['z=' + l.zone, 'fx=' + l.fx, 'c1=' + String(l.c1 || '#000000').replace('#', ''), 'c2=' + String(l.c2 || '#000000').replace('#', ''), 'bri=' + Math.round(l.bri), 'sp=' + Math.round(l.speed)].join(';'));
    });
    return lines.join('\n') + '\n';
  },
  async send(look, fade) {
    this.last = look ? look.name : 'Blackout';
    if (!this.online) return false;
    const body = this.encode(look, fade);
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const r = await fetch('api/look', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body });
        if (r.ok) { this.sent++; return true; }
      } catch (e) {}
    }
    this.online = false; renderPill(); toast('Lights did not answer');
    return false;
  }
};
function renderPill() {
  const p = $('#lightsPill'); if (!p) return;
  const reach = Lights.canReach();
  p.classList.toggle('on', Lights.online); p.classList.toggle('off', reach && !Lights.online);
  $('#lightsText').textContent = Lights.online ? 'Lights on' : reach ? 'No lights' : 'Rehearsal';
}

/* ------------------------------------------------------------------ running the show */
function fire(cue) {
  const a = cue.audio || {};
  if (cue.light && cue.light.lookId) { const lk = lookById(cue.light.lookId); if (lk) Lights.send(lk, cue.light.fade); }
  if (a.mode === 'play' && a.fileId) {
    if (a.stopOthers) Sound.fadeAll(a.fadeOthers || 0);
    Sound.play(a.fileId, { vol: a.vol, fadeIn: a.fadeIn, loop: a.loop, label: cue.name });
  } else if (a.mode === 'fadeall') {
    Sound.fadeAll(a.fadeOthers || 0);
  }
}
function go() {
  const cues = S.show.cues;
  if (!S.armed) { toast('Tap Arm first'); render(); return; }
  if (S.standby >= cues.length) { toast('End of show'); return; }
  const now = Date.now(); if (now - S.lastGoAt < 350) return; S.lastGoAt = now;
  const cue = cues[S.standby];
  S.live = S.standby; S.standby++;
  fire(cue); saveRun(); render();
}
function back() {
  if (!S.armed) { render(); return; }
  S.standby = Math.max(0, S.standby - 1); saveRun(); render();
}
function softStop() { Sound.fadeAll(1500); toast('Fading audio'); render(); }
function arm() {
  Sound.arm();
  S.armed = true; document.body.classList.add('armed');
  const ids = S.show.cues.map(c => c.audio && c.audio.mode === 'play' ? c.audio.fileId : '').filter(Boolean);
  Sound.preload(ids).then(() => render());
  if (window.isSecureContext && navigator.wakeLock) navigator.wakeLock.request('screen').then(l => { S.wake = l; }).catch(() => {});
  Lights.probe();
  render();
}
function disarm() { S.armed = false; document.body.classList.remove('armed', 'running'); Sound.stopNow(); render(); }

/* ------------------------------------------------------------------ keyboard / remote */
function isTyping(t) { return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable); }
function actionFor(key) { for (const k of ['go', 'back', 'stop']) if ((S.keys[k] || []).includes(key)) return k; return null; }
function onKey(e) {
  if (isTyping(e.target) && !S.learn) return;
  const flash = $('#keyflash'); flash.classList.add('on'); setTimeout(() => flash.classList.remove('on'), 60);
  S.lastKey = { key: e.key, code: e.code, at: Date.now() };
  if (S.learn) {
    e.preventDefault();
    const k = S.learn; const v = e.key;
    const next = { go: [], back: [], stop: [] }; for (const n in S.keys) next[n] = (S.keys[n] || []).filter(x => x !== v);
    next[k] = [v].concat(next[k]);
    S.keys = next; S.learn = null; DB.setMeta('keys', next); toast('Saved: ' + keyName(v) + ' = ' + ({ go: 'Next', back: 'Back', stop: 'Fade audio' })[k]);
    render(); return;
  }
  const act = actionFor(e.key);
  if (S.tab === 'setup') { renderKeyTest(); }
  if (!act) return;
  if (S.tab !== 'show') return;
  e.preventDefault();
  if (e.repeat) return;
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  if (act === 'go') go(); else if (act === 'back') back(); else softStop();
}
function keyName(k) { return k === ' ' ? 'Space' : k; }
document.addEventListener('keydown', onKey, true);
// keep Space/Enter from also "clicking" whatever button has focus
document.addEventListener('keyup', e => { if (S.tab === 'show' && !isTyping(e.target) && actionFor(e.key)) e.preventDefault(); }, true);

/* ------------------------------------------------------------------ ui helpers */
let toastT = 0;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2200); }
function swatch(look, big) {
  const l = look && look.layers[0];
  if (!l || l.fx === 'off') return `<span class="swatch${big ? ' big' : ''}" style="background:#000"></span>`;
  const a = clamp(0.35 + (l.bri / 255) * 0.65, 0, 1);
  return `<span class="swatch${big ? ' big' : ''} fx-${esc(l.fx)}" style="--c1:${esc(l.c1)};--c2:${esc(l.c2)};background:${l.fx === 'smoke' || l.fx === 'chase' || l.fx === 'lightning' ? esc(l.c2) : esc(l.c1)};opacity:${a.toFixed(2)}"></span>`;
}
function cueSummary(c) {
  const out = [];
  const a = c.audio || {};
  if (a.mode === 'play') { const f = audioById(a.fileId); out.push((f ? '♪ ' + f.name : '♪ missing audio') + (a.loop ? ' (loop)' : '')); }
  if (a.mode === 'fadeall') out.push('Fade audio ' + sec(a.fadeOthers) + 's');
  const lk = c.light && lookById(c.light.lookId); if (lk) out.push('Lights: ' + lk.name);
  return out.join(' · ') || 'No audio or lights';
}
function openSheet(html, bind) { const sh = $('#sheet'); sh.innerHTML = `<div class="panel">${html}</div>`; sh.hidden = false; sh.onclick = e => { if (e.target === sh) closeSheet(); }; if (bind) bind(sh); }
function closeSheet() { const sh = $('#sheet'); sh.hidden = true; sh.innerHTML = ''; }
const ICON = {
  up: '<svg viewBox="0 0 24 24"><path d="M6 15l6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M7 5l12 7-12 7z"/></svg>',
  stop: '<svg viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="1"/></svg>'
};

/* ------------------------------------------------------------------ views */
function render() {
  $$('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === S.tab));
  document.body.classList.toggle('running', S.tab === 'show' && S.armed);
  const v = $('#view');
  ({ show: viewShow, cues: viewCues, audio: viewAudio, looks: viewLooks, setup: viewSetup })[S.tab](v);
  renderPill();
}

function preflight() {
  const items = [];
  const cues = S.show.cues;
  const missing = cues.filter(c => c.audio && c.audio.mode === 'play' && !audioById(c.audio.fileId));
  items.push(missing.length ? ['bad', `${missing.length} cue${missing.length > 1 ? 's' : ''} missing audio: ${missing.slice(0, 3).map(c => esc(c.name)).join(', ')}`] : ['good', 'All audio is on this phone']);
  if (!Lights.canReach()) items.push(['warn', 'Rehearsal copy: lights run when you open Cue from the Cue Lights box']);
  else items.push(Lights.online ? ['good', 'Lights box connected (' + (Lights.info && Lights.info.zones ? Lights.info.zones.length : 1) + ' strip' + (Lights.info && Lights.info.zones && Lights.info.zones.length === 1 ? '' : 's') + ')'] : ['bad', 'Lights box not found. Join the Cue-Stage Wi-Fi.']);
  items.push(S.lastKey && Date.now() - S.lastKey.at < 10 * 60 * 1000 ? ['good', 'Remote is talking to the phone'] : ['warn', 'Press a button on your remote to check it']);
  if (!(window.isSecureContext && navigator.wakeLock)) items.push(['warn', 'Set Auto-Lock to Never so the screen stays on']);
  items.push(['warn', 'Ring/silent switch off, volume up, Do Not Disturb on']);
  return `<ul class="checks">${items.map(([k, t]) => `<li class="${k}"><i>${k === 'good' ? '✓' : k === 'bad' ? '✕' : '•'}</i><span>${t}</span></li>`).join('')}</ul>`;
}

function viewShow(v) {
  const cues = S.show.cues;
  if (!S.armed) {
    const resume = S.standby > 0 && S.standby < cues.length;
    v.innerHTML = `
      <h1>${esc(S.show.name)}</h1>
      <p class="small">${cues.length} cues · ${S.shows.length > 1 ? `<a href="#" id="pickShow" style="color:var(--amber)">switch show</a>` : 'one show'}</p>
      <div class="card armcard">
        <div class="label">Before the curtain</div>
        ${preflight()}
        <button class="btn primary" id="armBtn" type="button">Arm the show</button>
        ${resume ? `<div class="row" style="margin-top:10px"><button class="btn ghost small grow" id="restart" type="button">Start from cue 1</button></div><p class="small">Picks up at cue ${S.standby + 1}, ${esc(cues[S.standby].name)}.</p>` : ''}
        <p class="small" style="margin-top:12px">Arming unlocks sound on this phone. Your remote does nothing until you arm.</p>
      </div>`;
    $('#armBtn').onclick = arm;
    const rs = $('#restart'); if (rs) rs.onclick = () => { S.standby = 0; S.live = -1; saveRun(); render(); };
    const ps = $('#pickShow'); if (ps) ps.onclick = e => { e.preventDefault(); S.tab = 'cues'; render(); };
    return;
  }
  const nxt = cues[S.standby];
  const liveCue = cues[S.live];
  const playing = Sound.playing();
  const nlook = nxt && nxt.light && lookById(nxt.light.lookId);
  v.innerHTML = `
    <div class="stage">
      <div class="nowline"><span class="label">Now: ${liveCue ? esc(liveCue.name) : 'top of show'}</span><button class="btn ghost small" id="disarm" type="button">Done</button></div>
      ${nxt ? `
      <div class="next">
        <div class="num">NEXT · ${S.standby + 1} / ${cues.length}</div>
        <div class="name">${esc(nxt.name)}</div>
        ${nxt.note ? `<div class="note">${esc(nxt.note)}</div>` : ''}
        <div class="acts">
          ${nxt.audio && nxt.audio.mode === 'play' ? `<span class="chip">♪ ${esc((audioById(nxt.audio.fileId) || { name: 'missing audio' }).name)}</span>` : ''}
          ${nxt.audio && nxt.audio.mode === 'fadeall' ? `<span class="chip">Fade audio out</span>` : ''}
          ${nlook ? `<span class="chip"><span class="sw" style="background:${nlook.layers[0].fx === 'off' ? '#000' : esc(nlook.layers[0].c1)}"></span>${esc(nlook.name)}</span>` : ''}
        </div>
      </div>` : `<div class="next end"><div class="num">END</div><div class="name">End of show</div><div class="note">Take your bow.</div></div>`}
      ${S.screenGo ? `<div class="gobar"><button class="btn" id="backBtn" type="button">Back</button><button class="btn primary go" id="goBtn" type="button"${nxt ? '' : ' disabled'}>GO</button><button class="btn" id="stopBtn" type="button">Fade</button></div>` : ''}
      <div class="playing" id="playing">${playing.map(trackRow).join('')}</div>
      <ul class="list" id="runlist">${cues.map((c, i) => `<li data-i="${i}" class="${i < S.standby && i !== S.live ? 'done' : ''}${i === S.standby ? ' standby' : ''}${i === S.live ? ' live' : ''}"><span class="n">${i + 1}</span><span class="t"><b>${esc(c.name)}</b><small>${esc(cueSummary(c))}</small></span></li>`).join('')}</ul>
      <p class="small">Tap a cue to make it next. It won't play until you press GO.</p>
    </div>`;
  $('#disarm').onclick = () => { if (Sound.playing().length && !confirm('Audio is still playing. Stop it and leave show mode?')) return; disarm(); };
  if (S.screenGo) { $('#goBtn').onclick = () => go(); $('#backBtn').onclick = () => back(); $('#stopBtn').onclick = () => softStop(); }
  $$('#runlist li').forEach(li => li.onclick = () => { S.standby = +li.dataset.i; saveRun(); render(); });
  const sb = $('#runlist li.standby'); if (sb && sb.scrollIntoView) sb.scrollIntoView({ block: 'nearest' });
}
function trackRow(ch) {
  const d = ch.el.duration, t = ch.el.currentTime;
  const f = audioById(ch.fileId);
  const pct = isFinite(d) && d > 0 ? (t / d) * 100 : 0;
  return `<div class="track"><div class="grow"><b>${esc(f ? f.name : 'Audio')}</b>${ch.el.loop ? ' <span class="small">loop</span>' : ''}<div class="bar"><i style="width:${pct.toFixed(1)}%"></i></div></div><span class="time">${ch.el.loop ? fmtTime(t) : '-' + fmtTime((d || 0) - t)}</span></div>`;
}
setInterval(() => { if (S.tab === 'show' && S.armed) { const p = $('#playing'); if (p) p.innerHTML = Sound.playing().map(trackRow).join(''); } }, 300);

/* ----- cues editor */
function viewCues(v) {
  const cues = S.show.cues;
  v.innerHTML = `
    <div class="row"><h1 class="grow">${esc(S.show.name)}</h1><button class="btn small" id="showsBtn" type="button">Shows</button></div>
    <ul class="list" id="cuelist">${cues.map((c, i) => `
      <li data-i="${i}"><span class="n">${i + 1}</span>
        <span class="t" data-edit="${i}"><b>${esc(c.name)}</b><small>${esc(cueSummary(c))}</small></span>
        <button class="iconbtn" data-up="${i}" type="button" aria-label="Move up">${ICON.up}</button>
        <button class="iconbtn" data-down="${i}" type="button" aria-label="Move down">${ICON.down}</button>
      </li>`).join('')}</ul>
    ${cues.length ? '' : '<p class="empty">No cues yet.</p>'}
    <div class="row" style="margin-top:14px"><button class="btn primary grow" id="addCue" type="button">Add cue</button></div>
    <p class="small">Tap a cue to edit it. Each cue can start a sound, fade sounds out, and set a lighting look.</p>`;
  $('#addCue').onclick = async () => { const c = newCue(); c.name = 'Cue ' + (cues.length + 1); cues.push(c); await saveShow(); render(); editCue(cues.length - 1); };
  $('#showsBtn').onclick = showsSheet;
  $$('[data-edit]').forEach(el => el.onclick = () => editCue(+el.dataset.edit));
  $$('[data-up]').forEach(el => el.onclick = async () => { const i = +el.dataset.up; if (i < 1) return; [cues[i - 1], cues[i]] = [cues[i], cues[i - 1]]; await saveShow(); render(); });
  $$('[data-down]').forEach(el => el.onclick = async () => { const i = +el.dataset.down; if (i >= cues.length - 1) return; [cues[i + 1], cues[i]] = [cues[i], cues[i + 1]]; await saveShow(); render(); });
}
function editCue(i) {
  const c = S.show.cues[i]; if (!c) return;
  const a = Object.assign({ mode: 'none', fileId: '', vol: 85, fadeIn: 0, loop: false, stopOthers: true, fadeOthers: 2000 }, c.audio || {});
  const lt = Object.assign({ lookId: '', fade: 1000 }, c.light || {});
  openSheet(`
    <h2>Cue ${i + 1}</h2>
    <label class="field"><span>Name</span><input type="text" id="cName" value="${esc(c.name)}" maxlength="60"></label>
    <label class="field"><span>Up-next line (what you'll see on stage)</span><textarea id="cNote" maxlength="200">${esc(c.note)}</textarea></label>
    <hr>
    <label class="field"><span>Sound</span><select id="aMode">
      <option value="none"${a.mode === 'none' ? ' selected' : ''}>No change</option>
      <option value="play"${a.mode === 'play' ? ' selected' : ''}>Play a track</option>
      <option value="fadeall"${a.mode === 'fadeall' ? ' selected' : ''}>Fade out all sound</option></select></label>
    <div id="playOpts">
      <label class="field"><span>Track</span><select id="aFile"><option value="">Choose…</option>${S.audio.map(f => `<option value="${esc(f.id)}"${f.id === a.fileId ? ' selected' : ''}>${esc(f.name)} (${fmtTime(f.duration)})</option>`).join('')}</select></label>
      ${S.audio.length ? '' : '<p class="small">Add tracks on the Audio tab first.</p>'}
      <label class="field"><span>Volume <b id="aVolV">${a.vol}%</b></span><input type="range" id="aVol" min="0" max="100" value="${a.vol}"></label>
      <label class="field"><span>Fade in (seconds)</span><input type="number" id="aFadeIn" min="0" max="30" step="0.5" value="${sec(a.fadeIn)}"></label>
      <label class="check"><input type="checkbox" id="aLoop"${a.loop ? ' checked' : ''}> Loop until a later cue fades it</label>
      <label class="check"><input type="checkbox" id="aStop"${a.stopOthers ? ' checked' : ''}> Fade out whatever is already playing</label>
    </div>
    <label class="field" id="fadeOthersF"><span>Fade-out time (seconds)</span><input type="number" id="aFadeOut" min="0" max="30" step="0.5" value="${sec(a.fadeOthers)}"></label>
    <hr>
    <label class="field"><span>Lights</span><select id="lLook"><option value="">No change</option>${S.looks.map(l => `<option value="${esc(l.id)}"${l.id === lt.lookId ? ' selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label>
    <label class="field"><span>Light fade (seconds)</span><input type="number" id="lFade" min="0" max="30" step="0.5" value="${sec(lt.fade)}"></label>
    <div class="foot">
      <button class="btn danger" id="delCue" type="button">Delete</button>
      <button class="btn" id="dupCue" type="button">Duplicate</button>
      <button class="btn" id="testCue" type="button">Test</button>
      <button class="btn primary" id="saveCue" type="button">Save</button>
    </div>`, sh => {
    const sync = () => {
      const m = $('#aMode').value;
      $('#playOpts').hidden = m !== 'play';
      $('#fadeOthersF').hidden = !(m === 'fadeall' || (m === 'play' && $('#aStop').checked));
    };
    $('#aMode').onchange = sync; $('#aStop').onchange = sync; sync();
    $('#aVol').oninput = e => { $('#aVolV').textContent = e.target.value + '%'; };
    const read = () => ({
      name: $('#cName').value.trim() || 'Untitled cue', note: $('#cNote').value.trim(),
      audio: { mode: $('#aMode').value, fileId: $('#aFile').value, vol: +$('#aVol').value, fadeIn: Math.round(+$('#aFadeIn').value * 1000) || 0, loop: $('#aLoop').checked, stopOthers: $('#aStop').checked, fadeOthers: Math.round(+$('#aFadeOut').value * 1000) || 0 },
      light: { lookId: $('#lLook').value, fade: Math.round(+$('#lFade').value * 1000) || 0 }
    });
    $('#saveCue').onclick = async () => { Object.assign(c, read()); await saveShow(); closeSheet(); render(); };
    $('#testCue').onclick = () => { Sound.arm(); const t = Object.assign({}, c, read()); fire(t); toast(Lights.online ? 'Playing this cue' : 'Playing this cue (no lights box)'); };
    $('#dupCue').onclick = async () => { const d = JSON.parse(JSON.stringify(Object.assign({}, c, read()))); d.id = uid(); d.name += ' (copy)'; S.show.cues.splice(i + 1, 0, d); await saveShow(); closeSheet(); render(); };
    $('#delCue').onclick = async () => { if (!confirm('Delete this cue?')) return; S.show.cues.splice(i, 1); if (S.standby > S.show.cues.length) S.standby = S.show.cues.length; await saveShow(); closeSheet(); render(); };
  });
}
function showsSheet() {
  openSheet(`
    <h2>Shows</h2>
    <ul class="list">${S.shows.map(s => `<li><span class="t" data-pick="${esc(s.id)}"><b>${esc(s.name)}</b><small>${s.cues.length} cues${s.id === S.show.id ? ' · open now' : ''}</small></span></li>`).join('')}</ul>
    <label class="field"><span>Rename this show</span><input type="text" id="shName" value="${esc(S.show.name)}" maxlength="60"></label>
    <div class="foot">
      <button class="btn danger" id="shDel" type="button"${S.shows.length < 2 ? ' disabled' : ''}>Delete</button>
      <button class="btn" id="shNew" type="button">New show</button>
      <button class="btn primary" id="shSave" type="button">Done</button>
    </div>`, () => {
    $$('[data-pick]').forEach(el => el.onclick = async () => { S.show = S.shows.find(s => s.id === el.dataset.pick); S.standby = 0; S.live = -1; await DB.setMeta('currentShow', S.show.id); await saveRun(); closeSheet(); render(); });
    $('#shSave').onclick = async () => { S.show.name = $('#shName').value.trim() || S.show.name; await saveShow(); closeSheet(); render(); };
    $('#shNew').onclick = async () => { const sh = { id: uid(), name: 'New show', updated: Date.now(), cues: [] }; S.shows.push(sh); await DB.put('shows', sh); S.show = sh; S.standby = 0; S.live = -1; await DB.setMeta('currentShow', sh.id); closeSheet(); render(); };
    $('#shDel').onclick = async () => { if (!confirm('Delete "' + S.show.name + '" and all its cues? Audio stays.')) return; await DB.del('shows', S.show.id); S.shows = S.shows.filter(s => s.id !== S.show.id); S.show = S.shows[0]; await DB.setMeta('currentShow', S.show.id); S.standby = 0; S.live = -1; closeSheet(); render(); };
  });
}

/* ----- audio library */
function viewAudio(v) {
  const used = id => S.shows.some(s => s.cues.some(c => c.audio && c.audio.fileId === id));
  const total = S.audio.reduce((n, a) => n + (a.size || 0), 0);
  v.innerHTML = `
    <h1>Audio</h1>
    <p class="small">Tracks live on this phone, inside this copy of Cue. ${(total / 1048576).toFixed(1)} MB stored.</p>
    <label class="btn primary" style="width:100%" for="addAudio">Add tracks from Files</label>
    <input type="file" id="addAudio" accept="audio/*,.mp3,.m4a,.wav,.aac" multiple hidden>
    <ul class="list" style="margin-top:12px">${S.audio.map(a => `
      <li><button class="iconbtn" data-prev="${esc(a.id)}" type="button" aria-label="Preview">${ICON.play}</button>
        <span class="t" data-ren="${esc(a.id)}"><b>${esc(a.name)}</b><small>${fmtTime(a.duration)} · ${((a.size || 0) / 1048576).toFixed(1)} MB${used(a.id) ? '' : ' · not in a cue'}</small></span>
        <button class="btn small danger" data-del="${esc(a.id)}" type="button">Delete</button></li>`).join('')}</ul>
    ${S.audio.length ? '' : '<p class="empty">No tracks yet. MP3, M4A and WAV all work.</p>'}`;
  $('#addAudio').onchange = async e => {
    const files = Array.from(e.target.files || []); if (!files.length) return;
    toast('Adding ' + files.length + ' track' + (files.length > 1 ? 's' : '') + '…');
    for (const f of files) await addAudioFile(f);
    render(); toast('Added');
  };
  let prevCh = null;
  $$('[data-prev]').forEach(b => b.onclick = async () => {
    Sound.arm();
    if (prevCh && Sound.busy(prevCh) && prevCh.fileId === b.dataset.prev) { Sound.fadeOut(prevCh, 300); prevCh = null; return; }
    Sound.fadeAll(200); prevCh = await Sound.play(b.dataset.prev, { vol: 85, fadeIn: 0, loop: false, label: 'Preview' });
  });
  $$('[data-ren]').forEach(el => el.onclick = async () => {
    const a = audioById(el.dataset.ren); const n = prompt('Track name', a.name); if (!n) return;
    const rec = await DB.get('audio', a.id); rec.name = n.trim(); await DB.put('audio', rec); a.name = rec.name; render();
  });
  $$('[data-del]').forEach(b => b.onclick = async () => {
    const id = b.dataset.del; if (!confirm(used(id) ? 'This track is used in a cue. Delete it anyway?' : 'Delete this track?')) return;
    await DB.del('audio', id); Sound.forget(id); S.audio = S.audio.filter(a => a.id !== id); render();
  });
}
function probeDuration(blob) {
  return new Promise(res => {
    const el = new Audio(); const u = URL.createObjectURL(blob); let done = false;
    const fin = d => { if (done) return; done = true; URL.revokeObjectURL(u); res(isFinite(d) ? d : 0); };
    el.preload = 'metadata'; el.onloadedmetadata = () => fin(el.duration); el.onerror = () => fin(0);
    setTimeout(() => fin(0), 4000); el.src = u;
  });
}
async function addAudioFile(file, keepId) {
  const duration = await probeDuration(file);
  const rec = { id: keepId || uid(), name: (file.name || 'Track').replace(/\.[^.]+$/, ''), type: file.type || 'audio/mpeg', size: file.size, duration, blob: file, added: Date.now() };
  await DB.put('audio', rec);
  S.audio = S.audio.filter(a => a.id !== rec.id).concat({ id: rec.id, name: rec.name, type: rec.type, size: rec.size, duration });
  return rec;
}

/* ----- looks */
function viewLooks(v) {
  v.innerHTML = `
    <h1>Looks</h1>
    <p class="small">A look is what the strips do. Cues point to a look, so change it here and every cue using it follows.</p>
    <ul class="list">${S.looks.map(l => `<li data-look="${esc(l.id)}">${swatch(l)}<span class="t"><b>${esc(l.name)}</b><small>${l.layers.map(y => (y.zone < 0 ? 'All strips' : esc(S.zones[y.zone] || 'Strip ' + (y.zone + 1))) + ': ' + FXNAME[y.fx]).join(' · ')}</small></span></li>`).join('')}</ul>
    <div class="row" style="margin-top:14px"><button class="btn primary grow" id="addLook" type="button">New look</button><button class="btn" id="blackout" type="button">Blackout now</button></div>`;
  $$('[data-look]').forEach(li => li.onclick = () => editLook(lookById(li.dataset.look)));
  $('#addLook').onclick = () => editLook({ id: uid(), name: 'New look', layers: [{ zone: -1, fx: 'solid', c1: '#ffb35c', c2: '#000000', bri: 150, speed: 50 }] }, true);
  $('#blackout').onclick = () => { Lights.send(null, 500); toast(Lights.online ? 'Blackout' : 'No lights box connected'); };
}
function editLook(look, isNew) {
  const L = JSON.parse(JSON.stringify(look));
  const zoneCount = Lights.info && Lights.info.zones ? Lights.info.zones.length : 3;
  const layerHtml = (y, j) => `
    <div class="card" data-layer="${j}">
      <div class="row"><select data-k="zone" class="grow"><option value="-1"${y.zone < 0 ? ' selected' : ''}>All strips</option>${Array.from({ length: zoneCount }, (_, z) => `<option value="${z}"${y.zone === z ? ' selected' : ''}>${esc(S.zones[z] || 'Strip ' + (z + 1))}</option>`).join('')}</select>
      ${L.layers.length > 1 ? `<button class="btn small danger" data-rm="${j}" type="button">Remove</button>` : ''}</div>
      <label class="field"><span>Effect</span><select data-k="fx">${FX.map(([k, n]) => `<option value="${k}"${y.fx === k ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      <div class="row"><label class="field"><span>Color</span><input type="color" data-k="c1" value="${esc(y.c1)}"></label><label class="field"><span>Second color</span><input type="color" data-k="c2" value="${esc(y.c2)}"></label></div>
      <label class="field"><span>Brightness</span><input type="range" data-k="bri" min="0" max="255" value="${y.bri}"></label>
      <label class="field"><span>Speed</span><input type="range" data-k="speed" min="1" max="100" value="${y.speed}"></label>
    </div>`;
  const draw = () => openSheet(`
    <h2>${isNew ? 'New look' : 'Edit look'}</h2>
    <label class="field"><span>Name</span><input type="text" id="lName" value="${esc(L.name)}" maxlength="40"></label>
    ${L.layers.map(layerHtml).join('')}
    <button class="btn small" id="addLayer" type="button">Add a strip to this look</button>
    <p class="small">With the lights box connected, changes show on the strips as you go.</p>
    <div class="foot">
      ${isNew ? '<span></span>' : '<button class="btn danger" id="lDel" type="button">Delete</button>'}
      <button class="btn" id="lTry" type="button">Try it</button>
      <button class="btn primary" id="lSave" type="button">Save</button>
    </div>`, sh => {
    let liveT = 0;
    const pull = () => { L.name = $('#lName').value.trim() || 'Look'; $$('[data-layer]', sh).forEach(card => { const y = L.layers[+card.dataset.layer]; $$('[data-k]', card).forEach(inp => { const k = inp.dataset.k; y[k] = (k === 'c1' || k === 'c2' || k === 'fx') ? inp.value : +inp.value; }); }); };
    $$('[data-k]', sh).forEach(inp => inp.oninput = () => { pull(); clearTimeout(liveT); liveT = setTimeout(() => Lights.send(L, 150), 120); });
    $('#addLayer').onclick = () => { pull(); L.layers.push({ zone: 0, fx: 'solid', c1: '#7a3cff', c2: '#000000', bri: 150, speed: 50 }); draw(); };
    $$('[data-rm]', sh).forEach(b => b.onclick = () => { pull(); L.layers.splice(+b.dataset.rm, 1); draw(); });
    $('#lTry').onclick = () => { pull(); Lights.send(L, 600); toast(Lights.online ? 'Sent to the lights' : 'No lights box connected'); };
    $('#lSave').onclick = async () => { pull(); await DB.put('looks', L); const i = S.looks.findIndex(x => x.id === L.id); if (i >= 0) S.looks[i] = L; else S.looks.push(L); closeSheet(); render(); };
    const d = $('#lDel'); if (d) d.onclick = async () => {
      const users = S.shows.reduce((n, s) => n + s.cues.filter(c => c.light && c.light.lookId === L.id).length, 0);
      if (!confirm(users ? `${users} cue${users > 1 ? 's use' : ' uses'} this look. Delete it anyway?` : 'Delete this look?')) return;
      await DB.del('looks', L.id); S.looks = S.looks.filter(x => x.id !== L.id); closeSheet(); render();
    };
  });
  draw();
}

/* ----- setup */
function renderKeyTest() { const el = $('#keyTest'); if (el && S.lastKey) { const act = actionFor(S.lastKey.key); el.innerHTML = `Last button: <span class="kbd">${esc(keyName(S.lastKey.key))}</span> → ${act ? ({ go: '<b>Next</b>', back: '<b>Back</b>', stop: '<b>Fade audio</b>' })[act] : 'not used'}`; } }
function viewSetup(v) {
  const kl = k => (S.keys[k] || []).map(x => `<span class="kbd">${esc(keyName(x))}</span>`).join(' ');
  const reach = Lights.canReach();
  v.innerHTML = `
    <h1>Setup</h1>
    <div class="card">
      <h2>Remote</h2>
      <p class="small">Pair your page-turner in iPhone Settings > Bluetooth. Then press its buttons here.</p>
      <p id="keyTest" class="banner">${S.learn ? 'Press the remote button for ' + ({ go: 'Next', back: 'Back', stop: 'Fade audio' })[S.learn] + '…' : 'Press a button on your remote.'}</p>
      <div class="row wrap"><span class="grow"><b>Next</b> ${kl('go')}</span><button class="btn small" data-learn="go" type="button">Set</button></div>
      <div class="row wrap" style="margin-top:8px"><span class="grow"><b>Back</b> ${kl('back')}</span><button class="btn small" data-learn="back" type="button">Set</button></div>
      <div class="row wrap" style="margin-top:8px"><span class="grow"><b>Fade audio</b> ${kl('stop')}</span><button class="btn small" data-learn="stop" type="button">Set</button></div>
      <div class="row" style="margin-top:10px"><button class="btn small ghost" id="keysReset" type="button">Reset buttons</button></div>
      <label class="check"><input type="checkbox" id="screenGo"${S.screenGo ? ' checked' : ''}> Show GO, Back and Fade buttons on screen too</label>
    </div>
    <div class="card">
      <h2>Lights</h2>
      ${reach ? `<p class="small">${Lights.online ? 'Connected to ' + esc((Lights.info && Lights.info.name) || 'Cue Lights') + ' (firmware ' + esc((Lights.info && Lights.info.ver) || '?') + ').' : 'Not connected. Join the Cue-Stage Wi-Fi, then check again.'}</p>
        <button class="btn small" id="probe" type="button">Check again</button>` :
      `<p class="small">This copy is for building cues and rehearsing sound. For lights, join the <b>Cue-Stage</b> Wi-Fi and open <code>http://192.168.4.1</code>. That copy has its own storage, so move your show over with Export and Import below.</p>`}
      ${[0, 1, 2].map(z => `<label class="field"><span>Name for strip ${z + 1}</span><input type="text" data-zone="${z}" value="${esc(S.zones[z])}" maxlength="24"></label>`).join('')}
    </div>
    <div class="card">
      <h2>Move a show</h2>
      <p class="small">Export makes one file with this show, its looks and its audio. Import it in the other copy of Cue.</p>
      <div class="row wrap"><button class="btn" id="exportBtn" type="button">Export show</button><label class="btn" for="importFile">Import show</label><input type="file" id="importFile" hidden></div>
    </div>
    <div class="card">
      <h2>Show day</h2>
      <p class="small">Turn on Do Not Disturb, set Auto-Lock to Never, flip the ring/silent switch off, and keep the phone on a charger if you can. Open Cue from your Home Screen, arm, and press your remote once to check it.</p>
    </div>
    <p class="small">Cue ${VERSION}</p>`;
  renderKeyTest();
  $$('[data-learn]').forEach(b => b.onclick = () => { S.learn = b.dataset.learn; b.blur(); render(); });
  $('#keysReset').onclick = async () => { S.keys = JSON.parse(JSON.stringify(DEFAULT_KEYS)); await DB.setMeta('keys', S.keys); render(); };
  $('#screenGo').onchange = e => { S.screenGo = e.target.checked; DB.setMeta('screenGo', S.screenGo); };
  const pb = $('#probe'); if (pb) pb.onclick = async () => { await Lights.probe(); render(); };
  $$('[data-zone]').forEach(inp => inp.onchange = () => { S.zones[+inp.dataset.zone] = inp.value.trim() || 'Strip ' + (+inp.dataset.zone + 1); DB.setMeta('zones', S.zones); });
  $('#exportBtn').onclick = exportShow;
  $('#importFile').onchange = async e => { const f = e.target.files && e.target.files[0]; if (f) { try { await importShow(f); } catch (err) { toast('That file is not a Cue show'); } } e.target.value = ''; };
}

/* ------------------------------------------------------------------ export / import
   File: "CUESHOW1" + uint32 json length + json + audio bytes back to back. */
async function buildExport(show) {
  const lookIds = new Set(show.cues.map(c => c.light && c.light.lookId).filter(Boolean));
  const fileIds = Array.from(new Set(show.cues.map(c => c.audio && c.audio.fileId).filter(Boolean)));
  const audio = [], blobs = []; let off = 0;
  for (const id of fileIds) {
    const r = await DB.get('audio', id); if (!r) continue;
    audio.push({ id: r.id, name: r.name, type: r.type, size: r.blob.size, duration: r.duration, offset: off });
    blobs.push(r.blob); off += r.blob.size;
  }
  const meta = { v: 1, app: 'cue', show, looks: S.looks.filter(l => lookIds.has(l.id)), zones: S.zones, audio };
  const json = new TextEncoder().encode(JSON.stringify(meta));
  const head = new Uint8Array(12); head.set(new TextEncoder().encode('CUESHOW1'), 0); new DataView(head.buffer).setUint32(8, json.length, true);
  return new Blob([head, json].concat(blobs), { type: 'application/octet-stream' });
}
async function exportShow() {
  const blob = await buildExport(S.show);
  const name = (S.show.name.replace(/[^\w\- ]+/g, '').trim() || 'show') + '.cueshow';
  let file = null; try { file = new File([blob], name, { type: 'application/octet-stream' }); } catch (e) {}
  if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: S.show.name }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  toast('Saved ' + name);
}
async function readSlice(blob, a, b) {
  const s = blob.slice(a, b);
  if (s.arrayBuffer) return s.arrayBuffer();
  return new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => rej(fr.error); fr.readAsArrayBuffer(s); });
}
async function importShow(file) {
  const head = new Uint8Array(await readSlice(file, 0, 12));
  if (new TextDecoder().decode(head.slice(0, 8)) !== 'CUESHOW1') throw new Error('bad');
  const len = new DataView(head.buffer).getUint32(8, true);
  const meta = JSON.parse(new TextDecoder().decode(await readSlice(file, 12, 12 + len)));
  const base = 12 + len;
  for (const a of meta.audio) {
    const blob = file.slice(base + a.offset, base + a.offset + a.size, a.type);
    const copy = new Blob([await readSlice(blob, 0, a.size)], { type: a.type });
    const rec = { id: a.id, name: a.name, type: a.type, size: a.size, duration: a.duration, blob: copy, added: Date.now() };
    await DB.put('audio', rec); Sound.forget(a.id);
    S.audio = S.audio.filter(x => x.id !== a.id).concat({ id: a.id, name: a.name, type: a.type, size: a.size, duration: a.duration });
  }
  for (const l of meta.looks) { await DB.put('looks', l); const i = S.looks.findIndex(x => x.id === l.id); if (i >= 0) S.looks[i] = l; else S.looks.push(l); }
  const exists = S.shows.find(s => s.id === meta.show.id);
  if (exists && !confirm('Replace "' + exists.name + '" with the imported copy?')) return;
  meta.show.updated = Date.now();
  await DB.put('shows', meta.show);
  S.shows = S.shows.filter(s => s.id !== meta.show.id).concat(meta.show);
  S.show = meta.show; S.standby = 0; S.live = -1;
  if (meta.zones) { S.zones = meta.zones; await DB.setMeta('zones', S.zones); }
  await DB.setMeta('currentShow', S.show.id); await saveRun();
  toast('Imported ' + meta.show.name + ' with ' + meta.audio.length + ' track' + (meta.audio.length === 1 ? '' : 's'));
  render();
}

/* ------------------------------------------------------------------ boot */
$$('.tabs button').forEach(b => b.onclick = () => { S.tab = b.dataset.tab; S.learn = null; closeSheet(); render(); $('#view').scrollTop = 0; window.scrollTo(0, 0); });
$('#lightsPill').onclick = () => { S.tab = 'setup'; render(); };
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('dblclick', e => e.preventDefault(), { passive: false });

window.CueApp = { S, Sound, Lights, go, back, softStop, arm, fire, buildExport, importShow, addAudioFile, ready: null };
window.CueApp.ready = load().then(() => {
  render(); Lights.probe();
  setInterval(() => { if (Lights.canReach() && !(S.armed && Lights.online)) Lights.probe(); }, 8000);
  if ('serviceWorker' in navigator && window.isSecureContext && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}).catch(err => { $('#view').innerHTML = '<p class="banner bad">Cue could not open its storage on this phone. In Safari, turn off Private Browsing and try again.</p>'; console.error(err); });
})();
