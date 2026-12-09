// Play-through test of the Cue app in a fake browser (jsdom), with a fake lights box and fake audio.
// Run: NODE_PATH=<dir with jsdom + fake-indexeddb> node test/app_test.js
const fs = require('fs'), path = require('path');
const { JSDOM } = require('jsdom');
const { IDBFactory } = require('fake-indexeddb');
const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').replace('<script src="app.js"></script>', '');
const appJs = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0, passes = 0;
const check = (c, msg) => { if (c) passes++; else { fails++; console.log('FAIL:', msg); } };

function makeWindow(url, idb, lightsLog) {
  const dom = new JSDOM(html, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  w.indexedDB = idb; w.Blob = Blob; w.File = File; w.confirm = () => true; w.prompt = () => null;
  w.TextEncoder = TextEncoder; w.TextDecoder = TextDecoder;
  w.HTMLElement.prototype.scrollIntoView = function () {};
  w.scrollTo = () => {};
  let urlN = 0; const blobs = new Map();
  w.URL.createObjectURL = b => { const u = 'blob:fake/' + (++urlN); blobs.set(u, b); return u; };
  w.URL.revokeObjectURL = u => blobs.delete(u);
  // fake audio element
  const audios = [];
  class FakeAudio {
    constructor() { this.paused = true; this.loop = false; this.volume = 1; this.currentTime = 0; this.duration = NaN; this.src = ''; this.attrs = {}; this.listeners = {}; this.plays = []; audios.push(this); }
    setAttribute(k, v) { this.attrs[k] = v; }
    addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
    set src(v) { this._src = v; const b = blobs.get(v); this.duration = b && b.fakeDuration ? b.fakeDuration : (b ? 30 : 0.1); if (this._onmeta) setTimeout(() => this.onloadedmetadata && this.onloadedmetadata(), 1); }
    get src() { return this._src; }
    set onloadedmetadata(f) { this._olm = f; this._onmeta = true; if (this._src) setTimeout(() => f(), 1); }
    get onloadedmetadata() { return this._olm; }
    play() { this.paused = false; this.plays.push(this._src); return Promise.resolve(); }
    pause() { this.paused = true; }
    finish() { this.paused = true; (this.listeners.ended || []).forEach(f => f()); }
  }
  w.Audio = FakeAudio;
  class Param { constructor() { this.value = 1; this.log = []; } cancelScheduledValues() {} setValueAtTime(v, t) { this.value = v; this.log.push(['set', v]); } linearRampToValueAtTime(v, t) { this.log.push(['ramp', v, t]); this.value = v; } }
  w.AudioContext = class { constructor() { this.state = 'suspended'; this.currentTime = 0; } resume() { this.state = 'running'; return Promise.resolve(); } createMediaElementSource(el) { return { el, connect(g) { return g; } }; } createGain() { return { gain: new Param(), connect() {} }; } get destination() { return {}; } };
  // fake lights box
  w.fetch = async (u, opt = {}) => {
    u = String(u);
    if (!lightsLog) throw new TypeError('Load failed');
    if (u.endsWith('api/status')) return { ok: true, json: async () => ({ ok: true, name: 'Cue Lights', ver: '1.0.0', zones: [{ zone: 0, leds: 60 }, { zone: 1, leds: 30 }] }) };
    if (u.endsWith('api/look')) { lightsLog.push(opt.body); return { ok: true }; }
    return { ok: false };
  };
  w.eval(appJs);
  return { w, dom, audios, blobs };
}
const key = (w, k, extra = {}) => w.document.dispatchEvent(new w.KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, extra)));
const click = (w, sel) => { const el = w.document.querySelector(sel); if (!el) throw new Error('missing ' + sel); el.click(); };
const text = w => w.document.querySelector('#view').textContent.replace(/\s+/g, ' ');
function fakeFile(name, seconds) { const f = new File([new Uint8Array(4000 + name.length)], name, { type: 'audio/mpeg' }); f.fakeDuration = seconds; return f; }

