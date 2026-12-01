/* Dashboard button-wiring regression test — no browser needed.
 * Loads public/dashboard.js in a vm with a stub DOM + stub socket, clicks
 * every control group, and asserts each click emits the right control
 * action. Catches the 2026-11-29 bug where the generic `button.cat` quiz
 * handler overwrote the debate mode/league onclicks, so clicking
 * "🛡️ အသင်း" sent setQuizCategory(undefined) and team mode never switched
 * (the server path was fine — only the DOM click was broken).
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

// --- stub DOM -------------------------------------------------------------
function makeEl(id) {
  return {
    id: id || '',
    textContent: '',
    value: '',
    checked: false,
    dataset: {},
    classList: { toggle() {}, add() {}, remove() {} },
    appendChild() {}, removeChild() {},
    addEventListener() {},
    select() {},
    onclick: null, onchange: null, onkeydown: null,
  };
}
function makeSelect(id) {
  const el = makeEl(id);
  el.children = [];
  el.appendChild = function (c) { this.children.push(c); };
  Object.defineProperty(el, 'options', { get() { return this.children; } });
  Object.defineProperty(el, 'innerHTML', {
    get() { return this._html || ''; },
    set(v) { this._html = v; if (v === '') this.children = []; },
  });
  return el;
}
function makeButton(dataset) {
  const el = makeEl();
  el.dataset = { ...dataset };
  el.toggles = [];
  el.classList = {
    toggle: (cls, on) => { el.toggles.push([cls, on]); },
    add() {}, remove() {},
  };
  return el;
}
// Buttons in document order (mirrors public/index.html).
const buttons = {
  game: ['tugofwar', 'quiz', 'penalty', 'race', 'debate', 'uno', 'yama', 'protest', 'festival', 'squid', 'chairs', 'slap', 'dance', 'marble', 'evo', 'stick', 'battle', 'horse', 'tower', 'football', 'snake', 'math', 'stairs', 'tightrope', 'blob', 'pimple', 'tank', 'boss', 'printer'].map((g) => makeButton({ game: g })),
  raceType: ['running', 'swimming'].map((t) => makeButton({ type: t })),
  quizCat: ['general', 'dhamma'].map((c) => makeButton({ category: c })),
  debateMode: ['player', 'team'].map((m) => makeButton({ mode: m })),
  debateLeague: ['premier', 'serie-a', 'laliga', 'bundesliga', 'ligue-1'].map((l) => makeButton({ league: l })),
  ratio: ['9:16', '16:9'].map((r) => makeButton({ ratio: r })),
  squidMode: ['redlight', 'glass'].map((m) => makeButton({ mode: m })),
};
const allCat = [...buttons.raceType, ...buttons.quizCat, ...buttons.debateMode, ...buttons.debateLeague];
const elsById = new Map();
function $(id) {
  if (!elsById.has(id)) elsById.set(id, id === 'debateASelect' || id === 'debateBSelect' ? makeSelect(id) : makeEl(id));
  return elsById.get(id);
}
const documentStub = {
  getElementById: (id) => $(id),
  querySelectorAll: (sel) => {
    if (sel === 'button.game') return buttons.game;
    if (sel === 'button.race-type') return buttons.raceType;
    if (sel === 'button.cat') return allCat;
    if (sel === 'button.cat[data-category]') return buttons.quizCat;
    if (sel === 'button.debate-mode') return buttons.debateMode;
    if (sel === 'button.debate-league') return buttons.debateLeague;
    if (sel === 'button.ratio') return buttons.ratio;
    if (sel === 'button.squid-mode') return buttons.squidMode;
    throw new Error('unexpected selector in test harness: ' + sel);
  },
  createElement: () => makeEl(),
  execCommand: () => true,
  body: { appendChild() {}, removeChild() {} },
  activeElement: null,
};
// --- stub socket ----------------------------------------------------------
const emissions = [];
const handlers = {};
const socketStub = {
  on: (ev, fn) => { handlers[ev] = fn; },
  emit: (ev, msg) => { emissions.push({ ev, msg }); },
};
// --- sandbox --------------------------------------------------------------
const sandbox = {
  console,
  setTimeout, clearTimeout, setInterval, clearInterval,
  io: () => socketStub,
  document: documentStub,
  location: { origin: 'http://localhost:3100' },
  navigator: {},
  confirm: () => true,
  fetch: async () => ({
    json: async () => ({
      players: [
        { id: 'messi', name: 'Lionel Messi', nameMy: 'မက်ဆီ', label: 'မက်ဆီ (Lionel Messi)', photo: '/assets/players/messi.jpg' },
        { id: 'ronaldo', name: 'Cristiano Ronaldo', nameMy: 'ရိုနယ်ဒို', label: 'ရိုနယ်ဒို (Cristiano Ronaldo)', photo: '/assets/players/ronaldo.jpg' },
      ],
      leagues: {
        premier: { name: 'Premier League', teams: [{ id: 'arsenal', name: 'Arsenal', label: 'Arsenal (ARS)' }, { id: 'man-city', name: 'Manchester City', label: 'Manchester City (MCI)' }] },
        'serie-a': { name: 'Serie A', teams: [{ id: 'inter', name: 'Inter Milan', label: 'Inter Milan (INT)' }] },
      },
    }),
  }),
};
vm.createContext(sandbox);
const src = fs.readFileSync(path.join(ROOT, 'public/dashboard.js'), 'utf8');
vm.runInContext(src, sandbox, { filename: 'dashboard.js' });

function lastEmission() { return emissions[emissions.length - 1]; }
function click(btn) {
  emissions.length = 0;
  if (typeof btn.onclick !== 'function') return null;
  btn.onclick();
  return lastEmission();
}

(async () => {
  // Let loadDebate()'s async fetch settle (fills the side selects).
  await new Promise((r) => setTimeout(r, 50));

  console.log('== dashboard button wiring (click -> control action) ==');
  const modeTeam = click(buttons.debateMode[1]);
  check('click 🛡️ အသင်း emits setDebate mode=team (not setQuizCategory)',
    !!modeTeam && modeTeam.msg.action === 'setDebate' && modeTeam.msg.debate?.mode === 'team',
    JSON.stringify(modeTeam));
  const modePlayer = click(buttons.debateMode[0]);
  check('click 👤 ကစားသမား emits setDebate mode=player',
    !!modePlayer && modePlayer.msg.action === 'setDebate' && modePlayer.msg.debate?.mode === 'player',
    JSON.stringify(modePlayer));
  const league = click(buttons.debateLeague[1]);
  check('click Serie A emits setDebate league=serie-a',
    !!league && league.msg.action === 'setDebate' && league.msg.debate?.league === 'serie-a',
    JSON.stringify(league));
  const quiz = click(buttons.quizCat[1]);
  check('click 🙏 တရားတော် still emits setQuizCategory=dhamma',
    !!quiz && quiz.msg.action === 'setQuizCategory' && quiz.msg.category === 'dhamma',
    JSON.stringify(quiz));
  const race = click(buttons.raceType[1]);
  check('click 🏊 ရေကူး emits setRaceType=swimming',
    !!race && race.msg.action === 'setRaceType' && race.msg.type === 'swimming',
    JSON.stringify(race));
  const game = click(buttons.game[4]);
  check('click 🗣️ စကားစစ်ထိုး game emits setGame=debate',
    !!game && game.msg.action === 'setGame' && game.msg.game === 'debate',
    JSON.stringify(game));
  const yamaGame = click(buttons.game[6]);
  check('click ⚖️ ယမမင်း game emits setGame=yama',
    !!yamaGame && yamaGame.msg.action === 'setGame' && yamaGame.msg.game === 'yama',
    JSON.stringify(yamaGame));
  const judgeHeaven = click($('btnJudgeHeaven'));
  check('click ☁️ နတ်ပြည် emits judgeYama=heaven',
    !!judgeHeaven && judgeHeaven.msg.action === 'judgeYama' && judgeHeaven.msg.verdict === 'heaven',
    JSON.stringify(judgeHeaven));
  const judgeHell = click($('btnJudgeHell'));
  check('click 🔥 ငရဲ emits judgeYama=hell',
    !!judgeHell && judgeHell.msg.action === 'judgeYama' && judgeHell.msg.verdict === 'hell',
    JSON.stringify(judgeHell));
  $('yamaJudgeSecs').value = '10';
  const setYama = click($('btnSetYama'));
  check('click Yama သိမ်းမယ် emits setYama judgeSecs=10',
    !!setYama && setYama.msg.action === 'setYama' && setYama.msg.yama?.judgeSecs === 10,
    JSON.stringify(setYama));
  const protestGame = click(buttons.game[7]);
  check('click ✊ ဆန္ဒပြ game emits setGame=protest',
    !!protestGame && protestGame.msg.action === 'setGame' && protestGame.msg.game === 'protest',
    JSON.stringify(protestGame));
  const festivalGame = click(buttons.game[8]);
  check('click 🛕 ဘုရားပွဲဈေး game emits setGame=festival',
    !!festivalGame && festivalGame.msg.action === 'setGame' && festivalGame.msg.game === 'festival',
    JSON.stringify(festivalGame));
  const chairsGame = click(buttons.game[10]);
  check('click 🪑 ထိုင်ခုံလုပွဲ game emits setGame=chairs',
    !!chairsGame && chairsGame.msg.action === 'setGame' && chairsGame.msg.game === 'chairs',
    JSON.stringify(chairsGame));
  const slapGame = click(buttons.game[11]);
  check('click 👋 ပါးရိုက်ကွင်း game emits setGame=slap',
    !!slapGame && slapGame.msg.action === 'setGame' && slapGame.msg.game === 'slap',
    JSON.stringify(slapGame));
  const danceGame = click(buttons.game[12]);
  check('click 🕺 ကခုန်ပွဲ game emits setGame=dance',
    !!danceGame && danceGame.msg.action === 'setGame' && danceGame.msg.game === 'dance',
    JSON.stringify(danceGame));
  const marbleGame = click(buttons.game[13]);
  check('click 🔴 မာဘယ်ပြိုင်ပွဲ game emits setGame=marble',
    !!marbleGame && marbleGame.msg.action === 'setGame' && marbleGame.msg.game === 'marble',
    JSON.stringify(marbleGame));
  const evoGame = click(buttons.game[14]);
  check('click 👾 မွန်းစတား game emits setGame=evo',
    !!evoGame && evoGame.msg.action === 'setGame' && evoGame.msg.game === 'evo',
    JSON.stringify(evoGame));
  const stickGame = click(buttons.game[15]);
  check('click 🥊 တုတ်ဒိုင်း game emits setGame=stick',
    !!stickGame && stickGame.msg.action === 'setGame' && stickGame.msg.game === 'stick',
    JSON.stringify(stickGame));
  const battleGame = click(buttons.game[16]);
  check('click 💥 တိုက်ပွဲကွင်း game emits setGame=battle',
    !!battleGame && battleGame.msg.action === 'setGame' && battleGame.msg.game === 'battle',
    JSON.stringify(battleGame));
  const printerGame = click(buttons.game[28]);
  check('click 🖨️ ပရင်တာ game emits setGame=printer',
    !!printerGame && printerGame.msg.action === 'setGame' && printerGame.msg.game === 'printer',
    JSON.stringify(printerGame));
  const horseGame = click(buttons.game[17]);
  check('click 🏇 မြင်းပြိုင်ပွဲ game emits setGame=horse',
    !!horseGame && horseGame.msg.action === 'setGame' && horseGame.msg.game === 'horse',
    JSON.stringify(horseGame));
  const towerGame = click(buttons.game[18]);
  check('click 🗼 မျှော်စင်တိုက်ပွဲ game emits setGame=tower',
    !!towerGame && towerGame.msg.action === 'setGame' && towerGame.msg.game === 'tower',
    JSON.stringify(towerGame));
  const footballGame = click(buttons.game[19]);
  check('click ⚽ ဘောလုံးတွန်းပွဲ game emits setGame=football',
    !!footballGame && footballGame.msg.action === 'setGame' && footballGame.msg.game === 'football',
    JSON.stringify(footballGame));
  const snakeGame = click(buttons.game[20]);
  check('click 🐍 မြွေ game emits setGame=snake',
    !!snakeGame && snakeGame.msg.action === 'setGame' && snakeGame.msg.game === 'snake',
    JSON.stringify(snakeGame));
  const mathGame = click(buttons.game[21]);
  check('click 🧮 သင်္ချာပြိုင်ပွဲ game emits setGame=math',
    !!mathGame && mathGame.msg.action === 'setGame' && mathGame.msg.game === 'math',
    JSON.stringify(mathGame));
  const stairsGame = click(buttons.game[22]);
  check('click 🪜 လှေကားတက် ၁၀၀၀ game emits setGame=stairs',
    !!stairsGame && stairsGame.msg.action === 'setGame' && stairsGame.msg.game === 'stairs',
    JSON.stringify(stairsGame));
  const tightropeGame = click(buttons.game[23]);
  check('click 🪢 ကြိုးတန်းလမ်းလျှောက် game emits setGame=tightrope',
    !!tightropeGame && tightropeGame.msg.action === 'setGame' && tightropeGame.msg.game === 'tightrope',
    JSON.stringify(tightropeGame));
  const blobGame = click(buttons.game[24]);
  check('click 🫧 ဘလော့ဗ်တိုက်ပွဲ game emits setGame=blob',
    !!blobGame && blobGame.msg.action === 'setGame' && blobGame.msg.game === 'blob',
    JSON.stringify(blobGame));
  const pimpleGame = click(buttons.game[25]);
  check('click 🫧 ဝက်ခြံဖောက်ပွဲ game emits setGame=pimple',
    !!pimpleGame && pimpleGame.msg.action === 'setGame' && pimpleGame.msg.game === 'pimple',
    JSON.stringify(pimpleGame));
  const tankGame = click(buttons.game[26]);
  check('click 🛡️ တင့်ကားတိုက်ပွဲ game emits setGame=tank',
    !!tankGame && tankGame.msg.action === 'setGame' && tankGame.msg.game === 'tank',
    JSON.stringify(tankGame));
  const bossGame = click(buttons.game[27]);
  check('click 😈 ဘီလူးတိုက်ပွဲ game emits setGame=boss',
    !!bossGame && bossGame.msg.action === 'setGame' && bossGame.msg.game === 'boss',
    JSON.stringify(bossGame));
  $('towerNameA').value = 'Boys';
  $('towerNameB').value = 'Girls';
  const setTower = click($('btnSetTowerTeams'));
  check('click Tower အသင်း နာမည် သိမ်းမယ် emits setTowerTeams with names',
    !!setTower && setTower.msg.action === 'setTowerTeams' && setTower.msg.names?.a === 'Boys' && setTower.msg.names?.b === 'Girls',
    JSON.stringify(setTower));
  $('musicToggle').checked = true;
  $('musicLoop').value = 'dance';
  $('musicUrl').value = 'https://example.com/track.mp3';
  $('musicVolume').value = '70';
  $('musicSource').value = 'playlist';
  $('musicTrack0').value = 'https://example.com/song1.mp3';
  $('musicTrack1').value = 'https://example.com/song2.mp3';
  $('musicPlaylistLoop').checked = false;
  const musicApply = click($('btnMusicApply'));
  check('click Music သိမ်းမယ် emits setMusic with volume + playlist',
    !!musicApply && musicApply.msg.action === 'setMusic' && musicApply.msg.volume === 70 && musicApply.msg.source === 'playlist' && musicApply.msg.tracks?.[0] === 'https://example.com/song1.mp3' && musicApply.msg.playlistLoop === false,
    JSON.stringify(musicApply));
  const ratio169 = click(buttons.ratio[1]);
  check('click 16:9 ratio emits setRatio=16:9',
    !!ratio169 && ratio169.msg.action === 'setRatio' && ratio169.msg.ratio === '16:9',
    JSON.stringify(ratio169));
  const ratio916 = click(buttons.ratio[0]);
  check('click 9:16 ratio emits setRatio=9:16',
    !!ratio916 && ratio916.msg.action === 'setRatio' && ratio916.msg.ratio === '9:16',
    JSON.stringify(ratio916));
  const squidGlass = click(buttons.squidMode[1]);
  check('click မှန်တံတား emits setSquidMode=glass',
    !!squidGlass && squidGlass.msg.action === 'setSquidMode' && squidGlass.msg.mode === 'glass',
    JSON.stringify(squidGlass));
  const squidRed = click(buttons.squidMode[0]);
  check('click မီးနီ မီးစိမ်း emits setSquidMode=redlight',
    !!squidRed && squidRed.msg.action === 'setSquidMode' && squidRed.msg.mode === 'redlight',
    JSON.stringify(squidRed));

  console.log('== state sync refills side selects on mode switch ==');
  const fakeState = {
    connection: { status: 'sim', username: '', viewerCount: 0, roomId: null, error: '' },
    scene: 'game', game: 'debate', ratio: '9:16',
    squid: { mode: 'glass', players: [{ uid: 'u1', nickname: 'March1', pos: 3, out: false }, { uid: 'u2', nickname: 'March2', pos: 0, out: true }], light: 'red', winner: null, phase: 'playing' },
    gamelist: { votes: { tugofwar: 2, quiz: 0, penalty: 0, race: 1, debate: 0, yama: 0, uno: 0, squid: 5 } },
    quiz: { category: 'general' },
    race: { type: 'running', positions: [0, 0, 0, 0, 0], supporters: [[], [], [], [], []], winner: null, phase: 'idle' },
    debate: {
      mode: 'team', league: 'premier',
      sideA: { preset: 'arsenal', name: 'Arsenal', customName: '', customPhoto: '' },
      sideB: { preset: 'man-city', name: 'Manchester City', customName: '', customPhoto: '' },
      title: 'ဘယ်သူက ပိုတော်လဲ?', minutes: 60, votes: { a: 3, b: 2 }, phase: 'voting', winner: null,
    },
    teams: { t1: { preset: 'arsenal', name: 'Arsenal' }, t2: { preset: 'man-city', name: 'Manchester City' } },
    tug: { score: { t1: 0, t2: 0 }, pos: 0, team1: [], team2: [] },
    music: { enabled: false, loop: 'chill', customUrl: '', volume: 70, source: 'playlist', tracks: ['https://example.com/song1.mp3', '', '', '', ''], playlistLoop: false },
    announcer: { enabled: false, voiceId: 'nilar', voice: null },
    yama: {
      queue: [{ uid: 'j1', nickname: 'J1' }, { uid: 'j2', nickname: 'J2' }],
      current: { uid: 'j1', nickname: 'J1' },
      heaven: ['F1'], hell: [], heavenScore: 1, hellScore: 0,
      votes: { heaven: 2, hell: 1 }, bribes: 1, judgeSecs: 15,
      phase: 'judging', verdict: null, bribeWorked: null, judgeEndsAt: Date.now() + 10000,
    },
    uno: { code: 'ABCD', phase: 'lobby', players: [], turn: 0 },
    audience: { total: 2, list: [
      { uid: 'fb1', nickname: 'Buyer1', tier: 1, eng: { chat: 2, like: 3, share: 1, gift: 0 } },
      { uid: 'fb2', nickname: 'Buyer2', tier: 2, eng: { chat: 1, like: 0, share: 0, gift: 1 } },
    ] },
    festival: { coins: { fb2: 5 }, bought: [{ uid: 'fb2', nickname: 'Buyer2', snack: 'lone-gyi', name: 'မုန့်လုံးကြီး', emoji: '👑', paid: true, ts: Date.now() }] },
    temple: {
      merit: [{ uid: 'tp1', nickname: 'Merit1', points: 21 }, { uid: 'tp2', nickname: 'Merit2', points: 10 }],
      lanterns: [{ uid: 'tp1', nickname: 'Merit1', wish: 'မိသားစု ကျန်းမာပါစေ', bornAt: Date.now() }],
      fortunes: [{ uid: 'tp2', nickname: 'Merit2', result: 'ကံကောင်းတယ် 🍀', bornAt: Date.now() }],
      lastFishAt: Date.now(), lastBellAt: Date.now(),
    },
    printer: { papers: [
      { uid: 'pp1', nickname: 'Printer1', text: 'မင်္ဂလာပါ!', gold: false, bornAt: Date.now() },
      { uid: 'pp2', nickname: 'Printer2', text: '🎁 Rose 🌹', gold: true, bornAt: Date.now() },
    ] },
    chairs: { players: [
      { uid: 'c1', nickname: 'Chair1', seated: true, out: false, sat: 1 },
      { uid: 'c2', nickname: 'Chair2', seated: false, out: true, sat: 0 },
    ], chairs: 1, round: 1, phase: 'sit', winner: null, musicEndsAt: null, sitEndsAt: Date.now() + 3000, hearts: 5 },
    slap: { champion: { uid: 's1', nickname: 'Champ1', streak: 2 }, challenger: { uid: 's2', nickname: 'Chall1' },
      queue: [{ uid: 's3', nickname: 'Queue1' }], hp: { champ: 65, chall: 40 }, phase: 'fighting', winner: null, roundEndsAt: Date.now() + 60000 },
    dance: { dancers: [
      { uid: 'd1', nickname: 'Dancer1', size: 2, spotlight: true },
      { uid: 'd2', nickname: 'Dancer2', size: 1, spotlight: false },
    ], hype: 75, drop: false, dropEndsAt: null, spotlightUid: 'd1', spotlightEndsAt: Date.now() + 5000, phase: 'party', roundEndsAt: Date.now() + 90000 },
    marble: { racers: [
      { uid: 'm1', nickname: 'Marble1', pos: 62, boost: 2, out: false },
      { uid: 'm2', nickname: 'Marble2', pos: 41, boost: 0, out: false },
    ], phase: 'racing', winner: null, roundEndsAt: Date.now() + 45000 },
    evo: { monsters: [
      { uid: 'e1', nickname: 'Evo1', xp: 65, stage: 3, form: 0 },
      { uid: 'e2', nickname: 'Evo2', xp: 12, stage: 1, form: 2 },
    ], phase: 'arena', winner: null, roundEndsAt: Date.now() + 60000 },
    stick: { champion: { uid: 'k1', nickname: 'StickChamp', hp: 80, maxHp: 100, banked: 60, streak: 1, cls: 1 }, challenger: { uid: 'k2', nickname: 'StickChall', hp: 55, maxHp: 100, banked: 10, streak: 0, cls: 0 },
      queue: [{ uid: 'k3', nickname: 'StickQueue' }], phase: 'fighting', winner: null, roundEndsAt: Date.now() + 60000 },
    battle: { teamA: [
      { uid: 'b1', nickname: 'BattleA1', hp: 30, maxHp: 50, dead: false },
      { uid: 'b2', nickname: 'BattleA2', hp: 0, maxHp: 50, dead: true },
    ], teamB: [
      { uid: 'b3', nickname: 'BattleB1', hp: 45, maxHp: 50, dead: false },
    ], kills: { a: 2, b: 1 }, phase: 'brawl', winner: null, roundEndsAt: Date.now() + 60000 },
    // v24 — horse / tower / football / snake / math / stairs / tightrope / blob / pimple.
    horse: {
      phase: 'racing',
      lanes: [
        { name: 'မြန်မာ', flag: '🇲🇲', pos: 70, backers: 3 },
        { name: 'ထိုင်း', flag: '🇹🇭', pos: 55, backers: 2 },
        { name: 'ဗီယက်နမ်', flag: '🇻🇳', pos: 40, backers: 1 },
        { name: 'အင်ဒိုနီးရှား', flag: '🇮🇩', pos: 20, backers: 0 },
        { name: 'တရုတ်', flag: '🇨🇳', pos: 10, backers: 0 },
      ],
      winner: null, roundEndsAt: Date.now() + 60000,
    },
    tower: { phase: 'fighting', pos: 62, names: { a: 'ယောက်ျားလေးအသင်း', b: 'မိန်းကလေးအသင်း' }, winner: null, roundEndsAt: Date.now() + 60000 },
    football: { phase: 'playing', pos: 58, goals: { a: 1, b: 0 }, winner: null, roundEndsAt: Date.now() + 60000 },
    snake: { phase: 'playing', score: 3, body: [[3, 7], [2, 7], [1, 7]], dir: 'R', fed: { s1: { nickname: 'SnakeFeeder', n: 2 } }, winner: null, roundEndsAt: Date.now() + 60000 },
    math: { phase: 'answering', qIndex: 2, q: { a: 7, op: '+', b: 5, answer: 12, options: [12, 11, 13, 17] }, scores: { m1: { nickname: 'MathStar', points: 2 } }, winner: null, roundEndsAt: Date.now() + 60000 },
    stairs: { phase: 'climbing', height: 250, ups: { st1: { nickname: 'Climber', ups: 12 } }, winner: null, roundEndsAt: Date.now() + 60000 },
    tightrope: { phase: 'walking', progress: 40, balance: -8, steadied: { t1: { nickname: 'Steadier', n: 3 } }, winner: null, crossed: false, roundEndsAt: Date.now() + 60000 },
    blob: { phase: 'brawl', blobs: [
      { uid: 'bl1', nickname: 'Blob1', hp: 40, maxHp: 50, x: 300, y: 600, size: 2 },
      { uid: 'bl2', nickname: 'Blob2', hp: 0, maxHp: 50, x: 700, y: 900, size: 1 },
    ], winner: null, roundEndsAt: Date.now() + 60000 },
    pimple: { phase: 'popping', pimples: [
      { id: 1, x: 300, y: 600, r: 24 },
      { id: 2, x: 700, y: 900, r: 30 },
    ], pops: { p1: { nickname: 'Popper', pops: 3 } }, winner: null, roundEndsAt: Date.now() + 60000 },
    // v25 — tank.
    tank: { phase: 'fighting', tanks: [
      { uid: 'tk1', nickname: 'Tank1', x: 300, y: 900, hp: 80, maxHp: 100, kills: 2, powerShots: 0, color: '#ef4444' },
      { uid: 'tk2', nickname: 'Tank2', x: 700, y: 1100, hp: 0, maxHp: 100, kills: 1, powerShots: 0, color: '#3b82f6' },
    ], top5: [
      { uid: 'tk1', nickname: 'Tank1', kills: 2, hp: 80 },
      { uid: 'tk2', nickname: 'Tank2', kills: 1, hp: 0 },
    ], winner: null, roundEndsAt: Date.now() + 60000 },
    // v26 — boss.
    boss: { level: 1, hp: 600, maxHp: 1000, top5: [
      { uid: 'b1', nickname: 'Fighter1', dmg: 400 },
      { uid: 'b2', nickname: 'Fighter2', dmg: 200 },
    ], phase: 'fighting', mvp: null, roundEndsAt: Date.now() + 60000 },
    topGifters: [],
    round: { active: true, roundNo: 1, phase: 'voting' },
    sim: true,
    stats: { chats: 1, likes: 2, gifts: 0, joins: 1 },
    chatFeed: [],
    overlayViewport: { w: 800, h: 600, at: Date.now() },
  };
  handlers.state(fakeState);
  const teamBtn = buttons.debateMode[1];
  check('team mode button highlighted after state sync',
    teamBtn.toggles.some(([cls, on]) => cls === 'active' && on === true),
    JSON.stringify(teamBtn.toggles));
  const aOpts = $('debateASelect').options.map((o) => o.value);
  check('side selects refill with teams (not players) in team mode',
    aOpts.includes('arsenal') && aOpts.includes('man-city') && !aOpts.includes('messi'),
    JSON.stringify(aOpts));
  check('side A value follows server state (arsenal)',
    $('debateASelect').value === 'arsenal', `got ${$('debateASelect').value}`);
  check('dashboard flags wrong overlay viewport (800x600)',
    $('overlayViewport').textContent.includes('800×600') && $('overlayViewport').textContent.includes('⚠️'),
    $('overlayViewport').textContent);
  handlers.state({ ...fakeState, overlayViewport: { w: 1080, h: 1920, at: Date.now() } });
  check('dashboard shows ✅ for correct overlay viewport (1080x1920)',
    $('overlayViewport').textContent.includes('1080×1920') && $('overlayViewport').textContent.includes('✅'),
    $('overlayViewport').textContent);
  // Side pick applies at once via onchange (no snap-back).
  emissions.length = 0;
  $('debateASelect').value = 'man-city';
  $('debateASelect').onchange();
  const pick = lastEmission();
  check('side select change emits setDebate sideA preset at once',
    !!pick && pick.msg.action === 'setDebate' && pick.msg.debate?.sideA?.preset === 'man-city',
    JSON.stringify(pick));
  check('yama card shows queue + current soul after state sync',
    $('yamaQueue').textContent.includes('2 ယောက်') && $('yamaCurrent').textContent === 'J1',
    `q=${$('yamaQueue').textContent} cur=${$('yamaCurrent').textContent}`);
  check('yama votes + scores sync',
    $('yamaVotes').textContent.includes('2 : 1') && $('yamaScore').textContent.includes('☁️ 1'),
    `v=${$('yamaVotes').textContent} s=${$('yamaScore').textContent}`);
  check('music volume + source + playlist sync',
    $('musicVolume').value === 70 && $('musicVolumeLabel').textContent === '70%' && $('musicSource').value === 'playlist' && $('musicTrack0').value === 'https://example.com/song1.mp3' && $('musicPlaylistLoop').checked === false,
    `vol=${$('musicVolume').value} src=${$('musicSource').value} t0=${$('musicTrack0').value} loop=${$('musicPlaylistLoop').checked}`);
  check('ratio buttons show active state + target line follows ratio',
    buttons.ratio[0].toggles.some(([c, on]) => c === 'active' && on === true) &&
    buttons.ratio[1].toggles.some(([c, on]) => c === 'active' && on === false) &&
    $('ratioTarget').textContent.includes('1080×1920'),
    `toggles=${JSON.stringify(buttons.ratio[0].toggles)} target=${$('ratioTarget').textContent}`);
  check('squid card syncs mode + players + light + mode buttons',
    $('squidMode').textContent.includes('မှန်တံတား') &&
    $('squidPlayers').textContent.includes('March1 (3)') &&
    $('squidLight').textContent === '—' &&
    buttons.squidMode[1].toggles.some(([c, on]) => c === 'active' && on === true) &&
    buttons.squidMode[0].toggles.some(([c, on]) => c === 'active' && on === false),
    `mode=${$('squidMode').textContent} players=${$('squidPlayers').textContent} light=${$('squidLight').textContent}`);
  // Game List score box — a second state sync with the menu scene open.
  handlers.state({ ...fakeState, scene: 'gamelist' });
  check('game list score box shows vote table with leader',
    $('scoreBox').innerHTML.includes('Squid Game') && $('scoreBox').innerHTML.includes('5') && $('scoreBox').innerHTML.includes('Game List'),
    $('scoreBox').innerHTML.slice(0, 200));
  check('game list score box lists all 26 games (v26)',
    $('scoreBox').innerHTML.includes('မြင်းပြိုင်ပွဲ') && $('scoreBox').innerHTML.includes('မျှော်စင်တိုက်ပွဲ') && $('scoreBox').innerHTML.includes('ဘောလုံးတွန်းပွဲ') && $('scoreBox').innerHTML.includes('မြွေ') && $('scoreBox').innerHTML.includes('သင်္ချာပြိုင်ပွဲ') && $('scoreBox').innerHTML.includes('လှေကားတက် ၁၀၀၀') && $('scoreBox').innerHTML.includes('ကြိုးတန်းလမ်းလျှောက်') && $('scoreBox').innerHTML.includes('တင့်ကားတိုက်ပွဲ') && $('scoreBox').innerHTML.includes('ဘီလူးတိုက်ပွဲ') && $('scoreBox').innerHTML.includes('ဘလော့ဗ်တိုက်ပွဲ') && $('scoreBox').innerHTML.includes('ဝက်ခြံဖောက်ပွဲ'),
    $('scoreBox').innerHTML.slice(0, 400));
  // Festival score box — a third state sync with the market scene open.
  handlers.state({ ...fakeState, scene: 'festival' });
  check('festival score box shows coins + buys + menu',
    $('scoreBox').innerHTML.includes('ဘုရားပွဲဈေး') && $('scoreBox').innerHTML.includes('မုန့်လုံးကြီး') && $('scoreBox').innerHTML.includes('Buyer2') && $('scoreBox').innerHTML.includes('🪙5'),
    $('scoreBox').innerHTML.slice(0, 300));
  // Temple score box — a state sync with the hall scene open.
  handlers.state({ ...fakeState, scene: 'hall' });
  check('temple score box shows merit board + lanterns + fortunes',
    $('scoreBox').innerHTML.includes('တရားပွဲ') && $('scoreBox').innerHTML.includes('Merit1') && $('scoreBox').innerHTML.includes('21') && $('scoreBox').innerHTML.includes('မိသားစု ကျန်းမာပါစေ') && $('scoreBox').innerHTML.includes('ကံကောင်းတယ်'),
    $('scoreBox').innerHTML.slice(0, 300));
  // Printer score box — a state sync with the printer scene open.
  handlers.state({ ...fakeState, scene: 'printer' });
  check('printer score box shows papers + gold mark',
    $('scoreBox').innerHTML.includes('ပရင်တာ') && $('scoreBox').innerHTML.includes('Printer1') && $('scoreBox').innerHTML.includes('မင်္ဂလာပါ!') && $('scoreBox').innerHTML.includes('👑'),
    $('scoreBox').innerHTML.slice(0, 300));
  check('chairs card syncs phase + players + chairs',
    $('chairsPhase').textContent.includes('ထိုင်ခုံ လုနေတယ်') &&
    $('chairsPlayers').textContent.includes('Chair1 (1)') &&
    $('chairsCount').textContent.includes('1 လုံး'),
    `phase=${$('chairsPhase').textContent} players=${$('chairsPlayers').textContent} chairs=${$('chairsCount').textContent}`);
  check('slap card syncs champion + challenger + HP + queue + streak',
    $('slapChampion').textContent.includes('Champ1') && $('slapChampion').textContent.includes('2 ပွဲဆက်') &&
    $('slapChallenger').textContent.includes('Chall1') &&
    $('slapHp').textContent.includes('65') && $('slapHp').textContent.includes('40') &&
    $('slapQueue').textContent.includes('Queue1'),
    `champ=${$('slapChampion').textContent} chall=${$('slapChallenger').textContent} hp=${$('slapHp').textContent} queue=${$('slapQueue').textContent}`);
  check('dance card syncs dancers + hype + spotlight',
    $('danceDancers').textContent.includes('2 ယောက်') && $('danceDancers').textContent.includes('Dancer1') &&
    $('danceHype').textContent.includes('75/100') &&
    $('danceSpotlight').textContent.includes('Dancer1'),
    `dancers=${$('danceDancers').textContent} hype=${$('danceHype').textContent} spot=${$('danceSpotlight').textContent}`);
  check('marble card syncs racers + leader + phase',
    $('marbleRacers').textContent.includes('2 လုံး') && $('marbleRacers').textContent.includes('Marble1 (62%)') &&
    $('marbleLeader').textContent.includes('Marble1') &&
    $('marblePhase').textContent.includes('ပြိုင်နေတယ်'),
    `racers=${$('marbleRacers').textContent} leader=${$('marbleLeader').textContent} phase=${$('marblePhase').textContent}`);
  check('evo card syncs monsters + leader stage + phase',
    $('evoMonsters').textContent.includes('2 ကောင်') && $('evoMonsters').textContent.includes('Evo1 (Demon • 65)') &&
    $('evoLeader').textContent.includes('Evo1') && $('evoLeader').textContent.includes('Demon') &&
    $('evoPhase').textContent.includes('ကွင်း လည်ပတ်နေတယ်'),
    `monsters=${$('evoMonsters').textContent} leader=${$('evoLeader').textContent} phase=${$('evoPhase').textContent}`);
  check('stick card syncs champion + challenger + HP + classes + queue',
    $('stickChampion').textContent.includes('StickChamp') &&
    $('stickChallenger').textContent.includes('StickChall') &&
    $('stickHp').textContent.includes('80') && $('stickHp').textContent.includes('55') &&
    $('stickClasses').textContent.includes('ဓား') && $('stickClasses').textContent.includes('လက်သီး') &&
    $('stickQueue').textContent.includes('StickQueue'),
    `champ=${$('stickChampion').textContent} hp=${$('stickHp').textContent} cls=${$('stickClasses').textContent} queue=${$('stickQueue').textContent}`);
  check('battle card syncs teams + kills + phase',
    $('battleTeams').textContent.includes('A 2 ယောက်') && $('battleTeams').textContent.includes('B 1 ယောက်') &&
    $('battleKills').textContent.includes('2') && $('battleKills').textContent.includes('1') &&
    $('battlePhase').textContent.includes('တိုက်ပွဲ ဖြစ်နေတယ်'),
    `teams=${$('battleTeams').textContent} kills=${$('battleKills').textContent} phase=${$('battlePhase').textContent}`);
  // v24 cards.
  check('horse card syncs lanes + leader + phase',
    $('horseLanes').textContent.includes('မြန်မာ 70%') && $('horseLanes').textContent.includes('(3)') &&
    $('horseLeader').textContent.includes('မြန်မာ') && $('horseLeader').textContent.includes('70%') &&
    $('horsePhase').textContent.includes('ပြိုင်နေတယ်'),
    `lanes=${$('horseLanes').textContent} leader=${$('horseLeader').textContent} phase=${$('horsePhase').textContent}`);
  check('tower card syncs team names + front line + phase',
    $('towerNameA').value === 'ယောက်ျားလေးအသင်း' && $('towerNameB').value === 'မိန်းကလေးအသင်း' &&
    $('towerPos').textContent.includes('62') && $('towerPos').textContent.includes('ယောက်ျားလေးအသင်း') &&
    $('towerPhase').textContent.includes('တိုက်ပွဲ ဖြစ်နေတယ်'),
    `a=${$('towerNameA').value} pos=${$('towerPos').textContent} phase=${$('towerPhase').textContent}`);
  check('football card syncs goals + ball + phase',
    $('footballGoals').textContent.includes('1') && $('footballGoals').textContent.includes('0') &&
    $('footballPos').textContent.includes('58%') &&
    $('footballPhase').textContent.includes('ကစားနေတယ်'),
    `goals=${$('footballGoals').textContent} pos=${$('footballPos').textContent} phase=${$('footballPhase').textContent}`);
  check('snake card syncs score + length + top feeder + phase',
    $('snakeScore').textContent.includes('3 လုံး') &&
    $('snakeLength').textContent.includes('3 ကွက်') &&
    $('snakeTopFeeder').textContent.includes('SnakeFeeder (2)') &&
    $('snakePhase').textContent.includes('လှုပ်ရှားနေတယ်'),
    `score=${$('snakeScore').textContent} len=${$('snakeLength').textContent} top=${$('snakeTopFeeder').textContent} phase=${$('snakePhase').textContent}`);
  check('math card syncs question + top scorer + phase',
    $('mathQuestion').textContent.includes('3/10') && $('mathQuestion').textContent.includes('7 + 5') &&
    $('mathTop').textContent.includes('MathStar (2)') &&
    $('mathPhase').textContent.includes('ဖြေနေတယ်'),
    `q=${$('mathQuestion').textContent} top=${$('mathTop').textContent} phase=${$('mathPhase').textContent}`);
  check('stairs card syncs height + top climber + phase',
    $('stairsHeight').textContent.includes('250/1000') &&
    $('stairsTop').textContent.includes('Climber (12)') &&
    $('stairsPhase').textContent.includes('တက်နေတယ်'),
    `h=${$('stairsHeight').textContent} top=${$('stairsTop').textContent} phase=${$('stairsPhase').textContent}`);
  check('tightrope card syncs progress + balance side + top steadier + phase',
    $('tightropeProgress').textContent.includes('40%') &&
    $('tightropeBalance').textContent.includes('-8') && $('tightropeBalance').textContent.includes('ဘယ်ဘက် ယိမ်း') &&
    $('tightropeTop').textContent.includes('Steadier (3)') &&
    $('tightropePhase').textContent.includes('လျှောက်နေတယ်'),
    `prog=${$('tightropeProgress').textContent} bal=${$('tightropeBalance').textContent} top=${$('tightropeTop').textContent} phase=${$('tightropePhase').textContent}`);
  check('blob card syncs blobs + alive + phase',
    $('blobBlobs').textContent.includes('2 ကောင်') && $('blobBlobs').textContent.includes('Blob1 (40)') &&
    $('blobAlive').textContent.includes('1 ကောင် ကျန်တယ်') &&
    $('blobPhase').textContent.includes('တိုက်ပွဲ ဖြစ်နေတယ်'),
    `blobs=${$('blobBlobs').textContent} alive=${$('blobAlive').textContent} phase=${$('blobPhase').textContent}`);
  check('pimple card syncs count + top popper + phase',
    $('pimpleCount').textContent.includes('2 လုံး') &&
    $('pimpleTop').textContent.includes('Popper (3)') &&
    $('pimplePhase').textContent.includes('ဖောက်နေတယ်'),
    `count=${$('pimpleCount').textContent} top=${$('pimpleTop').textContent} phase=${$('pimplePhase').textContent}`);
  // v25 card.
  check('tank card syncs tanks + alive + top killer + phase',
    $('tankTanks').textContent.includes('2 စီး') && $('tankTanks').textContent.includes('Tank1 (80)') &&
    $('tankAlive').textContent.includes('1 စီး ကျန်တယ်') &&
    $('tankTop').textContent.includes('Tank1') && $('tankTop').textContent.includes('2') &&
    $('tankPhase').textContent.includes('တိုက်ပွဲ ဖြစ်နေတယ်'),
    `tanks=${$('tankTanks').textContent} alive=${$('tankAlive').textContent} top=${$('tankTop').textContent} phase=${$('tankPhase').textContent}`);
  // v26 card.
  check('boss card syncs level + HP + top damager + phase',
    $('bossLevel').textContent.includes('Lv.1') &&
    $('bossHp').textContent.includes('600 / 1000') &&
    $('bossTop').textContent.includes('Fighter1') && $('bossTop').textContent.includes('400') &&
    $('bossPhase').textContent.includes('တိုက်ပွဲ ဖြစ်နေတယ်'),
    `level=${$('bossLevel').textContent} hp=${$('bossHp').textContent} top=${$('bossTop').textContent} phase=${$('bossPhase').textContent}`);
  // Chairs score box — a fourth state sync with the chairs game open.
  handlers.state({ ...fakeState, scene: 'game', game: 'chairs' });
  check('chairs score box shows phase + chairs + players table',
    $('scoreBox').innerHTML.includes('ထိုင်ခုံ လုနေတယ်') && $('scoreBox').innerHTML.includes('Chair1') && $('scoreBox').innerHTML.includes('1 လုံး'),
    $('scoreBox').innerHTML.slice(0, 300));
  // Slap score box — a fifth state sync with the slap game open.
  handlers.state({ ...fakeState, scene: 'game', game: 'slap' });
  check('slap score box shows champion + challenger + HP + queue',
    $('scoreBox').innerHTML.includes('Champ1') && $('scoreBox').innerHTML.includes('Chall1') && $('scoreBox').innerHTML.includes('65 : 40') && $('scoreBox').innerHTML.includes('Queue1'),
    $('scoreBox').innerHTML.slice(0, 300));
  // Dance score box — a sixth state sync with the dance game open.
  handlers.state({ ...fakeState, scene: 'game', game: 'dance' });
  check('dance score box shows dancers + hype + spotlight',
    $('scoreBox').innerHTML.includes('Dancer1') && $('scoreBox').innerHTML.includes('75/100') && $('scoreBox').innerHTML.includes('Spotlight'),
    $('scoreBox').innerHTML.slice(0, 300));
  // Marble score box — a seventh state sync with the marble game open.
  handlers.state({ ...fakeState, scene: 'game', game: 'marble' });
  check('marble score box shows racers + leader + boost',
    $('scoreBox').innerHTML.includes('Marble1') && $('scoreBox').innerHTML.includes('62%') && $('scoreBox').innerHTML.includes('🚀'),
    $('scoreBox').innerHTML.slice(0, 300));
  // Evo score box — an eighth state sync with the evo game open.
  handlers.state({ ...fakeState, scene: 'game', game: 'evo' });
  check('evo score box shows monsters + stages + XP',
    $('scoreBox').innerHTML.includes('Evo1') && $('scoreBox').innerHTML.includes('Demon') && $('scoreBox').innerHTML.includes('65'),
    $('scoreBox').innerHTML.slice(0, 300));
  // Stick score box — a ninth state sync with the stick game open.
  handlers.state({ ...fakeState, scene: 'game', game: 'stick' });
  check('stick score box shows champion + challenger + HP + classes',
    $('scoreBox').innerHTML.includes('StickChamp') && $('scoreBox').innerHTML.includes('StickChall') && $('scoreBox').innerHTML.includes('80 : 55') && $('scoreBox').innerHTML.includes('ဓား'),
    $('scoreBox').innerHTML.slice(0, 300));
  // Battle score box — a tenth state sync with the battle game open.
  handlers.state({ ...fakeState, scene: 'game', game: 'battle' });
  check('battle score box shows teams + kills + fighters',
    $('scoreBox').innerHTML.includes('BattleA1') && $('scoreBox').innerHTML.includes('BattleB1') && $('scoreBox').innerHTML.includes('2 : 1') && $('scoreBox').innerHTML.includes('❌ လဲ'),
    $('scoreBox').innerHTML.slice(0, 300));
  // v24 score boxes.
  handlers.state({ ...fakeState, scene: 'game', game: 'horse' });
  check('horse score box shows lanes + leader + percentages',
    $('scoreBox').innerHTML.includes('မြန်မာ') && $('scoreBox').innerHTML.includes('70%') && $('scoreBox').innerHTML.includes('ထိုင်း'),
    $('scoreBox').innerHTML.slice(0, 300));
  handlers.state({ ...fakeState, scene: 'game', game: 'tower' });
  check('tower score box shows team names + front line',
    $('scoreBox').innerHTML.includes('ယောက်ျားလေးအသင်း') && $('scoreBox').innerHTML.includes('62') && $('scoreBox').innerHTML.includes('မိန်းကလေးအသင်း'),
    $('scoreBox').innerHTML.slice(0, 300));
  handlers.state({ ...fakeState, scene: 'game', game: 'football' });
  check('football score box shows goals + ball position',
    $('scoreBox').innerHTML.includes('1 : 0') && $('scoreBox').innerHTML.includes('58%'),
    $('scoreBox').innerHTML.slice(0, 300));
  handlers.state({ ...fakeState, scene: 'game', game: 'snake' });
  check('snake score box shows score + length + top feeder',
    $('scoreBox').innerHTML.includes('SnakeFeeder') && $('scoreBox').innerHTML.includes('3 လုံး') && $('scoreBox').innerHTML.includes('3 ကွက်'),
    $('scoreBox').innerHTML.slice(0, 300));
  handlers.state({ ...fakeState, scene: 'game', game: 'math' });
  check('math score box shows question + leaderboard',
    $('scoreBox').innerHTML.includes('7 + 5') && $('scoreBox').innerHTML.includes('MathStar') && $('scoreBox').innerHTML.includes('2'),
    $('scoreBox').innerHTML.slice(0, 300));
  handlers.state({ ...fakeState, scene: 'game', game: 'stairs' });
  check('stairs score box shows height + climber table',
    $('scoreBox').innerHTML.includes('250/1000') && $('scoreBox').innerHTML.includes('Climber') && $('scoreBox').innerHTML.includes('12'),
    $('scoreBox').innerHTML.slice(0, 300));
  handlers.state({ ...fakeState, scene: 'game', game: 'tightrope' });
  check('tightrope score box shows progress + balance + steadier table',
    $('scoreBox').innerHTML.includes('40%') && $('scoreBox').innerHTML.includes('-8') && $('scoreBox').innerHTML.includes('Steadier'),
    $('scoreBox').innerHTML.slice(0, 300));
  handlers.state({ ...fakeState, scene: 'game', game: 'blob' });
  check('blob score box shows blobs + HP + alive count',
    $('scoreBox').innerHTML.includes('Blob1') && $('scoreBox').innerHTML.includes('40') && $('scoreBox').innerHTML.includes('1 ကျန်'),
    $('scoreBox').innerHTML.slice(0, 300));
  handlers.state({ ...fakeState, scene: 'game', game: 'pimple' });
  check('pimple score box shows count + popper table',
    $('scoreBox').innerHTML.includes('2 လုံး') && $('scoreBox').innerHTML.includes('Popper') && $('scoreBox').innerHTML.includes('3'),
    $('scoreBox').innerHTML.slice(0, 300));
  // v25 score box.
  handlers.state({ ...fakeState, scene: 'game', game: 'tank' });
  check('tank score box shows tanks + kills + alive count',
    $('scoreBox').innerHTML.includes('Tank1') && $('scoreBox').innerHTML.includes('2 စီး') && $('scoreBox').innerHTML.includes('1 ကျန်') && $('scoreBox').innerHTML.includes('❌ လဲ'),
    $('scoreBox').innerHTML.slice(0, 300));
  // v26 score box.
  handlers.state({ ...fakeState, scene: 'game', game: 'boss' });
  check('boss score box shows level + HP + damage table',
    $('scoreBox').innerHTML.includes('Lv.1') && $('scoreBox').innerHTML.includes('600/1000') && $('scoreBox').innerHTML.includes('Fighter1') && $('scoreBox').innerHTML.includes('400'),
    $('scoreBox').innerHTML.slice(0, 300));
  check('top engagers table shows per-player comment/like/share/gift',
    $('scoreBox').innerHTML.includes('Engagement') && $('scoreBox').innerHTML.includes('Buyer1'),
    $('scoreBox').innerHTML.slice(0, 400));

  console.log(`\n==== ${failures === 0 ? 'all passed' : failures + ' failed'} ====`);
  process.exit(failures === 0 ? 0 : 1);
})().catch((e) => { console.error('HARNESS ERROR', e); process.exit(1); });
