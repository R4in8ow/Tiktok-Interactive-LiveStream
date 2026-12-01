/* Music playlist engine test — no browser needed.
 * Loads public/music.js in a vm with stub AudioContext + Audio, then
 * drives the 5-track playlist: order, 'ended' advance, loop wrap, loop-off
 * stop, live volume, and switching back to a synth loop. The playlist
 * chaining is the new risky logic in v17 — a stuck or double-playing
 * track would be heard live, so it gets its own test.
 * Exit 0 = all pass, 1 = any failure.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
let failures = 0;
function check(name, ok, detail) {
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ' — ' + (detail || '')}`);
  if (!ok) failures++;
}

// Fake <audio>: records src/play/pause, fires 'ended' on demand.
class FakeAudio {
  constructor() {
    this._src = ''; this._listeners = {}; this.paused = true;
    this.playCalls = 0; this.pauseCalls = 0; this.volume = 1; this.loop = false;
  }
  set src(v) { this._src = v; }
  get src() { return this._src; }
  play() { this.paused = false; this.playCalls += 1; return Promise.resolve(); }
  pause() { this.paused = true; this.pauseCalls += 1; }
  addEventListener(ev, fn) { (this._listeners[ev] || (this._listeners[ev] = [])).push(fn); }
  fire(ev) { for (const fn of this._listeners[ev] || []) fn(); }
}
const audios = [];
// Fake AudioContext: enough for the synth scheduler (oscillator/gain/filter
// nodes are no-op stubs; currentTime stays 0 so the scheduler runs a
// bounded number of steps per tick).
function fakeNode() {
  return {
    connect() { return this; }, start() {}, stop() {},
    frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {}, value: 0 },
    gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, value: 0 },
    detune: { value: 0 }, type: '', Q: { value: 0 },
    getChannelData: () => new Float32Array(10),
  };
}
class FakeAudioContext {
  constructor() {
    this.currentTime = 0; this.state = 'running'; this.sampleRate = 44100;
    this.destination = {};
  }
  createGain() { return fakeNode(); }
  createOscillator() { return fakeNode(); }
  createBufferSource() { return fakeNode(); }
  createBiquadFilter() { return fakeNode(); }
  createBuffer() { return fakeNode(); }
  resume() { return Promise.resolve(); }
}
const sandbox = {
  console, setTimeout, clearTimeout, setInterval, clearInterval,
  window: { AudioContext: FakeAudioContext, addEventListener() {} },
  Audio: class extends FakeAudio { constructor() { super(); audios.push(this); } },
};
vm.createContext(sandbox);
const src = fs.readFileSync(path.join(ROOT, 'public/music.js'), 'utf8');
vm.runInContext(src + '\n;globalThis.__music = Music;', sandbox, { filename: 'music.js' });
const Music = sandbox.__music;

console.log('== music playlist engine ==');
Music.setConfig({ enabled: true, active: true, source: 'playlist', tracks: ['https://example.com/song1.mp3', 'https://example.com/song2.mp3'], playlistLoop: true, volume: 70 });
check('playlist starts on track 1 at set volume', audios.length === 1 && audios[0].src === 'https://example.com/song1.mp3' && audios[0].paused === false && audios[0].volume === 0.7, `audios=${audios.length} src=${audios[0]?.src} vol=${audios[0]?.volume}`);
audios[0].fire('ended');
check("ended advances to track 2", audios[0].src === 'https://example.com/song2.mp3' && audios[0].paused === false);
audios[0].fire('ended');
check('ended on last track loops back to track 1', audios[0].src === 'https://example.com/song1.mp3');
// Loop off + changed playlist: restarts from the first track, stops at the end.
Music.setConfig({ tracks: ['https://example.com/a.mp3', 'https://example.com/b.mp3'], playlistLoop: false });
check('changed playlist restarts from track 1', audios[0].src === 'https://example.com/a.mp3');
audios[0].fire('ended');
check("ended advances to track 2 (loop off)", audios[0].src === 'https://example.com/b.mp3');
const pausesBefore = audios[0].pauseCalls;
audios[0].fire('ended');
check('ended on last track stops (loop off)', audios[0].paused === true && audios[0].pauseCalls > pausesBefore);
// Volume applies live.
Music.setConfig({ volume: 30 });
check('volume applies live to the playlist audio', audios[0].volume === 0.3, `vol=${audios[0].volume}`);
// Switching back to a synth loop stops the playlist audio (no double sound).
Music.setConfig({ source: 'loop', loop: 'chill' });
check('switching to loop stops playlist audio', audios[0].paused === true);
check('synth loop is playing', Music.isPlaying() === true);
// Disabled stops everything.
Music.setConfig({ enabled: false });
check('disabled stops playback', Music.isPlaying() === false);

console.log(`\n==== ${failures === 0 ? 'all passed' : failures + ' failed'} ====`);
process.exit(failures === 0 ? 0 : 1);
