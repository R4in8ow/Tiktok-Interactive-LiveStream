'use strict';
/* TikTok LIVE Games — Overlay renderer (Canvas, portrait 1080x1920, transparent).
 * Loaded as a Browser Source in TikTok LIVE Studio / OBS.
 * Scenes: hall (တရားပွဲ), bar (ဘား), club (ကလပ် + DJ), protest (ဆန္ဒပြ), festival (ဘုရားပွဲဈေး), gamelist (Game List), tugofwar, quiz, penalty, race, debate, yama, squid, chairs, slap, dance, marble, evo, stick, battle, uno.
 * Renders the server's active scene; ?game=<scene|game> pins one scene.
 * Shared joiner system: every viewer who joins/comments gets a named
 * character (name + profile photo) seated/dancing in the scene.
 * Tier 2 (gift senders): golden outline + crown + VIP spot, session-long.
 * Club music: synthesized WebAudio loops (see music.js), default OFF.
 * No build step — vanilla JS + Canvas. */
const cv = document.getElementById('cv');
const ctx = cv.getContext('2d');

const W = 1080, H = 1920;
const FONT = '"Noto Sans Myanmar","Myanmar Text","Noto Sans Myanmar UI",sans-serif';
// Evo Monster stage names (mirror of the server's EVO_STAGES) + the
// Game List categories (mirror of GAMELIST_CATEGORIES) — the overlay is a
// static page, so these live here rather than arriving with state.
const EVO_STAGE_NAMES = ['Slime', 'Goblin', 'Orc', 'Demon', 'Demon Lord', 'Legendary'];
const EVO_STAGE_COLORS = ['#4ade80', '#a3e635', '#f97316', '#ef4444', '#a855f7', '#facc15'];
const GAMELIST_CATEGORIES = [
  { key: 'duel', icon: '⚔️', name: '1v1 ဒိုင်း', short: '1v1', color: '#ef4444' },
  { key: 'team', icon: '👥', name: 'အသင်းတိုက်', short: 'အသင်း', color: '#3b82f6' },
  { key: 'race', icon: '🏁', name: 'ပြိုင်ပွဲ', short: 'ပြိုင်ပွဲ', color: '#f59e0b' },
  { key: 'luck', icon: '🎲', name: 'ကံ + ရှင်သန်မှု', short: 'ကံ', color: '#a855f7' },
  { key: 'mind', icon: '🧠', name: 'ဉာဏ် + ကတ်', short: 'ဉာဏ်', color: '#22c55e' },
  { key: 'party', icon: '🎉', name: 'ပါတီ + ဆင့်ကဲ', short: 'ပါတီ', color: '#ec4899' },
  { key: 'coop', icon: '🤝', name: 'အတူတိုက်', short: 'အတူ', color: '#f97316' },
];
const params = new URLSearchParams(location.search);
const PINNED = ['hall', 'bar', 'club', 'protest', 'festival', 'printer', 'gamelist', 'tugofwar', 'quiz', 'penalty', 'race', 'debate', 'yama', 'squid', 'chairs', 'slap', 'dance', 'marble', 'evo', 'stick', 'battle', 'uno', 'horse', 'tower', 'football', 'snake', 'math', 'stairs', 'tightrope', 'tank', 'boss', 'blob', 'pimple', 'flight'].includes(params.get('game')) ? params.get('game') : null;
const IS_PREVIEW = params.get('preview') === '1'; // v26 dashboard Studio Preview — the iframe must stay silent (no announcer, no music)

function fit() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  cv.width = W * dpr; cv.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // Never distort: letterbox the 9:16 stage into whatever viewport the
  // browser source actually has. A Link source created at the wrong size
  // used to squash the whole stage (VS circle became an ellipse); now the
  // stage stays 9:16 and undistorted, with transparent bars if the viewport
  // is wrong. A correct 1080x1920 viewport still fills exactly.
  const vw = window.innerWidth || W, vh = window.innerHeight || H;
  const s = Math.min(vw / W, vh / H);
  const dw = Math.floor(W * s), dh = Math.floor(H * s);
  cv.style.width = dw + 'px'; cv.style.height = dh + 'px';
  cv.style.position = 'absolute';
  cv.style.left = Math.floor((vw - dw) / 2) + 'px';
  cv.style.top = Math.floor((vh - dh) / 2) + 'px';
}
fit();
window.addEventListener('resize', fit);

let state = null;
let ropeDisplay = 0;
let ballAnim = null;
let keeperPose = 'C';
let keeperAnimT0 = 0;
let particles = [];
let flashes = [];
let floaters = []; // transient damage numbers (slap arena): {x, y, text, color, t0}
let slapAnim = null; // {side, t0} — the last slap, for the punching arm
let stickAnim = null; // {side, t0} — the last stick-fighter hit, same arm
let printAnim = null; // {t0} — a sheet sliding out of the printer slot
let tankTracers = []; // [{x1, y1, x2, y2, t0}] — tank shots, drawn ~350ms
let tankStrikes = []; // [{x, y, t0}] — air-strike markers, drawn ~1s
const WELCOME_TOAST_MS = 5000; // a join greeting shows 5s, then clears
let welcomeToast = null; // {nickname, t0} — latest join wins, timer resets
let bossShakeUntil = 0; // overlay-side shake window after a bossRoar fx
function drawWelcomeToast() {
  if (!welcomeToast) return;
  if (Date.now() - welcomeToast.t0 > WELCOME_TOAST_MS) { welcomeToast = null; return; }
  // Gold pill over the status-pill zone (reserved in every scene, so the
  // toast never covers game content — only the status line, for 5s).
  ctx.fillStyle = '#facc15'; rr(140, 250, 800, 64, 32); ctx.fill();
  fitText(`👋 ${trunc(welcomeToast.nickname || 'တစ်ယောက်', 12)} Live ထဲ ဝင်လာပါပြီ — ကြိုဆိုပါတယ်!`, 540, 294, 30, '#1e1b4b', 720);
}

function pushFloater(x, y, text, color) {
  floaters.push({ x, y, text, color, t0: Date.now() });
  if (floaters.length > 8) floaters.shift();
}
function drawFloaters() {
  const now = Date.now();
  floaters = floaters.filter((f) => now - f.t0 < 1200);
  floaters.forEach((f) => {
    const age = (now - f.t0) / 1200;
    ctx.save();
    ctx.globalAlpha = 1 - age;
    text(f.text, f.x, f.y - age * 70, 52, f.color);
    ctx.restore();
  });
}

const socket = io();
// Report the real viewport to the server — the dashboard shows it, so a
// wrong Link-source Custom resolution is a fact, not a guess. (Emits before
// connect are buffered by socket.io and sent once connected.)
function reportViewport() {
  socket.emit('overlayViewport', { w: window.innerWidth || W, h: window.innerHeight || H });
}
socket.on('connect', reportViewport);
window.addEventListener('resize', reportViewport);
reportViewport();
socket.on('state', (s) => {
  state = s;
  if (typeof Music.setTempleAudio === 'function') {
    Music.setTempleAudio({
      enabled: !!s.templeAudio?.enabled,
      url: s.templeAudio?.url || '',
      volume: s.templeAudio?.volume ?? 65,
      inHall: s.scene === 'hall',
      preview: IS_PREVIEW,
    });
  }
  Music.setConfig({ enabled: s.music.enabled && !IS_PREVIEW, loop: s.music.loop, customUrl: s.music.customUrl, volume: s.music.volume ?? 50, source: s.music.source || 'loop', tracks: s.music.tracks || [], playlistLoop: s.music.playlistLoop !== false, active: true }); // music plays in EVERY scene/game while enabled (never in the Studio Preview iframe)
  Announcer.onState(s);
});
socket.on('fx', (fx) => {
  Announcer.onFx(fx);
  if (fx.type === 'join') welcomeToast = { nickname: fx.nickname || 'တစ်ယောက်', t0: Date.now() };
  if (fx.type === 'gift') burst(540, 300, fx.count >= 3 ? 40 : 18, '#fbbf24');
  if (fx.type === 'vip') {
    burst(540, 500, 50, '#facc15');
    pushFlash(`👑 ${fx.nickname} VIP ဖြစ်သွားပါပြီ!`, '#facc15');
  }
  if (fx.type === 'yamaVip') burst(540, 300, 40, '#facc15');
  if (fx.type === 'yamaDrag') burst(540, 1500, 30, '#f97316');
  if (fx.type === 'squidOut') {
    burst(540, 900, 40, '#ef4444');
    pushFlash(fx.reason === 'glass' ? `💥 ${fx.nickname} မှန်ကွဲပြီး ပြုတ်ကျသွားပြီ!` : `🔴 ${fx.nickname} မီးနီမှာ လှုပ်မိလို့ ထွက်ရပြီ!`, '#f87171');
  }
  if (fx.type === 'chairsOut') {
    burst(540, 1450, 40, '#ef4444');
    const names = (fx.names || []).slice(0, 3).join('၊ ');
    pushFlash(`🪑 ${names}${(fx.names || []).length > 3 ? ' တို့' : ''} ထိုင်ခုံ မရလို့ ထွက်ရပြီ!`, '#f87171');
  }
  if (fx.type === 'chairsSit') burst(540, 1400, 12, '#facc15');
  if (fx.type === 'heartHop') {
    burst(540, 900, 30, '#f472b6');
    pushFlash('❤️ Heart hop!', '#f472b6');
  }
  if (fx.type === 'spotlight') {
    burst(540, 900, 50, '#facc15');
    pushFlash(`🔦 ${fx.nickname} Spotlight!`, '#facc15');
  }
  if (fx.type === 'slapChampion') burst(330, 1500, 30, '#3b82f6');
  if (fx.type === 'slapChallenger') burst(750, 1500, 30, '#ef4444');
  if (fx.type === 'slapQueue') burst(540, 1700, 12, '#94a3b8');
  if (fx.type === 'slapHit') {
    // Damage number floats up from the victim's head; the burst is the slap.
    const vx = fx.side === 'champ' ? 330 : 750;
    burst(vx, 1500, 14, '#f87171');
    pushFloater(vx, 1400, `-${fx.dmg}`, '#f87171');
    // The OTHER side threw the punch — their arm extends for ~350ms.
    slapAnim = { side: fx.side === 'champ' ? 'chall' : 'champ', t0: Date.now() };
  }
  if (fx.type === 'danceJoin') burst(540, 1500, 10, '#ec4899');
  if (fx.type === 'danceDrop') {
    // The DROP — the whole floor goes off at once (nobody can buy it).
    burst(270, 600, 60, '#facc15');
    burst(810, 600, 60, '#ec4899');
    confetti(540, 300, 90);
    pushFlash('🎉 DROP! တစ်ခန်းလုံး ကဲမယ်!', '#facc15');
  }
  if (fx.type === 'danceSpotlight') {
    burst(540, 900, 50, '#facc15');
    pushFlash(`🔦 ${fx.nickname} Spotlight!`, '#facc15');
  }
  if (fx.type === 'marbleJoin') burst(540, 1700, 10, '#f59e0b');
  if (fx.type === 'marbleBoost') {
    burst(540, 1200, 16, '#4ade80');
    pushFlash(`🚀 ${fx.nickname} boost!`, '#4ade80');
  }
  if (fx.type === 'marbleBanana') {
    burst(540, 1200, 20, '#facc15');
    pushFlash(`🍌 ${fx.by} က ${fx.nickname} ကို ငှက်ပျောခွံ ချလိုက်ပြီ!`, '#facc15');
  }
  if (fx.type === 'evoJoin') burst(540, 1500, 10, '#a855f7');
  if (fx.type === 'evoEvolve') {
    burst(540, 1200, 40, '#a855f7');
    pushFlash(`👾 ${fx.nickname} → ${fx.stageName} ဖြစ်သွားပြီ!`, '#a855f7');
  }
  if (fx.type === 'stickChampion') burst(330, 1500, 30, '#3b82f6');
  if (fx.type === 'stickChallenger') burst(750, 1500, 30, '#ef4444');
  if (fx.type === 'stickQueue') burst(540, 1700, 12, '#94a3b8');
  if (fx.type === 'stickHit') {
    // Damage number floats up from the victim's head; the burst is the hit.
    const vx = fx.side === 'champ' ? 330 : 750;
    burst(vx, 1500, 14, '#f87171');
    pushFloater(vx, 1400, `-${fx.dmg}`, '#f87171');
    // The OTHER side threw the punch — their arm extends for ~350ms.
    stickAnim = { side: fx.side === 'champ' ? 'chall' : 'champ', t0: Date.now() };
  }
  if (fx.type === 'stickPowerUp') {
    const vx = fx.side === 'champ' ? 330 : 750;
    burst(vx, 1500, 20, fx.upgraded ? '#facc15' : '#4ade80');
    if (fx.upgraded) pushFlash(`⚔️ ${fx.nickname} လက်နက် အဆင့်တက်ပြီ!`, '#facc15');
  }
  if (fx.type === 'battleJoin') burst(fx.side === 'a' ? 270 : 810, 1500, 12, fx.side === 'a' ? '#ef4444' : '#3b82f6');
  if (fx.type === 'battleDown') {
    burst(540, 1200, 20, '#f87171');
    pushFlash(`💥 ${fx.nickname} လဲကျသွားပြီ!`, '#f87171');
  }
  if (fx.type === 'battleShot') {
    const vx = 270 + Math.random() * 540;
    burst(vx, 1300, 14, fx.weapon === '☢️' ? '#facc15' : '#f87171');
    pushFloater(vx, 1200, `${fx.weapon} -${fx.dmg}`, fx.weapon === '☢️' ? '#facc15' : '#f87171');
    if (fx.weapon === '☢️') pushFlash(`☢️ ${fx.by} က NUKE ပစ်လိုက်ပြီ!`, '#facc15');
  }
  if (fx.type === 'tankJoin') {
    const tp = (state?.tank?.tanks || []).find((t) => t.uid === fx.uid);
    burst(tp?.x || 540, tp?.y || 1500, 12, '#4ade80');
  }
  if (fx.type === 'tankShot') {
    // Short tracer from shooter to target + explosion puff + damage number.
    const sh = (state?.tank?.tanks || []).find((t) => t.uid === fx.uid);
    const tg = (state?.tank?.tanks || []).find((t) => t.uid === fx.targetUid);
    const x1 = sh?.x ?? 540, y1 = sh?.y ?? 1200, x2 = tg?.x ?? 540, y2 = tg?.y ?? 1200;
    tankTracers.push({ x1, y1, x2, y2, t0: Date.now() });
    if (tankTracers.length > 24) tankTracers.shift();
    burst(x2, y2, 10, '#f87171');
    pushFloater(x2, y2 - 44, `-${fx.dmg}`, '#f87171');
  }
  if (fx.type === 'tankDown') {
    const tg = (state?.tank?.tanks || []).find((t) => t.uid === fx.uid);
    burst(tg?.x || 540, tg?.y || 1200, 24, '#f87171');
    pushFloater(tg?.x || 540, (tg?.y || 1200) - 44, 'KO!', '#facc15');
    pushFlash(`💥 ${fx.nickname} လဲကျသွားပြီ!`, '#f87171');
  }
  if (fx.type === 'bossHit') {
    // Damage number floats up from the boss's body; gifts burst orange.
    pushFloater(350 + Math.random() * 500, 700 + Math.random() * 600, `-${fx.dmg}`, fx.source === 'gift' ? '#fbbf24' : '#fff');
    if (fx.source === 'gift') burst(540, 900, 20, '#f97316');
  }
  if (fx.type === 'bossRoar') {
    bossShakeUntil = Date.now() + 600;
    burst(540, 900, 30, '#ef4444');
    pushFlash(`😈 ဘီလူးမင်း Lv.${fx.level} ဒေါသထွက်နေပြီ!`, '#f87171');
  }
  if (fx.type === 'bossDown') {
    confetti(540, 600, 80);
    pushFlash(`💥 ဘီလူးမင်း Lv.${fx.level} ကျသွားပြီ! 👑 MVP — ${fx.mvpNickname || 'တစ်ယောက်'}`, '#facc15');
  }
  if (fx.type === 'bossSpawn') {
    pushFlash(`⚔️ ဘီလူးမင်း Lv.${fx.level} ထွက်လာပြီ!`, '#f87171');
  }
  if (fx.type === 'flightBoard') {
    burst(540, 960, 20, '#38bdf8');
    pushFlash(`✈️ ${fx.nickname || 'တစ်ယောက်'} · Seat ${fx.seat || '—'} (${fx.zone === 'lounge' ? 'LOUNGE' : fx.zone === 'business' ? 'Business' : 'Economy'})`, '#fde68a');
  }
  if (fx.type === 'flightUpgrade') {
    confetti(540, 900, 35);
    pushFlash(`👑 ${fx.nickname || 'တစ်ယောက်'} → ${fx.zone === 'lounge' ? 'LOUNGE' : 'Business'} (${fx.seat || '—'})!`, '#facc15');
  }
  if (fx.type === 'flightFinalCall') {
    pushFlash(`📣 FINAL CALL — ${fx.flightNo} ${fx.dest} · Gate ${fx.gate}`, '#f87171');
  }
  if (fx.type === 'flightDepart') {
    confetti(540, 600, 60);
    pushFlash(`✈️ ${fx.flightNo} ${fx.dest} သို့ ထွက်သွားပါပြီ!`, '#34d399');
  }
  if (fx.type === 'flightNew') {
    pushFlash(`✈️ နောက် ခရီးစဉ် — ${fx.destMy} သို့ ${fx.flightNo}`, '#38bdf8');
  }
  if (fx.type === 'tankPower') {
    const tp = (state?.tank?.tanks || []).find((t) => t.uid === fx.uid);
    const label = { surge: '💚 HP SURGE!', power: '⚡ POWER TANK!', blackhole: '🕳️ BLACK HOLE!', airstrike: '💥 AIR STRIKE!' }[fx.power] || '🛡️ Power-up!';
    burst(tp?.x || 540, tp?.y || 1200, 20, '#facc15');
    pushFlash(`${label} — ${fx.nickname}`, '#facc15');
  }
  if (fx.type === 'tankStrike') {
    tankStrikes.push({ x: fx.x || 540, y: fx.y || 1200, t0: Date.now() });
    if (tankStrikes.length > 6) tankStrikes.shift();
    burst(fx.x || 540, fx.y || 1200, 30, '#f97316');
  }
  if (fx.type === 'festivalBuy') {
    burst(540, 900, fx.paid ? 50 : 20, fx.paid ? '#facc15' : '#4ade80');
    pushFlash(fx.paid ? `👑 ${fx.nickname} က ${fx.snack} ဝယ်သွားပါပြီ!` : `😋 ${fx.nickname} က ${fx.snack} ဝယ်သွားပါပြီ!`, fx.paid ? '#facc15' : '#4ade80');
  }
  if (fx.type === 'festivalNoCoins') {
    pushFlash(`🪙 ${fx.nickname} — ${fx.snack} က 🪙${fx.cost} လိုတယ် (လက်ရှိ 🪙${fx.balance}) — Gift ပို့ပြီး coin စုပါ!`, '#f87171');
  }
  if (fx.type === 'templeFish') {
    burst(150, 1340, 8, '#facc15');
    pushFloater(150, 1290, '+1 🪙', '#fde68a');
  }
  if (fx.type === 'templeBell') {
    burst(930, 1340, 14, '#f59e0b');
    pushFloater(930, 1290, '+10 🪙', '#fde68a');
  }
  if (fx.type === 'templeLantern') {
    burst(540, 1200, 24, '#fbbf24');
    pushFlash(`🏮 ${fx.nickname} ဆုတောင်းလိုက်ပါပြီ!`, '#fbbf24');
  }
  if (fx.type === 'templeFortune') {
    burst(540, 800, 24, '#a855f7');
    pushFlash(`🔮 ${fx.nickname} ရဲ့ ဗေဒင် — ${fx.result}`, '#c084fc');
  }
  if (fx.type === 'templeLotus') {
    burst(540, 1200, 24, '#f472b6');
    pushFlash(`🪷 ${fx.nickname} ကြာပန်း လှူလိုက်ပါပြီ!`, '#f472b6');
  }
  if (fx.type === 'templeLamp') {
    burst(540, 1200, 40, '#facc15');
    pushFlash(`🪔 ${fx.nickname} မီးပုံး လှူလိုက်ပါပြီ!`, '#facc15');
  }
  if (fx.type === 'templeDragon') {
    burst(270, 600, 60, '#facc15');
    burst(810, 600, 60, '#facc15');
    confetti(540, 300, 90);
    pushFlash(`🐉 ${fx.nickname} ရွှေနဂါး ပူဇော်ပွဲ ဆင်နွှဲလိုက်ပါပြီ!`, '#facc15');
  }
  if (fx.type === 'print') {
    printAnim = { t0: Date.now() };
    burst(540, 600, 12, '#e2e8f0');
  }
  if (fx.type === 'printGold') {
    printAnim = { t0: Date.now() };
    burst(540, 600, 30, '#facc15');
    pushFlash(`👑 ${fx.nickname} ရွှေစာရွက် ထုတ်လိုက်ပါပြီ!`, '#facc15');
  }
  if (fx.type === 'win') {
    if (fx.game === 'debate') {
      // Fireworks + gold/silver dust rain; the winner banner lives in the
      // vote card (drawDebateCard) — no flash text over it.
      burst(270, 500, 80, '#facc15');
      burst(810, 500, 80, '#facc15');
      confetti(540, 300, 90);
      return;
    }
    if (fx.game === 'squid') {
      // Winner banner lives in drawSquid — bursts + confetti only.
      burst(270, 500, 80, '#facc15');
      burst(810, 500, 80, '#facc15');
      confetti(540, 300, 90);
      return;
    }
    if (fx.game === 'chairs') {
      // Winner banner lives in drawChairs — bursts + confetti only.
      burst(270, 500, 80, '#facc15');
      burst(810, 500, 80, '#facc15');
      confetti(540, 300, 90);
      return;
    }
    if (fx.game === 'slap') {
      // Winner banner lives in drawSlap — bursts + confetti only.
      burst(270, 500, 80, '#facc15');
      burst(810, 500, 80, '#facc15');
      confetti(540, 300, 90);
      return;
    }
    if (fx.game === 'marble' || fx.game === 'evo' || fx.game === 'stick' || fx.game === 'battle' || fx.game === 'tank') {
      // Winner banner lives in the game's draw fn — bursts + confetti only.
      burst(270, 500, 80, '#facc15');
      burst(810, 500, 80, '#facc15');
      confetti(540, 300, 90);
      return;
    }
    if (fx.game === 'yama') {
      // Verdict banner lives in the Yama card (drawYamaCard) — bursts only.
      if (fx.winner === 'heaven') {
        burst(270, 500, 80, '#facc15');
        burst(810, 500, 80, '#facc15');
        confetti(540, 300, 90);
      } else {
        burst(270, 900, 80, '#f97316');
        burst(810, 900, 80, '#ef4444');
        burst(540, 1200, 60, '#f97316');
      }
      return;
    }
    burst(540, 700, 120, '#facc15');
    pushFlash(fx.game === 'tugofwar'
      ? (fx.winner === 't1' ? `🏆 ${teamOf('t1').name} နိုင်ပါပြီ!` : fx.winner === 't2' ? `🏆 ${teamOf('t2').name} နိုင်ပါပြီ!` : '🤝 သရေကျပါပြီ!')
      : fx.game === 'race'
        ? (fx.winner ? `🏆 နံပါတ် ${fx.winner} နိုင်ပါပြီ!` : '🤝 သရေကျပါပြီ!')
        : fx.game === 'uno'
          ? (fx.winner ? `🏆 ${fx.winner} UNO နိုင်သွားပါပြီ!` : '🏆 နိုင်ပါပြီ!')
          : '🏆 နိုင်ပါပြီ!', '#facc15');
  }
  if (fx.type === 'shot' && currentScene() === 'penalty') {
    ballAnim = { t0: Date.now(), dir: fx.dir, keeperDir: fx.keeperDir, goal: fx.goal, nickname: fx.nickname };
    keeperPose = fx.keeperDir; keeperAnimT0 = Date.now();
    pushFlash(fx.goal ? `⚽ ဂိုးးး! ${fx.nickname}` : `🧤 ကာကွယ်လိုက်ပြီ! ${fx.nickname}`, fx.goal ? '#4ade80' : '#f87171');
  }
  if (fx.type === 'reveal') pushFlash(`✅ အဖြေမှန် ${'ABCD'[fx.correct]} · ${fx.correctCount} ယောက် မှန်ပါတယ်`, '#4ade80');
});

function pushFlash(text, color) {
  flashes.push({ text, color, t0: Date.now() });
  if (flashes.length > 3) flashes.shift();
}
function burst(x, y, n, color) {
  for (let i = 0; i < n; i++) {
    particles.push({ x, y, vx: (Math.random() - 0.5) * 10, vy: -Math.random() * 10 - 2, g: 0.35, life: 1, color, size: 4 + Math.random() * 8 });
  }
}
function confetti(x, y, n) {
  // Gold + silver dust raining down (debate win celebration).
  const colors = ['#facc15', '#e2e8f0', '#fbbf24', '#f8fafc'];
  for (let i = 0; i < n; i++) {
    particles.push({ x: x + (Math.random() - 0.5) * 700, y: y - Math.random() * 250, vx: (Math.random() - 0.5) * 2, vy: 1 + Math.random() * 2, g: 0.05, life: 2.5, color: colors[i % colors.length], size: 5 + Math.random() * 7 });
  }
}

function currentScene() {
  if (PINNED) return PINNED;
  if (!state) return 'hall';
  return state.scene === 'game' ? state.game : state.scene;
}
function timeRemaining() {
  if (!state?.round?.endsAt) return null;
  return Math.max(0, state.round.endsAt - Date.now());
}

// ------------------------------------------------------------- drawing utils
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function text(str, x, y, size, color, align = 'center', weight = 'bold') {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  // Dark outline on EVERY label — the overlay sits over live video, so bare
  // light text vanishes on bright scenes (caught on Rainbow's laptop test
  // 2026-11-29: white/pale text unreadable on the pale tug-of-war panels).
  ctx.strokeStyle = 'rgba(2,6,23,0.85)';
  ctx.lineWidth = Math.max(3, size / 5);
  ctx.strokeText(str, x, y);
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}
function trunc(str, n) { return str.length > n ? str.slice(0, n - 1) + '…' : str; }
function wrapText(str, maxW, size, weight = 'bold') {
  ctx.font = `${weight} ${size}px ${FONT}`;
  const words = String(str).split(/\s+/);
  const lines = []; let line = '';
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; }
    else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

// ------------------------------------------------------------- avatar images
const avatarCache = new Map(); // uid -> {img, ok}
function avatarImg(person) {
  if (!person?.avatar) return null;
  let e = avatarCache.get(person.uid);
  if (!e) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    e = { img, ok: false };
    img.onload = () => { e.ok = true; };
    img.onerror = () => { e.ok = false; };
    img.src = person.avatar;
    avatarCache.set(person.uid, e);
  }
  return e.ok ? e.img : null;
}
function drawAvatarHead(x, y, r, person, vip) {
  const img = avatarImg(person);
  ctx.save();
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.clip();
  if (img) ctx.drawImage(img, x - r, y - r, r * 2, r * 2);
  else { ctx.fillStyle = person?.color || '#64748b'; ctx.fillRect(x - r, y - r, r * 2, r * 2); }
  ctx.restore();
  ctx.lineWidth = vip ? 4 : 2.5;
  ctx.strokeStyle = vip ? '#facc15' : 'rgba(255,255,255,0.85)';
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
  if (!img) text((person?.nickname || '?')[0], x, y + 1, r, '#fff');
  if (vip) {
    ctx.shadowColor = '#facc15'; ctx.shadowBlur = 16;
    ctx.beginPath(); ctx.arc(x, y, r + 3, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(250,204,21,0.7)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.shadowBlur = 0;
  }
}
function drawCrown(x, y, s) {
  ctx.fillStyle = '#facc15';
  ctx.beginPath();
  ctx.moveTo(x - s, y + s * 0.55);
  ctx.lineTo(x - s, y - s * 0.25); ctx.lineTo(x - s * 0.5, y + s * 0.05);
  ctx.lineTo(x, y - s * 0.6); ctx.lineTo(x + s * 0.5, y + s * 0.05);
  ctx.lineTo(x + s, y - s * 0.25); ctx.lineTo(x + s, y + s * 0.55);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ef4444';
  ctx.beginPath(); ctx.arc(x, y + s * 0.1, s * 0.16, 0, Math.PI * 2); ctx.fill();
}
function isVip(p) { return (p?.tier || 1) === 2; }

// ------------------------------------------------------- Premier League teams
function teamOf(side) {
  const t = state?.teams?.[side];
  if (t) return t;
  return side === 't1'
    ? { name: 'အသင်း ၁', short: 'T1', initials: 'T1', color: '#ef4444', light: '#ff6b6b', logo: '' }
    : { name: 'အသင်း ၂', short: 'T2', initials: 'T2', color: '#3b82f6', light: '#93c5fd', logo: '' };
}
function hexA(hex, a) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return `rgba(100,116,139,${a})`;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
// Draw text shrinking to fit maxW (long custom team names).
function fitText(str, x, y, size, color, maxW, align = 'center') {
  let s = size;
  ctx.font = `bold ${s}px ${FONT}`;
  while (s > 22 && ctx.measureText(str).width > maxW) { s -= 2; ctx.font = `bold ${s}px ${FONT}`; }
  text(str, x, y, s, color, align);
}
// Team crest logos: circular clip, dark glass disc behind (no white —
// dark crests stay readable via a soft glow, light crests pop on dark).
// Same fallback pattern as avatars — a bad URL becomes a colored initial disc.
const logoCache = new Map(); // url -> {img, ok}
function logoImg(url) {
  if (!url) return null;
  let e = logoCache.get(url);
  if (!e) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    e = { img, ok: false };
    img.onload = () => { e.ok = true; };
    img.onerror = () => { e.ok = false; };
    img.src = url;
    logoCache.set(url, e);
  }
  return e.ok ? e.img : null;
}
function drawTeamLogo(x, y, r, team) {
  const img = logoImg(team?.logo);
  ctx.fillStyle = 'rgba(6,10,22,0.72)';
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  if (img) {
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.clip();
    const pad = r * 0.22;
    ctx.shadowColor = 'rgba(255,255,255,0.5)'; ctx.shadowBlur = r * 0.35;
    ctx.drawImage(img, x - r + pad, y - r + pad, (r - pad) * 2, (r - pad) * 2);
    ctx.restore();
  } else {
    text(team?.initials || team?.short || '?', x, y + 1, Math.round(r * 0.85), team?.color || '#64748b');
  }
  ctx.lineWidth = 3;
  ctx.strokeStyle = team?.color || 'rgba(255,255,255,0.85)';
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
}

// ------------------------------------------------------------- seat manager
// Stable slot assignment: a joiner keeps their seat; VIPs get VIP slots first.
const seats = new Map(); // uid -> {slot:{x,y}, vip, t0, leaving}
function reconcileSeats(audience, vipSlots, regSlots) {
  const vips = audience.filter((a) => isVip(a));
  const regs = audience.filter((a) => !isVip(a));
  const target = new Map(); // uid -> slot
  vips.slice(0, vipSlots.length).forEach((a, i) => target.set(a.uid, { ...vipSlots[i], vip: true }));
  vips.slice(vipSlots.length).forEach((a) => target.set(a.uid, null)); // extra VIPs fall through below
  const regPool = regs.slice(-regSlots.length); // newest regulars fill the floor
  regPool.forEach((a, i) => { if (!target.has(a.uid)) target.set(a.uid, { ...regSlots[i], vip: false }); });
  // overflow VIPs take remaining regular slots
  let ri = regPool.length;
  for (const a of vips.slice(vipSlots.length)) {
    if (ri < regSlots.length && !target.get(a.uid)) target.set(a.uid, { ...regSlots[ri++], vip: true });
  }
  for (const [uid, s] of seats) if (!target.has(uid) && !s.leaving) s.leaving = Date.now();
  for (const [uid, slot] of target) {
    if (!slot) continue;
    if (!seats.has(uid)) seats.set(uid, { slot, t0: Date.now(), leaving: 0 });
    else { const s = seats.get(uid); s.slot = slot; s.leaving = 0; }
  }
  for (const [uid, s] of seats) if (s.leaving && Date.now() - s.leaving > 900) seats.delete(uid);
}
function seatScale(s) {
  const age = Date.now() - s.t0;
  return Math.min(1, age / 700); // walk-in / fade-in ease
}

// Generic seated character (bust): head + shoulders + name. opts: {dance, bob}
// Engagement badges — one tiny line per player showing HOW they take
// part: 💬 comments, ❤️ likes, 🔁 shares, 🎁 gifts. Only the actions
// they actually did are shown, so the four kinds stay distinct.
function drawEngBadges(x, y, eng) {
  const e = eng || {};
  const parts = [];
  if (e.chat) parts.push(`💬${e.chat}`);
  if (e.like) parts.push(`❤️${e.like}`);
  if (e.share) parts.push(`🔁${e.share}`);
  if (e.gift) parts.push(`🎁${e.gift}`);
  if (!parts.length) return;
  text(parts.join('  '), x, y, 16, '#e2e8f0');
}

function drawPerson(x, y, person, opts = {}) {
  const vip = isVip(person);
  const paid = !!opts.paid; // festival: bought a coin snack — fancy look
  const bob = opts.dance ? Math.sin(Date.now() * 0.007 + (opts.phase || 0)) * 9 : 0;
  const hy = y + bob; // head y
  ctx.save();
  if (opts.kneel) {
    // Kneeling devotee (temple): low folded body + palms together.
    ctx.fillStyle = paid ? '#f59e0b' : (person.color || '#64748b');
    rr(x - 46, hy + 38, 92, 36, 18); ctx.fill();
    if (vip) { ctx.shadowColor = '#facc15'; ctx.shadowBlur = 18; ctx.strokeStyle = '#facc15'; ctx.lineWidth = 3; rr(x - 46, hy + 38, 92, 36, 18); ctx.stroke(); ctx.shadowBlur = 0; }
    ctx.strokeStyle = '#e8b98a'; ctx.lineWidth = 7; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x - 8, hy + 46); ctx.lineTo(x, hy + 30); ctx.lineTo(x + 8, hy + 46); ctx.stroke();
    drawAvatarHead(x, hy, 26, person, vip);
    if (vip) drawCrown(x, hy - 34, 16);
    ctx.restore();
    text(trunc(person.nickname || '?', 9), x, y + 104, 21, vip ? '#fde68a' : '#fff');
    return;
  }
  if (opts.dance) {
    // arms swinging
    ctx.strokeStyle = paid ? '#f59e0b' : (person.color || '#64748b');
    ctx.lineWidth = 10; ctx.lineCap = 'round';
    const sw = Math.sin(Date.now() * 0.007 + (opts.phase || 0)) * 0.7;
    ctx.beginPath(); ctx.moveTo(x - 34, hy + 52); ctx.lineTo(x - 58, hy + 30 - sw * 22); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + 34, hy + 52); ctx.lineTo(x + 58, hy + 30 + sw * 22); ctx.stroke();
  }
  // shoulders / body — paid buyers wear a gold fancy outfit
  ctx.fillStyle = paid ? '#f59e0b' : (person.color || '#64748b');
  rr(x - 40, hy + 26, 80, 58, 20); ctx.fill();
  if (vip) { ctx.shadowColor = '#facc15'; ctx.shadowBlur = 18; ctx.strokeStyle = '#facc15'; ctx.lineWidth = 3; rr(x - 40, hy + 26, 80, 58, 20); ctx.stroke(); ctx.shadowBlur = 0; }
  if (paid) { ctx.strokeStyle = '#fde68a'; ctx.lineWidth = 3; rr(x - 40, hy + 26, 80, 58, 20); ctx.stroke(); }
  drawAvatarHead(x, hy, 26, person, vip);
  if (vip) drawCrown(x, hy - 34, 16);
  if (paid && !vip) drawCrown(x, hy - 34, 16); // paid buyers wear a crown too
  ctx.restore();
  text(trunc(person.nickname || '?', 9), x, y + 104, 21, paid ? '#fde68a' : (vip ? '#fde68a' : '#fff'));
  if (opts.badges) drawEngBadges(x, y + 128, person.eng);
}

