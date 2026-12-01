'use strict';
/* Automated sim-mode verification for tiktok-live-games.
 * Spawns the server on PORT 3199 with SIM_MODE=true, then checks over HTTP
 * + Socket.IO: pages load, scenes switch, all games play (tug, quiz,
 * penalty, race, debate, uno), both quiz categories work, gift -> Tier 2
 * VIP + Top Gifters, music config, reset.
 * Exit 0 = all pass, 1 = any failure. Does NOT touch TikTok (sim only).
 */
const { spawn, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { io } = require('socket.io-client');

const PORT = 3199;
const BASE = `http://127.0.0.1:${PORT}`;
const ROOT = path.join(__dirname, '..');

let pass = 0, fail = 0;
function check(name, ok, extra = '') {
  if (ok) { pass += 1; console.log(`  PASS  ${name}`); }
  else { fail += 1; console.log(`  FAIL  ${name}${extra ? ' — ' + extra : ''}`); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function get(p) {
  return new Promise((resolve, reject) => {
    http.get(BASE + p, (res) => {
      let d = '';
      res.on('data', (c) => { d += c; });
      res.on('end', () => resolve({ status: res.statusCode, body: d }));
    }).on('error', reject);
  });
}

async function waitFor(fn, timeout = 15000, label = '') {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const v = await fn();
    if (v) return v;
    await sleep(250);
  }
  throw new Error(`timeout waiting for ${label}`);
}

async function main() {
  console.log('== syntax checks ==');
  for (const f of ['server.js', 'public/overlay.js', 'public/dashboard.js', 'public/music.js', 'public/edge-tts.js', 'public/uno.js']) {
    try { execSync(`node --check ${path.join(ROOT, f)}`, { stdio: 'pipe' }); check(`node --check ${f}`, true); }
    catch (e) { check(`node --check ${f}`, false, e.message); }
  }

  console.log('== static content checks ==');
  const src = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  const dhammaBlock = src.split('DHAMMA_QUESTIONS = [')[1]?.split('];')[0] || '';
  const gkBlock = src.split('QUIZ_QUESTIONS = [')[1]?.split('];')[0] || '';
  check('Dhamma questions >= 10', (dhammaBlock.match(/correct: \d/g) || []).length >= 10, `found ${(dhammaBlock.match(/correct: \d/g) || []).length}`);
  check('General questions >= 10', (gkBlock.match(/correct: \d/g) || []).length >= 10, `found ${(gkBlock.match(/correct: \d/g) || []).length}`);
  check('No restream code', !/restream/i.test(src));

  console.log('== debate assets (stage bg + player photos) ==');
  const debateBg = path.join(ROOT, 'public/assets/debate-stage-bg.jpg');
  let bgOk = false;
  try {
    const st = fs.statSync(debateBg);
    const buf = fs.readFileSync(debateBg);
    bgOk = st.size > 100000 && buf[0] === 0xFF && buf[1] === 0xD8;
  } catch { bgOk = false; }
  check('debate stage bg on disk (>100KB JPEG)', bgOk);
  const playerFiles = fs.readdirSync(path.join(ROOT, 'public/assets/players')).filter((f) => f.endsWith('.jpg'));
  check('12 player photos on disk', playerFiles.length === 12, `found ${playerFiles.length}`);
  check('server lists 12 debate players', (src.match(/photo: '\/assets\/players\//g) || []).length === 12, `found ${(src.match(/photo: '\/assets\/players\//g) || []).length}`);
  check('server has debate game + setDebate', src.includes("debate: { key: 'debate'") && src.includes('function setDebate') && src.includes('function endDebateRound'));
  const ovSrcStatic = fs.readFileSync(path.join(ROOT, 'public/overlay.js'), 'utf8');
  check('overlay draws debate stage', ovSrcStatic.includes('function drawDebate') && ovSrcStatic.includes('debate-stage-bg.jpg') && ovSrcStatic.includes('drawDebateCard'));
  check('overlay reports its viewport to the server', ovSrcStatic.includes("socket.emit('overlayViewport'") && ovSrcStatic.includes('function reportViewport'));
  check('server keeps + broadcasts overlay viewport', src.includes("socket.on('overlayViewport'") && src.includes('overlayViewport: state.overlayViewport'));
  // v23 fix: scope the guard to drawContainPanel (the crest panel itself).
  // The old whole-file scan false-positived on the printer scene's white
  // paper (rgba(255,255,255,0.92) at the sample sheet) — a white paper is
  // supposed to be white; the rule is only about panels behind team logos.
  const crestPanel = ovSrcStatic.slice(ovSrcStatic.indexOf('function drawContainPanel'), ovSrcStatic.indexOf('\nfunction ', ovSrcStatic.indexOf('function drawContainPanel') + 10));
  check('team logos have no white panels/discs (dark glass + glow)', !crestPanel.includes('rgba(255,255,255,0.95)') && !crestPanel.includes('rgba(255,255,255,0.92)') && crestPanel.includes('rgba(6,10,22,0.62)') && crestPanel.includes("shadowColor = 'rgba(255,255,255,0.55)'"));
  check('overlay never distorts (letterbox 9:16 into any viewport)', ovSrcStatic.includes('Math.min(vw / W, vh / H)'));
  const dashSrc = fs.readFileSync(path.join(ROOT, 'public/dashboard.js'), 'utf8');
  const dashHtml = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
  check('dashboard shows overlay viewport readout', dashHtml.includes('id="overlayViewport"') && dashSrc.includes('ov.w === exp.w && ov.h === exp.h') && dashSrc.includes("s.ratio === '16:9'"));
  check('tug team card removed (single shared picker)', !dashSrc.includes('team1Select') && !dashSrc.includes('btnSetTeams') && !dashSrc.includes('loadTeams') && !dashHtml.includes('team1Select') && !dashHtml.includes('btnSetTeams'));
  check('Hype button kept in game controls', dashHtml.includes('id="btnHype"') && dashSrc.includes("$('btnHype').onclick"));
  check('debate side picks apply on change + focus guard', dashSrc.includes("debateASelect').onchange") && dashSrc.includes("debateBSelect').onchange") && dashSrc.includes("activeElement !== $('debateASelect')") && dashSrc.includes("activeElement !== $('debateBSelect')"));
  check('server syncs tug teams from debate team picks', src.includes('function debateSideToTeam') && src.includes('state.teams.t1 = debateSideToTeam'));

  console.log('== yama assets (stage bg) ==');
  const yamaBg = path.join(ROOT, 'public/assets/yama-stage-bg.jpg');
  let yamaBgOk = false;
  try {
    const st = fs.statSync(yamaBg);
    const buf = fs.readFileSync(yamaBg);
    yamaBgOk = st.size > 100000 && buf[0] === 0xFF && buf[1] === 0xD8;
  } catch { yamaBgOk = false; }
  check('yama stage bg on disk (>100KB JPEG)', yamaBgOk);
  check('server has yama game + judgement functions', src.includes("yama: { key: 'yama'") && src.includes('function setYama') && src.includes('function startYamaJudgement') && src.includes('function resolveYamaVerdict') && src.includes('function yamaJoin') && src.includes('YAMA_BRIBE_CHANCE = 0.7'));
  check('overlay draws yama stage', ovSrcStatic.includes('function drawYama') && ovSrcStatic.includes('yama-stage-bg.jpg') && ovSrcStatic.includes('function drawYamaCard'));
  check('overlay yama pinned + header + dispatch', ovSrcStatic.includes("'yama'") && ovSrcStatic.includes('drawYama()') && ovSrcStatic.includes('ယမမင်း စီရင်ခန်း'));
  check('dashboard has yama controls', dashHtml.includes('data-game="yama"') && dashHtml.includes('btnJudgeHeaven') && dashHtml.includes('btnJudgeHell') && dashHtml.includes('btnSetYama') && dashHtml.includes('yamaQueue') && dashSrc.includes("$('btnJudgeHeaven').onclick") && dashSrc.includes("$('btnJudgeHell').onclick"));

  console.log('== protest scene + music upgrade (v17) ==');
  const protestBg = path.join(ROOT, 'public/assets/protest-bg.jpg');
  let protestBgOk = false;
  try {
    const st = fs.statSync(protestBg);
    const buf = fs.readFileSync(protestBg);
    protestBgOk = st.size > 100000 && buf[0] === 0xFF && buf[1] === 0xD8;
  } catch { protestBgOk = false; }
  check('protest bg on disk (>100KB JPEG)', protestBgOk);
  check('server switches to protest scene', src.includes("game === 'protest'") && src.includes('state.scene = game;'));
  check('overlay draws protest scene', ovSrcStatic.includes('function drawProtest') && ovSrcStatic.includes('protest-bg.jpg') && ovSrcStatic.includes('မြန်မာပြည်ကြီး ငြိမ်းချမ်းပါစေ'));
  check('overlay music plays in every scene (active: true)', ovSrcStatic.includes('active: true') && ovSrcStatic.includes('playlistLoop'));
  check('dashboard has protest button + music playlist controls', dashHtml.includes('data-game="protest"') && dashHtml.includes('urlProtest') && dashHtml.includes('musicVolume') && dashHtml.includes('musicSource') && dashHtml.includes('musicTrack0') && dashHtml.includes('musicPlaylistLoop'));
  const musicSrc = fs.readFileSync(path.join(ROOT, 'public/music.js'), 'utf8');
  check('music engine has playlist + volume', musicSrc.includes('playlistAudio') && musicSrc.includes('playlistLoop') && musicSrc.includes('cfg.volume / 100') && musicSrc.includes("cfg.source === 'playlist'"));

  console.log('== ratio selector (v18) ==');
  check('server has ratio state + setRatio control', src.includes("ratio: '9:16'") && src.includes("case 'setRatio'") && src.includes("msg.ratio === '9:16'"));
  check('dashboard has ratio buttons + target line', dashHtml.includes('data-ratio="9:16"') && dashHtml.includes('data-ratio="16:9"') && dashHtml.includes('ratioTarget') && dashSrc.includes("setRatio") && dashSrc.includes('s.ratio'));

  console.log('== squid game + game list (v19) ==');
  check('server has squid state + modes + gamelist', src.includes("mode: 'redlight'") && src.includes("case 'setSquidMode'") && src.includes('SQUID_GLASS_PANELS') && src.includes('GAMELIST_ORDER') && src.includes('gamelist: { votes:'));
  check('server never serializes glass safe sides', src.includes('glass: []') && !/squid: \{[\s\S]*?glass: state\.squid\.glass/.test(src) && src.includes('revealed: state.squid.revealed'));
  check('squid bg exists + is a big JPEG', fs.existsSync(path.join(ROOT, 'public/assets/squid-bg.jpg')) && fs.statSync(path.join(ROOT, 'public/assets/squid-bg.jpg')).size > 100_000);
  check('overlay draws squid + game list', ovSrcStatic.includes('function drawSquid') && ovSrcStatic.includes('function drawGameList') && ovSrcStatic.includes('GAMELIST_MENU'));
  check('dashboard has squid card + gamelist scene', dashHtml.includes('data-game="squid"') && dashHtml.includes('data-game="gamelist"') && dashHtml.includes('squid-mode') && dashSrc.includes("setSquidMode") && dashSrc.includes('squidMode'));

  console.log('== festival market + engagement badges (v20) ==');
  check('server has festival snacks (4 free + 2 coin) + buy + coins', src.includes('FESTIVAL_SNACKS') && src.includes("key: 'lone-gyi'") && src.includes('cost: 5') && src.includes('function festivalBuy') && src.includes('FESTIVAL_COIN_PER_GIFT') && src.includes('festival: { coins:'));
  check('server tracks engagement per player (chat/like/share/gift)', src.includes('eng: { ...EMPTY_ENG }') && src.includes('player.eng.chat += 1') && src.includes('player.eng.like += n') && src.includes('player.eng.share += 1') && src.includes('player.eng.gift +='));
  check('festival bg exists + is a big JPEG', fs.existsSync(path.join(ROOT, 'public/assets/festival-bg.jpg')) && fs.statSync(path.join(ROOT, 'public/assets/festival-bg.jpg')).size > 100_000);
  check('overlay draws festival + engagement badges', ovSrcStatic.includes('function drawFestival') && ovSrcStatic.includes('function drawEngBadges') && ovSrcStatic.includes('FESTIVAL_MENU'));
  check('dashboard has festival scene + coins/buys + engagers table', dashHtml.includes('data-game="festival"') && dashHtml.includes('urlFestival') && dashSrc.includes("scene === 'festival'") && dashSrc.includes('Engagement'));

  console.log('== musical chairs + slap arena (v21) ==');
  check('server has chairs + slap games in GAMES', src.includes("chairs: { key: 'chairs'") && src.includes("slap: { key: 'slap'") && src.includes('CHAIRS_MUSIC_MIN_MS') && src.includes('SLAP_HP'));
  check('server has chairs + slap functions', src.includes('function chairsJoin') && src.includes('function resolveChairsSit') && src.includes('function endChairsRound') && src.includes('function slapJoin') && src.includes('function slapHit') && src.includes('function endSlapRound'));
  check('server never serializes the glass-style secrets of the new games', src.includes('chairs: {') && src.includes('slap: {') && !src.includes('glass: state.squid.glass'));
  check('game list menu has 26 games (votes 1-26)', src.includes("'dance', 'evo', 'blob', 'pimple']") && src.includes("'၂၅': 25") && src.includes("'၂၆': 26") && src.includes("'၁': 1"));
  const chairsBg = path.join(ROOT, 'public/assets/chairs-bg.jpg');
  const slapBg = path.join(ROOT, 'public/assets/slap-bg.jpg');
  let chairsBgOk = false, slapBgOk = false;
  try { const b = fs.readFileSync(chairsBg); chairsBgOk = b.length > 100000 && b[0] === 0xFF && b[1] === 0xD8; } catch { chairsBgOk = false; }
  try { const b = fs.readFileSync(slapBg); slapBgOk = b.length > 100000 && b[0] === 0xFF && b[1] === 0xD8; } catch { slapBgOk = false; }
  check('chairs bg exists + is a big JPEG', chairsBgOk);
  check('slap bg exists + is a big JPEG', slapBgOk);
  check('overlay draws chairs + slap', ovSrcStatic.includes('function drawChairs') && ovSrcStatic.includes('function drawSlap') && ovSrcStatic.includes('function drawStickFighter') && ovSrcStatic.includes('chairs-bg.jpg') && ovSrcStatic.includes('slap-bg.jpg'));
  check('overlay menu has 26 cards (tank 18, boss 26)', ovSrcStatic.includes("key: 'horse', num: 11") && ovSrcStatic.includes("key: 'tank', num: 18") && ovSrcStatic.includes("key: 'pimple', num: 25") && ovSrcStatic.includes("key: 'boss', num: 26") && ovSrcStatic.includes('1–26 မဲ ပေးပါ'));
  check('dashboard has chairs + slap buttons, cards, urls', dashHtml.includes('data-game="chairs"') && dashHtml.includes('data-game="slap"') && dashHtml.includes('urlChairs') && dashHtml.includes('urlSlap') && dashHtml.includes('chairsPhase') && dashHtml.includes('slapChampion') && dashSrc.includes("game === 'chairs'") && dashSrc.includes("game === 'slap'"));

  console.log('== dance floor + marble race + evo monster + stick fighters + battle arena (v22) ==');
  check('server has all 5 new games in GAMES + categories', src.includes("dance: { key: 'dance'") && src.includes("marble: { key: 'marble'") && src.includes("evo: { key: 'evo'") && src.includes("stick: { key: 'stick'") && src.includes("battle: { key: 'battle'") && src.includes('GAMELIST_CATEGORIES') && src.includes("key: 'duel'") && src.includes("key: 'party'"));
  check('server has the 5 games constants', src.includes('DANCE_HYPE_MAX') && src.includes('MARBLE_TICK_MS') && src.includes('EVO_STAGES') && src.includes('STICK_CLASSES') && src.includes('BATTLE_KILLS_TO_WIN'));
  check('server has the 5 games functions', src.includes('function danceJoin') && src.includes('function danceDrop') && src.includes('function danceSpotlight') && src.includes('function marbleJoin') && src.includes('function marbleTick') && src.includes('function marbleBoost') && src.includes('function marbleBanana') && src.includes('function evoJoin') && src.includes('function evoGainXp') && src.includes('function stickJoin') && src.includes('function stickHitTick') && src.includes('function stickPowerUp') && src.includes('function battleJoin') && src.includes('function battleHitTick') && src.includes('function battleBarrage') && src.includes('function endDanceRound') && src.includes('function endMarbleRound') && src.includes('function endEvoRound') && src.includes('function endStickRound') && src.includes('function endBattleRound'));
  check('server never resets stick HP on a win (champion carries wounds)', src.includes('Champion keeps the seat AND the wounds'));
  check('battle kills count only the moment a fighter drops (dead flag)', src.includes('t.dead = true') && src.includes('if (killerSide ==='));
  const v22Bgs = ['dance-bg.jpg', 'marble-bg.jpg', 'evo-bg.jpg', 'stick-bg.jpg', 'battle-bg.jpg'];
  for (const bgName of v22Bgs) {
    let ok = false;
    try { const b = fs.readFileSync(path.join(ROOT, 'public/assets', bgName)); ok = b.length > 100000 && b[0] === 0xFF && b[1] === 0xD8; } catch { ok = false; }
    check(`${bgName} exists + is a big JPEG`, ok);
  }
  check('overlay draws all 5 new games', ovSrcStatic.includes('function drawDance') && ovSrcStatic.includes('function drawMarble') && ovSrcStatic.includes('function drawEvo') && ovSrcStatic.includes('function drawStick') && ovSrcStatic.includes('function drawBattle') && ovSrcStatic.includes('dance-bg.jpg') && ovSrcStatic.includes('marble-bg.jpg') && ovSrcStatic.includes('evo-bg.jpg') && ovSrcStatic.includes('stick-bg.jpg') && ovSrcStatic.includes('battle-bg.jpg'));
  check('overlay menu has 26 cards in 7 categories', ovSrcStatic.includes("key: 'pimple', num: 25") && ovSrcStatic.includes("key: 'boss', num: 26") && ovSrcStatic.includes("key: 'tower', num: 6") && ovSrcStatic.includes('1–26 မဲ ပေးပါ') && ovSrcStatic.includes('GAMELIST_CATEGORIES') && ovSrcStatic.includes("key: 'coop'") && ovSrcStatic.includes("short: 'ပါတီ'"));
  check('dashboard has all 5 new buttons, cards, urls', dashHtml.includes('data-game="dance"') && dashHtml.includes('data-game="marble"') && dashHtml.includes('data-game="evo"') && dashHtml.includes('data-game="stick"') && dashHtml.includes('data-game="battle"') && dashHtml.includes('urlDance') && dashHtml.includes('urlMarble') && dashHtml.includes('urlEvo') && dashHtml.includes('urlStick') && dashHtml.includes('urlBattle') && dashHtml.includes('danceHype') && dashHtml.includes('marbleLeader') && dashHtml.includes('evoLeader') && dashHtml.includes('stickClasses') && dashHtml.includes('battleKills') && dashSrc.includes("game === 'dance'") && dashSrc.includes("game === 'marble'") && dashSrc.includes("game === 'evo'") && dashSrc.includes("game === 'stick'") && dashSrc.includes("game === 'battle'"));

  console.log('== interactive temple + virtual printer (v23) ==');
  check('server has temple constants + functions', src.includes('TEMPLE_MERIT_LIKE') && src.includes('TEMPLE_LANTERN_MAX') && src.includes('TEMPLE_FORTUNES') && src.includes('function templeLantern') && src.includes('function templeFortune') && src.includes('function templeGift') && src.includes('function templeMerit'));
  check('server has printer constants + function', src.includes('PRINTER_PAPERS_MAX') && src.includes('PRINTER_TEXT_MAX') && src.includes('function printerPrint'));
  check('server has temple + printer state + serialize (merit as top-10 ranking)', src.includes('temple: { merit: {}') && src.includes('printer: { papers: [] }') && src.includes('merit: Object.values(state.temple.merit)') && src.includes('printer: { papers: state.printer.papers'));
  check('temple gift tiers by diamondCount (lotus <5, lamp 5-99, dragon >=100)', src.includes('coins >= 100') && src.includes("type: 'templeDragon'") && src.includes("type: 'templeLamp'") && src.includes("type: 'templeLotus'"));
  const v23Bgs = ['temple-bg.jpg', 'printer-bg.jpg'];
  for (const bgName of v23Bgs) {
    let ok = false;
    try { const b = fs.readFileSync(path.join(ROOT, 'public/assets', bgName)); ok = b.length > 100000 && b[0] === 0xFF && b[1] === 0xD8; } catch { ok = false; }
    check(`${bgName} exists + is a big JPEG`, ok);
  }
  check('overlay draws temple hall (Myanmar bg + kneel + lanterns) + printer', ovSrcStatic.includes('function drawHall') && ovSrcStatic.includes('temple-bg.jpg') && ovSrcStatic.includes('kneel: true') && ovSrcStatic.includes('TEMPLE_FISH') && ovSrcStatic.includes('function drawPrinter') && ovSrcStatic.includes('printer-bg.jpg') && ovSrcStatic.includes('PRINTER_COLS'));
  check('dashboard has printer scene button + url + temple/printer score boxes', dashHtml.includes('data-game="printer"') && dashHtml.includes('urlPrinter') && dashSrc.includes("scene === 'printer'") && dashSrc.includes("scene === 'hall'") && dashSrc.includes('ကုသိုလ်'));

  console.log('== horse racing + tower + football + snake + math + stairs + tightrope + blob + pimple (v24) ==');
  check('server has all 9 new games in GAMES + 26-game order', src.includes("horse: { key: 'horse'") && src.includes("tower: { key: 'tower'") && src.includes("football: { key: 'football'") && src.includes("snake: { key: 'snake'") && src.includes("math: { key: 'math'") && src.includes("stairs: { key: 'stairs'") && src.includes("tightrope: { key: 'tightrope'") && src.includes("blob: { key: 'blob'") && src.includes("pimple: { key: 'pimple'") && src.includes("GAMELIST_ORDER = ['slap', 'stick', 'tugofwar', 'battle', 'debate', 'tower', 'football', 'race', 'marble', 'penalty', 'horse', 'stairs', 'chairs', 'squid', 'yama', 'snake', 'tightrope', 'tank', 'quiz', 'uno', 'math', 'dance', 'evo', 'blob', 'pimple', 'boss']"));
  check('server has the 9 games constants', src.includes('HORSE_LANES') && src.includes('HORSE_COUNTDOWN_MS') && src.includes('TOWER_ROUND_MS') && src.includes('FOOTBALL_GOALS_TO_WIN') && src.includes('SNAKE_TICK_MS') && src.includes('MATH_QUESTIONS') && src.includes('STAIRS_GOAL') && src.includes('TIGHTROPE_FALL') && src.includes('BLOB_HP') && src.includes('PIMPLE_MAX'));
  check('server has the 9 games functions', src.includes('function horseBack') && src.includes('function horseGiftPush') && src.includes('function endHorseRound') && src.includes('function towerPush') && src.includes('function setTowerTeams') && src.includes('function endTowerRound') && src.includes('function footballPush') && src.includes('function footballGoal') && src.includes('function endFootballRound') && src.includes('function snakeDrop') && src.includes('function snakeTick') && src.includes('function endSnakeRound') && src.includes('function mathAnswer') && src.includes('function nextMathQuestion') && src.includes('function endMathRound') && src.includes('function stairsStep') && src.includes('function endStairsRound') && src.includes('function tightropeSteady') && src.includes('function tightropeWind') && src.includes('function endTightropeRound') && src.includes('function blobJoin') && src.includes('function blobHit') && src.includes('function blobGiftSaw') && src.includes('function endBlobRound') && src.includes('function pimpleGrow') && src.includes('function pimplePop') && src.includes('function endPimpleRound'));
  check('horse gift formula is 5 + 3×√diamonds (repo rule)', src.includes('5 + 3 * Math.sqrt(d)'));
  check('snake never dies on walls (steers to a safe cell)', src.includes('The snake never dies on walls') && src.includes('if (!next) { endSnakeRound'));
  check('blob joins are lobby-only (no mid-brawl joins)', src.includes("if (state.blob.phase === 'brawl' || state.blob.phase === 'finished') return false"));
  check('server has setTowerTeams control', src.includes("case 'setTowerTeams'") && src.includes('function setTowerTeams'));
  const v24Bgs = ['horse-bg.jpg', 'tower-bg.jpg', 'football-bg.jpg', 'snake-bg.jpg', 'math-bg.jpg', 'stairs-bg.jpg', 'tightrope-bg.jpg', 'blob-bg.jpg', 'pimple-bg.jpg'];
  for (const bgName of v24Bgs) {
    let ok = false;
    try { const b = fs.readFileSync(path.join(ROOT, 'public/assets', bgName)); ok = b.length > 100000 && b[0] === 0xFF && b[1] === 0xD8; } catch { ok = false; }
    check(`${bgName} exists + is a big JPEG`, ok);
  }
  check('overlay draws all 9 new games', ovSrcStatic.includes('function drawHorse') && ovSrcStatic.includes('function drawTower') && ovSrcStatic.includes('function drawFootball') && ovSrcStatic.includes('function drawSnake') && ovSrcStatic.includes('function drawMath') && ovSrcStatic.includes('function drawStairs') && ovSrcStatic.includes('function drawTightrope') && ovSrcStatic.includes('function drawBlob') && ovSrcStatic.includes('function drawPimple') && ovSrcStatic.includes('horse-bg.jpg') && ovSrcStatic.includes('tower-bg.jpg') && ovSrcStatic.includes('football-bg.jpg') && ovSrcStatic.includes('snake-bg.jpg') && ovSrcStatic.includes('math-bg.jpg') && ovSrcStatic.includes('stairs-bg.jpg') && ovSrcStatic.includes('tightrope-bg.jpg') && ovSrcStatic.includes('blob-bg.jpg') && ovSrcStatic.includes('pimple-bg.jpg'));
  check('overlay + dashboard guard the falsy lane-0 horse winner (index 0 is a win)', ovSrcStatic.includes('hs.winner !== null && hs.winner !== undefined') && dashSrc.includes('hs.winner !== null && hs.winner !== undefined'));
  check('overlay menu is a 4x7 grid for 26 cards', ovSrcStatic.includes('col * 258') && ovSrcStatic.includes('row * 206') && ovSrcStatic.includes('1–26 မဲ ပေးပါ'));
  check('dashboard has all 9 new buttons, cards, urls + tower teams control', dashHtml.includes('data-game="horse"') && dashHtml.includes('data-game="tower"') && dashHtml.includes('data-game="football"') && dashHtml.includes('data-game="snake"') && dashHtml.includes('data-game="math"') && dashHtml.includes('data-game="stairs"') && dashHtml.includes('data-game="tightrope"') && dashHtml.includes('data-game="blob"') && dashHtml.includes('data-game="pimple"') && dashHtml.includes('urlHorse') && dashHtml.includes('urlTower') && dashHtml.includes('urlFootball') && dashHtml.includes('urlSnake') && dashHtml.includes('urlMath') && dashHtml.includes('urlStairs') && dashHtml.includes('urlTightrope') && dashHtml.includes('urlBlob') && dashHtml.includes('urlPimple') && dashHtml.includes('horsePhase') && dashHtml.includes('towerPhase') && dashHtml.includes('footballGoals') && dashHtml.includes('snakeScore') && dashHtml.includes('mathQuestion') && dashHtml.includes('stairsHeight') && dashHtml.includes('tightropeBalance') && dashHtml.includes('blobBlobs') && dashHtml.includes('pimpleCount') && dashHtml.includes('btnSetTowerTeams') && dashHtml.includes('towerNameA') && dashSrc.includes("game === 'horse'") && dashSrc.includes("game === 'tower'") && dashSrc.includes("game === 'football'") && dashSrc.includes("game === 'snake'") && dashSrc.includes("game === 'math'") && dashSrc.includes("game === 'stairs'") && dashSrc.includes("game === 'tightrope'") && dashSrc.includes("game === 'blob'") && dashSrc.includes("game === 'pimple'") && dashSrc.includes('setTowerTeams'));

  console.log('== tank battle (v25) ==');
  check('server has tank in GAMES + luck category + 26-game order', src.includes("tank: { key: 'tank'") && src.includes("name: 'တင့်ကားတိုက်ပွဲ'") && src.includes("GAMELIST_ORDER = ['slap', 'stick', 'tugofwar', 'battle', 'debate', 'tower', 'football', 'race', 'marble', 'penalty', 'horse', 'stairs', 'chairs', 'squid', 'yama', 'snake', 'tightrope', 'tank', 'quiz', 'uno', 'math', 'dance', 'evo', 'blob', 'pimple', 'boss']"));
  check('server has tank constants', src.includes('TANK_PLAYERS_MAX') && src.includes('TANK_HP') && src.includes('TANK_TICK_MS') && src.includes('TANK_DUEL_TICK_MS') && src.includes('TANK_ROUND_MS') && src.includes('TANK_SHOT_DMG_MIN') && src.includes('TANK_SHOT_DMG_MAX') && src.includes('TANK_FIRE_THROTTLE_MS') && src.includes('TANK_LIKE_HEAL') && src.includes('TANK_GIFT_HEAL') && src.includes('TANK_POWER_SHOTS') && src.includes('TANK_POWER_BONUS') && src.includes('TANK_BLACKHOLE_DMG') && src.includes('TANK_AIRSTRIKE_DMG') && src.includes('TANK_COLORS'));
  check('server has tank functions', src.includes('function tankJoin') && src.includes('function tankAlive') && src.includes('function tankTop5') && src.includes('function tankDamage') && src.includes('function tankCheckEnd') && src.includes('function tankShoot') && src.includes('function tankTick') && src.includes('function tankFire') && src.includes('function tankHeal') && src.includes('function tankGiftPowerUp') && src.includes('function endTankRound'));
  check('tank gift tiers by diamondCount (surge <5, power 5-49, blackhole 50-99, airstrike >=100)', src.includes("power = 'surge'") && src.includes("power = 'power'") && src.includes("power = 'blackhole'") && src.includes("power = 'airstrike'") && src.includes("type: 'tankPower'") && src.includes("type: 'tankStrike'"));
  check('tank gift with no tank auto-joins first; full arena = no-op, no banking', src.includes('A gift from a viewer') && src.includes('No banking: tanks never leave the arena'));
  check('LOW HP DUEL: exactly 2 alive shortens the tick to 1s', src.includes('LOW HP DUEL') && src.includes('alive.length === 2') && src.includes('TANK_DUEL_TICK_MS'));
  check('tank round needs >=2 tanks to start', src.includes('if (state.tank.tanks.length < 2)'));
  check('tank joins are rejected once finished; arena caps at 12', src.includes("if (state.tank.phase === 'finished') return false") && src.includes('TANK_PLAYERS_MAX'));
  let tankBgOk = false;
  try { const b = fs.readFileSync(path.join(ROOT, 'public/assets/tank-bg.jpg')); tankBgOk = b.length > 100000 && b[0] === 0xFF && b[1] === 0xD8; } catch { tankBgOk = false; }
  check('tank bg exists + is a big JPEG', tankBgOk);
  check('overlay draws tank (pitch bg + leaderboard + tracers + strikes + LOW HP DUEL)', ovSrcStatic.includes('function drawTank') && ovSrcStatic.includes('tank-bg.jpg') && ovSrcStatic.includes('LOW HP DUEL') && ovSrcStatic.includes('tankTracers') && ovSrcStatic.includes('tankStrikes') && ovSrcStatic.includes('tankShot') && ovSrcStatic.includes('tankDown') && ovSrcStatic.includes('tankPower'));
  check('overlay announces tank round start + win', ovSrcStatic.includes('တင့်ကားတိုက်ပွဲ စပါပြီ') && ovSrcStatic.includes('တင့်ကားတိုက်ပွဲ နိုင်သွားပါပြီ'));
  check('dashboard has tank button, card, url + score box', dashHtml.includes('data-game="tank"') && dashHtml.includes('urlTank') && dashHtml.includes('tankPhase') && dashHtml.includes('tankTanks') && dashHtml.includes('tankAlive') && dashHtml.includes('tankTop') && dashHtml.includes('tankWinner') && dashSrc.includes("game === 'tank'"));

  console.log('== welcome toast + spoken greeting (v25) ==');
  check('server has testJoin control + SIM join branch + join fx', src.includes("case 'testJoin': handleJoin") && src.includes('if (r < 0.03)') && src.includes('handleJoin(jb.uid, jb.nickname)') && src.includes("broadcastFx({ type: 'join'"));
  check('overlay has welcome toast state + draw + 5s lifetime', ovSrcStatic.includes('WELCOME_TOAST_MS') && ovSrcStatic.includes('let welcomeToast = null') && ovSrcStatic.includes('function drawWelcomeToast') && ovSrcStatic.includes("if (fx.type === 'join') welcomeToast =") && ovSrcStatic.includes('Live ထဲ ဝင်လာပါပြီ — ကြိုဆိုပါတယ်!'));
  check('announcer speaks joins in every scene (no tugofwar gate)', ovSrcStatic.includes("} else if (fx.type === 'join') {") && ovSrcStatic.includes('မင်္ဂလာပါ') && !ovSrcStatic.includes("fx.type === 'join' && fx.game === 'tugofwar'"));
  check('announcer allowlist covers menu + scenes (gamelist/bar/club/protest)', ovSrcStatic.includes("sc !== 'gamelist'") && ovSrcStatic.includes("sc !== 'bar'") && ovSrcStatic.includes("sc !== 'club'") && ovSrcStatic.includes("sc !== 'protest'"));

  console.log('== boss battle (v26) ==');
  check('server has boss constants + state + functions', src.includes('BOSS_BASE_HP') && src.includes('BOSS_ROUND_MS') && src.includes("boss: { key: 'boss'") && src.includes('function bossSpawn') && src.includes('function bossDamage') && src.includes('function bossKill') && src.includes('function endBossRound') && src.includes('function bossHit') && src.includes('function bossLike') && src.includes('function bossGift') && src.includes('function bossTop5'));
  check('server boss wiring: chat/like/gift + sim + gamelist 26', src.includes("state.game === 'boss'") && src.includes("t === 'တိုက်'") && src.includes('BOSS_GIFT_DMG') && src.includes("'pimple', 'boss']") && src.includes('tank: 0, boss: 0, quiz: 0') && src.includes("boss: {\n    level: 1,"));
  check('overlay has drawBoss + gamelist card + announcer boss lines', ovSrcStatic.includes('function drawBoss') && ovSrcStatic.includes('BOSS_BG') && ovSrcStatic.includes("key: 'boss', num: 26") && ovSrcStatic.includes("cat: 'coop'") && ovSrcStatic.includes("scene === 'boss') drawBoss()") && ovSrcStatic.includes("fx.type === 'bossDown'") && ovSrcStatic.includes("fx.type === 'bossEnd'") && ovSrcStatic.includes("sc !== 'boss'"));
  check('dashboard has boss button, card, url + score box', dashHtml.includes('data-game="boss"') && dashHtml.includes('urlBoss') && dashHtml.includes('bossPhase') && dashHtml.includes('bossLevel') && dashHtml.includes('bossHp') && dashHtml.includes('bossTop') && dashHtml.includes('bossMvp') && dashSrc.includes("game === 'boss'"));

  console.log('== announcer always-on (v26) ==');
  check('announcer prompts the lobby every 30s (tug hype + debate lobby)', ovSrcStatic.includes("ကိုယ့်အားပေးမယ့်အသင်းကို comment မှာ မန့်ပါ!") && ovSrcStatic.includes('lastHypePromptAt') && ovSrcStatic.includes('> 30000') && ovSrcStatic.includes("s.game === 'tugofwar' && s.hype?.active") && ovSrcStatic.includes("s.game === 'debate' && !s.round?.active"));
  check('announcer lead lines use his exact words, 15s throttle (tug + debate)', ovSrcStatic.includes('ပွဲကို ${leader === 1 ? t1 : t2} က ဦးဆောင်နေပါတယ်') && ovSrcStatic.includes('ပွဲကို ${debateName(') && ovSrcStatic.includes('lastLeadAt > 15000') && ovSrcStatic.includes('lastDebateLeadAt > 15000'));
  check('announcer final-10s call, once per round (timed rounds only)', ovSrcStatic.includes('နောက်ဆုံးအချိန် ရောက်နေပါပြီ!') && ovSrcStatic.includes('finalCallDone') && ovSrcStatic.includes('s.round.endsAt - Date.now() <= 10000'));
  check('announcer win lines cover quiz + penalty (the audit gaps)', ovSrcStatic.includes("fx.type === 'win' && fx.game === 'quiz'") && ovSrcStatic.includes("fx.type === 'win' && fx.game === 'penalty'") && ovSrcStatic.includes('ဉာဏ်စမ်းပွဲ နိုင်သွားပါပြီ!') && ovSrcStatic.includes('ပင်နယ်တီပွဲ နိုင်သွားပါပြီ!'));
  check('server ends quiz with a win fx on stop (top scorer)', src.includes("state.game === 'quiz' && state.quiz.scores?.length") && src.includes("broadcastFx({ type: 'win', game: 'quiz'"));
  check('server ends each penalty round with a win fx (top scorer)', src.includes("broadcastFx({ type: 'win', game: 'penalty'"));
  check('quiz + penalty scores are always arrays (init + reset + reveal)', src.includes('scores: []') && src.includes('state.quiz.scores = [];') && src.includes('state.penalty.scores = [];'));

  console.log('== dashboard v26 (Studio Preview + Diamonds) ==');
  const htmlSrc = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
  check('server tracks Diamonds in stats (delta only)', src.includes('diamonds: 0') && src.includes('state.stats.diamonds += (gift.diamondCount || 0) * delta'));
  check('dashboard shows Diamonds + Follow tiles', htmlSrc.includes('id="stDiamonds"') && htmlSrc.includes('id="stFollows"') && dashSrc.includes("$('stDiamonds').textContent") && dashSrc.includes("$('stFollows').textContent"));
  check('studio dashboard has 3-column layout with preview, soundboard, and ratio selector', htmlSrc.includes('class="studio-grid"') && htmlSrc.includes('id="previewDock"') && htmlSrc.includes('id="sfxGrid"') && htmlSrc.includes('data-ratio="9:16"') && htmlSrc.includes('data-ratio="16:9"'));
  check('Studio Preview iframe loads /overlay?preview=1 (+ reload button)', htmlSrc.includes('id="previewFrame"') && dashSrc.includes('overlay?preview=1') && dashSrc.includes('btnPreviewReload'));
  check('preview flag parsed in overlay', ovSrcStatic.includes("params.get('preview') === '1'"));
  check('preview silences announcer (announce + speak guards)', (ovSrcStatic.match(/if \(IS_PREVIEW\) return;/g) || []).length >= 2);
  check('preview silences music', ovSrcStatic.includes('s.music.enabled && !IS_PREVIEW'));

  console.log('== announcer voice clips (pre-rendered, public/voice) ==');
  const segments = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/voice-segments.json'), 'utf8'));
  const segKeys = Object.keys(segments);
  let clipsOk = 0; const clipsMissing = [];
  for (const k of segKeys) {
    for (const v of ['nilar', 'thiha']) {
      const f = path.join(ROOT, 'public/voice', v, k + '.mp3');
      let good = false;
      try {
        const buf = fs.readFileSync(f);
        good = buf.length > 500 && ((buf[0] === 0xFF && (buf[1] & 0xE0) === 0xE0) || buf.toString('ascii', 0, 3) === 'ID3');
      } catch { good = false; }
      if (good) clipsOk += 1; else clipsMissing.push(`${v}/${k}`);
    }
  }
  check(`voice clips on disk: ${segKeys.length} segments x 2 voices`, clipsMissing.length === 0, clipsMissing.slice(0, 5).join(', '));
  const ovSrc = fs.readFileSync(path.join(ROOT, 'public/overlay.js'), 'utf8');
  const teamSegs = segKeys.filter((k) => k.startsWith('team_'));
  check('overlay TEAM_CLIP covers all team segments', teamSegs.every((k) => ovSrc.includes(`'${k}'`)));
  check('overlay plays clips at 1.25x', /CLIP_RATE = 1\.25/.test(ovSrc) && /playbackRate = CLIP_RATE/.test(ovSrc));
  check('overlay falls back to synth for dynamic lines', /announce\(\[teamClipKey/.test(ovSrc) && /speak\(fallbackText/.test(ovSrc));

  console.log('== edge-tts pure functions (Sec-MS-GEC v2 vectors from edge-tts itself) ==');
  const E = require(path.join(ROOT, 'public/edge-tts.js'));
  const tokenVectors = {
    1795900000: '00C300CC6F752A2F-E30308CD8F649FFC6793D8E16819043688BA30076F7E1AA525B7AB9A0F3DB444',
    1795900300: 'CECA2510D2420776-92E6C6066E79FAB01DF22AF2BB8CA0001AD0CA5E947E0EB6D15F5988B8EBADDF',
    1795900600: 'B35DC7E15BC33C7F-8E3EF900DD6A0D222F8E4E05A4D0A719CC766F3B5194BE865F5E851BB9B2DF5A',
    1700000000: '2CD23A2CA0B2595A-F3C846C370E05F9CC83ACC5F995C5F5D87A4D0F14CE8936A0F902E64099E38A2',
    0: '52BC7A17B50DFEC9-28C4394775C8751CD2F6859C030C06DB1489ACAB3B3A7651831FC26895177ED6',
  };
  for (const [ts, want] of Object.entries(tokenVectors)) {
    check(`Sec-MS-GEC token @${ts}`, E.generateSecMsGec(Number(ts)) === want);
  }
  check('token same inside one 5-min bucket', E.generateSecMsGec(1795900299) === E.generateSecMsGec(1795900301));
  const enc = new TextEncoder();
  const [cs1, sha1] = E.tokenHash(enc.encode('134123456789012346A5AA1D4EAFF4E9FB37E23D68491D6F4'));
  check('tokenHash cs64+sha256', cs1 === '658843EA97993301' && sha1 === '320BA1A0D81AB86181FB61950F874FEC0B2DF2A40792EFFB4313317A20397DF6', `${cs1} ${sha1}`);
  check('buildSsml escapes XML', E.buildSsml('my-MM-NilarNeural', 'A&B <C>').includes('A&amp;B &lt;C&gt;') && E.buildSsml('my-MM-NilarNeural', 'x').includes("name='my-MM-NilarNeural'"));
  check('buildSsml strips control chars', !E.buildSsml('my-MM-NilarNeural', 'a\x01b').includes('\x01'));
  check('dateToString format', /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d\d \d{4} \d\d:\d\d:\d\d GMT\+0000 \(Coordinated Universal Time\)$/.test(E.dateToString(new Date('2026-11-29T03:00:00Z'))));
  check('speech.config message', E.buildSpeechConfig().includes('Path:speech.config') && E.buildSpeechConfig().includes('audio-24khz-48kbitrate-mono-mp3'));
  check('ssml message headers', E.buildSsmlMessage('abc123', '<speak/>').startsWith('X-RequestId:abc123\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:') && E.buildSsmlMessage('abc123', '<speak/>').includes('Path:ssml\r\n\r\n<speak/>'));
  check('parseWsFrame text turn.end', E.parseWsFrame('X-Timestamp:xxx\r\nPath:turn.end\r\n\r\n').path === 'turn.end');
  const fakeAudio = (() => {
    const header = new TextEncoder().encode('Path:audio\r\nContent-Type:audio/mpeg\r\n\r\n');
    const audio = new Uint8Array([0xff, 0xfb, 0x90, 0x00, 1, 2, 3]);
    const out = new Uint8Array(2 + header.length + audio.length);
    out[0] = (header.length >> 8) & 0xff; out[1] = header.length & 0xff;
    out.set(header, 2); out.set(audio, 2 + header.length);
    return { out, audio };
  })();
  const parsed = E.parseWsFrame(fakeAudio.out);
  check('parseWsFrame binary audio', parsed.kind === 'audio' && parsed.bytes.length === fakeAudio.audio.length && parsed.bytes[0] === 0xff);
  check('EdgeTTS voices are Nilar/Thiha', E.VOICES.nilar === 'my-MM-NilarNeural' && E.VOICES.thiha === 'my-MM-ThihaNeural');

  console.log('== UNO engine (pure functions) ==');
  const U = require(path.join(ROOT, 'public/uno.js'));
  const deck = U.buildDeck();
  check('UNO deck is 108 cards', deck.length === 108, `got ${deck.length}`);
  check('UNO deck: 25 per color', ['red', 'yellow', 'green', 'blue'].every((c) => deck.filter((x) => x.color === c).length === 25));
  check('UNO deck: 8 wilds (4 wild + 4 wild4)', deck.filter((x) => x.color === 'wild').length === 8);
  check('UNO deck ids unique 0..107', new Set(deck.map((c) => c.id)).size === 108);
  const sh = U.shuffle(deck);
  check('UNO shuffle keeps 108 unique ids', sh.length === 108 && new Set(sh.map((c) => c.id)).size === 108);
  const red5 = { id: 1, color: 'red', kind: 'number', value: 5 };
  const blue5 = { id: 2, color: 'blue', kind: 'number', value: 5 };
  const redSkip = { id: 3, color: 'red', kind: 'skip', value: null };
  const blueSkip = { id: 4, color: 'blue', kind: 'skip', value: null };
  const wild = { id: 5, color: 'wild', kind: 'wild', value: null };
  check('UNO legal: same color', U.isLegal(red5, blue5, 'red') === true);
  check('UNO legal: same number, other color', U.isLegal(blue5, red5, 'red') === true);
  check('UNO legal: same action kind', U.isLegal(blueSkip, redSkip, 'red') === true);
  check('UNO illegal: other color + other number', U.isLegal(blue5, redSkip, 'red') === false);
  check('UNO legal: wild always', U.isLegal(wild, red5, 'red') === true);
  check('UNO cardLabel red 5', U.cardLabel(red5) === 'အနီ 5', `got ${U.cardLabel(red5)}`);
  check('UNO cardLabel wild', U.cardLabel(wild) === 'Wild');
  const freshRoom = () => {
    const r = U.createRoom('TEST');
    U.addPlayer(r, 'A'); U.addPlayer(r, 'B');
    const s = U.startGame(r);
    if (!s.ok) throw new Error('freshRoom start failed: ' + s.error);
    return r;
  };
  check('UNO room: 4 players max', (() => {
    const r = U.createRoom('FULL');
    U.addPlayer(r, 'A'); U.addPlayer(r, 'B'); U.addPlayer(r, 'C'); U.addPlayer(r, 'D');
    return U.addPlayer(r, 'E').ok === false;
  })());
  check('UNO room: duplicate name rejected', (() => {
    const r = U.createRoom('DUP');
    U.addPlayer(r, 'A');
    return U.addPlayer(r, 'A').ok === false;
  })());
  check('UNO start needs 2+ players', (() => {
    const r = U.createRoom('ONE');
    U.addPlayer(r, 'A');
    return U.startGame(r).ok === false;
  })());
  check('UNO deal: 7 cards each, deck 93 left', (() => {
    const r = freshRoom();
    return r.players.every((p) => p.hand.length === 7) && r.deck.length === 93;
  })(), `deck=${freshRoom().deck.length}`);
  check('UNO first discard is a number card', (() => {
    const r = freshRoom();
    return U.topCard(r).kind === 'number';
  })());
  check('UNO play: not your turn rejected', (() => {
    const r = freshRoom();
    const c = r.players[1].hand[0];
    return U.playCard(r, 1, c.id).ok === false;
  })());
  check('UNO play: illegal card rejected', (() => {
    const r = freshRoom();
    const top = U.topCard(r);
    const bad = r.players[0].hand.find((c) => !U.isLegal(c, top, r.currentColor));
    return bad ? U.playCard(r, 0, bad.id).ok === false : true; // 7-card hand almost always has one
  })());
  check('UNO play: wild without color rejected', (() => {
    const r = freshRoom();
    r.players[0].hand = [{ id: 900, color: 'wild', kind: 'wild', value: null }];
    return U.playCard(r, 0, 900).ok === false;
  })());
  check('UNO play: wild with color sets color', (() => {
    const r = freshRoom();
    r.players[0].hand = [{ id: 900, color: 'wild', kind: 'wild', value: null }];
    const res = U.playCard(r, 0, 900, 'green');
    return res.ok === true && r.currentColor === 'green';
  })());
  check('UNO draw2: victim draws 2 and is skipped', (() => {
    const r = freshRoom();
    r.players[0].hand = [{ id: 901, color: r.currentColor, kind: 'draw2', value: null }];
    const before = r.players[1].hand.length;
    const res = U.playCard(r, 0, 901);
    return res.ok === true && r.players[1].hand.length === before + 2 && r.turn === 0;
  })());
  check('UNO reverse with 2 players acts as skip', (() => {
    const r = freshRoom();
    r.players[0].hand = [{ id: 902, color: r.currentColor, kind: 'reverse', value: null }];
    const res = U.playCard(r, 0, 902);
    return res.ok === true && r.direction === -1 && r.turn === 0;
  })());
  check('UNO skip: next player skipped', (() => {
    const r = freshRoom();
    r.players[0].hand = [{ id: 903, color: r.currentColor, kind: 'skip', value: null }];
    const res = U.playCard(r, 0, 903);
    return res.ok === true && r.turn === 0;
  })());
  check('UNO win: empty hand wins', (() => {
    const r = freshRoom();
    r.players[0].hand = [{ id: 904, color: r.currentColor, kind: 'number', value: 3 }];
    const res = U.playCard(r, 0, 904);
    return res.ok === true && res.won === true && r.phase === 'finished' && r.winner === 'A';
  })());
  check('UNO auto-UNO at 1 card', (() => {
    const r = freshRoom();
    r.players[0].hand = [
      { id: 905, color: r.currentColor, kind: 'number', value: 1 },
      { id: 906, color: r.currentColor, kind: 'number', value: 2 },
    ];
    U.playCard(r, 0, 905);
    return r.players[0].uno === true && r.players[0].hand.length === 1;
  })());
  check('UNO pass without draw rejected', (() => {
    const r = freshRoom();
    return U.passTurn(r, 0).ok === false;
  })());
  check('UNO draw then pass works', (() => {
    const r = freshRoom();
    const d = U.drawOne(r, 0);
    const p = U.passTurn(r, 0);
    return d.ok === true && p.ok === true && r.turn === 1 && r.players[0].hand.length === 8;
  })());
  check('UNO bot plays a legal card (numbers before wilds)', (() => {
    const r = U.createRoom('BOT');
    U.addPlayer(r, 'A'); U.addPlayer(r, 'Bot', true);
    U.startGame(r);
    r.discard = [{ id: 1, color: 'red', kind: 'number', value: 5 }];
    r.currentColor = 'red';
    r.turn = 1;
    r.players[1].hand = [
      { id: 910, color: 'wild', kind: 'wild', value: null },
      { id: 911, color: 'red', kind: 'number', value: 3 },
    ];
    const res = U.botMove(r, 1);
    return res.ok === true && res.played && res.played.id === 911;
  })());
  check('UNO publicView never includes hands', (() => {
    const r = freshRoom();
    const v = U.publicView(r);
    return !JSON.stringify(v).includes('"hand"') && v.players[0].cards === 7;
  })());
  check('UNO playerView includes own hand only', (() => {
    const r = freshRoom();
    const v = U.playerView(r, 0);
    return v.you.hand.length === 7 && v.you.isYourTurn === true;
  })());

  console.log('== boot server (SIM_MODE=true) ==');
  const server = spawn('node', ['server.js'], {
    cwd: ROOT, env: { ...process.env, PORT: String(PORT), SIM_MODE: 'true' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let serverLog = '';
  server.stdout.on('data', (d) => { serverLog += d; });
  server.stderr.on('data', (d) => { serverLog += d; });
  const kill = () => { try { server.kill('SIGTERM'); } catch { /* ignore */ } };

  try {
    await waitFor(async () => { try { const r = await get('/health'); return r.status === 200; } catch { return false; } }, 20000, 'health');
    check('server boots + /health 200', true);

    console.log('== HTTP pages ==');
    for (const p of ['/', '/overlay', '/overlay?game=hall', '/overlay?game=bar', '/overlay?game=club', '/overlay?game=protest', '/overlay?game=printer', '/overlay?game=tugofwar', '/overlay?game=quiz', '/overlay?game=penalty', '/overlay?game=race', '/overlay?game=debate', '/overlay?game=yama', '/overlay?game=uno', '/overlay?game=horse', '/overlay?game=tower', '/overlay?game=football', '/overlay?game=snake', '/overlay?game=math', '/overlay?game=stairs', '/overlay?game=tightrope', '/overlay?game=tank', '/overlay?game=blob', '/overlay?game=pimple', '/uno/join?room=ABCD', '/uno-join.html', '/uno.js', '/overlay.js', '/dashboard.js', '/music.js', '/voice/nilar/lead.mp3', '/voice/thiha/race_run.mp3', '/voice/nilar/team_arsenal.mp3', '/api/debate', '/assets/debate-stage-bg.jpg', '/assets/yama-stage-bg.jpg', '/assets/protest-bg.jpg', '/assets/temple-bg.jpg', '/assets/printer-bg.jpg', '/assets/horse-bg.jpg', '/assets/tower-bg.jpg', '/assets/football-bg.jpg', '/assets/snake-bg.jpg', '/assets/math-bg.jpg', '/assets/stairs-bg.jpg', '/assets/tightrope-bg.jpg', '/assets/tank-bg.jpg', '/assets/blob-bg.jpg', '/assets/pimple-bg.jpg', '/assets/players/messi.jpg', '/assets/players/ronaldo.jpg']) {
      const r = await get(p);
      check(`GET ${p} -> 200`, r.status === 200, `got ${r.status}`);
    }
    const dash = await get('/');
    check('dashboard has ဂိမ်း group label', dash.body.includes('ဂိမ်း'));
    check('dashboard has ပြိုင်ပွဲ race controls', dash.body.includes('ပြိုင်ပွဲ') && dash.body.includes('race-type'));
    check('dashboard has debate controls', dash.body.includes('data-game="debate"') && dash.body.includes('btnSetDebate') && dash.body.includes('debateASelect') && dash.body.includes('debate-mode'));
    const debateApi = await get('/api/debate');
    let debateOpts = null;
    try { debateOpts = JSON.parse(debateApi.body); } catch { /* ignore */ }
    check('GET /api/debate -> 12 players + 5 leagues', debateApi.status === 200 && debateOpts && debateOpts.players?.length === 12 && Object.keys(debateOpts.leagues || {}).length === 5, `players=${debateOpts?.players?.length} leagues=${Object.keys(debateOpts?.leagues || {}).length}`);
    check('debate leagues: premier 20 + 4x8 clubs', debateOpts && debateOpts.leagues.premier?.teams?.length === 20 && ['serie-a', 'laliga', 'bundesliga', 'ligue-1'].every((l) => debateOpts.leagues[l]?.teams?.length === 8));
    check('dashboard has UNO card + invite controls', dash.body.includes('UNO') && dash.body.includes('btnCreateUno') && dash.body.includes('btnAddUnoBot') && dash.body.includes('btnStartUno'));
    check('dashboard has UNO game button', dash.body.includes('data-game="uno"'));
    check('dashboard has Scene group label', dash.body.includes('Scene'));
    check('dashboard has Top Gifters', dash.body.includes('Top Gifters'));
    check('dashboard has Background Music', dash.body.includes('Background Music'));
    const ov = await get('/overlay');
    check('overlay loads music.js', ov.body.includes('music.js'));
    check('overlay loads uno.js', ov.body.includes('uno.js'));
    const uj = await get('/uno-join.html');
    check('join page has room + name inputs', uj.body.includes('roomInput') && uj.body.includes('nameInput') && uj.body.includes('unoJoin'));

    console.log('== socket: default scene + sim audience ==');
    const socket = io(BASE, { transports: ['websocket'] });
    let S = null;
    socket.on('state', (s) => { S = s; });
    let lastFx = null;
    socket.on('fx', (f) => { lastFx = f; });
    await waitFor(() => S, 10000, 'first state');
    check('default scene is hall', S.scene === 'hall', `got ${S.scene}`);
    check('sim mode on', S.sim === true);
    await waitFor(() => S && S.audience.total >= 5, 20000, 'audience >= 5');
    check('sim bots seat in hall (audience grows)', S.audience.total >= 5, `total=${S.audience.total}`);
    check('audience list capped <= 24', S.audience.list.length <= 24, `len=${S.audience.list.length}`);

    const ctl = (msg) => new Promise((resolve) => {
      const h = (r) => { if (r.action === msg.action) { socket.off('controlResult', h); resolve(r); } };
      socket.on('controlResult', h);
      socket.emit('control', msg);
      setTimeout(() => { socket.off('controlResult', h); resolve(null); }, 3000);
    });

    console.log('== scene switching ==');
    for (const scene of ['bar', 'club', 'hall']) {
      socket.emit('control', { action: 'setGame', game: scene });
      await waitFor(() => S && S.scene === scene, 5000, `scene ${scene}`);
      check(`switch to ${scene}`, S.scene === scene);
    }

    console.log('== tug-of-war ==');
    socket.emit('control', { action: 'setGame', game: 'tugofwar' });
    await waitFor(() => S && S.scene === 'game' && S.game === 'tugofwar', 5000, 'game tugofwar');
    socket.emit('control', { action: 'startRound' });
    await waitFor(() => S && S.round.active, 5000, 'round active');
    check('tug round starts', S.round.active === true);
    for (let i = 0; i < 30; i++) { socket.emit('control', { action: 'testChat', uid: 'tester', nickname: 'Tester', text: '1' }); await sleep(60); }
    await waitFor(() => S && S.tug.winner === 't1', 8000, 'tug winner t1');
    check('tug win: team 1 pulls flag (30x "1")', S.tug.winner === 't1');
    check('tug score increments', S.tug.score.t1 === 1, `score=${JSON.stringify(S.tug.score)}`);
    check('tug team 1 has players', S.tug.team1.length >= 1);

    console.log('== gift -> Tier 2 VIP ==');
    socket.emit('control', { action: 'testGift', uid: 'tester', nickname: 'Tester', giftName: 'Rose 🌹' });
    await waitFor(() => S && S.topGifters.some((g) => g.nickname === 'Tester'), 5000, 'tester in topGifters');
    const seat = S.audience.list.find((a) => a.uid === 'tester');
    check('gifter becomes Tier 2', seat && seat.tier === 2, `tier=${seat?.tier}`);
    check('Top Gifters board lists Tester', S.topGifters.some((g) => g.nickname === 'Tester'));
    check('top gifter count >= 1', (S.topGifters.find((g) => g.nickname === 'Tester')?.points || 0) >= 1);

    console.log('== quiz: dhamma category ==');
    socket.emit('control', { action: 'stopRound' });
    await sleep(300);
    socket.emit('control', { action: 'setGame', game: 'quiz' });
    socket.emit('control', { action: 'setQuizCategory', category: 'dhamma' });
    await waitFor(() => S && S.quiz.category === 'dhamma', 5000, 'category dhamma');
    check('quiz category switches to dhamma', S.quiz.category === 'dhamma');
    socket.emit('control', { action: 'startRound' });
    await waitFor(() => S && S.quiz.question, 5000, 'dhamma question');
    check('first dhamma question is သရဏဂုံ', S.quiz.question.q === 'ဗုဒ္ဓဘာသာမှာ သရဏဂုံ သုံးပါးက ဘာတွေလဲ?', `got: ${S.quiz.question.q}`);
    socket.emit('control', { action: 'testChat', uid: 'tester', nickname: 'Tester', text: 'A' });
    await waitFor(() => S && S.quiz.answers?.tester, 5000, 'quiz answer recorded');
    check('quiz answer A recorded', S.quiz.answers?.tester?.choice === 0);

    console.log('== quiz: general category ==');
    socket.emit('control', { action: 'stopRound' });
    await sleep(300);
    socket.emit('control', { action: 'setQuizCategory', category: 'general' });
    await waitFor(() => S && S.quiz.category === 'general', 5000, 'category general');
    socket.emit('control', { action: 'startRound' });
    await waitFor(() => S && S.quiz.question, 5000, 'general question');
    check('first general question is မြို့တော်', S.quiz.question.q === 'မြန်မာနိုင်ငံ၏ မြို့တော်မှာ မည်သည့်မြို့ဖြစ်သနည်း?', `got: ${S.quiz.question.q}`);

    console.log('== quiz: custom question ==');
    const r = await ctl({ action: 'addQuestion', question: { q: 'စမ်းသပ် မေးခွန်း?', options: ['၁', '၂', '၃', '၄'], correct: 1 } });
    check('dashboard can add custom question', r && r.ok === true, JSON.stringify(r));

    console.log('== quiz: stop names the winner (v26) ==');
    const qfxSeen = [];
    const qfxWatcher = (f) => qfxSeen.push(f);
    socket.on('fx', qfxWatcher);
    // The general round is still running; answer the current question
    // correctly (the state carries the correct index) and wait for the
    // reveal to score it. SIM bots answer too, so the winner is whoever
    // tops the scores — assert the win fx names exactly that scorer.
    const quizCorrectLetter = ['A', 'B', 'C', 'D'][S.quiz.question?.correct || 0];
    socket.emit('control', { action: 'testChat', uid: 'qw1', nickname: 'QuizWin1', text: quizCorrectLetter });
    await waitFor(() => S && (S.quiz.scores || []).some((s) => s.uid === 'qw1'), 30000, 'quiz scores qw1');
    check('correct answer scores (quiz winner is a scorer)', (S.quiz.scores || []).some((s) => s.uid === 'qw1'));
    socket.emit('control', { action: 'stopRound' });
    await waitFor(() => qfxSeen.some((f) => f.type === 'win' && f.game === 'quiz' && f.winner === (S.quiz.scores || [])[0]?.uid), 5000, 'quiz win fx');
    check('stopping the quiz announces the winner (win fx, top scorer)', qfxSeen.some((f) => f.type === 'win' && f.game === 'quiz' && f.winner === (S.quiz.scores || [])[0]?.uid && f.nickname === (S.quiz.scores || [])[0]?.nickname));
    socket.off('fx', qfxWatcher);

    console.log('== penalty ==');
    socket.emit('control', { action: 'stopRound' });
    await sleep(300);
    socket.emit('control', { action: 'setGame', game: 'penalty' });
    socket.emit('control', { action: 'startRound' });
    await waitFor(() => S && S.round.active && S.game === 'penalty', 5000, 'penalty round');
    socket.emit('control', { action: 'testChat', uid: 'tester', nickname: 'Tester', text: 'L' });
    await waitFor(() => S && S.penalty.shooters?.tester, 5000, 'penalty shot');
    check('penalty shot L recorded for tester', S.penalty.shooters?.tester?.dir === 'L');
    check('penalty shooter tracked', !!S.penalty.shooters?.tester);
    check('penalty lastShot exists', !!S.penalty.lastShot);
    // v26: every shooting round ends with a win fx naming the top scorer.
    // Cover all 3 directions from fresh uids (the keeper covers 1, so at
    // least 2 of these score); SIM bots shoot too, so the winner is
    // whoever tops the scores — assert the fx names exactly that scorer.
    const pfxSeen = [];
    const pfxWatcher = (f) => pfxSeen.push(f);
    socket.on('fx', pfxWatcher);
    socket.emit('control', { action: 'testChat', uid: 'pc1', nickname: 'PenC', text: 'C' });
    socket.emit('control', { action: 'testChat', uid: 'pc2', nickname: 'PenR', text: 'R' });
    await waitFor(() => pfxSeen.some((f) => f.type === 'win' && f.game === 'penalty' && f.winner === (S.penalty.scores || [])[0]?.uid), 40000, 'penalty win fx');
    check('penalty round ends with a win fx (top scorer)', pfxSeen.some((f) => f.type === 'win' && f.game === 'penalty' && f.winner === (S.penalty.scores || [])[0]?.uid && f.nickname === (S.penalty.scores || [])[0]?.nickname));
    socket.off('fx', pfxWatcher);

    console.log('== race: running + swimming ==');
    socket.emit('control', { action: 'stopRound' });
    await sleep(300);
    socket.emit('control', { action: 'setGame', game: 'race' });
    await waitFor(() => S && S.scene === 'game' && S.game === 'race', 5000, 'game race');
    check('race game selected', S.game === 'race');
    socket.emit('control', { action: 'setRaceType', type: 'swimming' });
    await waitFor(() => S && S.race?.type === 'swimming', 5000, 'race type swimming');
    check('race type switches to swimming', S.race.type === 'swimming');
    socket.emit('control', { action: 'setRaceType', type: 'bogus' });
    await sleep(300);
    check('invalid race type ignored', S.race.type === 'swimming', `got ${S.race.type}`);
    socket.emit('control', { action: 'startRound' });
    await waitFor(() => S && S.round.active && S.game === 'race', 5000, 'race round');
    check('race round starts (phase racing)', S.round.phase === 'racing');
    await waitFor(() => S && (S.race?.positions || []).reduce((a, b) => a + b, 0) > 0, 15000, 'sim advances race');
    check('SIM bots advance race positions', (S.race.positions || []).reduce((a, b) => a + b, 0) > 0, `pos=${JSON.stringify(S.race.positions)}`);
    // deterministic checks with SIM off (bots would push other racers)
    socket.emit('control', { action: 'toggleSim', on: false });
    await sleep(300);
    socket.emit('control', { action: 'stopRound' });
    await sleep(300);
    socket.emit('control', { action: 'setRaceType', type: 'running' });
    await waitFor(() => S && S.race?.type === 'running', 5000, 'race type running');
    socket.emit('control', { action: 'startRound' });
    await waitFor(() => S && S.round.active, 5000, 'race round 2');
    check('race positions start at 0', (S.race.positions || []).every((p) => p === 0), `pos=${JSON.stringify(S.race.positions)}`);
    socket.emit('control', { action: 'testChat', uid: 'racefan1', nickname: 'RaceFan1', text: '3' });
    await waitFor(() => S && (S.race?.positions?.[2] || 0) > 0, 5000, 'racer 3 pushed');
    check('comment "3" pushes only racer 3', S.race.positions[2] > 0 && S.race.positions[0] === 0 && S.race.positions[1] === 0 && S.race.positions[3] === 0 && S.race.positions[4] === 0, `pos=${JSON.stringify(S.race.positions)}`);
    check('supporter counted for racer 3', S.race.supporters?.[2] === 1, `sup=${JSON.stringify(S.race.supporters)}`);
    const before = S.race.positions[2];
    socket.emit('control', { action: 'testChat', uid: 'racefan1', nickname: 'RaceFan1', text: '3' });
    await sleep(400);
    check('same-user rapid repeat throttled', S.race.positions[2] === before, `before=${before} after=${S.race.positions[2]}`);
    for (let i = 0; i < 25; i++) { socket.emit('control', { action: 'testChat', uid: `racefan_${i}`, nickname: `Fan${i}`, text: '3' }); await sleep(40); }
    await waitFor(() => S && S.race?.winner === 3, 8000, 'racer 3 wins');
    check('winner detected at 100% (racer 3)', S.race.winner === 3);
    check('race stops on win', S.round.active === false && S.round.phase === 'finished', `active=${S.round.active} phase=${S.round.phase}`);
    const posAfterWin = [...S.race.positions];
    socket.emit('control', { action: 'testChat', uid: 'racefan_late', nickname: 'Late', text: '4' });
    await sleep(400);
    check('no push after race finished', JSON.stringify(S.race.positions) === JSON.stringify(posAfterWin), `pos=${JSON.stringify(S.race.positions)}`);
    socket.emit('control', { action: 'reset' });
    await sleep(600);
    check('reset clears race positions + winner', (S.race.positions || []).every((p) => p === 0) && S.race.winner === null, `pos=${JSON.stringify(S.race.positions)} winner=${S.race.winner}`);
    socket.emit('control', { action: 'toggleSim', on: true });
    await sleep(300);

    console.log('== debate: player mode, votes, timer win ==');
    socket.emit('control', { action: 'toggleSim', on: false });
    await sleep(300);
    socket.emit('control', { action: 'setGame', game: 'debate' });
    await waitFor(() => S && S.scene === 'game' && S.game === 'debate', 5000, 'game debate');
    check('debate game selected', S.game === 'debate');
    check('debate defaults: Messi vs Ronaldo, 60 min', S.debate?.sideA?.preset === 'messi' && S.debate?.sideB?.preset === 'ronaldo' && S.debate?.minutes === 60, `a=${S.debate?.sideA?.preset} b=${S.debate?.sideB?.preset} min=${S.debate?.minutes}`);
    check('debate default names are Burmese', S.debate?.sideA?.name === 'မက်ဆီ' && S.debate?.sideB?.name === 'ရိုနယ်ဒို', `a=${S.debate?.sideA?.name} b=${S.debate?.sideB?.name}`);
    const rDb = await ctl({ action: 'setDebate', debate: { mode: 'player', sideA: { preset: 'messi' }, sideB: { preset: 'ronaldo' }, title: 'ဘယ်သူက ပိုတော်လဲ?', minutes: 0.05 } });
    check('setDebate ok', rDb && rDb.ok === true, JSON.stringify(rDb));
    await waitFor(() => S && S.debate?.minutes === 0.05, 5000, 'debate minutes 0.05');
    check('debate minutes set (test-short)', S.debate.minutes === 0.05);
    socket.emit('control', { action: 'startRound' });
    await waitFor(() => S && S.round.active && S.game === 'debate', 5000, 'debate round');
    check('debate round starts (phase voting)', S.round.phase === 'voting' && S.debate.phase === 'voting');
    check('debate votes start at 0', S.debate.votes.a === 0 && S.debate.votes.b === 0);
    socket.emit('control', { action: 'testChat', uid: 'v1', nickname: 'V1', text: '1' });
    await waitFor(() => S && S.debate?.votes?.a === 1, 5000, 'vote a=1');
    check('comment "1" votes side A', S.debate.votes.a === 1);
    socket.emit('control', { action: 'testChat', uid: 'v1', nickname: 'V1', text: '1' });
    await sleep(300);
    check('same-user rapid repeat throttled', S.debate.votes.a === 1, `a=${S.debate.votes.a}`);
    socket.emit('control', { action: 'testChat', uid: 'v2', nickname: 'V2', text: '1' });
    await waitFor(() => S && S.debate?.votes?.a === 2, 5000, 'vote a=2');
    socket.emit('control', { action: 'testChat', uid: 'v3', nickname: 'V3', text: '2' });
    await waitFor(() => S && S.debate?.votes?.b === 1, 5000, 'vote b=1');
    check('comment "2" votes side B', S.debate.votes.a === 2 && S.debate.votes.b === 1);
    socket.emit('control', { action: 'testLike', uid: 'v1', nickname: 'V1', count: 2 });
    await waitFor(() => S && S.debate?.votes?.a === 4, 5000, 'like votes');
    check('like adds 1 vote each toward voter side', S.debate.votes.a === 4, `a=${S.debate.votes.a}`);
    socket.emit('control', { action: 'testGift', uid: 'v1', nickname: 'V1', giftName: 'Rose 🌹' });
    await waitFor(() => S && S.debate?.votes?.a === 7, 5000, 'gift votes');
    check('gift adds 3 votes toward gifter side', S.debate.votes.a === 7, `a=${S.debate.votes.a}`);
    await waitFor(() => S && S.debate?.winner === 'a', 10000, 'debate winner a');
    check('timer end: most votes wins (A)', S.debate.winner === 'a' && S.debate.phase === 'finished' && S.round.active === false);
    const votesAfterWin = { ...S.debate.votes };
    socket.emit('control', { action: 'testChat', uid: 'v4', nickname: 'V4', text: '1' });
    await sleep(400);
    check('no votes after debate finished', S.debate.votes.a === votesAfterWin.a && S.debate.votes.b === votesAfterWin.b, `votes=${JSON.stringify(S.debate.votes)}`);

    console.log('== debate: tie -> draw ==');
    await ctl({ action: 'setDebate', debate: { minutes: 0.05 } });
    await waitFor(() => S && S.debate?.votes?.a === 0 && S.debate?.phase === 'idle', 5000, 'debate reset by setDebate');
    check('setDebate resets votes', S.debate.votes.a === 0 && S.debate.votes.b === 0 && S.debate.winner === null);
    socket.emit('control', { action: 'startRound' });
    await waitFor(() => S && S.round.active, 5000, 'debate round 2');
    socket.emit('control', { action: 'testChat', uid: 'u1', nickname: 'U1', text: '1' });
    socket.emit('control', { action: 'testChat', uid: 'u2', nickname: 'U2', text: '2' });
    await waitFor(() => S && S.debate?.votes?.a === 1 && S.debate?.votes?.b === 1, 5000, 'tie votes');
    await waitFor(() => S && S.debate?.phase === 'finished', 10000, 'tie finished');
    check('tie -> winner null (draw)', S.debate.winner === null, `winner=${S.debate.winner}`);

    console.log('== debate: team mode + invalid input ==');
    const rTeam = await ctl({ action: 'setDebate', debate: { mode: 'team', league: 'serie-a', sideA: { preset: 'inter' }, sideB: { preset: 'milan' } } });
    check('setDebate team mode ok', rTeam && rTeam.ok === true, JSON.stringify(rTeam));
    await waitFor(() => S && S.debate?.mode === 'team' && S.debate?.league === 'serie-a', 5000, 'team mode');
    check('team mode: Inter vs AC Milan', S.debate.sideA.name === 'Inter Milan' && S.debate.sideB.name === 'AC Milan', `a=${S.debate.sideA.name} b=${S.debate.sideB.name}`);
    check('team crests present', (S.debate.sideA.logo || '').startsWith('https://thumb.wikimedia.org/') && (S.debate.sideB.logo || '').startsWith('https://thumb.wikimedia.org/'));
    await waitFor(() => S && S.teams?.t1?.preset === 'inter' && S.teams?.t2?.preset === 'milan', 5000, 'tug teams follow debate');
    check('tug teams follow debate team picks (shared picker)', S.teams?.t1?.preset === 'inter' && S.teams?.t1?.name === 'Inter Milan' && S.teams?.t2?.preset === 'milan' && S.teams?.t2?.name === 'AC Milan', `t1=${S.teams?.t1?.preset}/${S.teams?.t1?.name} t2=${S.teams?.t2?.preset}/${S.teams?.t2?.name}`);
    check('non-PL tug sides get distinct colors', S.teams.t1.color !== S.teams.t2.color, `t1=${S.teams.t1.color} t2=${S.teams.t2.color}`);
    await ctl({ action: 'setDebate', debate: { mode: 'bogus' } });
    await sleep(300);
    check('invalid debate mode ignored', S.debate.mode === 'team', `got ${S.debate.mode}`);
    await ctl({ action: 'setDebate', debate: { league: 'bogus' } });
    await sleep(300);
    check('invalid debate league ignored', S.debate.league === 'serie-a', `got ${S.debate.league}`);
    await ctl({ action: 'setDebate', debate: { mode: 'player', sideA: { preset: 'messi' }, sideB: { preset: 'ronaldo' } } });
    await waitFor(() => S && S.debate?.mode === 'player', 5000, 'player mode back');
    check('player mode leaves tug teams on last team picks', S.teams?.t1?.preset === 'inter' && S.teams?.t2?.preset === 'milan', `t1=${S.teams?.t1?.preset} t2=${S.teams?.t2?.preset}`);
    socket.emit('control', { action: 'reset' });
    await sleep(600);
    check('reset clears debate votes + winner', S.debate.votes.a === 0 && S.debate.votes.b === 0 && S.debate.winner === null);
    socket.emit('control', { action: 'toggleSim', on: true });
    await sleep(300);

    console.log('== yama: queue, votes, bribe, drag, Rose, host verdict, timer ==');
    socket.emit('control', { action: 'toggleSim', on: false });
    await sleep(300);
    socket.emit('control', { action: 'setGame', game: 'yama' });
    await waitFor(() => S && S.scene === 'game' && S.game === 'yama', 5000, 'game yama');
    check('yama game selected', S.game === 'yama');
    check('yama defaults: idle, 0 scores, 15s window', S.yama?.phase === 'idle' && S.yama?.heavenScore === 0 && S.yama?.hellScore === 0 && S.yama?.judgeSecs === 15, `phase=${S.yama?.phase} hs=${S.yama?.heavenScore} ls=${S.yama?.hellScore} secs=${S.yama?.judgeSecs}`);
    const rYm = await ctl({ action: 'setYama', yama: { judgeSecs: 30 } });
    check('setYama ok (30s window for interaction checks)', rYm && rYm.ok === true && S.yama?.judgeSecs === 30, JSON.stringify(rYm));
    // Queue builds before Start (join works pre-round).
    socket.emit('control', { action: 'testChat', uid: 'j1', nickname: 'J1', text: 'join' });
    await waitFor(() => S && S.yama?.queue?.length === 1, 5000, 'queue 1');
    check('comment "join" queues a soul', S.yama.queue.length === 1 && S.yama.queue[0].nickname === 'J1');
    socket.emit('control', { action: 'testChat', uid: 'j1', nickname: 'J1', text: 'join' });
    await sleep(300);
    check('duplicate join ignored', S.yama.queue.length === 1, `len=${S.yama.queue.length}`);
    socket.emit('control', { action: 'testChat', uid: 'j2', nickname: 'J2', text: 'join' });
    await waitFor(() => S && S.yama?.queue?.length === 2, 5000, 'queue 2');
    check('second soul queues behind the first', S.yama.queue.length === 2 && S.yama.queue[1].nickname === 'J2');
    socket.emit('control', { action: 'startRound' });
    await waitFor(() => S && S.round.active && S.game === 'yama', 5000, 'yama round');
    check('yama round starts (phase judging)', S.round.phase === 'judging' && S.yama.phase === 'judging');
    check('first soul steps onto the platform', S.yama.current?.nickname === 'J1' && S.yama.queue.length === 1, `cur=${S.yama.current?.nickname} q=${S.yama.queue.length}`);
    socket.emit('control', { action: 'testChat', uid: 'v1', nickname: 'V1', text: 'heaven' });
    await waitFor(() => S && S.yama?.votes?.heaven === 1, 5000, 'vote heaven=1');
    check('comment "heaven" votes Heaven', S.yama.votes.heaven === 1);
    socket.emit('control', { action: 'testChat', uid: 'v1', nickname: 'V1', text: 'heaven' });
    await sleep(300);
    check('same-user rapid vote throttled', S.yama.votes.heaven === 1, `h=${S.yama.votes.heaven}`);
    socket.emit('control', { action: 'testChat', uid: 'v2', nickname: 'V2', text: 'hell' });
    await waitFor(() => S && S.yama?.votes?.hell === 1, 5000, 'vote hell=1');
    check('comment "hell" votes Hell', S.yama.votes.hell === 1);
    socket.emit('control', { action: 'testChat', uid: 'v3', nickname: 'V3', text: 'bribe' });
    await waitFor(() => S && S.yama?.bribes === 1, 5000, 'bribe=1');
    check('comment "bribe" counts a briber', S.yama.bribes === 1);
    socket.emit('control', { action: 'testChat', uid: 'v3', nickname: 'V3', text: 'bribe' });
    await sleep(300);
    check('same-user repeat bribe ignored', S.yama.bribes === 1, `b=${S.yama.bribes}`);
    socket.emit('control', { action: 'testGift', uid: 'rose1', nickname: 'Rose1', giftName: 'Rose 🌹' });
    await waitFor(() => S && S.yama?.votes?.heaven === 0 && S.yama?.votes?.hell === 0 && S.yama?.bribes === 0, 5000, 'rose reset');
    check('Rose gift re-judges (votes + bribes reset)', S.yama.votes.heaven === 0 && S.yama.votes.hell === 0 && S.yama.bribes === 0);
    socket.emit('control', { action: 'testFollow', uid: 'f1', nickname: 'F1' });
    await waitFor(() => S && S.yama?.heavenScore === 1, 5000, 'follow vip');
    check('Follow sends that viewer straight to Heaven (VIP)', S.yama.heavenScore === 1 && S.yama.heaven.includes('F1'), `hs=${S.yama.heavenScore} heaven=${JSON.stringify(S.yama.heaven)}`);
    socket.emit('control', { action: 'testChat', uid: 'v4', nickname: 'V4', text: 'drag' });
    await waitFor(() => S && S.yama?.heavenScore === 0 && S.yama?.hellScore === 1, 5000, 'drag');
    check('comment "drag" pulls a Heaven soul down to Hell', S.yama.heavenScore === 0 && S.yama.hellScore === 1 && S.yama.hell.includes('F1'), `hs=${S.yama.heavenScore} ls=${S.yama.hellScore}`);
    // Short window for the NEXT judgement (J2 auto-advances after the reveal).
    const rYm3 = await ctl({ action: 'setYama', yama: { judgeSecs: 3 } });
    check('setYama ok (3s window for the timer verdict)', rYm3 && rYm3.ok === true && S.yama?.judgeSecs === 3, JSON.stringify(rYm3));
    const rJudge = await ctl({ action: 'judgeYama', verdict: 'heaven' });
    check('host verdict override ok', rJudge && rJudge.ok === true && rJudge.verdict === 'heaven', JSON.stringify(rJudge));
    await waitFor(() => S && S.yama?.phase === 'revealed' && S.yama?.verdict === 'heaven', 5000, 'verdict heaven');
    check('host verdict: J1 to Heaven', S.yama.verdict === 'heaven' && S.yama.heavenScore === 1 && S.yama.heaven.includes('J1'), `hs=${S.yama.heavenScore}`);
    // Auto-advance after the 4s reveal banner.
    await waitFor(() => S && S.yama?.phase === 'judging' && S.yama?.current?.nickname === 'J2', 10000, 'auto-advance J2');
    check('next queued soul auto-advances after reveal', S.yama.current?.nickname === 'J2' && S.yama.queue.length === 0);
    // Timer verdict with a bribe: hell leads on votes, one bribe placed.
    socket.emit('control', { action: 'testChat', uid: 'v5', nickname: 'V5', text: 'heaven' });
    socket.emit('control', { action: 'testChat', uid: 'v6', nickname: 'V6', text: 'hell' });
    socket.emit('control', { action: 'testChat', uid: 'v7', nickname: 'V7', text: 'hell' });
    socket.emit('control', { action: 'testChat', uid: 'v8', nickname: 'V8', text: 'bribe' });
    await waitFor(() => S && S.yama?.votes?.heaven === 1 && S.yama?.votes?.hell === 2 && S.yama?.bribes === 1, 5000, 'bribe votes');
    await waitFor(() => S && S.yama?.phase === 'revealed', 10000, 'timer verdict');
    check('bribed verdict records whether the bribe worked', typeof S.yama.bribeWorked === 'boolean', `bribeWorked=${S.yama.bribeWorked} verdict=${S.yama.verdict}`);
    check('bribe outcome is consistent (worked -> Heaven, failed -> majority Hell)', (S.yama.bribeWorked === true && S.yama.verdict === 'heaven') || (S.yama.bribeWorked === false && S.yama.verdict === 'hell'), `worked=${S.yama.bribeWorked} verdict=${S.yama.verdict}`);
    check('scores total 3 souls judged so far', S.yama.heavenScore + S.yama.hellScore === 3, `hs=${S.yama.heavenScore} ls=${S.yama.hellScore}`);
    // Stop mid-judgement returns the soul to the front of the queue.
    await waitFor(() => S && S.round.active === false, 10000, 'round ends when queue empties');
    socket.emit('control', { action: 'testChat', uid: 'j3', nickname: 'J3', text: 'join' });
    await waitFor(() => S && S.yama?.queue?.length === 1, 5000, 'queue j3');
    socket.emit('control', { action: 'startRound' });
    await waitFor(() => S && S.yama?.phase === 'judging' && S.yama?.current?.nickname === 'J3', 5000, 'j3 judging');
    socket.emit('control', { action: 'stopRound' });
    await sleep(400);
    check('stop returns the soul to the queue front', S.yama.phase === 'idle' && S.yama.current === null && S.yama.queue.length === 1 && S.yama.queue[0].nickname === 'J3', `phase=${S.yama.phase} q=${JSON.stringify(S.yama.queue)}`);
    socket.emit('control', { action: 'reset' });
    await sleep(600);
    check('reset clears yama queue + scores', S.yama.queue.length === 0 && S.yama.heavenScore === 0 && S.yama.hellScore === 0 && S.yama.phase === 'idle', `q=${S.yama.queue.length} hs=${S.yama.heavenScore}`);
    socket.emit('control', { action: 'toggleSim', on: true });
    await sleep(300);

    console.log('== PL teams + hype + announcer ==');
    const teamsRes = await get('/api/teams');
    let teamsList = [];
    try { teamsList = JSON.parse(teamsRes.body); } catch { /* ignore */ }
    check('GET /api/teams -> 20 clubs', teamsRes.status === 200 && teamsList.length === 20, `got ${teamsRes.status}/${teamsList.length}`);
    check('PL teams include Coventry + Hull + Ipswich (2026-27)', ['coventry', 'hull', 'ipswich'].every((id) => teamsList.some((t) => t.id === id)));
    check('PL teams exclude relegated West Ham / Burnley / Wolves', !['west-ham', 'burnley', 'wolves'].some((id) => teamsList.some((t) => t.id === id)));
    check('every PL team has a crest URL', teamsList.length === 20 && teamsList.every((t) => typeof t.crest === 'string' && t.crest.startsWith('https://upload.wikimedia.org/')));
    socket.emit('control', { action: 'setGame', game: 'tugofwar' });
    await waitFor(() => S && S.scene === 'game' && S.game === 'tugofwar', 5000, 'game tugofwar again');
    const tr1 = await ctl({ action: 'setTeams', teams: { t1: { preset: 'arsenal' }, t2: { preset: 'man-city', name: 'Man City Custom', logo: 'https://example.com/logo.png' } } });
    check('setTeams ok', tr1 && tr1.ok === true, JSON.stringify(tr1));
    await waitFor(() => S && S.teams?.t1?.preset === 'arsenal' && S.teams?.t2?.name === 'Man City Custom', 5000, 'teams set');
    check('team preset round-trips', S.teams.t1.preset === 'arsenal' && S.teams.t1.name === 'Arsenal');
    check('custom name overrides preset', S.teams.t2.name === 'Man City Custom', `got ${S.teams.t2.name}`);
    check('custom logo overrides crest', S.teams.t2.logo === 'https://example.com/logo.png', `got ${S.teams.t2.logo}`);
    check('team color from preset', S.teams.t1.color === '#EF0107', `got ${S.teams.t1.color}`);

    // Overlay viewport report — the overlay tells the server its real size
    // so a wrong Link-source Custom resolution is a fact on the dashboard.
    socket.emit('overlayViewport', { w: 800, h: 600 });
    await waitFor(() => S && S.overlayViewport?.w === 800 && S.overlayViewport?.h === 600, 5000, 'viewport report');
    check('overlay viewport round-trips (800x600)', S.overlayViewport?.w === 800 && S.overlayViewport?.h === 600, JSON.stringify(S.overlayViewport));
    socket.emit('overlayViewport', { w: 1080, h: 1920 });
    await waitFor(() => S && S.overlayViewport?.w === 1080 && S.overlayViewport?.h === 1920, 5000, 'viewport 1080x1920');
    check('overlay viewport updates to 1080x1920', S.overlayViewport?.w === 1080 && S.overlayViewport?.h === 1920);
    socket.emit('control', { action: 'startHype' });
    await waitFor(() => S && S.hype?.active === true, 5000, 'hype active');
    check('hype starts', S.hype.active === true && S.round.phase === 'hype');
    socket.emit('control', { action: 'testChat', uid: 'hypefan', nickname: 'HypeFan', text: '1' });
    await waitFor(() => S && S.tug.team1.some((p) => p.uid === 'hypefan'), 5000, 'hype join');
    check('fans join a side during hype', S.tug.team1.some((p) => p.uid === 'hypefan'));
    await sleep(600);
    check('no rope push during hype', S.tug.pos === 0, `pos=${S.tug.pos}`);
    socket.emit('control', { action: 'startRound' });
    await waitFor(() => S && S.round.active, 5000, 'round after hype');
    check('round starts from hype', S.round.active === true);
    check('hype cleared on round start', S.hype.active === false);
    check('hype-picked team survives round start', S.tug.team1.some((p) => p.uid === 'hypefan'));
    socket.emit('control', { action: 'setAnnouncer', enabled: true });
    await waitFor(() => S && S.announcer?.enabled === true, 5000, 'announcer on');
    check('announcer toggle stored', S.announcer.enabled === true);
    const tr2 = await ctl({ action: 'testAnnouncer' });
    check('testAnnouncer ok', tr2 && tr2.ok === true, JSON.stringify(tr2));
    socket.emit('control', { action: 'setAnnouncerVoice', voiceId: 'thiha' });
    await waitFor(() => S && S.announcer?.voiceId === 'thiha', 5000, 'voice thiha');
    check('announcer voiceId thiha stored', S.announcer.voiceId === 'thiha');
    socket.emit('control', { action: 'setAnnouncerVoice', voiceId: 'bogus' });
    await sleep(300);
    check('invalid voiceId ignored', S.announcer.voiceId === 'thiha', `got ${S.announcer.voiceId}`);
    socket.emit('control', { action: 'announcerVoice', mode: 'edge-api', voice: 'Nilar (Edge API)' });
    await waitFor(() => S && S.announcer?.voice?.mode === 'edge-api', 5000, 'voice report');
    check('overlay voice-mode report stored', S.announcer.voice.mode === 'edge-api' && S.announcer.voice.voice === 'Nilar (Edge API)');
    socket.emit('control', { action: 'announcerVoice', mode: 'bogus', voice: 'x' });
    await sleep(300);
    check('invalid voice mode ignored', S.announcer.voice.mode === 'edge-api', `got ${S.announcer.voice.mode}`);
    socket.emit('control', { action: 'setAnnouncerVoice', voiceId: 'nilar' });
    await waitFor(() => S && S.announcer?.voiceId === 'nilar', 5000, 'voice nilar');
    socket.emit('control', { action: 'stopRound' });
    await sleep(300);

    console.log('== UNO: room + invite-join + play (socket round-trip) ==');
    socket.emit('control', { action: 'setGame', game: 'uno' });
    await waitFor(() => S && S.scene === 'game' && S.game === 'uno', 5000, 'game uno');
    check('UNO game selected', S.game === 'uno');
    check('UNO starts with no room', S.uno === null, `got ${JSON.stringify(S.uno)}`);
    const rRoom = await ctl({ action: 'createUnoRoom' });
    check('createUnoRoom ok + 4-letter code', rRoom && rRoom.ok === true && /^[A-Z]{4}$/.test(rRoom.code || ''), JSON.stringify(rRoom));
    const unoCode = rRoom.code;
    await waitFor(() => S && S.uno && S.uno.code === unoCode, 5000, 'uno room in state');
    check('UNO room in public state (no hands)', S.uno.code === unoCode && !JSON.stringify(S.uno).includes('"hand"'), `uno=${JSON.stringify(S.uno)}`);
    const p1 = io(BASE, { transports: ['websocket'] });
    const p2 = io(BASE, { transports: ['websocket'] });
    let U1 = null, U2 = null, E1 = null;
    p1.on('unoState', (s) => { U1 = s; });
    p2.on('unoState', (s) => { U2 = s; });
    p1.on('unoError', (e) => { E1 = e; });
    p2.on('unoError', (e) => { E1 = e; });
    p1.emit('unoJoin', { room: unoCode, name: 'Rainbow' });
    p2.emit('unoJoin', { room: 'WRNG', name: 'Wrong' });
    await waitFor(() => E1, 5000, 'wrong code rejected');
    check('wrong room code rejected', E1 && /မတွေ့/.test(E1.error || ''), JSON.stringify(E1));
    await waitFor(() => U1 && U1.players.length === 1, 5000, 'p1 joined');
    check('player 1 joins via invite code', U1.players.length === 1 && U1.you.name === 'Rainbow');
    check('lobby: hands empty before start', U1.you.hand.length === 0 && U1.phase === 'lobby');
    p2.emit('unoJoin', { room: unoCode, name: 'Friend' });
    await waitFor(() => U1 && U1.players.length === 2 && U2 && U2.players.length === 2, 5000, 'both joined');
    check('player 2 joins via invite code', U1.players.length === 2 && U2.you.name === 'Friend');
    const rBot = await ctl({ action: 'addUnoBot' });
    check('addUnoBot ok', rBot && rBot.ok === true, JSON.stringify(rBot));
    await waitFor(() => S && S.uno && S.uno.players.length === 3, 5000, 'bot added');
    check('bot fills third seat', S.uno.players.length === 3 && S.uno.players[2].isBot === true, JSON.stringify(S.uno.players));
    const rStart = await ctl({ action: 'startUno' });
    check('startUno ok', rStart && rStart.ok === true, JSON.stringify(rStart));
    await waitFor(() => U1 && U1.phase === 'playing' && U1.you.hand.length === 7, 5000, 'dealt');
    check('UNO deals 7 cards each', U1.you.hand.length === 7 && U2.you.hand.length === 7);
    check('first discard is a number card', U1.topCard && U1.topCard.kind === 'number', JSON.stringify(U1.topCard));
    check('private hands differ per player', JSON.stringify(U1.you.hand) !== JSON.stringify(U2.you.hand));
    const legal = U1.you.hand.find((c) => U.isLegal(c, U1.topCard, U1.currentColor));
    check('player 1 has a legal card', !!legal, `hand=${JSON.stringify(U1.you.hand.map((c) => U.cardLabel(c)))} top=${U.cardLabel(U1.topCard)}`);
    if (legal) {
      const isWild = legal.kind === 'wild' || legal.kind === 'wild4';
      p1.emit('unoPlay', { cardId: legal.id, color: isWild ? 'green' : undefined });
      await waitFor(() => U1 && U1.you.hand.length === 6, 5000, 'p1 hand 6');
      check('legal play: hand shrinks to 6', U1.you.hand.length === 6);
      check('legal play: card lands on discard', U1.topCard && U1.topCard.id === legal.id, `top=${JSON.stringify(U1.topCard)}`);
    }
    E1 = null;
    p1.emit('unoPlay', { cardId: 99999 });
    await waitFor(() => E1, 5000, 'bad play error');
    check('bad play rejected with an error', E1 && typeof E1.error === 'string' && E1.error.length > 0, JSON.stringify(E1));
    socket.emit('control', { action: 'endUno' });
    await waitFor(() => S && S.uno === null, 5000, 'uno ended');
    check('endUno clears the room', S.uno === null);
    p1.disconnect(); p2.disconnect();

    console.log('== protest scene: marchers join automatically ==');
    socket.emit('control', { action: 'toggleSim', on: false });
    await sleep(300);
    socket.emit('control', { action: 'setGame', game: 'protest' });
    await waitFor(() => S && S.scene === 'protest', 5000, 'scene protest');
    check('protest scene selected', S.scene === 'protest');
    const audBefore = S.audience.total;
    socket.emit('control', { action: 'testChat', uid: 'march1', nickname: 'March1', text: 'ဆန္ဒပြမယ် ✊' });
    await waitFor(() => S && S.audience.total === audBefore + 1, 5000, 'marcher 1');
    check('viewer who chats in protest scene becomes a marcher', S.audience.list.some((a) => a.nickname === 'March1'), `total=${S.audience.total}`);
    socket.emit('control', { action: 'testChat', uid: 'march2', nickname: 'March2', text: 'ငြိမ်းချမ်းပါစေ' });
    await waitFor(() => S && S.audience.total === audBefore + 2, 5000, 'marcher 2');
    check('second marcher joins the march', S.audience.list.some((a) => a.nickname === 'March2'));
    socket.emit('control', { action: 'toggleSim', on: true });
    await sleep(300);

    console.log('== music config ==');
    socket.emit('control', { action: 'setMusic', enabled: true, loop: 'dance', customUrl: '' });
    await waitFor(() => S && S.music.enabled === true && S.music.loop === 'dance', 5000, 'music on');
    check('music enables + dance loop', S.music.enabled === true && S.music.loop === 'dance');
    socket.emit('control', { action: 'setMusic', enabled: false });
    await waitFor(() => S && S.music.enabled === false, 5000, 'music off');
    check('music disables (default off respected)', S.music.enabled === false);
    socket.emit('control', { action: 'setMusic', loop: 'custom', customUrl: 'https://example.com/track.mp3' });
    await waitFor(() => S && S.music.loop === 'custom', 5000, 'music custom');
    check('custom music URL stored', S.music.customUrl === 'https://example.com/track.mp3');
    socket.emit('control', { action: 'setMusic', enabled: true, volume: 70, source: 'playlist', tracks: ['https://example.com/song1.mp3', 'https://example.com/song2.mp3', '', '', ''], playlistLoop: false });
    await waitFor(() => S && S.music.source === 'playlist' && S.music.volume === 70, 5000, 'music playlist');
    check('playlist source + volume + tracks stored', S.music.source === 'playlist' && S.music.volume === 70 && S.music.tracks[0] === 'https://example.com/song1.mp3' && S.music.tracks[1] === 'https://example.com/song2.mp3' && S.music.playlistLoop === false, JSON.stringify(S.music));
    socket.emit('control', { action: 'setMusic', volume: 150 });
    await waitFor(() => S && S.music.volume === 100, 5000, 'volume clamp high');
    check('volume clamps to 100', S.music.volume === 100);
    socket.emit('control', { action: 'setMusic', volume: -5 });
    await waitFor(() => S && S.music.volume === 0, 5000, 'volume clamp low');
    check('volume clamps to 0', S.music.volume === 0);
    socket.emit('control', { action: 'setMusic', enabled: false, source: 'loop', volume: 50 });
    await waitFor(() => S && S.music.enabled === false && S.music.source === 'loop', 5000, 'music off again');

    console.log('== ratio selector ==');
    socket.emit('control', { action: 'setRatio', ratio: '16:9' });
    await waitFor(() => S && S.ratio === '16:9', 5000, 'ratio 16:9');
    check('ratio switches to 16:9', S.ratio === '16:9');
    socket.emit('control', { action: 'setRatio', ratio: '4:3' });
    await sleep(400);
    check('invalid ratio ignored', S.ratio === '16:9');
    socket.emit('control', { action: 'setRatio', ratio: '9:16' });
    await waitFor(() => S && S.ratio === '9:16', 5000, 'ratio 9:16');
    check('ratio switches back to 9:16', S.ratio === '9:16');

    console.log('== squid game (red light) ==');
    // Deterministic checks with SIM off — bots would join the field and
    // break the exact player/vote counts below.
    socket.emit('control', { action: 'toggleSim', on: false });
    await sleep(300);
    socket.emit('control', { action: 'setGame', game: 'squid' });
    await waitFor(() => S && S.game === 'squid', 5000, 'game squid');
    socket.emit('control', { action: 'testChat', uid: 'sq1', nickname: 'March1', text: 'join' });
    await waitFor(() => S && S.squid.players.length === 1, 5000, 'squid join');
    check('squid join registers a player', S.squid.players.length === 1 && S.squid.players[0].nickname === 'March1');
    socket.emit('control', { action: 'startRound' });
    await waitFor(() => S && S.round.active && S.squid.phase === 'playing', 5000, 'squid start');
    check('squid round starts green', S.squid.light === 'green' && S.squid.phase === 'playing');
    socket.emit('control', { action: 'testChat', uid: 'sq1', nickname: 'March1', text: '1' });
    await waitFor(() => S && S.squid.players[0].pos >= 1, 5000, 'squid step');
    check('comment 1 steps forward on green', S.squid.players[0].pos >= 1);
    // The light flips on its own timer (green 5s, then red 3.5s).
    await waitFor(() => S && S.squid.light === 'red', 8000, 'light flips red');
    check('light flips to red on its own', S.squid.light === 'red');
    socket.emit('control', { action: 'testChat', uid: 'sq1', nickname: 'March1', text: '1' });
    await sleep(600);
    check('moving on red eliminates the player', S.squid.players[0].out === true);
    socket.emit('control', { action: 'stopRound' });
    await waitFor(() => S && !S.round.active, 5000, 'squid stop');

    console.log('== squid game (glass bridge) ==');
    socket.emit('control', { action: 'setSquidMode', mode: 'glass' });
    await waitFor(() => S && S.squid.mode === 'glass', 5000, 'mode glass');
    check('mode switches to glass', S.squid.mode === 'glass');
    socket.emit('control', { action: 'startRound' });
    await waitFor(() => S && S.round.active && S.squid.phase === 'playing', 5000, 'glass start');
    // The safe side of panel 0 is server-only; two fresh players pick
    // opposite sides — exactly one is right, so one advances, one falls.
    socket.emit('control', { action: 'testChat', uid: 'sq2', nickname: 'March2', text: 'join' });
    socket.emit('control', { action: 'testChat', uid: 'sq3', nickname: 'March3', text: 'join' });
    await waitFor(() => S && S.squid.players.length === 3, 5000, 'glass joins');
    socket.emit('control', { action: 'testChat', uid: 'sq2', nickname: 'March2', text: 'L' });
    await sleep(400);
    socket.emit('control', { action: 'testChat', uid: 'sq3', nickname: 'March3', text: 'R' });
    // Wait until BOTH picks resolved (one advances, one falls) — waiting
    // for either one alone races the second pick.
    await waitFor(() => S && (S.squid.players[1].pos >= 1 || S.squid.players[1].out) && (S.squid.players[2].pos >= 1 || S.squid.players[2].out), 5000, 'glass picks');
    const advanced = S.squid.players.filter((p) => p.pos === 1).length;
    const fallen = S.squid.players.filter((p) => p.out).length;
    check('glass bridge: one side advances, the other falls', advanced === 1 && fallen === 1, `advanced=${advanced} fallen=${fallen}`);
    check('revealed panel does not leak the full bridge', S.squid.revealed.length === 1 && !('glass' in S.squid), JSON.stringify(S.squid.revealed));
    socket.emit('control', { action: 'stopRound' });
    await waitFor(() => S && !S.round.active, 5000, 'glass stop');

    console.log('== interactive game list ==');
    socket.emit('control', { action: 'setGame', game: 'gamelist' });
    await waitFor(() => S && S.scene === 'gamelist', 5000, 'scene gamelist');
    check('gamelist scene opens with zero votes', S.scene === 'gamelist' && Object.values(S.gamelist.votes).every((v) => v === 0));
    socket.emit('control', { action: 'testChat', uid: 'gl1', nickname: 'Voter1', text: '14' });
    await waitFor(() => S && S.gamelist.votes.squid >= 1, 5000, 'vote squid');
    check('comment 14 votes for Squid Game', S.gamelist.votes.squid === 1);
    socket.emit('control', { action: 'testChat', uid: 'gl1', nickname: 'Voter1', text: '14' });
    await sleep(400);
    check('menu vote throttled (1.5s)', S.gamelist.votes.squid === 1);
    socket.emit('control', { action: 'testChat', uid: 'gl2', nickname: 'Voter2', text: '၃' });
    await waitFor(() => S && S.gamelist.votes.tugofwar >= 1, 5000, 'vote tug');
    check('Burmese digit ၃ votes for ကြိုးဆွဲ', S.gamelist.votes.tugofwar === 1);
    socket.emit('control', { action: 'testChat', uid: 'gl3', nickname: 'Voter3', text: '၂၆' });
    await waitFor(() => S && S.gamelist.votes.boss >= 1, 5000, 'vote boss');
    check('Burmese digit ၂၆ votes for Boss Battle (#26)', S.gamelist.votes.boss === 1);
    socket.emit('control', { action: 'setGame', game: 'gamelist' });
    await sleep(600);
    check('reopening the menu resets votes', Object.values(S.gamelist.votes).every((v) => v === 0));

    console.log('== festival market ==');
    socket.emit('control', { action: 'setGame', game: 'festival' });
    await waitFor(() => S && S.scene === 'festival', 5000, 'scene festival');
    check('festival scene opens', S.scene === 'festival');
    socket.emit('control', { action: 'testChat', uid: 'fb1', nickname: 'Buyer1', text: '1' });
    await waitFor(() => S && S.festival?.bought?.length === 1, 5000, 'free buy');
    check('comment 1 buys a free snack', S.festival.bought[0].nickname === 'Buyer1' && S.festival.bought[0].paid === false);
    socket.emit('control', { action: 'testChat', uid: 'fb2', nickname: 'Buyer2', text: '5' });
    await sleep(400);
    check('coin snack without coins is refused', S.festival.bought.length === 1 && (S.festival.coins.fb2 || 0) === 0);
    socket.emit('control', { action: 'testGift', uid: 'fb2', nickname: 'Buyer2', giftName: 'Rose 🌹' });
    await waitFor(() => S && (S.festival.coins.fb2 || 0) === 5, 5000, 'gift coins');
    check('gift earns 5 festival coins', S.festival.coins.fb2 === 5);
    socket.emit('control', { action: 'testChat', uid: 'fb2', nickname: 'Buyer2', text: '5' });
    await waitFor(() => S && S.festival?.bought?.length === 2, 5000, 'coin buy');
    check('coin snack buys after earning coins (paid, coins spent)', S.festival.bought[0].paid === true && S.festival.bought[0].nickname === 'Buyer2' && (S.festival.coins.fb2 || 0) === 0);
    socket.emit('control', { action: 'testChat', uid: 'fb2', nickname: 'Buyer2', text: '၆' });
    await sleep(400);
    check('Burmese digit ၆ also refused without coins', S.festival.bought.length === 2);
    // Engagement badges — comment / like / share / gift counted per player.
    socket.emit('control', { action: 'testLike', uid: 'fb1', nickname: 'Buyer1', count: 3 });
    socket.emit('control', { action: 'testShare', uid: 'fb1', nickname: 'Buyer1' });
    await sleep(500);
    const fb1 = (S.audience?.list || []).find((a) => a.uid === 'fb1');
    const fb2 = (S.audience?.list || []).find((a) => a.uid === 'fb2');
    check('engagement badges track comment/like/share/gift per player', fb1 && fb1.eng.chat >= 1 && fb1.eng.like === 3 && fb1.eng.share === 1 && fb1.eng.gift === 0 && fb2 && fb2.eng.gift === 1, `fb1=${JSON.stringify(fb1?.eng)} fb2=${JSON.stringify(fb2?.eng)}`);

    console.log('== interactive temple (hall) ==');
    // Reset first: SIM bots prayed in the hall during the early sections
    // (SIM on, default scene hall), so the merit board / lanterns /
    // fortunes already hold bot entries — reset for exact counts.
    socket.emit('control', { action: 'reset' });
    await sleep(600);
    check('reset clears temple + printer for a clean start', S.temple.merit.length === 0 && S.temple.lanterns.length === 0 && S.temple.fortunes.length === 0 && S.printer.papers.length === 0);
    socket.emit('control', { action: 'setGame', game: 'hall' });
    await waitFor(() => S && S.scene === 'hall', 5000, 'scene hall');
    check('temple scene is the hall (default lobby)', S.scene === 'hall');
    check('temple state present (merit ranking + lanterns + fortunes)', Array.isArray(S.temple?.merit) && Array.isArray(S.temple?.lanterns) && Array.isArray(S.temple?.fortunes));
    // Like = wooden fish +1 merit (one per like event, not per count).
    socket.emit('control', { action: 'testLike', uid: 'tp1', nickname: 'Liker1', count: 5 });
    await waitFor(() => S && (S.temple.merit.find((m) => m.uid === 'tp1')?.points || 0) === 1, 5000, 'like merit');
    check('like earns +1 merit (wooden fish)', S.temple.merit.find((m) => m.uid === 'tp1')?.points === 1);
    // Follow + share = big bell +10 merit each.
    const folBefore = S.stats.follows ?? 0;
    socket.emit('control', { action: 'testFollow', uid: 'tp2', nickname: 'Follower1' });
    await waitFor(() => S && (S.temple.merit.find((m) => m.uid === 'tp2')?.points || 0) === 10, 5000, 'follow merit');
    check('follow earns +10 merit (big bell)', S.temple.merit.find((m) => m.uid === 'tp2')?.points === 10);
    await waitFor(() => S && (S.stats.follows ?? 0) >= folBefore + 1, 5000, 'follows +1');
    check('dashboard Follow tile: follow increments stats.follows', (S.stats.follows ?? 0) >= folBefore + 1);
    socket.emit('control', { action: 'testShare', uid: 'tp3', nickname: 'Sharer1' });
    await waitFor(() => S && (S.temple.merit.find((m) => m.uid === 'tp3')?.points || 0) === 10, 5000, 'share merit');
    check('share earns +10 merit (big bell)', S.temple.merit.find((m) => m.uid === 'tp3')?.points === 10);
    // Prayer lantern: "ဆုတောင်း <wish>" floats a lantern with the wish.
    socket.emit('control', { action: 'testChat', uid: 'tp4', nickname: 'Prayer1', text: 'ဆုတောင်း မိသားစု ကျန်းမာပါစေ' });
    await waitFor(() => S && S.temple.lanterns.length === 1, 5000, 'lantern');
    check('comment ဆုတောင်း floats a prayer lantern with the wish', S.temple.lanterns[0].nickname === 'Prayer1' && S.temple.lanterns[0].wish === 'မိသားစု ကျန်းမာပါစေ');
    socket.emit('control', { action: 'testChat', uid: 'tp4', nickname: 'Prayer1', text: 'ဆုတောင်း အောင်မြင်ပါစေ' });
    await sleep(400);
    check('lantern throttled (5s per viewer)', S.temple.lanterns.length === 1);
    // Fortune stick: "ဗေဒင်" draws a fortune from the 5 known results.
    socket.emit('control', { action: 'testChat', uid: 'tp5', nickname: 'Fortune1', text: 'ဗေဒင်' });
    await waitFor(() => S && S.temple.fortunes.length === 1, 5000, 'fortune');
    check('comment ဗေဒင် draws a fortune stick', S.temple.fortunes[0].nickname === 'Fortune1' && ['ကံကောင်းတယ် 🍀', 'စိတ်ချမ်းသာမယ် 🌸', 'သတိထားပါ ⚠️', 'အောင်မြင်မယ် 🏆', 'ချစ်ခင်သူတွေ ဝန်းရံမယ် 💛'].includes(S.temple.fortunes[0].result));
    // Gift tiers: lotus (<5 coins), lamp (5-99), dragon (>=100) + merit +5.
    const diaBefore = S.stats.diamonds ?? 0;
    lastFx = null;
    socket.emit('control', { action: 'testGift', uid: 'tp6', nickname: 'Gifter1', giftName: 'Rose 🌹', diamondCount: 1 });
    await waitFor(() => lastFx && lastFx.type === 'templeLotus', 5000, 'lotus fx');
    check('small gift (1 coin) = lotus offering + merit +5', lastFx.type === 'templeLotus' && S.temple.merit.find((m) => m.uid === 'tp6')?.points === 5);
    lastFx = null;
    socket.emit('control', { action: 'testGift', uid: 'tp7', nickname: 'Gifter2', giftName: 'Rose 🌹', diamondCount: 50 });
    await waitFor(() => lastFx && lastFx.type === 'templeLamp', 5000, 'lamp fx');
    check('medium gift (50 coins) = lamp offering', lastFx.type === 'templeLamp');
    lastFx = null;
    socket.emit('control', { action: 'testGift', uid: 'tp8', nickname: 'Gifter3', giftName: 'Rose 🌹', diamondCount: 150 });
    await waitFor(() => lastFx && lastFx.type === 'templeDragon', 5000, 'dragon fx');
    check('large gift (150 coins) = golden-dragon ceremony', lastFx.type === 'templeDragon');
    await waitFor(() => S && (S.stats.diamonds ?? 0) >= diaBefore + 201, 5000, 'diamonds +201');
    check('dashboard Diamonds tile: gift diamonds accumulate (1+50+150)', (S.stats.diamonds ?? 0) >= diaBefore + 201);

    console.log('== virtual printer ==');
    socket.emit('control', { action: 'setGame', game: 'printer' });
    await waitFor(() => S && S.scene === 'printer', 5000, 'scene printer');
    check('printer scene opens', S.scene === 'printer');
    socket.emit('control', { action: 'testChat', uid: 'pp1', nickname: 'Printer1', text: 'print မင်္ဂလာပါ!' });
    await waitFor(() => S && S.printer.papers.length === 1, 5000, 'paper 1');
    check('comment "print <text>" prints a paper', S.printer.papers[0].nickname === 'Printer1' && S.printer.papers[0].text === 'မင်္ဂလာပါ!' && S.printer.papers[0].gold === false);
    socket.emit('control', { action: 'testChat', uid: 'pp1', nickname: 'Printer1', text: 'print ထပ်မံ' });
    await sleep(400);
    check('print throttled (1.5s per viewer)', S.printer.papers.length === 1);
    socket.emit('control', { action: 'testChat', uid: 'pp2', nickname: 'Printer2', text: 'print ချစ်တယ် ❤️' });
    await waitFor(() => S && S.printer.papers.length === 2, 5000, 'paper 2');
    check('second viewer prints a second paper (newest first)', S.printer.papers[0].nickname === 'Printer2' && S.printer.papers[0].text === 'ချစ်တယ် ❤️');
    socket.emit('control', { action: 'testGift', uid: 'pp3', nickname: 'Printer3', giftName: 'Rose 🌹' });
    await waitFor(() => S && S.printer.papers.length === 3, 5000, 'gold paper');
    check('gift prints a golden paper', S.printer.papers[0].gold === true && S.printer.papers[0].nickname === 'Printer3' && S.printer.papers[0].text.includes('Rose'));

    console.log('== musical chairs ==');
    socket.emit('control', { action: 'setGame', game: 'chairs' });
    await waitFor(() => S && S.game === 'chairs', 5000, 'game chairs');
    socket.emit('control', { action: 'testChat', uid: 'ch1', nickname: 'Chair1', text: 'join' });
    socket.emit('control', { action: 'testChat', uid: 'ch2', nickname: 'Chair2', text: 'join' });
    await waitFor(() => S && S.chairs.players.length === 2, 5000, 'chairs joins');
    check('chairs joins register 2 players', S.chairs.players.length === 2 && S.chairs.players[0].nickname === 'Chair1');
    socket.emit('control', { action: 'startRound' });
    await waitFor(() => S && S.round.active && S.chairs.phase === 'music', 5000, 'chairs start');
    check('chairs round starts with 1 chair for 2 players', S.chairs.chairs === 1);
    // Music plays a random 8-14s, then the 5s sit window opens on its own.
    await waitFor(() => S && S.chairs.phase === 'sit', 16000, 'music stops, sit window opens');
    check('music stops on its own and the sit window opens', S.chairs.phase === 'sit');
    socket.emit('control', { action: 'testChat', uid: 'ch1', nickname: 'Chair1', text: 'sit' });
    await waitFor(() => S && S.chairs.players[0].seated === true, 5000, 'first sitter sits');
    check('first "sit" claims the only chair', S.chairs.players[0].seated === true && S.chairs.players[0].sat === 1);
    socket.emit('control', { action: 'testChat', uid: 'ch2', nickname: 'Chair2', text: 'ထိုင်' });
    await sleep(400);
    check('second sitter finds no chair left', S.chairs.players[1].seated === false);
    await waitFor(() => S && S.chairs.phase === 'finished', 8000, 'chairs resolves');
    check('player left standing is out and the sitter wins', S.chairs.players[1].out === true && S.chairs.winner === 'ch1');
    socket.emit('control', { action: 'stopRound' });
    await waitFor(() => S && !S.round.active, 5000, 'chairs stop');

    console.log('== slap arena ==');
    socket.emit('control', { action: 'setGame', game: 'slap' });
    await waitFor(() => S && S.game === 'slap', 5000, 'game slap');
    socket.emit('control', { action: 'testChat', uid: 'sl1', nickname: 'Champ1', text: 'join' });
    socket.emit('control', { action: 'testChat', uid: 'sl2', nickname: 'Chall1', text: 'join' });
    socket.emit('control', { action: 'testChat', uid: 'sl3', nickname: 'Queue1', text: 'join' });
    await waitFor(() => S && S.slap.champion && S.slap.challenger && S.slap.queue.length === 1, 5000, 'slap joins');
    check('slap joins: champion + challenger + queue', S.slap.champion.nickname === 'Champ1' && S.slap.challenger.nickname === 'Chall1' && S.slap.queue[0].nickname === 'Queue1');
    socket.emit('control', { action: 'startRound' });
    await waitFor(() => S && S.round.active && S.slap.phase === 'fighting', 5000, 'slap start');
    check('slap fight starts at 100/100 HP', S.slap.hp.champ === 100 && S.slap.hp.chall === 100);
    socket.emit('control', { action: 'testChat', uid: 'sl3', nickname: 'Queue1', text: '1' });
    await waitFor(() => S && S.slap.hp.chall === 95, 5000, 'comment 1 hits challenger');
    check('comment 1 slaps the challenger (-5)', S.slap.hp.chall === 95 && S.slap.hp.champ === 100);
    socket.emit('control', { action: 'testChat', uid: 'sl3', nickname: 'Queue1', text: '2' });
    await sleep(400);
    check('comment slap throttled (1.5s)', S.slap.hp.champ === 100);
    await sleep(1700);
    socket.emit('control', { action: 'testChat', uid: 'sl3', nickname: 'Queue1', text: '2' });
    await waitFor(() => S && S.slap.hp.champ === 95, 5000, 'comment 2 hits champion');
    check('comment 2 slaps the champion after the throttle (-5)', S.slap.hp.champ === 95);
    socket.emit('control', { action: 'testGift', uid: 'sl3', nickname: 'Queue1', giftName: 'Rose 🌹' });
    await waitFor(() => S && S.slap.hp.champ === 85, 5000, 'gift hits champion');
    check('gift hits the other side (-10) and heals your side (+5, capped)', S.slap.hp.champ === 85 && S.slap.hp.chall === 100);
    // KO: a fresh viewer backs the champion, then a big like finishes it.
    socket.emit('control', { action: 'testChat', uid: 'sl4', nickname: 'Fan1', text: '1' });
    await waitFor(() => S && S.slap.hp.chall === 95, 5000, 'fan slaps challenger');
    socket.emit('control', { action: 'testLike', uid: 'sl4', nickname: 'Fan1', count: 95 });
    await waitFor(() => S && S.slap.phase === 'finished', 5000, 'slap KO');
    check('KO: champion wins, streak 1, next in queue steps up', S.slap.winner?.nickname === 'Champ1' && S.slap.champion.streak === 1 && S.slap.challenger?.nickname === 'Queue1');
    socket.emit('control', { action: 'stopRound' });
    await waitFor(() => S && !S.round.active, 5000, 'slap stop');

    console.log('== dance floor ==');
    socket.emit('control', { action: 'setGame', game: 'dance' });
    await waitFor(() => S && S.game === 'dance', 5000, 'game dance');
    socket.emit('control', { action: 'testChat', uid: 'da1', nickname: 'Dancer1', text: 'ကဲမယ်!' });
    socket.emit('control', { action: 'testChat', uid: 'da2', nickname: 'Dancer2', text: 'ကဲမယ်!' });
    await waitFor(() => S && S.dance.dancers.length === 2, 5000, 'dance joins');
    check('dance joins register 2 dancers', S.dance.dancers.length === 2 && S.dance.dancers[0].nickname === 'Dancer1');
    socket.emit('control', { action: 'startRound' });
    await waitFor(() => S && S.round.active && S.dance.phase === 'party', 5000, 'dance start');
    check('dance party starts at hype 0', S.dance.hype === 0);
    socket.emit('control', { action: 'testChat', uid: 'da1', nickname: 'Dancer1', text: 'ကဲမယ်!' });
    await waitFor(() => S && S.dance.hype >= 1, 5000, 'chat hypes');
    check('chat adds +1 hype', S.dance.hype === 1);
    socket.emit('control', { action: 'testGift', uid: 'da1', nickname: 'Dancer1', giftName: 'Rose 🌹' });
    await waitFor(() => S && S.dance.spotlightUid === 'da1', 5000, 'gift spotlights');
    check('gift spotlights the sender + grows them', S.dance.spotlightUid === 'da1' && S.dance.dancers[0].size === 2);
    socket.emit('control', { action: 'testLike', uid: 'da2', nickname: 'Dancer2', count: 100 });
    await waitFor(() => S && S.dance.drop === true, 5000, 'hype 100 drops the beat');
    check('hype 100 triggers DROP and resets hype', S.dance.drop === true && S.dance.hype === 0);
    socket.emit('control', { action: 'stopRound' });
    await waitFor(() => S && !S.round.active, 5000, 'dance stop');

    console.log('== marble race ==');
    socket.emit('control', { action: 'setGame', game: 'marble' });
    await waitFor(() => S && S.game === 'marble', 5000, 'game marble');
    socket.emit('control', { action: 'testChat', uid: 'ma1', nickname: 'Marble1', text: 'join' });
    socket.emit('control', { action: 'testChat', uid: 'ma2', nickname: 'Marble2', text: 'join' });
    await waitFor(() => S && S.marble.racers.length === 2, 5000, 'marble joins');
    check('marble joins register 2 racers', S.marble.racers.length === 2 && S.marble.racers[0].nickname === 'Marble1');
    socket.emit('control', { action: 'startRound' });
    await waitFor(() => S && S.round.active && S.marble.phase === 'racing', 5000, 'marble start');
    check('marble race starts at pos 0', S.marble.racers.every((r) => r.pos === 0));
    socket.emit('control', { action: 'testGift', uid: 'ma1', nickname: 'Marble1', giftName: 'Rose 🌹' });
    await waitFor(() => S && S.marble.racers[0].boost >= 2, 5000, 'gift boosts');
    check('gift boosts your marble (+3 ticks)', S.marble.racers[0].boost >= 2);
    // Banana: wait until the leader is far enough ahead that the -5 skid
    // cannot clamp at 0, then assert the fx names the leader AND the
    // leader's pos dropped (<= pos-2 tolerates one tick landing between
    // the banana and the read; the fx itself is tick-independent).
    await waitFor(() => S && S.marble.racers.some((r) => r.pos >= 10), 8000, 'leader reaches pos 10');
    const leaderBefore = S.marble.racers.reduce((a, b) => (b.pos > a.pos ? b : a));
    const leaderPosBefore = leaderBefore.pos;
    lastFx = null;
    socket.emit('control', { action: 'testChat', uid: 'ma2', nickname: 'Marble2', text: 'banana' });
    await waitFor(() => lastFx && lastFx.type === 'marbleBanana' && lastFx.uid === leaderBefore.uid, 3000, 'banana fx names the leader');
    await waitFor(() => S && S.marble.racers.find((r) => r.uid === leaderBefore.uid).pos <= leaderPosBefore - 2, 3000, 'leader pos drops after banana');
    check('banana skids the leader back 5', S.marble.racers.find((r) => r.uid === leaderBefore.uid).pos <= leaderPosBefore - 2,
      `leader pos ${S.marble.racers.find((r) => r.uid === leaderBefore.uid).pos} vs ${leaderPosBefore} before`);
    await waitFor(() => S && S.marble.phase === 'finished', 95000, 'marble finishes');
    check('marble race finishes with a winner', S.marble.winner !== null && (S.marble.winner === 'ma1' || S.marble.winner === 'ma2'));
    socket.emit('control', { action: 'stopRound' });
    await waitFor(() => S && !S.round.active, 5000, 'marble stop');

    console.log('== evo monster ==');
    socket.emit('control', { action: 'setGame', game: 'evo' });
    await waitFor(() => S && S.game === 'evo', 5000, 'game evo');
    socket.emit('control', { action: 'testChat', uid: 'ev1', nickname: 'Evo1', text: 'မင်္ဂလာပါ' });
    socket.emit('control', { action: 'testChat', uid: 'ev2', nickname: 'Evo2', text: 'မင်္ဂလာပါ' });
    await waitFor(() => S && S.evo.monsters.length === 2, 5000, 'evo joins');
    check('evo joins register 2 monsters as Slime', S.evo.monsters.length === 2 && S.evo.monsters.every((m) => m.stage === 0 && m.xp === 1));
    socket.emit('control', { action: 'startRound' });
    await waitFor(() => S && S.round.active && S.evo.phase === 'arena', 5000, 'evo start');
    socket.emit('control', { action: 'testGift', uid: 'ev1', nickname: 'Evo1', giftName: 'Rose 🌹' });
    await waitFor(() => S && S.evo.monsters[0].xp === 6, 5000, 'gift gives +5 XP');
    check('gift gives +5 XP', S.evo.monsters[0].xp === 6);
    socket.emit('control', { action: 'testLike', uid: 'ev1', nickname: 'Evo1', count: 10 });
    await waitFor(() => S && S.evo.monsters[0].stage === 1, 5000, 'XP 10 evolves');
    check('16 XP evolves Slime to Goblin', S.evo.monsters[0].xp === 16 && S.evo.monsters[0].stage === 1);
    socket.emit('control', { action: 'testLike', uid: 'ev1', nickname: 'Evo1', count: 20 });
    await waitFor(() => S && S.evo.monsters[0].stage === 2, 5000, 'XP 30 evolves again');
    check('36 XP evolves Goblin to Orc', S.evo.monsters[0].xp === 36 && S.evo.monsters[0].stage === 2);
    socket.emit('control', { action: 'stopRound' });
    await waitFor(() => S && !S.round.active, 5000, 'evo stop');

    console.log('== stick fighters ==');
    socket.emit('control', { action: 'setGame', game: 'stick' });
    await waitFor(() => S && S.game === 'stick', 5000, 'game stick');
    socket.emit('control', { action: 'testChat', uid: 'st1', nickname: 'StickChamp', text: 'join' });
    socket.emit('control', { action: 'testChat', uid: 'st2', nickname: 'StickChall', text: 'join' });
    socket.emit('control', { action: 'testChat', uid: 'st3', nickname: 'StickQueue', text: 'join' });
    await waitFor(() => S && S.stick.champion && S.stick.challenger && S.stick.queue.length === 1, 5000, 'stick joins');
    check('stick joins: champion + challenger + queue', S.stick.champion.nickname === 'StickChamp' && S.stick.challenger.nickname === 'StickChall' && S.stick.queue[0].nickname === 'StickQueue');
    socket.emit('control', { action: 'startRound' });
    await waitFor(() => S && S.round.active && S.stick.phase === 'fighting', 5000, 'stick start');
    check('stick fight starts at 100/100 HP', S.stick.champion.hp === 100 && S.stick.challenger.hp === 100);
    await waitFor(() => S && S.stick.champion.hp < 100 && S.stick.challenger.hp < 100, 5000, 'auto-battle trades blows');
    check('auto-battle damages both fighters', S.stick.champion.hp < 100 && S.stick.challenger.hp < 100);
    socket.emit('control', { action: 'testGift', uid: 'st1', nickname: 'StickChamp', giftName: 'Rose 🌹' });
    await waitFor(() => S && S.stick.champion.banked === 10, 5000, 'gift banks HP');
    check('gift banks +10 HP (still fists under 50)', S.stick.champion.banked === 10 && S.stick.champion.cls === 0);
    await waitFor(() => S && S.stick.phase === 'finished', 40000, 'stick KO');
    check('stick fight ends (KO or time)', S.stick.phase === 'finished');
    socket.emit('control', { action: 'stopRound' });
    await waitFor(() => S && !S.round.active, 5000, 'stick stop');

    console.log('== battle arena ==');
    socket.emit('control', { action: 'setGame', game: 'battle' });
    await waitFor(() => S && S.game === 'battle', 5000, 'game battle');
    socket.emit('control', { action: 'testChat', uid: 'ba1', nickname: 'BattleA1', text: '1' });
    socket.emit('control', { action: 'testChat', uid: 'ba2', nickname: 'BattleB1', text: '2' });
    await waitFor(() => S && S.battle.teamA.length === 1 && S.battle.teamB.length === 1, 5000, 'battle joins');
    check('battle joins: 1 on team A + 1 on team B', S.battle.teamA[0].nickname === 'BattleA1' && S.battle.teamB[0].nickname === 'BattleB1');
    socket.emit('control', { action: 'startRound' });
    await waitFor(() => S && S.round.active && S.battle.phase === 'brawl', 5000, 'battle start');
    check('battle brawl starts at 50/50 HP', S.battle.teamA[0].hp === 50 && S.battle.teamB[0].hp === 50);
    socket.emit('control', { action: 'testGift', uid: 'ba1', nickname: 'BattleA1', giftName: 'Rose 🌹' });
    await waitFor(() => S && S.battle.teamB[0].hp <= 30, 5000, 'gift barrage hits');
    check('gift barrage (4 shots) damages the enemy', S.battle.teamB[0].hp <= 30);
    await waitFor(() => S && (S.battle.kills.a + S.battle.kills.b) >= 1, 40000, 'a kill is scored');
    check('auto-brawl scores a kill', (S.battle.kills.a + S.battle.kills.b) >= 1);
    await waitFor(() => S && S.battle.phase === 'finished', 40000, 'battle ends');
    check('battle ends (elimination or time)', S.battle.phase === 'finished');
    socket.emit('control', { action: 'stopRound' });
    await waitFor(() => S && !S.round.active, 5000, 'battle stop');

    console.log('== horse racing ==');
    // SIM is off since the squid section — deterministic counts below.
    socket.emit('control', { action: 'setGame', game: 'horse' });
    await waitFor(() => S && S.game === 'horse', 5000, 'game horse');
    check('horse game opens with 5 country lanes (Myanmar first)', S.horse.lanes.length === 5 && S.horse.lanes[0].name === 'မြန်မာ' && S.horse.lanes[0].flag === '🇲🇲' && S.horse.lanes[4].name === 'တရုတ်', JSON.stringify(S.horse.lanes.map((l) => l.name)));
    socket.emit('control', { action: 'testChat', uid: 'ho1', nickname: 'Horse1', text: '1' });
    socket.emit('control', { action: 'testChat', uid: 'ho2', nickname: 'Horse2', text: '1' });
    socket.emit('control', { action: 'testChat', uid: 'ho3', nickname: 'Horse3', text: '1' });
    await waitFor(() => S && S.horse.lanes[0].backers === 3, 5000, 'backers');
    check('comment 1 backs the Myanmar horse (3 backers)', S.horse.lanes[0].backers === 3 && S.horse.lanes[1].backers === 0);
    socket.emit('control', { action: 'startRound' });
    await waitFor(() => S && S.round.active && S.horse.phase === 'countdown', 5000, 'horse countdown');
    check('horse round starts with a 10s countdown', S.horse.phase === 'countdown' && S.horse.lanes.every((l) => l.pos === 0));
    // A gift during the countdown must NOT move the horse (race not started).
    // Fresh uid ho0: its streak is spent here on purpose, never reused.
    socket.emit('control', { action: 'testChat', uid: 'ho0', nickname: 'Horse0', text: '1' });
    await sleep(300);
    socket.emit('control', { action: 'testGift', uid: 'ho0', nickname: 'Horse0', giftName: 'Rose 🌹', diamondCount: 100 });
    await sleep(500);
    check('gift during countdown does not move the horse', S.horse.lanes[0].pos === 0, `pos=${S.horse.lanes[0].pos}`);
    await waitFor(() => S && S.horse.phase === 'racing', 15000, 'horse racing');
    check('countdown ends and the race starts', S.horse.phase === 'racing');
    socket.emit('control', { action: 'testGift', uid: 'ho1', nickname: 'Horse1', giftName: 'Rose 🌹', diamondCount: 100 });
    await waitFor(() => S && S.horse.lanes[0].pos === 35, 5000, 'gift push 1');
    check('gift pushes your horse 5 + 3×√100 = 35', S.horse.lanes[0].pos === 35, `pos=${S.horse.lanes[0].pos}`);
    socket.emit('control', { action: 'testGift', uid: 'ho2', nickname: 'Horse2', giftName: 'Rose 🌹', diamondCount: 100 });
    await waitFor(() => S && S.horse.lanes[0].pos === 70, 5000, 'gift push 2');
    check('second gift takes the horse to 70', S.horse.lanes[0].pos === 70);
    lastFx = null;
    socket.emit('control', { action: 'testGift', uid: 'ho3', nickname: 'Horse3', giftName: 'Rose 🌹', diamondCount: 100 });
    await waitFor(() => S && S.horse.winner === 0, 5000, 'horse winner');
    check('third gift takes Myanmar to 100% — lane 0 wins (falsy index)', S.horse.winner === 0 && S.horse.phase === 'finished', `winner=${S.horse.winner}`);
    check('horse win fx names lane 0 (not a falsy miss)', lastFx && lastFx.type === 'win' && lastFx.game === 'horse' && lastFx.winner === 0, JSON.stringify(lastFx));
    socket.emit('control', { action: 'stopRound' });
    await waitFor(() => S && !S.round.active, 5000, 'horse stop');

    console.log('== tower battle ==');
    socket.emit('control', { action: 'setGame', game: 'tower' });
    await waitFor(() => S && S.game === 'tower', 5000, 'game tower');
    check('tower opens with the front line in the middle', S.tower.pos === 50 && S.tower.names.a === 'ယောက်ျားလေးအသင်း');
    // Rename the teams via the dashboard control, then check the names stuck.
    socket.emit('control', { action: 'setTowerTeams', names: { a: 'Boys', b: 'Girls' } });
    await sleep(400);
    check('setTowerTeams renames both sides', S.tower.names.a === 'Boys' && S.tower.names.b === 'Girls', JSON.stringify(S.tower.names));
    socket.emit('control', { action: 'startRound' });
    await waitFor(() => S && S.round.active && S.tower.phase === 'fighting', 5000, 'tower start');
    check('tower round starts at the middle line', S.tower.pos === 50);
    for (let i = 0; i < 30; i++) { socket.emit('control', { action: 'testChat', uid: 'tw1', nickname: 'Tower1', text: '1' }); await sleep(40); }
    await waitFor(() => S && S.tower.winner === 'a', 8000, 'tower winner a');
    check('30x "1" pushes the line into the enemy tower (Boys win)', S.tower.winner === 'a' && S.tower.phase === 'finished');
    socket.emit('control', { action: 'stopRound' });
    await waitFor(() => S && !S.round.active, 5000, 'tower stop');

    console.log('== football push ==');
    socket.emit('control', { action: 'setGame', game: 'football' });
    await waitFor(() => S && S.game === 'football', 5000, 'game football');
    socket.emit('control', { action: 'startRound' });
    await waitFor(() => S && S.round.active && S.football.phase === 'playing', 5000, 'football start');
    check('football starts 0-0 with the ball at centre', S.football.goals.a === 0 && S.football.goals.b === 0 && S.football.pos === 50);
    // 25 pushes (+2 each) score one goal; the 2s goal pause ignores pushes.
    for (let i = 0; i < 30; i++) { socket.emit('control', { action: 'testChat', uid: 'fb1', nickname: 'Foot1', text: '1' }); await sleep(40); }
    await waitFor(() => S && S.football.goals.a === 1, 5000, 'goal 1');
    check('first goal for A (ball resets after the pause)', S.football.goals.a === 1);
    await waitFor(() => S && S.football.phase === 'playing', 5000, 'back to playing');
    for (let i = 0; i < 30; i++) { socket.emit('control', { action: 'testChat', uid: 'fb1', nickname: 'Foot1', text: '1' }); await sleep(40); }
    await waitFor(() => S && S.football.goals.a === 2, 5000, 'goal 2');
    await waitFor(() => S && S.football.phase === 'playing', 5000, 'back to playing 2');
    for (let i = 0; i < 30; i++) { socket.emit('control', { action: 'testChat', uid: 'fb1', nickname: 'Foot1', text: '1' }); await sleep(40); }
    await waitFor(() => S && S.football.winner === 'a', 8000, 'football winner');
    check('three goals win the match for A', S.football.winner === 'a' && S.football.goals.a === 3 && S.football.phase === 'finished');
    socket.emit('control', { action: 'stopRound' });
    await waitFor(() => S && !S.round.active, 5000, 'football stop');

    console.log('== snake ==');
    socket.emit('control', { action: 'setGame', game: 'snake' });
    await waitFor(() => S && S.game === 'snake', 5000, 'game snake');
    socket.emit('control', { action: 'startRound' });
    await waitFor(() => S && S.round.active && S.snake.phase === 'playing', 5000, 'snake start');
    check('snake starts length 3 with one system apple on the board', S.snake.body.length === 3 && S.snake.apples.length === 1, `body=${S.snake.body.length} apples=${S.snake.apples.length}`);
    socket.emit('control', { action: 'testChat', uid: 'sn1', nickname: 'Snake1', text: 'apple' });
    await waitFor(() => S && S.snake.apples.length === 2, 5000, 'apple dropped');
    check('comment "apple" drops an apple (2 on the board)', S.snake.apples.length === 2);
    socket.emit('control', { action: 'testChat', uid: 'sn1', nickname: 'Snake1', text: 'apple' });
    await sleep(400);
    check('same-viewer apple drop throttled (1.5s)', S.snake.apples.length === 2);
    socket.emit('control', { action: 'testChat', uid: 'sn2', nickname: 'Snake2', text: 'bomb' });
    socket.emit('control', { action: 'testChat', uid: 'sn3', nickname: 'Snake3', text: 'bomb' });
    socket.emit('control', { action: 'testChat', uid: 'sn4', nickname: 'Snake4', text: 'bomb' });
    await waitFor(() => S && S.snake.bombs.length === 3, 5000, 'bombs dropped');
    check('three bombs land on the board', S.snake.bombs.length === 3);
    socket.emit('control', { action: 'testChat', uid: 'sn5', nickname: 'Snake5', text: 'bomb' });
    await sleep(400);
    check('bomb cap is 3 (fourth bomb rejected)', S.snake.bombs.length === 3);
    // Flood the board with apples so the snake eats one soon (8 more).
    for (let i = 0; i < 8; i++) { socket.emit('control', { action: 'testChat', uid: `snA${i}`, nickname: `Feeder${i}`, text: 'apple' }); await sleep(60); }
    // Wait for a VIEWER apple to be eaten, not just any apple: the round
    // starts with one system apple (byUid null) that sets no topFeeder, so
    // waiting on score alone is a coin flip over which apple is eaten first.
    await waitFor(() => S && S.snake.topFeeder !== null, 30000, 'snake eats a viewer apple');
    check('snake eats an apple and credits the feeder', S.snake.score >= 1 && S.snake.topFeeder !== null, `score=${S.snake.score} top=${S.snake.topFeeder}`);
    socket.emit('control', { action: 'stopRound' });
    await waitFor(() => S && !S.round.active, 5000, 'snake stop');

    console.log('== math race ==');
    socket.emit('control', { action: 'setGame', game: 'math' });
    await waitFor(() => S && S.game === 'math', 5000, 'game math');
    socket.emit('control', { action: 'startRound' });
    await waitFor(() => S && S.round.active && S.math.phase === 'answering' && S.math.q, 5000, 'math start');
    check('first question is on the board (4 options)', S.math.qIndex === 0 && S.math.q.options.length === 4, `q=${S.math.q?.a} ${S.math.q?.op} ${S.math.q?.b} opts=${JSON.stringify(S.math.q?.options)}`);
    const correctLetter = ['A', 'B', 'C', 'D'][S.math.q.correct];
    const wrongLetter = ['A', 'B', 'C', 'D'].find((l) => l !== correctLetter);
    socket.emit('control', { action: 'testChat', uid: 'ma1', nickname: 'Math1', text: correctLetter });
    await waitFor(() => S && (S.math.scores.ma1?.points || 0) === 1, 5000, 'correct answer');
    check('correct answer scores 1 point', S.math.scores.ma1.points === 1);
    socket.emit('control', { action: 'testChat', uid: 'ma1', nickname: 'Math1', text: wrongLetter });
    await sleep(400);
    check('one answer per viewer per question (repeat ignored)', S.math.scores.ma1.points === 1);
    socket.emit('control', { action: 'testChat', uid: 'ma2', nickname: 'Math2', text: wrongLetter });
    await sleep(400);
    check('wrong answer scores nothing', !S.math.scores.ma2, `scores=${JSON.stringify(S.math.scores)}`);
    socket.emit('control', { action: 'stopRound' });
    await waitFor(() => S && !S.round.active, 5000, 'math stop');

    console.log('== stair climb 1000 ==');
    socket.emit('control', { action: 'setGame', game: 'stairs' });
    await waitFor(() => S && S.game === 'stairs', 5000, 'game stairs');
    socket.emit('control', { action: 'startRound' });
    await waitFor(() => S && S.round.active && S.stairs.phase === 'climbing', 5000, 'stairs start');
    check('climber starts at step 0', S.stairs.height === 0);
    socket.emit('control', { action: 'testChat', uid: 'st1', nickname: 'Climb1', text: 'up' });
    socket.emit('control', { action: 'testChat', uid: 'st2', nickname: 'Climb2', text: 'up' });
    socket.emit('control', { action: 'testChat', uid: 'st3', nickname: 'Climb3', text: 'up' });
    await waitFor(() => S && S.stairs.height === 3, 5000, 'three ups');
    check('three "up" chats climb 3 steps', S.stairs.height === 3 && S.stairs.ups.st1.ups === 1);
    socket.emit('control', { action: 'testChat', uid: 'st1', nickname: 'Climb1', text: 'up' });
    await sleep(400);
    check('same-viewer step throttled (1s)', S.stairs.height === 3);
    socket.emit('control', { action: 'testChat', uid: 'st4', nickname: 'Climb4', text: 'down' });
    await waitFor(() => S && S.stairs.height === 2, 5000, 'down step');
    check('"down" drops the climber one step', S.stairs.height === 2);
    socket.emit('control', { action: 'testGift', uid: 'st5', nickname: 'Climb5', giftName: 'Rose 🌹' });
    await waitFor(() => S && S.stairs.height === 7, 5000, 'gift lift');
    check('gift lifts the climber 5 steps', S.stairs.height === 7);
    socket.emit('control', { action: 'stopRound' });
    await waitFor(() => S && !S.round.active, 5000, 'stairs stop');

    console.log('== tightrope ==');
    socket.emit('control', { action: 'setGame', game: 'tightrope' });
    await waitFor(() => S && S.game === 'tightrope', 5000, 'game tightrope');
    socket.emit('control', { action: 'startRound' });
    await waitFor(() => S && S.round.active && S.tightrope.phase === 'walking', 5000, 'tightrope start');
    check('walker starts at 0% with balance dead centre', S.tightrope.progress === 0 && S.tightrope.balance === 0);
    socket.emit('control', { action: 'testChat', uid: 'tr1', nickname: 'Rope1', text: 'left' });
    await waitFor(() => S && S.tightrope.balance === -5, 5000, 'left steady');
    check('"left" steadies the walker 5 to the left', S.tightrope.balance === -5 && S.tightrope.steadied.tr1.n === 1);
    socket.emit('control', { action: 'testChat', uid: 'tr1', nickname: 'Rope1', text: 'left' });
    await sleep(400);
    check('same-viewer steady throttled (1s)', S.tightrope.balance === -5);
    socket.emit('control', { action: 'testChat', uid: 'tr2', nickname: 'Rope2', text: 'right' });
    await waitFor(() => S && S.tightrope.balance === 0, 5000, 'right steady');
    check('"right" steadies the walker back to centre', S.tightrope.balance === 0);
    // Ten fresh lefts in under a second: balance -50 = the walker falls
    // before the 2s wind timer can interfere.
    for (let i = 0; i < 10; i++) { socket.emit('control', { action: 'testChat', uid: `trF${i}`, nickname: `Fall${i}`, text: 'left' }); await sleep(40); }
    await waitFor(() => S && S.tightrope.phase === 'finished', 5000, 'tightrope fall');
    check('balance past the edge drops the walker (first steadier wins)', S.tightrope.phase === 'finished' && S.tightrope.winner === 'tr1', `winner=${S.tightrope.winner} balance=${S.tightrope.balance}`);
    socket.emit('control', { action: 'stopRound' });
    await waitFor(() => S && !S.round.active, 5000, 'tightrope stop');

    console.log('== blob brawl ==');
    socket.emit('control', { action: 'setGame', game: 'blob' });
    await waitFor(() => S && S.game === 'blob', 5000, 'game blob');
    for (let i = 0; i < 12; i++) { socket.emit('control', { action: 'testChat', uid: `bl${i}`, nickname: `Blob${i}`, text: 'join' }); await sleep(40); }
    await waitFor(() => S && S.blob.blobs.length === 12, 5000, 'blob joins');
    check('12 blobs join the pit at full HP', S.blob.blobs.length === 12 && S.blob.blobs.every((b) => b.hp === 50), `count=${S.blob.blobs.length}`);
    socket.emit('control', { action: 'startRound' });
    await waitFor(() => S && S.round.active && S.blob.phase === 'brawl', 5000, 'blob start');
    socket.emit('control', { action: 'testChat', uid: 'bl12', nickname: 'Blob12', text: 'join' });
    await sleep(400);
    check('no joining mid-brawl (lobby only)', S.blob.blobs.length === 12);
    // Every blob lunges once — with 12 scattered blobs at least one pair
    // is within the 300px lunge range, so at least one hit fx must fire.
    lastFx = null;
    let hitFired = false;
    for (let i = 0; i < 12; i++) {
      socket.emit('control', { action: 'testChat', uid: `bl${i}`, nickname: `Blob${i}`, text: 'hit' });
      await sleep(60);
      if (lastFx && lastFx.type === 'blobHit') hitFired = true;
    }
    await sleep(300);
    check('a "hit" lunges the nearest blob within range (-5 HP)', hitFired && S.blob.blobs.some((b) => b.hp < 50), `hitFired=${hitFired} hps=${S.blob.blobs.map((b) => b.hp).join(',')}`);
    socket.emit('control', { action: 'stopRound' });
    await waitFor(() => S && !S.round.active, 5000, 'blob stop');

    console.log('== pimple popper ==');
    socket.emit('control', { action: 'setGame', game: 'pimple' });
    await waitFor(() => S && S.game === 'pimple', 5000, 'game pimple');
    socket.emit('control', { action: 'startRound' });
    await waitFor(() => S && S.round.active && S.pimple.phase === 'popping', 5000, 'pimple start');
    check('skin starts clean (no pimples)', S.pimple.pimples.length === 0);
    socket.emit('control', { action: 'testGift', uid: 'pi1', nickname: 'Pimp1', giftName: 'Rose 🌹' });
    await waitFor(() => S && S.pimple.pimples.length === 1, 5000, 'pimple 1');
    socket.emit('control', { action: 'testGift', uid: 'pi2', nickname: 'Pimp2', giftName: 'Rose 🌹' });
    await waitFor(() => S && S.pimple.pimples.length === 2, 5000, 'pimple 2');
    check('two gifts grow two pimples', S.pimple.pimples.length === 2);
    socket.emit('control', { action: 'testChat', uid: 'pi3', nickname: 'Popper1', text: 'pop' });
    await waitFor(() => S && S.pimple.pimples.length === 1, 5000, 'pop 1');
    check('"pop" pops one pimple (+1 for the popper)', S.pimple.pimples.length === 1 && S.pimple.pops.pi3.pops === 1);
    socket.emit('control', { action: 'testChat', uid: 'pi3', nickname: 'Popper1', text: 'pop' });
    await sleep(400);
    check('same-viewer pop throttled (1s)', S.pimple.pimples.length === 1);
    await sleep(900);
    socket.emit('control', { action: 'testChat', uid: 'pi3', nickname: 'Popper1', text: 'pop' });
    await waitFor(() => S && S.pimple.pimples.length === 0, 5000, 'pop 2');
    check('second pop (after the throttle) clears the skin', S.pimple.pimples.length === 0 && S.pimple.pops.pi3.pops === 2);
    socket.emit('control', { action: 'testChat', uid: 'pi4', nickname: 'Popper2', text: 'pop' });
    await sleep(400);
    check('no pimples left to pop (empty pop does nothing)', !S.pimple.pops.pi4);
    socket.emit('control', { action: 'stopRound' });
    await waitFor(() => S && !S.round.active, 5000, 'pimple stop');

    console.log('== tank battle ==');
    const fxSeen = [];
    const fxWatcher = (f) => fxSeen.push(f);
    socket.on('fx', fxWatcher);
    socket.emit('control', { action: 'setGame', game: 'tank' });
    await waitFor(() => S && S.game === 'tank', 5000, 'game tank');
    check('tank state exists (idle, no tanks)', S.tank && S.tank.phase === 'idle' && S.tank.tanks.length === 0);
    socket.emit('control', { action: 'testChat', uid: 'tk1', nickname: 'Tank1', text: 'join' });
    socket.emit('control', { action: 'testChat', uid: 'tk2', nickname: 'Tank2', text: 'join' });
    await waitFor(() => S && S.tank.tanks.length === 2, 5000, 'tank joins');
    check('two viewers join tanks in the lobby (full HP)', S.tank.tanks.length === 2 && S.tank.tanks.every((t) => t.hp === 100));
    socket.emit('control', { action: 'startRound' });
    await waitFor(() => S && S.round.active && S.tank.phase === 'fighting', 5000, 'tank start');
    check('tank round starts (fighting, 2 alive)', S.tank.phase === 'fighting' && S.tank.tanks.filter((t) => t.hp > 0).length === 2);
    // Duel: pure auto-fire, no likes/gifts — one tank must fall (~12s at the 1s duel tick).
    await waitFor(() => S && S.tank.phase === 'finished' && S.tank.winner, 60000, 'tank duel ends');
    check('duel ends with a winner (last tank standing + win fx)', (S.tank.winner === 'tk1' || S.tank.winner === 'tk2') && fxSeen.some((f) => f.type === 'win' && f.game === 'tank' && f.winner === S.tank.winner));
    socket.emit('control', { action: 'stopRound' });
    await waitFor(() => S && !S.round.active, 5000, 'tank stop');
    // Fill the arena: 7 more joins (9 tanks), then a fresh round.
    for (let i = 3; i <= 9; i++) socket.emit('control', { action: 'testChat', uid: `tk${i}`, nickname: `Tank${i}`, text: 'join' });
    await waitFor(() => S && S.tank.tanks.length === 9, 5000, 'tank 9 joins');
    check('seven more joins fill the arena to 9', S.tank.tanks.length === 9);
    socket.emit('control', { action: 'startRound' });
    await waitFor(() => S && S.round.active && S.tank.phase === 'fighting', 5000, 'tank round 2');
    // Fire: viewer '1' shoots now (+2 dmg, command shot fx).
    fxSeen.length = 0;
    socket.emit('control', { action: 'testChat', uid: 'tk1', nickname: 'Tank1', text: '1' });
    await waitFor(() => fxSeen.some((f) => f.type === 'tankShot' && f.byCommand === true), 5000, 'tank command shot');
    const cmdShot = fxSeen.find((f) => f.type === 'tankShot' && f.byCommand === true);
    check('"1" fires a command shot (+2 dmg)', cmdShot && cmdShot.dmg >= 7 && cmdShot.dmg <= 14, `dmg=${cmdShot?.dmg}`);
    // Like heal: wait for tick damage on tk1, then watch every state for the +1
    // (event-driven — the heal state is transient, a later tick would mask it).
    await waitFor(() => S && S.tank.tanks.find((t) => t.uid === 'tk1')?.hp < 100, 10000, 'tk1 damaged');
    const hpBefore = S.tank.tanks.find((t) => t.uid === 'tk1').hp;
    const hpSeen = [];
    const hpWatcher = (s) => { const t = s.tank?.tanks?.find((x) => x.uid === 'tk1'); if (t) hpSeen.push(t.hp); };
    socket.on('state', hpWatcher);
    socket.emit('control', { action: 'testLike', uid: 'tk1', nickname: 'Tank1', count: 1 });
    await sleep(600);
    socket.off('state', hpWatcher);
    check('like heals your tank +1 (heal state observed)', hpSeen.includes(hpBefore + 1), `hpBefore=${hpBefore} seen=[${hpSeen.join(',')}]`);
    // Gift tiers: fresh uids auto-join first (9 -> 12), then the arena is full.
    fxSeen.length = 0;
    socket.emit('control', { action: 'testGift', uid: 'tg1', nickname: 'Gift1', giftName: 'Rose 🌹', diamondCount: 120 });
    await waitFor(() => fxSeen.some((f) => f.type === 'tankPower' && f.power === 'airstrike') && S.tank.tanks.length === 10, 5000, 'airstrike fx + join');
    check('gift >=100 diamonds = AIR STRIKE (+ strike marker, auto-join)', fxSeen.some((f) => f.type === 'tankStrike'));
    socket.emit('control', { action: 'testGift', uid: 'tg2', nickname: 'Gift2', giftName: 'Rose 🌹', diamondCount: 50 });
    await waitFor(() => fxSeen.some((f) => f.type === 'tankPower' && f.power === 'blackhole') && S.tank.tanks.length === 11, 5000, 'blackhole fx + join');
    check('gift 50-99 diamonds = BLACK HOLE (auto-join)', S.tank.tanks.length === 11);
    // powerShots is CONSUMED by the auto-fire tick (tankShoot eats one per
    // shot), so the value 3 is transient — watch every state for it, like
    // the heal check above, instead of polling for it after the fact.
    const powerSeen = [];
    const powerWatcher = (s) => { const t = s.tank?.tanks?.find((x) => x.uid === 'tg3'); if (t) powerSeen.push(t.powerShots); };
    socket.on('state', powerWatcher);
    socket.emit('control', { action: 'testGift', uid: 'tg3', nickname: 'Gift3', giftName: 'Rose 🌹', diamondCount: 10 });
    await waitFor(() => fxSeen.some((f) => f.type === 'tankPower' && f.power === 'power') && S.tank.tanks.length === 12, 5000, 'power fx + join');
    await sleep(300);
    socket.off('state', powerWatcher);
    check('gift 5-49 diamonds = POWER TANK (+3 boosted shots, auto-join)', powerSeen.includes(3), `powerShots seen=[${powerSeen.join(',')}]`);
    socket.emit('control', { action: 'testGift', uid: 'tk1', nickname: 'Tank1', giftName: 'Rose 🌹', diamondCount: 1 });
    await waitFor(() => fxSeen.some((f) => f.type === 'tankPower' && f.power === 'surge'), 5000, 'surge fx');
    check('gift <5 diamonds = HP SURGE (owner with a tank, no join needed)', fxSeen.some((f) => f.type === 'tankPower' && f.power === 'surge' && f.uid === 'tk1'));
    // Full arena: a 13th join is rejected.
    socket.emit('control', { action: 'testChat', uid: 'tk13', nickname: 'Tank13', text: 'join' });
    await sleep(400);
    check('13th join rejected (arena caps at 12)', S.tank.tanks.length === 12);
    socket.off('fx', fxWatcher);
    socket.emit('control', { action: 'stopRound' });
    await waitFor(() => S && !S.round.active, 5000, 'tank stop 2');

    console.log('== welcome toast ==');
    const wfxSeen = [];
    const wfxWatcher = (f) => wfxSeen.push(f);
    socket.on('fx', wfxWatcher);
    const joinsBefore = S.stats.joins;
    socket.emit('control', { action: 'testJoin', uid: 'wj1', nickname: 'Welcome1' });
    await waitFor(() => S && S.stats.joins >= joinsBefore + 1 && wfxSeen.some((f) => f.type === 'join' && f.uid === 'wj1'), 5000, 'welcome join fx');
    check('join emits fx + increments joins (toast + spoken greeting source)', S.stats.joins >= joinsBefore + 1 && wfxSeen.some((f) => f.type === 'join' && f.nickname === 'Welcome1'));
    socket.off('fx', wfxWatcher);

    console.log('== boss battle ==');
    const bfxSeen = [];
    const bfxWatcher = (f) => bfxSeen.push(f);
    socket.on('fx', bfxWatcher);
    socket.emit('control', { action: 'setGame', game: 'boss' });
    await waitFor(() => S && S.game === 'boss', 5000, 'game boss');
    check('boss state exists (idle, Lv.1, HP 1000)', S.boss && S.boss.phase === 'idle' && S.boss.level === 1 && S.boss.hp === 1000 && S.boss.maxHp === 1000);
    socket.emit('control', { action: 'startRound' });
    await waitFor(() => S && S.round.active && S.boss.phase === 'fighting', 5000, 'boss start');
    check('boss round starts (fighting, Lv.1, spawn fx)', S.boss.phase === 'fighting' && S.boss.level === 1 && bfxSeen.some((f) => f.type === 'bossSpawn' && f.level === 1));
    // Like = 1 dmg, comment တိုက် = 5 dmg — no auto-damage on the boss, so
    // HP is deterministic here (SIM is off, no other damage sources).
    socket.emit('control', { action: 'testLike', uid: 'bl1', nickname: 'Like1', count: 1 });
    await waitFor(() => S && S.boss.hp === 999, 5000, 'boss like dmg');
    check('like hits the boss +1 dmg (HP 1000 -> 999)', S.boss.hp === 999);
    socket.emit('control', { action: 'testChat', uid: 'bh1', nickname: 'Hit1', text: 'တိုက်' });
    await waitFor(() => S && S.boss.hp === 994, 5000, 'boss hit dmg');
    check('comment တိုက် hits the boss +5 dmg (HP 999 -> 994)', S.boss.hp === 994);
    // Gift tiers — fresh uids (dedupe is per uid:giftId), exact HP each step.
    socket.emit('control', { action: 'testGift', uid: 'bg1', nickname: 'Gift1', giftName: 'Rose 🌹', diamondCount: 1 });
    await waitFor(() => S && S.boss.hp === 974, 5000, 'boss gift tier 1');
    check('gift <5 diamonds = fireball 20 dmg (HP 994 -> 974)', S.boss.hp === 974 && bfxSeen.some((f) => f.type === 'bossHit' && f.dmg === 20));
    socket.emit('control', { action: 'testGift', uid: 'bg2', nickname: 'Gift2', giftName: 'Rose 🌹', diamondCount: 10 });
    await waitFor(() => S && S.boss.hp === 924, 5000, 'boss gift tier 2');
    check('gift 5-49 diamonds = fireball 50 dmg (HP 974 -> 924)', S.boss.hp === 924 && bfxSeen.some((f) => f.type === 'bossHit' && f.dmg === 50));
    socket.emit('control', { action: 'testGift', uid: 'bg3', nickname: 'Gift3', giftName: 'Rose 🌹', diamondCount: 50 });
    await waitFor(() => S && S.boss.hp === 824, 5000, 'boss gift tier 3');
    check('gift 50-99 diamonds = fireball 100 dmg (HP 924 -> 824)', S.boss.hp === 824 && bfxSeen.some((f) => f.type === 'bossHit' && f.dmg === 100));
    socket.emit('control', { action: 'testGift', uid: 'bg4', nickname: 'Gift4', giftName: 'Rose 🌹', diamondCount: 120 });
    await waitFor(() => S && S.boss.hp === 624, 5000, 'boss gift tier 4');
    check('gift >=100 diamonds = fireball 200 dmg (HP 824 -> 624)', S.boss.hp === 624 && bfxSeen.some((f) => f.type === 'bossHit' && f.dmg === 200));
    // Kill: 4 more 200-dmg gifts (624 -> 424 -> 224 -> 24 -> 0). The 50% and
    // 25% roars fire on the way down; MVP = first 200-dmg dealer (bg4).
    for (const u of ['bg5', 'bg6', 'bg7', 'bg8']) socket.emit('control', { action: 'testGift', uid: u, nickname: 'Gift' + u.slice(2), giftName: 'Rose 🌹', diamondCount: 120 });
    await waitFor(() => S && S.boss.phase === 'celebrating' && S.boss.mvp === 'bg4', 10000, 'boss kill + MVP');
    check('boss falls: MVP = top damager (bg4, first 200) + bossDown fx', S.boss.mvp === 'bg4' && bfxSeen.some((f) => f.type === 'bossDown' && f.mvp === 'bg4'));
    check('boss roars once at 50% and 25% HP', bfxSeen.filter((f) => f.type === 'bossRoar').length === 2);
    // 5s celebration, then Lv.2 spawns (HP 1500) inside the same round.
    await waitFor(() => S && S.boss.phase === 'fighting' && S.boss.level === 2 && S.boss.hp === 1500, 15000, 'boss Lv.2 spawn');
    check('next boss spawns Lv.2 (HP 1500) after the 5s celebration', S.boss.level === 2 && S.boss.hp === 1500 && S.boss.maxHp === 1500 && bfxSeen.some((f) => f.type === 'bossSpawn' && f.level === 2));
    socket.off('fx', bfxWatcher);
    socket.emit('control', { action: 'stopRound' });
    await waitFor(() => S && !S.round.active, 5000, 'boss stop');

    console.log('== reset / stop ==');
    socket.emit('control', { action: 'reset' });
    await sleep(600);
    check('reset clears tug score', S.tug.score.t1 === 0 && S.tug.score.t2 === 0);
    check('reset clears festival coins + buys', Object.keys(S.festival.coins).length === 0 && S.festival.bought.length === 0);
    check('reset clears temple merit + lanterns + fortunes + printer papers', S.temple.merit.length === 0 && S.temple.lanterns.length === 0 && S.temple.fortunes.length === 0 && S.printer.papers.length === 0);
    check('reset clears chairs + slap', S.chairs.players.length === 0 && S.slap.champion === null && S.slap.challenger === null && S.slap.queue.length === 0);
    check('reset clears dance + marble + evo + stick + battle', S.dance.dancers.length === 0 && S.marble.racers.length === 0 && S.evo.monsters.length === 0 && S.stick.champion === null && S.battle.teamA.length === 0 && S.battle.teamB.length === 0);
    check('reset clears tank + pimple', S.tank.tanks.length === 0 && S.tank.winner === null && S.pimple.pimples.length === 0);
    check('reset clears boss (Lv.1, HP 1000, no damage)', S.boss.level === 1 && S.boss.hp === 1000 && S.boss.maxHp === 1000 && Object.keys(S.boss.dmg || {}).length === 0 && S.boss.mvp === null);
    socket.emit('control', { action: 'stopRound' });
    await sleep(400);
    check('stopRound ends round', S.round.active === false);

    socket.disconnect();
  } finally {
    kill();
  }

  console.log(`\n==== ${pass} passed, ${fail} failed ====`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error('TEST CRASH:', e); process.exit(1); });