(async () => {
  const idb = new IDBFactory();
  const lights = [];
  let { w, audios } = makeWindow('http://192.168.4.1/', idb, lights);
  const A = w.CueApp; await A.ready; await sleep(30);
  const S = A.S;
  check(S.show && S.show.cues.length === 6, 'seed show with 6 cues');
  check(S.looks.length === 8, 'seed looks');
  check(Object.keys(S.keys).length === 3, 'default keys');
  check(w.document.querySelector('#armBtn'), 'arm button on show tab');
  check(A.Lights.online, 'lights box found');
  check(w.document.querySelector('#lightsText').textContent === 'Lights on', 'pill says Lights on');

  // add three tracks through the Audio tab code path
  const walkin = await A.addAudioFile(fakeFile('Walk-in music.mp3', 180));
  const theme = await A.addAudioFile(fakeFile('Seance theme.m4a', 95));
  const thunder = await A.addAudioFile(fakeFile('Thunder.wav', 4));
  check(S.audio.length === 3, 'three tracks stored');
  click(w, '.tabs button[data-tab="audio"]');
  check(text(w).includes('Walk-in music') && text(w).includes('3:00'), 'audio tab lists track with duration');

  // build cues through the editor form
  click(w, '.tabs button[data-tab="cues"]');
  const setCue = async (i, f) => {
    w.document.querySelector(`[data-edit="${i}"]`).click();
    const $ = s => w.document.querySelector(s);
    if (f.mode) { $('#aMode').value = f.mode; $('#aMode').dispatchEvent(new w.Event('change')); }
    if (f.file) $('#aFile').value = f.file;
    if (f.vol != null) $('#aVol').value = f.vol;
    if (f.fadeIn != null) $('#aFadeIn').value = f.fadeIn;
    if (f.loop != null) $('#aLoop').checked = f.loop;
    if (f.stop != null) { $('#aStop').checked = f.stop; $('#aStop').dispatchEvent(new w.Event('change')); }
    if (f.fadeOut != null) $('#aFadeOut').value = f.fadeOut;
    if (f.note != null) $('#cNote').value = f.note;
    $('#saveCue').click(); await sleep(20);
  };
  await setCue(0, { mode: 'play', file: walkin.id, vol: 70, loop: true, stop: true, fadeOut: 0 });
  await setCue(1, { mode: 'fadeall', fadeOut: 3 });
  await setCue(2, { mode: 'play', file: theme.id, vol: 80, fadeIn: 2, stop: false });
  await setCue(3, { mode: 'play', file: thunder.id, vol: 100, stop: false });
  await setCue(4, { mode: 'fadeall', fadeOut: 4 });
  check(S.show.cues[0].audio.mode === 'play' && S.show.cues[0].audio.loop && S.show.cues[0].audio.vol === 70, 'cue 1 saved from form');
  check(S.show.cues[2].audio.fadeIn === 2000 && S.show.cues[2].audio.stopOthers === false, 'cue 3 fade-in saved');
  check(S.show.cues[1].audio.fadeOthers === 3000, 'cue 2 fade-out saved');
  check(text(w).includes('♪ Walk-in music (loop)'), 'cue list summary shows track');

  // reorder a cue down and back
  w.document.querySelector('[data-down="4"]').click(); await sleep(20);
  check(S.show.cues[5].name === 'Bow', 'move down works');
  w.document.querySelector('[data-up="5"]').click(); await sleep(20);
  check(S.show.cues[4].name === 'Bow', 'move up works');

  // remote before arming does nothing
  click(w, '.tabs button[data-tab="show"]');
  const preLights = lights.length;
  key(w, 'ArrowRight'); await sleep(10);
  check(S.live === -1 && S.standby === 0 && lights.length === preLights, 'remote ignored before Arm');
  check(text(w).includes('All audio is on this phone'), 'preflight: audio present');
  check(text(w).includes('Remote is talking to the phone'), 'preflight saw the remote press');

  // arm and run the whole show from the remote
  click(w, '#armBtn'); await sleep(30);
  check(A.Sound.chans.length === 4 && A.Sound.ctx.state === 'running', 'arm unlocks 4 audio channels');
  check(w.document.body.classList.contains('running'), 'tabs hidden while running');
  check(text(w).includes('NEXT · 1 / 6') && text(w).includes('House to half'), 'standby shows cue 1');
  const ch = () => A.Sound.chans;
  const playingNames = () => A.Sound.playing().map(c => A.S.audio.find(a => a.id === c.fileId).name).sort();

  key(w, 'ArrowRight'); await sleep(40);
  check(S.live === 0 && S.standby === 1, 'GO fired cue 1');
  check(lights.length === preLights + 1 && lights[lights.length - 1].includes('fx=solid') && lights[lights.length - 1].startsWith('fade=3000'), 'cue 1 sent Ghost light with 3 s fade');
  check(JSON.stringify(playingNames()) === '["Walk-in music"]', 'walk-in music playing');
  const walkCh = A.Sound.playing()[0];
  check(walkCh.el.loop === true && Math.abs(walkCh.gain.gain.value - 0.7) < 1e-9, 'walk-in loops at 70%');
  check(text(w).includes('NEXT · 2 / 6') && text(w).includes('Opening'), 'standby moved to cue 2');

  // a bouncy remote: second press within 350 ms ignored; held key repeat ignored
  key(w, 'ArrowRight', { repeat: true }); await sleep(10);
  check(S.standby === 1, 'key repeat ignored');
  key(w, 'PageDown'); await sleep(5);
  check(S.standby === 1, 'double press within 350 ms ignored');
  await sleep(360);

  key(w, 'PageDown'); await sleep(40);
  check(S.live === 1 && lights[lights.length - 1].includes('fx=candle'), 'cue 2: candle look');
  const walkLog = walkCh.gain.gain.log;
  check(walkLog.some(x => x[0] === 'ramp' && x[1] === 0 && Math.abs(x[2] - 3) < 1e-9), 'cue 2 faded walk-in over 3 s');
  await sleep(3100);
  check(walkCh.el.paused && walkCh.fileId === '', 'walk-in stopped after fade');

  key(w, ' '); await sleep(40);
  check(S.live === 2 && JSON.stringify(playingNames()) === '["Seance theme"]', 'cue 3: theme playing');
  const themeCh = A.Sound.playing()[0];
  check(themeCh.gain.gain.log.some(x => x[0] === 'set' && x[1] === 0) && themeCh.gain.gain.log.some(x => x[0] === 'ramp' && Math.abs(x[1] - 0.8) < 1e-9 && Math.abs(x[2] - 2) < 1e-9), 'theme fades in to 80% over 2 s');
  check(lights[lights.length - 1].includes('fx=breathe') && lights[lights.length - 1].includes('c1=7a3cff'), 'cue 3: séance purple breathe');
  await sleep(360);

  // back moves standby without firing anything
  const nLights = lights.length;
  key(w, 'ArrowLeft'); await sleep(20);
  check(S.standby === 2 && S.live === 2 && lights.length === nLights, 'Back moves standby only, fires nothing');
  key(w, 'ArrowRight'); await sleep(360);   // goes back to cue 4 standby (re-arming cue 3? no: standby was 2, GO re-fires cue 3)
  check(S.live === 2 && S.standby === 3, 'GO after Back re-fires the cue you backed onto');
  check(A.Sound.playing().length === 2, 'theme re-fired on a second channel (no stop-others)');
  A.Sound.fadeAll(0); await sleep(80);
  key(w, 'Enter'); await sleep(40);
  check(S.live === 3 && JSON.stringify(playingNames()) === '["Thunder"]' && lights[lights.length - 1].includes('fx=lightning'), 'cue 4: thunder + lightning');
  A.Sound.playing()[0].el.finish();
  check(A.Sound.playing().length === 0, 'thunder ended cleanly');
  await sleep(360);

  // soft stop key
  key(w, 'ArrowRight'); await sleep(360);
  check(S.live === 4, 'cue 5 fired');
  key(w, 'ArrowRight'); await sleep(40);
  check(S.live === 5 && S.standby === 6 && lights[lights.length - 1].includes('fx=off'), 'cue 6: blackout');
  check(text(w).includes('End of show'), 'end of show shown');
  await sleep(360);
  key(w, 'ArrowRight'); await sleep(20);
  check(S.standby === 6, 'GO at end does nothing');
  // fade key
  await A.Sound.play(theme.id, { vol: 50 }); key(w, 'b'); await sleep(20);
  check(A.Sound.chans.every(c => c.gain.gain.value === 0 || !c.fileId), "'b' fades audio");

  // tap a cue in the list to jump standby, then on-screen GO
  w.document.querySelector('#runlist li[data-i="2"]').click(); await sleep(10);
  check(S.standby === 2 && S.live === 5, 'tap list jumps standby without firing');
  click(w, '#goBtn'); await sleep(20);
  check(S.live === 2, 'on-screen GO works');
  check(lights.every(b => /^fade=\d+\n(z=-?\d;fx=\w+;c1=[0-9a-f]{6};c2=[0-9a-f]{6};bri=\d+;sp=\d+\n)+$/.test(b)), 'every lights message matches the firmware format');

  // reload mid-show: resumes at the same cue, needs arming again
  const standbyBefore = S.standby;
  ({ w, audios } = makeWindow('http://192.168.4.1/', idb, lights));
  await w.CueApp.ready; await sleep(30);
  check(w.CueApp.S.standby === standbyBefore && !w.CueApp.S.armed, 'reload resumes position, disarmed');
  check(text(w).includes('Picks up at cue ' + (standbyBefore + 1)), 'resume message shown');
  check(w.CueApp.S.audio.length === 3 && w.CueApp.S.show.cues[0].audio.loop, 'audio and cues survived reload');

  // remap the Next button to 'n' via Learn
  click(w, '.tabs button[data-tab="setup"]');
  w.document.querySelector('[data-learn="go"]').click(); key(w, 'n'); await sleep(20);
  check(w.CueApp.S.keys.go[0] === 'n', 'learned n as Next');
  click(w, '.tabs button[data-tab="show"]'); click(w, '#restart'); click(w, '#armBtn'); await sleep(20);
  key(w, 'n'); await sleep(30);
  check(w.CueApp.S.live === 0, 'learned key fires GO');

  // export, then import into an empty copy (like moving from GitHub Pages to the lights box)
  const blob = await w.CueApp.buildExport(w.CueApp.S.show);
  check(blob.size > 12000, 'export bundles audio (' + blob.size + ' bytes)');
  const file2 = new File([await blob.arrayBuffer()], 'My Show.cueshow');
  const other = makeWindow('https://bkengelmann.github.io/Cue/', new IDBFactory(), null);
  await other.w.CueApp.ready; await sleep(20);
  check(!other.w.CueApp.Lights.canReach() && other.w.document.querySelector('#lightsText').textContent === 'Rehearsal', 'Pages copy is in rehearsal mode');
  await other.w.CueApp.importShow(file2); await sleep(20);
  const O = other.w.CueApp.S;
  check(O.show.name === 'My Show' && O.show.cues.length === 6 && O.audio.length === 3, 'import brought cues and audio');
  check(O.show.cues[0].audio.fileId === walkin.id && O.audio.find(a => a.id === walkin.id).duration === 180, 'imported track ids match');
  check(O.looks.some(l => l.name === 'Séance'), 'imported looks');
  other.w.document.querySelector('#armBtn').click(); await sleep(20);
  key(other.w, 'ArrowRight'); await sleep(30);
  check(O.live === 0 && other.w.CueApp.Sound.playing().length === 1, 'imported show plays (rehearsal, no lights)');

  // look editor: new two-strip look saved
  click(w, '.tabs button[data-tab="looks"]'); click(w, '#addLook'); await sleep(5);
  w.document.querySelector('#lName').value = 'Split'; click(w, '#addLayer'); await sleep(5);
  const sel = w.document.querySelectorAll('[data-layer="1"] [data-k="zone"]')[0]; sel.value = '1';
  click(w, '#lSave'); await sleep(20);
  const split = w.CueApp.S.looks.find(l => l.name === 'Split');
  check(split && split.layers.length === 2 && split.layers[1].zone === 1, 'two-strip look saved');
  check(w.document.querySelectorAll('[data-layer="0"] [data-k="zone"] option').length === 0, 'sheet closed after save');

  console.log(`\n${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
