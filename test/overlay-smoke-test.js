/* Overlay draw smoke test — no browser needed.
 * Loads public/overlay.js in a vm with stub DOM/canvas/socket, then calls
 * drawYama (via an appended driver) in its three phases (idle, judging,
 * revealed) plus drawDebate and drawHeader, and asserts each runs without
 * throwing and issues real canvas calls. Catches ReferenceErrors / bad
 * state accesses in draw code that the server-side tests cannot see.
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

// --- stub canvas ctx: records calls, tolerates any property/method ---
const calls = [];
function makeCtx() {
  return new Proxy({}, {
    get(t, k) {
      if (k === 'measureText') return () => ({ width: 10 });
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (typeof k === 'string') return (...a) => { calls.push(k); };
      return undefined;
    },
    set() { return true; },
  });
}
const ctxStub = makeCtx();
const cvStub = { width: 0, height: 0, style: {}, getContext: () => ctxStub };
class ImageStub {
  constructor() { this.naturalWidth = 1152; this.naturalHeight = 2048; }
  set src(v) { this._src = v; setTimeout(() => { if (this.onload) this.onload(); }, 0); }
  get src() { return this._src; }
}
const handlers = {};
const socketStub = { on: (ev, fn) => { handlers[ev] = fn; socketStub['__h_' + ev] = fn; }, emit: () => {} };
const els = {};
const documentStub = {
  getElementById: (id) => (id === 'cv' ? cvStub : (els[id] || (els[id] = { style: {}, getContext: () => ctxStub }))),
  createElement: () => ({ style: {}, getContext: () => ctxStub }),
  addEventListener() {},
};
let rafCount = 0;
const sandbox = {
  console,
  calls,
  setTimeout, clearTimeout, setInterval, clearInterval,
  document: documentStub,
  window: {
    devicePixelRatio: 1, innerWidth: 1080, innerHeight: 1920,
    addEventListener() {},
    speechSynthesis: { getVoices: () => [] },
  },
  location: { search: '?game=yama' },
  URLSearchParams,
  Image: ImageStub,
  io: () => socketStub,
  requestAnimationFrame: () => { rafCount += 1; }, // don't loop
};
vm.createContext(sandbox);
const src = fs.readFileSync(path.join(ROOT, 'public/overlay.js'), 'utf8');
// Driver appended to the same script so it can close over script-scoped
// `state`, `drawYama`, `drawDebate`, `drawHeader`.
const driver = `
;globalThis.__test = {
  drawYama, drawDebate, drawHeader, drawProtest, drawSquid, drawGameList, drawFestival, drawChairs, drawSlap, drawDance, drawMarble, drawEvo, drawStick, drawBattle, drawHall, drawPrinter, drawHorse, drawTower, drawFootball, drawSnake, drawMath, drawStairs, drawTightrope, drawBlob, drawPimple, drawTank, drawBoss, drawWelcomeToast, Announcer,
  setState: (s) => { state = s; },
  setWelcome: (w) => { welcomeToast = w; },
  getWelcome: () => welcomeToast,
  emitFx: (fx) => { const h = io()['__h_fx']; if (h) h(fx); },
};`;
vm.runInContext(src + driver, sandbox, { filename: 'overlay.js' });

function baseState(yama) {
  return {
    connection: { status: 'sim', viewerCount: 42, roomId: null },
    audience: { total: 3, list: [
      { uid: 'm1', nickname: 'March1', avatar: null, color: '#f87171', tier: 1, eng: { chat: 2, like: 5, share: 1, gift: 0 } },
      { uid: 'm2', nickname: 'March2', avatar: null, color: '#4ade80', tier: 1, eng: { chat: 0, like: 0, share: 0, gift: 0 } },
      { uid: 'm3', nickname: 'March3', avatar: null, color: '#38bdf8', tier: 2, eng: { chat: 1, like: 0, share: 0, gift: 2 } },
    ] },
    topGifters: [],
    round: { active: true, phase: 'judging', roundNo: 1, startedAt: Date.now(), endsAt: Date.now() + 10000 },
    scene: 'game', game: 'yama',
    teams: { t1: { name: 'Arsenal', short: 'ARS' }, t2: { name: 'Man City', short: 'MCI' } },
    tug: { score: { t1: 0, t2: 0 }, pos: 0, team1: [], team2: [] },
    debate: { sideA: { name: 'မက်ဆီ' }, sideB: { name: 'ရိုနယ်ဒို' }, votes: { a: 0, b: 0 }, phase: 'idle', winner: null, minutes: 60 },
    race: { type: 'running', positions: [0, 0, 0, 0, 0], supporters: [0, 0, 0, 0, 0], winner: null, phase: 'idle' },
    quiz: { qIndex: -1, question: null, category: 'general', phase: 'idle' },
    penalty: { shooters: {}, scores: [], phase: 'idle', lastShot: null },
    uno: null,
    music: { enabled: false, loop: 'chill', customUrl: '' },
    announcer: { enabled: false, voiceId: 'nilar', voice: null },
    yama,
    squid: { mode: 'redlight', players: [], light: 'green', lightEndsAt: null, revealed: [], winner: null, phase: 'idle' },
    gamelist: { votes: { tugofwar: 0, quiz: 0, penalty: 0, race: 0, debate: 0, yama: 0, uno: 0, squid: 0, chairs: 0, slap: 0, dance: 0, marble: 0, evo: 0, stick: 0, battle: 0 } },
    chairs: { players: [], chairs: 0, round: 0, phase: 'idle', winner: null, musicEndsAt: null, sitEndsAt: null, hearts: 0 },
    slap: { champion: null, challenger: null, queue: [], hp: { champ: 100, chall: 100 }, phase: 'idle', winner: null, roundEndsAt: null },
    dance: { dancers: [], hype: 0, drop: false, dropEndsAt: null, spotlightUid: null, spotlightEndsAt: null, phase: 'idle', roundEndsAt: null },
    marble: { racers: [], phase: 'idle', winner: null, roundEndsAt: null },
    evo: { monsters: [], phase: 'idle', winner: null, roundEndsAt: null },
    stick: { champion: null, challenger: null, queue: [], phase: 'idle', winner: null, roundEndsAt: null },
    battle: { teamA: [], teamB: [], kills: { a: 0, b: 0 }, phase: 'idle', winner: null, roundEndsAt: null },
    festival: { coins: { m3: 5 }, bought: [
      { uid: 'm3', nickname: 'March3', snack: 'lone-gyi', name: 'မုန့်လုံးကြီး', emoji: '👑', paid: true, ts: Date.now() },
      { uid: 'm1', nickname: 'March1', snack: 'let-saung', name: 'မုန့်လက်ဆောင်း', emoji: '🍜', paid: false, ts: Date.now() },
    ] },
    temple: {
      merit: [{ uid: 'm1', nickname: 'March1', points: 21 }, { uid: 'm3', nickname: 'March3', points: 10 }],
      lanterns: [{ uid: 'm1', nickname: 'March1', wish: 'မိသားစု ကျန်းမာပါစေ', bornAt: Date.now() }],
      fortunes: [{ uid: 'm2', nickname: 'March2', result: 'ကံကောင်းတယ် 🍀', bornAt: Date.now() }],
      lastFishAt: Date.now(), lastBellAt: Date.now(),
    },
    printer: { papers: [
      { uid: 'm1', nickname: 'March1', text: 'မင်္ဂလာပါ!', gold: false, bornAt: Date.now() },
      { uid: 'm3', nickname: 'March3', text: '🎁 Rose 🌹', gold: true, bornAt: Date.now() - 5000 },
    ] },
    // v24 — full states for the smoke draws below.
    horse: { phase: 'racing', lanes: [
      { name: 'မြန်မာ', flag: '🇲🇲', pos: 70, backers: 3 },
      { name: 'ထိုင်း', flag: '🇹🇭', pos: 55, backers: 2 },
      { name: 'ဗီယက်နမ်', flag: '🇻🇳', pos: 40, backers: 1 },
      { name: 'အင်ဒိုနီးရှား', flag: '🇮🇩', pos: 20, backers: 0 },
      { name: 'တရုတ်', flag: '🇨🇳', pos: 10, backers: 0 },
    ], winner: null, roundEndsAt: Date.now() + 60000 },
    tower: { phase: 'fighting', pos: 62, names: { a: 'ယောက်ျားလေးအသင်း', b: 'မိန်းကလေးအသင်း' }, winner: null, roundEndsAt: Date.now() + 60000 },
    football: { phase: 'playing', pos: 58, goals: { a: 1, b: 0 }, winner: null, roundEndsAt: Date.now() + 60000 },
    snake: { phase: 'playing', score: 3, body: [[3, 7], [2, 7], [1, 7]], dir: 'R', apples: [{ col: 5, row: 3, byUid: 's1', byNickname: 'SnakeFeeder' }], bombs: [{ col: 6, row: 9, byUid: 's2', byNickname: 'Bomber' }], fed: { s1: { nickname: 'SnakeFeeder', n: 2 } }, winner: null, roundEndsAt: Date.now() + 60000 },
    math: { phase: 'answering', qIndex: 2, q: { a: 7, op: '+', b: 5, answer: 12, options: [12, 11, 13, 17] }, scores: { m1: { nickname: 'MathStar', points: 2 }, m2: { nickname: 'Math2', points: 1 } }, winner: null, roundEndsAt: Date.now() + 60000 },
    stairs: { phase: 'climbing', height: 250, ups: { st1: { nickname: 'Climber', ups: 12 }, st2: { nickname: 'Climber2', ups: 5 } }, winner: null, roundEndsAt: Date.now() + 60000 },
    tightrope: { phase: 'walking', progress: 40, balance: -8, steadied: { t1: { nickname: 'Steadier', n: 3 } }, winner: null, crossed: false, roundEndsAt: Date.now() + 60000 },
    blob: { phase: 'brawl', blobs: [
      { uid: 'bl1', nickname: 'Blob1', hp: 40, maxHp: 50, x: 300, y: 600, size: 2 },
      { uid: 'bl2', nickname: 'Blob2', hp: 25, maxHp: 50, x: 700, y: 900, size: 1 },
      { uid: 'bl3', nickname: 'Blob3', hp: 0, maxHp: 50, x: 500, y: 1200, size: 1 },
    ], winner: null, roundEndsAt: Date.now() + 60000 },
    pimple: { phase: 'popping', pimples: [
      { id: 1, x: 300, y: 600, r: 24 },
      { id: 2, x: 700, y: 900, r: 30 },
      { id: 3, x: 500, y: 1200, r: 20 },
    ], pops: { p1: { nickname: 'Popper', pops: 3 }, p2: { nickname: 'Popper2', pops: 1 } }, winner: null, roundEndsAt: Date.now() + 60000 },
    // v25 — tank.
    tank: { phase: 'fighting', tanks: [
      { uid: 'tk1', nickname: 'Tank1', x: 300, y: 900, hp: 80, maxHp: 100, kills: 2, powerShots: 1, color: '#ef4444' },
      { uid: 'tk2', nickname: 'Tank2', x: 700, y: 1100, hp: 45, maxHp: 100, kills: 1, powerShots: 0, color: '#3b82f6' },
      { uid: 'tk3', nickname: 'Tank3', x: 500, y: 1400, hp: 0, maxHp: 100, kills: 0, powerShots: 0, color: '#facc15' },
    ], top5: [
      { uid: 'tk1', nickname: 'Tank1', kills: 2, hp: 80 },
      { uid: 'tk2', nickname: 'Tank2', kills: 1, hp: 45 },
      { uid: 'tk3', nickname: 'Tank3', kills: 0, hp: 0 },
    ], winner: null, roundEndsAt: Date.now() + 60000 },
  };
}

(async () => {
  // Let stub Images "load" so logoImg() returns the bg image (the
  // drawImage path) instead of the dark fallback fill.
  await new Promise((r) => setTimeout(r, 50));
  const T = sandbox.__test;

  const idle = { queue: [], current: null, heaven: [], hell: [], heavenScore: 0, hellScore: 0, votes: { heaven: 0, hell: 0 }, bribes: 0, judgeSecs: 15, phase: 'idle', verdict: null, bribeWorked: null, judgeEndsAt: null };
  const judging = { queue: [{ uid: 'j2', nickname: 'J2' }], current: { uid: 'j1', nickname: 'J1' }, heaven: ['A', 'B', 'C'], hell: ['X', 'Y'], heavenScore: 3, hellScore: 2, votes: { heaven: 4, hell: 2 }, bribes: 1, judgeSecs: 15, phase: 'judging', verdict: null, bribeWorked: null, judgeEndsAt: Date.now() + 10000 };
  const revealed = { ...judging, queue: [], votes: { heaven: 5, hell: 2 }, phase: 'revealed', verdict: 'heaven', bribeWorked: true, judgeEndsAt: null };

  function run(name, fn, min) {
    calls.length = 0;
    try { fn(); check(name, calls.length > (min ?? 20), `only ${calls.length} canvas calls`); }
    catch (e) { check(name, false, e.message); }
  }

  console.log('== overlay draw smoke (yama) ==');
  T.setState(baseState(idle));
  run('drawYama idle (no soul) runs + draws', () => T.drawYama());
  T.setState(baseState(judging));
  run('drawYama judging (soul + crowds + vote bar) runs + draws', () => T.drawYama());
  T.setState(baseState(revealed));
  run('drawYama revealed heaven runs + draws', () => T.drawYama());
  T.setState(baseState({ ...revealed, verdict: 'hell', bribeWorked: false }));
  run('drawYama revealed hell runs + draws', () => T.drawYama());
  T.setState(baseState(idle));
  run('drawHeader on yama scene runs + draws', () => T.drawHeader());
  T.setState(baseState(idle));
  run('drawDebate still runs + draws (no regression)', () => T.drawDebate());
  T.setState(baseState(idle));
  run('drawProtest (marchers + placards + banner) runs + draws', () => T.drawProtest());

  console.log('== overlay draw smoke (squid + game list) ==');
  const squidRed = { mode: 'redlight', players: [
    { uid: 's1', nickname: 'March1', pos: 6, out: false, lastPick: null },
    { uid: 's2', nickname: 'March2', pos: 2, out: false, lastPick: null },
    { uid: 's3', nickname: 'March3', pos: 0, out: true, lastPick: null },
  ], light: 'red', lightEndsAt: Date.now() + 2000, revealed: [], winner: null, phase: 'playing' };
  const squidGlass = { mode: 'glass', players: [
    { uid: 's1', nickname: 'March1', pos: 3, out: false, lastPick: 'L' },
    { uid: 's2', nickname: 'March2', pos: 1, out: false, lastPick: 'R' },
    { uid: 's3', nickname: 'March3', pos: 0, out: true, lastPick: 'L' },
  ], light: 'green', lightEndsAt: null, revealed: [{ panel: 0, side: 'L' }, { panel: 1, side: 'R' }, { panel: 2, side: 'L' }], winner: null, phase: 'playing' };
  const squidWon = { ...squidRed, players: [{ uid: 's1', nickname: 'March1', pos: 10, out: false, lastPick: null }], light: 'green', winner: 's1', phase: 'finished' };
  T.setState({ ...baseState(idle), game: 'squid', squid: squidRed });
  run('drawSquid red light (players + out column) runs + draws', () => T.drawSquid());
  T.setState({ ...baseState(idle), game: 'squid', squid: squidGlass });
  run('drawSquid glass bridge (tiles + revealed) runs + draws', () => T.drawSquid());
  T.setState({ ...baseState(idle), game: 'squid', squid: squidWon });
  run('drawSquid winner banner runs + draws', () => T.drawSquid());
  T.setState({ ...baseState(idle), scene: 'gamelist', gamelist: { votes: { tugofwar: 2, quiz: 0, penalty: 0, race: 1, debate: 0, yama: 0, uno: 0, squid: 5, chairs: 3, slap: 1, dance: 4, marble: 2, evo: 6, stick: 3, battle: 1, horse: 7, tower: 2, football: 0, snake: 1, math: 3, stairs: 0, tightrope: 1, tank: 0, blob: 2, pimple: 0 } } });
  run('drawGameList (menu + vote bars) runs + draws', () => T.drawGameList());
  T.setState({ ...baseState(idle), scene: 'festival' });
  run('drawFestival (menu + shoppers + snacks + paid look + badges) runs + draws', () => T.drawFestival());

  console.log('== overlay draw smoke (chairs + slap) ==');
  const chairsMusic = { players: [
    { uid: 'c1', nickname: 'Chair1', seated: false, out: false, sat: 0 },
    { uid: 'c2', nickname: 'Chair2', seated: false, out: false, sat: 0 },
    { uid: 'c3', nickname: 'Chair3', seated: false, out: false, sat: 0 },
    { uid: 'c4', nickname: 'Chair4', seated: false, out: true, sat: 0 },
  ], chairs: 2, round: 1, phase: 'music', winner: null, musicEndsAt: Date.now() + 5000, sitEndsAt: null, hearts: 12 };
  const chairsSit = { ...chairsMusic, chairs: 2, round: 1, phase: 'sit', musicEndsAt: null, sitEndsAt: Date.now() + 3000,
    players: [
      { uid: 'c1', nickname: 'Chair1', seated: true, out: false, sat: 1 },
      { uid: 'c2', nickname: 'Chair2', seated: true, out: false, sat: 1 },
      { uid: 'c3', nickname: 'Chair3', seated: false, out: false, sat: 0 },
      { uid: 'c4', nickname: 'Chair4', seated: false, out: true, sat: 0 },
    ] };
  const chairsWon = { ...chairsMusic, chairs: 0, round: 2, phase: 'finished', musicEndsAt: null, sitEndsAt: null, winner: 'c1',
    players: [{ uid: 'c1', nickname: 'Chair1', seated: true, out: false, sat: 2 }] };
  T.setState({ ...baseState(idle), game: 'chairs', chairs: chairsMusic });
  run('drawChairs music (orbiting players + chair circle) runs + draws', () => T.drawChairs());
  T.setState({ ...baseState(idle), game: 'chairs', chairs: chairsSit });
  run('drawChairs sit (seated on chairs + standing) runs + draws', () => T.drawChairs());
  T.setState({ ...baseState(idle), game: 'chairs', chairs: chairsWon });
  run('drawChairs winner banner runs + draws', () => T.drawChairs());
  const slapFight = { champion: { uid: 's1', nickname: 'Champ1', streak: 2 }, challenger: { uid: 's2', nickname: 'Chall1' },
    queue: [{ uid: 's3', nickname: 'Queue1' }, { uid: 's4', nickname: 'Queue2' }], hp: { champ: 65, chall: 40 }, phase: 'fighting', winner: null, roundEndsAt: Date.now() + 60000 };
  const slapWon = { ...slapFight, hp: { champ: 65, chall: 0 }, phase: 'finished', winner: { side: 'champ', uid: 's1', nickname: 'Champ1' }, roundEndsAt: null };
  T.setState({ ...baseState(idle), game: 'slap', slap: slapFight });
  run('drawSlap fighting (HP bars + stick fighters + queue) runs + draws', () => T.drawSlap());
  T.setState({ ...baseState(idle), game: 'slap', slap: slapWon });
  run('drawSlap winner banner runs + draws', () => T.drawSlap());

  console.log('== overlay draw smoke (dance + marble + evo + stick + battle) ==');
  const danceParty = { dancers: [
    { uid: 'd1', nickname: 'Dancer1', size: 2, spotlight: true },
    { uid: 'd2', nickname: 'Dancer2', size: 1, spotlight: false },
    { uid: 'd3', nickname: 'Dancer3', size: 3, spotlight: false },
    { uid: 'd4', nickname: 'Dancer4', size: 1, spotlight: false },
  ], hype: 75, drop: false, dropEndsAt: null, spotlightUid: 'd1', spotlightEndsAt: Date.now() + 5000, phase: 'party', roundEndsAt: Date.now() + 90000 };
  const danceDrop = { ...danceParty, hype: 0, drop: true, dropEndsAt: Date.now() + 3000, spotlightUid: null, spotlightEndsAt: null };
  T.setState({ ...baseState(idle), game: 'dance', dance: danceParty });
  run('drawDance party (hype bar + dancer grid + spotlight) runs + draws', () => T.drawDance());
  T.setState({ ...baseState(idle), game: 'dance', dance: danceDrop });
  run('drawDance DROP flash runs + draws', () => T.drawDance());
  const marbleRacing = { racers: [
    { uid: 'm1', nickname: 'Marble1', pos: 62, boost: 2, out: false },
    { uid: 'm2', nickname: 'Marble2', pos: 41, boost: 0, out: false },
    { uid: 'm3', nickname: 'Marble3', pos: 18, boost: 0, out: false },
  ], phase: 'racing', winner: null, roundEndsAt: Date.now() + 45000 };
  const marbleWon = { ...marbleRacing, phase: 'finished', winner: 'm1', racers: [{ uid: 'm1', nickname: 'Marble1', pos: 100, boost: 0, out: false }] };
  T.setState({ ...baseState(idle), game: 'marble', marble: marbleRacing });
  run('drawMarble racing (lanes + progress + boost) runs + draws', () => T.drawMarble());
  T.setState({ ...baseState(idle), game: 'marble', marble: marbleWon });
  run('drawMarble winner banner runs + draws', () => T.drawMarble());
  const evoArena = { monsters: [
    { uid: 'e1', nickname: 'Evo1', xp: 65, stage: 3, form: 0 },
    { uid: 'e2', nickname: 'Evo2', xp: 12, stage: 1, form: 2 },
    { uid: 'e3', nickname: 'Evo3', xp: 170, stage: 5, form: 1 },
  ], phase: 'arena', winner: null, roundEndsAt: Date.now() + 60000 };
  const evoWon = { ...evoArena, phase: 'finished', winner: 'e3', monsters: [{ uid: 'e3', nickname: 'Evo3', xp: 170, stage: 5, form: 1 }] };
  T.setState({ ...baseState(idle), game: 'evo', evo: evoArena });
  run('drawEvo arena (monsters + stages + XP bars + top-3) runs + draws', () => T.drawEvo());
  T.setState({ ...baseState(idle), game: 'evo', evo: evoWon });
  run('drawEvo winner banner runs + draws', () => T.drawEvo());
  const stickFight = { champion: { uid: 'k1', nickname: 'StickChamp', hp: 80, maxHp: 100, banked: 60, streak: 1, cls: 1 }, challenger: { uid: 'k2', nickname: 'StickChall', hp: 55, maxHp: 100, banked: 10, streak: 0, cls: 0 },
    queue: [{ uid: 'k3', nickname: 'StickQueue' }], phase: 'fighting', winner: null, roundEndsAt: Date.now() + 60000 };
  const stickWon = { ...stickFight, champion: { ...stickFight.champion, hp: 40, streak: 2 }, challenger: { uid: 'k2', nickname: 'StickChall', hp: 0, maxHp: 100, banked: 10, streak: 0, cls: 0 }, phase: 'finished', winner: { side: 'champ', uid: 'k1', nickname: 'StickChamp' }, roundEndsAt: null };
  T.setState({ ...baseState(idle), game: 'stick', stick: stickFight });
  run('drawStick fighting (HP bars + weapons + classes + queue) runs + draws', () => T.drawStick());
  T.setState({ ...baseState(idle), game: 'stick', stick: stickWon });
  run('drawStick winner banner runs + draws', () => T.drawStick());
  const battleBrawl = { teamA: [
    { uid: 'b1', nickname: 'BattleA1', hp: 30, maxHp: 50, dead: false },
    { uid: 'b2', nickname: 'BattleA2', hp: 0, maxHp: 50, dead: true },
  ], teamB: [
    { uid: 'b3', nickname: 'BattleB1', hp: 45, maxHp: 50, dead: false },
    { uid: 'b4', nickname: 'BattleB2', hp: 12, maxHp: 50, dead: false },
  ], kills: { a: 2, b: 1 }, phase: 'brawl', winner: null, roundEndsAt: Date.now() + 60000 };
  const battleWon = { ...battleBrawl, kills: { a: 10, b: 3 }, phase: 'finished', winner: 'a', roundEndsAt: null };
  T.setState({ ...baseState(idle), game: 'battle', battle: battleBrawl });
  run('drawBattle brawl (teams + mini HP bars + dead fighter) runs + draws', () => T.drawBattle());
  T.setState({ ...baseState(idle), game: 'battle', battle: battleWon });
  run('drawBattle winner banner runs + draws', () => T.drawBattle());

  console.log('== overlay draw smoke (temple hall + printer) ==');
  T.setState({ ...baseState(idle), scene: 'hall' });
  run('drawHall (temple bg + kneeling devotees + fish + bell + lanterns + fortune + merit board) runs + draws', () => T.drawHall());
  T.setState({ ...baseState(idle), scene: 'hall', temple: { merit: [], lanterns: [], fortunes: [], lastFishAt: 0, lastBellAt: 0 } });
  run('drawHall empty temple (no merit, no lanterns) runs + draws', () => T.drawHall());
  T.setState({ ...baseState(idle), scene: 'printer' });
  run('drawPrinter (printer bg + floating papers + gold paper) runs + draws', () => T.drawPrinter());
  T.setState({ ...baseState(idle), scene: 'printer', printer: { papers: [] } });
  run('drawPrinter empty (no papers) runs + draws', () => T.drawPrinter());

  console.log('== overlay draw smoke (v24 horse + tower + football + snake + math) ==');
  T.setState({ ...baseState(idle), game: 'horse' });
  run('drawHorse racing (5 lanes + backers) runs + draws', () => T.drawHorse());
  T.setState({ ...baseState(idle), game: 'horse', horse: { ...baseState(idle).horse, phase: 'finished', winner: 0, lanes: baseState(idle).horse.lanes.map((l, i) => ({ ...l, pos: i === 0 ? 100 : l.pos })) } });
  run('drawHorse winner banner (lane 0 = Myanmar, falsy index) runs + draws', () => T.drawHorse());
  T.setState({ ...baseState(idle), game: 'horse', horse: { phase: 'idle', lanes: baseState(idle).horse.lanes.map((l) => ({ ...l, pos: 0, backers: 0 })), winner: null, roundEndsAt: null } });
  run('drawHorse idle (all at start line) runs + draws', () => T.drawHorse());
  T.setState({ ...baseState(idle), game: 'tower' });
  run('drawTower fighting (HP bars + front line) runs + draws', () => T.drawTower());
  T.setState({ ...baseState(idle), game: 'tower', tower: { phase: 'finished', pos: 100, names: { a: 'ယောက်ျားလေးအသင်း', b: 'မိန်းကလေးအသင်း' }, winner: 'a', roundEndsAt: null } });
  run('drawTower winner banner runs + draws', () => T.drawTower());
  T.setState({ ...baseState(idle), game: 'football' });
  run('drawFootball playing (ball + scoreboard) runs + draws', () => T.drawFootball(), 10);
  T.setState({ ...baseState(idle), game: 'football', football: { phase: 'goal', pos: 100, goals: { a: 3, b: 1 }, winner: null, roundEndsAt: Date.now() + 60000 } });
  run('drawFootball goal flash runs + draws', () => T.drawFootball(), 10);
  T.setState({ ...baseState(idle), game: 'snake' });
  run('drawSnake playing (grid + body + apple + bomb) runs + draws', () => T.drawSnake());
  T.setState({ ...baseState(idle), game: 'snake', snake: { phase: 'idle', score: 0, body: [[3, 7], [2, 7], [1, 7]], dir: 'R', apples: [], bombs: [], fed: {}, winner: null, roundEndsAt: null } });
  run('drawSnake idle (empty board) runs + draws', () => T.drawSnake());
  T.setState({ ...baseState(idle), game: 'math' });
  run('drawMath answering (question + 4 options + top-3) runs + draws', () => T.drawMath());
  T.setState({ ...baseState(idle), game: 'math', math: { phase: 'finished', qIndex: 9, q: null, scores: { m1: { nickname: 'MathStar', points: 7 } }, winner: 'm1', roundEndsAt: null } });
  run('drawMath finished winner runs + draws', () => T.drawMath());
  T.setState({ ...baseState(idle), game: 'math', math: { phase: 'idle', qIndex: 0, q: null, scores: {}, winner: null, roundEndsAt: null } });
  run('drawMath idle (no question yet) runs + draws', () => T.drawMath(), 10);

  console.log('== overlay draw smoke (v24 stairs + tightrope + blob + pimple) ==');
  T.setState({ ...baseState(idle), game: 'stairs' });
  run('drawStairs climbing (height bar + climber + top helper) runs + draws', () => T.drawStairs());
  T.setState({ ...baseState(idle), game: 'stairs', stairs: { phase: 'finished', height: 1000, ups: { st1: { nickname: 'Climber', ups: 120 } }, winner: 'st1', roundEndsAt: null } });
  run('drawStairs finished winner runs + draws', () => T.drawStairs());
  T.setState({ ...baseState(idle), game: 'tightrope' });
  run('drawTightrope walking (balance meter + rope + walker) runs + draws', () => T.drawTightrope());
  T.setState({ ...baseState(idle), game: 'tightrope', tightrope: { phase: 'finished', progress: 62, balance: 51, steadied: { t1: { nickname: 'Steadier', n: 3 } }, winner: 't1', crossed: false, roundEndsAt: null } });
  run('drawTightrope fall (balance past edge) runs + draws', () => T.drawTightrope());
  T.setState({ ...baseState(idle), game: 'tightrope', tightrope: { phase: 'finished', progress: 100, balance: 2, steadied: { t1: { nickname: 'Steadier', n: 9 } }, winner: 't1', crossed: true, roundEndsAt: null } });
  run('drawTightrope crossed winner runs + draws', () => T.drawTightrope());
  T.setState({ ...baseState(idle), game: 'blob' });
  run('drawBlob brawl (blobs + HP bars + dead blob) runs + draws', () => T.drawBlob());
  T.setState({ ...baseState(idle), game: 'blob', blob: { phase: 'idle', blobs: [], winner: null, roundEndsAt: null } });
  run('drawBlob idle (no blobs) runs + draws', () => T.drawBlob(), 10);
  T.setState({ ...baseState(idle), game: 'pimple' });
  run('drawPimple popping (pimples + top-3) runs + draws', () => T.drawPimple());
  T.setState({ ...baseState(idle), game: 'pimple', pimple: { phase: 'popping', pimples: [], pops: {}, winner: null, roundEndsAt: Date.now() + 60000 } });
  run('drawPimple empty (no pimples, hint line) runs + draws', () => T.drawPimple(), 10);
  T.setState({ ...baseState(idle), game: 'pimple', pimple: { phase: 'finished', pimples: [{ id: 1, x: 300, y: 600, r: 24 }], pops: { p1: { nickname: 'Popper', pops: 5 } }, winner: 'p1', roundEndsAt: null } });
  run('drawPimple finished winner runs + draws', () => T.drawPimple());

  console.log('== overlay draw smoke (v25 tank) ==');
  T.setState({ ...baseState(idle), game: 'tank' });
  run('drawTank fighting (tanks + leaderboard + powered tank + dead tank) runs + draws', () => T.drawTank());
  T.setState({ ...baseState(idle), game: 'tank', tank: { phase: 'finished', tanks: [
    { uid: 'tk1', nickname: 'Tank1', x: 300, y: 900, hp: 60, maxHp: 100, kills: 3, powerShots: 0, color: '#ef4444' },
    { uid: 'tk2', nickname: 'Tank2', x: 700, y: 1100, hp: 0, maxHp: 100, kills: 1, powerShots: 0, color: '#3b82f6' },
  ], top5: [
    { uid: 'tk1', nickname: 'Tank1', kills: 3, hp: 60 },
    { uid: 'tk2', nickname: 'Tank2', kills: 1, hp: 0 },
  ], winner: 'tk1', roundEndsAt: null } });
  run('drawTank finished winner runs + draws', () => T.drawTank());
  T.setState({ ...baseState(idle), game: 'tank', tank: { phase: 'idle', tanks: [], top5: [], winner: null, roundEndsAt: null } });
  run('drawTank idle (no tanks) runs + draws', () => T.drawTank(), 10);

  console.log('== overlay draw smoke (v25 welcome toast) ==');
  run('drawWelcomeToast (fresh join) draws the gold pill + text', () => { T.setWelcome({ nickname: 'SmokeUser', t0: Date.now() }); T.drawWelcomeToast(); }, 3);
  calls.length = 0;
  T.setWelcome({ nickname: 'OldUser', t0: Date.now() - 6000 });
  try { T.drawWelcomeToast(); check('drawWelcomeToast (expired join) draws nothing', calls.length === 0, `got ${calls.length} calls`); } catch (e) { check('drawWelcomeToast (expired join) draws nothing', false, e.message); }
  T.setWelcome(null);
  T.emitFx({ type: 'join', nickname: 'FxUser', game: 'tank' });
  check('join fx sets the welcome toast (nickname kept)', T.getWelcome() && T.getWelcome().nickname === 'FxUser', JSON.stringify(T.getWelcome()));
  T.setWelcome(null);

  console.log('== overlay draw smoke (v26 boss) ==');
  T.setState({ ...baseState(idle), game: 'boss', boss: { level: 1, hp: 600, maxHp: 1000, top5: [{ uid: 'b1', nickname: 'Fighter1', dmg: 400 }, { uid: 'b2', nickname: 'Fighter2', dmg: 200 }], phase: 'fighting', mvp: null, roundEndsAt: Date.now() + 60000 } });
  run('drawBoss fighting (boss art + HP bar + damage board) runs + draws', () => T.drawBoss());
  T.setState({ ...baseState(idle), game: 'boss', boss: { level: 1, hp: 0, maxHp: 1000, top5: [{ uid: 'b1', nickname: 'Fighter1', dmg: 1000 }], phase: 'celebrating', mvp: 'b1', roundEndsAt: null } });
  run('drawBoss celebrating MVP banner runs + draws', () => T.drawBoss());
  T.setState({ ...baseState(idle), game: 'boss', boss: { level: 2, hp: 900, maxHp: 1500, top5: [{ uid: 'b1', nickname: 'Fighter1', dmg: 600 }], phase: 'finished', mvp: 'b1', roundEndsAt: null } });
  run('drawBoss finished boss-wins banner runs + draws', () => T.drawBoss());
  T.setState({ ...baseState(idle), game: 'boss', boss: { level: 1, hp: 1000, maxHp: 1000, top5: [], phase: 'idle', mvp: null, roundEndsAt: null } });
  run('drawBoss idle (no damage) runs + draws', () => T.drawBoss());
  try { T.emitFx({ type: 'bossHit', nickname: 'FxFighter', dmg: 50, source: 'hit' }); T.emitFx({ type: 'bossRoar', level: 1, hp: 400 }); T.emitFx({ type: 'bossDown', level: 1, mvp: 'b1', mvpNickname: 'Fighter1' }); T.emitFx({ type: 'bossSpawn', level: 2 }); check('boss fx branches (hit/roar/down/spawn) run without error', true); } catch (e) { check('boss fx branches (hit/roar/down/spawn) run without error', false, e.message); }

  console.log('== announcer onState smoke (v26) ==');
  const annState = (over) => ({ ...baseState(idle), announcer: { enabled: false, voiceId: 'nilar', voice: null }, ...over });
  try {
    T.Announcer.onState(annState({ game: 'tugofwar', hype: { active: true, startedAt: Date.now() }, round: { active: false, phase: 'idle', roundNo: 0, startedAt: null, endsAt: null } }));
    T.Announcer.onState(annState({ game: 'debate', round: { active: false, phase: 'idle', roundNo: 0, startedAt: null, endsAt: null } }));
    T.Announcer.onState(annState({ game: 'tank', round: { active: true, phase: 'fighting', roundNo: 1, startedAt: Date.now(), endsAt: Date.now() + 5000 } }));
    T.Announcer.onState(annState({ game: 'tank', round: { active: true, phase: 'fighting', roundNo: 1, startedAt: Date.now(), endsAt: Date.now() + 5000 } }));
    T.Announcer.onState(annState({ game: 'tugofwar', tug: { score: { t1: 3, t2: 1 }, pos: 20, team1: [], team2: [] }, round: { active: true, phase: 'pulling', roundNo: 1, startedAt: Date.now(), endsAt: null } }));
    T.Announcer.onState(annState({ game: 'debate', debate: { sideA: { name: 'မက်ဆီ' }, sideB: { name: 'ရိုနယ်ဒို' }, votes: { a: 5, b: 2 }, phase: 'voting', winner: null, minutes: 60 }, round: { active: true, phase: 'voting', roundNo: 1, startedAt: Date.now(), endsAt: Date.now() + 60000 } }));
    check('Announcer.onState runs without error (hype prompt, lobby, final-10s x2, tug + debate leads)', true);
  } catch (e) { check('Announcer.onState runs without error (hype prompt, lobby, final-10s x2, tug + debate leads)', false, e.message); }
  try {
    T.emitFx({ type: 'win', game: 'quiz', winner: 'q1', nickname: 'Quizzer1' });
    T.emitFx({ type: 'win', game: 'penalty', winner: 'p1', nickname: 'Shooter1' });
    T.emitFx({ type: 'win', game: 'quiz', winner: null, nickname: null });
    check('quiz + penalty win fx branches run without error', true);
  } catch (e) { check('quiz + penalty win fx branches run without error', false, e.message); }

  console.log(`\n==== ${failures === 0 ? 'all passed' : failures + ' failed'} ====`);
  process.exit(failures === 0 ? 0 : 1);
})().catch((e) => { console.error('HARNESS ERROR', e); process.exit(1); });