// ------------------------------------------------------------------- header
function drawHeader() {
  const scene = currentScene();
  const names = { hall: 'တရားပွဲ', bar: 'ဘား', club: 'ကလပ် + DJ', protest: 'ဆန္ဒပြ', festival: 'ဘုရားပွဲဈေး', gamelist: 'Game List', tugofwar: 'ကြိုးဆွဲ', quiz: 'ဉာဏ်စမ်း', penalty: 'ပင်နယ်တီ', uno: 'UNO', debate: 'စကားစစ်ထိုး', yama: 'ယမမင်း စီရင်ခန်း', squid: 'Squid Game', chairs: 'ထိုင်ခုံလုပွဲ', slap: 'ပါးရိုက်ကွင်း', dance: 'ကခုန်ပွဲ', marble: 'မာဘယ်ပြိုင်ပွဲ', evo: 'မွန်းစတား', stick: 'တုတ်ဒိုင်း', battle: 'တိုက်ပွဲကွင်း', horse: 'မြင်းပြိုင်ပွဲ', tower: 'မျှော်စင်တိုက်ပွဲ', football: 'ဘောလုံးတွန်းပွဲ', snake: 'မြွေ', math: 'သင်္ချာပြိုင်ပွဲ', stairs: 'လှေကားတက် ၁၀၀၀', tightrope: 'ကြိုးတန်းလမ်းလျှောက်', tank: 'တင့်ကားတိုက်ပွဲ', blob: 'ဘလော့ဗ်တိုက်ပွဲ', pimple: 'ဝက်ခြံဖောက်ပွဲ', flight: 'လေယာဉ်စီးခြင်း', race: (state?.race?.type === 'swimming' ? 'ရေကူး' : 'အပြေး') + 'ပြိုင်ပွဲ' };
  ctx.fillStyle = 'rgba(2,6,23,0.72)'; rr(24, 24, W - 48, 118, 28); ctx.fill();
  ctx.fillStyle = '#ef4444'; rr(48, 52, 130, 62, 16); ctx.fill();
  ctx.beginPath(); ctx.arc(76, 83, 10, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
  text('LIVE', 128, 84, 34, '#fff');
  text(names[scene] || '', 540, 84, 46, '#fff');
  const vc = state?.connection?.viewerCount || 0;
  text(`👁 ${vc}`, 980, 76, 34, '#e2e8f0', 'right');
  text('© Create By R4in8ow', 980, 118, 18, 'rgba(255,255,255,0.48)', 'right');
  const remain = timeRemaining();
  if (state?.round?.active && remain != null) {
    const total = scene === 'tugofwar' ? 90 : scene === 'race' ? 180 : scene === 'debate' ? (state.debate?.minutes || 60) * 60 : scene === 'yama' ? (state.yama?.judgeSecs || 15) : scene === 'chairs' ? 180 : scene === 'slap' ? 120 : scene === 'dance' ? 180 : scene === 'marble' ? 90 : scene === 'evo' ? 120 : scene === 'stick' ? 120 : scene === 'battle' ? 120 : scene === 'horse' ? 130 : scene === 'tower' ? 120 : scene === 'football' ? 120 : scene === 'snake' ? 120 : scene === 'math' ? 150 : scene === 'stairs' ? 180 : scene === 'tightrope' ? 120 : scene === 'tank' ? 120 : scene === 'boss' ? 180 : scene === 'blob' ? 120 : scene === 'pimple' ? 120 : scene === 'quiz' ? (state.quiz.phase === 'reveal' ? 8 : 20) : (state.penalty.phase === 'results' ? 8 : 30);
    const frac = Math.max(0, Math.min(1, remain / 1000 / total));
    ctx.fillStyle = 'rgba(255,255,255,0.18)'; rr(48, 122, W - 96, 10, 5); ctx.fill();
    ctx.fillStyle = frac > 0.25 ? '#4ade80' : '#f87171'; rr(48, 122, (W - 96) * frac, 10, 5); ctx.fill();
  }
  // score / info strip
  ctx.fillStyle = 'rgba(2,6,23,0.6)'; rr(24, 158, W - 48, 64, 20); ctx.fill();
  const total = state?.audience?.total || 0;
  const top = state?.topGifters?.[0];
  const topTxt = top ? `  •  👑 ${trunc(top.nickname, 10)}` : '';
  let line = '';
  if (scene === 'tugofwar') line = `${teamOf('t1').short}  ${state?.tug?.score?.t1 ?? 0}  :  ${state?.tug?.score?.t2 ?? 0}  ${teamOf('t2').short}`;
  else if (scene === 'quiz') line = `မေးခွန်း ${(state?.quiz?.qIndex ?? -1) + 1} / ${state?.quiz?.question?.total ?? '?'}${state?.quiz?.category === 'dhamma' ? '  •  တရားတော်' : '  •  ဗဟုသုတ'}`;
  else if (scene === 'penalty') line = `ပင်နယ်တီ  •  အချီ ${state?.round?.roundNo ?? 0}`;
  else if (scene === 'race') {
    const rc = state?.race;
    line = rc?.phase === 'finished' && rc?.winner
      ? `🏆 နံပါတ် ${rc.winner} နိုင်ပါပြီ!`
      : rc?.phase === 'racing'
        ? `${rc?.type === 'swimming' ? 'ရေကူး' : 'အပြေး'}  •  ဦးဆောင် #${raceLeader() || '—'}`
        : `${rc?.type === 'swimming' ? 'ရေကူး' : 'အပြေး'}  •  Comment 1–5 နဲ့ အားပေးပါ`;
  }
  else if (scene === 'uno') {
    const u = state?.uno;
    line = !u ? 'UNO — မကြာခင် စပါမယ်'
      : u.phase === 'finished' && u.winner ? `🏆 ${u.winner} နိုင်သွားပါပြီ!`
      : u.phase === 'playing' ? `UNO  •  ${u.turnName || '—'} အလှည့်  •  ${u.players.length} ယောက်`
      : `UNO အခန်း ${u.code}  •  ${u.players.length} ယောက် စောင့်နေတယ်`;
  }
  else if (scene === 'hall') {
    const top = (state?.temple?.merit || [])[0];
    line = `တရားနာယူနေသူ ${total} ယောက်${top ? ` • 🪙 ကုသိုလ် ဦးဆောင် — ${trunc(top.nickname, 10)} (${top.points})` : ''}`;
  }
  else if (scene === 'printer') line = `🖨️ ပရင်တာ • စာရွက် ${(state?.printer?.papers || []).length} ရွက် • "print <စာသား>" လို့ ရိုက်ပါ`;
  else if (scene === 'bar') line = `ဘားမှာ ထိုင်နေသူ ${total} ယောက်`;
  else if (scene === 'protest') line = `ဆန္ဒပြနေသူ ${total} ယောက် • မြန်မာပြည်ကြီး ငြိမ်းချမ်းပါစေ`;
  else if (scene === 'festival') {
    const coins = Object.values(state?.festival?.coins || {}).reduce((a, b) => a + b, 0);
    line = `ဈေးဝယ်သူ ${total} ယောက် • 🪙 ${coins} ခု လည်ပတ်နေတယ် • Gift ပို့ရင် 🪙၅ ရ`;
  }
  else if (scene === 'squid') {
    const sq = state?.squid;
    const alive = (sq?.players || []).filter((p) => !p.out).length;
    const out = (sq?.players || []).length - alive;
    line = sq?.mode === 'glass'
      ? `မှန်တံတား • ${alive} ယောက် ကျန်တယ် • ထွက်သူ ${out} ယောက်`
      : `မီးနီ မီးစိမ်း • ${sq?.light === 'green' ? '🟢 မီးစိမ်း' : '🔴 မီးနီ'} • ${alive} ယောက် ကျန်တယ် • ထွက်သူ ${out} ယောက်`;
  }
  else if (scene === 'chairs') {
    const ch = state?.chairs;
    const alive = (ch?.players || []).filter((p) => !p.out).length;
    const out = (ch?.players || []).length - alive;
    line = ch?.phase === 'music' ? `🎵 သီချင်းဖွင့်နေတယ် • ${alive} ယောက် လှည့်ပတ်နေတယ်`
      : ch?.phase === 'sit' ? `🪑 ထိုင်ခုံ ${ch?.chairs ?? 0} လုံး • ${alive} ယောက် လုနေတယ်`
      : ch?.phase === 'finished' && ch?.winner ? `🏆 ${(ch.players || []).find((p) => p.uid === ch.winner)?.nickname || 'တစ်ယောက်'} နိုင်သွားပါပြီ!`
      : `ထိုင်ခုံလုပွဲ • ${alive} ယောက် ဝင်ထားတယ် • ထွက်သူ ${out} ယောက်`;
  }
  else if (scene === 'slap') {
    const sl = state?.slap;
    const champ = sl?.champion?.nickname || '—';
    const chall = sl?.challenger?.nickname || '—';
    line = sl?.phase === 'fighting'
      ? `👋 ${champ} ${sl?.hp?.champ ?? 100}  :  ${sl?.hp?.chall ?? 100} ${chall}${sl?.champion?.streak ? ` • 👑 ${sl.champion.streak} ပွဲဆက်` : ''}`
      : sl?.phase === 'finished' && sl?.winner ? `🏆 ${sl.winner.nickname} နိုင်သွားပါပြီ!${sl?.champion?.streak ? ` • 👑 ${sl.champion.streak} ပွဲဆက်` : ''}`
      : `ပါးရိုက်ကွင်း • Champion ${champ} vs ${chall}`;
  } else if (scene === 'dance') {
    const dn = state?.dance;
    line = dn?.drop ? '🎉 DROP! တစ်ခန်းလုံး ကဲမယ်!'
      : dn?.phase === 'party' ? `🕺 ကခုန်နေသူ ${dn?.dancers?.length ?? 0} ယောက် • Hype ${dn?.hype ?? 0}/100 — ပြည့်ရင် DROP!`
      : `ကခုန်ပွဲ • ${dn?.dancers?.length ?? 0} ယောက် ကခုန်နေတယ် • Like = Hype, Gift = Spotlight`;
  } else if (scene === 'marble') {
    const mb = state?.marble;
    const leader = (mb?.racers || []).filter((r) => !r.out).sort((a, b) => b.pos - a.pos)[0];
    line = mb?.phase === 'racing' ? `🔴 မာဘယ်ပြိုင်ပွဲ • ဦးဆောင် — ${leader?.nickname || '—'} (${Math.floor(leader?.pos || 0)}%)`
      : mb?.phase === 'finished' && mb?.winner ? `🏆 ${(mb.racers || []).find((r) => r.uid === mb.winner)?.nickname || 'တစ်ယောက်'} နိုင်သွားပါပြီ!`
      : `မာဘယ်ပြိုင်ပွဲ • ${mb?.racers?.length ?? 0} လုံး ဝင်ထားတယ် • "join" နဲ့ ဝင်ပါ`;
  } else if (scene === 'evo') {
    const ev = state?.evo;
    const top = (ev?.monsters || []).slice().sort((a, b) => (b.stage - a.stage) || (b.xp - a.xp))[0];
    line = ev?.phase === 'finished' && ev?.winner ? `🏆 ${(ev.monsters || []).find((m) => m.uid === ev.winner)?.nickname || 'တစ်ယောက်'} ရဲ့ မွန်းစတား နိုင်သွားပါပြီ!`
      : top ? `👾 မွန်းစတား ${ev?.monsters?.length ?? 0} ကောင် • ဦးဆောင် — ${top.nickname} (${EVO_STAGE_NAMES[top.stage]} • ${top.xp} XP)`
      : `မွန်းစတား • Comment/Like/Gift နဲ့ ကိုယ့် monster ကို ကြီးထွားစေပါ`;
  } else if (scene === 'stick') {
    const st = state?.stick;
    const champ = st?.champion?.nickname || '—';
    const chall = st?.challenger?.nickname || '—';
    line = st?.phase === 'fighting'
      ? `🥊 ${champ} ${st?.champion?.hp ?? 100}  :  ${st?.challenger?.hp ?? 100} ${chall}${st?.champion?.streak ? ` • 👑 ${st.champion.streak} ပွဲဆက်` : ''}`
      : st?.phase === 'finished' && st?.winner ? `🏆 ${st.winner.nickname} နိုင်သွားပါပြီ!${st?.champion?.streak ? ` • 👑 ${st.champion.streak} ပွဲဆက်` : ''}`
      : `တုတ်ဒိုင်း • Champion ${champ} vs ${chall}`;
  } else if (scene === 'battle') {
    const bt = state?.battle;
    const aAlive = (bt?.teamA || []).filter((f) => !f.dead).length;
    const bAlive = (bt?.teamB || []).filter((f) => !f.dead).length;
    line = bt?.phase === 'finished' && bt?.winner ? `🏆 အသင်း ${bt.winner === 'a' ? 'A 🔴' : 'B 🔵'} နိုင်သွားပါပြီ! (${bt?.kills?.a ?? 0}–${bt?.kills?.b ?? 0})`
      : bt?.phase === 'brawl' ? `💥 အသင်း A 🔴 ${bt?.kills?.a ?? 0}  :  ${bt?.kills?.b ?? 0} အသင်း B 🔵 • ကျန် ${aAlive}–${bAlive}`
      : `တိုက်ပွဲကွင်း • A 🔴 ${bt?.teamA?.length ?? 0} ယောက် vs B 🔵 ${bt?.teamB?.length ?? 0} ယောက် • "1" / "2" နဲ့ ဝင်ပါ`;
  } else if (scene === 'horse') {
    const hs = state?.horse;
    const lanes = hs?.lanes || [];
    const leader = lanes.slice().sort((a, b) => b.pos - a.pos)[0];
    line = hs?.phase === 'finished' && hs?.winner !== null && hs?.winner !== undefined ? `🏆 ${lanes[hs.winner]?.flag || ''} ${lanes[hs.winner]?.name || ''} မြင်း နိုင်သွားပါပြီ!`
      : hs?.phase === 'countdown' ? '🏇 မြင်းပြိုင်ပွဲ — 1–5 နဲ့ မြင်း ရွေးပါ! ၁၀ စက္ကန့်အကြာ စပြေးမယ်!'
      : hs?.phase === 'racing' ? `🏇 မြင်းပြိုင်ပွဲ • ဦးဆောင် — ${leader?.flag || ''} ${leader?.name || '—'} (${Math.floor(leader?.pos || 0)}%)`
      : '🏇 မြင်းပြိုင်ပွဲ • 1–5 နဲ့ မြင်း ရွေးပါ • Gift = ကိုယ့်မြင်း ပြေး';
  } else if (scene === 'tower') {
    const tw = state?.tower;
    line = tw?.phase === 'finished' && tw?.winner ? `🏆 ${tw.names?.[tw.winner] || ''} နိုင်သွားပါပြီ!`
      : tw?.phase === 'fighting' ? `🗼 ${tw.names?.a || 'A'} ${Math.round(tw?.pos ?? 50)}  :  ${100 - Math.round(tw?.pos ?? 50)} ${tw.names?.b || 'B'}`
      : `မျှော်စင်တိုက်ပွဲ • ${tw?.names?.a || 'A'} vs ${tw?.names?.b || 'B'} • "1" / "2" နဲ့ တွန်းပါ`;
  } else if (scene === 'football') {
    const fb = state?.football;
    line = fb?.phase === 'finished' && fb?.winner ? `🏆 အသင်း ${fb.winner === 'a' ? 'A' : 'B'} နိုင်သွားပါပြီ! (${fb?.goals?.a ?? 0}–${fb?.goals?.b ?? 0})`
      : fb?.phase === 'playing' || fb?.phase === 'goal' ? `⚽ အသင်း A ${fb?.goals?.a ?? 0}  :  ${fb?.goals?.b ?? 0} အသင်း B • ၃ ဂိုး အရင် သွင်းသူ နိုင်`
      : 'ဘောလုံးတွန်းပွဲ • "1" အပေါ် / "2" အောက် တွန်းပါ • ၃ ဂိုး အရင် သွင်းသူ နိုင်';
  } else if (scene === 'snake') {
    const sn = state?.snake;
    line = sn?.phase === 'finished' ? `🐍 မြွေ ပွဲပြီးပါပြီ! ပန်းသီး ${sn?.score ?? 0} လုံး စားခဲ့တယ်`
      : sn?.phase === 'playing' ? `🐍 မြွေ • ပန်းသီး ${sn?.score ?? 0} လုံး • "apple" = ပန်းသီး၊ "bomb" = ဗုံး`
      : '🐍 မြွေ • "apple" နဲ့ ပန်းသီး ပေး၊ "bomb" နဲ့ ဗုံး ချ';
  } else if (scene === 'math') {
    const mt = state?.math;
    const top = Object.values(mt?.scores || {}).sort((a, b) => b.points - a.points)[0];
    line = mt?.phase === 'finished' && mt?.winner ? `🏆 ${mt.scores?.[mt.winner]?.nickname || 'တစ်ယောက်'} သင်္ချာပြိုင်ပွဲ နိုင်သွားပါပြီ!`
      : mt?.phase === 'answering' ? `🧮 သင်္ချာ မေးခွန်း ${(mt?.qIndex ?? 0) + 1}/10 • ဦးဆောင် — ${top?.nickname || '—'} (${top?.points ?? 0})`
      : 'သင်္ချာပြိုင်ပွဲ • A / B / C / D နဲ့ ဖြေပါ • ၁၀ မေးခွန်း';
  } else if (scene === 'stairs') {
    const st = state?.stairs;
    const top = Object.values(st?.ups || {}).sort((a, b) => b.ups - a.ups)[0];
    line = st?.phase === 'finished' && st?.winner ? `🏆 ${st.ups?.[st.winner]?.nickname || 'တစ်ယောက်'} လှေကား ၁၀၀၀ တက်နိုင်သွားပါပြီ!`
      : st?.phase === 'climbing' ? `🪜 လှေကားတက် ${st?.height ?? 0}/1000 • ဦးဆောင် ကူသူ — ${top?.nickname || '—'} (${top?.ups ?? 0})`
      : 'လှေကားတက် ၁၀၀၀ • "up" = တက်၊ "down" = ဆင်း • Like/Gift = တက်ကူပါ';
  } else if (scene === 'tightrope') {
    const tr = state?.tightrope;
    line = tr?.phase === 'finished' ? (tr?.crossed ? `🏆 ကြိုးတန်း ဖြတ်နိုင်သွားပါပြီ!` : `🪢 ကြိုးတန်းက ပြုတ်ကျသွားပါပြီ — ${tr?.progress ?? 0}% ရောက်ခဲ့တယ်`)
      : tr?.phase === 'walking' ? `🪢 ကြိုးတန်းလမ်းလျှောက် • ${tr?.progress ?? 0}% ဖြတ်ပြီးပြီ • "ဘယ်"/"ညာ" နဲ့ ထိန်းပါ`
      : 'ကြိုးတန်းလမ်းလျှောက် • "ဘယ်"/"ညာ" နဲ့ ထိန်းပါ • Like/Gift = တည်ငြိမ်အောင် ကူပါ';
  } else if (scene === 'tank') {
    const tk = state?.tank;
    const alive = (tk?.tanks || []).filter((t) => t.hp > 0).length;
    const top = (tk?.top5 || [])[0];
    line = tk?.phase === 'finished' && tk?.winner ? `🏆 ${(tk.tanks || []).find((t) => t.uid === tk.winner)?.nickname || 'တစ်ယောက်'} တင့်ကားတိုက်ပွဲ နိုင်သွားပါပြီ!`
      : tk?.phase === 'fighting' ? `🛡️ တင့်ကားတိုက်ပွဲ • ${alive} စီး ကျန်တယ် • ဦးဆောင် — ${top?.nickname || '—'} (${top?.kills ?? 0} ကောင်)`
      : `တင့်ကားတိုက်ပွဲ • ${tk?.tanks?.length ?? 0} စီး ဝင်ထားတယ် • "join" နဲ့ ဝင်ပါ`;
  } else if (scene === 'boss') {
    const bs = state?.boss;
    const top = (bs?.top5 || [])[0];
    line = bs?.phase === 'finished' ? (bs?.hp > 0 ? `😈 ဘီလူးမင်း Lv.${bs?.level ?? 1} နိုင်သွားပါပြီ! 👑 MVP — ${top?.nickname || '—'}` : `💥 ဘီလူးမင်း Lv.${bs?.level ?? 1} ကျသွားပြီ! 👑 MVP — ${top?.nickname || '—'}`)
      : bs?.phase === 'celebrating' ? `💥 ဘီလူးမင်း Lv.${bs?.level ?? 1} ကျသွားပြီ! 👑 MVP — ${top?.nickname || '—'}`
      : bs?.phase === 'fighting' ? `⚔️ ဘီလူးမင်း Lv.${bs?.level ?? 1} • ❤️ ${bs?.hp ?? 0}/${bs?.maxHp ?? 0} • ဦးဆောင် — ${top?.nickname || '—'} (🔥 ${top?.dmg ?? 0})`
      : 'ဘီလူးတိုက်ပွဲ • "တိုက်" လို့ ရေးပြီး ဖျားပါ • Like/Gift = ထိခိုက်ပါ';
  } else if (scene === 'blob') {
    const bl = state?.blob;
    const alive = (bl?.blobs || []).filter((b) => b.hp > 0).length;
    line = bl?.phase === 'finished' && bl?.winner ? `🏆 ${(bl.blobs || []).find((b) => b.uid === bl.winner)?.nickname || 'တစ်ယောက်'} ဘလော့ဗ်တိုက်ပွဲ နိုင်သွားပါပြီ!`
      : bl?.phase === 'brawl' ? `🫧 ဘလော့ဗ်တိုက်ပွဲ • ${alive} ကောင် ကျန်တယ် • "hit" = တိုက်၊ Gift = လှည့်တိုက်`
      : `ဘလော့ဗ်တိုက်ပွဲ • ${bl?.blobs?.length ?? 0} ကောင် ဝင်ထားတယ် • "join" နဲ့ ဝင်ပါ`;
  } else if (scene === 'pimple') {
    const pm = state?.pimple;
    const top = Object.values(pm?.pops || {}).sort((a, b) => b.pops - a.pops)[0];
    line = pm?.phase === 'finished' && pm?.winner ? `🏆 ${pm.pops?.[pm.winner]?.nickname || 'တစ်ယောက်'} ဝက်ခြံ ${top?.pops ?? 0} လုံး ဖောက်နိုင်သွားပါပြီ!`
      : pm?.phase === 'popping' ? `🫧 ဝက်ခြံ ${(pm?.pimples || []).length} လုံး • ဦးဆောင် — ${top?.nickname || '—'} (${top?.pops ?? 0} လုံး ဖောက်ပြီ)`
      : 'ဝက်ခြံဖောက်ပွဲ • Gift = ဝက်ခြံ ပေါက်၊ "pop" = ဖောက်';
  } else if (scene === 'flight') {
    const fl = state?.flight;
    line = fl?.phase === 'finalcall' ? `📣 FINAL CALL — ${fl.flightNo || ''} ${fl.dest || ''} သို့ · Gate ${fl.gate || ''}`
      : fl?.phase === 'departed' ? `✈️ လေယာဉ် ${fl.flightNo || ''} ထွက်သွားပါပြီ!`
      : `✈️ ${fl?.destMy || 'ဘာလီ'} (${fl?.flightNo || 'SL 921'}) • ${(fl?.boarded || []).length}/50 ယောက် • "me" နဲ့ တန်းစီပါ`;
  } else if (scene === 'gamelist') {
    const v = state?.gamelist?.votes || {};
    const top = Object.entries(v).sort((a, b) => b[1] - a[1])[0];
    line = top && top[1] > 0 ? `ဘယ်ဂိမ်းဆော့မလဲ? 1–27 မဲ ပေးပါ • ဦးဆောင် — ${GAMELIST_MENU.find((g) => g.key === top[0])?.name || top[0]} (${top[1]} မဲ)` : 'ဘယ်ဂိမ်းဆော့မလဲ? 1–27 မဲ ပေးပါ';
  }
  else if (scene === 'debate') {
    const db = state?.debate;
    line = db?.winner
      ? `🏆 ${debateName(db.winner === 'a' ? db.sideA : db.sideB)} နိုင်ပါပြီ!`
      : `${debateName(db?.sideA)}  ${db?.votes?.a ?? 0} မဲ  :  ${db?.votes?.b ?? 0} မဲ  ${debateName(db?.sideB)}`;
  }
  else if (scene === 'yama') {
    const ym = state?.yama;
    line = `☁️ နတ်ပြည် ${ym?.heavenScore ?? 0}  •  တန်းစီ ${ym?.queue?.length ?? 0}  •  ငရဲ ${ym?.hellScore ?? 0} 🔥`;
  }
  else if (scene === 'club') line = state?.music?.enabled ? `🎵 ${{ chill: 'Chill', dance: 'Dance', lofi: 'Lo-fi', custom: 'Custom' }[state.music.loop] || ''} ဖွင့်ထားပါတယ်` : '🔇 အသံပိတ်ထားပါတယ်';
  text(line + topTxt, 540, 191, 32, '#fff');
}

// =============================================================== DHAMMA HALL
// Interactive Myanmar temple (v23): the generated plate (temple-bg.jpg,
// 1152x2048) has a golden Shwedagon-style stupa centre-back (overlay
// y ~375-1078), a golden Buddha on the altar (overlay y ~938-1172, altar
// table ~1172-1312) and a red lotus carpet running down the middle
// (overlay y ~1312-1920). Devotees KNEEL on the carpet in 2 rows x 6
// cols (y 1420/1680) — VIPs on golden cushions in the front row, like
// the temple-rpc's 6 VIP kneeling cushions. The wooden fish (left) and
// big bell (right) sit at the top of the carpet and pulse when a like /
// follow lands. Prayer lanterns rise from the devotees toward the altar
// (never past y ~1230, so they never cover the Buddha); the latest
// fortune shows as a dark card over the stupa (y 760-850).
const TEMPLE_BG = '/assets/temple-bg.jpg';
const TEMPLE_FISH = { x: 150, y: 1340 };
const TEMPLE_BELL = { x: 930, y: 1340 };
const LONGYI_COLORS = ['#7f1d1d', '#78350f', '#1e3a8a', '#14532d', '#581c87', '#831843'];
function drawMyanmarDevotee(x, y, person, opts = {}) {
  const vip = isVip(person);
  const hash = [...(person.uid || person.nickname || 'x')].reduce((a, c) => a + c.charCodeAt(0), 0);
  const isFemale = hash % 2 === 1;
  const longyi = vip ? '#b45309' : LONGYI_COLORS[hash % LONGYI_COLORS.length];
  const kneel = !!opts.kneel;
  const stride = opts.walk ? Math.sin(opts.phase || 0) : 0;
  const bob = opts.walk ? Math.abs(stride) * -5 : Math.sin(Date.now() * 0.0025 + hash) * 1.5;

  ctx.save();
  ctx.translate(x, y + bob);

  if (kneel) {
    // Back-facing kneeling Myanmar devotee facing the Buddha
    // Folded legs / longyi base
    ctx.fillStyle = longyi;
    rr(0 - 26, 28, 52, 26, 12); ctx.fill();
    // Subtle soles/feet tucked behind
    ctx.fillStyle = '#d6a374';
    ctx.beginPath(); ctx.ellipse(-11, 52, 7, 4, 0.2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(11, 52, 7, 4, -0.2, 0, Math.PI * 2); ctx.fill();
    // White Myanmar traditional top (torso + shoulders)
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(-22, 32); ctx.lineTo(-20, 4); ctx.quadraticCurveTo(0, -2, 20, 4); ctx.lineTo(22, 32); ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(15,23,42,0.22)'; ctx.lineWidth = 1.5; ctx.stroke();
    // Elbows/arms raised forward in prayer (လက်အုပ်ချီ)
    ctx.strokeStyle = '#f1f5f9'; ctx.lineWidth = 8; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-19, 8); ctx.lineTo(-24, 22); ctx.lineTo(-14, 16); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(19, 8); ctx.lineTo(24, 22); ctx.lineTo(14, 16); ctx.stroke();
    // VIP golden sash
    if (vip) {
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(-14, 2); ctx.lineTo(14, 30); ctx.stroke();
    }
    // Neck + back of head + dark hair
    ctx.fillStyle = '#e2b184';
    ctx.fillRect(-5, -8, 10, 10);
    ctx.fillStyle = '#1c1917';
    ctx.beginPath(); ctx.arc(0, -18, 15, 0, Math.PI * 2); ctx.fill();
    if (isFemale) {
      // Traditional Myanmar hair bun (ဆံထုံး) + flower
      ctx.beginPath(); ctx.arc(0, -31, 7, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fde68a'; ctx.beginPath(); ctx.arc(5, -30, 3, 0, Math.PI * 2); ctx.fill();
    }
    // Avatar badge next to name tag so the back-facing human silhouette stays clean
    if (vip) drawCrown(0, -44, 11);
    ctx.restore();
    drawAvatarHead(x - 42, y + 72, 11, person, vip);
    text(trunc(person.nickname || '?', 8), x + 10, y + 74, 19, vip ? '#fde68a' : '#fff');
    return;
  }

  // Walking back-facing human figure
  // Legs in longyi/htamein + stepping feet
  ctx.fillStyle = '#d6a374';
  ctx.beginPath(); ctx.ellipse(-9, 58 + stride * 7, 6, 4, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(9, 58 - stride * 7, 6, 4, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = longyi;
  rr(-19, 18, 38, 38, 8); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.22)'; ctx.lineWidth = 1.5; ctx.stroke();
  // Swinging arms
  ctx.strokeStyle = '#f1f5f9'; ctx.lineWidth = 7; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-19, -8); ctx.lineTo(-24, 16 + stride * 10); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(19, -8); ctx.lineTo(24, 16 - stride * 10); ctx.stroke();
  // White Myanmar shirt
  ctx.fillStyle = '#f8fafc';
  rr(-20, -14, 40, 34, 10); ctx.fill();
  if (vip) {
    ctx.strokeStyle = '#facc15'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(-13, -12); ctx.lineTo(13, 18); ctx.stroke();
  }
  // Neck + back of head + hair
  ctx.fillStyle = '#e2b184';
  ctx.fillRect(-5, -22, 10, 10);
  ctx.fillStyle = '#1c1917';
  ctx.beginPath(); ctx.arc(0, -32, 15, 0, Math.PI * 2); ctx.fill();
  if (isFemale) {
    ctx.beginPath(); ctx.arc(0, -45, 7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fde68a'; ctx.beginPath(); ctx.arc(5, -44, 3, 0, Math.PI * 2); ctx.fill();
  }
  if (vip) drawCrown(0, -56, 11);
  ctx.restore();
  drawAvatarHead(x - 42, y + 74, 11, person, vip);
  text(trunc(person.nickname || '?', 8), x + 10, y + 76, 19, vip ? '#fde68a' : '#fff');
}
function drawHall() {
  const aud = state?.audience?.list || [];
  const tp = state?.temple || { merit: [], lanterns: [], fortunes: [], lastFishAt: 0, lastBellAt: 0 };
  const bg = logoImg(TEMPLE_BG);
  if (bg) ctx.drawImage(bg, 0, 0, W, H);
  else { ctx.fillStyle = '#2a1508'; ctx.fillRect(0, 240, W, H - 240); }
  const now = Date.now();
  // Wooden fish (left) — pulses gold for 800ms after a like lands.
  const fishPulse = now - (tp.lastFishAt || 0) < 800 ? 1 - (now - tp.lastFishAt) / 800 : 0;
  ctx.save();
  if (fishPulse > 0) { ctx.fillStyle = `rgba(250,204,21,${0.35 * fishPulse})`; ctx.beginPath(); ctx.arc(TEMPLE_FISH.x, TEMPLE_FISH.y, 56 + (1 - fishPulse) * 14, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = '#8b5a2b';
  ctx.beginPath(); ctx.ellipse(TEMPLE_FISH.x, TEMPLE_FISH.y, 34, 20, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.moveTo(TEMPLE_FISH.x + 30, TEMPLE_FISH.y); ctx.lineTo(TEMPLE_FISH.x + 48, TEMPLE_FISH.y - 14); ctx.lineTo(TEMPLE_FISH.x + 48, TEMPLE_FISH.y + 14); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#facc15'; ctx.beginPath(); ctx.arc(TEMPLE_FISH.x - 18, TEMPLE_FISH.y - 4, 4, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  text('🪵', TEMPLE_FISH.x, TEMPLE_FISH.y - 50, 26, '#fde68a');
  // Big bell (right) — swings for 800ms after a follow/share lands.
  const bellSwing = now - (tp.lastBellAt || 0) < 800 ? Math.sin((now - tp.lastBellAt) / 800 * Math.PI * 2) * 0.2 : 0;
  ctx.save();
  ctx.translate(TEMPLE_BELL.x, TEMPLE_BELL.y - 34); ctx.rotate(bellSwing);
  ctx.fillStyle = '#b45309';
  ctx.beginPath(); ctx.moveTo(-30, 0); ctx.lineTo(30, 0); ctx.lineTo(38, 44); ctx.quadraticCurveTo(0, 56, -38, 44); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#f59e0b'; ctx.beginPath(); ctx.arc(0, -6, 8, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  text('🔔', TEMPLE_BELL.x, TEMPLE_BELL.y - 50, 26, '#fde68a');
  // Latest fortune — dark card over the stupa, above the Buddha, 6s.
  const fort = (tp.fortunes || [])[0];
  if (fort && now - fort.bornAt < 6000) {
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(240, 760, 600, 90, 20); ctx.fill();
    fitText(`🔮 ${trunc(fort.nickname, 10)} ရဲ့ ဗေဒင် — ${fort.result}`, 540, 806, 30, '#fde68a', 560);
  }
  // Devotees kneeling on cushions flanking the center carpet aisle (center stays clear for walking in):
  // Front VIP row + 2 regular rows (left & right columns), 12 cushions total.
  const vipSlots = [
    { x: 145, y: 1385 }, { x: 300, y: 1385 },
    { x: 780, y: 1385 }, { x: 935, y: 1385 },
  ];
  const regSlots = [
    { x: 125, y: 1530 }, { x: 295, y: 1530 },
    { x: 785, y: 1530 }, { x: 955, y: 1530 },
    { x: 105, y: 1685 }, { x: 285, y: 1685 },
    { x: 795, y: 1685 }, { x: 975, y: 1685 },
  ];
  reconcileSeats(aud, vipSlots, regSlots);
  const WALK_MS = 2200;
  for (const [uid, s] of seats) {
    const person = aud.find((a) => a.uid === uid);
    if (!person) continue;
    const age = now - s.t0;
    const cx = s.slot.x, cy = s.slot.y;
    // Cushion stays on the floor at the target seat
    ctx.save();
    ctx.globalAlpha = s.leaving ? Math.max(0, 1 - (now - s.leaving) / 900) : 1;
    if (s.slot.vip) {
      ctx.fillStyle = '#facc15'; ctx.beginPath(); ctx.ellipse(cx, cy + 62, 52, 12, 0, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.10)'; ctx.beginPath(); ctx.ellipse(cx, cy + 62, 46, 10, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();

    ctx.save();
    if (s.leaving) ctx.globalAlpha = Math.max(0, 1 - (now - s.leaving) / 900);
    if (age < WALK_MS && !s.leaving) {
      // Walk forward up the center red carpet, then turn to the empty cushion
      const p = Math.max(0, Math.min(1, age / WALK_MS));
      let wx, wy;
      if (p < 0.65) {
        const t1 = p / 0.65;
        const ease = 1 - Math.pow(1 - t1, 2);
        wx = 540;
        wy = 1880 + (cy + 20 - 1880) * ease;
      } else {
        const t2 = (p - 0.65) / 0.35;
        const ease = t2 * (2 - t2);
        wx = 540 + (cx - 540) * ease;
        wy = (cy + 20) + (cy - (cy + 20)) * ease;
      }
      ctx.globalAlpha = Math.min(1, age / 250);
      drawMyanmarDevotee(wx, wy, person, { walk: true, phase: age * 0.018 });
    } else {
      const settle = age < WALK_MS + 250 ? Math.sin(((age - WALK_MS) / 250) * Math.PI) * 5 : 0;
      drawMyanmarDevotee(cx, cy + settle, person, { kneel: true });
    }
    ctx.restore();
  }
  // Prayer lanterns — rise from the devotees toward the altar and fade
  // (15s life, never past y ~1230 so the Buddha stays uncovered). The
  // column is stable per viewer (uid hash) and sits BETWEEN the devotee
  // columns (180/360/540/720/900 vs devotees at 90/270/450/630/810/990),
  // so a lantern never covers a devotee's head or name.
  (tp.lanterns || []).forEach((l) => {
    const age = (now - l.bornAt) / 1000;
    if (age > 15) return;
    const col = [...(l.uid || '')].reduce((a, c) => a + c.charCodeAt(0), 0) % 5;
    const lx = 180 + col * 180;
    const ly = 1650 - age * 28;
    const alpha = age > 12 ? (15 - age) / 3 : 1;
    ctx.save(); ctx.globalAlpha = alpha;
    const glow = ctx.createRadialGradient(lx, ly, 4, lx, ly, 70);
    glow.addColorStop(0, 'rgba(251,191,36,0.5)'); glow.addColorStop(1, 'rgba(251,191,36,0)');
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(lx, ly, 70, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f59e0b'; rr(lx - 26, ly - 34, 52, 68, 14); ctx.fill();
    ctx.strokeStyle = '#b45309'; ctx.lineWidth = 3; rr(lx - 26, ly - 34, 52, 68, 14); ctx.stroke();
    ctx.fillStyle = '#fef3c7'; ctx.beginPath(); ctx.arc(lx, ly, 10, 0, Math.PI * 2); ctx.fill();
    text(trunc(l.nickname, 8), lx, ly + 56, 20, '#fde68a');
    fitText(l.wish, lx, ly + 82, 18, '#fff', 200);
    ctx.restore();
  });
  // Merit board (top 3) + how-to — same bottom pattern as the other scenes.
  const top3 = (tp.merit || []).slice(0, 3);
  if (top3.length) fitText(`🏆 ကုသိုလ် — ${top3.map((m, i) => `${i + 1}. ${trunc(m.nickname, 8)} (${m.points})`).join('  •  ')}`, 540, 1842, 32, '#fde68a', 1032);
  else text('တရားပွဲ — Like = 🪵 ကုသိုလ် +1, Follow/Share = 🔔 +10', 540, 1842, 32, '#fde68a');
  text('"ဆုတောင်း" = မီးပုံး • "ဗေဒင်" = ဗေဒင် • Gift = ကုသိုလ် +5', 540, 1888, 28, '#fff');
}

// ===================================================================== BAR
function drawBar() {
  const aud = state?.audience?.list || [];
  const g = ctx.createLinearGradient(0, 240, 0, H);
  g.addColorStop(0, '#2e1a08'); g.addColorStop(1, '#100803');
  ctx.fillStyle = g; ctx.fillRect(0, 240, W, H - 240);
  text('🍹 ဘား', 540, 282, 44, '#fcd34d');
  // shelves with bottles
  const bottleColors = ['#b45309', '#15803d', '#b91c1c', '#a16207', '#0e7490', '#9d174d'];
  for (const sy of [330, 470]) {
    ctx.fillStyle = '#5b3418'; ctx.fillRect(80, sy, 920, 16);
    for (let i = 0; i < 12; i++) {
      const bx = 110 + i * 76;
      ctx.fillStyle = bottleColors[(i + (sy === 330 ? 0 : 3)) % bottleColors.length];
      rr(bx, sy - 58, 26, 58, 8); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(bx + 5, sy - 50, 5, 40);
    }
  }
  // pendant lamps
  for (const lx of [280, 540, 800]) {
    ctx.strokeStyle = 'rgba(252,211,77,0.7)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(lx, 240); ctx.lineTo(lx, 600); ctx.stroke();
    const lg = ctx.createRadialGradient(lx, 630, 6, lx, 630, 110);
    lg.addColorStop(0, 'rgba(252,211,77,0.5)'); lg.addColorStop(1, 'rgba(252,211,77,0)');
    ctx.fillStyle = lg; ctx.beginPath(); ctx.arc(lx, 630, 110, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath(); ctx.moveTo(lx - 26, 630); ctx.lineTo(lx + 26, 630); ctx.lineTo(lx + 14, 600); ctx.lineTo(lx - 14, 600); ctx.closePath(); ctx.fill();
  }
  // counter stools + patrons (drawn behind the counter)
  const counterXs = [140, 235, 330, 425, 520, 615, 710, 805, 900, 985];
  const vipTable = { x: 830, y: 1420, r: 120 };
  const vipSlots = [0, 1, 2, 3].map((i) => {
    const a = (Math.PI / 4) + i * (Math.PI / 2);
    return { x: vipTable.x + Math.cos(a) * 150, y: vipTable.y + Math.sin(a) * 110 };
  });
  const regSlots = counterXs.map((x) => ({ x, y: 930 }));
  reconcileSeats(aud, vipSlots, regSlots);
  for (const [uid, s] of seats) {
    const person = aud.find((a) => a.uid === uid);
    if (!person) continue;
    ctx.save();
    ctx.globalAlpha = s.leaving ? Math.max(0, 1 - (Date.now() - s.leaving) / 900) : seatScale(s);
    if (s.slot.vip) {
      // VIP at the round table (below the counter)
      drawPerson(s.slot.x, s.slot.y - 20, person);
      // drink on the table
      ctx.fillStyle = '#f59e0b'; ctx.fillRect(s.slot.x - 6, s.slot.y + 92, 12, 20);
    } else {
      // stool + patron behind the counter
      ctx.fillStyle = '#3f2a14'; ctx.beginPath(); ctx.arc(s.slot.x, 985, 26, 0, Math.PI * 2); ctx.fill();
      drawPerson(s.slot.x, s.slot.y - 30, person);
      // drink on the counter
      const dc = ['#f59e0b', '#84cc16', '#f472b6', '#38bdf8'][Math.abs(uid.length + uid.charCodeAt(0)) % 4];
      ctx.fillStyle = dc; ctx.fillRect(s.slot.x - 7, 1012, 14, 24);
      ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(s.slot.x + 4, 1012); ctx.lineTo(s.slot.x + 12, 996); ctx.stroke();
    }
    ctx.restore();
  }
  // counter front (covers patrons' lower bodies)
  ctx.fillStyle = '#6b4423'; rr(60, 1000, 960, 130, 24); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.14)'; ctx.fillRect(60, 1000, 960, 10);
  ctx.strokeStyle = '#facc15'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(80, 1012); ctx.lineTo(1000, 1012); ctx.stroke();
  // VIP round table
  ctx.fillStyle = '#3f2a14'; ctx.beginPath(); ctx.ellipse(vipTable.x, vipTable.y + 96, vipTable.r, 26, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#facc15'; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(vipTable.x, vipTable.y + 96, vipTable.r, 26, 0, 0, Math.PI * 2); ctx.stroke();
  text('👑 VIP', vipTable.x, vipTable.y + 150, 30, '#facc15');
  text(`ဘားမှာ ထိုင်နေသူ ${state?.audience?.total || 0} ယောက်`, 540, 1200, 40, '#fde68a');
  text('ဝင်လာရင် ဘားမှာ ထိုင်ပြီး စကားပြောနိုင်ပါတယ် 🍹', 540, 1256, 32, '#fff');
  text('အေးအေးဆေးဆေး နားထောင်ရင်း စကားပြောကြမယ်', 420, 1620, 30, 'rgba(255,255,255,0.7)');
}

// ==================================================================== CLUB
function drawClub() {
  const aud = state?.audience?.list || [];
  const now = Date.now();
  const bpm = Music.bpm();
  const beat = (now % (60000 / bpm)) / (60000 / bpm); // 0..1 within a beat
  const pulse = 0.5 + 0.5 * Math.sin(beat * Math.PI);
  // dark club background
  const g = ctx.createLinearGradient(0, 240, 0, H);
  g.addColorStop(0, '#12081f'); g.addColorStop(0.6, '#0a0a12'); g.addColorStop(1, '#05050a');
  ctx.fillStyle = g; ctx.fillRect(0, 240, W, H - 240);
  // rotating light beams
  const beamColors = ['255,0,128', '0,229,255', '250,204,21', '168,85,247'];
  for (let i = 0; i < 4; i++) {
    const bx = i % 2 === 0 ? 120 : 960;
    const ang = Math.sin(now * 0.0004 + i * 1.7) * 0.7 + (i % 2 === 0 ? 0.5 : -0.5);
    ctx.save();
    ctx.translate(bx, 250); ctx.rotate(ang);
    const bg = ctx.createLinearGradient(0, 0, 0, 1300);
    bg.addColorStop(0, `rgba(${beamColors[i]},${0.22 + pulse * 0.12})`);
    bg.addColorStop(1, `rgba(${beamColors[i]},0)`);
    ctx.fillStyle = bg;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-90, 1300); ctx.lineTo(90, 1300); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  // disco ball
  const dx = 540, dy = 360;
  const dg = ctx.createRadialGradient(dx - 20, dy - 25, 6, dx, dy, 95);
  dg.addColorStop(0, 'rgba(255,255,255,0.85)'); dg.addColorStop(1, 'rgba(255,255,255,0.08)');
  ctx.fillStyle = dg; ctx.beginPath(); ctx.arc(dx, dy, 78, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 1.5;
  for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.arc(dx, dy, 78, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); ctx.moveTo(dx + i * 30, dy - 78); ctx.lineTo(dx + i * 30, dy + 78); ctx.stroke(); }
  ctx.fillStyle = '#e2e8f0';
  for (let i = 0; i < 10; i++) {
    const a = now * 0.001 + i * 0.7;
    ctx.globalAlpha = 0.4 + 0.4 * Math.sin(now * 0.004 + i);
    ctx.fillRect(dx + Math.cos(a) * 110, dy + 60 + Math.sin(a * 1.3) * 40, 4, 4);
  }
  ctx.globalAlpha = 1;
  // DJ booth
  ctx.fillStyle = '#1e1b2e'; rr(330, 560, 420, 150, 22); ctx.fill();
  ctx.strokeStyle = '#a855f7'; ctx.lineWidth = 3; rr(330, 560, 420, 150, 22); ctx.stroke();
  // DJ figure with headphones
  ctx.fillStyle = '#f472b6'; rr(505, 500, 70, 60, 18); ctx.fill(); // body
  ctx.fillStyle = '#e8b98a'; ctx.beginPath(); ctx.arc(540, 490, 26, 0, Math.PI * 2); ctx.fill(); // head
  ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.arc(540, 488, 32, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke();
  ctx.fillStyle = '#e2e8f0'; ctx.beginPath(); ctx.arc(512, 492, 9, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(568, 492, 9, 0, Math.PI * 2); ctx.fill();
  // turntables
  ctx.fillStyle = '#0f172a'; ctx.beginPath(); ctx.arc(400, 640, 34, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(680, 640, 34, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 3;
  const rot = now * 0.004;
  for (const tx of [400, 680]) { ctx.beginPath(); ctx.moveTo(tx, 640); ctx.lineTo(tx + Math.cos(rot) * 30, 640 + Math.sin(rot) * 30); ctx.stroke(); }
  text('🎧 DJ', 540, 690, 30, '#e9d5ff');
  // dance floor tiles (beat pulse)
  const tile = 135, floorY = 760, floorH = 740;
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 8; c++) {
      const on = (r + c) % 2 === 0;
      const glow = on ? 0.10 + pulse * 0.10 : 0.04 + pulse * 0.05;
      ctx.fillStyle = on ? `rgba(168,85,247,${glow})` : `rgba(56,189,248,${glow})`;
      ctx.fillRect(24 + c * tile, floorY + r * (floorH / 5), tile - 4, floorH / 5 - 4);
    }
  }
  // dancers: 16 floor slots + 4 VIP table slots near the booth
  const floorSlots = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) floorSlots.push({ x: 190 + c * 220, y: 880 + r * 165 });
  const vipTable = { x: 880, y: 640 };
  const vipSlots = [0, 1, 2, 3].map((i) => {
    const a = (Math.PI / 4) + i * (Math.PI / 2);
    return { x: vipTable.x + Math.cos(a) * 120, y: vipTable.y + Math.sin(a) * 80 };
  });
  reconcileSeats(aud, vipSlots, floorSlots);
  for (const [uid, s] of seats) {
    const person = aud.find((a) => a.uid === uid);
    if (!person) continue;
    ctx.save();
    ctx.globalAlpha = s.leaving ? Math.max(0, 1 - (Date.now() - s.leaving) / 900) : seatScale(s);
    drawPerson(s.slot.x, s.slot.y, person, { dance: true, phase: (s.slot.x + s.slot.y) * 0.05 });
    ctx.restore();
  }
  // VIP table near the booth
  ctx.fillStyle = '#2a1a3a'; ctx.beginPath(); ctx.ellipse(vipTable.x, vipTable.y + 90, 110, 22, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#facc15'; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(vipTable.x, vipTable.y + 90, 110, 22, 0, 0, Math.PI * 2); ctx.stroke();
  text('👑 VIP', vipTable.x, vipTable.y + 132, 28, '#facc15');
  text(`ကခုန်နေသူ ${state?.audience?.total || 0} ယောက်`, 540, 1560, 40, '#fde68a');
}

// -------------------------------------------------------------- tug of war
function drawTug() {
  const tug = state?.tug || { pos: 0, team1: [], team2: [], score: { t1: 0, t2: 0 }, winner: null };
  const t1 = teamOf('t1'), t2 = teamOf('t2');
  ropeDisplay += ((tug.pos || 0) - ropeDisplay) * 0.08;
  const cy = 780;
  ctx.fillStyle = hexA(t1.color, 0.30); rr(24, 260, 508, 1160, 32); ctx.fill();
  ctx.fillStyle = hexA(t2.color, 0.30); rr(548, 260, 508, 1160, 32); ctx.fill();
  drawTeamLogo(278, 296, 34, t1);
  drawTeamLogo(802, 296, 34, t2);
  fitText(t1.name, 278, 352, 48, t1.light, 470);
  fitText(t2.name, 802, 352, 48, t2.light, 470);
  text(`👥 ${tug.team1.length} ယောက်`, 278, 410, 38, '#fff');
  text(`👥 ${tug.team2.length} ယောက်`, 802, 410, 38, '#fff');
  drawChips(tug.team1, 60, 460, t1.color);
  drawChips(tug.team2, 584, 460, t2.color);
  ctx.strokeStyle = '#d9a05b'; ctx.lineWidth = 14; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(90, cy); ctx.lineTo(990, cy); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2;
  for (let x = 140; x <= 940; x += 80) { ctx.beginPath(); ctx.moveTo(x, cy - 8); ctx.lineTo(x, cy + 8); ctx.stroke(); }
  const fx = 540 + ropeDisplay * 4;
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.moveTo(fx, cy - 90); ctx.lineTo(fx, cy + 10); ctx.stroke();
  ctx.fillStyle = '#facc15';
  ctx.beginPath(); ctx.moveTo(fx, cy - 90); ctx.lineTo(fx + 64, cy - 62); ctx.lineTo(fx, cy - 34); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.fillRect(538, cy - 130, 4, 60);
  text('▲ အလယ်', 540, cy - 160, 30, '#e2e8f0');
  if (tug.winner) {
    ctx.fillStyle = 'rgba(2,6,23,0.8)'; rr(90, 960, 900, 150, 30); ctx.fill();
    fitText(tug.winner === 't1' ? `🏆 ${t1.name} နိုင်ပါပြီ!` : `🏆 ${t2.name} နိုင်ပါပြီ!`, 540, 1035, 56, '#facc15', 860);
  } else if (state?.round?.active) {
    const s = Math.ceil((timeRemaining() || 0) / 1000);
    text(`⏱ ${s} စက္ကန့် ကျန်ပါတယ်`, 540, 1000, 40, '#fff');
  } else {
    text(`Comment "1" = ${t1.short}   •   "2" = ${t2.short}`, 540, 1000, 38, '#fff');
    text('Like ပေးရင်လည်း ကြိုးဆွဲပေးပါတယ် ❤️', 540, 1060, 32, '#e2e8f0');
  }
  text('Gift ပေးရင် ကြိုးကို ပိုဆွဲပေးပါတယ် 🎁', 540, 1330, 32, '#fde68a');
}

// ------------------------------------------------------- pre-match hype (လေတိုက်)
// VS matchup screen before a tug round — fans pick a side with comment 1/2.
const HYPE_LINES = [
  (a, b) => `${a} နဲ့ ${b} — ဘယ်သူနိုင်မယ်ထင်လဲ?`,
  () => 'လေတိုက်ပြီး ကြိုးဆွဲဖို့ အသင့်ပြင်ထား! 💪',
  (a) => `${a} ပရိသတ်တွေ ဘယ်မှာလဲ? Comment 1 နဲ့ လာခဲ့!`,
  (a, b) => `${b} ပရိသတ်တွေ ဘယ်မှာလဲ? Comment 2 နဲ့ လာခဲ့!`,
  () => 'အနိုင်ရအသင်းကို ခန့်မှန်းကြည့်ပါ! 🔮',
  (a, b) => `ဒီည ${a} vs ${b} — ပွဲကြီးပွဲကောင်း!`,
];
function drawHype() {
  const t1 = teamOf('t1'), t2 = teamOf('t2');
  ctx.fillStyle = 'rgba(2,6,23,0.72)'; rr(24, 260, W - 48, 1180, 32); ctx.fill();
  drawTeamLogo(300, 480, 110, t1);
  drawTeamLogo(780, 480, 110, t2);
  fitText(t1.name, 300, 650, 52, t1.light, 430);
  fitText(t2.name, 780, 650, 52, t2.light, 430);
  text('VS', 540, 480, 84, '#facc15');
  text('ပွဲမစခင် လေတိုက်ကြမယ်!', 540, 760, 48, '#fff');
  const idx = Math.floor(Date.now() / 4000) % HYPE_LINES.length;
  const lines = wrapText(HYPE_LINES[idx](t1.name, t2.name), W - 160, 38);
  lines.forEach((ln, i) => text(ln, 540, 850 + i * 56, 38, '#fde68a'));
  text(`👥 ${t1.short}: ${(state?.tug?.team1 || []).length} ယောက်   •   👥 ${t2.short}: ${(state?.tug?.team2 || []).length} ယောက်`, 540, 1010, 34, '#fff');
  text(`Comment "1" = ${t1.short}   •   "2" = ${t2.short}`, 540, 1090, 36, '#fff');
  text('မကြာခင် ပွဲစပါမယ်!', 540, 1160, 32, '#e2e8f0');
}

// ------------------------------------------------------------------ debate
// Face-off stage: the generated background plate (debate-stage-bg.jpg,
// 1152x2048) drawn in two slices — the top slice (spotlights + TV screens
// + VS ring) and the desks slice — with the dead fog wall between them
// cropped out so the vote card fits below. Screen rects + desk positions
// were measured from the plate itself (see tools/debate-layout-proof).
// Player photos fill their screens (cover-crop); team crests sit on a
// white panel (contain). 4 judges sit at the desks, the active speaker
// talking like a news anchor (head bob + moving mouth, 3.4s rotation).
const DEBATE_BG = '/assets/debate-stage-bg.jpg';
const DEBATE_SCREENS = {
  a: { x: 6, y: 626, w: 351, h: 501 },
  b: { x: 711, y: 698, w: 364, h: 426 },
};
const DEBATE_JUDGE_X = [60, 400, 680, 1020];
function debateName(side) { return side?.name || '—'; }
function fmtMMSS(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
function fmtMins(m) { return fmtMMSS(Math.round((m || 60) * 60 * 1000)); }
// Cover-crop an image into a rect (photos); returns false if not loaded yet.
function drawCover(img, x, y, w, h) {
  if (!img) return false;
  const iw = img.naturalWidth || img.width || 0, ih = img.naturalHeight || img.height || 0;
  if (!iw || !ih) return false;
  const sc = Math.max(w / iw, h / ih);
  const sw = w / sc, sh = h / sc;
  ctx.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, x, y, w, h);
  return true;
}
// Contain-fit an image into a rect on a dark glass panel (team crests /
// SVGs). No white at all: the panel is dark translucent so it blends with
// the stage, and a soft glow lifts dark crests (e.g. Juventus black) off it.
function drawContainPanel(img, x, y, w, h) {
  ctx.fillStyle = 'rgba(6,10,22,0.62)';
  rr(x, y, w, h, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = 2; rr(x, y, w, h, 12); ctx.stroke();
  if (!img) return;
  const iw = img.naturalWidth || 300, ih = img.naturalHeight || 300;
  const pad = 26;
  const sc = Math.min((w - pad * 2) / iw, (h - pad * 2) / ih);
  const dw = iw * sc, dh = ih * sc;
  ctx.save();
  ctx.shadowColor = 'rgba(255,255,255,0.55)'; ctx.shadowBlur = 28;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  ctx.restore();
}
function drawDebateScreen(rect, side) {
  if (side?.kind === 'team') {
    const img = logoImg(side.logo);
    if (img) drawContainPanel(img, rect.x, rect.y, rect.w, rect.h);
    else { ctx.fillStyle = 'rgba(2,6,23,0.8)'; ctx.fillRect(rect.x, rect.y, rect.w, rect.h); text(side?.initials || '?', rect.x + rect.w / 2, rect.y + rect.h / 2, 90, '#fff'); }
  } else {
    const img = logoImg(side?.photo);
    if (!drawCover(img, rect.x, rect.y, rect.w, rect.h)) {
      ctx.fillStyle = 'rgba(2,6,23,0.8)'; ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      text(side?.initials || '?', rect.x + rect.w / 2, rect.y + rect.h / 2, 90, '#fff');
    }
  }
}
function drawDebateNameplate(cx, cy, side, color) {
  ctx.fillStyle = color;
  rr(cx - 110, cy - 24, 220, 48, 24); ctx.fill();
  fitText(side?.name || '—', cx, cy + 1, 34, '#fff', 200);
}
function drawJudges() {
  const speaker = Math.floor(Date.now() / 3400) % DEBATE_JUDGE_X.length;
  DEBATE_JUDGE_X.forEach((jx, i) => {
    const speaking = i === speaker;
    const bob = speaking ? Math.sin(Date.now() * 0.012) * 3 : 0;
    const hy = 1108 + bob; // head center y (desks start ~1168)
    // shoulders (suit) + shirt + tie — only the top shows above the desks
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.moveTo(jx - 36, 1178); ctx.lineTo(jx + 36, 1178);
    ctx.lineTo(jx + 26, 1126); ctx.lineTo(jx - 26, 1126);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f1f5f9';
    ctx.beginPath(); ctx.moveTo(jx - 10, 1128); ctx.lineTo(jx + 10, 1128); ctx.lineTo(jx, 1152); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#facc15'; ctx.fillRect(jx - 3, 1132, 6, 18);
    // head + hair
    ctx.fillStyle = '#e8b98a';
    ctx.beginPath(); ctx.arc(jx, hy, 21, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1e1917';
    ctx.beginPath(); ctx.arc(jx, hy, 21, Math.PI, Math.PI * 2); ctx.fill();
    if (speaking) {
      const mo = 2 + Math.abs(Math.sin(Date.now() * 0.012)) * 4;
      ctx.fillStyle = '#3c1410';
      ctx.beginPath(); ctx.ellipse(jx, hy + 10, 5, mo, 0, 0, Math.PI * 2); ctx.fill();
      ctx.shadowColor = '#facc15'; ctx.shadowBlur = 12;
      ctx.fillStyle = '#facc15';
      ctx.beginPath(); ctx.arc(jx + 26, hy + 16, 3, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
    }
  });
}
function drawDebateCard(db) {
  const votes = db.votes || { a: 0, b: 0 };
  const total = votes.a + votes.b;
  const fracA = total > 0 ? votes.a / total : 0.5;
  const aName = debateName(db.sideA), bName = debateName(db.sideB);
  ctx.fillStyle = 'rgba(2,6,23,0.86)'; rr(24, 1485, 1032, 415, 28); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.15)'; ctx.lineWidth = 2; rr(24, 1485, 1032, 415, 28); ctx.stroke();
  text(`${votes.a} မဲ — ${Math.round(fracA * 100)}%`, 60, 1535, 36, '#fca5a5', 'left');
  text(`${votes.b} မဲ — ${Math.round((1 - fracA) * 100)}%`, 1020, 1535, 36, '#93c5fd', 'right');
  ctx.fillStyle = 'rgba(255,255,255,0.12)'; rr(48, 1568, 984, 30, 15); ctx.fill();
  const aw = Math.max(0, Math.min(984, 984 * fracA));
  if (aw > 4) { ctx.fillStyle = '#ef4444'; rr(48, 1568, Math.max(30, aw), 30, 15); ctx.fill(); }
  if (984 - aw > 4) { ctx.fillStyle = '#3b82f6'; rr(48 + aw, 1568, Math.max(30, 984 - aw), 30, 15); ctx.fill(); }
  if (db.phase === 'finished') {
    const w = db.winner;
    const msg = w === 'a' ? `🏆 ${aName} နိုင်သွားပါပြီ!` : w === 'b' ? `🏆 ${bName} နိုင်သွားပါပြီ!` : '🤝 သရေကျသွားပါပြီ!';
    fitText(msg, 540, 1670, 56, '#facc15', 960);
    text('မဲပေးကြသူအားလုံး ကျေးဇူးတင်ပါတယ်! ❤️', 540, 1760, 34, '#fff');
  } else {
    const remain = timeRemaining();
    text(remain != null ? fmtMMSS(remain) : fmtMins(db.minutes || 60), 540, 1670, 110, '#fff');
    ctx.fillStyle = '#facc15'; ctx.fillRect(440, 1735, 200, 4);
    text(db.phase === 'voting'
      ? `မိနစ် ${db.minutes || 60} — မဲပေးနေကြပါပြီ!`
      : `မိနစ် ${db.minutes || 60} — Start နှိပ်ရင် စမယ်`, 540, 1780, 32, '#e2e8f0');
  }
  text(`Comment "1" = ${aName} • "2" = ${bName}`, 540, 1845, 34, '#fff');
}
function drawDebate() {
  const db = state?.debate || {};
  const bg = logoImg(DEBATE_BG);
  if (bg) {
    // Two slices of the 1152x2048 plate (dead fog wall cropped out):
    // top (spotlights + screens + VS) -> y 240-1131, desks -> y 1131-1469.
    ctx.drawImage(bg, 0, 150, 1152, 950, 0, 240, 1080, 891);
    ctx.drawImage(bg, 0, 1360, 1152, 360, 0, 1131, 1080, 338);
  } else {
    ctx.fillStyle = '#0b1020'; ctx.fillRect(0, 240, W, 1230);
  }
  fitText(db.title || 'ဘယ်သူက ပိုတော်လဲ?', 540, 285, 54, '#facc15', 980);
  drawDebateScreen(DEBATE_SCREENS.a, db.sideA);
  drawDebateScreen(DEBATE_SCREENS.b, db.sideB);
  drawDebateNameplate(181, 1090, db.sideA, '#dc2626');
  drawDebateNameplate(893, 1090, db.sideB, '#2563eb');
  drawJudges();
  drawDebateCard(db);
}

// ------------------------------------------------------------------- yama
// Yama Judgement (ယမမင်း စီရင်ခန်း): Heaven vs Hell. The generated plate
// (yama-stage-bg.jpg, 1152x2048) is Heaven on top (sky to ~y844), the
// stone platform (~y844-1078, Yama standing at the left), Hell below
// (lava from ~y1078). Viewer souls are initial-circles: the Heaven crowd
// floats in the sky (right of Yama), the Hell crowd burns below, and the
// soul being judged stands on the platform centre. The bottom card
// carries the vote bar + countdown while judging, the verdict banner
// after. Same 9:16 proportions as the debate plate (1152x2048 -> 1080x1920).
const YAMA_BG = '/assets/yama-stage-bg.jpg';
const YAMA_SOUL_COLORS = ['#f87171', '#fb923c', '#facc15', '#4ade80', '#38bdf8', '#a78bfa', '#f472b6', '#2dd4bf'];
function yamaColor(name) {
  let h = 0;
  for (const c of String(name || '?')) h = (h * 31 + c.charCodeAt(0)) % 997;
  return YAMA_SOUL_COLORS[h % YAMA_SOUL_COLORS.length];
}
function drawYamaSoul(x, y, r, name) {
  const bob = Math.sin(Date.now() * 0.004 + x) * 3;
  ctx.fillStyle = yamaColor(name);
  ctx.beginPath(); ctx.arc(x, y + bob, r, 0, Math.PI * 2); ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath(); ctx.arc(x, y + bob, r, 0, Math.PI * 2); ctx.stroke();
  text((name || '?')[0], x, y + bob + 1, r, '#fff');
  text(trunc(name || '?', 8), x, y + bob + r + 16, 20, '#fff');
}
function drawYamaCrowd(names, x0, y0, cols, dx, dy, r, max) {
  const list = (names || []).slice(-max);
  list.forEach((n, i) => {
    drawYamaSoul(x0 + (i % cols) * dx, y0 + Math.floor(i / cols) * dy, r, n);
  });
}
function drawYamaCard(ym) {
  ctx.fillStyle = 'rgba(2,6,23,0.86)'; rr(24, 1660, 1032, 220, 28); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.15)'; ctx.lineWidth = 2; rr(24, 1660, 1032, 220, 28); ctx.stroke();
  if (ym.phase === 'revealed' && ym.verdict) {
    const name = ym.current?.nickname || 'ဝိဉာဉ်';
    if (ym.verdict === 'heaven') {
      fitText(`☁️ ${name} နတ်ပြည်သို့ တက်သွားပါပြီ!`, 540, 1745, 52, '#facc15', 980);
      text(ym.bribeWorked === true ? '🎁 လာဘ်ထိုးတာ အောင်သွားတယ်!'
        : ym.bribeWorked === false ? '🎁 လာဘ်ထိုးတာ မအောင်ပေမယ့် မဲများလို့ တက်သွားတယ်!'
        : 'မဲပေးကြသူအားလုံး ကျေးဇူးတင်ပါတယ်! ❤️', 540, 1820, 30, '#fff');
    } else {
      fitText(`🔥 ${name} ငရဲသို့ ကျသွားပါပြီ!`, 540, 1745, 52, '#fb923c', 980);
      text(ym.bribeWorked === false ? '🎁 လာဘ်ထိုးတာ မအောင်ဘူး…'
        : 'မဲပေးကြသူအားလုံး ကျေးဇူးတင်ပါတယ်! ❤️', 540, 1820, 30, '#fff');
    }
  } else if (ym.phase === 'judging') {
    const v = ym.votes || { heaven: 0, hell: 0 };
    const total = v.heaven + v.hell;
    const frac = total > 0 ? v.heaven / total : 0.5;
    text(`☁️ ${v.heaven} မဲ — ${Math.round(frac * 100)}%`, 60, 1705, 32, '#fde68a', 'left');
    text(`${v.hell} မဲ — ${Math.round((1 - frac) * 100)}% 🔥`, 1020, 1705, 32, '#fca5a5', 'right');
    ctx.fillStyle = 'rgba(255,255,255,0.12)'; rr(48, 1730, 984, 26, 13); ctx.fill();
    const hw = Math.max(0, Math.min(984, 984 * frac));
    if (hw > 4) { ctx.fillStyle = '#eab308'; rr(48, 1730, Math.max(26, hw), 26, 13); ctx.fill(); }
    if (984 - hw > 4) { ctx.fillStyle = '#ea580c'; rr(48 + hw, 1730, Math.max(26, 984 - hw), 26, 13); ctx.fill(); }
    const remain = timeRemaining();
    text(remain != null ? fmtMMSS(remain) : fmtMMSS((ym.judgeSecs || 15) * 1000), 540, 1795, 44, '#fff');
    text('"heaven" / "hell" = မဲ  •  "bribe" = လာဘ် 70%  •  Rose = ပြန်စီရင်  •  "drag" = ဆွဲချ', 540, 1845, 26, '#e2e8f0');
  } else {
    fitText('ယမမင်း စီရင်ခန်း', 540, 1745, 52, '#facc15', 980);
    text(ym.queue?.length
      ? `တန်းစီနေသူ ${ym.queue.length} ယောက် — Start နှိပ်ရင် စီရင်မယ်`
      : 'Comment "join" နဲ့ တန်းစီပါ — ဝိဉာဉ် စောင့်နေတယ်', 540, 1820, 30, '#fff');
  }
}
function drawYama() {
  const ym = state?.yama || {};
  const bg = logoImg(YAMA_BG);
  if (bg) ctx.drawImage(bg, 0, 0, W, H);
  else { ctx.fillStyle = '#0b1020'; ctx.fillRect(0, 240, W, 1230); }
  // Score pills under the header strip
  function scorePill(x, label) {
    ctx.fillStyle = 'rgba(2,6,23,0.72)'; rr(x, 250, 300, 62, 31); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 2; rr(x, 250, 300, 62, 31); ctx.stroke();
    text(label, x + 150, 282, 32, '#fff');
  }
  scorePill(60, `☁️ နတ်ပြည် ${ym.heavenScore ?? 0}`);
  scorePill(390, `တန်းစီ ${ym.queue?.length ?? 0} ယောက်`);
  scorePill(720, `ငရဲ ${ym.hellScore ?? 0} 🔥`);
  // Heaven crowd — sky, right of Yama (he stands at x 0-310, staff to ~x360)
  drawYamaCrowd(ym.heaven, 410, 400, 6, 110, 105, 30, 18);
  // The soul being judged — platform centre (platform top ~y844)
  if (ym.current?.nickname) {
    const bob = Math.sin(Date.now() * 0.004) * 4;
    ctx.save();
    ctx.shadowColor = ym.phase === 'revealed' && ym.verdict === 'heaven' ? '#facc15' : '#fb923c';
    ctx.shadowBlur = 24;
    ctx.fillStyle = yamaColor(ym.current.nickname);
    ctx.beginPath(); ctx.arc(540, 950 + bob, 58, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#fff';
    ctx.beginPath(); ctx.arc(540, 950 + bob, 58, 0, Math.PI * 2); ctx.stroke();
    text((ym.current.nickname || '?')[0], 540, 951 + bob, 58, '#fff');
    text(trunc(ym.current.nickname, 12), 540, 1030, 36, '#fff');
  } else {
    text('ဝိဉာဉ် မရှိသေးပါ — Comment "join"', 540, 950, 34, '#fff');
  }
  // Hell crowd — lava field below the platform
  drawYamaCrowd(ym.hell, 90, 1200, 6, 165, 120, 30, 18);
  drawYamaCard(ym);
}

// ------------------------------------------------------------------- protest
// Peace-protest scene (ဆန္ဒပြ): viewers join the march holding placards.
// The generated plate (protest-bg.jpg, 1152x2048) has a large BLANK dark-red
// vinyl banner across the top third (y ~150-550/2048 -> overlay y ~141-516),
// a dusk Myanmar city skyline in the middle, and a wide empty plaza in the
// bottom half (y ~1400-2048 -> overlay y ~1312-1920) where the marchers
// walk. The banner text is drawn by the overlay (generated-image Burmese
// is unreliable); every marcher holds a "ငြိမ်းချမ်းပါစေ" placard.
// Marchers are the shared audience list — anyone who joins/comments in
// this scene marches. No server state beyond the audience.
const PROTEST_BG = '/assets/protest-bg.jpg';
function drawProtest() {
  const aud = state?.audience?.list || [];
  const bg = logoImg(PROTEST_BG);
  if (bg) ctx.drawImage(bg, 0, 0, W, H);
  else {
    ctx.fillStyle = '#1a0f0a'; ctx.fillRect(0, 240, W, H - 240);
    fitText('မြန်မာပြည်ကြီး ငြိမ်းချမ်းပါစေ', 525, 355, 48, '#f5e6c8', 720);
  }
  // Marchers — 2 rows x 6 cols across the empty plaza, bobbing + arms
  // swinging (drawPerson dance), each holding a placard above the head.
  const shown = aud.slice(0, 12);
  const cols = [90, 270, 450, 630, 810, 990];
  const rows = [1420, 1680];
  shown.forEach((person, i) => {
    const x = cols[i % 6];
    const y = rows[Math.floor(i / 6)];
    const bob = Math.sin(Date.now() * 0.005 + i) * 6;
    drawPerson(x, y + bob, person, { dance: true, phase: i * 0.9 });
    // placard on a stick, above the head (sign centred on the person)
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(x + 30, y + bob - 20); ctx.lineTo(x + 30, y + bob - 76); ctx.stroke();
    ctx.fillStyle = '#fff'; rr(x - 75, y + bob - 124, 150, 48, 8); ctx.fill();
    ctx.strokeStyle = '#dc2626'; ctx.lineWidth = 3; rr(x - 75, y + bob - 124, 150, 48, 8); ctx.stroke();
    fitText('ငြိမ်းချမ်းပါစေ', x, y + bob - 99, 24, '#991b1b', 140);
  });
  text(`ဆန္ဒပြနေသူ ${state?.audience?.total || 0} ယောက် ✊`, 540, 1830, 40, '#fff');
  text('Live ထဲ ဝင်လာရင် ဆိုင်းဘုတ်ကိုင်ပြီး ချီတက်နိုင်ပါတယ်', 540, 1880, 28, '#fff');
}

// ------------------------------------------------------------- festival market
// ဘုရားပွဲဈေး — the generated plate (festival-bg.jpg, 1152x2048) has a
// golden pagoda centre-back (overlay y ~563-984), stalls with colourful
// awnings + lanterns down both sides, and a wide empty stone walkway in
// the middle (clear y ~1150-1920). Shoppers stroll the walkway in 2 rows
// x 6 cols (y 1420/1680). Snack menu card sits under the header (y 250+)
// so the chat ticker (bottom) can never cover it. Each shopper shows the
// emoji of their latest buy above the head; a coin-snack buyer gets the
// fancy look (gold outfit + crown, drawPerson opts.paid) + badges.
const FESTIVAL_BG = '/assets/festival-bg.jpg';
const FESTIVAL_MENU = [
  { line: '1 🍜 မုန့်လက်ဆောင်း   2 🍌 ငှက်ပျောကြော်   3 🍮 ရွှေကြည်   4 🍲 မုန့်တီ — အခမဲ့!' },
  { line: '5 👑 မုန့်လုံးကြီး 🪙၅   6 🥤 ရွှေရင်အေး 🪙၅  •  Gift ပို့ရင် 🪙၅ ရ' },
];
function drawFestival() {
  const fest = state?.festival || { coins: {}, bought: [] };
  const aud = state?.audience?.list || [];
  const bg = logoImg(FESTIVAL_BG);
  if (bg) ctx.drawImage(bg, 0, 0, W, H);
  else { ctx.fillStyle = '#1c1440'; ctx.fillRect(0, 240, W, H - 240); }
  // Snack menu card under the header.
  ctx.fillStyle = 'rgba(2,6,23,0.82)'; rr(24, 250, 1032, 116, 24); ctx.fill();
  fitText(FESTIVAL_MENU[0].line, 540, 292, 28, '#fff', 980);
  fitText(FESTIVAL_MENU[1].line, 540, 336, 28, '#fde68a', 980);
  // Shoppers — 2 rows x 6 cols across the walkway.
  const shown = aud.slice(0, 12);
  const cols = [90, 270, 450, 630, 810, 990];
  const rows = [1420, 1680];
  const lastBuy = {};
  (fest.bought || []).forEach((b) => { if (!lastBuy[b.uid]) lastBuy[b.uid] = b; });
  const hasPaid = {};
  (fest.bought || []).forEach((b) => { if (b.paid) hasPaid[b.uid] = true; });
  shown.forEach((person, i) => {
    const x = cols[i % 6];
    const y = rows[Math.floor(i / 6)];
    const bob = Math.sin(Date.now() * 0.005 + i) * 6;
    drawPerson(x, y + bob, person, { dance: true, phase: i * 0.9, badges: true, paid: !!hasPaid[person.uid] });
    const buy = lastBuy[person.uid];
    if (buy) text(buy.emoji, x, y + bob - 62, 30, '#fff');
  });
  // Bottom lines: latest buy + headcount (same pattern as protest, but
  // pushed 12px lower — the badge line under row-2 names ends at ~1816).
  const latest = (fest.bought || [])[0];
  text(latest ? `😋 ${latest.nickname} က ${latest.name} ဝယ်သွားတယ်${latest.paid ? ' 👑' : ''}` : 'ပွဲဈေးထဲ လမ်းလျှောက်ရင်း မုန့်ဝယ်လို့ရပါတယ်', 540, 1842, 36, '#fff');
  text(`ဈေးဝယ်သူ ${state?.audience?.total || 0} ယောက် • 1-6 နှိပ်ပြီး မုန့်ဝယ်ပါ`, 540, 1888, 28, '#fff');
}

// ----------------------------------------------------------- virtual printer
// The generated plate (printer-bg.jpg, 1152x2048) has the printer on a
// wooden desk at the top (overlay y ~330-560, desk line ~560) and blank
// papers floating down a plain wall below. Printed papers emerge from the
// printer slot (printAnim, 1s) then float down the wall (48px/s, gentle
// sway), fading after 20s. 4 columns x 200px papers; gold papers (gifts)
// get a gold border + crown mark.
const PRINTER_BG = '/assets/printer-bg.jpg';
const PRINTER_COLS = [140, 370, 600, 830];
function drawPrinter() {
  const pr = state?.printer || { papers: [] };
  const bg = logoImg(PRINTER_BG);
  if (bg) ctx.drawImage(bg, 0, 0, W, H);
  else { ctx.fillStyle = '#d6c9b0'; ctx.fillRect(0, 240, W, H - 240); }
  const now = Date.now();
  // Sheet sliding out of the printer slot (1s after a print fx).
  if (printAnim && now - printAnim.t0 < 1000) {
    const p = (now - printAnim.t0) / 1000;
    ctx.fillStyle = '#fff'; rr(430, 520 + p * 60, 220, 130, 6); ctx.fill();
    ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 2; rr(430, 520 + p * 60, 220, 130, 6); ctx.stroke();
  }
  // Floating papers — newest first, 8 drawn max, 25s life.
  (pr.papers || []).slice(0, 8).forEach((paper, i) => {
    const age = (now - paper.bornAt) / 1000;
    if (age > 25) return;
    const x = PRINTER_COLS[i % 4];
    const y = 620 + age * 48;
    if (y > 1820) return;
    const sway = Math.sin(age * 1.2 + i * 1.7) * 14;
    const alpha = age > 20 ? (25 - age) / 5 : 1;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x + 100 + sway, y + 65);
    ctx.rotate(Math.sin(age + i) * 0.06);
    ctx.fillStyle = '#fff'; rr(-100, -65, 200, 130, 8); ctx.fill();
    ctx.strokeStyle = paper.gold ? '#f59e0b' : '#94a3b8'; ctx.lineWidth = paper.gold ? 4 : 2; rr(-100, -65, 200, 130, 8); ctx.stroke();
    if (paper.gold) { ctx.fillStyle = '#f59e0b'; ctx.beginPath(); ctx.arc(78, -44, 12, 0, Math.PI * 2); ctx.fill(); text('👑', 78, -44, 16, '#fff'); }
    ctx.restore();
    // Text drawn unrotated for readability (over the rotated sheet).
    ctx.save(); ctx.globalAlpha = alpha;
    text(trunc(paper.nickname, 10), x + 100 + sway, y + 28, 20, paper.gold ? '#b45309' : '#334155');
    fitText(paper.text, x + 100 + sway, y + 58, 20, '#1e293b', 180);
    ctx.restore();
  });
  const latest = (pr.papers || [])[0];
  if (!(pr.papers || []).length) {
    // Empty wall — show one sample paper so viewers see the format.
    ctx.save();
    ctx.setLineDash([10, 8]);
    ctx.fillStyle = 'rgba(255,255,255,0.92)'; rr(410, 950, 260, 170, 10); ctx.fill();
    ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 2; rr(410, 950, 260, 170, 10); ctx.stroke();
    ctx.restore();
    text('📄 နမူနာ', 540, 1000, 24, '#334155');
    fitText('"print မင်္ဂလာပါ!"', 540, 1040, 24, '#1e293b', 220);
    text('ဒီလို ရိုက်ပြီး စာရွက် ထုတ်ပါ', 540, 1080, 20, '#64748b');
  }
  text(latest ? `🖨️ ${latest.nickname} — "${trunc(latest.text, 18)}"` : 'ပရင်တာ ဖွင့်ထားပါတယ် — "print <စာသား>" လို့ ရိုက်ပါ', 540, 1842, 36, '#fff');
  text('"print <စာသား>" = စာရွက် ထုတ်မယ် • Gift = ရွှေစာရွက် 👑', 540, 1888, 28, '#fff');
}

// ------------------------------------------------------------------- squid
// Squid Game — one field, two modes. The generated plate (squid-bg.jpg,
// 1152x2048) has the Young-hee doll at the far end (overlay y ~141-563),
// a white finish line (overlay y ~656), wide open sand (y ~750-1828) and
// a white start line (overlay y ~1828). Players walk from y 1780 (start)
// to y 700 (finish): y = 1780 - pos*108. Glass panels run the same field
// (8 rows from y 1780 up to y 835). The safe sides are NEVER in the
// public state — the overlay only knows state.squid.revealed. The status
// bar sits at y 586-650, just under the doll and above the finish line,
// so it never covers her.
const SQUID_BG = '/assets/squid-bg.jpg';
const SQUID_START_Y = 1780, SQUID_STEP_Y = 114; // pos 10 -> y 640, just past the finish line (656)
const SQUID_GLASS_YS = [1780, 1645, 1510, 1375, 1240, 1105, 970, 835];
function drawSquidPlayer(x, y, person, out) {
  // Small figure: head + name (the full drawPerson is too big for 12
  // players on one field). Out players are grey with a red X.
  ctx.save();
  if (out) ctx.globalAlpha = 0.45;
  drawAvatarHead(x, y, 24, person, isVip(person));
  if (isVip(person)) drawCrown(x, y - 32, 14);
  ctx.restore();
  if (out) {
    ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x - 12, y - 12); ctx.lineTo(x + 12, y + 12); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + 12, y - 12); ctx.lineTo(x - 12, y + 12); ctx.stroke();
  }
  text(trunc(person.nickname || '?', 9), x, y + 44, 20, out ? '#9ca3af' : '#fff');
  if (!out) drawEngBadges(x, y + 66, person.eng);
}
function drawSquid() {
  const sq = state?.squid || {};
  const bg = logoImg(SQUID_BG);
  if (bg) ctx.drawImage(bg, 0, 0, W, H);
  else { ctx.fillStyle = '#8a6d3b'; ctx.fillRect(0, 240, W, H - 240); }
  const players = sq.players || [];
  // Status bar under the doll, above the finish line. The full-bleed bg
  // covers drawHeader's pills, so the round timer lives here too.
  const remain = timeRemaining();
  const tStr = remain != null && state?.round?.active ? ` • ⏱ ${fmtMMSS(remain)}` : '';
  if (sq.mode === 'glass') {
    ctx.fillStyle = 'rgba(2,6,23,0.88)'; rr(24, 586, 1032, 64, 32); ctx.fill();
    text(`🪟 မှန်တံတား — L / R ရွေးပါ! မှားရင် ပြုတ်!${tStr}`, 540, 630, 36, '#fff');
  } else {
    const green = sq.light === 'green';
    ctx.fillStyle = green ? 'rgba(22,163,74,0.9)' : 'rgba(220,38,38,0.9)';
    rr(24, 586, 1032, 64, 32); ctx.fill();
    text((green ? '🟢 မီးစိမ်း — လှမ်းပါ!' : '🔴 မီးနီ — ရပ်ပါ! လှုပ်ရင် ထွက်ရမယ်') + tStr, 540, 630, 36, '#fff');
  }
  if (sq.mode === 'glass') {
    // Glass bridge: 8 rows of L/R tiles up the field; revealed safe tiles
    // are green with a check, the rest are frosted glass.
    const revealed = sq.revealed || [];
    for (let i = 0; i < 8; i++) {
      const y = SQUID_GLASS_YS[i];
      for (const [side, x0] of [['L', 330], ['R', 570]]) {
        const rev = revealed.find((r) => r.panel === i);
        ctx.fillStyle = rev && rev.side === side ? 'rgba(74,222,128,0.85)' : 'rgba(255,255,255,0.28)';
        rr(x0, y - 55, 180, 110, 12); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 3; rr(x0, y - 55, 180, 110, 12); ctx.stroke();
        if (rev && rev.side === side) text('✓', x0 + 90, y + 8, 44, '#14532d');
      }
    }
    // Players stand on the last panel they crossed (or the start line).
    players.forEach((pl, i) => {
      if (pl.out) return;
      let x = 540, y = SQUID_START_Y;
      if (pl.pos > 0) {
        const rev = revealed.find((r) => r.panel === pl.pos - 1);
        const side = rev ? rev.side : (pl.lastPick || 'L');
        const sameTile = players.filter((q) => !q.out && q.pos === pl.pos && (q.lastPick || 'L') === side).indexOf(pl);
        x = (side === 'L' ? 420 : 660) + (sameTile - 1) * 42;
        y = SQUID_GLASS_YS[pl.pos - 1];
      } else {
        x = 540 + (i % 6 - 2.5) * 60;
      }
      drawSquidPlayer(x, y, pl, false);
    });
  } else {
    // Red Light Green Light: players walking up the sand.
    const cols = [90, 270, 450, 630, 810, 990];
    players.forEach((pl, i) => {
      if (pl.out) return;
      const x = cols[i % 6] + (pl.pos % 2) * 30;
      const y = SQUID_START_Y - pl.pos * SQUID_STEP_Y;
      drawSquidPlayer(x, y, pl, false);
    });
  }
  // Out players — small grey heads down the left edge so the field stays
  // readable and every elimination stays visible.
  const outs = players.filter((pl) => pl.out);
  outs.forEach((pl, i) => {
    drawSquidPlayer(45, 700 + i * 55, pl, true);
  });
  // Winner banner.
  if (sq.phase === 'finished' && sq.winner) {
    const w = players.find((pl) => pl.uid === sq.winner);
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    ctx.strokeStyle = '#facc15'; ctx.lineWidth = 4; rr(140, 880, 800, 130, 24); ctx.stroke();
    text(`🏆 ${trunc(w?.nickname || 'တစ်ယောက်', 12)} နိုင်သွားပါပြီ!`, 540, 945, 52, '#fde68a');
  } else if (sq.phase === 'finished' && !sq.winner) {
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    text('🤝 အားလုံး ထွက်သွားပါပြီ — နိုင်သူမရှိပါ', 540, 945, 44, '#fff');
  }
  // Bottom command guide.
  text(sq.mode === 'glass' ? '"L" / "R" = ရွေးပါ • မှားရင် ပြုတ်!' : '"1" = လှမ်း • Like = +1 • Gift = +2 • မီးနီမှာ ရပ်ပါ!', 540, 1890, 28, '#fff');
}

// ------------------------------------------------------------ musical chairs
// Musical Chairs — players orbit the chairs while the music plays; when
// it stops, "sit" claims a chair. Chairs = alive - 1, so one player per
// round is left standing. The bg is the party room (DJ booth top, empty
// wooden floor below); the header pills are covered by the full-bleed bg,
// so the status bar + timer live here, like drawSquid.
const CHAIRS_BG = '/assets/chairs-bg.jpg';
const CHAIRS_CX = 540, CHAIRS_CY = 1450, CHAIRS_RX = 380, CHAIRS_RY = 170;
function drawChair(x, y) {
  // Simple wooden chair: backrest + seat + legs.
  ctx.fillStyle = '#8b5a2b';
  rr(x - 24, y - 64, 48, 36, 8); ctx.fill();
  rr(x - 28, y - 28, 56, 16, 6); ctx.fill();
  ctx.strokeStyle = '#6b4423'; ctx.lineWidth = 6; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x - 20, y - 12); ctx.lineTo(x - 20, y + 22); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x + 20, y - 12); ctx.lineTo(x + 20, y + 22); ctx.stroke();
}
function drawChairs() {
  const ch = state?.chairs || {};
  const bg = logoImg(CHAIRS_BG);
  if (bg) ctx.drawImage(bg, 0, 0, W, H);
  else { ctx.fillStyle = '#14532d'; ctx.fillRect(0, 240, W, H - 240); }
  const players = ch.players || [];
  const alive = players.filter((p) => !p.out);
  const outs = players.filter((p) => p.out);
  // Status bar under the bunting (bg covers the header pills).
  const remain = timeRemaining();
  const tStr = remain != null && state?.round?.active ? ` • ⏱ ${fmtMMSS(remain)}` : '';
  const sitRemain = ch.sitEndsAt ? Math.max(0, ch.sitEndsAt - Date.now()) : null;
  if (ch.phase === 'sit') {
    ctx.fillStyle = 'rgba(220,38,38,0.9)'; rr(24, 250, 1032, 64, 32); ctx.fill();
    text(`🪑 သီချင်း ရပ်ပြီ! "sit" / "ထိုင်" — ထိုင်ခုံ ${ch.chairs ?? 0} လုံး!${sitRemain != null ? ` • ⏱ ${Math.ceil(sitRemain / 1000)}s` : ''}`, 540, 294, 34, '#fff');
  } else if (ch.phase === 'music') {
    ctx.fillStyle = 'rgba(22,163,74,0.9)'; rr(24, 250, 1032, 64, 32); ctx.fill();
    text(`🎵 သီချင်းဖွင့်နေတယ်... အချီ ${ch.round ?? 0} • ထိုင်ခုံ ${ch.chairs ?? 0} လုံး${tStr}`, 540, 294, 34, '#fff');
  } else {
    ctx.fillStyle = 'rgba(2,6,23,0.88)'; rr(24, 250, 1032, 64, 32); ctx.fill();
    text(ch.phase === 'finished' ? '🪑 ထိုင်ခုံလုပွဲ ပြီးသွားပါပြီ!' : '🪑 ထိုင်ခုံလုပွဲ — "join" လို့ ရေးပြီး ဝင်ပါ!', 540, 294, 34, '#fff');
  }
  // Chairs on the floor, evenly spaced around the circle.
  const n = ch.chairs || 0;
  const chairPos = [];
  for (let i = 0; i < n; i++) {
    const a = (i / Math.max(1, n)) * Math.PI * 2 - Math.PI / 2;
    chairPos.push({ x: CHAIRS_CX + Math.cos(a) * CHAIRS_RX, y: CHAIRS_CY + Math.sin(a) * CHAIRS_RY });
  }
  chairPos.forEach((c) => drawChair(c.x, c.y));
  // Players: while the music plays they orbit the circle; when it stops,
  // seated players sit on the chairs and the rest stand just outside.
  const t = Date.now() * 0.00025;
  alive.forEach((pl, i) => {
    if (ch.phase === 'sit' && pl.seated) {
      const si = alive.filter((q) => q.seated).indexOf(pl);
      const c = chairPos[si] || { x: CHAIRS_CX, y: CHAIRS_CY };
      drawSquidPlayer(c.x, c.y - 30, pl, false);
      return;
    }
    const a = (i / Math.max(1, alive.length)) * Math.PI * 2 + t;
    const rr2 = ch.phase === 'sit' ? 1.18 : 1.0; // standing players step out
    drawSquidPlayer(CHAIRS_CX + Math.cos(a) * CHAIRS_RX * rr2, CHAIRS_CY + Math.sin(a) * CHAIRS_RY * rr2, pl, false);
  });
  // Out players — small grey heads down the left edge.
  outs.forEach((pl, i) => {
    drawSquidPlayer(45, 700 + i * 55, pl, true);
  });
  // Winner banner.
  if (ch.phase === 'finished' && ch.winner) {
    const w = players.find((pl) => pl.uid === ch.winner);
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    ctx.strokeStyle = '#facc15'; ctx.lineWidth = 4; rr(140, 880, 800, 130, 24); ctx.stroke();
    text(`🏆 ${trunc(w?.nickname || 'တစ်ယောက်', 12)} နိုင်သွားပါပြီ!`, 540, 945, 52, '#fde68a');
  } else if (ch.phase === 'finished' && !ch.winner) {
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    text('🤝 အားလုံး ထွက်သွားပါပြီ — နိုင်သူမရှိပါ', 540, 945, 44, '#fff');
  }
  // Bottom command guide.
  text(ch.phase === 'music' ? '🎵 သီချင်း ရပ်တာနဲ့ "sit" လို့ ရိုက်ပါ! • Like 20 = ❤️ Heart hop • Gift = 🔦 Spotlight'
    : ch.phase === 'sit' ? '"sit" / "ထိုင်" = ထိုင်ခုံ လုပါ! မရတဲ့သူ ထွက်ရမယ်!'
    : '"join" = ဝင်ပါ • သီချင်းရပ်တာနဲ့ "sit" လို့ ရိုက်ပါ!', 540, 1890, 26, '#fff');
}

// ---------------------------------------------------------------- slap arena
// Slap Arena — champion (left, blue) vs challenger (right, red) on a
// sunset rooftop. HP bars above the fighters; viewers back a side with
// "1" / "2" and their slaps hurt the other side. The winner keeps/takes
// the champion seat; the queue waits below.
const SLAP_BG = '/assets/slap-bg.jpg';
const SLAP_CHAMP_X = 330, SLAP_CHALL_X = 750, SLAP_FEET_Y = 1700;
function drawStickFighter(x, feetY, color, name, isChamp, punching, weapon = 0) {
  // Stick figure: head + body + arms + legs. The punching arm extends
  // toward the opponent for ~350ms after a slap lands.
  // weapon (Stick Fighters): 0 fists, 1 sword, 2 gunslinger.
  const headY = feetY - 220;
  ctx.strokeStyle = color; ctx.lineWidth = 9; ctx.lineCap = 'round';
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(x, headY, 26, 0, Math.PI * 2); ctx.fill();
  // face: two eyes looking at the opponent
  ctx.fillStyle = '#0f172a';
  const look = isChamp ? 8 : -8;
  ctx.beginPath(); ctx.arc(x + look - 6, headY - 6, 4, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(x + look + 8, headY - 6, 4, 0, Math.PI * 2); ctx.fill();
  // body
  ctx.beginPath(); ctx.moveTo(x, headY + 26); ctx.lineTo(x, feetY - 110); ctx.stroke();
  // arms — the far arm punches toward the opponent when punching
  const dir = isChamp ? 1 : -1;
  if (punching) {
    ctx.beginPath(); ctx.moveTo(x, headY + 60); ctx.lineTo(x + dir * 110, headY + 50); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x, headY + 60); ctx.lineTo(x - dir * 30, headY + 100); ctx.stroke();
  } else {
    ctx.beginPath(); ctx.moveTo(x, headY + 60); ctx.lineTo(x + dir * 46, headY + 100); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x, headY + 60); ctx.lineTo(x - dir * 46, headY + 100); ctx.stroke();
  }
  // weapon in the front hand (Stick Fighters class upgrades)
  if (weapon === 1) {
    // sword — a bright blade from the front hand
    ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(x + dir * 46, headY + 100); ctx.lineTo(x + dir * 96, headY + 40); ctx.stroke();
    ctx.strokeStyle = color; ctx.lineWidth = 9;
  } else if (weapon === 2) {
    // gunslinger — a small barrel from the front hand
    ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 10;
    ctx.beginPath(); ctx.moveTo(x + dir * 46, headY + 100); ctx.lineTo(x + dir * 92, headY + 96); ctx.stroke();
    ctx.strokeStyle = color; ctx.lineWidth = 9;
  }
  // legs
  ctx.beginPath(); ctx.moveTo(x, feetY - 110); ctx.lineTo(x - 28, feetY); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x, feetY - 110); ctx.lineTo(x + 28, feetY); ctx.stroke();
  if (isChamp) drawCrown(x, headY - 34, 15);
  text(trunc(name || '?', 10), x, feetY + 34, 26, '#fff');
}
function drawSlap() {
  const sl = state?.slap || {};
  const bg = logoImg(SLAP_BG);
  if (bg) ctx.drawImage(bg, 0, 0, W, H);
  else { ctx.fillStyle = '#7c2d12'; ctx.fillRect(0, 240, W, H - 240); }
  const remain = timeRemaining();
  const tStr = remain != null && state?.round?.active ? ` • ⏱ ${fmtMMSS(remain)}` : '';
  ctx.fillStyle = 'rgba(2,6,23,0.88)'; rr(24, 250, 1032, 64, 32); ctx.fill();
  text(sl.phase === 'fighting' ? `👋 ပါးရိုက်ပွဲ — အချီ ${state?.round?.roundNo ?? 0}${tStr}` : sl.phase === 'finished' ? '👋 ပါးရိုက်ပွဲ ပြီးသွားပါပြီ!' : '👋 ပါးရိုက်ကွင်း — "join" လို့ ရေးပြီး တန်းစီပါ!', 540, 294, 34, '#fff');
  // HP bars above the fighters (names above the bars).
  const hpBar = (x0, hp, color, name, streak) => {
    text(trunc(name || '—', 12) + (streak ? ` 👑${streak}` : ''), x0 + 230, 1210, 32, '#fff');
    ctx.fillStyle = 'rgba(2,6,23,0.72)'; rr(x0, 1230, 460, 34, 17); ctx.fill();
    const frac = Math.max(0, Math.min(1, (hp ?? 100) / 100));
    if (frac > 0) {
      ctx.fillStyle = frac > 0.5 ? '#4ade80' : frac > 0.25 ? '#facc15' : '#ef4444';
      rr(x0, 1230, Math.max(34, 460 * frac), 34, 17); ctx.fill();
    }
    text(`${Math.round(hp ?? 100)}`, x0 + 230, 1256, 26, '#fff');
  };
  hpBar(40, sl.hp?.champ, '#3b82f6', sl.champion?.nickname, sl.champion?.streak);
  hpBar(580, sl.hp?.chall, '#ef4444', sl.challenger?.nickname, 0);
  // Fighters on the rooftop.
  const now = Date.now();
  const punchChamp = slapAnim?.side === 'champ' && now - slapAnim.t0 < 350;
  const punchChall = slapAnim?.side === 'chall' && now - slapAnim.t0 < 350;
  if (sl.champion) drawStickFighter(SLAP_CHAMP_X, SLAP_FEET_Y, '#3b82f6', sl.champion.nickname, true, punchChamp);
  else text('Champion စောင့်နေတယ်', SLAP_CHAMP_X, 1500, 28, '#e2e8f0');
  if (sl.challenger) drawStickFighter(SLAP_CHALL_X, SLAP_FEET_Y, '#ef4444', sl.challenger.nickname, false, punchChall);
  else text('Challenger စောင့်နေတယ်', SLAP_CHALL_X, 1500, 28, '#e2e8f0');
  // Queue — the next challengers waiting.
  const q = sl.queue || [];
  if (q.length) {
    text(`တန်းစီနေသူ: ${q.slice(0, 4).map((p) => trunc(p.nickname, 8)).join(' • ')}${q.length > 4 ? ` +${q.length - 4}` : ''}`, 540, 1830, 28, '#e2e8f0');
  }
  // Winner banner.
  if (sl.phase === 'finished' && sl.winner) {
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    ctx.strokeStyle = '#facc15'; ctx.lineWidth = 4; rr(140, 880, 800, 130, 24); ctx.stroke();
    text(`🏆 ${trunc(sl.winner.nickname || 'တစ်ယောက်', 12)} နိုင်သွားပါပြီ!`, 540, 945, 52, '#fde68a');
  } else if (sl.phase === 'finished' && !sl.winner) {
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    text('🤝 သရေကျသွားပါပြီ!', 540, 945, 44, '#fff');
  }
  // Bottom command guide.
  text('"1" = Champion အားပေး • "2" = Challenger အားပေး • "ရိုက်" = ပါးရိုက် • Gift = ပြင်းထန်တဲ့ ပါးရိုက်!', 540, 1890, 26, '#fff');
}

// ------------------------------------------------------------------ dance
// Dance Floor — the chat IS the crowd. Every chatter dances on the floor;
// likes/comments fill the shared hype meter; at 100 the whole floor DROPs.
// A gift spotlights the giver (the floor dims around them) and grows their
// dancer one size tier (ring + crown mark the tier).
const DANCE_BG = '/assets/dance-bg.jpg';
const MARBLE_BG = '/assets/marble-bg.jpg';
const EVO_BG = '/assets/evo-bg.jpg';
const STICK_BG = '/assets/stick-bg.jpg';
const BATTLE_BG = '/assets/battle-bg.jpg';
function drawDance() {
  const dn = state?.dance || {};
  const bg = logoImg(DANCE_BG);
  if (bg) ctx.drawImage(bg, 0, 0, W, H);
  else { ctx.fillStyle = '#1e1b4b'; ctx.fillRect(0, 240, W, H - 240); }
  const remain = timeRemaining();
  const tStr = remain != null && state?.round?.active ? ` • ⏱ ${fmtMMSS(remain)}` : '';
  ctx.fillStyle = 'rgba(2,6,23,0.88)'; rr(24, 250, 1032, 64, 32); ctx.fill();
  text(dn.phase === 'party' ? `🕺 ကခုန်ပွဲ — ${dn.dancers?.length ?? 0} ယောက် ကခုန်နေတယ်${tStr}` : dn.phase === 'finished' ? '🕺 ကခုန်ပွဲ ပြီးသွားပါပြီ!' : '🕺 ကခုန်ပွဲ — Comment ရေးရင် ကခုန်သူဖြစ်မယ်!', 540, 294, 34, '#fff');
  // Shared hype meter — the crowd fills it together toward the DROP.
  const hype = Math.max(0, Math.min(100, dn.hype ?? 0));
  ctx.fillStyle = 'rgba(2,6,23,0.72)'; rr(24, 330, 1032, 30, 15); ctx.fill();
  if (hype > 0) { ctx.fillStyle = hype >= 80 ? '#facc15' : '#ec4899'; rr(24, 330, Math.max(30, 1032 * (hype / 100)), 30, 15); ctx.fill(); }
  text(dn.drop ? '🎉 DROP! တစ်ခန်းလုံး ကဲမယ်!' : `Hype ${hype}/100 — ပြည့်ရင် DROP!`, 540, 400, 28, '#fde68a');
  // Dancers on the floor — 6 cols x 4 rows in the clear floor zone.
  const dancers = dn.dancers || [];
  const cols = [90, 270, 450, 630, 810, 990], rows = [1130, 1320, 1510, 1700];
  dancers.slice(0, 24).forEach((d, i) => {
    const x = cols[i % 6], y = rows[Math.floor(i / 6)];
    const size = d.size || 1;
    if (dn.spotlightUid && dn.spotlightUid !== d.uid) ctx.globalAlpha = 0.45; // the floor dims around the spotlight
    if (size > 1) { // grown dancer — gold ring (+ crown at tier 3)
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(x, y + 40, 56 + (size - 1) * 8, 0, Math.PI * 2); ctx.stroke();
    }
    drawPerson(x, y, d, { dance: true, phase: i * 0.7, badges: true });
    if (size >= 3) drawCrown(x, y - 44, 16);
    if (d.spotlight) {
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(x, y + 40, 70, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  });
  // Spotlight cone — a bright circle on the spotlight dancer.
  if (dn.spotlightUid) {
    const sp = dancers.find((d) => d.uid === dn.spotlightUid);
    if (sp) {
      const i = dancers.indexOf(sp);
      const x = cols[i % 6], y = rows[Math.floor(i / 6)];
      const glow = ctx.createRadialGradient(x, y + 40, 10, x, y + 40, 160);
      glow.addColorStop(0, 'rgba(250,204,21,0.35)'); glow.addColorStop(1, 'rgba(250,204,21,0)');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(x, y + 40, 160, 0, Math.PI * 2); ctx.fill();
      // Label centered over the dancer, clamped + fitText: a 10-char
      // Burmese name centered on column 1 (x=90) or 6 (x=990) would clip
      // off the stage edge (v22 PIL proof) — shrink to the room available.
      const lx = Math.max(150, Math.min(W - 150, x));
      fitText(`🔦 ${trunc(sp.nickname, 10)}`, lx, y - 60, 28, '#fde68a', 2 * Math.min(lx, W - lx) - 16);
    }
  }
  text('Comment = ကခုန်သူ ဖြစ်မယ် • Like = Hype • Gift = Spotlight + ကြီးထွားမယ်', 540, 1890, 26, '#fff');
}

// ----------------------------------------------------------------- marble
// Marble Race — every viewer races their own marble down the run. Marbles
// roll on their own; a gift boosts yours, "banana" skids the leader.
// Lanes are rows on dark panels (the track art behind is busy).
function drawMarble() {
  const mb = state?.marble || {};
  const bg = logoImg(MARBLE_BG);
  if (bg) ctx.drawImage(bg, 0, 0, W, H);
  else { ctx.fillStyle = '#0ea5e9'; ctx.fillRect(0, 240, W, H - 240); }
  const remain = timeRemaining();
  const tStr = remain != null && state?.round?.active ? ` • ⏱ ${fmtMMSS(remain)}` : '';
  ctx.fillStyle = 'rgba(2,6,23,0.88)'; rr(24, 250, 1032, 64, 32); ctx.fill();
  text(mb.phase === 'racing' ? `🔴 မာဘယ်ပြိုင်ပွဲ — ပြိုင်နေပြီ!${tStr}` : mb.phase === 'finished' ? '🔴 မာဘယ်ပြိုင်ပွဲ ပြီးသွားပါပြီ!' : '🔴 မာဘယ်ပြိုင်ပွဲ — "join" လို့ ရေးပြီး ဝင်ပါ!', 540, 294, 34, '#fff');
  const racers = (mb.racers || []).slice().sort((a, b) => b.pos - a.pos);
  const rowH = 110, y0 = 420;
  racers.slice(0, 12).forEach((r, i) => {
    const y = y0 + i * rowH;
    const leader = i === 0 && mb.phase === 'racing';
    ctx.fillStyle = 'rgba(2,6,23,0.6)'; rr(24, y, 1032, 96, 16); ctx.fill();
    if (leader) { ctx.strokeStyle = '#facc15'; ctx.lineWidth = 3; rr(24, y, 1032, 96, 16); ctx.stroke(); }
    // rank badge
    ctx.fillStyle = leader ? '#facc15' : '#64748b';
    ctx.beginPath(); ctx.arc(72, y + 48, 26, 0, Math.PI * 2); ctx.fill();
    text(String(i + 1), 72, y + 58, 30, leader ? '#1e1b4b' : '#fff');
    fitText(trunc(r.nickname || '?', 10), 120, y + 58, 28, '#fff', 180, 'left');
    // progress bar — the marble rolls along it
    const bx = 320, bw = 620;
    ctx.fillStyle = 'rgba(255,255,255,0.18)'; rr(bx, y + 36, bw, 24, 12); ctx.fill();
    if (r.pos > 0) { ctx.fillStyle = leader ? '#facc15' : '#38bdf8'; rr(bx, y + 36, Math.max(24, bw * (r.pos / 100)), 24, 12); ctx.fill(); }
    // the marble itself — a colored ball with the racer's face inside
    const mx = bx + 12 + (bw - 24) * (r.pos / 100);
    ctx.fillStyle = MARBLE_COLORS[i % MARBLE_COLORS.length];
    ctx.beginPath(); ctx.arc(mx, y + 48, 22, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 2; ctx.stroke();
    drawAvatarHead(mx, y + 48, 14, r, false);
    if (r.boost > 0) text('🚀', mx + 30, y + 48, 26, '#fff');
    text(`${Math.floor(r.pos)}%`, 1000, y + 58, 28, '#fde68a');
  });
  if (mb.phase === 'finished' && mb.winner) {
    const wp = (mb.racers || []).find((r) => r.uid === mb.winner);
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    ctx.strokeStyle = '#facc15'; ctx.lineWidth = 4; rr(140, 880, 800, 130, 24); ctx.stroke();
    text(`🏆 ${trunc(wp?.nickname || 'တစ်ယောက်', 12)} နိုင်သွားပါပြီ!`, 540, 945, 52, '#fde68a');
  } else if (mb.phase === 'finished' && !mb.winner) {
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    text('🤝 သရေကျသွားပါပြီ!', 540, 945, 44, '#fff');
  }
  text('"join" = ဝင်ပါ • Gift = ကိုယ့် မာဘယ် boost • "banana" = ဦးဆောင်သူ ချော်လဲမယ်', 540, 1890, 26, '#fff');
}
const MARBLE_COLORS = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#ec4899', '#14b8a6', '#f97316', '#84cc16', '#06b6d4', '#e879f9', '#f43f5e'];

// -------------------------------------------------------------------- evo
// Evo Monster — every viewer grows their own monster. Likes/comments bank
// XP; gifts bank 5 XP per coin. The body grows with the stage; stage 5
// (Legendary) gets its fire / ice / storm / dark aura ring.
function drawMonster(x, y, m) {
  const stage = m.stage || 0;
  const color = EVO_STAGE_COLORS[stage];
  const r = 30 + stage * 8;
  if (stage === 5) { // Legendary aura
    const aura = ctx.createRadialGradient(x, y, r, x, y, r + 26);
    aura.addColorStop(0, color + '55'); aura.addColorStop(1, color + '00');
    ctx.fillStyle = aura; ctx.beginPath(); ctx.arc(x, y, r + 26, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  // spikes — one per stage (Demon Lord and Legendary bristle)
  ctx.fillStyle = 'rgba(2,6,23,0.55)';
  for (let i = 0; i < stage; i++) {
    const a = -Math.PI / 2 + (i - (stage - 1) / 2) * 0.5;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * (r - 4), y + Math.sin(a) * (r - 4));
    ctx.lineTo(x + Math.cos(a - 0.18) * (r + 12), y + Math.sin(a - 0.18) * (r + 12));
    ctx.lineTo(x + Math.cos(a + 0.18) * (r + 12), y + Math.sin(a + 0.18) * (r + 12));
    ctx.closePath(); ctx.fill();
  }
  // eyes
  ctx.fillStyle = '#0f172a';
  ctx.beginPath(); ctx.arc(x - r * 0.35, y - r * 0.2, 5, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(x + r * 0.35, y - r * 0.2, 5, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(x, y + r * 0.3, r * 0.3, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
  text(trunc(m.nickname || '?', 9), x, y + r + 26, 21, '#fff');
  const label = stage === 5 ? `Legendary ${EVO_FORMS[m.form] || ''}` : EVO_STAGE_NAMES[stage];
  text(label, x, y + r + 50, 19, '#fde68a');
  // XP bar toward the next stage
  const next = EVO_STAGE_XP[Math.min(stage + 1, EVO_STAGE_XP.length - 1)];
  const prev = EVO_STAGE_XP[stage];
  const frac = next > prev ? Math.max(0, Math.min(1, (m.xp - prev) / (next - prev))) : 1;
  ctx.fillStyle = 'rgba(255,255,255,0.18)'; rr(x - 60, y + r + 62, 120, 10, 5); ctx.fill();
  if (frac > 0) { ctx.fillStyle = color; rr(x - 60, y + r + 62, Math.max(10, 120 * frac), 10, 5); ctx.fill(); }
}
const EVO_STAGE_XP = [0, 10, 30, 60, 100, 160];
const EVO_FORMS = ['🔥 မီး', '❄️ ရေ', '⛈️ မုန်တိုင်း', '🌑 အမှောင်'];
function drawEvo() {
  const ev = state?.evo || {};
  const bg = logoImg(EVO_BG);
  if (bg) ctx.drawImage(bg, 0, 0, W, H);
  else { ctx.fillStyle = '#1e1b4b'; ctx.fillRect(0, 240, W, H - 240); }
  const remain = timeRemaining();
  const tStr = remain != null && state?.round?.active ? ` • ⏱ ${fmtMMSS(remain)}` : '';
  ctx.fillStyle = 'rgba(2,6,23,0.88)'; rr(24, 250, 1032, 64, 32); ctx.fill();
  text(ev.phase === 'arena' ? `👾 မွန်းစတား ကွင်း — ${ev.monsters?.length ?? 0} ကောင်${tStr}` : ev.phase === 'finished' ? '👾 မွန်းစတား ကွင်း ပြီးသွားပါပြီ!' : '👾 မွန်းစတား — Comment ရေးရင် ကိုယ့် monster ရမယ်!', 540, 294, 34, '#fff');
  // Top 3 strip under the status pill.
  const ranked = (ev.monsters || []).slice().sort((a, b) => (b.stage - a.stage) || (b.xp - a.xp));
  if (ranked.length > 0) {
    // fitText: 3 long names at 28px overflow the 1080 stage (caught by the
    // v22 PIL proof) — shrink to fit instead of clipping at the edges.
    fitText(`🏆 ${ranked.slice(0, 3).map((m, i) => `${i + 1}. ${trunc(m.nickname, 8)} (${EVO_STAGE_NAMES[m.stage]} • ${m.xp} XP)`).join('  •  ')}`, 540, 380, 28, '#fde68a', 1032);
  }
  const cols = [90, 270, 450, 630, 810, 990], rows = [1120, 1310, 1500, 1690];
  (ev.monsters || []).slice(0, 24).forEach((m, i) => {
    const x = cols[i % 6], y = rows[Math.floor(i / 6)];
    drawMonster(x, y, m);
  });
  if (ev.phase === 'finished' && ev.winner) {
    const wp = (ev.monsters || []).find((m) => m.uid === ev.winner);
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    ctx.strokeStyle = '#facc15'; ctx.lineWidth = 4; rr(140, 880, 800, 130, 24); ctx.stroke();
    text(`🏆 ${trunc(wp?.nickname || 'တစ်ယောက်', 12)} ရဲ့ ${wp ? EVO_STAGE_NAMES[wp.stage] : ''} နိုင်သွားပါပြီ!`, 540, 945, 48, '#fde68a');
  }
  text('Comment/Like = XP • Gift = XP ×5 — Slime → Demon Lord → Legendary!', 540, 1890, 26, '#fff');
}

// ------------------------------------------------------------------ stick
// Stick Fighters — 1v1 AUTO-duel ladder (same stage language as Slap
// Arena, different fight: the fighters trade blows on their own; gifts
// bank HP + upgrade the weapon class; HP is never reset on a win).
const STICK_CLASS_NAMES = ['လက်သီး', 'ဓား', 'သေနတ်'];
function drawStick() {
  const st = state?.stick || {};
  const bg = logoImg(STICK_BG);
  if (bg) ctx.drawImage(bg, 0, 0, W, H);
  else { ctx.fillStyle = '#0f172a'; ctx.fillRect(0, 240, W, H - 240); }
  const remain = timeRemaining();
  const tStr = remain != null && state?.round?.active ? ` • ⏱ ${fmtMMSS(remain)}` : '';
  ctx.fillStyle = 'rgba(2,6,23,0.88)'; rr(24, 250, 1032, 64, 32); ctx.fill();
  text(st.phase === 'fighting' ? `🥊 တုတ်ဒိုင်း — အချီ ${state?.round?.roundNo ?? 0}${tStr}` : st.phase === 'finished' ? '🥊 တုတ်ဒိုင်း ပြီးသွားပါပြီ!' : '🥊 တုတ်ဒိုင်း — "join" လို့ ရေးပြီး တန်းစီပါ!', 540, 294, 34, '#fff');
  // HP bars above the fighters (names above the bars).
  const hpBar = (x0, f, color, streak) => {
    text(trunc(f?.nickname || '—', 12) + (streak ? ` 👑${streak}` : ''), x0 + 230, 1210, 32, '#fff');
    ctx.fillStyle = 'rgba(2,6,23,0.72)'; rr(x0, 1230, 460, 34, 17); ctx.fill();
    const frac = Math.max(0, Math.min(1, (f?.hp ?? 100) / (f?.maxHp || 100)));
    if (frac > 0) {
      ctx.fillStyle = frac > 0.5 ? '#4ade80' : frac > 0.25 ? '#facc15' : '#ef4444';
      rr(x0, 1230, Math.max(34, 460 * frac), 34, 17); ctx.fill();
    }
    text(`${Math.round(f?.hp ?? 100)}`, x0 + 230, 1256, 26, '#fff');
  };
  hpBar(40, st.champion, '#3b82f6', st.champion?.streak);
  hpBar(580, st.challenger, '#ef4444', 0);
  // Fighters in the ring (weapon = class: 0 fists, 1 sword, 2 gun).
  const now = Date.now();
  const punchChamp = stickAnim?.side === 'champ' && now - stickAnim.t0 < 350;
  const punchChall = stickAnim?.side === 'chall' && now - stickAnim.t0 < 350;
  if (st.champion) {
    drawStickFighter(SLAP_CHAMP_X, SLAP_FEET_Y, '#3b82f6', st.champion.nickname, true, punchChamp, st.champion.cls || 0);
    text(`⚔️ ${STICK_CLASS_NAMES[st.champion.cls || 0]} • HP စု ${st.champion.banked || 0}`, SLAP_CHAMP_X, 1770, 24, '#fde68a');
  } else text('Champion စောင့်နေတယ်', SLAP_CHAMP_X, 1500, 28, '#e2e8f0');
  if (st.challenger) {
    drawStickFighter(SLAP_CHALL_X, SLAP_FEET_Y, '#ef4444', st.challenger.nickname, false, punchChall, st.challenger.cls || 0);
    text(`⚔️ ${STICK_CLASS_NAMES[st.challenger.cls || 0]} • HP စု ${st.challenger.banked || 0}`, SLAP_CHALL_X, 1770, 24, '#fde68a');
  } else text('Challenger စောင့်နေတယ်', SLAP_CHALL_X, 1500, 28, '#e2e8f0');
  // Queue — the next fighters waiting.
  const q = st.queue || [];
  if (q.length) {
    text(`တန်းစီနေသူ: ${q.slice(0, 4).map((p) => trunc(p.nickname, 8)).join(' • ')}${q.length > 4 ? ` +${q.length - 4}` : ''}`, 540, 1830, 28, '#e2e8f0');
  }
  // Winner banner.
  if (st.phase === 'finished' && st.winner) {
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    ctx.strokeStyle = '#facc15'; ctx.lineWidth = 4; rr(140, 880, 800, 130, 24); ctx.stroke();
    text(`🏆 ${trunc(st.winner.nickname || 'တစ်ယောက်', 12)} နိုင်သွားပါပြီ!`, 540, 945, 52, '#fde68a');
  } else if (st.phase === 'finished' && !st.winner) {
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    text('🤝 သရေကျသွားပါပြီ!', 540, 945, 44, '#fff');
  }
  // Bottom command guide.
  text('"join" = တန်းစီပါ • Gift = HP + လက်နက် အဆင့်တက် • Like = ကုသပါ', 540, 1890, 26, '#fff');
}

// ----------------------------------------------------------------- battle
// Battle Arena — two teams auto-brawl. Team A (red) left, Team B (blue)
// right; a gift fires a barrage of random weapons (pistol / rocket / nuke)
// on the enemy team; likes heal your own fighter.
function drawBattleFighter(x, y, f, color) {
  // avatar head + name + mini HP bar; the dead are greyed out with an X.
  if (f.dead) ctx.globalAlpha = 0.45;
  drawAvatarHead(x, y, 26, f, false);
  ctx.globalAlpha = 1;
  text(trunc(f.nickname || '?', 9), x, y + 52, 21, f.dead ? '#94a3b8' : '#fff');
  ctx.fillStyle = 'rgba(2,6,23,0.72)'; rr(x - 70, y + 64, 140, 12, 6); ctx.fill();
  const frac = Math.max(0, Math.min(1, (f.hp ?? 0) / (f.maxHp || 50)));
  if (frac > 0) { ctx.fillStyle = frac > 0.5 ? '#4ade80' : frac > 0.25 ? '#facc15' : '#ef4444'; rr(x - 70, y + 64, Math.max(12, 140 * frac), 12, 6); ctx.fill(); }
  if (f.dead) text('✕', x, y + 8, 36, '#f87171');
}
function drawBattle() {
  const bt = state?.battle || {};
  const bg = logoImg(BATTLE_BG);
  if (bg) ctx.drawImage(bg, 0, 0, W, H);
  else { ctx.fillStyle = '#1e293b'; ctx.fillRect(0, 240, W, H - 240); }
  const remain = timeRemaining();
  const tStr = remain != null && state?.round?.active ? ` • ⏱ ${fmtMMSS(remain)}` : '';
  ctx.fillStyle = 'rgba(2,6,23,0.88)'; rr(24, 250, 1032, 64, 32); ctx.fill();
  text(bt.phase === 'brawl' ? `💥 တိုက်ပွဲကွင်း — 🔴 ${bt.kills?.a ?? 0}  :  ${bt.kills?.b ?? 0} 🔵${tStr}` : bt.phase === 'finished' ? '💥 တိုက်ပွဲကွင်း ပြီးသွားပါပြီ!' : '💥 တိုက်ပွဲကွင်း — "1" = အသင်း A 🔴 • "2" = အသင်း B 🔵', 540, 294, 34, '#fff');
  // Team labels over each half.
  text('🔴 အသင်း A', 270, 380, 36, '#fca5a5');
  text('🔵 အသင်း B', 810, 380, 36, '#93c5fd');
  const aCols = [110, 290, 470], bCols = [610, 790, 970], rows = [1150, 1350, 1550, 1750];
  (bt.teamA || []).slice(0, 12).forEach((f, i) => drawBattleFighter(aCols[i % 3], rows[Math.floor(i / 3)], f, '#ef4444'));
  (bt.teamB || []).slice(0, 12).forEach((f, i) => drawBattleFighter(bCols[i % 3], rows[Math.floor(i / 3)], f, '#3b82f6'));
  // Winner banner.
  if (bt.phase === 'finished' && bt.winner) {
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    ctx.strokeStyle = '#facc15'; ctx.lineWidth = 4; rr(140, 880, 800, 130, 24); ctx.stroke();
    text(`🏆 အသင်း ${bt.winner === 'a' ? 'A 🔴' : 'B 🔵'} နိုင်သွားပါပြီ!`, 540, 945, 52, '#fde68a');
  } else if (bt.phase === 'finished' && !bt.winner) {
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    text('🤝 သရေကျသွားပါပြီ!', 540, 945, 44, '#fff');
  }
  text('"1" = A ဝင်ပါ • "2" = B ဝင်ပါ • Gift = လက်နက်ကြီး ပစ် • Like = ကုသပါ', 540, 1890, 26, '#fff');
}

// --------------------------------------------------------------- gamelist
// Interactive Game List — the menu scene. Viewers vote 1-15 for the next
// game; the host picks the winner from the dashboard. Votes reset every
// time the menu opens (server-side, in setGame). The 15 games are grouped
// into 6 categories; each card carries its category tag (color + short
// name) so the grouping reads at a glance.
// ------------------------------------------------------------------- v24 ---
// Horse Racing — 5 country lanes up the dirt track. Horses race UP the
// image (start ~y 1780, finish ~y 900); lanes converge toward the finish.
const HORSE_BG = '/assets/horse-bg.jpg';
const TOWER_BG = '/assets/tower-bg.jpg';
const FOOTBALL_BG = '/assets/football-bg.jpg';
const SNAKE_BG = '/assets/snake-bg.jpg';
const MATH_BG = '/assets/math-bg.jpg';
const STAIRS_BG = '/assets/stairs-bg.jpg';
const TIGHTROPE_BG = '/assets/tightrope-bg.jpg';
const BLOB_BG = '/assets/blob-bg.jpg';
const PIMPLE_BG = '/assets/pimple-bg.jpg';
function drawHorse() {
  const hs = state?.horse || {};
  const bg = logoImg(HORSE_BG);
  if (bg) ctx.drawImage(bg, 0, 0, W, H);
  else { ctx.fillStyle = '#78350f'; ctx.fillRect(0, 240, W, H - 240); }
  const remain = timeRemaining();
  const tStr = remain != null && state?.round?.active ? ` • ⏱ ${fmtMMSS(remain)}` : '';
  ctx.fillStyle = 'rgba(2,6,23,0.88)'; rr(24, 250, 1032, 64, 32); ctx.fill();
  text(hs.phase === 'countdown' ? '🏇 မြင်းပြိုင်ပွဲ — 1–5 နဲ့ မြင်း ရွေးပါ! မကြာခင် စပြေးမယ်!' : hs.phase === 'racing' ? `🏇 မြင်းပြိုင်ပွဲ — ပြိုင်နေပြီ!${tStr}` : hs.phase === 'finished' ? '🏇 မြင်းပြိုင်ပွဲ ပြီးသွားပါပြီ!' : '🏇 မြင်းပြိုင်ပွဲ — "1"–"5" နဲ့ မြင်း ရွေးပါ!', 540, 294, 34, '#fff');
  const lanes = hs.lanes || [];
  const best = Math.max(0, ...lanes.map((o) => o.pos || 0));
  text('🏁 ပန်းတိုင်', 540, 845, 30, '#fff');
  // 5 perspective dirt lanes (never overlapping the center rail at x=540)
  const laneXStart = [85, 295, 455, 675, 920];
  const laneXEnd = [445, 488, 520, 568, 615];
  const nowH = Date.now();
  lanes.forEach((l, i) => {
    const pos = Math.max(0, Math.min(100, l.pos || 0));
    const p = pos / 100;
    const x0 = laneXStart[i] ?? (100 + i * 210);
    const x1 = laneXEnd[i] ?? (450 + i * 42);
    const x = x0 + (x1 - x0) * p;
    const gallop = hs.phase === 'racing' ? Math.abs(Math.sin(nowH * 0.015 + i * 1.1)) * -8 : 0;
    const y = 1760 - p * 885 + gallop;
    const sc = 1 - p * 0.42;
    const leader = hs.phase === 'racing' && pos > 0 && pos === best;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(sc, sc);
    ctx.fillStyle = leader ? '#facc15' : (l.color || '#f59e0b');
    ctx.beginPath(); ctx.arc(0, 0, 44, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(2,6,23,0.85)';
    ctx.beginPath(); ctx.arc(0, 0, 36, 0, Math.PI * 2); ctx.fill();
    text('🐎', 0, 14, 40, '#fff');
    fitText(`${l.flag || ''} ${l.name || ''}`, 0, 74, 22, '#fff', 160);
    text(`${Math.floor(pos)}%`, 0, -56, 24, '#fde68a');
    ctx.restore();
  });
  if (hs.phase === 'finished' && hs.winner !== null && hs.winner !== undefined) {
    const wl = lanes[hs.winner];
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    ctx.strokeStyle = '#facc15'; ctx.lineWidth = 4; rr(140, 880, 800, 130, 24); ctx.stroke();
    text(`🏆 ${wl?.flag || ''} ${wl?.name || ''} မြင်း နိုင်သွားပါပြီ!`, 540, 945, 48, '#fde68a');
  } else if (hs.phase === 'finished') {
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    text('🤝 သရေကျသွားပါပြီ!', 540, 945, 44, '#fff');
  }
  text('"1"–"5" = မြင်း ရွေးပါ • Like = ကိုယ့်မြင်း တွန်း • Gift = ကိုယ့်မြင်း အမြန်ပြေး', 540, 1890, 26, '#fff');
}

// Tower Battle — two towers, one front line. The line starts in the middle
// (50); side A pushes it right toward B's tower, B pushes it left. Tower
// HP = the line's distance from that tower (A HP = pos, B HP = 100 - pos).
function drawTower() {
  const tw = state?.tower || {};
  const bg = logoImg(TOWER_BG);
  if (bg) ctx.drawImage(bg, 0, 0, W, H);
  else { ctx.fillStyle = '#1e293b'; ctx.fillRect(0, 240, W, H - 240); }
  const remain = timeRemaining();
  const tStr = remain != null && state?.round?.active ? ` • ⏱ ${fmtMMSS(remain)}` : '';
  const pos = tw.pos ?? 50;
  ctx.fillStyle = 'rgba(2,6,23,0.88)'; rr(24, 250, 1032, 64, 32); ctx.fill();
  text(tw.phase === 'fighting' ? `🗼 မျှော်စင်တိုက်ပွဲ — မျှော်စင် ဖြိုဖို့ တွန်းပါ!${tStr}` : tw.phase === 'finished' ? '🗼 မျှော်စင်တိုက်ပွဲ ပြီးသွားပါပြီ!' : '🗼 မျှော်စင်တိုက်ပွဲ — "1" / "2" နဲ့ အသင်း ရွေးပါ!', 540, 294, 34, '#fff');
  // tower names + HP bars (left = A, right = B)
  fitText(tw.names?.a || 'အသင်း A', 190, 372, 32, '#fff', 320);
  fitText(tw.names?.b || 'အသင်း B', 890, 372, 32, '#fff', 320);
  ctx.fillStyle = 'rgba(255,255,255,0.18)'; rr(60, 392, 260, 26, 13); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.18)'; rr(760, 392, 260, 26, 13); ctx.fill();
  ctx.fillStyle = '#ef4444'; rr(60, 392, Math.max(26, 260 * (pos / 100)), 26, 13); ctx.fill();
  ctx.fillStyle = '#3b82f6'; rr(760 + 260 * (pos / 100), 392, Math.max(26, 260 * ((100 - pos) / 100)), 26, 13); ctx.fill();
  text(`${Math.round(pos)}`, 190, 452, 28, '#fca5a5');
  text(`${100 - Math.round(pos)}`, 890, 452, 28, '#93c5fd');
  // front line — the battle marker marches between the towers
  const mx = 170 + pos * 7.4;
  ctx.fillStyle = 'rgba(2,6,23,0.7)'; rr(mx - 90, 960, 180, 64, 32); ctx.fill();
  text('⚔️', mx, 1006, 44, '#fff');
  text('ရှေ့တန်း', mx, 1040, 22, '#fde68a');
  if (tw.phase === 'finished' && tw.winner) {
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    ctx.strokeStyle = '#facc15'; ctx.lineWidth = 4; rr(140, 880, 800, 130, 24); ctx.stroke();
    text(`🏆 ${tw.names?.[tw.winner] || ''} နိုင်သွားပါပြီ!`, 540, 945, 48, '#fde68a');
  } else if (tw.phase === 'finished') {
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    text('🤝 သရေကျသွားပါပြီ!', 540, 945, 44, '#fff');
  }
  text('"1" = အသင်း A • "2" = အသင်း B • Like/Gift = ရှေ့တန်း တွန်းပါ', 540, 1890, 26, '#fff');
}

// Football Push — one ball between two goals. Side A pushes up (far goal),
// side B pushes down (near goal); first to 3 goals wins.
function drawFootball() {
  const fb = state?.football || {};
  const bg = logoImg(FOOTBALL_BG);
  if (bg) ctx.drawImage(bg, 0, 0, W, H);
  else { ctx.fillStyle = '#14532d'; ctx.fillRect(0, 240, W, H - 240); }
  const remain = timeRemaining();
  const tStr = remain != null && state?.round?.active ? ` • ⏱ ${fmtMMSS(remain)}` : '';
  const pos = fb.pos ?? 50;
  ctx.fillStyle = 'rgba(2,6,23,0.88)'; rr(24, 250, 1032, 64, 32); ctx.fill();
  text(fb.phase === 'playing' ? `⚽ ဘောလုံးတွန်းပွဲ — အသင်း A ${fb.goals?.a ?? 0} : ${fb.goals?.b ?? 0} အသင်း B${tStr}` : fb.phase === 'goal' ? `⚽ ဂိုးးး! အသင်း A ${fb.goals?.a ?? 0} : ${fb.goals?.b ?? 0} အသင်း B` : fb.phase === 'finished' ? '⚽ ဘောလုံးတွန်းပွဲ ပြီးသွားပါပြီ!' : '⚽ ဘောလုံးတွန်းပွဲ — "1" အပေါ် / "2" အောက် တွန်းပါ!', 540, 294, 34, '#fff');
  // the ball rides up/down the pitch (near goal bottom, far goal top)
  const bx = 540 + Math.sin(Date.now() / 700) * 12;
  const by = 1850 - pos * 8;
  ctx.fillStyle = 'rgba(2,6,23,0.55)'; ctx.beginPath(); ctx.ellipse(bx, by + 34, 40, 12, 0, 0, Math.PI * 2); ctx.fill();
  text('⚽', bx, by + 22, 72, '#fff');
  text(`${Math.round(pos)}`, bx, by - 48, 26, '#fde68a');
  if (fb.phase === 'finished' && fb.winner) {
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    ctx.strokeStyle = '#facc15'; ctx.lineWidth = 4; rr(140, 880, 800, 130, 24); ctx.stroke();
    text(`🏆 အသင်း ${fb.winner === 'a' ? 'A' : 'B'} နိုင်သွားပါပြီ! (${fb.goals?.a ?? 0}–${fb.goals?.b ?? 0})`, 540, 945, 46, '#fde68a');
  } else if (fb.phase === 'finished') {
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    text('🤝 သရေကျသွားပါပြီ!', 540, 945, 44, '#fff');
  }
  text('"1" = အပေါ်ဂိုး တွန်း • "2" = အောက်ဂိုး တွန်း • ၃ ဂိုး အရင် သွင်းသူ နိုင်', 540, 1890, 26, '#fff');
}

// Snake — the snake moves on its own across an 8x15 grid; chat drops
// apples (grow + score) or bombs (shrink 2). Length 0 = the snake dies.
function drawSnake() {
  const sn = state?.snake || {};
  const bg = logoImg(SNAKE_BG);
  if (bg) ctx.drawImage(bg, 0, 0, W, H);
  else { ctx.fillStyle = '#14532d'; ctx.fillRect(0, 240, W, H - 240); }
  const remain = timeRemaining();
  const tStr = remain != null && state?.round?.active ? ` • ⏱ ${fmtMMSS(remain)}` : '';
  ctx.fillStyle = 'rgba(2,6,23,0.88)'; rr(24, 250, 1032, 64, 32); ctx.fill();
  text(sn.phase === 'playing' ? `🐍 မြွေ — ပန်းသီး ${sn.score ?? 0} လုံး${tStr}` : sn.phase === 'finished' ? '🐍 မြွေ ပွဲပြီးပါပြီ!' : '🐍 မြွေ — "apple" နဲ့ ပန်းသီး ပေး၊ "bomb" နဲ့ ဗုံး ချ!', 540, 294, 34, '#fff');
  const OX = 40, OY = 40, CW = 125, CH = 128;
  const cell = (c, r) => [OX + c * CW + CW / 2, OY + r * CH + CH / 2];
  // apples + bombs
  for (const a of sn.apples || []) { const [x, y] = cell(a.col, a.row); text('🍎', x, y + 16, 48, '#fff'); }
  for (const b of sn.bombs || []) { const [x, y] = cell(b.col, b.row); text('💣', x, y + 16, 48, '#fff'); }
  // the snake — head dark with eyes, body green
  (sn.body || []).forEach(([c, r], i) => {
    const [x, y] = cell(c, r);
    ctx.fillStyle = i === 0 ? '#166534' : '#22c55e';
    ctx.beginPath(); ctx.arc(x, y, i === 0 ? 52 : 46, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2; ctx.stroke();
    if (i === 0) {
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(x - 18, y - 12, 9, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(x + 18, y - 12, 9, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath(); ctx.arc(x - 18, y - 12, 4, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(x + 18, y - 12, 4, 0, Math.PI * 2); ctx.fill();
    }
  });
  const top = Object.values(sn.fed || {}).sort((a, b) => b.n - a.n)[0];
  if (top) text(`🍎 ပန်းသီး အများဆုံး ကျွေးသူ — ${trunc(top.nickname, 12)} (${top.n})`, 540, 1842, 26, '#fde68a');
  if (sn.phase === 'finished' && sn.winner) {
    const wp = sn.fed?.[sn.winner];
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    ctx.strokeStyle = '#facc15'; ctx.lineWidth = 4; rr(140, 880, 800, 130, 24); ctx.stroke();
    text(`🏆 ${trunc(wp?.nickname || 'တစ်ယောက်', 12)} နိုင်သွားပါပြီ!`, 540, 945, 48, '#fde68a');
  } else if (sn.phase === 'finished') {
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    text('🐍 မြွေ သေသွားပါပြီ!', 540, 945, 44, '#fff');
  }
  text('"apple" = ပန်းသီး • "bomb" = ဗုံး • ပန်းသီး အများဆုံး ကျွေးသူ နိုင်', 540, 1890, 26, '#fff');
}

// Math Race — 10 questions on the chalkboard, 4 options A/B/C/D, 15s each.
function drawMath() {
  const mt = state?.math || {};
  const bg = logoImg(MATH_BG);
  if (bg) ctx.drawImage(bg, 0, 0, W, H);
  else { ctx.fillStyle = '#14532d'; ctx.fillRect(0, 240, W, H - 240); }
  const remain = timeRemaining();
  const tStr = remain != null && state?.round?.active ? ` • ⏱ ${fmtMMSS(remain)}` : '';
  ctx.fillStyle = 'rgba(2,6,23,0.88)'; rr(24, 250, 1032, 64, 32); ctx.fill();
  text(mt.phase === 'answering' ? `🧮 သင်္ချာပြိုင်ပွဲ — မေးခွန်း ${(mt.qIndex ?? 0) + 1}/10${tStr}` : mt.phase === 'finished' ? '🧮 သင်္ချာပြိုင်ပွဲ ပြီးသွားပါပြီ!' : '🧮 သင်္ချာပြိုင်ပွဲ — A / B / C / D နဲ့ ဖြေပါ!', 540, 294, 34, '#fff');
  const q = mt.q;
  if (q) {
    text(`${q.a} ${q.op} ${q.b} = ?`, 540, 560, 96, '#fff');
    const letters = ['A', 'B', 'C', 'D'];
    q.options.forEach((opt, i) => {
      const col = i % 2, row = Math.floor(i / 2);
      const x = 140 + col * 420, y = 720 + row * 200;
      ctx.fillStyle = 'rgba(2,6,23,0.72)'; rr(x, y, 380, 150, 20); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 2; rr(x, y, 380, 150, 20); ctx.stroke();
      ctx.fillStyle = '#facc15'; ctx.beginPath(); ctx.arc(x + 52, y + 75, 30, 0, Math.PI * 2); ctx.fill();
      text(letters[i], x + 52, y + 86, 34, '#1e1b4b');
      text(String(opt), x + 230, y + 90, 56, '#fff');
    });
  } else {
    text('မေးခွန်း လာတော့မယ်…', 540, 560, 56, '#fde68a');
  }
  const top3 = Object.entries(mt.scores || {}).sort((a, b) => b[1].points - a[1].points).slice(0, 3);
  if (top3.length) {
    ctx.fillStyle = 'rgba(2,6,23,0.7)'; rr(140, 1200, 800, 110, 20); ctx.fill();
    text(`🏆 ${top3.map(([uid, s]) => `${trunc(s.nickname, 8)} ${s.points}`).join('  •  ')}`, 540, 1268, 30, '#fde68a');
  }
  if (mt.phase === 'finished' && mt.winner) {
    const wp = mt.scores?.[mt.winner];
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    ctx.strokeStyle = '#facc15'; ctx.lineWidth = 4; rr(140, 880, 800, 130, 24); ctx.stroke();
    text(`🏆 ${trunc(wp?.nickname || 'တစ်ယောက်', 12)} နိုင်သွားပါပြီ!`, 540, 945, 48, '#fde68a');
  } else if (mt.phase === 'finished') {
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    text('🤝 သရေကျသွားပါပြီ!', 540, 945, 44, '#fff');
  }
  text('A / B / C / D လို့ ရိုက်ပြီး ဖြေပါ • ၁၀ မေးခွန်း • အမှန် အများဆုံး နိုင်', 540, 1890, 26, '#fff');
}

// Stair Climb 1000 — one shared climber up the spiral tower. Chat helps
// ("up") or wrecks ("down"); likes/gifts lift them. Reach 1000 to win.
function drawStairs() {
  const st = state?.stairs || {};
  const bg = logoImg(STAIRS_BG);
  if (bg) ctx.drawImage(bg, 0, 0, W, H);
  else { ctx.fillStyle = '#334155'; ctx.fillRect(0, 240, W, H - 240); }
  const remain = timeRemaining();
  const tStr = remain != null && state?.round?.active ? ` • ⏱ ${fmtMMSS(remain)}` : '';
  const height = st.height ?? 0;
  ctx.fillStyle = 'rgba(2,6,23,0.88)'; rr(24, 250, 1032, 64, 32); ctx.fill();
  text(st.phase === 'climbing' ? `🪜 လှေကားတက် — ${height}/1000 လှေကား${tStr}` : st.phase === 'finished' ? '🪜 လှေကားတက် ပွဲပြီးပါပြီ!' : '🪜 လှေကားတက် ၁၀၀၀ — "up" လို့ ရိုက်ပြီး တက်ကူပါ!', 540, 294, 34, '#fff');
  // height bar on the left
  ctx.fillStyle = 'rgba(255,255,255,0.18)'; rr(56, 400, 36, 1300, 18); ctx.fill();
  ctx.fillStyle = '#facc15'; rr(56, 400 + 1300 * (1 - height / 1000), 36, Math.max(36, 1300 * (height / 1000)), 18); ctx.fill();
  text(`${height}`, 74, 1740, 28, '#fde68a');
  text('1000', 74, 380, 26, '#fff');
  // the climber spirals up the tower as they climb
  const cx = 540 + Math.sin(height / 100) * 120;
  const cy = 1780 - height * 1.5;
  ctx.fillStyle = 'rgba(2,6,23,0.55)'; ctx.beginPath(); ctx.ellipse(cx, cy + 40, 36, 10, 0, 0, Math.PI * 2); ctx.fill();
  text('🧗', cx, cy + 22, 72, '#fff');
  const top = Object.values(st.ups || {}).sort((a, b) => b.ups - a.ups)[0];
  if (top) text(`⬆️ တက်အကူဆုံး — ${trunc(top.nickname, 12)} (${top.ups})`, 540, 1842, 26, '#fde68a');
  if (st.phase === 'finished' && st.winner) {
    const wp = st.ups?.[st.winner];
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    ctx.strokeStyle = '#facc15'; ctx.lineWidth = 4; rr(140, 880, 800, 130, 24); ctx.stroke();
    text(`🏆 ${trunc(wp?.nickname || 'တစ်ယောက်', 12)} လှေကား ၁၀၀၀ တက်နိုင်သွားပါပြီ!`, 540, 945, 42, '#fde68a');
  } else if (st.phase === 'finished') {
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    text(`🪜 ${height}/1000 လှေကား ရောက်ခဲ့တယ်!`, 540, 945, 44, '#fff');
  }
  text('"up" = တက် • "down" = ဆင်း • Like/Gift = တက်ကူပါ', 540, 1890, 26, '#fff');
}

// Tightrope — the walker crosses left→right on his own; wind drifts the
// balance, chat steadies left/right, likes/gifts steady toward centre.
function drawTightrope() {
  const tr = state?.tightrope || {};
  const bg = logoImg(TIGHTROPE_BG);
  if (bg) ctx.drawImage(bg, 0, 0, W, H);
  else { ctx.fillStyle = '#7c2d12'; ctx.fillRect(0, 240, W, H - 240); }
  const remain = timeRemaining();
  const tStr = remain != null && state?.round?.active ? ` • ⏱ ${fmtMMSS(remain)}` : '';
  const progress = tr.progress ?? 0;
  const balance = tr.balance ?? 0;
  ctx.fillStyle = 'rgba(2,6,23,0.88)'; rr(24, 250, 1032, 64, 32); ctx.fill();
  text(tr.phase === 'walking' ? `🪢 ကြိုးတန်းလမ်းလျှောက် — ${progress}% ဖြတ်ပြီးပြီ${tStr}` : tr.phase === 'finished' ? '🪢 ကြိုးတန်းလမ်းလျှောက် ပွဲပြီးပါပြီ!' : '🪢 ကြိုးတန်းလမ်းလျှောက် — "ဘယ်" / "ညာ" နဲ့ ထိန်းပါ!', 540, 294, 34, '#fff');
  // balance meter (centre = steady, edges = fall)
  ctx.fillStyle = 'rgba(255,255,255,0.18)'; rr(240, 360, 600, 26, 13); ctx.fill();
  ctx.fillStyle = '#22c55e'; rr(240, 360, 600, 26, 13); ctx.fill();
  ctx.fillStyle = '#ef4444'; rr(240, 360, 60, 26, 13); ctx.fill();
  ctx.fillStyle = '#ef4444'; rr(780, 360, 60, 26, 13); ctx.fill();
  const bx = 540 + balance * 6;
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(bx, 373, 18, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 3; ctx.stroke();
  text('⚖️ ဟန်ချက်', 540, 430, 26, '#fff');
  // progress bar
  ctx.fillStyle = 'rgba(255,255,255,0.18)'; rr(140, 470, 800, 22, 11); ctx.fill();
  ctx.fillStyle = '#facc15'; rr(140, 470, Math.max(22, 800 * (progress / 100)), 22, 11); ctx.fill();
  // the rope (sagging curve between the two poles)
  ctx.strokeStyle = '#d6a05a'; ctx.lineWidth = 6;
  // the rope (sagging curve between the two poles) — endpoints sit on
  // the bg poles: left pole centre x~150, right pole centre x~890
  // (v2 bg has NO painted rope, so this is the only rope).
  ctx.beginPath(); ctx.moveTo(150, 350); ctx.quadraticCurveTo(540, 890, 890, 350); ctx.stroke();
  // the walker — tilts with the balance
  const wx = 150 + progress * 7.4;
  const wy = 350 + 270 * (1 - Math.pow((wx - 520) / 370, 2));
  ctx.save();
  ctx.translate(wx, wy);
  ctx.rotate(balance * 0.02);
  ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 7; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(0, -52, 20, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, -32); ctx.lineTo(0, 22); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, -18); ctx.lineTo(-34, -34); ctx.moveTo(0, -18); ctx.lineTo(34, -34); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, 22); ctx.lineTo(-18, 52); ctx.moveTo(0, 22); ctx.lineTo(18, 52); ctx.stroke();
  ctx.restore();
  text('🎪', 540, 1690, 48, '#fff');
  const top = Object.values(tr.steadied || {}).sort((a, b) => b.n - a.n)[0];
  if (top) text(`⚖️ ထိန်းအကူဆုံး — ${trunc(top.nickname, 12)} (${top.n})`, 540, 1842, 26, '#fde68a');
  if (tr.phase === 'finished' && tr.crossed) {
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    ctx.strokeStyle = '#facc15'; ctx.lineWidth = 4; rr(140, 880, 800, 130, 24); ctx.stroke();
    text('🏆 ကြိုးတန်း ဖြတ်နိုင်သွားပါပြီ!', 540, 945, 48, '#fde68a');
  } else if (tr.phase === 'finished') {
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    text(`🪢 ပြုတ်ကျသွားပါပြီ — ${progress}% ရောက်ခဲ့တယ်!`, 540, 945, 44, '#fff');
  }
  text('"ဘယ်" = ဘယ်ထိန်း • "ညာ" = ညာထိန်း • Like/Gift = တည်ငြိမ်အောင် ကူပါ', 540, 1890, 26, '#fff');
}

// Blob Brawl — every chatter is a saw-blade blob in the pit. Lunges, likes
// and gift saws wear the others down; last blob standing wins.
const BLOB_COLORS = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#ec4899', '#14b8a6', '#f97316', '#84cc16', '#06b6d4', '#e879f9', '#f43f5e'];
function drawBlob() {
  const bl = state?.blob || {};
  const bg = logoImg(BLOB_BG);
  if (bg) ctx.drawImage(bg, 0, 0, W, H);
  else { ctx.fillStyle = '#0d9488'; ctx.fillRect(0, 240, W, H - 240); }
  const remain = timeRemaining();
  const tStr = remain != null && state?.round?.active ? ` • ⏱ ${fmtMMSS(remain)}` : '';
  const blobs = bl.blobs || [];
  const alive = blobs.filter((b) => b.hp > 0);
  ctx.fillStyle = 'rgba(2,6,23,0.88)'; rr(24, 250, 1032, 64, 32); ctx.fill();
  text(bl.phase === 'brawl' ? `🫧 ဘလော့ဗ်တိုက်ပွဲ — ${alive.length} ကောင် ကျန်တယ်!${tStr}` : bl.phase === 'finished' ? '🫧 ဘလော့ဗ်တိုက်ပွဲ ပြီးသွားပါပြီ!' : `🫧 ဘလော့ဗ်တိုက်ပွဲ — "join" လို့ ရေးပြီး ဝင်ပါ! (${blobs.length} ကောင်)`, 540, 294, 34, '#fff');
  blobs.forEach((b, i) => {
    const r = 34 + (b.size || 0) * 3;
    const color = BLOB_COLORS[i % BLOB_COLORS.length];
    const dead = b.hp <= 0;
    ctx.globalAlpha = dead ? 0.35 : 1;
    // saw teeth around the rim
    ctx.fillStyle = color;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(b.x + Math.cos(a) * (r - 4), b.y + Math.sin(a) * (r - 4));
      ctx.lineTo(b.x + Math.cos(a - 0.14) * (r + 12), b.y + Math.sin(a - 0.14) * (r + 12));
      ctx.lineTo(b.x + Math.cos(a + 0.14) * (r + 12), b.y + Math.sin(a + 0.14) * (r + 12));
      ctx.closePath(); ctx.fill();
    }
    ctx.beginPath(); ctx.arc(b.x, b.y, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath(); ctx.arc(b.x - r * 0.35, b.y - r * 0.2, 5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(b.x + r * 0.35, b.y - r * 0.2, 5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(b.x, b.y + r * 0.3, r * 0.3, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    // name + HP bar
    fitText(trunc(b.nickname || '?', 9), b.x, b.y + r + 24, 21, '#fff', 140);
    ctx.fillStyle = 'rgba(255,255,255,0.18)'; rr(b.x - 50, b.y + r + 34, 100, 10, 5); ctx.fill();
    if (b.hp > 0) { ctx.fillStyle = b.hp > 25 ? '#4ade80' : '#f87171'; rr(b.x - 50, b.y + r + 34, Math.max(10, 100 * (b.hp / (b.maxHp || 50))), 10, 5); ctx.fill(); }
    ctx.globalAlpha = 1;
  });
  if (bl.phase === 'finished' && bl.winner) {
    const wp = blobs.find((b) => b.uid === bl.winner);
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    ctx.strokeStyle = '#facc15'; ctx.lineWidth = 4; rr(140, 880, 800, 130, 24); ctx.stroke();
    text(`🏆 ${trunc(wp?.nickname || 'တစ်ယောက်', 12)} နိုင်သွားပါပြီ!`, 540, 945, 48, '#fde68a');
  } else if (bl.phase === 'finished') {
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    text('🤝 သရေကျသွားပါပြီ!', 540, 945, 44, '#fff');
  }
  text('"join" = ဝင်ပါ • "hit" = တိုက် • Gift = လှည့်တိုက် (saw)', 540, 1890, 26, '#fff');
}

// Pimple Popper — gifts grow pimples on the skin (max 24); comment "pop"
// pops one. Most pops in 120s wins.
function drawPimple() {
  const pm = state?.pimple || {};
  const bg = logoImg(PIMPLE_BG);
  if (bg) ctx.drawImage(bg, 0, 0, W, H);
  else { ctx.fillStyle = '#fda4af'; ctx.fillRect(0, 240, W, H - 240); }
  const remain = timeRemaining();
  const tStr = remain != null && state?.round?.active ? ` • ⏱ ${fmtMMSS(remain)}` : '';
  const pimples = pm.pimples || [];
  ctx.fillStyle = 'rgba(2,6,23,0.88)'; rr(24, 250, 1032, 64, 32); ctx.fill();
  text(pm.phase === 'popping' ? `🫧 ဝက်ခြံဖောက်ပွဲ — ဝက်ခြံ ${pimples.length} လုံး${tStr}` : pm.phase === 'finished' ? '🫧 ဝက်ခြံဖောက်ပွဲ ပြီးသွားပါပြီ!' : '🫧 ဝက်ခြံဖောက်ပွဲ — Gift ပို့ရင် ဝက်ခြံ ပေါက်မယ်!', 540, 294, 34, '#fff');
  for (const p of pimples) {
    ctx.fillStyle = '#dc2626';
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fca5a5';
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 0.55, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fef3c7';
    ctx.beginPath(); ctx.arc(p.x - p.r * 0.25, p.y - p.r * 0.25, p.r * 0.2, 0, Math.PI * 2); ctx.fill();
  }
  if (!pimples.length && pm.phase === 'popping') text('Gift ပို့ပြီး ဝက်ခြံ ပေါက်အောင် လုပ်ပါ! 🎁', 540, 1000, 36, '#fff');
  const top3 = Object.entries(pm.pops || {}).sort((a, b) => b[1].pops - a[1].pops).slice(0, 3);
  if (top3.length) {
    ctx.fillStyle = 'rgba(2,6,23,0.7)'; rr(140, 1760, 800, 64, 20); ctx.fill();
    text(`🏆 ${top3.map(([uid, s]) => `${trunc(s.nickname, 8)} ${s.pops}`).join('  •  ')}`, 540, 1802, 28, '#fde68a');
  }
  if (pm.phase === 'finished' && pm.winner) {
    const wp = pm.pops?.[pm.winner];
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    ctx.strokeStyle = '#facc15'; ctx.lineWidth = 4; rr(140, 880, 800, 130, 24); ctx.stroke();
    text(`🏆 ${trunc(wp?.nickname || 'တစ်ယောက်', 12)} ဝက်ခြံ ${wp?.pops ?? 0} လုံး ဖောက်နိုင်သွားပါပြီ!`, 540, 945, 44, '#fde68a');
  } else if (pm.phase === 'finished') {
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    text('🤝 သရေကျသွားပါပြီ!', 540, 945, 44, '#fff');
  }
  text('Gift = ဝက်ခြံ ပေါက် • "pop" = ဖောက် • အများဆုံး ဖောက်သူ နိုင်', 540, 1890, 26, '#fff');
}

// ------------------------------------------------------------------- tank
// Tank Battle (v25, Livecade rebuild) — free-for-all tanks on a top-down
// pitch. Tanks drive + fire on their own; the leaderboard (top-left, like
// Livecade's THIS ROUND board) ranks by kills; LOW HP DUEL shows when
// exactly 2 tanks remain and both are at <= 30 HP.
const FLIGHT_BG = '/assets/flight-bg.jpg';
const FLIGHT_ATTENDANT = '/assets/flight-attendant.png';
function drawFlight() {
  const fl = state?.flight || {};
  const bg = logoImg(FLIGHT_BG);
  if (bg) ctx.drawImage(bg, 0, 0, W, H);
  else { ctx.fillStyle = '#0f766e'; ctx.fillRect(0, 240, W, H - 240); }
  const boarded = fl.boarded || [];
  const queue = fl.queue || [];
  const phase = fl.phase || 'boarding';
  const dest = fl.dest || 'BALI';
  const destMy = fl.destMy || 'ဘာလီ';
  const flightNo = fl.flightNo || 'SL 921';
  const gate = fl.gate || 'A6';
  const frac = Math.min(1, boarded.length / 50);
  const lb = fl.lastBoard;
  const lbFresh = lb && Date.now() - (lb.ts || lb.at || 0) < 8000;
  // Status pill (on the board art's dark board).
  ctx.fillStyle = 'rgba(2,6,23,0.88)'; rr(24, 250, 1032, 64, 32); ctx.fill();
  text(phase === 'finalcall' ? `📣 FINAL CALL — ${flightNo} ${dest} သို့ ထွက်တော့မယ်!` : phase === 'departed' ? `✈️ လေယာဉ် ${flightNo} ထွက်သွားပါပြီ!` : `✈️ လေယာဉ်စီးခြင်း — ${destMy} သို့ တန်းစီပါ!`, 540, 294, 32, '#fff');
  // Departures board — drawn onto the art's blank dark board.
  text('✈️ DEPARTURES', 540, 352, 24, '#fde68a');
  text(`${dest} · ${destMy}`, 540, 398, 44, '#fff');
  text(`${flightNo}  •  Gate ${gate}`, 540, 442, 28, '#fde68a');
  // Progress bar with the little plane moving along it.
  ctx.fillStyle = 'rgba(2,6,23,0.88)'; rr(24, 468, 1032, 56, 28); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.18)'; rr(48, 490, 740, 12, 6); ctx.fill();
  ctx.fillStyle = '#facc15'; rr(48, 490, Math.max(12, 740 * frac), 12, 6); ctx.fill();
  text('✈️', 48 + 740 * frac, 497, 30, '#fff');
  text(`BOARDED ${boarded.length} / 50`, 1000, 497, 24, '#fff', 'right');
  // Zone chips on the teal wall (CAFÉ = waiting in the queue).
  const eco = boarded.filter((b) => b.zone === 'economy').length;
  const bus = boarded.filter((b) => b.zone === 'business').length;
  const lou = boarded.filter((b) => b.zone === 'lounge').length;
  const zones = [['☕ CAFÉ', queue.length, '#f59e0b'], ['💺 ECONOMY', eco, '#38bdf8'], ['🛋️ BUSINESS', bus, '#a855f7'], ['👑 LOUNGE', lou, '#facc15']];
  zones.forEach(([label, n, color], i) => {
    const x = 24 + i * 258;
    ctx.fillStyle = 'rgba(2,6,23,0.78)'; rr(x, 548, 246, 96, 18); ctx.fill();
    ctx.strokeStyle = color; ctx.lineWidth = 3; rr(x, 548, 246, 96, 18); ctx.stroke();
    text(label, x + 123, 584, 24, '#fff');
    text(`${n} ယောက်`, x + 123, 620, 26, color);
  });
  // Attendant speech bubble — mascot head + welcome line.
  const att = logoImg(FLIGHT_ATTENDANT);
  if (att) {
    ctx.save();
    ctx.beginPath(); ctx.arc(600, 880, 52, 0, Math.PI * 2); ctx.clip();
    ctx.drawImage(att, 300, 250, 700, 700, 548, 828, 104, 104);
    ctx.restore();
    ctx.lineWidth = 3; ctx.strokeStyle = '#fff';
    ctx.beginPath(); ctx.arc(600, 880, 52, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.fillStyle = '#fff'; rr(668, 828, 388, 108, 20); ctx.fill();
  ctx.beginPath(); ctx.moveTo(668, 872); ctx.lineTo(640, 888); ctx.lineTo(668, 904); ctx.closePath(); ctx.fill();
  fitText(lb ? `${trunc(lb.nickname || 'တစ်ယောက်', 10)} Welcome aboard! 💖` : 'Welcome aboard! ✈️', 862, 872, 26, '#0f172a', 360);
  text(`Gate ${gate} · ${flightNo}`, 862, 908, 22, '#475569');
  // Boarding pass popup — the latest boarding, 8s on screen.
  if (lbFresh) {
    ctx.fillStyle = '#fff'; rr(140, 800, 800, 320, 24); ctx.fill();
    ctx.strokeStyle = '#0f766e'; ctx.lineWidth = 4; rr(140, 800, 800, 320, 24); ctx.stroke();
    text('✈️ BOARDING PASS', 540, 848, 30, '#0f172a');
    drawAvatarHead(250, 950, 52, lb);
    fitText(trunc(lb.nickname || 'တစ်ယောက်', 12), 330, 940, 32, '#0f172a', 300, 'left');
    text(`Seat ${lb.seat || '—'} · ${lb.zone === 'lounge' ? 'LOUNGE' : lb.zone === 'business' ? 'Business' : 'Economy'}`, 330, 982, 26, '#475569', 'left');
    text(`${lb.flightNo || flightNo}  •  ${lb.dest || dest}  •  Gate ${lb.gate || gate}`, 540, 1060, 26, '#0f172a');
    ctx.save();
    ctx.translate(820, 950); ctx.rotate(-0.18);
    ctx.strokeStyle = '#dc2626'; ctx.lineWidth = 4;
    ctx.strokeRect(-90, -28, 180, 56);
    text('BOARDED', 0, 10, 30, '#dc2626');
    ctx.restore();
  }
  if ((phase === 'finalcall' || phase === 'departed') && !lbFresh) {
    const isFc = phase === 'finalcall';
    ctx.fillStyle = isFc ? 'rgba(220,38,38,0.94)' : 'rgba(15,118,110,0.94)';
    rr(60, 820, 960, 140, 24); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; rr(60, 820, 960, 140, 24); ctx.stroke();
    text(isFc ? '📣 FINAL CALL!' : '✈️ လေယာဉ် ထွက်သွားပါပြီ!', 540, 872, 44, '#fff');
    text(isFc ? `${flightNo} ${dest} သို့ · Gate ${gate}` : 'နောက် ခရီးစဉ် မကြာခင် စပါမယ်!', 540, 922, 28, '#fff');
  }
  // Queue — avatar heads walking the red carpet (two rows, up to 16).
  text(`🛫 တန်းစီနေသူများ (${queue.length} ယောက်)`, 540, 1228, 28, '#fff');
  if (!queue.length) text('"me" လို့ ရေးပြီး တန်းစီပါ!', 540, 1360, 30, '#fff');
  else {
    queue.slice(0, 16).forEach((q, i) => {
      const row = i < 8 ? 0 : 1;
      const col = i % 8;
      const x = row === 0 ? 310 + col * 66 : 240 + col * 84;
      const y = row === 0 ? 1300 : 1430;
      drawAvatarHead(x, y, 30, q);
    });
  }
  // Passport bar — the latest boarded viewer's stamps.
  const pp = lb ? fl.passports?.[lb.uid] : null;
  const stamps = pp?.stamps || [];
  ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(24, 1560, 1032, 84, 20); ctx.fill();
  text(stamps.length ? `🛂 PASSPORT ${stamps.length} / 17 — ${trunc(pp.nickname || lb.nickname || '', 10)} • ${stamps.slice(-5).join(' · ')}` : '🛂 PASSPORT 0 / 17 — "me" လို့ ရေးပြီး ပထမဆုံး တံဆိပ်ယူပါ!', 540, 1604, 28, '#fde68a');
  ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(24, 1840, 1032, 64, 20); ctx.fill();
  text('"me" = တန်းစီပါ • Gift = Business / LOUNGE အဆင့်မြှင့်', 540, 1882, 26, '#fff');
}

const TANK_BG = '/assets/tank-bg.jpg';
function drawTank() {
  const tk = state?.tank || {};
  const bg = logoImg(TANK_BG);
  if (bg) ctx.drawImage(bg, 0, 0, W, H);
  else { ctx.fillStyle = '#166534'; ctx.fillRect(0, 240, W, H - 240); }
  const tanks = tk.tanks || [];
  const alive = tanks.filter((t) => t.hp > 0);
  const duel = alive.length === 2 && alive.every((t) => t.hp <= 30);
  const remain = timeRemaining();
  const tStr = remain != null && state?.round?.active ? ` • ⏱ ${fmtMMSS(remain)}` : '';
  ctx.fillStyle = 'rgba(2,6,23,0.88)'; rr(24, 250, 1032, 64, 32); ctx.fill();
  text(duel ? `⚔️ LOW HP DUEL!${tStr}` : tk.phase === 'fighting' ? `🛡️ တင့်ကားတိုက်ပွဲ — ${alive.length} စီး တိုက်နေပြီ!${tStr}` : tk.phase === 'finished' ? '🛡️ တင့်ကားတိုက်ပွဲ ပြီးသွားပါပြီ!' : '🛡️ တင့်ကားတိုက်ပွဲ — "join" လို့ ရေးပြီး တင့်ကား ဝင်ပါ!', 540, 294, 34, '#fff');
  // Leaderboard — top-left board, top 5 by kills (server-computed top5).
  const top5 = tk.top5 || [];
  if (top5.length) {
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(24, 340, 400, 200, 16); ctx.fill();
    ctx.strokeStyle = '#facc15'; ctx.lineWidth = 3; rr(24, 340, 400, 200, 16); ctx.stroke();
    text('🏆 ဒီအချီ', 224, 372, 26, '#fde68a');
    top5.forEach((e, i) => {
      text(`${i + 1}.`, 52, 404 + i * 28, 20, '#fde68a', 'left');
      fitText(trunc(e.nickname || '?', 12), 84, 404 + i * 28, 20, '#fff', 240, 'left');
      text(`💀 ${e.kills ?? 0}`, 400, 404 + i * 28, 20, '#fff', 'right');
    });
  }
  // Air-strike markers (1s) — red ring + 💥 at the strike point.
  const now = Date.now();
  tankStrikes = tankStrikes.filter((s) => now - s.t0 < 1000);
  for (const s of tankStrikes) {
    ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(s.x, s.y, 52, 0, Math.PI * 2); ctx.stroke();
    text('💥', s.x, s.y + 14, 44, '#fff');
  }
  // Tanks — rounded body + barrel aimed at the nearest alive enemy.
  for (const t of tanks) {
    const x = t.x ?? 540, y = t.y ?? 1200;
    if (t.hp <= 0) ctx.globalAlpha = 0.35;
    let ang = -Math.PI / 2;
    let bestD = Infinity;
    for (const o of alive) {
      if (o.uid === t.uid) continue;
      const d = Math.hypot(o.x - x, o.y - y);
      if (d < bestD) { bestD = d; ang = Math.atan2(o.y - y, o.x - x); }
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.fillStyle = t.color || '#4ade80';
    rr(-26, -17, 52, 34, 10); ctx.fill();
    ctx.fillStyle = 'rgba(2,6,23,0.55)';
    rr(-26, -17, 52, 12, 10); ctx.fill();
    ctx.fillStyle = '#1e293b';
    rr(10, -4, 30, 8, 4); ctx.fill(); // barrel
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, 30, 0, Math.PI * 2); ctx.stroke();
    if ((t.powerShots ?? 0) > 0) text('⚡', x, y - 44, 26, '#fff');
    fitText(trunc(t.nickname || '?', 10), x, y + 52, 21, t.hp <= 0 ? '#94a3b8' : '#fff', 120);
    ctx.fillStyle = 'rgba(2,6,23,0.72)'; rr(x - 45, y + 62, 90, 10, 5); ctx.fill();
    const frac = Math.max(0, Math.min(1, (t.hp ?? 0) / (t.maxHp || 100)));
    if (frac > 0) { ctx.fillStyle = frac > 0.5 ? '#4ade80' : frac > 0.25 ? '#facc15' : '#ef4444'; rr(x - 45, y + 62, Math.max(10, 90 * frac), 10, 5); ctx.fill(); }
    if (t.hp <= 0) text('✕', x, y + 8, 36, '#f87171');
    ctx.globalAlpha = 1;
  }
  // Tracers — short gold lines from shooter to target, ~350ms.
  tankTracers = tankTracers.filter((s) => now - s.t0 < 350);
  for (const s of tankTracers) {
    ctx.strokeStyle = 'rgba(253,230,138,0.9)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(s.x1, s.y1); ctx.lineTo(s.x2, s.y2); ctx.stroke();
  }
  // Winner banner.
  if (tk.phase === 'finished' && tk.winner) {
    const wp = tanks.find((t) => t.uid === tk.winner);
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    ctx.strokeStyle = '#facc15'; ctx.lineWidth = 4; rr(140, 880, 800, 130, 24); ctx.stroke();
    text(`🏆 ${trunc(wp?.nickname || 'တစ်ယောက်', 12)} နိုင်သွားပါပြီ! 💀 ${wp?.kills ?? 0} ကောင်`, 540, 945, 44, '#fde68a');
  } else if (tk.phase === 'finished') {
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    text('🤝 သရေကျသွားပါပြီ!', 540, 945, 44, '#fff');
  }
  text('"join" = တင့်ကား ဝင်ပါ • "1" = ပစ် • Gift = power-up • Like = ကုသပါ', 540, 1890, 26, '#fff');
}

const BOSS_BG = '/assets/boss-biloo.jpg';
function drawBoss() {
  const bs = state?.boss || {};
  const bg = logoImg(BOSS_BG);
  const now = Date.now();
  // The boss art fills the frame; a roar shakes it briefly.
  const shaking = now < bossShakeUntil;
  const shX = shaking ? (Math.random() * 16 - 8) : 0;
  const shY = shaking ? (Math.random() * 12 - 6) : 0;
  if (bg) ctx.drawImage(bg, shX - 8, shY - 8, W + 16, H + 16);
  else { ctx.fillStyle = '#1e1b4b'; ctx.fillRect(0, 240, W, H - 240); }
  const remain = timeRemaining();
  const tStr = remain != null && state?.round?.active ? ` • ⏱ ${fmtMMSS(remain)}` : '';
  ctx.fillStyle = 'rgba(2,6,23,0.88)'; rr(24, 250, 1032, 64, 32); ctx.fill();
  text(bs.phase === 'fighting' ? `⚔️ ဘီလူးမင်း Lv.${bs.level ?? 1} ထွက်လာပြီ!${tStr}` : bs.phase === 'celebrating' ? `💥 ဘီလူးမင်း Lv.${bs.level ?? 1} ကျသွားပြီ!` : bs.phase === 'finished' ? '⚔️ ဘီလူးတိုက်ပွဲ ပြီးသွားပါပြီ!' : '⚔️ ဘီလူးတိုက်ပွဲ — "တိုက်" လို့ ရေးပြီး ဖျားပါ!', 540, 294, 34, '#fff');
  // Boss HP bar — big bar under the status pill.
  const frac = Math.max(0, Math.min(1, (bs.hp ?? 0) / (bs.maxHp || 1000)));
  ctx.fillStyle = 'rgba(2,6,23,0.72)'; rr(140, 340, 800, 34, 17); ctx.fill();
  if (frac > 0) { ctx.fillStyle = frac > 0.5 ? '#ef4444' : frac > 0.25 ? '#f97316' : '#dc2626'; rr(140, 340, Math.max(34, 800 * frac), 34, 17); ctx.fill(); }
  text(`❤️ ${bs.hp ?? 0} / ${bs.maxHp ?? 0}`, 540, 392, 26, '#fff');
  // Damage leaderboard — bottom-left board over the stone platform.
  const top5 = bs.top5 || [];
  if (top5.length) {
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(24, 1560, 400, 200, 16); ctx.fill();
    ctx.strokeStyle = '#facc15'; ctx.lineWidth = 3; rr(24, 1560, 400, 200, 16); ctx.stroke();
    text('⚔️ အထိအများဆုံး', 224, 1592, 26, '#fde68a');
    top5.forEach((e, i) => {
      text(`${i + 1}.`, 52, 1624 + i * 28, 20, '#fde68a', 'left');
      fitText(trunc(e.nickname || '?', 12), 84, 1624 + i * 28, 20, '#fff', 240, 'left');
      text(`🔥 ${e.dmg ?? 0}`, 400, 1624 + i * 28, 20, '#fff', 'right');
    });
  }
  // MVP banner (boss down) / boss-wins banner (time-up).
  if (bs.phase === 'celebrating' && bs.mvp) {
    const mp = (bs.top5 || []).find((e) => e.uid === bs.mvp);
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    ctx.strokeStyle = '#facc15'; ctx.lineWidth = 4; rr(140, 880, 800, 130, 24); ctx.stroke();
    text(`👑 MVP — ${trunc(mp?.nickname || 'တစ်ယောက်', 12)} (🔥 ${mp?.dmg ?? 0})`, 540, 945, 44, '#fde68a');
  } else if (bs.phase === 'finished') {
    const mp = (bs.top5 || []).find((e) => e.uid === bs.mvp);
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(140, 880, 800, 130, 24); ctx.fill();
    ctx.strokeStyle = '#facc15'; ctx.lineWidth = 4; rr(140, 880, 800, 130, 24); ctx.stroke();
    if (bs.mvp) {
      text(bs.hp > 0 ? '😈 ဘီလူးမင်း နိုင်သွားပြီ!' : '💥 ဘီလူးမင်း ကျသွားပြီ!', 540, 930, 40, '#fde68a');
      text(`👑 MVP — ${trunc(mp?.nickname || 'တစ်ယောက်', 12)} (🔥 ${mp?.dmg ?? 0})`, 540, 980, 32, '#fff');
    } else {
      text('😈 ဘီလူးမင်း နိုင်သွားပြီ!', 540, 945, 40, '#fde68a');
    }
  }
  text('"တိုက်" = 5 ထိခိုက် • Like = 1 ထိခိုက် • Gift = မီးလုံး', 540, 1890, 26, '#fff');
}

const GAMELIST_MENU = [
  { key: 'slap', num: 1, icon: '👋', name: 'ပါးရိုက်ကွင်း', how: '"1" / "2" — ပါးရိုက်ပါ', cat: 'duel' },
  { key: 'stick', num: 2, icon: '🥊', name: 'တုတ်ဒိုင်း', how: '"join" — တန်းစီပါ', cat: 'duel' },
  { key: 'tugofwar', num: 3, icon: '💪', name: 'ကြိုးဆွဲ', how: '"1" / "2" — ကြိုးဆွဲပါ', cat: 'team' },
  { key: 'battle', num: 4, icon: '💥', name: 'တိုက်ပွဲကွင်း', how: '"1" / "2" — အသင်း ဝင်ပါ', cat: 'team' },
  { key: 'debate', num: 5, icon: '🗣️', name: 'စကားစစ်ထိုး', how: '"1" / "2" — မဲပေးပါ', cat: 'team' },
  { key: 'tower', num: 6, icon: '🗼', name: 'မျှော်စင်တိုက်ပွဲ', how: '"1" / "2" — တွန်းပါ', cat: 'team' },
  { key: 'football', num: 7, icon: '⚽', name: 'ဘောလုံးတွန်းပွဲ', how: '"1" အပေါ် / "2" အောက်', cat: 'team' },
  { key: 'race', num: 8, icon: '🏃', name: 'ပြိုင်ပွဲ', how: '"1"–"5" — အားပေးပါ', cat: 'race' },
  { key: 'marble', num: 9, icon: '🔴', name: 'မာဘယ်ပြိုင်ပွဲ', how: '"join" — ဝင်ပါ', cat: 'race' },
  { key: 'penalty', num: 10, icon: '⚽', name: 'ပင်နယ်တီ', how: 'L / C / R — ကန်ပါ', cat: 'race' },
  { key: 'horse', num: 11, icon: '🏇', name: 'မြင်းပြိုင်ပွဲ', how: '"1"–"5" — မြင်း ရွေးပါ', cat: 'race' },
  { key: 'stairs', num: 12, icon: '🪜', name: 'လှေကားတက် ၁၀၀၀', how: '"up" / "down"', cat: 'race' },
  { key: 'chairs', num: 13, icon: '🪑', name: 'ထိုင်ခုံလုပွဲ', how: '"sit" — ထိုင်ခုံ လုပါ', cat: 'luck' },
  { key: 'squid', num: 14, icon: '🦑', name: 'Squid Game', how: '"join" — ဝင်ပါ', cat: 'luck' },
  { key: 'yama', num: 15, icon: '⚖️', name: 'ယမမင်း စီရင်ခန်း', how: '"join" — တန်းစီပါ', cat: 'luck' },
  { key: 'snake', num: 16, icon: '🐍', name: 'မြွေ', how: '"apple" / "bomb"', cat: 'luck' },
  { key: 'tightrope', num: 17, icon: '🪢', name: 'ကြိုးတန်းလမ်းလျှောက်', how: '"ဘယ်" / "ညာ" — ထိန်းပါ', cat: 'luck' },
  { key: 'tank', num: 18, icon: '🛡️', name: 'တင့်ကားတိုက်ပွဲ', how: '"join" — ဝင်ပါ', cat: 'luck' },
  { key: 'quiz', num: 19, icon: '🧠', name: 'ဉာဏ်စမ်း', how: 'A / B / C / D — ဖြေပါ', cat: 'mind' },
  { key: 'uno', num: 20, icon: '🃏', name: 'UNO', how: 'Dashboard က အခန်းဖွင့်ပါ', cat: 'mind' },
  { key: 'math', num: 21, icon: '🧮', name: 'သင်္ချာပြိုင်ပွဲ', how: 'A / B / C / D — ဖြေပါ', cat: 'mind' },
  { key: 'dance', num: 22, icon: '🕺', name: 'ကခုန်ပွဲ', how: 'Comment = ကခုန်သူ ဖြစ်မယ်', cat: 'party' },
  { key: 'evo', num: 23, icon: '👾', name: 'မွန်းစတား', how: 'Comment = monster ရမယ်', cat: 'party' },
  { key: 'blob', num: 24, icon: '🫧', name: 'ဘလော့ဗ်တိုက်ပွဲ', how: '"join" — ဝင်ပါ', cat: 'party' },
  { key: 'pimple', num: 25, icon: '🫧', name: 'ဝက်ခြံဖောက်ပွဲ', how: '"pop" — ဖောက်ပါ', cat: 'party' },
  { key: 'boss', num: 26, icon: '😈', name: 'ဘီလူးတိုက်ပွဲ', how: '"တိုက်" — ဖျားပါ', cat: 'coop' },
  { key: 'flight', num: 27, icon: '✈️', name: 'လေယာဉ်စီးခြင်း', how: '"me" — တန်းစီပါ', cat: 'party' },
];
function drawGameList() {
  const votes = state?.gamelist?.votes || {};
  const g = ctx.createLinearGradient(0, 240, 0, H);
  g.addColorStop(0, '#0f172a'); g.addColorStop(0.6, '#1e1b4b'); g.addColorStop(1, '#0f172a');
  ctx.fillStyle = g; ctx.fillRect(0, 240, W, H - 240);
  text('🎮 Interactive Game List', 540, 320, 56, '#fff');
  text('ဘယ်ဂိမ်းဆော့မလဲ? 1–27 မဲ ပေးပါ', 540, 372, 32, '#fde68a');
  // Category legend — one line so the 6 groups read at a glance.
  text(GAMELIST_CATEGORIES.map((c) => `${c.icon} ${c.name}`).join('  •  '), 540, 412, 24, '#e2e8f0');
  const maxVotes = Math.max(1, ...Object.values(votes));
  // 25 games in a 4x7 grid (v25) — cards are shorter than the v24 4x6
  // layout (190 vs 215); the name keeps its own line so long Burmese
  // names fit. Bottom row ends 450+6*206+190 = 1876 (< 1890 guide).
  GAMELIST_MENU.forEach((item, i) => {
    const col = i % 4, row = Math.floor(i / 4);
    const x = 24 + col * 258, y = 450 + row * 206;
    ctx.fillStyle = 'rgba(2,6,23,0.72)'; rr(x, y, 244, 190, 18); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 2; rr(x, y, 244, 190, 18); ctx.stroke();
    // number badge
    ctx.fillStyle = '#facc15'; ctx.beginPath(); ctx.arc(x + 32, y + 30, 20, 0, Math.PI * 2); ctx.fill();
    text(String(item.num), x + 32, y + 38, 24, '#1e1b4b');
    // category tag — small colored pill at the card's top right (short
    // label: the full category names are in the legend line above)
    const cat = GAMELIST_CATEGORIES.find((c) => c.key === item.cat);
    if (cat) {
      ctx.fillStyle = cat.color; rr(x + 244 - 84, y + 16, 68, 24, 13); ctx.fill();
      text(cat.short, x + 244 - 50, y + 33, 16, '#fff');
    }
    // Name on its own line (left-aligned; fitText shrinks long Burmese
    // names to fit the card width).
    fitText(`${item.icon} ${item.name}`, x + 16, y + 82, 24, '#fff', 212, 'left');
    text(item.how, x + 16, y + 112, 18, '#e2e8f0', 'left');
    // vote bar
    const v = votes[item.key] || 0;
    ctx.fillStyle = 'rgba(255,255,255,0.18)'; rr(x + 16, y + 130, 212, 16, 8); ctx.fill();
    if (v > 0) { ctx.fillStyle = '#facc15'; rr(x + 16, y + 130, Math.max(16, 212 * (v / maxVotes)), 16, 8); ctx.fill(); }
    text(`${v} မဲ`, x + 16, y + 168, 20, '#fde68a', 'left');
  });
}

// ------------------------------------------------------------------- race
// 5-lane race — viewers cheer a racer by commenting its number (1-5).
// Running (🏃, track brown) or swimming (🏊, pool blue). Leader lane gold.
const RACE_COLORS = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7'];
function raceTypeName() { return state?.race?.type === 'swimming' ? 'ရေကူး' : 'အပြေး'; }
function raceEmoji() { return state?.race?.type === 'swimming' ? '🏊' : '🏃'; }
function raceLeader() {
  const pos = state?.race?.positions || [0, 0, 0, 0, 0];
  let best = -1, idx = -1;
  pos.forEach((p, i) => { if (p > best) { best = p; idx = i; } });
  return best > 0 ? idx + 1 : 0;
}
function drawRace() {
  const race = state?.race || { type: 'running', positions: [0, 0, 0, 0, 0], supporters: [0, 0, 0, 0, 0], winner: null, phase: 'idle' };
  const swimming = race.type === 'swimming';
  const emoji = swimming ? '🏊' : '🏃';
  text(`${emoji} ${raceTypeName()}ပြိုင်ပွဲ`, 540, 300, 56, '#fff');
  text('Comment 1–5 နဲ့ ကိုယ့်အားပေးတဲ့သူကို တွန်းပါ!', 540, 362, 32, '#fde68a');
  // track / pool background
  ctx.fillStyle = swimming ? 'rgba(14,165,233,0.18)' : 'rgba(180,83,9,0.22)';
  rr(24, 400, W - 48, 810, 32); ctx.fill();
  const laneH = 150, laneGap = 12, y0 = 420;
  const leader = raceLeader();
  race.positions.forEach((pos, i) => {
    const cy = y0 + i * (laneH + laneGap) + laneH / 2;
    const color = RACE_COLORS[i];
    const isLeader = leader === i + 1 && race.phase === 'racing';
    // lane background
    ctx.fillStyle = 'rgba(2,6,23,0.45)';
    rr(48, cy - laneH / 2 + 8, W - 96, laneH - 16, 24); ctx.fill();
    if (isLeader) { ctx.strokeStyle = '#facc15'; ctx.lineWidth = 4; rr(48, cy - laneH / 2 + 8, W - 96, laneH - 16, 24); ctx.stroke(); }
    // number badge
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(96, cy, 38, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = isLeader ? 4 : 2.5;
    ctx.strokeStyle = isLeader ? '#facc15' : 'rgba(255,255,255,0.85)';
    ctx.stroke();
    text(String(i + 1), 96, cy + 1, 44, '#fff');
    // progress bar
    const bx = 160, bw = 700, bh = 54;
    ctx.fillStyle = 'rgba(255,255,255,0.12)'; rr(bx, cy - bh / 2, bw, bh, 27); ctx.fill();
    const fillW = Math.max(0, (pos / 100) * bw);
    if (fillW > 0) { ctx.fillStyle = color; rr(bx, cy - bh / 2, Math.max(54, fillW), bh, 27); ctx.fill(); }
    // finish line (dashed, at the end of the bar)
    ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 3;
    ctx.setLineDash([10, 8]);
    ctx.beginPath(); ctx.moveTo(bx + bw, cy - laneH / 2 + 14); ctx.lineTo(bx + bw, cy + laneH / 2 - 14); ctx.stroke();
    ctx.setLineDash([]);
    // racer at the leading edge of the progress
    const ex = bx + Math.max(27, Math.min(fillW, bw));
    text(emoji, ex, cy + 2, 62, '#fff');
    // % + supporter count, right of the bar
    text(`${Math.round(pos)}%`, 1030, cy - 18, 32, '#fff', 'right');
    text(`👥 ${race.supporters?.[i] ?? 0}`, 1030, cy + 26, 28, '#e2e8f0', 'right');
  });
  // status area under the track
  if (race.phase === 'finished' && race.winner) {
    ctx.fillStyle = 'rgba(2,6,23,0.8)'; rr(90, 1260, 900, 150, 30); ctx.fill();
    text(`🏆 နံပါတ် ${race.winner} နိုင်ပါပြီ!`, 540, 1335, 56, '#facc15');
  } else if (race.phase === 'racing') {
    if (leader) text(`🏅 နံပါတ် ${leader} ဦးဆောင်နေပါတယ်!`, 540, 1280, 44, '#facc15');
    else text('အားပေးမှုကို စောင့်နေပါတယ်…', 540, 1280, 40, '#fff');
    const s = Math.ceil((timeRemaining() || 0) / 1000);
    text(`⏱ ${s} စက္ကန့် ကျန်ပါတယ်`, 540, 1350, 36, '#fff');
  } else {
    text('Comment "1"–"5" နဲ့ ကိုယ့်လူကို အားပေးပါ!', 540, 1280, 40, '#fff');
    text('Like / Gift ပေးရင်လည်း ကိုယ်အားပေးတဲ့သူ တွန်းပေးပါတယ် ❤️', 540, 1340, 32, '#e2e8f0');
  }
}

function drawChips(list, x, y, color) {
  const show = list.slice(0, 10);
  show.forEach((p, i) => {
    const cy = y + i * 74;
    const vip = isVip(p);
    ctx.save();
    if (vip) { ctx.shadowColor = '#facc15'; ctx.shadowBlur = 14; }
    ctx.fillStyle = 'rgba(2,6,23,0.55)'; rr(x + 78, cy - 26, 400, 52, 26); ctx.fill();
    ctx.restore();
    if (vip) { ctx.strokeStyle = '#facc15'; ctx.lineWidth = 3; rr(x + 78, cy - 26, 400, 52, 26); ctx.stroke(); drawCrown(x + 40, cy - 32, 13); }
    ctx.beginPath(); ctx.arc(x + 40, cy, 28, 0, Math.PI * 2);
    ctx.fillStyle = p.color || color; ctx.fill();
    ctx.lineWidth = vip ? 4 : 3; ctx.strokeStyle = vip ? '#facc15' : 'rgba(255,255,255,0.85)'; ctx.stroke();
    text((p.nickname || '?')[0], x + 40, cy + 1, 28, '#fff');
    // Name up top, engagement badges under it (inside the same pill).
    const engParts = [];
    const e = p.eng || {};
    if (e.chat) engParts.push(`💬${e.chat}`);
    if (e.like) engParts.push(`❤️${e.like}`);
    if (e.share) engParts.push(`🔁${e.share}`);
    if (e.gift) engParts.push(`🎁${e.gift}`);
    if (engParts.length) {
      text(vip ? `👑 ${trunc(p.nickname, 10)}` : trunc(p.nickname, 12), x + 98, cy - 9, 26, vip ? '#fde68a' : '#fff', 'left');
      text(engParts.join('  '), x + 98, cy + 16, 15, '#e2e8f0', 'left');
    } else {
      text(vip ? `👑 ${trunc(p.nickname, 10)}` : trunc(p.nickname, 12), x + 98, cy + 1, 30, vip ? '#fde68a' : '#fff', 'left');
    }
  });
  if (list.length > 10) text(`+ ${list.length - 10} ယောက် ထပ်ရှိပါတယ်`, x + 230, y + 10 * 74 + 10, 30, '#e2e8f0');
}

// -------------------------------------------------------------------- quiz
function drawQuiz() {
  const qz = state?.quiz || {};
  const q = qz.question;
  const y0 = 260;
  if (!q) {
    ctx.fillStyle = 'rgba(2,6,23,0.72)'; rr(48, 500, W - 96, 320, 32); ctx.fill();
    text('ဉာဏ်စမ်းဂိမ်း', 540, 600, 56, '#fff');
    text('မကြာခင် စပါမယ်', 540, 690, 36, '#e2e8f0');
    text('Comment A / B / C / D နဲ့ ဖြေပါ', 540, 750, 36, '#fde68a');
    return;
  }
  ctx.fillStyle = 'rgba(2,6,23,0.78)'; rr(48, y0, W - 96, 300, 32); ctx.fill();
  const lines = wrapText(q.q, W - 180, 44);
  lines.forEach((ln, i) => text(ln, 540, y0 + 70 + i * 62 + (lines.length === 1 ? 30 : 0), 44, '#fff'));
  text(`⏱ ${Math.ceil((timeRemaining() || 0) / 1000)} စက္ကန့်`, 540, y0 + 252, 36, '#fde68a');
  const letters = ['A', 'B', 'C', 'D'];
  const answers = qz.answers || {};
  const counts = [0, 0, 0, 0];
  Object.values(answers).forEach((a) => { if (a.choice >= 0 && a.choice < 4) counts[a.choice]++; });
  const total = Math.max(1, Object.keys(answers).length);
  q.options.forEach((opt, i) => {
    const oy = 620 + i * 150;
    const isCorrect = qz.phase === 'reveal' && i === q.correct;
    const isWrongPick = qz.phase === 'reveal' && i !== q.correct && counts[i] > 0;
    ctx.fillStyle = isCorrect ? 'rgba(34,197,94,0.85)' : isWrongPick ? 'rgba(239,68,68,0.55)' : 'rgba(2,6,23,0.72)';
    rr(48, oy, W - 96, 120, 24); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.16)'; rr(190, oy + 84, W - 286, 14, 7); ctx.fill();
    ctx.fillStyle = isCorrect ? '#4ade80' : '#38bdf8'; rr(190, oy + 84, (W - 286) * (counts[i] / total), 14, 7); ctx.fill();
    ctx.fillStyle = '#facc15'; rr(72, oy + 26, 68, 68, 16); ctx.fill();
    text(letters[i], 106, oy + 61, 44, '#1e293b');
    text(opt, 190, oy + 52, 40, '#fff', 'left');
    text(`${counts[i]} ယောက်`, 950, oy + 52, 34, '#e2e8f0', 'right');
  });
  if (qz.phase === 'reveal' && qz.scores?.length) {
    ctx.fillStyle = 'rgba(2,6,23,0.8)'; rr(48, 1260, W - 96, 340, 28); ctx.fill();
    text('🏆 ထိပ်တန်း ဖြေဆိုသူများ', 540, 1310, 40, '#facc15');
    qz.scores.forEach((s, i) => {
      const vip = (s.tier || 1) === 2;
      text(`${i + 1}. ${vip ? '👑 ' : ''}${trunc(s.nickname, 14)}`, 120, 1370 + i * 52, 34, vip ? '#fde68a' : '#fff', 'left');
      text(`${s.points} မှတ်`, 960, 1370 + i * 52, 34, '#fde68a', 'right');
    });
  } else {
    text('Comment A / B / C / D နဲ့ ဖြေပါ ✍️', 540, 1330, 36, '#fff');
    text(`ဖြေပြီးသူ ${Object.keys(answers).length} ယောက်`, 540, 1390, 32, '#e2e8f0');
  }
}

// ----------------------------------------------------------------- penalty
const GOAL = { x: 340, y: 430, w: 400, h: 220 };
const BALL_HOME = { x: 540, y: 1520 };

function drawPenalty() {
  const pn = state?.penalty || {};
  ctx.fillStyle = 'rgba(2,6,23,0.55)'; rr(24, 260, W - 48, 560, 32); ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 8;
  ctx.strokeRect(GOAL.x, GOAL.y, GOAL.w, GOAL.h);
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2;
  for (let x = GOAL.x + 40; x < GOAL.x + GOAL.w; x += 40) { ctx.beginPath(); ctx.moveTo(x, GOAL.y); ctx.lineTo(x, GOAL.y + GOAL.h); ctx.stroke(); }
  for (let y = GOAL.y + 40; y < GOAL.y + GOAL.h; y += 40) { ctx.beginPath(); ctx.moveTo(GOAL.x, y); ctx.lineTo(GOAL.x + GOAL.w, y); ctx.stroke(); }
  const targetX = keeperPose === 'L' ? GOAL.x + 60 : keeperPose === 'R' ? GOAL.x + GOAL.w - 60 : GOAL.x + GOAL.w / 2;
  const kt = ballAnim ? Math.min(1, (Date.now() - keeperAnimT0) / 350) : 1;
  const kx = GOAL.x + GOAL.w / 2 + (targetX - (GOAL.x + GOAL.w / 2)) * kt;
  const ky = GOAL.y + GOAL.h - 46;
  ctx.fillStyle = '#facc15';
  ctx.beginPath(); ctx.arc(kx, ky - 58, 26, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ef4444'; rr(kx - 34, ky - 34, 68, 78, 18); ctx.fill();
  text('🧤', kx, ky - 58, 30, '#fff');
  text('ဂိုးသမား', kx, ky + 66, 28, '#fff');
  let bx = BALL_HOME.x, by = BALL_HOME.y;
  if (ballAnim) {
    const p = Math.min(1, (Date.now() - ballAnim.t0) / 600);
    const tx = ballAnim.dir === 'L' ? GOAL.x + 70 : ballAnim.dir === 'R' ? GOAL.x + GOAL.w - 70 : GOAL.x + GOAL.w / 2;
    const ty = GOAL.y + 90;
    const ease = 1 - Math.pow(1 - p, 3);
    bx = BALL_HOME.x + (tx - BALL_HOME.x) * ease;
    by = BALL_HOME.y + (ty - BALL_HOME.y) * ease - Math.sin(p * Math.PI) * 140;
    if (p >= 1 && Date.now() - ballAnim.t0 > 2500) ballAnim = null;
  }
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(bx, by, 34, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#0f172a'; ctx.beginPath(); ctx.arc(bx, by, 12, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#0f172a';
  [[-18, -12], [18, -12], [0, 18]].forEach(([ddx, ddy]) => { ctx.beginPath(); ctx.arc(bx + ddx, by + ddy, 7, 0, Math.PI * 2); ctx.fill(); });
  if (pn.lastShot) {
    const s = pn.lastShot;
    text(s.goal ? '⚽ ဂိုးးး!' : '🧤 ကာကွယ်လိုက်ပြီ!', 540, 900, 64, s.goal ? '#4ade80' : '#f87171');
    text(`${s.nickname}  •  ${s.dir === 'L' ? 'ဘယ်' : s.dir === 'R' ? 'ညာ' : 'အလယ်'} ကန်တယ်`, 540, 970, 36, '#fff');
  } else {
    text('ပင်နယ်တီ ကန်ကြမယ်! ⚽', 540, 900, 52, '#fff');
  }
  ctx.fillStyle = 'rgba(2,6,23,0.72)'; rr(48, 1040, W - 96, 190, 28); ctx.fill();
  text('Comment နဲ့ ကန်ပါ', 540, 1095, 40, '#fde68a');
  text('L = ဘယ်    •    C = အလယ်    •    R = ညာ', 540, 1160, 40, '#fff');
  const shotCount = Object.keys(pn.shooters || {}).length;
  text(`ဒီအချီမှာ ကန်ပြီးသူ ${shotCount} ယောက်`, 540, 1330, 34, '#e2e8f0');
  if (state?.round?.active) text(`⏱ ${Math.ceil((timeRemaining() || 0) / 1000)} စက္ကန့် ကျန်ပါတယ်`, 540, 1390, 34, '#fff');
  if (pn.scores?.length) {
    ctx.fillStyle = 'rgba(2,6,23,0.8)'; rr(48, 1460, W - 96, 330, 28); ctx.fill();
    text('🏆 ထိပ်တန်း ဂိုးသွင်းသူများ', 540, 1510, 40, '#facc15');
    pn.scores.forEach((s, i) => {
      const vip = (s.tier || 1) === 2;
      text(`${i + 1}. ${vip ? '👑 ' : ''}${trunc(s.nickname, 14)}`, 120, 1570 + i * 52, 34, vip ? '#fde68a' : '#fff', 'left');
      text(`${s.points} ဂိုး`, 960, 1570 + i * 52, 34, '#fde68a', 'right');
    });
  }
}

// -------------------------------------------------------------------- UNO
// Public table only — top discard, current color, turn, card counts.
// Private hands NEVER appear here; each player sees their own hand on
// their phone (/uno/join?room=XXXX).
function drawUnoCard(x, y, w, h, card) {
  const wild = card.kind === 'wild' || card.kind === 'wild4';
  ctx.save();
  rr(x, y, w, h, 18); ctx.clip();
  if (wild) {
    // 4-color quadrants, like a real wild card
    ctx.fillStyle = '#ef4444'; ctx.fillRect(x, y, w / 2, h / 2);
    ctx.fillStyle = '#eab308'; ctx.fillRect(x + w / 2, y, w / 2, h / 2);
    ctx.fillStyle = '#22c55e'; ctx.fillRect(x, y + h / 2, w / 2, h / 2);
    ctx.fillStyle = '#3b82f6'; ctx.fillRect(x + w / 2, y + h / 2, w / 2, h / 2);
  } else {
    ctx.fillStyle = (typeof UNO !== 'undefined' ? UNO.COLOR_HEX[card.color] : '#64748b') || '#64748b';
    ctx.fillRect(x, y, w, h);
  }
  ctx.restore();
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.ellipse(x + w / 2, y + h / 2, w * 0.32, h * 0.30, -0.4, 0, Math.PI * 2); ctx.fill();
  const short = (typeof UNO !== 'undefined' ? UNO.cardShort(card) : '?');
  text(short, x + w / 2, y + h / 2 + 2, Math.round(h * 0.34), wild ? '#1f2937' : (typeof UNO !== 'undefined' ? UNO.COLOR_HEX[card.color] : '#64748b'));
  ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  rr(x, y, w, h, 18); ctx.stroke();
  text(short, x + 16, y + 22, 26, '#fff', 'left');
  text(short, x + w - 16, y + h - 22, 26, '#fff', 'right');
}
function drawUno() {
  const u = state?.uno;
  text('🃏 UNO', 540, 300, 56, '#fff');
  if (!u) {
    ctx.fillStyle = 'rgba(2,6,23,0.72)'; rr(48, 500, W - 96, 320, 32); ctx.fill();
    text('UNO အခန်း မဖွင့်ရသေးပါ', 540, 600, 48, '#fff');
    text('မကြာခင် အခန်း ဖွင့်ပါမယ်', 540, 680, 36, '#e2e8f0');
    text('Invite link/code နဲ့ ကစားသမားတွေ ဝင်ပါ', 540, 740, 36, '#fde68a');
    return;
  }
  // green felt table
  ctx.fillStyle = 'rgba(6,78,59,0.55)'; rr(24, 360, W - 48, 1020, 32); ctx.fill();
  ctx.strokeStyle = 'rgba(250,204,21,0.5)'; ctx.lineWidth = 3; rr(24, 360, W - 48, 1020, 32); ctx.stroke();
  text(`အခန်း ${u.code}`, 540, 410, 36, '#fde68a');
  if (u.phase === 'lobby') {
    text('ပွဲမစသေးပါ — ကစားသမားတွေ စောင့်နေတယ်', 540, 470, 36, '#fff');
    u.players.forEach((p, i) => {
      text(`${p.isBot ? '🤖 ' : ''}${trunc(p.name, 14)}`, 540, 560 + i * 56, 40, '#fff');
    });
    text('မကြာခင် ပွဲစပါမယ်!', 540, 560 + Math.max(1, u.players.length) * 56 + 30, 32, '#e2e8f0');
    text('Invite link နဲ့ ဝင်ပါ — ဖဲကို ကိုယ့်ဖုန်းမှာပဲ မြင်ရမယ်', 540, 1240, 32, '#fde68a');
    return;
  }
  // top discard + deck, center of the table
  if (u.topCard) drawUnoCard(420, 480, 240, 350, u.topCard);
  else text('—', 540, 650, 60, '#fff');
  ctx.fillStyle = '#7f1d1d'; rr(700, 520, 150, 220, 16); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 3; rr(700, 520, 150, 220, 16); ctx.stroke();
  text('UNO', 775, 630, 36, '#fff');
  text(`ဖဲထုပ် ${u.deckCount} ကတ်`, 775, 780, 28, '#e2e8f0');
  // current color
  const colHex = u.currentColor ? (typeof UNO !== 'undefined' ? UNO.COLOR_HEX[u.currentColor] : '#fff') : '#fff';
  const colName = u.currentColor ? (typeof UNO !== 'undefined' ? UNO.COLOR_MY[u.currentColor] : u.currentColor) : '—';
  ctx.fillStyle = colHex; ctx.beginPath(); ctx.arc(540, 900, 34, 0, Math.PI * 2); ctx.fill();
  ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.stroke();
  text(`လက်ရှိအရောင်: ${colName}`, 540, 960, 38, '#fff');
  text(u.direction === 1 ? '↻ လက်ယာရစ်' : '↺ လက်ဝဲရစ်', 540, 1010, 30, '#e2e8f0');
  // players row: name + card count + turn highlight + UNO badge
  const n = u.players.length;
  const colW = Math.min(240, (W - 96) / Math.max(1, n));
  u.players.forEach((p, i) => {
    const cx = 48 + colW * (i + 0.5);
    const cy = 1120;
    const isTurn = u.phase === 'playing' && i === u.turn;
    ctx.fillStyle = isTurn ? 'rgba(250,204,21,0.25)' : 'rgba(2,6,23,0.55)';
    rr(cx - colW / 2 + 8, cy - 60, colW - 16, 150, 22); ctx.fill();
    if (isTurn) { ctx.strokeStyle = '#facc15'; ctx.lineWidth = 4; rr(cx - colW / 2 + 8, cy - 60, colW - 16, 150, 22); ctx.stroke(); }
    text(`${p.isBot ? '🤖 ' : ''}${trunc(p.name, 10)}`, cx, cy - 28, 32, isTurn ? '#facc15' : '#fff');
    text(`🃏 ${p.cards} ကတ်`, cx, cy + 18, 34, '#fff');
    if (p.uno) text('🙌 UNO!', cx, cy + 62, 30, '#fde68a');
    if (isTurn) text('👉 အလှည့်', cx, cy + 62, 30, '#facc15');
  });
  if (u.phase === 'finished' && u.winner) {
    ctx.fillStyle = 'rgba(2,6,23,0.8)'; rr(90, 1300, 900, 130, 30); ctx.fill();
    fitText(`🏆 ${u.winner} နိုင်သွားပါပြီ!`, 540, 1365, 56, '#facc15', 860);
  } else {
    text('ဖဲကို ကိုယ့်ဖုန်းမှာပဲ ကြည့်ပါ — stream မှာ စားပွဲအလယ်ပဲ ပြပါတယ်', 540, 1330, 30, '#e2e8f0');
  }
}

// ------------------------------------------------------------ bottom ticker
function drawTicker() {
  const feed = (state?.chatFeed || []).slice(0, 4);
  if (!feed.length) return;
  ctx.fillStyle = 'rgba(2,6,23,0.66)'; rr(24, H - 330, W - 48, 300, 28); ctx.fill();
  feed.forEach((m, i) => {
    const y = H - 292 + i * 66;
    ctx.globalAlpha = 1 - i * 0.22;
    text(`${trunc(m.nickname, 12)}: ${trunc(m.text, 34)}`, 60, y, 30, m.kind === 'gift' ? '#fde68a' : '#fff', 'left');
    ctx.globalAlpha = 1;
  });
}

function drawFlashes() {
  const now = Date.now();
  flashes = flashes.filter((f) => now - f.t0 < 3500);
  flashes.forEach((f) => {
    const age = now - f.t0;
    const alpha = age < 2800 ? 1 : 1 - (age - 2800) / 700;
    ctx.globalAlpha = alpha;
    const lines = wrapText(f.text, W - 220, 44);
    const h = 50 + lines.length * 56;
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; rr(60, 1560, W - 120, h, 30); ctx.fill();
    lines.forEach((ln, i) => text(ln, 540, 1560 + 52 + i * 56, 44, f.color));
    ctx.globalAlpha = 1;
  });
}

function drawParticles() {
  particles = particles.filter((p) => p.life > 0);
  for (const p of particles) {
    p.x += p.vx; p.y += p.vy; p.vy += p.g; p.life -= 0.012;
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x, p.y, p.size, p.size);
  }
  ctx.globalAlpha = 1;
}

// ------------------------------------------------------- In-game & Soundboard SFX
const SFX = (() => {
  let ctx = null;
  let enabled = true;
  function getCtx() {
    if (IS_PREVIEW) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }
  function tone(c, freq, dur, type = 'sine', vol = 0.25, delay = 0, slideTo = null) {
    const t0 = c.currentTime + delay;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    g.gain.setValueAtTime(0.001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(g);
    g.connect(c.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }
  function noise(c, dur, vol = 0.2, delay = 0, bandFreq = 1200) {
    const t0 = c.currentTime + delay;
    const len = Math.max(1, Math.floor(c.sampleRate * dur));
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource();
    src.buffer = buf;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(bandFreq, t0);
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    src.connect(f);
    f.connect(g);
    g.connect(c.destination);
    src.start(t0);
  }
  function play(name, force = false) {
    if (IS_PREVIEW || (!enabled && !force)) return;
    const c = getCtx();
    if (!c) return;
    try {
      switch (name) {
        case 'airhorn':
          tone(c, 440, 0.45, 'sawtooth', 0.16, 0);
          tone(c, 466, 0.45, 'sawtooth', 0.16, 0);
          tone(c, 440, 0.55, 'sawtooth', 0.18, 0.12);
          break;
        case 'clap':
          for (let i = 0; i < 6; i++) noise(c, 0.09, 0.22, i * 0.08, 1600);
          break;
        case 'laugh':
          [520, 480, 540, 470, 510].forEach((f, i) => tone(c, f, 0.1, 'triangle', 0.2, i * 0.11, f * 0.85));
          break;
        case 'wow':
          tone(c, 330, 0.35, 'sine', 0.2, 0, 660);
          tone(c, 495, 0.45, 'triangle', 0.14, 0.08, 880);
          break;
        case 'boo':
          tone(c, 220, 0.65, 'sawtooth', 0.14, 0, 145);
          tone(c, 207, 0.65, 'sawtooth', 0.12, 0.05, 138);
          break;
        case 'fail':
          [392, 370, 349, 311].forEach((f, i) => tone(c, f, i === 3 ? 0.55 : 0.2, 'sawtooth', 0.14, i * 0.22, i === 3 ? 260 : null));
          break;
        case 'boing':
          tone(c, 180, 0.42, 'sine', 0.28, 0, 620);
          break;
        case 'gong':
          tone(c, 130, 1.4, 'sine', 0.32, 0);
          tone(c, 195, 1.1, 'triangle', 0.18, 0);
          tone(c, 286, 0.8, 'sine', 0.12, 0);
          break;
        case 'correct':
          tone(c, 523.25, 0.14, 'triangle', 0.24, 0);
          tone(c, 659.25, 0.26, 'triangle', 0.26, 0.1);
          break;
        case 'wrong':
          tone(c, 190, 0.18, 'square', 0.15, 0);
          tone(c, 150, 0.28, 'square', 0.15, 0.14);
          break;
        case 'bell':
          tone(c, 880, 0.7, 'sine', 0.25, 0);
          tone(c, 1760, 0.45, 'sine', 0.12, 0);
          break;
        case 'gallop':
          [0, 0.11, 0.22, 0.42, 0.53, 0.64].forEach((d) => noise(c, 0.045, 0.25, d, 900));
          break;
        case 'win':
          [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(c, f, i === 3 ? 0.5 : 0.14, 'triangle', 0.24, i * 0.1));
          break;
        case 'bruh':
          tone(c, 170, 0.45, 'sawtooth', 0.18, 0, 82);
          break;
        case 'pew':
          tone(c, 1200, 0.22, 'sine', 0.22, 0, 180);
          break;
        case 'whistle':
          tone(c, 2650, 0.16, 'sine', 0.16, 0, 2850);
          tone(c, 2800, 0.24, 'sine', 0.14, 0.14, 2400);
          break;
        case 'hit':
          noise(c, 0.08, 0.28, 0, 450);
          tone(c, 150, 0.12, 'triangle', 0.28, 0, 55);
          break;
        case 'tok':
          tone(c, 740, 0.09, 'sine', 0.18, 0, 620);
          break;
        case 'crowdCheer': {
          // Stadium crowd roar + clapping swell
          const t0 = c.currentTime;
          const dur = 1.6;
          const len = Math.max(1, Math.floor(c.sampleRate * dur));
          const buf = c.createBuffer(1, len, c.sampleRate);
          const data = buf.getChannelData(0);
          for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
          const src = c.createBufferSource();
          src.buffer = buf;
          const bp = c.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.setValueAtTime(950, t0);
          bp.Q.setValueAtTime(0.7, t0);
          const g = c.createGain();
          g.gain.setValueAtTime(0.001, t0);
          g.gain.linearRampToValueAtTime(0.18, t0 + 0.3);
          g.gain.setValueAtTime(0.16, t0 + 0.9);
          g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
          src.connect(bp);
          bp.connect(g);
          g.connect(c.destination);
          src.start(t0);
          for (let i = 0; i < 5; i++) noise(c, 0.08, 0.12, 0.15 + i * 0.14, 1800);
          break;
        }
        default:
          tone(c, 660, 0.15, 'sine', 0.2, 0);
      }
    } catch { /* silent */ }
  }
  function setEnabled(v) { enabled = v !== false; }
  return { play, setEnabled };
})();

// ------------------------------------------------------- Burmese announcer
// Smooth queued Burmese/English Voice Over (no overlapping or cut-off lines):
//   1. Pre-rendered clips (public/voice/<voice>/<key>.mp3) for fast fixed lines.
//   2. speechSynthesis when a native my-MM voice is available (Microsoft Edge).
//   3. Server-side /api/tts proxy (works reliably in Chrome, OBS, TikTok LIVE Studio).
const Announcer = (() => {
  let enabled = false;
  let welcomeGreet = true;
  let commentReader = false;
  let lastLeadAt = 0, lastJoinAt = 0, lastGiftAt = 0, lastFollowAt = 0, lastShareAt = 0, lastChatAt = 0;
  const recentJoiners = new Map();
  let prevActive = false, prevLeader = 0, prevHype = false, prevScene = null;
  let prevRaceLeader = 0, lastRaceLeadAt = 0;
  let prevDebateLeader = null, lastDebateLeadAt = 0;
  let prevUnoPhase = null;
  let lastHypePromptAt = 0, finalCallDone = false; // v26 announcer always-on
  let lastFlightAt = 0, lastFlightFxAt = 0;
  let edgeVoiceId = 'nilar'; // dashboard pick; 'nilar' | 'thiha'
  let activeAudio = null; // currently playing audio element
  let speakingNow = false;
  const speechQueue = [];
  const MAX_QUEUE = 4;
  let lastReported = '';
  function wantName() { return edgeVoiceId === 'thiha' ? 'thiha' : 'nilar'; }
  // Returns a my-MM speechSynthesis voice, null if voices loaded but none
  // is Burmese, undefined if the voice list hasn't loaded yet.
  function pickSynthesisVoice() {
    try {
      const vs = window.speechSynthesis ? window.speechSynthesis.getVoices() : [];
      if (!vs.length) return undefined;
      const my = vs.filter((v) => (v.lang || '').toLowerCase().startsWith('my'));
      if (!my.length) return null;
      const want = wantName();
      return my.find((v) => (v.name || '').toLowerCase().includes(want))
        || my.find((v) => /online|natural/i.test(v.name || ''))
        || my.find((v) => /microsoft/i.test(v.name || ''))
        || my[0];
    } catch { return null; }
  }
  function detectMode() {
    const v = pickSynthesisVoice();
    if (v) return { mode: 'synthesis', voice: v.name || v.lang };
    return { mode: 'edge-api', voice: (edgeVoiceId === 'thiha' ? 'Thiha' : 'Nilar') + ' (Server TTS + Clips)' };
  }
  let clipsModeSticky = false;
  function reportMode(mode, voice) {
    let info;
    if (mode) info = { mode, voice: voice || null };
    else {
      info = detectMode();
      if (clipsModeSticky && info.mode !== 'none') return;
    }
    const key = info.mode + '|' + (info.voice || '');
    if (key === lastReported) return;
    lastReported = key;
    try { socket.emit('control', { action: 'announcerVoice', mode: info.mode, voice: info.voice }); } catch { /* silent */ }
  }
  function reportClipMode() {
    clipsModeSticky = true;
    reportMode('clips', (edgeVoiceId === 'thiha' ? 'Thiha' : 'Nilar') + ' (Server TTS + Clips)');
  }
  function stopActiveAudio() {
    try {
      if (activeAudio) { activeAudio.pause(); activeAudio.src = ''; activeAudio = null; }
    } catch { activeAudio = null; }
  }
  // ---- Pre-rendered clips (public/voice/<voice>/<key>.mp3) ----
  // Fixed announcer segments rendered once with the real Edge voices
  // (Nilar / Thiha). The direct Edge WS path is dead in a browser page —
  // Microsoft now requires extension-only headers for the handshake — so
  // clips are the primary path. The live synth chain (speak() below)
  // stays as fallback for dynamic lines (nicknames, custom team names)
  // and for any clip that fails to play. Clips play at 1.25x, pitch kept.
  const CLIP_RATE = 1.25;
  let clipAudio = null;
  let clipsWarmed = false;
  const TEAM_CLIP = { arsenal: 'team_arsenal', 'aston-villa': 'team_aston_villa', bournemouth: 'team_bournemouth', brentford: 'team_brentford', brighton: 'team_brighton', chelsea: 'team_chelsea', coventry: 'team_coventry', 'crystal-palace': 'team_crystal_palace', everton: 'team_everton', fulham: 'team_fulham', hull: 'team_hull', ipswich: 'team_ipswich', leeds: 'team_leeds', liverpool: 'team_liverpool', 'man-city': 'team_man_city', 'man-utd': 'team_man_utd', newcastle: 'team_newcastle', forest: 'team_forest', sunderland: 'team_sunderland', spurs: 'team_spurs' };
  function clipUrl(key) { return 'voice/' + wantName() + '/' + key + '.mp3'; }
  // Preset team -> clip key; a custom team name has no clip (synth fallback).
  function teamClipKey(side) {
    const t = teamOf(side);
    if (t.customName) return null;
    return TEAM_CLIP[t.preset] || null;
  }
  function numClipKey(n) { return n >= 1 && n <= 5 ? 'n' + n : null; }
  function warmClips() {
    if (clipsWarmed) return;
    clipsWarmed = true;
    try {
      const keys = ['and', 'hype', 'tug_start', 'race_run', 'race_swim', 'lead', 'num', 'uno_start', 'gift', 'join', 'win', 'draw', 'uno_win', 'uno_end', 'n1', 'n2', 'n3', 'n4', 'n5'].concat(Object.values(TEAM_CLIP));
      keys.forEach((k) => { fetch(clipUrl(k)).catch(() => {}); });
    } catch { /* silent */ }
  }
  function playOneClip(key) {
    return new Promise((resolve) => {
      let settled = false;
      const done = (ok) => { if (settled) return; settled = true; resolve(ok); };
      try {
        if (!clipAudio) clipAudio = new Audio();
        clipAudio.pause();
        clipAudio.playbackRate = CLIP_RATE;
        clipAudio.preservesPitch = true;
        clipAudio.src = clipUrl(key);
        clipAudio.onended = () => done(true);
        clipAudio.onerror = () => done(false);
        const p = clipAudio.play();
        if (p && p.catch) p.catch(() => done(false));
        // Stalled load (no play, no error) — give up after 6s.
        setTimeout(() => { if (!settled && clipAudio.paused) done(false); }, 6000);
      } catch { done(false); }
    });
  }
  let speakSeq = 0;
  function playClips(keys, mySeq) {
    return (async () => {
      for (const key of keys) {
        if (mySeq !== speakSeq) return false;
        const ok = await playOneClip(key);
        if (!ok) return false;
      }
      return true;
    })();
  }
  async function announce(keys, fallbackText, force) {
    if (IS_PREVIEW) return;
    if (!force && !enabled) return;
    if (keys.some((k) => !k)) { speak(fallbackText, force); return; }
    const mySeq = ++speakSeq;
    warmClips();
    try {
      if (clipAudio) { try { clipAudio.pause(); } catch { /* ignore */ } }
      const ok = await playClips(keys, mySeq);
      if (mySeq !== speakSeq) return;
      if (ok) { reportClipMode(); return; }
      speak(fallbackText, force);
    } catch { speak(fallbackText, force); }
  }
  function speakWithSynth(txt, v) {
    return new Promise((resolve) => {
      if (!('speechSynthesis' in window)) { resolve(false); return; }
      let settled = false;
      const done = (ok) => { if (!settled) { settled = true; resolve(ok); } };
      try {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(txt);
        u.lang = 'my-MM';
        u.rate = 1.05;
        if (v) u.voice = v;
        u.onend = () => done(true);
        u.onerror = () => done(false);
        window.speechSynthesis.speak(u);
        setTimeout(() => done(true), 8000);
      } catch { done(false); }
    });
  }
  function speakWithServerTts(txt) {
    return new Promise((resolve) => {
      let settled = false;
      const done = (ok) => { if (!settled) { settled = true; resolve(ok); } };
      try {
        stopActiveAudio();
        const audio = new Audio(`/api/tts?text=${encodeURIComponent(txt)}&voice=${wantName()}`);
        activeAudio = audio;
        audio.onended = () => { if (activeAudio === audio) activeAudio = null; done(true); };
        audio.onerror = () => { if (activeAudio === audio) activeAudio = null; done(false); };
        const p = audio.play();
        if (p && p.catch) p.catch(() => done(false));
        setTimeout(() => done(true), 9000);
      } catch { done(false); }
    });
  }
  async function drainQueue() {
    if (speakingNow) return;
    speakingNow = true;
    try {
      while (speechQueue.length > 0) {
        const item = speechQueue.shift();
        if (!item) continue;
        if (!item.force && !enabled) continue;
        const v = pickSynthesisVoice();
        if (v) {
          reportMode('synthesis', v.name || v.lang);
          await speakWithSynth(item.txt, v);
          continue;
        }
        const okServer = await speakWithServerTts(item.txt);
        if (okServer) {
          reportMode('edge-api', (edgeVoiceId === 'thiha' ? 'Thiha' : 'Nilar') + ' (Server TTS)');
          continue;
        }
        if (v === undefined && 'speechSynthesis' in window) {
          await speakWithSynth(item.txt, null);
        } else {
          await playOneClip('join');
        }
      }
    } finally {
      speakingNow = false;
    }
  }
  function speak(txt, force, priority = false) {
    if (IS_PREVIEW) return;
    if (!force && !enabled) return;
    const clean = String(txt || '').trim();
    if (!clean) return;
    if (priority) {
      speechQueue.unshift({ txt: clean, force: !!force });
      if (speechQueue.length > MAX_QUEUE) speechQueue.length = MAX_QUEUE;
    } else {
      if (speechQueue.length >= MAX_QUEUE) speechQueue.shift();
      speechQueue.push({ txt: clean, force: !!force });
    }
    drainQueue();
  }
  // Re-detect once the browser finishes loading its voice list.
  try {
    if ('speechSynthesis' in window) window.speechSynthesis.onvoiceschanged = () => reportMode();
  } catch { /* silent */ }
  function onState(s) {
    enabled = !!s.announcer?.enabled;
    welcomeGreet = s.announcer?.welcomeGreet !== false;
    commentReader = !!s.announcer?.commentReader;
    SFX.setEnabled(s.announcer?.sfxEnabled !== false);
    if (s.announcer?.voiceId === 'nilar' || s.announcer?.voiceId === 'thiha') {
      if (edgeVoiceId !== s.announcer.voiceId) { edgeVoiceId = s.announcer.voiceId; clipsWarmed = false; clipsModeSticky = false; lastReported = ''; }
    }
    if (s.announcer?.enabled) warmClips();
    reportMode();
    const t1 = teamOf('t1').name, t2 = teamOf('t2').name;
    if (s.hype?.active && !prevHype) announce([teamClipKey('t1'), 'and', teamClipKey('t2'), 'hype'], `${t1} နဲ့ ${t2} ပွဲမစခင် လေတိုက်ကြမယ်!`);
    prevHype = !!s.hype?.active;
    if (s.round?.active && !prevActive && s.game === 'tugofwar') announce([teamClipKey('t1'), 'and', teamClipKey('t2'), 'tug_start'], `${t1} နဲ့ ${t2} ကြိုးဆွဲပွဲ စပါပြီ!`);
    if (s.round?.active && !prevActive && s.game === 'race') announce([s.race?.type === 'swimming' ? 'race_swim' : 'race_run'], `${s.race?.type === 'swimming' ? 'ရေကူး' : 'အပြေး'}ပြိုင်ပွဲ စပါပြီ!`);
    if (s.round?.active && !prevActive && s.game === 'debate') announce([null], 'စကားစစ်ထိုးပွဲ စပါပြီ! မဲပေးကြပါ!');
    if (s.round?.active && !prevActive && s.game === 'yama') announce([null], 'ယမမင်း စီရင်ခန်း စပါပြီ! တန်းစီကြပါ!');
    if (s.round?.active && !prevActive && s.game === 'squid') announce([null], s.squid?.mode === 'glass' ? 'မှန်တံတား စပါပြီ! L / R ရွေးပါ!' : 'မီးနီ မီးစိမ်း စပါပြီ! မီးစိမ်းမှာ လှမ်းပါ!');
    if (s.round?.active && !prevActive && s.game === 'chairs') announce([null], 'ထိုင်ခုံလုပွဲ စပါပြီ! သီချင်းရပ်တာနဲ့ sit လို့ ရိုက်ပါ!');
    if (s.round?.active && !prevActive && s.game === 'slap') announce([null], 'ပါးရိုက်ကွင်း စပါပြီ! 1 နဲ့ 2 နဲ့ အားပေးပါ!');
    if (s.round?.active && !prevActive && s.game === 'dance') announce([null], 'ကခုန်ပွဲ စပါပြီ! Comment ရေးရင် ကခုန်သူ ဖြစ်မယ် — Hype ပြည့်ရင် DROP လာမယ်!');
    if (s.round?.active && !prevActive && s.game === 'marble') announce([null], 'မာဘယ်ပြိုင်ပွဲ စပါပြီ! ကိုယ့် မာဘယ် အားပေးကြပါ!');
    if (s.round?.active && !prevActive && s.game === 'evo') announce([null], 'မွန်းစတား ကွင်း စပါပြီ! Comment နဲ့ Like နဲ့ ကိုယ့် monster ကို ကြီးထွားစေပါ!');
    if (s.round?.active && !prevActive && s.game === 'stick') announce([null], 'တုတ်ဒိုင်း စပါပြီ! Gift နဲ့ လက်နက် အဆင့်တက်အောင် ကူပါ!');
    if (s.round?.active && !prevActive && s.game === 'battle') announce([null], 'တိုက်ပွဲကွင်း စပါပြီ! 1 နဲ့ 2 နဲ့ အသင်း ရွေးပါ!');
    if (s.round?.active && !prevActive && s.game === 'horse') announce([null], 'မြင်းပြိုင်ပွဲ စပါပြီ! 1–5 နဲ့ မြင်း ရွေးပါ!');
    if (s.round?.active && !prevActive && s.game === 'tower') announce([null], 'မျှော်စင်တိုက်ပွဲ စပါပြီ! 1 နဲ့ 2 နဲ့ တွန်းပါ!');
    if (s.round?.active && !prevActive && s.game === 'football') announce([null], 'ဘောလုံးတွန်းပွဲ စပါပြီ! 1 အပေါ်၊ 2 အောက် တွန်းပါ!');
    if (s.round?.active && !prevActive && s.game === 'snake') announce([null], 'မြွေ စပါပြီ! ပန်းသီး ပေးပါ၊ ဗုံး သတိထားပါ!');
    if (s.round?.active && !prevActive && s.game === 'math') announce([null], 'သင်္ချာပြိုင်ပွဲ စပါပြီ! A B C D နဲ့ ဖြေပါ!');
    if (s.round?.active && !prevActive && s.game === 'stairs') announce([null], 'လှေကားတက် ၁၀၀၀ စပါပြီ! up လို့ ရိုက်ပြီး တက်ကူပါ!');
    if (s.round?.active && !prevActive && s.game === 'tightrope') announce([null], 'ကြိုးတန်းလမ်းလျှောက် စပါပြီ! ဘယ် ညာ နဲ့ ထိန်းပါ!');
    if (s.round?.active && !prevActive && s.game === 'blob') announce([null], 'ဘလော့ဗ်တိုက်ပွဲ စပါပြီ! join လို့ ရေးပြီး ဝင်ပါ!');
    if (s.round?.active && !prevActive && s.game === 'pimple') announce([null], 'ဝက်ခြံဖောက်ပွဲ စပါပြီ! Gift ပို့ပြီး pop လို့ ဖောက်ပါ!');
    if (s.round?.active && !prevActive && s.game === 'tank') announce([null], 'တင့်ကားတိုက်ပွဲ စပါပြီ! "join" လို့ ရေးပြီး တင့်ကား ဝင်ပါ!');
    if (s.round?.active && !prevActive && s.game === 'boss') announce([null], 'ဘီလူးတိုက်ပွဲ စပါပြီ! "တိုက်" လို့ ရေးပြီး ဖျားပါ!');
    if (s.round?.active && !prevActive && s.game === 'flight') announce([null], `လေယာဉ်စီးခြင်း စပါပြီ! ${s.flight?.destMy || 'ဘာလီ'} သို့ "me" လို့ ရေးပြီး တန်းစီပါ!`);
    if (s.scene === 'festival' && prevScene !== 'festival') announce([null], 'ဘုရားပွဲဈေး ဖွင့်ပါပြီ! မုန့်တွေ အခမဲ့ ဝယ်လို့ရပါတယ် — Gift ပို့ရင် coin ရတယ်!');
    if (s.scene === 'printer' && prevScene !== 'printer') announce([null], 'ပရင်တာ ဖွင့်ပါပြီ! "print" လို့ ရိုက်ပြီး စာရွက် ထုတ်လို့ရပါတယ်!');
    // Per-game round-start SFX + crowd cheer
    if (s.round?.active && !prevActive) {
      if (s.game === 'horse' || s.game === 'race') { SFX.play('bell'); SFX.play('crowdCheer'); }
      else if (s.game === 'football' || s.game === 'penalty' || s.game === 'tugofwar') { SFX.play('whistle'); SFX.play('crowdCheer'); }
      else if (s.game === 'slap' || s.game === 'stick' || s.game === 'battle' || s.game === 'tank' || s.game === 'boss') { SFX.play('gong'); SFX.play('crowdCheer'); }
      else if (s.game === 'quiz' || s.game === 'math' || s.game === 'yama' || s.game === 'squid' || s.game === 'chairs') { SFX.play('bell'); }
      else { SFX.play('wow'); }
    }
    // Periodic ambient crowd & game SFX during active rounds
    const nowSfx = Date.now();
    if (s.round?.active && s.scene === 'game') {
      if (s.game === 'horse' && s.horse?.phase === 'racing' && nowSfx - (onState._lastGallop || 0) > 4500) {
        onState._lastGallop = nowSfx;
        SFX.play('gallop');
      }
      if (['tugofwar', 'horse', 'race', 'football', 'battle', 'tank', 'boss', 'slap', 'stick', 'dance'].includes(s.game) && nowSfx - (onState._lastCheer || 0) > 12000) {
        onState._lastCheer = nowSfx;
        SFX.play('crowdCheer');
      }
    }
    prevScene = s.scene;
    prevActive = !!s.round?.active;
    if (s.game === 'tugofwar' && s.round?.active) {
      const pos = s.tug?.pos || 0;
      const leader = pos > 0 ? 1 : pos < 0 ? -1 : 0;
      if (leader !== 0 && leader !== prevLeader && Date.now() - lastLeadAt > 15000) {
        lastLeadAt = Date.now();
        announce([teamClipKey(leader === 1 ? 't1' : 't2'), 'lead'], `ပွဲကို ${leader === 1 ? t1 : t2} က ဦးဆောင်နေပါတယ်`);
      }
      if (leader !== 0) prevLeader = leader;
    } else prevLeader = 0;
    if (s.game === 'race' && s.round?.active) {
      const pos = s.race?.positions || [0, 0, 0, 0, 0];
      let best = -1, idx = -1;
      pos.forEach((p, i) => { if (p > best) { best = p; idx = i; } });
      const leader = best > 0 ? idx + 1 : 0;
      if (leader !== 0 && leader !== prevRaceLeader && Date.now() - lastRaceLeadAt > 10000) {
        lastRaceLeadAt = Date.now();
        announce(['num', numClipKey(leader), 'lead'], `နံပါတ် ${leader} ဦးဆောင်နေပါပြီ!`);
      }
      if (leader !== 0) prevRaceLeader = leader;
    } else if (s.game !== 'race') prevRaceLeader = 0;
    if (s.game === 'debate' && s.round?.active) {
      const v = s.debate?.votes || { a: 0, b: 0 };
      const leader = v.a > v.b ? 'a' : v.b > v.a ? 'b' : null;
      if (leader && leader !== prevDebateLeader && Date.now() - lastDebateLeadAt > 15000) {
        lastDebateLeadAt = Date.now();
        announce([null], `ပွဲကို ${debateName(leader === 'a' ? s.debate.sideA : s.debate.sideB)} က ဦးဆောင်နေပါတယ်`);
      }
      if (leader) prevDebateLeader = leader;
    } else if (s.game !== 'debate') prevDebateLeader = null;
    // v26 announcer always-on: hype/lobby prompt every 30s — tug hype, or
    // debate lobby (debate selected, no round running). Resets on exit so a
    // fresh lobby prompts immediately.
    if (s.game === 'flight' && s.round?.active && (s.flight?.boarded?.length ?? 0) < 10) {
      if (Date.now() - lastFlightAt > 30000) {
        lastFlightAt = Date.now();
        announce([null], `${s.flight?.destMy || 'ဘာလီ'} သို့ လေယာဉ်ထွက်ဖို့ တန်းစီနေပါတယ် — "me" လို့ မန့်ပြီး စီးပါ!`);
      }
    }
    const inLobbyPrompt = (s.game === 'tugofwar' && s.hype?.active) || (s.game === 'debate' && !s.round?.active);
    if (inLobbyPrompt) {
      if (Date.now() - lastHypePromptAt > 30000) {
        lastHypePromptAt = Date.now();
        announce([null], 'ကိုယ့်အားပေးမယ့်အသင်းကို comment မှာ မန့်ပါ!');
      }
    } else lastHypePromptAt = 0;
    // v26 announcer always-on: final 10 seconds, once per round (timed
    // rounds only — untimed rounds have no endsAt and are skipped).
    if (!s.round?.active) finalCallDone = false;
    else if (s.round.endsAt && s.round.endsAt - Date.now() <= 10000 && s.round.endsAt - Date.now() > 0 && !finalCallDone) {
      finalCallDone = true;
      announce([null], 'နောက်ဆုံးအချိန် ရောက်နေပါပြီ!');
    }
    if (s.uno?.phase === 'playing' && prevUnoPhase !== 'playing') announce(['uno_start'], 'UNO ပွဲစပါပြီ!');
    prevUnoPhase = s.uno?.phase || null;
  }
  function onFx(fx) {
    if (fx.type === 'sfx') { SFX.play(fx.sfx, true); return; }
    if (fx.type === 'win') { SFX.play('win'); SFX.play('crowdCheer'); }
    else if (fx.type === 'gift') { SFX.play('wow'); SFX.play('crowdCheer'); }
    else if (fx.type === 'templeBell') SFX.play('bell');
    else if (fx.type === 'templeFish') SFX.play('tok');
    else if (fx.type === 'bossDown') { SFX.play('gong'); SFX.play('crowdCheer'); }
    else if (fx.type === 'danceDrop') { SFX.play('airhorn'); SFX.play('crowdCheer'); }
    else if (fx.type === 'slapHit' || fx.type === 'stickHit' || fx.type === 'bossHit') SFX.play('hit');
    else if (fx.type === 'tankShot' || fx.type === 'battleShot') SFX.play('pew');
    else if (fx.type === 'goal') { SFX.play('whistle'); SFX.play('crowdCheer'); }
    else if (fx.type === 'follow' || fx.type === 'share') SFX.play('clap');
    else if (fx.type === 'flightBoard') SFX.play('correct');
    else if (fx.type === 'flightUpgrade') { SFX.play('wow'); SFX.play('crowdCheer'); }
    else if (fx.type === 'flightFinalCall' || fx.type === 'flightNew') SFX.play('bell');
    else if (fx.type === 'flightDepart') { SFX.play('airhorn'); SFX.play('crowdCheer'); }
    if (fx.type === 'announceTest') { speak(`မင်္ဂလာပါ! Live Studio အသံစမ်းသပ်မှု အောင်မြင်ပါတယ်`, true, true); return; }
    const sc = currentScene();
    if (!enabled || (sc !== 'tugofwar' && sc !== 'race' && sc !== 'uno' && sc !== 'debate' && sc !== 'yama' && sc !== 'squid' && sc !== 'chairs' && sc !== 'slap' && sc !== 'dance' && sc !== 'marble' && sc !== 'evo' && sc !== 'stick' && sc !== 'battle' && sc !== 'horse' && sc !== 'tower' && sc !== 'football' && sc !== 'snake' && sc !== 'math' && sc !== 'stairs' && sc !== 'tightrope' && sc !== 'tank' && sc !== 'boss' && sc !== 'blob' && sc !== 'pimple' && sc !== 'flight' && sc !== 'festival' && sc !== 'hall' && sc !== 'printer' && sc !== 'gamelist' && sc !== 'bar' && sc !== 'club' && sc !== 'protest')) return;
    const now = Date.now();
    if (fx.type === 'gift') {
      if (now - lastGiftAt > 4000) { lastGiftAt = now; speak(`${fx.nickname || 'မိတ်ဆွေ'} က ${fx.giftName || 'Gift'} ပို့လိုက်ပါပြီ! ကျေးဇူးတင်ပါတယ်!`, false, true); }
    } else if (fx.type === 'join') {
      if (welcomeGreet && now - lastJoinAt > 4000) {
        const lastUid = recentJoiners.get(fx.uid || fx.nickname) || 0;
        if (now - lastUid > 60000) {
          lastJoinAt = now;
          recentJoiners.set(fx.uid || fx.nickname, now);
          if (recentJoiners.size > 200) recentJoiners.clear();
          speak(`မင်္ဂလာပါ ${fx.nickname || 'မိတ်ဆွေ'}! ကြိုဆိုပါတယ်`);
        }
      }
    } else if (fx.type === 'follow') {
      if (now - lastFollowAt > 5000) { lastFollowAt = now; speak(`${fx.nickname || 'မိတ်ဆွေ'} Follow လုပ်ပေးလို့ ကျေးဇူးတင်ပါတယ်!`); }
    } else if (fx.type === 'share') {
      if (now - lastShareAt > 6000) { lastShareAt = now; speak(`${fx.nickname || 'မိတ်ဆွေ'} Share လုပ်ပေးလို့ ကျေးဇူးတင်ပါတယ်!`); }
    } else if (fx.type === 'chat' && commentReader) {
      const txt = String(fx.text || '').trim();
      if (txt.length >= 2 && !/^[0-9a-zA-Z]{1,2}$/.test(txt) && now - lastChatAt > 3000) {
        lastChatAt = now;
        speak(`${fx.nickname || 'မိတ်ဆွေ'} က ${txt}`);
      }
    } else if (fx.type === 'win' && fx.game === 'tugofwar') {
      announce(fx.winner === 't1' ? [teamClipKey('t1'), 'win'] : fx.winner === 't2' ? [teamClipKey('t2'), 'win'] : ['draw'],
        fx.winner === 't1' ? `${teamOf('t1').name} နိုင်သွားပါပြီ!` : fx.winner === 't2' ? `${teamOf('t2').name} နိုင်သွားပါပြီ!` : 'သရေကျသွားပါပြီ!');
    } else if (fx.type === 'win' && fx.game === 'debate') {
      announce([null], fx.winner === 'a' ? `${debateName(state?.debate?.sideA)} နိုင်သွားပါပြီ!` : fx.winner === 'b' ? `${debateName(state?.debate?.sideB)} နိုင်သွားပါပြီ!` : 'သရေကျသွားပါပြီ!');
    } else if (fx.type === 'win' && fx.game === 'yama') {
      announce([null], fx.winner === 'heaven' ? `☁️ ${fx.nickname || 'ဝိဉာဉ်'} နတ်ပြည်သို့ တက်သွားပါပြီ!` : `🔥 ${fx.nickname || 'ဝိဉာဉ်'} ငရဲသို့ ကျသွားပါပြီ!`);
    } else if (fx.type === 'win' && fx.game === 'squid') {
      announce([null], fx.winner ? `🏆 ${fx.nickname || 'တစ်ယောက်'} Squid Game နိုင်သွားပါပြီ!` : 'အားလုံး ထွက်သွားပါပြီ — နိုင်သူမရှိပါ');
    } else if (fx.type === 'win' && fx.game === 'chairs') {
      announce([null], fx.winner ? `🏆 ${fx.nickname || 'တစ်ယောက်'} ထိုင်ခုံလုပွဲ နိုင်သွားပါပြီ!` : 'အားလုံး ထွက်သွားပါပြီ — နိုင်သူမရှိပါ');
    } else if (fx.type === 'win' && fx.game === 'slap') {
      announce([null], fx.winner ? `🏆 ${fx.nickname || 'တစ်ယောက်'} ပါးရိုက်ကွင်း နိုင်သွားပါပြီ! Champion ဖြစ်သွားပြီ!` : 'သရေကျသွားပါပြီ!');
    } else if (fx.type === 'danceDrop') {
      announce([null], 'DROP! တစ်ခန်းလုံး ကဲမယ်!');
    } else if (fx.type === 'win' && fx.game === 'marble') {
      announce([null], fx.winner ? `🏆 ${fx.nickname || 'တစ်ယောက်'} မာဘယ်ပြိုင်ပွဲ နိုင်သွားပါပြီ!` : 'အားလုံး ထွက်သွားပါပြီ — နိုင်သူမရှိပါ');
    } else if (fx.type === 'win' && fx.game === 'evo') {
      announce([null], fx.winner ? `🏆 ${fx.nickname || 'တစ်ယောက်'} ရဲ့ ${fx.stageName || 'မွန်းစတား'} နိုင်သွားပါပြီ!` : 'အားလုံး ထွက်သွားပါပြီ — နိုင်သူမရှိပါ');
    } else if (fx.type === 'win' && fx.game === 'stick') {
      announce([null], fx.winner ? `🏆 ${fx.nickname || 'တစ်ယောက်'} တုတ်ဒိုင်း နိုင်သွားပါပြီ! Champion ဖြစ်သွားပြီ!` : 'သရေကျသွားပါပြီ!');
    } else if (fx.type === 'win' && fx.game === 'battle') {
      announce([null], fx.winner ? `🏆 အသင်း ${fx.winner === 'a' ? 'A' : 'B'} နိုင်သွားပါပြီ!` : 'သရေကျသွားပါပြီ!');
    } else if (fx.type === 'win' && fx.game === 'horse') {
      announce([null], fx.winner !== null && fx.winner !== undefined ? `🏆 ${fx.nickname || 'မြင်း'} နိုင်သွားပါပြီ!` : 'သရေကျသွားပါပြီ!');
    } else if (fx.type === 'win' && fx.game === 'tower') {
      announce([null], fx.winner ? `🏆 ${fx.nickname || 'အသင်း'} နိုင်သွားပါပြီ!` : 'သရေကျသွားပါပြီ!');
    } else if (fx.type === 'win' && fx.game === 'football') {
      announce([null], fx.winner ? `🏆 အသင်း ${fx.winner === 'a' ? 'A' : 'B'} နိုင်သွားပါပြီ!` : 'သရေကျသွားပါပြီ!');
    } else if (fx.type === 'win' && fx.game === 'snake') {
      announce([null], fx.winner ? `🏆 ${fx.nickname || 'တစ်ယောက်'} မြွေ နိုင်သွားပါပြီ!` : 'မြွေ သေသွားပါပြီ!');
    } else if (fx.type === 'win' && fx.game === 'math') {
      announce([null], fx.winner ? `🏆 ${fx.nickname || 'တစ်ယောက်'} သင်္ချာပြိုင်ပွဲ နိုင်သွားပါပြီ!` : 'သရေကျသွားပါပြီ!');
    } else if (fx.type === 'win' && fx.game === 'stairs') {
      announce([null], fx.winner ? `🏆 ${fx.nickname || 'တစ်ယောက်'} လှေကား ၁၀၀၀ တက်နိုင်သွားပါပြီ!` : `လှေကား ${fx.height ?? 0} လှေကား ရောက်ခဲ့တယ်!`);
    } else if (fx.type === 'win' && fx.game === 'tightrope') {
      announce([null], fx.reason === 'crossed' ? '🏆 ကြိုးတန်း ဖြတ်နိုင်သွားပါပြီ!' : `ကြိုးတန်းက ပြုတ်ကျသွားပါပြီ — ${fx.progress ?? 0}% ရောက်ခဲ့တယ်!`);
    } else if (fx.type === 'win' && fx.game === 'blob') {
      announce([null], fx.winner ? `🏆 ${fx.nickname || 'တစ်ယောက်'} ဘလော့ဗ်တိုက်ပွဲ နိုင်သွားပါပြီ!` : 'သရေကျသွားပါပြီ!');
    } else if (fx.type === 'win' && fx.game === 'pimple') {
      announce([null], fx.winner ? `🏆 ${fx.nickname || 'တစ်ယောက်'} ဝက်ခြံဖောက်ပွဲ နိုင်သွားပါပြီ!` : 'သရေကျသွားပါပြီ!');
    } else if (fx.type === 'win' && fx.game === 'tank') {
      announce([null], fx.winner ? `🏆 ${fx.nickname || 'တစ်ယောက်'} တင့်ကားတိုက်ပွဲ နိုင်သွားပါပြီ! ${fx.kills || 0} ကောင် ပစ်လဲခဲ့တယ်!` : 'သရေကျသွားပါပြီ!');
    } else if (fx.type === 'win' && fx.game === 'quiz') {
      announce([null], fx.winner ? `🏆 ${fx.nickname || 'တစ်ယောက်'} ဉာဏ်စမ်းပွဲ နိုင်သွားပါပြီ!` : 'ဉာဏ်စမ်းပွဲ ပြီးသွားပါပြီ — နိုင်သူမရှိပါ');
    } else if (fx.type === 'win' && fx.game === 'penalty') {
      announce([null], fx.winner ? `🏆 ${fx.nickname || 'တစ်ယောက်'} ပင်နယ်တီပွဲ နိုင်သွားပါပြီ!` : 'ပင်နယ်တီပွဲ ပြီးသွားပါပြီ — နိုင်သူမရှိပါ');
    } else if (fx.type === 'bossDown') {
      announce([null], `💥 ဘီလူးမင်း Lv.${fx.level} ကျသွားပြီ! 👑 MVP — ${fx.mvpNickname || 'တစ်ယောက်'}!`);
    } else if (fx.type === 'bossEnd') {
      announce([null], fx.bossAlive ? `😈 အချိန်ကုန်သွားပြီ — ဘီလူးမင်း နိုင်သွားပါပြီ! 👑 MVP — ${fx.mvpNickname || 'တစ်ယောက်'}` : `💥 ဘီလူးမင်း ကျသွားပြီ! 👑 MVP — ${fx.mvpNickname || 'တစ်ယောက်'}`);
    } else if (fx.type === 'flightBoard') {
      if (now - lastFlightFxAt > 8000) { lastFlightFxAt = now; speak(`${fx.nickname || 'တစ်ယောက်'} ${fx.dest || ''} လေယာဉ် Seat ${fx.seat || ''} တက်သွားပါပြီ!`); }
    } else if (fx.type === 'flightUpgrade') {
      if (now - lastFlightFxAt > 8000) { lastFlightFxAt = now; speak(`👑 ${fx.nickname || 'တစ်ယောက်'} ${fx.zone === 'lounge' ? 'LOUNGE' : 'Business'} အဆင့်မြှင့်လိုက်ပါပြီ!`); }
    } else if (fx.type === 'flightFinalCall') {
      announce([null], `FINAL CALL — ${fx.flightNo || ''} ${fx.dest || ''} သို့ ထွက်တော့မယ်!`);
    } else if (fx.type === 'flightDepart') {
      announce([null], `လေယာဉ် ${fx.flightNo || ''} ထွက်သွားပါပြီ!`);
    } else if (fx.type === 'flightNew') {
      announce([null], `နောက် ခရီးစဉ် — ${fx.destMy || ''} သို့ ${fx.flightNo || ''} စပါပြီ!`);
    } else if (fx.type === 'festivalBuy' && fx.paid) {
      // Coin snacks are rare — the announcer calls those out; free buys
      // stay silent so the voice doesn't spam every snack.
      if (now - lastJoinAt > 15000) { lastJoinAt = now; speak(`👑 ${fx.nickname} က ${fx.snack} ဝယ်သွားပါပြီ!`); }
    } else if (fx.type === 'templeFortune') {
      speak(`🔮 ${fx.nickname} ရဲ့ ဗေဒင်က — ${fx.result}!`);
    } else if (fx.type === 'templeDragon') {
      speak(`🐉 ${fx.nickname} က ရွှေနဂါး ပူဇော်ပွဲ ဆင်နွှဲလိုက်ပါပြီ!`);
    } else if (fx.type === 'printGold') {
      if (now - lastJoinAt > 15000) { lastJoinAt = now; speak(`👑 ${fx.nickname} ရွှေစာရွက် ထုတ်လိုက်ပါပြီ!`); }
    } else if (fx.type === 'win' && fx.game === 'race') {
      announce(fx.winner ? ['num', numClipKey(fx.winner), 'win'] : ['draw'],
        fx.winner ? `နံပါတ် ${fx.winner} နိုင်သွားပါပြီ!` : 'သရေကျသွားပါပြီ!');
    } else if (fx.type === 'win' && fx.game === 'uno') {
      if (fx.winner) speak(`${fx.winner} UNO နိုင်သွားပါပြီ!`);
      else announce(['uno_end'], 'UNO ပွဲပြီးသွားပါပြီ!');
    }
  }
  return { onState, onFx };
})();

// -------------------------------------------------------------------- loop
function frame() {
  ctx.clearRect(0, 0, W, H);
  if (!state) { requestAnimationFrame(frame); return; }
  drawHeader();
  const scene = currentScene();
  if (scene === 'hall') drawHall();
  else if (scene === 'bar') drawBar();
  else if (scene === 'club') drawClub();
  else if (scene === 'protest') drawProtest();
  else if (scene === 'festival') drawFestival();
  else if (scene === 'printer') drawPrinter();
  else if (scene === 'gamelist') drawGameList();
  else if (scene === 'tugofwar') { if (state?.hype?.active) drawHype(); else drawTug(); }
  else if (scene === 'race') drawRace();
  else if (scene === 'debate') drawDebate();
  else if (scene === 'yama') drawYama();
  else if (scene === 'squid') drawSquid();
  else if (scene === 'chairs') drawChairs();
  else if (scene === 'slap') drawSlap();
  else if (scene === 'dance') drawDance();
  else if (scene === 'marble') drawMarble();
  else if (scene === 'evo') drawEvo();
  else if (scene === 'stick') drawStick();
  else if (scene === 'battle') drawBattle();
  else if (scene === 'horse') drawHorse();
  else if (scene === 'tower') drawTower();
  else if (scene === 'football') drawFootball();
  else if (scene === 'snake') drawSnake();
  else if (scene === 'math') drawMath();
  else if (scene === 'stairs') drawStairs();
  else if (scene === 'tightrope') drawTightrope();
  else if (scene === 'tank') drawTank();
  else if (scene === 'boss') drawBoss();
  else if (scene === 'blob') drawBlob();
  else if (scene === 'pimple') drawPimple();
  else if (scene === 'flight') drawFlight();
  else if (scene === 'quiz') drawQuiz();
  else if (scene === 'uno') drawUno();
  else drawPenalty();
  // Debate and Yama carry their own bottom cards — the chat ticker and
  // flash banners would sit on top of them, so they are skipped there.
  if (scene !== 'debate' && scene !== 'yama') drawTicker();
  if (scene !== 'debate' && scene !== 'yama') drawFlashes();
  drawFloaters();
  drawParticles();
  drawWelcomeToast(); // join greeting, on top of everything, 5s
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
