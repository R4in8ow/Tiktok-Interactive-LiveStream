'use strict';
/* Render pre-recorded Burmese announcer clips for the overlay.
 *
 * Why: Microsoft's Edge Read Aloud WebSocket now rejects plain web-page
 * handshakes (HTTP 403) — it only accepts the handshake WITH Edge-extension
 * headers (Origin: chrome-extension://... + Cookie muid + Edge UA), which a
 * browser page cannot set. In Node we CAN set them, so clips are rendered
 * once here with the real Edge voices (Nilar / Thiha) and shipped as MP3s
 * under public/voice/<voice>/<key>.mp3. The overlay plays the clips first
 * (1.25x) and keeps the live synth chain only for dynamic lines.
 *
 * Segment list: tools/voice-segments.json (key -> Burmese text).
 * Voices: my-MM-NilarNeural (female), my-MM-ThihaNeural (male).
 *
 * Methods tried per clip, in order:
 *   1. Edge WS direct (no proxy) + extension headers + Sec-MS-GEC v2 token
 *      (public/edge-tts.js — token math verified against edge-tts vectors).
 *   2. Edge WS via the egress proxy (HttpsProxyAgent) + same headers.
 *   3. Google translate_tts (translate.google.com/translate_tts?tl=my) —
 *      real MP3, but only Google's single my-MM voice (both Nilar/Thiha
 *      slots get the same voice; the manifest records the source per clip).
 *
 * Every clip is verified: ffprobe (mp3, 24kHz, duration > 0.3s) +
 * volumedetect (mean_volume not -inf, > -45 dB). Trailing silence is
 * trimmed with silenceremove. Already-verified clips are skipped (resume).
 *
 * Usage:
 *   env -u NO_PROXY -u no_proxy node tools/render-voice.js [--only key:voice]
 *   node tools/render-voice.js --verify-only   # just verify existing clips
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const WS = require('ws');
const { HttpsProxyAgent } = require('https-proxy-agent');
const EdgeTTS = require('../public/edge-tts.js');

const ROOT = path.join(__dirname, '..');
const SEGMENTS = JSON.parse(fs.readFileSync(path.join(__dirname, 'voice-segments.json'), 'utf8'));
const OUT_DIR = path.join(ROOT, 'public', 'voice');
const MANIFEST = path.join(__dirname, 'voice-manifest.json');
const VOICES = { nilar: 'my-MM-NilarNeural', thiha: 'my-MM-ThihaNeural' };

const EDGE_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.3650.75';
const EXT_ORIGIN = 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold';
const MUID = crypto.randomUUID();
const PROXY_URL = process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy || '';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// WebSocket ctor with the Edge-extension headers a browser page cannot set.
function makeWsCtor(agent) {
  return class ExtWS extends WS {
    constructor(url) {
      super(url, {
        agent: agent || undefined,
        handshakeTimeout: 12000,
        headers: {
          Origin: EXT_ORIGIN,
          'User-Agent': EDGE_UA,
          Cookie: 'muid=' + MUID,
        },
      });
    }
  };
}

async function synthEdge(text, voiceName, agent) {
  const nowSec = Math.floor(Date.now() / 1000);
  const buckets = [nowSec, nowSec - 300, nowSec + 300];
  let lastErr = null;
  for (const b of buckets) {
    try {
      const blob = await EdgeTTS.synthesizeOnce(text, voiceName, b, makeWsCtor(agent));
      if (blob && blob.size > 500) return Buffer.from(await blob.arrayBuffer());
      lastErr = new Error('empty audio');
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('Edge TTS failed');
}

async function synthGoogle(text) {
  const url = 'https://translate.google.com/translate_tts?ie=UTF-8&tl=my&client=tw-ob&q=' + encodeURIComponent(text);
  const res = await fetch(url, { headers: { 'User-Agent': EDGE_UA, Referer: 'https://translate.google.com/' } });
  if (!res.ok) throw new Error('Google TTS HTTP ' + res.status);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 500) throw new Error('Google TTS empty audio');
  return buf;
}

function probe(file) {
  // Returns { duration, sampleRate, meanDb } or throws.
  // NOTE: ffmpeg prints volumedetect to STDERR — read result.stderr.
  const fp = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-show_entries', 'stream=sample_rate,codec_name', '-of', 'json', file], { encoding: 'utf8' });
  if (fp.status !== 0) throw new Error('ffprobe failed: ' + (fp.stderr || '').trim());
  const j = JSON.parse(fp.stdout);
  const duration = parseFloat(j.format?.duration || '0');
  const stream = (j.streams || [])[0] || {};
  const vd = spawnSync('ffmpeg', ['-i', file, '-af', 'volumedetect', '-vn', '-sn', '-dn', '-f', 'null', '/dev/null'], { encoding: 'utf8' });
  const m = /mean_volume:\s*(-?[\d.]+|-\s*inf)/.exec(vd.stderr || '');
  const meanDb = m ? (m[1].includes('inf') ? -Infinity : parseFloat(m[1])) : NaN;
  return { duration, sampleRate: parseInt(stream.sample_rate || '0', 10), codec: stream.codec_name, meanDb };
}

function verifyClip(file) {
  if (!fs.existsSync(file)) return { ok: false, error: 'missing file' };
  try {
    const p = probe(file);
    const size = fs.statSync(file).size;
    const ok = p.codec === 'mp3' && p.duration > 0.3 && p.sampleRate === 24000 && size > 500 && Number.isFinite(p.meanDb) && p.meanDb > -45;
    return { ok, ...p, size };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
}

function trimSilence(rawFile, outFile) {
  spawnSync('ffmpeg', ['-y', '-v', 'error', '-i', rawFile,
    '-af', 'silenceremove=start_periods=0:stop_periods=-1:stop_threshold=-45dB:stop_duration=0.15',
    '-c:a', 'libmp3lame', '-b:a', '48k', outFile], { stdio: 'pipe' });
}

async function renderOne(key, text, voiceId) {
  const voiceName = VOICES[voiceId];
  const dir = path.join(OUT_DIR, voiceId);
  fs.mkdirSync(dir, { recursive: true });
  const outFile = path.join(dir, key + '.mp3');
  const rawFile = path.join(dir, '.' + key + '.raw.mp3');
  const existing = verifyClip(outFile);
  if (existing.ok) return { key, voice: voiceId, source: 'cached', ...existing };
  let buf = null;
  let source = null;
  let lastErr = null;
  // Method 1: Edge WS direct.
  try { buf = await synthEdge(text, voiceName, null); source = 'edge-direct'; }
  catch (e) { lastErr = e; }
  // Method 2: Edge WS via egress proxy.
  if (!buf && PROXY_URL) {
    try { buf = await synthEdge(text, voiceName, new HttpsProxyAgent(PROXY_URL)); source = 'edge-proxy'; }
    catch (e) { lastErr = e; }
  }
  // Method 3: Google translate_tts (single my-MM voice for both slots).
  if (!buf) {
    try { buf = await synthGoogle(text); source = 'google-tts'; }
    catch (e) { lastErr = e; }
  }
  if (!buf) throw new Error(`all 3 methods failed for ${key}/${voiceId}: ${String(lastErr?.message || lastErr)}`);
  fs.writeFileSync(rawFile, buf);
  trimSilence(rawFile, outFile);
  fs.unlinkSync(rawFile);
  const v = verifyClip(outFile);
  if (!v.ok) throw new Error(`verification failed for ${key}/${voiceId}: ${JSON.stringify(v)}`);
  return { key, voice: voiceId, source, ...v };
}

async function main() {
  const args = process.argv.slice(2);
  const onlyIdx = args.findIndex((a) => a === '--only' || a.startsWith('--only='));
  const onlyArg = onlyIdx >= 0
    ? (args[onlyIdx].startsWith('--only=') ? args[onlyIdx].slice('--only='.length) : args[onlyIdx + 1] || '')
    : '';
  const verifyOnly = args.includes('--verify-only');
  const keys = Object.keys(SEGMENTS);
  const jobs = [];
  for (const key of keys) {
    for (const voiceId of Object.keys(VOICES)) {
      if (onlyArg && onlyArg !== `${key}:${voiceId}`) continue;
      jobs.push([key, voiceId]);
    }
  }
  if (!jobs.length) { console.error('no jobs match --only filter'); process.exit(2); }
  let manifest = {};
  try { manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8')); } catch { /* fresh */ }
  let done = 0, failed = 0;
  for (const [key, voiceId] of jobs) {
    const text = SEGMENTS[key];
    try {
      if (verifyOnly) {
        const outFile = path.join(OUT_DIR, voiceId, key + '.mp3');
        const v = verifyClip(outFile);
        console.log(JSON.stringify({ key, voice: voiceId, ...v }));
        if (!v.ok) failed += 1; else done += 1;
        continue;
      }
      const r = await renderOne(key, text, voiceId);
      manifest[`${voiceId}/${key}`] = { text, source: r.source, bytes: r.size, durationSec: +r.duration.toFixed(2), meanDb: r.meanDb, sampleRate: r.sampleRate };
      console.log(JSON.stringify(r));
      done += 1;
    } catch (e) {
      console.log(JSON.stringify({ key, voice: voiceId, ok: false, error: String(e.message || e) }));
      failed += 1;
    }
    await sleep(300); // don't hammer Microsoft
  }
  fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + '\n');
  console.log(`DONE ok=${done} failed=${failed} total=${jobs.length}`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
