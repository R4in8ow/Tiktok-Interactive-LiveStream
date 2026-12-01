// ------------------------------------------------------- Microsoft Edge free TTS
// Free, no API key: Microsoft Edge Read Aloud voices
//   my-MM-NilarNeural (female) / my-MM-ThihaNeural (male)
// Two paths, both free:
//   1. Edge browser's speechSynthesis already exposes these voices when online.
//   2. Direct WebSocket call to the Read Aloud endpoint (this file) — used when
//      speechSynthesis has no Burmese voice (e.g. overlay opened in Chrome).
// Protocol ported exactly from edge-tts (rany2/edge-tts, master):
//   communicate.py (speech.config + ssml messages, binary audio frames) and
//   drm.py (Sec-MS-GEC v2 token = custom SHA-256 + CS64 over the 5-minute
//   bucketed Windows FILETIME ticks + the trusted client token).
// The token hash is NOT standard SHA-256 (adjusted init/round constants), so
// it is ported by hand below — verified against edge-tts itself (see tests).
// No dependencies; browser-native WebSocket + Audio only.
(function (root) {
  'use strict';

  const TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
  const WSS_URL = 'wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=' + TRUSTED_CLIENT_TOKEN;
  const SEC_MS_GEC_VERSION = '2-143.0.3650.75';
  const WIN_EPOCH = 11644473600n;
  const VOICES = { nilar: 'my-MM-NilarNeural', thiha: 'my-MM-ThihaNeural' };

  // ---- drm.py constants (verbatim) ----
  const SHA256_INITIAL = [0x6A09E667, 0xBB67AE85, 0x3C6EF372, 0xA54FF53A, 0x510E527F, 0x9B05688C, 0x1F83D9AB, 0x5BE0CD19];
  const SHA256_STATE = [0xFD9FBEA2, 0x91243CE7, 0xBE499094, 0xCD2E1E0A, 0x6C006F49, 0x04BD35AB, 0xFEB0A7E4, 0x03EFFBD2];
  const SHA256_SCHEDULE = [0xEB24BF9E, 0x1558691F, 0xA0C09EE2, 0x0CFA32BA, 0xA622EE8C, 0xD1DD9491, 0xC0DD25A0, 0xF9E70AB6, 0xF0C31573, 0x7058CE4E, 0x7188E606, 0x00E5AB33, 0xD258B060, 0x72766564];
  const SHA256_ROUND_CONSTANTS = [
    0x428A2F98, 0x71374491, 0xB5C0FBCF, 0xE9B5DBA5, 0x3956C25B, 0x59F111F1, 0x923F82A4, 0xAB1C5ED5,
    0xD807AA98, 0x12835B01, 0x243185BE, 0x550C7DC3, 0x72BE5D74, 0x80DEB1FE, 0x9BDC06A7, 0xC19BF174,
    0xE49B69C1, 0xEFBE4786, 0x0FC19DC6, 0x240CA1CC, 0x2DE92C6F, 0x4A7484AA, 0x5CB0A9DC, 0x76F988DA,
    0x983E5152, 0xA831C66D, 0xB00327C8, 0xBF597FC7, 0xC6E00BF3, 0xD5A79147, 0x06CA6351, 0x14292967,
    0x27B70A85, 0x2E1B2138, 0x4D2C6DFC, 0x53380D13, 0x650A7354, 0x766A0ABB, 0x81C2C92E, 0x92722C85,
    0xA2BFE8A1, 0xA81A664B, 0xC24B8B70, 0xC76C51A3, 0xD192E819, 0xD6990624, 0xF40E3585, 0x106AA070,
    0x19A4C116, 0x1E376C08, 0x2748774C, 0x34B0BCB5, 0x391C0CB3, 0x4ED8AA4A, 0x5B9CCA4F, 0x682E6FF3,
    0x748F82EE, 0x78A5636F, 0x84C87814, 0x8CC70208, 0x90BEFFFA, 0xA4506CEB, 0xBEF9A3F7, 0xC67178F2,
  ];
  const SHA256_ADJUSTMENT = 0xC9DC06A7;
  const SHA256_SIGMA0_ADJUSTMENT = 0x059C0B80;
  const SHA256_SIGMA1_ADJUSTMENT = 0x000B92C0;
  const SHA256_BLOCK_CONSTANTS = SHA256_ROUND_CONSTANTS.slice(0, 14).concat([SHA256_ADJUSTMENT], SHA256_ROUND_CONSTANTS.slice(15));
  const CS64_COEFFICIENTS = [
    [0xE82E91B1, 0xB32700D0], [0x44DE24C6, 0x88DFF51D], [0x3BEB65BC, 0x29514038], [0xC89C5933, 0xB328CBDF],
    [0x8D1EC211, 0xD405B4D5], [0x314EF5D5, 0x26E55F3C], [0xE92491B1, 0x607801C6], [0xF0A5B9D5, 0x82B2C1FB],
    [0x06064CF3, 0xFA51A3DA], [0xDA79FA60, 0x207CC464], [0xBED20560, 0x3C3C74F3], [0x89F9C9F8, 0xD2D14B61],
    [0x35FA38C6, 0xBB04A2C1], [0xCB49E3C6, 0xC5626167],
  ];
  const CS64_FACTOR = 0x82893933;
  const CS64_ADJUSTMENT0 = 0xF2F90B1A;
  const CS64_ADJUSTMENT1 = 0x0B1A0000;

  // ---- 32-bit helpers (all results kept mod 2^32) ----
  function rotr32(x, n) { return ((x >>> n) | (x << (32 - n))) >>> 0; }
  function rol16(v) { return ((v << 16) | (v >>> 16)) >>> 0; }
  function sigma0(v) { return ((v >>> 7) ^ (v << 25) ^ (v >>> 18) ^ (v << 14) ^ (v >>> 3)) >>> 0; }
  function sigma1(v) { return ((v >>> 17) ^ (v << 15) ^ (v >>> 19) ^ (v << 13) ^ (v >>> 10)) >>> 0; }
  function sum1(x) { return (rotr32(x, 6) ^ rotr32(x, 11) ^ rotr32(x, 25)) >>> 0; }
  function sum0(x) { return (rotr32(x, 2) ^ rotr32(x, 13) ^ rotr32(x, 22)) >>> 0; }
  function ch(x, y, z) { return (z ^ (x & (y ^ z))) >>> 0; }
  function maj(x, y, z) { return ((x & y) | (z & (x | y))) >>> 0; }

  // ---- Correct round implementation (live-variable port of drm.py) ----
  // drm.py rotates register roles in place instead of shuffling tuples, so
  // the port below follows it statement by statement.
  function sha256Compress(state, words, firstRound) {
    let a = state[0], b = state[1], c = state[2], d = state[3];
    let e = state[4], f = state[5], g = state[6], h = state[7];
    const K = firstRound === 14 ? SHA256_BLOCK_CONSTANTS : SHA256_ROUND_CONSTANTS;
    const aligned = Math.min(64, Math.floor((firstRound + 7) / 8) * 8);
    let t1;
    for (let i = firstRound; i < aligned; i++) {
      t1 = (h + sum1(e) + ch(e, f, g) + K[i] + words[i]) >>> 0;
      const t2 = (sum0(a) + maj(a, b, c)) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    for (let i = aligned; i < 64; i += 8) {
      t1 = (h + sum1(e) + ch(e, f, g) + K[i] + words[i]) >>> 0;
      d = (d + t1) >>> 0;
      h = (t1 + sum0(a) + maj(a, b, c)) >>> 0;
      t1 = (g + sum1(d) + ch(d, e, f) + K[i + 1] + words[i + 1]) >>> 0;
      c = (c + t1) >>> 0;
      g = (t1 + sum0(h) + maj(h, a, b)) >>> 0;
      t1 = (f + sum1(c) + ch(c, d, e) + K[i + 2] + words[i + 2]) >>> 0;
      b = (b + t1) >>> 0;
      f = (t1 + sum0(g) + maj(g, h, a)) >>> 0;
      t1 = (e + sum1(b) + ch(b, c, d) + K[i + 3] + words[i + 3]) >>> 0;
      a = (a + t1) >>> 0;
      e = (t1 + sum0(f) + maj(f, g, h)) >>> 0;
      t1 = (d + sum1(a) + ch(a, b, c) + K[i + 4] + words[i + 4]) >>> 0;
      h = (h + t1) >>> 0;
      d = (t1 + sum0(e) + maj(e, f, g)) >>> 0;
      t1 = (c + sum1(h) + ch(h, a, b) + K[i + 5] + words[i + 5]) >>> 0;
      g = (g + t1) >>> 0;
      c = (t1 + sum0(d) + maj(d, e, f)) >>> 0;
      t1 = (b + sum1(g) + ch(g, h, a) + K[i + 6] + words[i + 6]) >>> 0;
      f = (f + t1) >>> 0;
      b = (t1 + sum0(c) + maj(c, d, e)) >>> 0;
      t1 = (a + sum1(f) + ch(f, g, h) + K[i + 7] + words[i + 7]) >>> 0;
      e = (e + t1) >>> 0;
      a = (t1 + sum0(b) + maj(b, c, d)) >>> 0;
    }
    return [a, b, c, d, e, f, g, h];
  }

  function expandSchedule(words, firstWord) {
    for (let i = firstWord === undefined ? 16 : firstWord; i < 64; i++) {
      const x = words[i - 2], y = words[i - 15];
      words.push((sigma1(x) + words[i - 7] + sigma0(y) + words[i - 16]) >>> 0);
    }
  }

  function sha256Init(data) { // data: Uint8Array, first 7 bytes
    const words = new Array(14).fill(0);
    words.push(((data[0] << 16) | (data[1] << 8) | data[2]) >>> 0);
    words.push(((data[3] << 24) | (data[4] << 16) | (data[5] << 8) | data[6]) >>> 0);
    for (let index = 16; index < 30; index++) {
      let value = SHA256_SCHEDULE[index - 16];
      if (index - 2 >= 14) {
        value += index === 16 ? (sigma1(words[index - 2]) ^ SHA256_SIGMA1_ADJUSTMENT) : sigma1(words[index - 2]);
      }
      if (index - 7 >= 14) value += words[index - 7];
      if (index - 15 >= 14) {
        value += index === 29 ? (sigma0(words[index - 15]) ^ SHA256_SIGMA0_ADJUSTMENT) : sigma0(words[index - 15]);
      }
      words.push(value >>> 0);
    }
    words.push((sigma1(words[28]) + words[23] + sigma0(words[15]) + words[14] + SHA256_ADJUSTMENT - SHA256_ROUND_CONSTANTS[14]) >>> 0);
    expandSchedule(words, 31);
    const working = sha256Compress(SHA256_STATE, words, 14);
    return SHA256_INITIAL.map((x, i) => (x + working[i]) >>> 0);
  }

  function sha256Digest(data) { // data: Uint8Array, len >= 7; returns 8 uint32s
    if (data.length < 7) throw new Error('Token salt must contain at least seven bytes');
    const length = 57 + data.length;
    const padLen = (((55 - length) % 64) + 64) % 64;
    const padded = new Uint8Array((data.length - 7) + 1 + padLen + 8);
    padded.set(data.subarray(7), 0);
    padded[data.length - 7] = 0x80;
    const bitLen = BigInt(length) * 8n;
    new DataView(padded.buffer).setBigUint64(padded.length - 8, bitLen);
    let state = sha256Init(data.subarray(0, 7));
    for (let off = 0; off < padded.length; off += 64) {
      const words = [];
      const dv = new DataView(padded.buffer, off, 64);
      for (let i = 0; i < 16; i++) words.push(dv.getUint32(i * 4));
      expandSchedule(words);
      const working = sha256Compress(state, words, 0);
      state = state.map((x, i) => (x + working[i]) >>> 0);
    }
    return state;
  }

  function wordsLE4Even(data) { // data: Uint8Array -> LE uint32s, zero-padded to even count
    const padded = new Uint8Array(Math.ceil(data.length / 4) * 4);
    padded.set(data);
    const words = [];
    for (let i = 0; i < padded.length; i += 4) {
      words.push((padded[i] | (padded[i + 1] << 8) | (padded[i + 2] << 16) | (padded[i + 3] << 24)) >>> 0);
    }
    if (words.length % 2) words.push(0);
    return words;
  }

  function cs64Digest(data, digestBytes) { // digestBytes: 32-byte Uint8Array
    const dv = new DataView(digestBytes.buffer, digestBytes.byteOffset, digestBytes.byteLength);
    const keyA = (dv.getUint32(0, true) | 1) >>> 0;
    const keyB = (dv.getUint32(4, true) | 1) >>> 0;
    const factors = [Math.imul(keyA, CS64_FACTOR) >>> 0, Math.imul(keyB, CS64_FACTOR) >>> 0];
    const terms = CS64_COEFFICIENTS.map(([coeff], i) => Math.imul(coeff, factors[i % 2]) >>> 0);
    const offsets = CS64_COEFFICIENTS.map(([, off]) => off);
    const input = new Uint8Array(data.length + 1);
    input.set(data, 1);
    const inWords = wordsLE4Even(input);
    for (let index = 0; index < inWords.length; index++) {
      const word = inWords[index];
      const even = index % 2 === 0;
      let term = Math.imul(word, even ? keyA : keyB) >>> 0;
      let offset = Math.imul(rol16(word), even ? 0xEF0569FB : 0xC31713DB) >>> 0;
      if (index === 0) {
        term = (term + Math.imul(CS64_ADJUSTMENT0, factors[0])) >>> 0;
        offset = (offset + CS64_ADJUSTMENT1) >>> 0;
      }
      terms.push(term);
      offsets.push(offset);
    }
    let swapAcc = 0, swapLast = 0, state = 0, acc = 0;
    for (let index = 0; index < terms.length; index += 2) {
      const x = terms[index], y = terms[index + 1];
      let t = rol16((offsets[index] + x) >>> 0);
      let q = Math.imul(t, 0x76F50F34) >>> 0;
      swapAcc = (swapAcc + ((Math.imul(rol16(q), 0xC3EFEA97) + q) >>> 0)) >>> 0;
      t = rol16((offsets[index + 1] + y) >>> 0);
      q = Math.imul(t, 0x1881CE3C) >>> 0;
      swapLast = ((Math.imul(rol16(q), 0x35BD1EC9) + q) >>> 0);
      swapAcc = (swapAcc + swapLast) >>> 0;
      state = (Math.imul(state, keyA) + x) >>> 0;
      state = Math.imul(rol16(state), 0xCF98B111) >>> 0;
      state = Math.imul(rol16(state), 0x87085B9F) >>> 0;
      state = Math.imul(rol16(state), 0x12CEB96D) >>> 0;
      state = Math.imul(rol16(state), 0x257E1D83) >>> 0;
      acc = (acc + state) >>> 0;
      t = (Math.imul(state, keyB) + y) >>> 0;
      t = Math.imul(rol16(t), 0xA27416F5) >>> 0;
      t = Math.imul(rol16(t), 0xD38396FF) >>> 0;
      state = Math.imul(rol16(Math.imul(rol16(t), 0x7C932B89) >>> 0), 0xBFA49F69) >>> 0;
      acc = (acc + state) >>> 0;
    }
    return [(swapLast ^ state) >>> 0, (swapAcc ^ acc) >>> 0];
  }

  function bytesToHex(bytes) {
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  }

  function tokenHash(data) { // data: Uint8Array -> [cs64Hex, sha256Hex]
    const digestWords = sha256Digest(data);
    const digestBytes = new Uint8Array(32);
    const dv = new DataView(digestBytes.buffer);
    digestWords.forEach((w, i) => dv.setUint32(i * 4, w));
    const [c0, c1] = cs64Digest(data, digestBytes);
    const cs64Bytes = new Uint8Array(8);
    const dv2 = new DataView(cs64Bytes.buffer);
    dv2.setUint32(0, c0, true);
    dv2.setUint32(4, c1, true);
    return [bytesToHex(cs64Bytes), bytesToHex(digestBytes)];
  }

  // Sec-MS-GEC v2 token for a given unix timestamp (seconds).
  function generateSecMsGec(unixSeconds) {
    let ticks = BigInt(Math.floor(unixSeconds)) + WIN_EPOCH;
    ticks -= ticks % 300n; // round down to the nearest 5 minutes
    ticks *= 10000000n; // 100-nanosecond intervals (Windows FILETIME)
    const str = ticks.toString() + TRUSTED_CLIENT_TOKEN;
    const data = new TextEncoder().encode(str);
    const [cs64, sha] = tokenHash(data);
    return cs64 + '-' + sha;
  }

  // ---- WS message builders (communicate.py) ----
  function dateToString(date) {
    const d = date || new Date();
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const p = (n) => String(n).padStart(2, '0');
    return days[d.getUTCDay()] + ' ' + months[d.getUTCMonth()] + ' ' + p(d.getUTCDate()) + ' ' + d.getUTCFullYear() +
      ' ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes()) + ':' + p(d.getUTCSeconds()) +
      ' GMT+0000 (Coordinated Universal Time)';
  }
  function escapeXml(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  }
  function removeIncompatibleChars(s) {
    return s.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, ' ');
  }
  function buildSsml(voice, text) {
    const safe = escapeXml(removeIncompatibleChars(String(text)));
    return "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'>" +
      "<voice name='" + voice + "'><prosody pitch='+0Hz' rate='+0%' volume='+0%'>" + safe + '</prosody></voice></speak>';
  }
  function buildSpeechConfig() {
    return 'X-Timestamp:' + dateToString() + '\r\n' +
      'Content-Type:application/json; charset=utf-8\r\n' +
      'Path:speech.config\r\n\r\n' +
      '{"context":{"synthesis":{"audio":{"metadataoptions":' +
      '{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},' +
      '"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}\r\n';
  }
  function buildSsmlMessage(requestId, ssml) {
    return 'X-RequestId:' + requestId + '\r\n' +
      'Content-Type:application/ssml+xml\r\n' +
      'X-Timestamp:' + dateToString() + 'Z\r\n' + // trailing Z is a Microsoft Edge quirk, not a typo
      'Path:ssml\r\n\r\n' + ssml;
  }
  function uuidHex() {
    try {
      if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID().replace(/-/g, '');
    } catch (e) { /* fall through */ }
    let s = '';
    const hex = '0123456789abcdef';
    for (let i = 0; i < 32; i++) s += hex[Math.floor(Math.random() * 16)];
    return s;
  }

  // Parse one WebSocket message into { kind, path?, bytes? }.
  // Text frames: "Path:turn.end" etc. Binary frames: 2-byte BE header length,
  // then "Path:audio\r\n..." headers, then the MP3 bytes.
  function parseWsFrame(data) {
    if (typeof data === 'string') {
      const m = data.match(/Path:([^\r\n]+)/);
      return { kind: 'text', path: m ? m[1] : null, raw: data };
    }
    const buf = data instanceof Uint8Array ? data : new Uint8Array(data);
    if (buf.length < 2) return { kind: 'other' };
    const hlen = (buf[0] << 8) | buf[1];
    if (hlen > buf.length - 2) return { kind: 'other' };
    const header = new TextDecoder().decode(buf.subarray(2, 2 + hlen));
    const m = header.match(/Path:([^\r\n]+)/);
    const path = m ? m[1] : null;
    if (path === 'audio') return { kind: 'audio', path, bytes: buf.slice(2 + hlen) };
    return { kind: 'other', path };
  }

  // One synthesis over a fresh WebSocket. Resolves with an MP3 Blob.
  function synthesizeOnce(text, voice, unixSeconds, WebSocketCtor) {
    const WS = WebSocketCtor || (typeof WebSocket !== 'undefined' ? WebSocket : null);
    if (!WS) return Promise.reject(new Error('WebSocket not available'));
    return new Promise((resolve, reject) => {
      const connId = uuidHex();
      const token = generateSecMsGec(unixSeconds);
      const url = WSS_URL + '&ConnectionId=' + connId +
        '&Sec-MS-GEC=' + token + '&Sec-MS-GEC-Version=' + SEC_MS_GEC_VERSION;
      let ws;
      try { ws = new WS(url); } catch (e) { reject(e); return; }
      ws.binaryType = 'arraybuffer';
      const chunks = [];
      let audioBytes = 0;
      let done = false;
      const timer = setTimeout(() => finish(new Error('Edge TTS timeout')), 15000);
      function finish(err, blob) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try { ws.close(); } catch (e) { /* ignore */ }
        if (err) reject(err); else resolve(blob);
      }
      ws.onopen = () => {
        try {
          ws.send(buildSpeechConfig());
          ws.send(buildSsmlMessage(connId, buildSsml(voice, text)));
        } catch (e) { finish(e); }
      };
      ws.onmessage = (ev) => {
        try {
          const parsed = parseWsFrame(ev.data);
          if (parsed.kind === 'audio' && parsed.bytes && parsed.bytes.length) {
            chunks.push(parsed.bytes);
            audioBytes += parsed.bytes.length;
          } else if (parsed.kind === 'text' && parsed.path === 'turn.end') {
            if (audioBytes > 0) finish(null, new Blob(chunks, { type: 'audio/mpeg' }));
            else finish(new Error('Edge TTS: no audio received'));
          }
        } catch (e) { finish(e); }
      };
      ws.onerror = () => finish(new Error('Edge TTS websocket error'));
      ws.onclose = () => { if (!done) finish(new Error('Edge TTS closed without audio')); };
    });
  }

  // Speak one line. Retries across 3 adjacent 5-minute token buckets so a
  // laptop clock a few minutes off still works. Rejects if all fail.
  function speak(text, voice) {
    const nowSec = Math.floor(Date.now() / 1000);
    const buckets = [nowSec, nowSec - 300, nowSec + 300];
    let lastErr = null;
    const tryBucket = (i) => {
      if (i >= buckets.length) return Promise.reject(lastErr || new Error('Edge TTS failed'));
      return synthesizeOnce(text, voice, buckets[i]).catch((e) => {
        lastErr = e;
        return tryBucket(i + 1);
      });
    };
    return tryBucket(0);
  }

  const api = {
    VOICES, TRUSTED_CLIENT_TOKEN, WSS_URL, SEC_MS_GEC_VERSION,
    generateSecMsGec, tokenHash, dateToString, buildSsml, buildSpeechConfig,
    buildSsmlMessage, parseWsFrame, uuidHex, speak, synthesizeOnce,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.EdgeTTS = api;
})(typeof window !== 'undefined' ? window : globalThis);
