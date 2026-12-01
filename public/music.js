'use strict';
/* Background music — 100% synthesized with WebAudio. No audio files,
 * no copyrighted material: these are original loop patterns composed in code.
 * Loops: chill (90 BPM), dance (122 BPM), lo-fi (76 BPM), plus a custom
 * royalty-free track URL (played via <audio>), plus a 5-track URL playlist
 * (plays in order, optional loop). Default OFF — the streamer enables it
 * from the dashboard. Plays in EVERY scene/game while enabled (not just
 * the Club) — volume is dashboard-controlled.
 *
 * NOTE on OBS / TikTok LIVE Studio: Chromium may block audio until the page
 * has had a user gesture. This engine retries ctx.resume() every second
 * while enabled; if a browser source stays silent, click once on the
 * overlay preview (or enable "Control audio via OBS") to unlock it.
 */
const Music = (() => {
  const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);

  // Chord progressions (MIDI notes), one chord per bar, cycling.
  const PROG = {
    chill: [[57, 60, 64], [53, 57, 60], [48, 55, 60, 64], [55, 59, 62]],
    dance: [[57, 60, 64], [53, 57, 60], [48, 55, 60, 64], [55, 59, 62]],
    lofi: [[60, 64, 67, 71], [57, 60, 64, 67], [62, 65, 69, 72], [55, 59, 62, 65]],
  };
  const BPM = { chill: 90, dance: 122, lofi: 76 };

  let ctx = null, master = null, noiseBuf = null;
  let timer = null, step = 0, nextTime = 0;
  let cfg = { enabled: false, loop: 'chill', customUrl: '', active: false, volume: 50, source: 'loop', tracks: [], playlistLoop: true };
  let customAudio = null;
  let playlistAudio = null, playlistIdx = 0;
  let templeAudio = null, templeTimer = null;
  let templeCfg = { enabled: false, url: '', volume: 65, inHall: false, preview: false };
  let resumeTimer = null;

  function ensureCtx() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = (cfg.volume / 100) * 0.8; // 50% -> 0.4 (the old fixed level)
    master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return ctx;
  }

  function env(g, t, peak, decay) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  }
  function kick(t, vol = 0.9) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    env(g, t, vol, 0.28);
    o.connect(g).connect(master); o.start(t); o.stop(t + 0.3);
  }
  function hat(t, open = false, vol = 0.14) {
    const s = ctx.createBufferSource(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    s.buffer = noiseBuf; f.type = 'highpass'; f.frequency.value = 7500;
    env(g, t, vol, open ? 0.18 : 0.04);
    s.connect(f).connect(g).connect(master); s.start(t); s.stop(t + 0.25);
  }
  function clap(t, vol = 0.25) {
    const s = ctx.createBufferSource(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    s.buffer = noiseBuf; f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 1.2;
    env(g, t, vol, 0.14);
    s.connect(f).connect(g).connect(master); s.start(t); s.stop(t + 0.2);
  }
  function bass(t, m, dur, vol = 0.3) {
    const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    o.type = 'sawtooth'; o.frequency.value = midi(m);
    f.type = 'lowpass'; f.frequency.value = 420;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.02);
    g.gain.setValueAtTime(vol, t + dur * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(master); o.start(t); o.stop(t + dur + 0.05);
  }
  function pad(t, notes, dur, vol = 0.05) {
    for (const m of notes) {
      for (const det of [-4, 4]) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'triangle'; o.frequency.value = midi(m); o.detune.value = det;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(vol, t + 0.5);
        g.gain.setValueAtTime(vol, t + dur * 0.6);
        g.gain.linearRampToValueAtTime(0.0001, t + dur);
        o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.1);
      }
    }
  }
  function pluck(t, m, vol = 0.16, dur = 0.5) {
    const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'triangle'; o.frequency.value = midi(m);
    o2.type = 'sine'; o2.frequency.value = midi(m + 12);
    env(g, t, vol, dur);
    const g2 = ctx.createGain(); g2.gain.value = 0.4;
    o.connect(g).connect(master); o2.connect(g2).connect(g);
    o.start(t); o.stop(t + dur + 0.05); o2.start(t); o2.stop(t + dur + 0.05);
  }
  function stab(t, notes, vol = 0.12) {
    for (const m of notes) {
      const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
      o.type = 'square'; o.frequency.value = midi(m);
      f.type = 'lowpass'; f.frequency.value = 1400;
      env(g, t, vol, 0.14);
      o.connect(f).connect(g).connect(master); o.start(t); o.stop(t + 0.2);
    }
  }

  // Deterministic pluck melodies: [step, semitone offset from chord root].
  const MELODY = {
    chill: [[0, 12], [3, 15], [6, 19], [10, 15], [12, 12]],
    lofi: [[0, 12], [3, 16], [6, 19], [11, 15], [14, 12]],
    dance: [[2, 12], [6, 15], [10, 19], [14, 24]],
  };

  function scheduleStep(s, t, bar) {
    const loop = cfg.loop;
    const chord = PROG[loop][bar % PROG[loop].length];
    const root = chord[0];
    const st = s % 16;
    if (loop === 'chill') {
      if (st === 0) pad(t, chord, (60 / BPM.chill) * 4, 0.05);
      if (st === 0 || st === 8) kick(t, 0.55);
      if (st === 4 || st === 12) hat(t, false, 0.1);
      if (st === 2 || st === 6 || st === 10 || st === 14) hat(t, false, 0.05);
      if (st === 0 || st === 10) bass(t, root - 12, 0.5, 0.25);
      for (const [ms, off] of MELODY.chill) if (ms === st) pluck(t, root + off, 0.13);
    } else if (loop === 'dance') {
      if (st % 4 === 0) kick(t, 0.95);
      if (st % 4 === 2) hat(t, false, 0.16);
      if (st === 14) hat(t, true, 0.18);
      if (st === 4 || st === 12) clap(t, 0.3);
      if (st % 2 === 0) bass(t, root - 12, 0.22, 0.3);
      if (st === 0) pad(t, chord, (60 / BPM.dance) * 4, 0.035);
      if (st % 4 === 2) stab(t, chord.map((n) => n + 12), 0.09);
      for (const [ms, off] of MELODY.dance) if (ms === st) pluck(t, root + off, 0.14);
    } else { // lofi
      const swing = st % 2 === 1 ? (60 / BPM.lofi / 4) * 0.14 : 0;
      const tt = t + swing;
      if (st === 0 || st === 7 || st === 10) kick(tt, 0.5);
      if (st === 4 || st === 12) clap(tt, 0.16);
      if (st % 2 === 0) hat(tt, false, 0.07);
      if (st === 0) bass(tt, root - 12, 1.4, 0.28);
      if (st === 8) bass(tt, root - 12, 1.2, 0.22);
      if (st === 0) pad(tt, chord, (60 / BPM.lofi) * 4, 0.045);
      for (const [ms, off] of MELODY.lofi) if (ms === st) pluck(tt, root + off, 0.15, 0.8);
    }
  }

  function scheduler() {
    if (!ctx) return;
    const stepDur = 60 / BPM[cfg.loop] / 4;
    while (nextTime < ctx.currentTime + 0.18) {
      scheduleStep(step, nextTime, Math.floor(step / 16));
      nextTime += stepDur;
      step += 1;
    }
  }

  function startSynth() {
    if (!ensureCtx()) return;
    ctx.resume().catch(() => {});
    stopCustom();
    stopPlaylist();
    if (timer) return;
    step = 0;
    nextTime = ctx.currentTime + 0.06;
    timer = setInterval(scheduler, 40);
  }
  function stopSynth() {
    if (timer) { clearInterval(timer); timer = null; }
  }
  function startCustom() {
    stopSynth();
    stopPlaylist();
    if (!cfg.customUrl) return;
    if (!customAudio) {
      customAudio = new Audio();
      customAudio.loop = true;
      customAudio.volume = cfg.volume / 100;
      customAudio.crossOrigin = 'anonymous';
    }
    if (customAudio.src !== cfg.customUrl) customAudio.src = cfg.customUrl;
    customAudio.play().catch(() => {});
  }
  function stopCustom() {
    if (customAudio) customAudio.pause();
  }
  // 5-track URL playlist: plays in order; on 'ended' advances, wraps to
  // the first track when playlistLoop is on, stops after the last when off.
  function playlistList() { return (cfg.tracks || []).map((t) => String(t || '').trim()).filter(Boolean); }
  function startPlaylist() {
    stopSynth();
    stopCustom();
    const list = playlistList();
    if (!list.length) return;
    if (!playlistAudio) {
      playlistAudio = new Audio();
      playlistAudio.crossOrigin = 'anonymous';
      playlistAudio.addEventListener('ended', () => {
        const l = playlistList();
        if (!l.length) return;
        playlistIdx += 1;
        if (playlistIdx >= l.length) {
          if (!cfg.playlistLoop) { playlistAudio.pause(); return; }
          playlistIdx = 0;
        }
        playlistAudio._track = l[playlistIdx];
        playlistAudio.src = l[playlistIdx];
        playlistAudio.play().catch(() => {});
      });
    }
    if (playlistIdx >= list.length) playlistIdx = 0;
    playlistAudio.volume = cfg.volume / 100;
    if (playlistAudio._track !== list[playlistIdx]) {
      playlistAudio._track = list[playlistIdx];
      playlistAudio.src = list[playlistIdx];
    }
    playlistAudio.play().catch(() => {});
  }
  function stopPlaylist() { if (playlistAudio) playlistAudio.pause(); }
  function startTempleDrone() {
    if (!ensureCtx()) return;
    ctx.resume().catch(() => {});
    if (templeTimer) return;
    const playDroneBar = () => {
      if (!ctx || !templeCfg.enabled || !templeCfg.inHall || templeCfg.preview) return;
      const t = ctx.currentTime + 0.05;
      // Warm meditative fifth drone (C3 + G3 + C4) + soft temple bell
      pad(t, [48, 55, 60], 7.8, (templeCfg.volume / 100) * 0.09);
      pluck(t + 0.2, 72, (templeCfg.volume / 100) * 0.14, 2.8);
    };
    playDroneBar();
    templeTimer = setInterval(playDroneBar, 7500);
  }
  function stopTempleAudio() {
    if (templeAudio) templeAudio.pause();
    if (templeTimer) { clearInterval(templeTimer); templeTimer = null; }
  }
  function applyTempleAudio() {
    const shouldPlayTemple = templeCfg.enabled && templeCfg.inHall && !templeCfg.preview;
    if (!shouldPlayTemple) {
      stopTempleAudio();
      return false;
    }
    stopAll();
    if (templeCfg.url) {
      if (templeTimer) { clearInterval(templeTimer); templeTimer = null; }
      if (!templeAudio) {
        templeAudio = new Audio();
        templeAudio.loop = true;
        templeAudio.crossOrigin = 'anonymous';
      }
      templeAudio.volume = Math.max(0, Math.min(1, (templeCfg.volume ?? 65) / 100));
      if (templeAudio._url !== templeCfg.url) {
        templeAudio._url = templeCfg.url;
        templeAudio.src = templeCfg.url;
      }
      templeAudio.play().catch(() => {});
    } else {
      if (templeAudio) templeAudio.pause();
      startTempleDrone();
    }
    return true;
  }
  function stopAll() { stopSynth(); stopCustom(); stopPlaylist(); }

  function apply() {
    if (applyTempleAudio()) return;
    const shouldPlay = cfg.enabled && cfg.active;
    if (!shouldPlay) { stopAll(); return; }
    if (cfg.source === 'playlist') startPlaylist();
    else if (cfg.loop === 'custom') startCustom();
    else startSynth();
    if (!resumeTimer) {
      resumeTimer = setInterval(() => { if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {}); }, 1000);
    }
  }

  window.addEventListener('pointerdown', () => { if (ctx) ctx.resume().catch(() => {}); });
  window.addEventListener('keydown', () => { if (ctx) ctx.resume().catch(() => {}); });

  return {
    setConfig(next) {
      const prevLoop = cfg.loop;
      const prevTracks = JSON.stringify(cfg.tracks || []);
      cfg = { ...cfg, ...next };
      if (cfg.loop !== prevLoop && timer) { step = 0; if (ctx) nextTime = ctx.currentTime + 0.06; }
      // Volume applies live to whatever is playing right now.
      if (master) master.gain.value = (cfg.volume / 100) * 0.8;
      if (customAudio) customAudio.volume = cfg.volume / 100;
      if (playlistAudio) playlistAudio.volume = cfg.volume / 100;
      // A changed playlist restarts from the first track.
      if (JSON.stringify(cfg.tracks || []) !== prevTracks) playlistIdx = 0;
      apply();
    },
    setTempleAudio(next) {
      templeCfg = { ...templeCfg, ...next };
      if (templeAudio) templeAudio.volume = Math.max(0, Math.min(1, (templeCfg.volume ?? 65) / 100));
      apply();
    },
    isPlaying() { return !!(cfg.enabled && cfg.active && (timer || (customAudio && !customAudio.paused) || (playlistAudio && !playlistAudio.paused))); },
    bpm() { return BPM[cfg.loop] || 100; },
  };
})();
