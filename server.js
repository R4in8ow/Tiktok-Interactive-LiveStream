'use strict';
/**
 * TikTok LIVE Interactive Games Server
 * ------------------------------------
 * Express + Socket.IO server that reads a TikTok LIVE chat via
 * `tiktok-live-connector` (unofficial, username only — no login) and turns
 * comments / likes / gifts into playable overlay games:
 *   - tugofwar (ကြိုးဆွဲ)  - quiz (ဉာဏ်စမ်း)  - penalty (ပင်နယ်တီ)
 *   - race (ပြိုင်ပွဲ: အပြေး / ရေကူး, 5 lanes, comment 1-5 to cheer)
 *   - debate (စကားစစ်ထိုး) — Messi vs Ronaldo style face-off: 2 sides,
 *     comment 1/2 votes, dashboard-set minutes, most votes wins; player
 *     mode (12 stars, local photos) or team mode (5 leagues, crests).
 *     Overlay draws the generated stage background (public/assets/
 *     debate-stage-bg.jpg) with the two photos/crests in the TV screens.
 *   - yama (ယမမင်း စီရင်ခန်း) — Heaven vs Hell judgement: viewers comment
 *     "join" to queue as souls; Yama judges one soul at a time (15s vote
 *     window: comment "heaven"/"hell", "bribe" = 70% chance of Heaven,
 *     "drag" pulls a Heaven soul down; Rose gift = re-judge; Follow/Share
 *     = straight to Heaven as VIP). Overlay draws the generated stage
 *     background (public/assets/yama-stage-bg.jpg).
 *   - uno (ယူနို) — card game INSIDE this server (not a separate app):
 *     dashboard creates a room + invite code, players join from their own
 *     phone (/uno/join?room=XXXX) and see only their own hand; the overlay
 *     shows the public table only (top card, color, turn, card counts).
 *
 * The overlay is a transparent 1080x1920 page served at /overlay — add it as
 * a Browser Source in TikTok LIVE Studio / OBS.
 *
 * A SIMULATED mode (fake bot viewers) lets the owner test everything
 * without going live. No gambling, no entry fees, no prizes: gifts only
 * cheer and give a small push, never required to play.
 */
require('dotenv').config();
const express = require('express');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { Server } = require('socket.io');
const { TikTokLiveConnection, WebcastEvent } = require('tiktok-live-connector');
const UNO = require('./public/uno.js'); // UNO engine (pure — also loaded in the browser)

// ---------------------------------------------------------------- config ---
const PORT = parseInt(process.env.PORT || '3100', 10);
const HOST = process.env.HOST || '0.0.0.0';
const DEFAULT_USERNAME = (process.env.TIKTOK_USERNAME || '').replace(/^@/, '');
const SIM_DEFAULT = process.env.SIM_MODE === 'true';

// ------------------------------------------------------------- constants ---
const TUG_WIN = 100;            // rope position needed to win (+/-)
const TUG_ROUND_MS = 90_000;    // tug-of-war round length
const TUG_COMMENT_PUSH = 2;     // rope push per team-member comment
const TUG_JOIN_PUSH = 2;        // extra push when joining a team
const TUG_LIKE_PUSH = 0.2;      // rope push per like (toward liker's team)
const TUG_GIFT_PUSH = 3;        // rope push per gift (toward gifter's team)
const QUIZ_ANSWER_MS = 20_000;  // time to answer each quiz question
const QUIZ_REVEAL_MS = 8_000;   // leaderboard shown after each question
const QUIZ_POINTS = 10;         // points per correct answer
const PENALTY_SHOOT_MS = 30_000;// shooting window per penalty round
const PENALTY_RESULTS_MS = 8_000;
const RACE_WIN = 100;             // progress % needed to win a race
const RACE_ROUND_MS = 180_000;    // max race length; leader wins on time
const RACE_COMMENT_BOOST = 4;     // progress % per cheer comment (1-5)
const RACE_LIKE_BOOST = 0.5;      // progress % per like (supporter's racer)
const RACE_GIFT_BOOST = 6;        // progress % per gift (supporter's racer)
const RACE_COMMENT_THROTTLE_MS = 1500; // one counted cheer per viewer per 1.5s
const DEBATE_VOTE_THROTTLE_MS = 1500; // one counted vote per viewer per 1.5s
const DEBATE_LIKE_VOTES = 1;          // votes per like (toward voter's side)
const DEBATE_GIFT_VOTES = 3;          // votes per gift (toward gifter's side)
const DEBATE_MIN_MINUTES = 0.05;      // 3s floor — test-friendly; dashboard offers 1-180
const DEBATE_MAX_MINUTES = 180;
const YAMA_JUDGE_SECS = 15;          // audience votes for 15s per soul (default)
const YAMA_JUDGE_MIN_SECS = 2;       // test-friendly floor (setYama)
const YAMA_JUDGE_MAX_SECS = 60;
const YAMA_REVEAL_MS = 4_000;        // verdict banner, then the next soul
const YAMA_QUEUE_MAX = 30;           // souls waiting to be judged
const YAMA_CROWD_MAX = 60;           // names kept per side for the overlay crowd
const YAMA_VOTE_THROTTLE_MS = 1500;  // one counted vote/action per viewer per 1.5s
const YAMA_BRIBE_CHANCE = 0.7;       // a bribe works 70% of the time — never guaranteed
const YAMA_ROSE_GIFT_ID = 5655;      // Rose 🌹 — the 1-coin re-judge gift (same id as sim gifts)
const SQUID_FINISH_STEPS = 10;    // steps from the start line to the finish line (red light)
const SQUID_GLASS_PANELS = 8;     // panels to cross on the glass bridge
const SQUID_GREEN_MS = 5000;      // green light length
const SQUID_RED_MS = 3500;        // red light length
const SQUID_ROUND_MS = 180_000;   // max round length; leader wins on time
const SQUID_STEP_THROTTLE_MS = 1500; // one counted step/pick per viewer per 1.5s
const SQUID_PLAYERS_MAX = 24;     // players shown on the field
// Game List categories (v22; v24 adds 9 games → 24) — the menu groups the
// games into 6 categories. GAMELIST_ORDER is the vote order (1-24) and
// follows the category order, so the numbers read 1-24 down the menu.
const GAMELIST_CATEGORIES = [
  { key: 'duel', icon: '⚔️', name: '1v1 ဒိုင်း', color: '#ef4444', games: ['slap', 'stick'] },
  { key: 'team', icon: '👥', name: 'အသင်းတိုက်', color: '#3b82f6', games: ['tugofwar', 'battle', 'debate', 'tower', 'football'] },
  { key: 'race', icon: '🏁', name: 'ပြိုင်ပွဲ', color: '#f59e0b', games: ['race', 'marble', 'penalty', 'horse', 'stairs'] },
  { key: 'luck', icon: '🎲', name: 'ကံ + ရှင်သန်မှု', color: '#a855f7', games: ['chairs', 'squid', 'yama', 'snake', 'tightrope', 'tank'] },
  { key: 'mind', icon: '🧠', name: 'ဉာဏ် + ကတ်', color: '#22c55e', games: ['quiz', 'uno', 'math'] },
  { key: 'party', icon: '🎉', name: 'ပါတီ + ဆင့်ကဲ', color: '#ec4899', games: ['dance', 'evo', 'blob', 'pimple', 'flight'] },
];
const GAMELIST_ORDER = ['slap', 'stick', 'tugofwar', 'battle', 'debate', 'tower', 'football', 'race', 'marble', 'penalty', 'horse', 'stairs', 'chairs', 'squid', 'yama', 'snake', 'tightrope', 'tank', 'quiz', 'uno', 'math', 'dance', 'evo', 'blob', 'pimple', 'boss', 'flight']; // menu order = vote digits 1-27 (v27: flight #27)
// Dance Floor (ကခုန်ပွဲ): the chat IS the crowd. Any chat joins as a
// dancer; likes/comments fill the shared hype meter; at 100 the whole
// floor DROPs (nobody can buy it). A gift spotlights the giver (the floor
// dims around them) and grows their dancer one size tier.
const DANCE_PLAYERS_MAX = 24;
const DANCE_HYPE_MAX = 100;
const DANCE_DROP_MS = 4000;
const DANCE_SPOTLIGHT_MS = 10000;
const DANCE_ROUND_MS = 180_000;
// Marble Race (မာဘယ်ပြိုင်ပွဲ): every viewer races their own marble down
// the run. Marbles roll on their own (a tick every 700ms); a gift boosts
// your own marble, "banana" skids the leader, first to 100 wins.
const MARBLE_RACERS_MAX = 12;
const MARBLE_TICK_MS = 700;
const MARBLE_ROUND_MS = 90_000;
const MARBLE_WIN_POS = 100;
const MARBLE_BOOST_TICKS = 3;
const MARBLE_BANANA_DMG = 5;
// Evo Monster (မွန်းစတား): every viewer grows their own monster. Likes
// and comments bank XP; gifts bank 5 XP per coin. XP climbs the ladder
// Slime -> Goblin -> Orc -> Demon -> Demon Lord -> Legendary (fire / ice /
// storm / dark by viewer). Timed round — highest stage, then most XP, wins.
const EVO_MONSTERS_MAX = 24;
const EVO_XP_CHAT = 1;
const EVO_XP_LIKE = 1;
const EVO_XP_GIFT = 5;
const EVO_ROUND_MS = 120_000;
const EVO_STAGES = [
  { name: 'Slime', xp: 0, color: '#4ade80' },
  { name: 'Goblin', xp: 10, color: '#a3e635' },
  { name: 'Orc', xp: 30, color: '#f97316' },
  { name: 'Demon', xp: 60, color: '#ef4444' },
  { name: 'Demon Lord', xp: 100, color: '#a855f7' },
  { name: 'Legendary', xp: 160, color: '#facc15' },
];
const EVO_FORMS = ['🔥 မီး', '❄️ ရေ', '⛈️ မုန်တိုင်း', '🌑 အမှောင်'];
// Stick Fighters (တုတ်ဒိုင်း): 1v1 AUTO-duel ladder. The two fighters trade
// blows on their own every 1.2s; viewers power their fighter with gifts
// (banked HP + class upgrades fists -> sword -> gunslinger) and heal with
// likes. HP is NEVER reset on a win — the champion carries wounds into
// the next bout. Underdogs hit harder when out-tanked.
const STICK_HP = 100;
const STICK_HIT_MS = 1200;
const STICK_ROUND_MS = 120_000;
const STICK_QUEUE_MAX = 10;
const STICK_GIFT_HP = 10;
const STICK_LIKE_HEAL = 1;
const STICK_CLASSES = [
  { name: 'လက်သီး', banked: 0, dmg: 0 },
  { name: 'ဓား', banked: 50, dmg: 2 },
  { name: 'သေနတ်', banked: 150, dmg: 4 },
];
// Battle Arena (တိုက်ပွဲကွင်း): two teams auto-brawl. Viewers join Team A
// (red, "1") or Team B (blue, "2"); fighters trade blows on their own.
// A gift fires a barrage of random weapons on the enemy team (pistol 5 /
// rocket 12 / nuke 30); likes heal your own fighter. First to 10 kills,
// or most kills at 120s, wins the round.
const BATTLE_FIGHTERS_MAX = 12;
const BATTLE_HIT_MS = 1500;
const BATTLE_ROUND_MS = 120_000;
const BATTLE_KILLS_TO_WIN = 10;
const BATTLE_FIGHTER_HP = 50;
const BATTLE_GIFT_BARRAGE = 3;
const BATTLE_LIKE_HEAL = 2;

// ------------------------------------------------------- v24: horse racing —
// Gift-powered horse race (vamnguyen/tiktok-live-games, rebuilt in house
// style — his connection code is Euler-era, not used). 5 country lanes;
// comment 1-5 backs a horse; gifts push YOUR backed horse
// (dist = 5 + 3×√diamonds, the repo formula); likes +0.5 to the backed horse.
// Phases: waiting → countdown 10s → racing (max 120s) → finished → cooldown.
const HORSE_LANES = [
  { id: 'myanmar', name: 'မြန်မာ', flag: '🇲🇲', color: '#f59e0b' },
  { id: 'thailand', name: 'ထိုင်း', flag: '🇹🇭', color: '#3b82f6' },
  { id: 'vietnam', name: 'ဗီယက်နမ်', flag: '🇻🇳', color: '#ef4444' },
  { id: 'indonesia', name: 'အင်ဒိုနီးရှား', flag: '🇮🇩', color: '#22c55e' },
  { id: 'china', name: 'တရုတ်', flag: '🇨🇳', color: '#a855f7' },
];
const HORSE_COUNTDOWN_MS = 10_000;
const HORSE_ROUND_MS = 120_000;
const HORSE_WIN_POS = 100;
const HORSE_LIKE_PUSH = 0.5;
// Tower Battle (မျှော်စင်တိုက်ပွဲ): two towers, one front line. Comment 1/2
// picks a side; likes/gifts push the line toward the enemy tower.
const TOWER_ROUND_MS = 120_000;
const TOWER_COMMENT_PUSH = 2;
const TOWER_LIKE_PUSH = 1;
const TOWER_GIFT_PUSH = 5;
// Football Push (ဘောလုံးတွန်းပွဲ): one ball, two goals. Comment 1 pushes up
// (far goal), 2 pushes down (near goal); first to 3 goals wins.
const FOOTBALL_PUSH_CHAT = 2;
const FOOTBALL_LIKE_PUSH = 1;
const FOOTBALL_GIFT_PUSH = 5;
const FOOTBALL_GOALS_TO_WIN = 3;
const FOOTBALL_ROUND_MS = 120_000;
// Snake (မြွေ): the snake moves on its own; chat drops apples (grow + score)
// or bombs (shrink). Length 0 = the snake dies and the round ends.
const SNAKE_COLS = 8;
const SNAKE_ROWS = 15;
const SNAKE_TICK_MS = 500;
const SNAKE_ROUND_MS = 120_000;
const SNAKE_BOMB_MAX = 3;
// Math Race (သင်္ချာပြိုင်ပွဲ): 10 questions on the chalkboard, 4 options
// A/B/C/D, one answer per viewer per question, 15s each.
const MATH_QUESTIONS = 10;
const MATH_Q_MS = 15_000;
// Stair Climb 1000 (လှေကားတက် ၁၀၀၀): one shared climber; chat helps (up)
// or wrecks (down); likes/gifts push up. Reach 1000 before 180s.
const STAIRS_GOAL = 1000;
const STAIRS_ROUND_MS = 180_000;
const STAIRS_THROTTLE_MS = 1000;
// Tightrope (ကြိုးတန်းလမ်းလျှောက်): the walker crosses on his own; wind
// drifts the balance, chat steadies left/right, likes/gifts steady toward 0.
const TIGHTROPE_ROUND_MS = 120_000;
const TIGHTROPE_WIND_MS = 2000;
const TIGHTROPE_FALL = 50;
// Blob Brawl (ဘလော့ဗ်တိုက်ပွဲ): every chatter is a blob; lunges, likes and
// gift saws wear the others down. Last blob standing wins.
const BLOB_MAX = 12;
const BLOB_HP = 50;
const BLOB_HIT_DMG = 5;
const BLOB_GIFT_DMG = 10;
const BLOB_ROUND_MS = 120_000;
// Pimple Popper (ဝက်ခြံဖောက်ပွဲ): gifts grow pimples (max 24); comment
// "pop" pops one. Most pops in 120s wins.
const PIMPLE_MAX = 24;
const PIMPLE_ROUND_MS = 120_000;
const PIMPLE_THROTTLE_MS = 1000;
// Flight Boarding (လေယာဉ်စီးခြင်း, v27): ONE slow loop, no battle. Viewers type "me" / "စီး"
// to join the boarding queue; the queue boards one by one (every 3s) and gifts board instantly.
const FLIGHT_CAPACITY = 50;
const FLIGHT_BOARD_MS = 3000;
const FLIGHT_FINAL_CALL_MS = 8000;
const FLIGHT_NEXT_MS = 5000;
const FLIGHT_GIFT_BUSINESS = 50;
const FLIGHT_GIFT_LOUNGE = 200;
const FLIGHT_DESTINATIONS = [
  { name: 'Bali', nameMy: 'ဘာလီ' },
  { name: 'Rome', nameMy: 'ရုမ်း' },
  { name: 'Bangkok', nameMy: 'ဘန်ကောက်' },
  { name: 'Chiang Mai', nameMy: 'ချင်းမိုင်' },
  { name: 'Mandalay', nameMy: 'မန္တလေး' },
  { name: 'Singapore', nameMy: 'စင်ကာပူ' },
  { name: 'Tokyo', nameMy: 'တိုကျို' },
  { name: 'Paris', nameMy: 'ပဲရစ်' },
  { name: 'London', nameMy: 'လန်ဒန်' },
  { name: 'Seoul', nameMy: 'ဆိုးလ်' },
  { name: 'Hanoi', nameMy: 'ဟနွိုင်း' },
  { name: 'Yangon', nameMy: 'ရန်ကုန်' },
  { name: 'Phuket', nameMy: 'ဖူးခက်' },
  { name: 'Osaka', nameMy: 'အိုဆာကာ' },
  { name: 'Dubai', nameMy: 'ဒူဘိုင်း' },
  { name: 'Sydney', nameMy: 'ဆစ်ဒနီ' },
  { name: 'New York', nameMy: 'နယူးယောက်' },
];
// Tank Battle (တင့်ကားတိုက်ပွဲ, v25 — Livecade rebuild, house style):
// free-for-all tanks on a pitch arena. Join with "join"; tanks drive and
// fire on their own (1.5s tick); comment 1/ပစ်/fire fires your tank now;
// likes heal; gifts trigger diamond-tier power-ups (Livecade bottom bar).
// Last tank standing wins; time-up → most HP wins.
const TANK_PLAYERS_MAX = 12;
const TANK_HP = 100;
const TANK_TICK_MS = 1500;
const TANK_DUEL_TICK_MS = 1000; // finale: exactly 2 tanks left
const TANK_ROUND_MS = 120_000;
const TANK_SHOT_DMG_MIN = 5;
const TANK_SHOT_DMG_MAX = 12;
const TANK_FIRE_THROTTLE_MS = 1500;
const TANK_LIKE_HEAL = 1;
const TANK_LIKE_THROTTLE_MS = 2000;
const TANK_GIFT_HEAL = 20; // HP SURGE (<5 diamonds)
const TANK_POWER_SHOTS = 3; // POWER TANK (5-49): next 3 shots +bonus
const TANK_POWER_BONUS = 5;
const TANK_BLACKHOLE_DMG = 10; // BLACK HOLE (50-99): all enemies -10
const TANK_AIRSTRIKE_DMG = 30; // AIR STRIKE (>=100): one enemy -30
const TANK_COLORS = ['#ef4444', '#3b82f6', '#facc15', '#22c55e', '#a855f7', '#ec4899'];

// Boss Battle (ဘီလူး တိုက်ပွဲ, v26 — Team Alpha co-op rebuild, house style):
// ALL viewers attack ONE boss together. Like = 1 dmg; comment တိုက်/attack/
// ဖျား = 5 dmg; gifts = fireballs by diamond tier. Boss dies → MVP (top
// damager) → next boss Lv+1, more HP. Time-up with the boss alive = boss wins.
const BOSS_BASE_HP = 1000;
const BOSS_HP_PER_LEVEL = 500; // level L HP = 1000 + 500×(L-1)
const BOSS_ROUND_MS = 180_000;
const BOSS_LIKE_DMG = 1;
const BOSS_LIKE_THROTTLE_MS = 2000;
const BOSS_HIT_DMG = 5; // comment တိုက်/attack/ဖျား
const BOSS_HIT_THROTTLE_MS = 1500;
const BOSS_GIFT_DMG = [20, 50, 100, 200]; // tiers <5 / 5-49 / 50-99 / >=100

// Festival market (ဘုရားပွဲဈေး) snacks — 4 free, 2 coin-priced (the
// most-wanted only). Coins come from gifts (any scene), 5 per gift event.
// A coin-snack buyer gets the fancy look: gold outfit + crown.
const FESTIVAL_SNACKS = [
  { key: 'let-saung', num: 1, name: 'မုန့်လက်ဆောင်း', emoji: '🍜', cost: 0 },
  { key: 'banana-fry', num: 2, name: 'ငှက်ပျောကြော်', emoji: '🍌', cost: 0 },
  { key: 'shwe-kyi', num: 3, name: 'ရွှေကြည်', emoji: '🍮', cost: 0 },
  { key: 'mont-ti', num: 4, name: 'မုန့်တီ', emoji: '🍲', cost: 0 },
  { key: 'lone-gyi', num: 5, name: 'မုန့်လုံးကြီး', emoji: '👑', cost: 5 },
  { key: 'shwe-yin-aye', num: 6, name: 'ရွှေရင်အေး', emoji: '🥤', cost: 5 },
];
const FESTIVAL_COIN_PER_GIFT = 5;
const FESTIVAL_BOUGHT_MAX = 12;
// Interactive temple (တရားပွဲ 'hall' upgrade, from Livecade's temple
// idea via zane-tv/tiktok-live-temple-rpc — rebuilt in house style with a
// Myanmar golden pagoda + Buddha). Merit (ကုသိုလ်): Like = wooden fish
// +1, Follow/Share = big bell +10, gift = +5 per counted repeat. Comment
// "ဆုတောင်း" floats a prayer lantern with the wish; "ဗေဒင်" draws a
// fortune stick. Gift tiers by diamondCount: <5 lotus, 5-99 lamp + bell,
// >=100 golden-dragon ceremony.
const TEMPLE_MERIT_LIKE = 1;
const TEMPLE_MERIT_FOLLOW = 10;
const TEMPLE_MERIT_GIFT = 5;
const TEMPLE_LANTERN_MAX = 6;
const TEMPLE_LANTERN_LIFE_MS = 15000;
const TEMPLE_LANTERN_THROTTLE_MS = 5000;
const TEMPLE_FORTUNE_THROTTLE_MS = 30000;
const TEMPLE_FORTUNES = ['ကံကောင်းတယ် 🍀', 'စိတ်ချမ်းသာမယ် 🌸', 'သတိထားပါ ⚠️', 'အောင်မြင်မယ် 🏆', 'ချစ်ခင်သူတွေ ဝန်းရံမယ် 💛'];
// Virtual printer (ပရင်တာ scene, from idayrus/tiktok-virtual-printer-
// legacy — rebuilt in house style). Comment "print <text>" prints a
// paper that floats down the wall; a gift prints a golden paper.
const PRINTER_PAPERS_MAX = 12;
const PRINTER_TEXT_MAX = 24;
const PRINTER_THROTTLE_MS = 1500;
const PRINTER_PAPER_LIFE_MS = 25000;
// Engagement badges — per-player comment/like/share/gift counts, shown
// distinctly on the overlay (💬 ❤️ 🔁 🎁) in every game that draws figures.
const EMPTY_ENG = { chat: 0, like: 0, share: 0, gift: 0 };
const GAMELIST_VOTE_THROTTLE_MS = 1500; // one counted menu vote per viewer per 1.5s
// Musical Chairs (ထိုင်ခုံလုပွဲ): music plays 8-14s, then everyone has 5s
// to type "sit" — chairs = players - 1, so one player per round is out.
// Last one sitting wins; `sat` counts chairs a player has claimed (the
// time-up tiebreak). Likes: every 20 = Heart hop. Gift = Spotlight.
const CHAIRS_MUSIC_MIN_MS = 8000;
const CHAIRS_MUSIC_MAX_MS = 14000;
const CHAIRS_SIT_MS = 5000;
const CHAIRS_PLAYERS_MAX = 24;
const CHAIRS_ROUND_MS = 180_000;
const CHAIRS_HEART_HOP_LIKES = 20;
// Slap Arena (ပါးရိုက်ကွင်း): champion vs challenger, HP 100 each.
// Viewers back a side with "1" (champion) / "2" (challenger) — each slap
// hurts the OTHER side. "ရိုက်" slaps for your last-backed side. Like +1,
// gift +10 damage and +5 heal to your side. KO or timer decides; the
// winner keeps/takes the champion seat and the win streak.
const SLAP_HP = 100;
const SLAP_COMMENT_DMG = 5;
const SLAP_LIKE_DMG = 1;
const SLAP_GIFT_DMG = 10;
const SLAP_GIFT_HEAL = 5;
const SLAP_ROUND_MS = 120_000;
const SLAP_QUEUE_MAX = 10;
const SLAP_HIT_THROTTLE_MS = 1500;

const GAMES = {
  tugofwar: { key: 'tugofwar', name: 'ကြိုးဆွဲ', nameEn: 'Tug of War' },
  quiz: { key: 'quiz', name: 'ဉာဏ်စမ်း', nameEn: 'Quiz' },
  penalty: { key: 'penalty', name: 'ပင်နယ်တီ', nameEn: 'Penalty Shootout' },
  race: { key: 'race', name: 'ပြိုင်ပွဲ', nameEn: 'Race' },
  debate: { key: 'debate', name: 'စကားစစ်ထိုး', nameEn: 'Debate' },
  yama: { key: 'yama', name: 'ယမမင်း စီရင်ခန်း', nameEn: 'Yama Judgement' },
  squid: { key: 'squid', name: 'Squid Game — မီးနီ မီးစိမ်း', nameEn: 'Squid Game' },
  chairs: { key: 'chairs', name: 'ထိုင်ခုံလုပွဲ', nameEn: 'Musical Chairs' },
  slap: { key: 'slap', name: 'ပါးရိုက်ကွင်း', nameEn: 'Slap Arena' },
  dance: { key: 'dance', name: 'ကခုန်ပွဲ', nameEn: 'Dance Floor' },
  marble: { key: 'marble', name: 'မာဘယ်ပြိုင်ပွဲ', nameEn: 'Marble Race' },
  evo: { key: 'evo', name: 'မွန်းစတား', nameEn: 'Evo Monster' },
  stick: { key: 'stick', name: 'တုတ်ဒိုင်း', nameEn: 'Stick Fighters' },
  battle: { key: 'battle', name: 'တိုက်ပွဲကွင်း', nameEn: 'Battle Arena' },
  uno: { key: 'uno', name: 'ယူနို', nameEn: 'UNO' },
  horse: { key: 'horse', name: 'မြင်းပြိုင်ပွဲ', nameEn: 'Horse Racing' },
  tower: { key: 'tower', name: 'မျှော်စင်တိုက်ပွဲ', nameEn: 'Tower Battle' },
  football: { key: 'football', name: 'ဘောလုံးတွန်းပွဲ', nameEn: 'Football Push' },
  snake: { key: 'snake', name: 'မြွေ', nameEn: 'Snake' },
  math: { key: 'math', name: 'သင်္ချာပြိုင်ပွဲ', nameEn: 'Math Race' },
  stairs: { key: 'stairs', name: 'လှေကားတက် ၁၀၀၀', nameEn: 'Stair Climb 1000' },
  tightrope: { key: 'tightrope', name: 'ကြိုးတန်းလမ်းလျှောက်', nameEn: 'Tightrope' },
  blob: { key: 'blob', name: 'ဘလော့ဗ်တိုက်ပွဲ', nameEn: 'Blob Brawl' },
  pimple: { key: 'pimple', name: 'ဝက်ခြံဖောက်ပွဲ', nameEn: 'Pimple Popper' },
  tank: { key: 'tank', name: 'တင့်ကားတိုက်ပွဲ', nameEn: 'Tank Battle' },
  boss: { key: 'boss', name: 'ဘီလူးတိုက်ပွဲ', nameEn: 'Boss Battle' },
  flight: { key: 'flight', name: 'လေယာဉ်စီးခြင်း', nameEn: 'Flight Boarding' },
};

// Race types — one game ('race'), two modes picked on the dashboard.
const RACE_TYPES = {
  running: { key: 'running', name: 'အပြေး', nameEn: 'Running Race', emoji: '🏃' },
  swimming: { key: 'swimming', name: 'ရေကူး', nameEn: 'Swimming Race', emoji: '🏊' },
};

// ------------------------------------------- Premier League teams (2026-27)
// Verified 2026-11-29 (Wikipedia "2026–27 Premier League" + NBC): promoted
// Coventry City, Ipswich Town, Hull City; relegated West Ham, Burnley, Wolves.
// Crests: en.wikipedia fair-use SVGs — all 20 HEAD-checked HTTP 200.
// `color` = primary (panel tint), `light` = bright variant (text on dark).
const PL_TEAMS = [
  { id: 'arsenal', name: 'Arsenal', short: 'ARS', color: '#EF0107', light: '#ff6b6b', crest: 'https://upload.wikimedia.org/wikipedia/en/5/53/Arsenal_FC.svg' },
  { id: 'aston-villa', name: 'Aston Villa', short: 'AVL', color: '#670E36', light: '#e59ab5', crest: 'https://upload.wikimedia.org/wikipedia/en/9/9a/Aston_Villa_FC_new_crest.svg' },
  { id: 'bournemouth', name: 'Bournemouth', short: 'BOU', color: '#DA291C', light: '#ff7a6e', crest: 'https://upload.wikimedia.org/wikipedia/en/e/e5/AFC_Bournemouth_%282013%29.svg' },
  { id: 'brentford', name: 'Brentford', short: 'BRE', color: '#E30613', light: '#ff6b6b', crest: 'https://upload.wikimedia.org/wikipedia/en/2/2a/Brentford_FC_crest.svg' },
  { id: 'brighton', name: 'Brighton & Hove Albion', short: 'BHA', color: '#0057B8', light: '#5ea0e8', crest: 'https://upload.wikimedia.org/wikipedia/en/d/d0/Brighton_and_Hove_Albion_FC_crest.svg' },
  { id: 'chelsea', name: 'Chelsea', short: 'CHE', color: '#034694', light: '#5b8fd6', crest: 'https://upload.wikimedia.org/wikipedia/en/c/cc/Chelsea_FC.svg' },
  { id: 'coventry', name: 'Coventry City', short: 'COV', color: '#0083C9', light: '#a8d4f0', crest: 'https://upload.wikimedia.org/wikipedia/en/7/7b/Coventry_City_FC_crest.svg' },
  { id: 'crystal-palace', name: 'Crystal Palace', short: 'CRY', color: '#1B458F', light: '#6f97d8', crest: 'https://upload.wikimedia.org/wikipedia/en/a/a2/Crystal_Palace_FC_logo_%282022%29.svg' },
  { id: 'everton', name: 'Everton', short: 'EVE', color: '#003399', light: '#5b7fd6', crest: 'https://upload.wikimedia.org/wikipedia/en/7/7c/Everton_FC_logo.svg' },
  { id: 'fulham', name: 'Fulham', short: 'FUL', color: '#000000', light: '#f1f5f9', crest: 'https://upload.wikimedia.org/wikipedia/en/e/eb/Fulham_FC_%28shield%29.svg' },
  { id: 'hull', name: 'Hull City', short: 'HUL', color: '#F5A800', light: '#ffd166', crest: 'https://upload.wikimedia.org/wikipedia/en/5/54/Hull_City_A.F.C._logo.svg' },
  { id: 'ipswich', name: 'Ipswich Town', short: 'IPS', color: '#0033A0', light: '#5b7fe8', crest: 'https://upload.wikimedia.org/wikipedia/en/4/43/Ipswich_Town.svg' },
  { id: 'leeds', name: 'Leeds United', short: 'LEE', color: '#FFCD00', light: '#ffe066', crest: 'https://upload.wikimedia.org/wikipedia/en/5/54/Leeds_United_F.C._logo.svg' },
  { id: 'liverpool', name: 'Liverpool', short: 'LIV', color: '#C8102E', light: '#ff6b7a', crest: 'https://upload.wikimedia.org/wikipedia/en/0/0c/Liverpool_FC.svg' },
  { id: 'man-city', name: 'Manchester City', short: 'MCI', color: '#6CABDD', light: '#a8d4f0', crest: 'https://upload.wikimedia.org/wikipedia/en/e/eb/Manchester_City_FC_badge.svg' },
  { id: 'man-utd', name: 'Manchester United', short: 'MUN', color: '#DA291C', light: '#ff7a6e', crest: 'https://upload.wikimedia.org/wikipedia/en/7/7a/Manchester_United_FC_crest.svg' },
  { id: 'newcastle', name: 'Newcastle United', short: 'NEW', color: '#241F20', light: '#e2e8f0', crest: 'https://upload.wikimedia.org/wikipedia/en/8/87/Newcastle_United_FC_2026_crest.svg' },
  { id: 'forest', name: 'Nottingham Forest', short: 'NFO', color: '#DD0000', light: '#ff6b6b', crest: 'https://upload.wikimedia.org/wikipedia/en/e/e5/Nottingham_Forest_F.C._logo.svg' },
  { id: 'sunderland', name: 'Sunderland', short: 'SUN', color: '#EB172B', light: '#ff6b7a', crest: 'https://upload.wikimedia.org/wikipedia/en/7/77/Logo_Sunderland.svg' },
  { id: 'spurs', name: 'Tottenham Hotspur', short: 'TOT', color: '#132257', light: '#7d8fc9', crest: 'https://upload.wikimedia.org/wikipedia/en/b/b4/Tottenham_Hotspur.svg' },
];

// Resolve a dashboard team pick into the display config the overlay draws.
// sel = { preset, name?, logo? } — name/logo override the preset when given.
function teamInitials(name, fallback) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return fallback;
  return parts.map((w) => w[0]).join('').slice(0, 3).toUpperCase();
}
function resolveTeam(sel, fallback) {
  const base = PL_TEAMS.find((t) => t.id === sel?.preset) || fallback || PL_TEAMS[0];
  const name = (sel?.name || '').trim() || base.name;
  const custom = name !== base.name;
  const customLogo = (sel?.logo || '').trim();
  return {
    preset: base.id,
    name,
    short: custom ? teamInitials(name, base.short) : base.short,
    initials: custom ? teamInitials(name, base.short) : base.short,
    color: base.color,
    light: base.light,
    logo: customLogo || base.crest || base.logo,
    customName: custom ? name : '',
    customLogo,
  };
}

// ------------------------------------------------- debate (စကားစစ်ထိုး) ---
// Player mode: 12 stars, photos shipped locally (public/assets/players/,
// 500px, downloaded from Wikipedia 2026-11-29). Team mode: 5 leagues —
// Premier reuses PL_TEAMS; the other 4 leagues have 8 clubs each, crests
// = Wikipedia 330px PNG renders, all HEAD-checked HTTP 200 on 2026-11-29.
// Display names: players show their Burmese name (မက်ဆီ, ရိုနယ်ဒို, …),
// teams show their English club name (same as tug-of-war).
const DEBATE_PLAYERS = [
  { id: 'messi', name: 'Lionel Messi', nameMy: 'မက်ဆီ', photo: '/assets/players/messi.jpg' },
  { id: 'ronaldo', name: 'Cristiano Ronaldo', nameMy: 'ရိုနယ်ဒို', photo: '/assets/players/ronaldo.jpg' },
  { id: 'mbappe', name: 'Kylian Mbappé', nameMy: 'အမ်ဘာပေ', photo: '/assets/players/mbappe.jpg' },
  { id: 'haaland', name: 'Erling Haaland', nameMy: 'ဟာလန်း', photo: '/assets/players/haaland.jpg' },
  { id: 'neymar', name: 'Neymar', nameMy: 'နေမာ', photo: '/assets/players/neymar.jpg' },
  { id: 'lewandowski', name: 'Robert Lewandowski', nameMy: 'လီဝန်ဒေါစကီး', photo: '/assets/players/lewandowski.jpg' },
  { id: 'salah', name: 'Mohamed Salah', nameMy: 'ဆာလာ', photo: '/assets/players/salah.jpg' },
  { id: 'debruyne', name: 'Kevin De Bruyne', nameMy: 'ဒီဘရိုင်း', photo: '/assets/players/debruyne.jpg' },
  { id: 'bellingham', name: 'Jude Bellingham', nameMy: 'ဘယ်လင်ဟမ်', photo: '/assets/players/bellingham.jpg' },
  { id: 'vinicius', name: 'Vinícius Júnior', nameMy: 'ဗင်နီစီးယပ်စ်', photo: '/assets/players/vinicius.jpg' },
  { id: 'kane', name: 'Harry Kane', nameMy: 'ကိန်း', photo: '/assets/players/kane.jpg' },
  { id: 'yamal', name: 'Lamine Yamal', nameMy: 'ယာမယ်', photo: '/assets/players/yamal.jpg' },
];
const DEBATE_LEAGUES = {
  premier: PL_TEAMS.map((t) => ({ id: t.id, name: t.name, short: t.short, crest: t.crest })),
  'serie-a': [
    { id: 'inter', name: 'Inter Milan', short: 'INT', crest: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/0/05/FC_Internazionale_Milano_2021.svg/330px-FC_Internazionale_Milano_2021.svg.png' },
    { id: 'milan', name: 'AC Milan', short: 'MIL', crest: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d0/Logo_of_AC_Milan.svg/330px-Logo_of_AC_Milan.svg.png' },
    { id: 'juventus', name: 'Juventus FC', short: 'JUV', crest: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/e/ed/Juventus_FC_-_logo_black_%28Italy%2C_2020%29.svg/330px-Juventus_FC_-_logo_black_%28Italy%2C_2020%29.svg.png' },
    { id: 'napoli', name: 'SSC Napoli', short: 'NAP', crest: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/4/4d/SSC_Napoli_2025_%28white_and_azure%29.svg/330px-SSC_Napoli_2025_%28white_and_azure%29.svg.png' },
    { id: 'roma', name: 'AS Roma', short: 'ROM', crest: 'https://thumb.wikimedia.org/wikipedia/en/thumb/f/f7/AS_Roma_logo_%282017%29.svg/330px-AS_Roma_logo_%282017%29.svg.png' },
    { id: 'lazio', name: 'SS Lazio', short: 'LAZ', crest: 'https://thumb.wikimedia.org/wikipedia/en/thumb/c/ce/S.S._Lazio_badge.svg/330px-S.S._Lazio_badge.svg.png' },
    { id: 'atalanta', name: 'Atalanta BC', short: 'ATA', crest: 'https://thumb.wikimedia.org/wikipedia/en/thumb/f/f2/Atalanta_BC_new_logo.svg/330px-Atalanta_BC_new_logo.svg.png' },
    { id: 'fiorentina', name: 'ACF Fiorentina', short: 'FIO', crest: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/8/8c/ACF_Fiorentina_-_logo_%28Italy%2C_2022%29.svg/330px-ACF_Fiorentina_-_logo_%28Italy%2C_2022%29.svg.png' },
  ],
  laliga: [
    { id: 'real-madrid', name: 'Real Madrid CF', short: 'RMA', crest: 'https://thumb.wikimedia.org/wikipedia/en/thumb/5/56/Real_Madrid_CF.svg/330px-Real_Madrid_CF.svg.png' },
    { id: 'barcelona', name: 'FC Barcelona', short: 'BAR', crest: 'https://thumb.wikimedia.org/wikipedia/en/thumb/4/47/FC_Barcelona_%28crest%29.svg/330px-FC_Barcelona_%28crest%29.svg.png' },
    { id: 'atletico', name: 'Atlético Madrid', short: 'ATM', crest: 'https://thumb.wikimedia.org/wikipedia/en/thumb/f/f9/Atletico_Madrid_Logo_2024.svg/330px-Atletico_Madrid_Logo_2024.svg.png' },
    { id: 'sevilla', name: 'Sevilla FC', short: 'SEV', crest: 'https://thumb.wikimedia.org/wikipedia/en/thumb/3/3b/Sevilla_FC_logo.svg/330px-Sevilla_FC_logo.svg.png' },
    { id: 'valencia', name: 'Valencia CF', short: 'VAL', crest: 'https://thumb.wikimedia.org/wikipedia/en/thumb/c/ce/Valenciacf.svg/330px-Valenciacf.svg.png' },
    { id: 'sociedad', name: 'Real Sociedad', short: 'RSO', crest: 'https://thumb.wikimedia.org/wikipedia/en/thumb/f/f1/Real_Sociedad_logo.svg/330px-Real_Sociedad_logo.svg.png' },
    { id: 'bilbao', name: 'Athletic Bilbao', short: 'ATH', crest: 'https://thumb.wikimedia.org/wikipedia/en/thumb/9/98/Club_Athletic_Bilbao_logo.svg/330px-Club_Athletic_Bilbao_logo.svg.png' },
    { id: 'villarreal', name: 'Villarreal CF', short: 'VIL', crest: 'https://thumb.wikimedia.org/wikipedia/en/thumb/b/b9/Villarreal_CF_logo-en.svg/330px-Villarreal_CF_logo-en.svg.png' },
  ],
  bundesliga: [
    { id: 'bayern', name: 'FC Bayern Munich', short: 'BAY', crest: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/8/8d/FC_Bayern_M%C3%BCnchen_logo_%282024%29.svg/330px-FC_Bayern_M%C3%BCnchen_logo_%282024%29.svg.png' },
    { id: 'dortmund', name: 'Borussia Dortmund', short: 'BVB', crest: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/6/67/Borussia_Dortmund_logo.svg/330px-Borussia_Dortmund_logo.svg.png' },
    { id: 'leverkusen', name: 'Bayer 04 Leverkusen', short: 'B04', crest: 'https://thumb.wikimedia.org/wikipedia/en/thumb/5/59/Bayer_04_Leverkusen_logo.svg/330px-Bayer_04_Leverkusen_logo.svg.png' },
    { id: 'leipzig', name: 'RB Leipzig', short: 'RBL', crest: 'https://thumb.wikimedia.org/wikipedia/en/thumb/0/04/RB_Leipzig_2014_logo.svg/330px-RB_Leipzig_2014_logo.svg.png' },
    { id: 'frankfurt', name: 'Eintracht Frankfurt', short: 'SGE', crest: 'https://thumb.wikimedia.org/wikipedia/en/thumb/7/7e/Eintracht_Frankfurt_crest.svg/330px-Eintracht_Frankfurt_crest.svg.png' },
    { id: 'stuttgart', name: 'VfB Stuttgart', short: 'VFB', crest: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/e/eb/VfB_Stuttgart_1893_Logo.svg/330px-VfB_Stuttgart_1893_Logo.svg.png' },
    { id: 'wolfsburg', name: 'VfL Wolfsburg', short: 'WOB', crest: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c5/VfL_Wolfsburg_logo_2026.svg/330px-VfL_Wolfsburg_logo_2026.svg.png' },
    { id: 'gladbach', name: 'Borussia Mönchengladbach', short: 'BMG', crest: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/8/81/Borussia_M%C3%B6nchengladbach_logo.svg/330px-Borussia_M%C3%B6nchengladbach_logo.svg.png' },
  ],
  'ligue-1': [
    { id: 'psg', name: 'Paris Saint-Germain FC', short: 'PSG', crest: 'https://thumb.wikimedia.org/wikipedia/en/thumb/a/a7/Paris_Saint-Germain_F.C..svg/330px-Paris_Saint-Germain_F.C..svg.png' },
    { id: 'marseille', name: 'Olympique de Marseille', short: 'OM', crest: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/4/4f/Olympique_de_Marseille_2026_logo.svg/330px-Olympique_de_Marseille_2026_logo.svg.png' },
    { id: 'monaco', name: 'AS Monaco FC', short: 'ASM', crest: 'https://thumb.wikimedia.org/wikipedia/en/thumb/c/cf/LogoASMonacoFC2021.svg/330px-LogoASMonacoFC2021.svg.png' },
    { id: 'lyon', name: 'Olympique Lyonnais', short: 'OL', crest: 'https://thumb.wikimedia.org/wikipedia/en/thumb/1/1c/Olympique_Lyonnais_logo.svg/330px-Olympique_Lyonnais_logo.svg.png' },
    { id: 'lille', name: 'Lille OSC', short: 'LOSC', crest: 'https://thumb.wikimedia.org/wikipedia/en/thumb/3/3f/Lille_OSC_2018_logo.svg/330px-Lille_OSC_2018_logo.svg.png' },
    { id: 'nice', name: 'OGC Nice', short: 'OGCN', crest: 'https://thumb.wikimedia.org/wikipedia/en/thumb/2/2e/OGC_Nice_logo.svg/330px-OGC_Nice_logo.svg.png' },
    { id: 'rennes', name: 'Stade Rennais FC', short: 'SRFC', crest: 'https://thumb.wikimedia.org/wikipedia/en/thumb/9/9e/Stade_Rennais_FC.svg/330px-Stade_Rennais_FC.svg.png' },
    { id: 'lens', name: 'RC Lens', short: 'RCL', crest: 'https://thumb.wikimedia.org/wikipedia/en/thumb/c/cc/RC_Lens_logo.svg/330px-RC_Lens_logo.svg.png' },
  ],
};
const DEBATE_LEAGUE_NAMES = {
  premier: 'Premier League', 'serie-a': 'Serie A', laliga: 'LaLiga',
  bundesliga: 'Bundesliga', 'ligue-1': 'Ligue 1',
};

// Resolve a dashboard debate pick into the display config the overlay draws.
// sel = { preset, name?, photo? } — name/photo override the preset when given.
function resolveDebateSide(sel, fallback, mode, league) {
  const list = mode === 'team' ? (DEBATE_LEAGUES[league] || DEBATE_LEAGUES.premier) : DEBATE_PLAYERS;
  const base = list.find((o) => o.id === sel?.preset) || fallback || list[0];
  const customName = (sel?.name || '').trim();
  const customPhoto = (sel?.photo || '').trim();
  if (mode === 'team') {
    const name = customName || base.name;
    return {
      kind: 'team', preset: base.id, name, nameEn: base.name,
      short: customName ? teamInitials(name, base.short) : base.short,
      initials: customName ? teamInitials(name, base.short) : base.short,
      photo: '', logo: customPhoto || base.crest,
      customName: customName ? name : '', customPhoto,
    };
  }
  const name = customName || base.nameMy || base.name;
  return {
    kind: 'player', preset: base.id, name, nameEn: base.name,
    short: customName ? teamInitials(name, base.id.toUpperCase()) : base.nameMy || base.name,
    initials: customName ? teamInitials(name, base.id.toUpperCase()) : (base.nameMy || base.name).slice(0, 2),
    photo: customPhoto || base.photo, logo: '',
    customName: customName ? name : '', customPhoto,
  };
}

// ------------------------------------------------------- quiz questions ---
// 10 built-in general-knowledge questions in Burmese (easy + fun).
const QUIZ_QUESTIONS = [
  { q: 'မြန်မာနိုင်ငံ၏ မြို့တော်မှာ မည်သည့်မြို့ဖြစ်သနည်း?', options: ['ရန်ကုန်', 'မန္တလေး', 'နေပြည်တော်', 'မော်လမြိုင်'], correct: 2 },
  { q: 'ကမ္ဘာ့အကြီးဆုံး သမုဒ္ဒရာမှာ မည်သည့်သမုဒ္ဒရာဖြစ်သနည်း?', options: ['အတ္တလန္တိတ်', 'အိန္ဒိယ', 'ပစိဖိတ်', 'အာတိတ်'], correct: 2 },
  { q: 'တစ်နှစ်မှာ ရက်ပေါင်း မည်မျှရှိသနည်း?', options: ['၃၆၀ ရက်', '၃၆၅ ရက်', '၃၆၆ ရက်', '၃၅၄ ရက်'], correct: 1 },
  { q: 'မြန်မာ့ရိုးရာ သင်္ကြန်ပွဲတော်ကို မည်သည့်လတွင် ကျင်းပသနည်း?', options: ['ဇန်နဝါရီ', 'မတ်', 'ဧပြီ', 'ဒီဇင်ဘာ'], correct: 2 },
  { q: 'ရေမှာ အအေးဆုံး အပူချိန်မှာ ရေခဲမှတ် မည်မျှဖြစ်သနည်း?', options: ['၀ ဒီဂရီ စင်တီဂရိတ်', '၁၀ ဒီဂရီ', '၃၂ ဒီဂရီ', '-၁၀ ဒီဂရီ'], correct: 0 },
  { q: 'ဘောလုံးပွဲတစ်ပွဲမှာ တစ်ဖက်အသင်း ကစားသမား မည်မျှပါဝင်သနည်း?', options: ['၉ ယောက်', '၁၀ ယောက်', '၁၁ ယောက်', '၁၂ ယောက်'], correct: 2 },
  { q: 'မြန်မာနိုင်ငံ၏ အရှည်ဆုံး မြစ်မှာ မည်သည့်မြစ်ဖြစ်သနည်း?', options: ['ချင်းတွင်းမြစ်', 'ဧရာဝတီမြစ်', 'သံလွင်မြစ်', 'စစ်တောင်းမြစ်'], correct: 1 },
  { q: 'သံလိုက်အိမ်မြှောင်က မြောက်အရပ်ကို အမြဲညွှန်ပြသည်။ ဟုတ်သလား၊ မဟုတ်သလား?', options: ['ဟုတ်သည်', 'မဟုတ်ပါ'], correct: 0, _two: true },
  { q: 'လူတစ်ဦး၏ နှလုံးသည် တစ်မိနစ်လျှင် ပျမ်းမျှ မည်မျှ ခုန်သနည်း?', options: ['၃၀-၄၀ ကြိမ်', '၆၀-၁၀၀ ကြိမ်', '၁၂၀-၁၅၀ ကြိမ်', '၂၀၀ ကြိမ်'], correct: 1 },
  { q: 'ကမ္ဘာ့အမြင့်ဆုံး တောင်မှာ မည်သည့်တောင်ဖြစ်သနည်း?', options: ['K2', 'အဲဗာရက်စ်', 'ကင်ချန်ဂျွန်းဂါး', 'မတ်တာဟွန်း'], correct: 1 },
];
// NOTE: question 8 has only 2 options — the overlay pads missing options with "—".

// ------------------------------------------------- dhamma questions (တရားတော်) ---
// 12 basic Buddhist-teaching questions in Burmese (easy level, general audience).
const DHAMMA_QUESTIONS = [
  { q: 'ဗုဒ္ဓဘာသာမှာ သရဏဂုံ သုံးပါးက ဘာတွေလဲ?', options: ['ဘုရား၊ တရား၊ သံဃာ', 'ဒါန၊ သီလ၊ ဘာဝနာ', 'သတိ၊ သမာဓိ၊ ပညာ', 'မေတ္တာ၊ ကရုဏာ၊ မုဒိတာ'], correct: 0 },
  { q: 'ငါးပါးသီလမှာ ပထမဆုံးသီလက ဘာလဲ?', options: ['သူတစ်ပါးပစ္စည်း မခိုးခြင်း', 'သူ့အသက်ကို မသတ်ခြင်း', 'လိမ်လည်မပြောခြင်း', 'သေရည်မသောက်ခြင်း'], correct: 1 },
  { q: 'ဗုဒ္ဓမြတ်စွာဘုရား ဖွားမြင်တော်မူရာ နေရာက ဘယ်မှာလဲ?', options: ['ဗုဒ္ဓဂယာ', 'လုမ္ဗိနီ', 'သာရနတ်', 'ကုသိနာရုံ'], correct: 1 },
  { q: 'ဗုဒ္ဓဘာသာဝင်တို့ အလေးထားတဲ့ ဒါနမှာ အမြတ်ဆုံးဒါနက ဘာလဲ?', options: ['သင်္ကန်းဒါန', 'ဆွမ်းဒါန', 'တရားဒါန', 'ဆေးဒါန'], correct: 2 },
  { q: 'သစ္စာလေးပါးမှာ ပထမဆုံးက ဘာလဲ?', options: ['ဒုက္ခသစ္စာ', 'နိရောဓသစ္စာ', 'မဂ္ဂသစ္စာ', 'သမုဒယသစ္စာ'], correct: 0 },
  { q: 'ဗုဒ္ဓမြတ်စွာဘုရား ပရိနိဗ္ဗာန်ပြုတော်မူရာ နေရာက ဘယ်မှာလဲ?', options: ['လုမ္ဗိနီ', 'ဗုဒ္ဓဂယာ', 'သာရနတ်', 'ကုသိနာရုံ'], correct: 3 },
  { q: 'မင်္ဂလသုတ်မှာ ပထမဆုံး မင်္ဂလာက ဘာလဲ?', options: ['လူမိုက်တို့နှင့် မပေါင်းဖော်ခြင်း', 'ပညာရှိတို့ကို မှီဝဲခြင်း', 'မိဘကို လုပ်ကျွေးခြင်း', 'တရားနာခြင်း'], correct: 0 },
  { q: 'ဗုဒ္ဓဘာသာမှာ "ကံ" (ကမ္မ) ဆိုတာ ဘာကို ဆိုလိုသနည်း?', options: ['ကံကြမ္မာ အတိုင်းသာ ဖြစ်ခြင်း', 'ကိုယ်ပြုတဲ့ ကောင်းမှု / မကောင်းမှု', 'နတ်တို့ စီမံခြင်း', 'အတိတ်ဘဝ အကြွေး'], correct: 1 },
  { q: 'သတိပဋ္ဌာန် လေးပါးမှာ ပါဝင်တာ မဟုတ်တာက ဘာလဲ?', options: ['ကာယာနုပဿနာ', 'ဝေဒနာနုပဿနာ', 'စိတ္တာနုပဿနာ', 'ဒါနာနုပဿနာ'], correct: 3 },
  { q: 'ဗုဒ္ဓမြတ်စွာဘုရား ဘုရားဖြစ်တော်မူရာ နေရာက ဘယ်မှာလဲ?', options: ['လုမ္ဗိနီ', 'ဗုဒ္ဓဂယာ', 'သာရနတ်', 'ရာဇဂြိုဟ်'], correct: 1 },
  { q: 'မေတ္တာဘာဝနာ ပွားများခြင်းရဲ့ အကျိုးက ဘာလဲ?', options: ['ငွေကြေးချမ်းသာခြင်း', 'စိတ်အေးချမ်းပြီး လူချစ်လူခင်များခြင်း', 'အသက်ရှည်ခြင်း', 'ဉာဏ်ပညာ တိုးပွားခြင်း'], correct: 1 },
  { q: 'ဥပုသ်သီလ (၈ ပါးသီလ) ကို ဘယ်နေ့တွေမှာ စောင့်ထိန်းလေ့ရှိသနည်း?', options: ['နေ့တိုင်း', 'လပြည့် / လကွယ် ဥပုသ်နေ့များ', 'မွေးနေ့များ', 'နှစ်သစ်ကူးနေ့'], correct: 1 },
];

const CUSTOM_QUESTIONS = []; // added from the dashboard at runtime

// ------------------------------------------------------------- bot names ---
const BOT_NAMES = [
  'မောင်မောင်', 'စိုးစိုး', 'အောင်အောင်', 'ထွန်းထွန်း', 'ကျော်ကျော်',
  'မမ', 'သဲသဲ', 'ပိုပို', 'နန်းနန်း', 'ခိုင်ခိုင်',
  'ဇော်ဇော်', 'ဖြိုးဖြိုး', 'အေးအေး', 'လင်းလင်း', 'သူသူ',
];
const BOT_COLORS = ['#f87171', '#fb923c', '#facc15', '#4ade80', '#38bdf8', '#a78bfa', '#f472b6', '#2dd4bf'];

// ------------------------------------------------------------------ state ---
const state = {
  startedAt: Date.now(),
  connection: { status: 'offline', username: DEFAULT_USERNAME, roomId: null, viewerCount: 0, error: null },
  sim: SIM_DEFAULT,
  scene: 'hall', // 'hall' | 'bar' | 'club' | 'protest' | 'game' — hall is the default lobby
  ratio: '9:16', // overlay target ratio — dashboard pick; games are designed 9:16 portrait, 16:9 pillarboxes the stage
  game: 'tugofwar',
  // Shared joiner system for ALL scenes: first-seen order, newest last, max 24 shown.
  audience: { list: [], total: 0 },
  music: { enabled: true, loop: 'chill', customUrl: '', volume: 35, source: 'loop', tracks: ['', '', '', '', ''], playlistLoop: true }, // background music for ALL scenes/games (default ON)
  templeAudio: { enabled: true, url: '', filename: '', volume: 60 }, // Dhamma / Temple scene loop audio
  round: { active: false, phase: 'idle', startedAt: null, endsAt: null, roundNo: 0 },
  tug: { pos: 0, team1: [], team2: [], score: { t1: 0, t2: 0 }, winner: null },
  teams: { t1: resolveTeam({ preset: 'arsenal' }), t2: resolveTeam({ preset: 'man-city' }) },
  hype: { active: false, startedAt: null }, // pre-match VS screen before a tug round
  announcer: { enabled: true, voiceId: 'nilar', voice: null, welcomeGreet: true, commentReader: false, sfxEnabled: true }, // Burmese announcer: voiceId picked on dashboard; voice = overlay-reported {mode, voice}
  quiz: { category: 'general', qIndex: -1, question: null, answers: {}, scores: [], phase: 'idle', correctCount: 0, totalAnswers: 0 },
  penalty: { shooters: {}, scores: [], phase: 'idle', lastShot: null },
  race: { type: 'running', positions: [0, 0, 0, 0, 0], supporters: [[], [], [], [], []], winner: null, phase: 'idle' },
  debate: {
    mode: 'player', league: 'premier',
    sideA: resolveDebateSide({ preset: 'messi' }, null, 'player', 'premier'),
    sideB: resolveDebateSide({ preset: 'ronaldo' }, null, 'player', 'premier'),
    title: 'ဘယ်သူက ပိုတော်လဲ?',
    minutes: 60,
    votes: { a: 0, b: 0 },
    phase: 'idle', // idle | voting | finished
    winner: null, // 'a' | 'b' | null (tie)
  },
  // Yama Judgement (ယမမင်း စီရင်ခန်း): viewers queue as souls; Yama judges
  // one soul at a time. phase: idle | judging | revealed.
  yama: {
    queue: [], // [{uid, nickname}] souls waiting to be judged
    current: null, // {uid, nickname} soul standing on the platform
    heaven: [], // nicknames in Heaven (cap YAMA_CROWD_MAX)
    hell: [], // nicknames in Hell (cap YAMA_CROWD_MAX)
    heavenScore: 0, hellScore: 0, // cumulative totals (never capped)
    votes: { heaven: 0, hell: 0 }, // votes on the current soul
    bribes: 0, // distinct bribers on the current soul
    judgeSecs: YAMA_JUDGE_SECS,
    phase: 'idle',
    verdict: null, // 'heaven' | 'hell' | null
    bribeWorked: null, // true/false after a bribed verdict, else null
    judgeEndsAt: null,
  },
  // Squid Game: two modes on one field. Red Light Green Light — comment "1"
  // steps forward on green, moving on red gets you shot (eliminated); first
  // to 10 steps wins. Glass Bridge — comment L/R per panel; the wrong side
  // shatters (eliminated); first across 8 panels wins. Likes step +1 on
  // green, gifts step +2 on green; neither moves you on red or on glass.
  squid: {
    mode: 'redlight', // 'redlight' | 'glass'
    players: [], // [{uid, nickname, pos, out, lastPick}] pos = steps (redlight) or panels crossed (glass)
    light: 'green', // redlight: 'green' | 'red'
    lightEndsAt: null,
    glass: [], // 'L' | 'R' per panel — the SAFE side; NEVER serialized (answers!)
    revealed: [], // [{panel, side}] panels whose safe side is already known
    winner: null, // uid
    phase: 'idle', // idle | playing | finished
  },
  // Interactive Game List (menu scene): viewers vote 1-24 for the next game.
  // Votes reset every time the menu opens.
  gamelist: { votes: { slap: 0, stick: 0, tugofwar: 0, battle: 0, debate: 0, tower: 0, football: 0, race: 0, marble: 0, penalty: 0, horse: 0, stairs: 0, chairs: 0, squid: 0, yama: 0, snake: 0, tightrope: 0, tank: 0, boss: 0, quiz: 0, uno: 0, math: 0, dance: 0, evo: 0, blob: 0, pimple: 0, flight: 0 } },
  // Musical Chairs: players walk while the music plays; when it stops,
  // "sit" claims one of (alive - 1) chairs. `sat` = chairs claimed (the
  // time-up tiebreak). `hearts` counts likes toward the next Heart hop.
  chairs: {
    players: [], // [{uid, nickname, seated, out, sat}]
    chairs: 0, // chairs on the floor this round (= alive - 1)
    round: 0, // music rounds played in this game
    phase: 'idle', // idle | music | sit | finished
    winner: null, // uid
    musicEndsAt: null,
    sitEndsAt: null,
    hearts: 0,
  },
  // Slap Arena: champion (with win streak) vs challenger, HP 100 each.
  // Viewers back 'champ' or 'chall' — their slaps hurt the OTHER side.
  slap: {
    champion: null, // {uid, nickname, streak}
    challenger: null, // {uid, nickname}
    queue: [], // [{uid, nickname}] waiting challengers, max 10
    hp: { champ: SLAP_HP, chall: SLAP_HP },
    phase: 'idle', // idle | fighting | finished
    winner: null, // {side, uid, nickname}
    roundEndsAt: null,
  },
  // Dance Floor: the chat IS the crowd. `dancers` = viewers on the floor
  // (size 1-3, spotlight = the gifted dancer the floor dims around).
  // `hype` 0-100 fills from every like/comment; at 100 the DROP fires.
  dance: {
    dancers: [], // [{uid, nickname, size, spotlight}]
    hype: 0, // shared hype meter, 0-100
    drop: false, // DROP active (whole floor goes off)
    dropEndsAt: null,
    spotlightUid: null, // uid of the current spotlight dancer
    spotlightEndsAt: null,
    phase: 'idle', // idle | party | finished
    roundEndsAt: null,
  },
  // Marble Race: every viewer races their own marble. `pos` 0-100 advances
  // on the server tick; `boost` = remaining boosted ticks (gift). The
  // leader is the marble furthest ahead (banana skids them back 5).
  marble: {
    racers: [], // [{uid, nickname, pos, boost, out}]
    phase: 'idle', // idle (lobby, joins open) | racing | finished
    winner: null, // uid
    roundEndsAt: null,
  },
  // Evo Monster: every viewer grows their own monster. `xp` banks from
  // chat/likes/gifts; `stage` 0-5 is derived from xp; `form` 0-3 is the
  // Legendary form (fire / ice / storm / dark) for stage 5.
  evo: {
    monsters: [], // [{uid, nickname, xp, stage, form}]
    phase: 'idle', // idle | arena | finished
    winner: null, // uid
    roundEndsAt: null,
  },
  // Stick Fighters: 1v1 AUTO-duel ladder. Fighters trade blows on their
  // own; gifts bank HP (and upgrade the class) onto a fighter, likes heal.
  // `banked` = total gift HP banked (class thresholds); HP is NEVER reset
  // on a win — the champion carries wounds into the next bout.
  stick: {
    champion: null, // {uid, nickname, hp, maxHp, banked, streak, cls}
    challenger: null, // {uid, nickname, hp, maxHp, banked, cls}
    queue: [], // [{uid, nickname}] waiting fighters, max 10
    phase: 'idle', // idle | fighting | finished
    winner: null, // {side, uid, nickname}
    roundEndsAt: null,
  },
  // Battle Arena: two teams auto-brawl. Fighters trade blows on their own;
  // a gift fires a barrage of random weapons on the enemy team; likes heal
  // your own fighter. First to 10 kills, or most kills at 120s, wins.
  battle: {
    teamA: [], // [{uid, nickname, hp, maxHp}] red side
    teamB: [], // [{uid, nickname, hp, maxHp}] blue side
    kills: { a: 0, b: 0 },
    phase: 'idle', // idle | brawl | finished
    winner: null, // 'a' | 'b' | null (draw)
    roundEndsAt: null,
  },
  // v24 — Horse Racing: 5 country lanes. `pos` 0-100 per lane; `backers`
  // counts the viewers backing each lane (their gifts push that horse).
  horse: {
    lanes: HORSE_LANES.map((l) => ({ ...l, pos: 0, backers: 0 })),
    phase: 'idle', // idle | countdown | racing | finished
    winner: null, // lane index 0-4
    roundEndsAt: null,
  },
  // v24 — Tower Battle: one front line, pos 0-100 (50 = middle). Team names
  // are dashboard-editable (default Boys vs Girls, like the itch original).
  tower: {
    names: { a: 'ယောက်ျားလေးအသင်း', b: 'မိန်းကလေးအသင်း' },
    pos: 50,
    phase: 'idle', // idle | fighting | finished
    winner: null, // 'a' | 'b' | null (draw)
    roundEndsAt: null,
  },
  // v24 — Football Push: one ball, pos 0-100 (50 = centre). Goals reset the
  // ball to centre; first to 3 goals wins.
  football: {
    pos: 50,
    goals: { a: 0, b: 0 },
    phase: 'idle', // idle | playing | goal | finished
    winner: null, // 'a' | 'b' | null (draw)
    roundEndsAt: null,
  },
  // v24 — Snake: the snake moves on its own across an 8x15 grid. `body` is
  // a list of [col, row] cells, head first. Apples/bombs are dropped by chat.
  snake: {
    body: [], // [[col, row], ...] head first
    dir: 'R', // 'U' | 'D' | 'L' | 'R'
    apples: [], // [{col, row, byUid, byNickname}]
    bombs: [], // [{col, row, byUid, byNickname}]
    score: 0, // apples eaten
    topFeeder: null, // uid of the viewer whose apples got eaten most
    fed: {}, // uid -> apples eaten credited
    phase: 'idle', // idle | playing | finished
    winner: null, // uid (top feeder)
    roundEndsAt: null,
  },
  // v24 — Math Race: 10 questions on the chalkboard. `q` is the current
  // question {a, op, b, answer, options[4], correct}; `answered` = uids who
  // already answered this question; `scores` = uid -> correct count.
  math: {
    qIndex: -1,
    q: null,
    answered: [], // uids (per question)
    scores: {}, // uid -> {nickname, points}
    phase: 'idle', // idle | answering | finished
    winner: null, // uid
    roundEndsAt: null,
  },
  // v24 — Stair Climb 1000: one shared climber. `height` 0-1000 steps;
  // `ups` counts each viewer's up-pushes (top helper wins on a climb).
  stairs: {
    height: 0,
    ups: {}, // uid -> {nickname, ups}
    phase: 'idle', // idle | climbing | finished
    winner: null, // uid (top helper) when the top is reached
    roundEndsAt: null,
  },
  // v24 — Tightrope: the walker crosses left→right. `progress` 0-100,
  // `balance` -50..+50 (0 = steady); |balance| >= 50 = fall.
  tightrope: {
    progress: 0,
    balance: 0,
    steadied: {}, // uid -> {nickname, n} (steadying inputs, top wins on fall)
    phase: 'idle', // idle | walking | finished
    winner: null, // uid (top steadier) — 'crossed' when progress hits 100
    crossed: false,
    roundEndsAt: null,
  },
  // v25 — Tank Battle: free-for-all tanks. `tanks` hold live combat state;
  // `powerShots` = remaining POWER TANK boosted shots (0 = none).
  tank: {
    tanks: [], // [{uid, nickname, x, y, hp, maxHp, kills, powerShots, color}]
    phase: 'idle', // idle | fighting | finished
    winner: null, // uid
    roundEndsAt: null,
  },
  // v26 — Boss Battle: co-op vs ONE boss. `dmg` tracks each viewer's total
  // damage (uid -> {nickname, dmg}); `top5` is derived by bossTop5().
  // roar50/roar25 fire the overlay shake once per boss at those HP lines.
  boss: {
    level: 1,
    hp: BOSS_BASE_HP,
    maxHp: BOSS_BASE_HP,
    dmg: {}, // uid -> {nickname, dmg}
    phase: 'idle', // idle | fighting | celebrating | finished
    mvp: null, // uid (top damager at kill / round end)
    roundEndsAt: null,
    roar50: false,
    roar25: false,
  },
  // v24 — Blob Brawl: every chatter is a blob with HP. `blobs` drift on
  // their own; lunges/likes/gifts wear the others down.
  blob: {
    blobs: [], // [{uid, nickname, x, y, hp, maxHp, size}]
    phase: 'idle', // idle | brawl | finished
    winner: null, // uid
    roundEndsAt: null,
  },
  // v24 — Pimple Popper: gifts grow pimples on the skin (max 24); comment
  // "pop" pops one. `pops` counts each viewer's pops.
  pimple: {
    pimples: [], // [{id, x, y, r}]
    pops: {}, // uid -> {nickname, pops}
    phase: 'idle', // idle | popping | finished
    winner: null, // uid
    roundEndsAt: null,
  },
  festival: { coins: {}, bought: [] }, // coins: uid -> coins; bought: last 12 {uid, nickname, snack, paid, ts}
  // Interactive temple (တရားပွဲ): merit board, prayer lanterns, fortune
  // sticks. merit: uid -> {uid, nickname, points}; lanterns: last 6
  // {uid, nickname, wish, bornAt}; fortunes: last 3 {uid, nickname, result, bornAt}.
  temple: { merit: {}, lanterns: [], fortunes: [], lastFishAt: 0, lastBellAt: 0 },
  // Virtual printer: papers floating down the wall. papers: last 12
  // {uid, nickname, text, gold, bornAt} (gold = gift paper).
  printer: { papers: [] },
  flight: {
    destIndex: 0,
    dest: FLIGHT_DESTINATIONS[0].name,
    destMy: FLIGHT_DESTINATIONS[0].nameMy,
    flightNo: 'SL 921',
    gate: 'A6',
    boarded: [],
    queue: [],
    passports: {},
    lastBoard: null,
    phase: 'idle',
    flightsDone: 0,
    roundEndsAt: null,
  },
  uno: { room: null }, // UNO room (public/uno.js) — one room at a time; hands stay server-side
  chatFeed: [], // {uid, nickname, text, kind, ts}
  stats: { chats: 0, likes: 0, gifts: 0, joins: 0, follows: 0, shares: 0, diamonds: 0 },
  // Overlay-reported viewport (the Link source's real size, as the overlay
  // page sees it) — null until an overlay connects. The dashboard shows it
  // so a wrong Custom resolution (e.g. 800x600 instead of 1080x1920) is
  // visible immediately instead of guessed from screenshots.
  overlayViewport: null, // {w, h, at}
};

// Internal (not serialized) structures
const players = new Map(); // uid -> { uid, nickname, avatar, color, team }
const quizAnswers = new Map(); // uid -> choice index (current question)
const quizScores = new Map(); // uid -> { nickname, points }
const penaltyShooters = new Map(); // uid -> { nickname, dir, keeperDir, goal }
const penaltyScores = new Map(); // uid -> { nickname, points }
const giftStreaks = new Map(); // `${uid}:${giftId}` -> last repeatCount seen
const giftCounts = new Map(); // uid -> { uid, nickname, points } (gift count, session)
const raceLastBoost = new Map(); // uid -> ts of last counted race cheer (throttle)
const debateLastVote = new Map(); // uid -> ts of last counted debate vote (throttle)
const yamaLastVote = new Map(); // uid -> ts of last counted yama vote/action (throttle)
const yamaBribers = new Set(); // uids that bribed for the current soul
const squidLastStep = new Map(); // uid -> ts of last counted squid step/pick (throttle)
const gamelistLastVote = new Map(); // uid -> ts of last counted menu vote (throttle)
const chairsLastSit = new Map(); // uid -> ts of last counted chairs sit (throttle)
const slapLastHit = new Map(); // uid -> ts of last counted slap comment (throttle)
const slapSides = new Map(); // uid -> 'champ' | 'chall' (side the viewer last backed)
const evoLastChat = new Map(); // uid -> ts of last counted evo chat XP (throttle)
const marbleLastLike = new Map(); // uid -> ts of last counted marble like push (throttle)
const battleLastLike = new Map(); // uid -> ts of last counted battle like heal (throttle)
const battleSides = new Map(); // uid -> 'a' | 'b' (team the viewer joined)
const templeLastLantern = new Map(); // uid -> ts of last counted temple lantern (throttle)
const templeLastFortune = new Map(); // uid -> ts of last counted temple fortune draw (throttle)
const printerLastPrint = new Map(); // uid -> ts of last counted printer print (throttle)
const horseLastBack = new Map(); // uid -> ts of last counted horse back (throttle)
const towerLastPush = new Map(); // uid -> ts of last counted tower push (throttle)
const footballLastPush = new Map(); // uid -> ts of last counted football push (throttle)
const snakeLastDrop = new Map(); // uid -> ts of last counted snake apple/bomb drop (throttle)
const stairsLastStep = new Map(); // uid -> ts of last counted stair step (throttle)
const tightropeLastSteady = new Map(); // uid -> ts of last counted tightrope steady (throttle)
const blobLastHit = new Map(); // uid -> ts of last counted blob lunge (throttle)
const pimpleLastPop = new Map(); // uid -> ts of last counted pimple pop (throttle)
const tankLastFire = new Map(); // uid -> ts of last counted tank fire command (throttle)
const tankLastLike = new Map(); // uid -> ts of last counted tank like heal (throttle)
const bossLastHit = new Map(); // uid -> ts of last counted boss hit command (throttle)
const bossLastLike = new Map(); // uid -> ts of last counted boss like hit (throttle)
const towerSides = new Map(); // uid -> 'a' | 'b' (tower side the viewer last backed)
const footballSides = new Map(); // uid -> 'a' | 'b' (football side the viewer last backed)
const horseBacks = new Map(); // uid -> lane index the viewer backs
let yamaTimer = null; // judgement window end
let yamaRevealTimer = null; // verdict banner -> next soul
let squidLightTimer = null; // green/red light flip
let squidTimer = null; // round timer (leader wins on time)
let chairsMusicTimer = null; // music stop -> sit window opens
let chairsSitTimer = null; // sit window end -> resolve who sat
let chairsTimer = null; // round timer (most chairs sat wins on time)
let slapTimer = null; // fight timer (higher HP wins on time)
let danceDropTimer = null; // DROP end -> back to party
let danceSpotTimer = null; // spotlight end -> floor bright again
let danceTimer = null; // party timer (final DROP at the end)
let marbleTickTimer = null; // interval: marbles roll every 700ms
let marbleTimer = null; // race timer (leader wins on time)
let evoTimer = null; // arena timer (highest stage/XP wins on time)
let stickHitTimer = null; // interval: fighters trade blows every 1.2s
let stickTimer = null; // bout timer (higher HP wins on time)
let battleHitTimer = null; // interval: teams trade blows every 1.5s
let battleTimer = null; // brawl timer (most kills wins on time)
let horseTimer = null; // race timer (first horse to 100 wins on time)
let horseCountdownTimer = null; // countdown end -> horses start running
let towerTimer = null; // tower timer (further side wins on time)
let footballTimer = null; // football timer (most goals wins on time)
let footballGoalTimer = null; // goal celebration -> ball back to centre
let snakeTickTimer = null; // interval: snake moves every 500ms
let snakeTimer = null; // snake timer (most apples wins on time)
let mathQTimer = null; // per-question timer (15s -> next question)
let mathTimer = null; // math timer (round end)
let stairsTimer = null; // stairs timer (height reached wins on time)
let tightropeWindTimer = null; // interval: wind drifts the balance every 2s
let tightropeProgTimer = null; // interval: walker advances every 1s
let tightropeTimer = null; // tightrope timer (progress reached wins on time)
let blobTickTimer = null; // interval: blobs drift every 1s
let blobTimer = null; // blob timer (most HP wins on time)
let pimpleTimer = null; // pimple timer (most pops wins on time)
let tankTimer = null; // tank timer (last standing / most HP wins on time)
let tankTickTimer = null; // interval: tanks drive + fire every 1.5s (1s in a duel)
let bossTimer = null; // boss round timer (180s; time-up = boss wins)
let flightTickTimer = null; // flight boarding tick (one queued viewer per 3s)
let flightFinalCallTimer = null; // FINAL CALL -> depart
let flightNextTimer = null; // departed -> next flight
let bossCelebrateTimer = null; // 5s celebration between boss kills (next Lv spawns)
let quizTimer = null;
let penaltyTimer = null;
let tugTimer = null;
let raceTimer = null;
let debateTimer = null;
let unoBotTimer = null; // drives bot turns in the UNO room

// ------------------------------------------------------------ app / socket --
const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*', methods: ['GET', 'POST'] } });

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.get('/health', (req, res) => res.json({ ok: true, uptimeSec: Math.floor((Date.now() - state.startedAt) / 1000) }));
app.get('/api/state', (req, res) => res.json(serializeState()));
app.get('/api/teams', (req, res) => res.json(PL_TEAMS));
app.get('/api/debate', (req, res) => res.json({
  players: DEBATE_PLAYERS.map((p) => ({ id: p.id, name: p.name, nameMy: p.nameMy, label: `${p.nameMy} (${p.name})`, photo: p.photo })),
  leagues: Object.fromEntries(Object.entries(DEBATE_LEAGUES).map(([k, v]) => [k, { name: DEBATE_LEAGUE_NAMES[k], teams: v }])),
}));
app.get('/overlay', (req, res) => res.sendFile(path.join(__dirname, 'public', 'overlay.html')));
app.get('/uno/join', (req, res) => res.sendFile(path.join(__dirname, 'public', 'uno-join.html')));

// Server-side Burmese/English TTS proxy (cached in memory, no API key needed).
// Used by Chrome / OBS / TikTok LIVE Studio when browser speechSynthesis lacks my-MM voices.
const ttsCache = new Map();
const TTS_CACHE_MAX = 300;
app.get('/api/tts', async (req, res) => {
  const raw = String(req.query.text || '').trim().slice(0, 200);
  if (!raw) return res.status(400).json({ error: 'missing text' });
  const hasMyanmar = /[\u1000-\u109F]/.test(raw);
  const tl = hasMyanmar ? 'my' : 'en';
  const cacheKey = `${tl}:${raw}`;
  const cached = ttsCache.get(cacheKey);
  if (cached) {
    res.set('Content-Type', 'audio/mpeg');
    res.set('Cache-Control', 'public, max-age=86400');
    return res.send(cached);
  }
  try {
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(raw)}&tl=${tl}&client=tw-ob`;
    const r = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Referer: 'https://translate.google.com/',
      },
      signal: AbortSignal.timeout(6000),
    });
    if (!r.ok) return res.status(502).json({ error: 'tts upstream ' + r.status });
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length < 100) return res.status(502).json({ error: 'tts empty audio' });
    if (ttsCache.size >= TTS_CACHE_MAX) {
      const oldest = ttsCache.keys().next().value;
      ttsCache.delete(oldest);
    }
    ttsCache.set(cacheKey, buf);
    res.set('Content-Type', 'audio/mpeg');
    res.set('Cache-Control', 'public, max-age=86400');
    return res.send(buf);
  } catch (err) {
    return res.status(503).json({ error: 'tts unavailable' });
  }
});

// Upload a local Dhamma / Temple audio file (mp3, wav, m4a, ogg) via streaming (supports large files)
app.post('/api/upload-temple-audio', (req, res) => {
  try {
    let rawName = 'dhamma.mp3';
    try { rawName = decodeURIComponent(String(req.headers['x-filename'] || 'dhamma.mp3')); } catch { rawName = 'dhamma.mp3'; }
    const extMatch = rawName.match(/\.(mp3|wav|m4a|ogg|aac|webm)$/i);
    const ext = extMatch ? extMatch[1].toLowerCase() : 'mp3';
    const dir = path.join(__dirname, 'public', 'assets', 'audio');
    fs.mkdirSync(dir, { recursive: true });
    const filePath = path.join(dir, `dhamma.${ext}`);
    const ws = fs.createWriteStream(filePath);
    let bytes = 0;
    req.on('data', (chunk) => { bytes += chunk.length; });
    req.pipe(ws);
    ws.on('finish', () => {
      if (bytes === 0) return res.status(400).json({ ok: false, error: 'ဖိုင် အလွတ်ဖြစ်နေပါတယ်' });
      state.templeAudio.url = `/assets/audio/dhamma.${ext}?v=${Date.now()}`;
      state.templeAudio.filename = rawName.slice(0, 80);
      state.templeAudio.enabled = true;
      broadcastState();
      return res.json({ ok: true, url: state.templeAudio.url, filename: state.templeAudio.filename });
    });
    ws.on('error', (err) => {
      if (!res.headersSent) res.status(500).json({ ok: false, error: String(err?.message || err) });
    });
    req.on('error', (err) => {
      ws.destroy();
      if (!res.headersSent) res.status(500).json({ ok: false, error: String(err?.message || err) });
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: String(err?.message || err) });
  }
});

// --------------------------------------------------------- state helpers ---
function serializeState() {
  return {
    startedAt: state.startedAt,
    connection: state.connection,
    sim: state.sim,
    scene: state.scene,
    ratio: state.ratio,
    game: state.game,
    audience: { list: state.audience.list.map((s) => ({ ...s, eng: players.get(s.uid)?.eng || { ...EMPTY_ENG } })), total: state.audience.total },
    music: state.music,
    templeAudio: state.templeAudio,
    topGifters: topScores(giftCounts, 5).map((s) => ({ ...s })),
    round: state.round,
    tug: {
      pos: state.tug.pos,
      team1: state.tug.team1.map((uid) => players.get(uid)).filter(Boolean),
      team2: state.tug.team2.map((uid) => players.get(uid)).filter(Boolean),
      score: state.tug.score,
      winner: state.tug.winner,
    },
    teams: state.teams,
    hype: state.hype,
    announcer: state.announcer,
    overlayViewport: state.overlayViewport,
    quiz: {
      category: state.quiz.category,
      qIndex: state.quiz.qIndex,
      question: state.quiz.question,
      answers: state.quiz.answers,
      scores: state.quiz.scores,
      phase: state.quiz.phase,
      correctCount: state.quiz.correctCount,
      totalAnswers: state.quiz.totalAnswers,
    },
    penalty: {
      shooters: state.penalty.shooters,
      scores: state.penalty.scores,
      phase: state.penalty.phase,
      lastShot: state.penalty.lastShot,
    },
    race: {
      type: state.race.type,
      positions: [...state.race.positions],
      supporters: state.race.supporters.map((l) => l.length),
      winner: state.race.winner,
      phase: state.race.phase,
    },
    debate: {
      mode: state.debate.mode,
      league: state.debate.league,
      sideA: { ...state.debate.sideA },
      sideB: { ...state.debate.sideB },
      title: state.debate.title,
      minutes: state.debate.minutes,
      votes: { ...state.debate.votes },
      phase: state.debate.phase,
      winner: state.debate.winner,
    },
    yama: {
      queue: state.yama.queue.map((s) => ({ ...s })),
      current: state.yama.current ? { ...state.yama.current } : null,
      heaven: [...state.yama.heaven],
      hell: [...state.yama.hell],
      heavenScore: state.yama.heavenScore,
      hellScore: state.yama.hellScore,
      votes: { ...state.yama.votes },
      bribes: state.yama.bribes,
      judgeSecs: state.yama.judgeSecs,
      phase: state.yama.phase,
      verdict: state.yama.verdict,
      bribeWorked: state.yama.bribeWorked,
      judgeEndsAt: state.yama.judgeEndsAt,
    },
    squid: {
      mode: state.squid.mode,
      players: state.squid.players.map((p) => ({ ...p, eng: players.get(p.uid)?.eng || { ...EMPTY_ENG } })),
      light: state.squid.light,
      lightEndsAt: state.squid.lightEndsAt,
      revealed: state.squid.revealed.map((r) => ({ ...r })),
      winner: state.squid.winner,
      phase: state.squid.phase,
    },
    gamelist: { votes: { ...state.gamelist.votes } },
    chairs: {
      players: state.chairs.players.map((p) => ({ ...p, eng: players.get(p.uid)?.eng || { ...EMPTY_ENG } })),
      chairs: state.chairs.chairs,
      round: state.chairs.round,
      phase: state.chairs.phase,
      winner: state.chairs.winner,
      musicEndsAt: state.chairs.musicEndsAt,
      sitEndsAt: state.chairs.sitEndsAt,
      hearts: state.chairs.hearts,
    },
    slap: {
      champion: state.slap.champion ? { ...state.slap.champion } : null,
      challenger: state.slap.challenger ? { ...state.slap.challenger } : null,
      queue: state.slap.queue.map((q) => ({ ...q })),
      hp: { ...state.slap.hp },
      phase: state.slap.phase,
      winner: state.slap.winner ? { ...state.slap.winner } : null,
      roundEndsAt: state.slap.roundEndsAt,
    },
    dance: {
      dancers: state.dance.dancers.map((d) => ({ ...d, eng: players.get(d.uid)?.eng || { ...EMPTY_ENG } })),
      hype: state.dance.hype,
      drop: state.dance.drop,
      dropEndsAt: state.dance.dropEndsAt,
      spotlightUid: state.dance.spotlightUid,
      spotlightEndsAt: state.dance.spotlightEndsAt,
      phase: state.dance.phase,
      roundEndsAt: state.dance.roundEndsAt,
    },
    marble: {
      racers: state.marble.racers.map((r) => ({ ...r, eng: players.get(r.uid)?.eng || { ...EMPTY_ENG } })),
      phase: state.marble.phase,
      winner: state.marble.winner,
      roundEndsAt: state.marble.roundEndsAt,
    },
    evo: {
      monsters: state.evo.monsters.map((m) => ({ ...m, eng: players.get(m.uid)?.eng || { ...EMPTY_ENG } })),
      phase: state.evo.phase,
      winner: state.evo.winner,
      roundEndsAt: state.evo.roundEndsAt,
    },
    stick: {
      champion: state.stick.champion ? { ...state.stick.champion } : null,
      challenger: state.stick.challenger ? { ...state.stick.challenger } : null,
      queue: state.stick.queue.map((q) => ({ ...q })),
      phase: state.stick.phase,
      winner: state.stick.winner ? { ...state.stick.winner } : null,
      roundEndsAt: state.stick.roundEndsAt,
    },
    battle: {
      teamA: state.battle.teamA.map((f) => ({ ...f })),
      teamB: state.battle.teamB.map((f) => ({ ...f })),
      kills: { ...state.battle.kills },
      phase: state.battle.phase,
      winner: state.battle.winner,
      roundEndsAt: state.battle.roundEndsAt,
    },
    horse: {
      lanes: state.horse.lanes.map((l) => ({ ...l })),
      phase: state.horse.phase,
      winner: state.horse.winner,
      roundEndsAt: state.horse.roundEndsAt,
    },
    tower: {
      names: { ...state.tower.names },
      pos: state.tower.pos,
      phase: state.tower.phase,
      winner: state.tower.winner,
      roundEndsAt: state.tower.roundEndsAt,
    },
    football: {
      pos: state.football.pos,
      goals: { ...state.football.goals },
      phase: state.football.phase,
      winner: state.football.winner,
      roundEndsAt: state.football.roundEndsAt,
    },
    snake: {
      body: state.snake.body.map((c) => [...c]),
      dir: state.snake.dir,
      apples: state.snake.apples.map((a) => ({ ...a })),
      bombs: state.snake.bombs.map((b) => ({ ...b })),
      score: state.snake.score,
      topFeeder: state.snake.topFeeder,
      phase: state.snake.phase,
      winner: state.snake.winner,
      roundEndsAt: state.snake.roundEndsAt,
    },
    math: {
      qIndex: state.math.qIndex,
      q: state.math.q ? { ...state.math.q, options: [...state.math.q.options] } : null,
      answered: [...state.math.answered],
      scores: Object.fromEntries(Object.entries(state.math.scores).map(([k, v]) => [k, { ...v }])),
      phase: state.math.phase,
      winner: state.math.winner,
      roundEndsAt: state.math.roundEndsAt,
    },
    stairs: {
      height: state.stairs.height,
      ups: Object.fromEntries(Object.entries(state.stairs.ups).map(([k, v]) => [k, { ...v }])),
      phase: state.stairs.phase,
      winner: state.stairs.winner,
      roundEndsAt: state.stairs.roundEndsAt,
    },
    tightrope: {
      progress: state.tightrope.progress,
      balance: state.tightrope.balance,
      steadied: Object.fromEntries(Object.entries(state.tightrope.steadied).map(([k, v]) => [k, { ...v }])),
      phase: state.tightrope.phase,
      winner: state.tightrope.winner,
      crossed: state.tightrope.crossed,
      roundEndsAt: state.tightrope.roundEndsAt,
    },
    tank: {
      tanks: state.tank.tanks.map((t) => ({ ...t, eng: players.get(t.uid)?.eng || { ...EMPTY_ENG } })),
      top5: tankTop5(),
      phase: state.tank.phase,
      winner: state.tank.winner,
      roundEndsAt: state.tank.roundEndsAt,
    },
    boss: {
      level: state.boss.level,
      hp: state.boss.hp,
      maxHp: state.boss.maxHp,
      top5: bossTop5(),
      phase: state.boss.phase,
      mvp: state.boss.mvp,
      roundEndsAt: state.boss.roundEndsAt,
    },
    blob: {
      blobs: state.blob.blobs.map((b) => ({ ...b, eng: players.get(b.uid)?.eng || { ...EMPTY_ENG } })),
      phase: state.blob.phase,
      winner: state.blob.winner,
      roundEndsAt: state.blob.roundEndsAt,
    },
    pimple: {
      pimples: state.pimple.pimples.map((p) => ({ ...p })),
      pops: Object.fromEntries(Object.entries(state.pimple.pops).map(([k, v]) => [k, { ...v }])),
      phase: state.pimple.phase,
      winner: state.pimple.winner,
      roundEndsAt: state.pimple.roundEndsAt,
    },
    flight: {
      dest: state.flight.dest,
      destMy: state.flight.destMy,
      flightNo: state.flight.flightNo,
      gate: state.flight.gate,
      boarded: state.flight.boarded.map((b) => ({ ...b })),
      queue: state.flight.queue.map((q) => ({ ...q })),
      passports: Object.fromEntries(Object.entries(state.flight.passports).map(([k, v]) => [k, { nickname: v.nickname, stamps: [...v.stamps] }])),
      lastBoard: state.flight.lastBoard ? { ...state.flight.lastBoard } : null,
      phase: state.flight.phase,
      flightsDone: state.flight.flightsDone,
      roundEndsAt: state.flight.roundEndsAt,
    },
    festival: { coins: { ...state.festival.coins }, bought: state.festival.bought.map((b) => ({ ...b })) },
    temple: {
      // Merit as a top-10 ranking (dashboard + overlay read the board).
      merit: Object.values(state.temple.merit).sort((a, b) => b.points - a.points).slice(0, 10).map((m) => ({ ...m })),
      lanterns: state.temple.lanterns.map((l) => ({ ...l })),
      fortunes: state.temple.fortunes.map((f) => ({ ...f })),
      lastFishAt: state.temple.lastFishAt,
      lastBellAt: state.temple.lastBellAt,
    },
    printer: { papers: state.printer.papers.map((p) => ({ ...p })) },
    uno: UNO.publicView(state.uno.room), // public table only — never hands
    chatFeed: state.chatFeed,
    stats: state.stats,
  };
}

function broadcastState() { io.emit('state', serializeState()); }
function broadcastFx(fx) { io.emit('fx', { ...fx, ts: Date.now() }); }

function pushChat(uid, nickname, text, kind = 'chat') {
  state.chatFeed.unshift({ uid, nickname, text, kind, ts: Date.now() });
  if (state.chatFeed.length > 40) state.chatFeed.length = 40;
}

function getPlayer(uid, nickname, avatar) {
  const isNew = !players.has(uid);
  if (isNew) {
    players.set(uid, {
      uid,
      nickname: nickname || uid,
      avatar: avatar || null,
      color: BOT_COLORS[players.size % BOT_COLORS.length],
      team: null,
      racePick: null, // race: which racer (1-5) this viewer backs
      debatePick: null, // debate: which side ('a' | 'b') this viewer backs
      tier: 1, // 1 = regular viewer, 2 = gift sender (VIP skin, session-long)
      eng: { ...EMPTY_ENG }, // engagement badges: comment/like/share/gift counts
    });
    // Seat the newcomer in the shared audience (first-seen order, newest
    // last, max 24 shown). They stay seated as players when a game starts.
    state.audience.list.push({ uid, nickname: nickname || uid, avatar: avatar || null, color: players.get(uid).color, tier: 1 });
    if (state.audience.list.length > 24) state.audience.list.shift();
    state.audience.total += 1;
    broadcastFx({ type: 'seat', uid, nickname: nickname || uid });
  }
  const p = players.get(uid);
  if (nickname && p.nickname === uid) p.nickname = nickname;
  if (avatar) {
    p.avatar = avatar;
    const seat = state.audience.list.find((a) => a.uid === uid);
    if (seat) seat.avatar = avatar;
  }
  return p;
}

function topScores(map, limit = 5) {
  return [...map.values()].sort((a, b) => b.points - a.points).slice(0, limit);
}

// ------------------------------------------------------------ round flow ---
function clearTimers() {
  for (const t of [quizTimer, penaltyTimer, tugTimer, raceTimer, debateTimer, yamaTimer, yamaRevealTimer, squidLightTimer, squidTimer, chairsMusicTimer, chairsSitTimer, chairsTimer, slapTimer, danceDropTimer, danceSpotTimer, danceTimer, marbleTickTimer, marbleTimer, evoTimer, stickHitTimer, stickTimer, battleHitTimer, battleTimer, horseTimer, horseCountdownTimer, towerTimer, footballTimer, footballGoalTimer, snakeTickTimer, snakeTimer, mathQTimer, mathTimer, stairsTimer, tightropeWindTimer, tightropeProgTimer, tightropeTimer, blobTickTimer, blobTimer, pimpleTimer, tankTickTimer, tankTimer, bossTimer, bossCelebrateTimer, flightFinalCallTimer, flightNextTimer]) if (t) clearTimeout(t);
  quizTimer = penaltyTimer = tugTimer = raceTimer = debateTimer = yamaTimer = yamaRevealTimer = squidLightTimer = squidTimer = chairsMusicTimer = chairsSitTimer = chairsTimer = slapTimer = danceDropTimer = danceSpotTimer = danceTimer = marbleTickTimer = marbleTimer = evoTimer = stickHitTimer = stickTimer = battleHitTimer = battleTimer = horseTimer = horseCountdownTimer = towerTimer = footballTimer = footballGoalTimer = snakeTickTimer = snakeTimer = mathQTimer = mathTimer = stairsTimer = tightropeWindTimer = tightropeProgTimer = tightropeTimer = blobTickTimer = blobTimer = pimpleTimer = tankTickTimer = tankTimer = bossTimer = bossCelebrateTimer = flightFinalCallTimer = flightNextTimer = null;
  if (flightTickTimer) { clearInterval(flightTickTimer); flightTickTimer = null; }
}

function startRound() {
  if (state.scene !== 'game') return; // no rounds in scenes — pick a game first
  clearTimers();
  const now = Date.now();
  state.round.active = true;
  state.round.roundNo += 1;
  state.round.startedAt = now;
  if (state.game === 'tugofwar') {
    // Coming from hype: keep the sides fans already picked; fresh start
    // (not from hype): clear the rosters.
    const fromHype = !!state.hype?.active;
    state.hype = { active: false, startedAt: null };
    state.tug.pos = 0;
    state.tug.winner = null;
    if (!fromHype) {
      state.tug.team1 = [];
      state.tug.team2 = [];
      players.forEach((p) => { p.team = null; });
    }
    state.round.phase = 'playing';
    state.round.endsAt = now + TUG_ROUND_MS;
    tugTimer = setTimeout(() => endTugRound('time'), TUG_ROUND_MS);
  } else if (state.game === 'quiz') {
    state.round.phase = 'answering';
    nextQuizQuestion();
  } else if (state.game === 'penalty') {
    penaltyShooters.clear();
    state.penalty.shooters = {};
    state.penalty.lastShot = null;
    state.round.phase = 'shooting';
    state.round.endsAt = now + PENALTY_SHOOT_MS;
    penaltyTimer = setTimeout(() => endPenaltyRound(), PENALTY_SHOOT_MS);
  } else if (state.game === 'race') {
    state.race.positions = [0, 0, 0, 0, 0];
    state.race.supporters = [[], [], [], [], []];
    state.race.winner = null;
    state.race.phase = 'racing';
    players.forEach((p) => { p.racePick = null; });
    state.round.phase = 'racing';
    state.round.endsAt = now + RACE_ROUND_MS;
    raceTimer = setTimeout(() => endRaceRound('time'), RACE_ROUND_MS);
  } else if (state.game === 'debate') {
    state.debate.votes = { a: 0, b: 0 };
    state.debate.winner = null;
    state.debate.phase = 'voting';
    players.forEach((p) => { p.debatePick = null; });
    state.round.phase = 'voting';
    const ms = Math.max(DEBATE_MIN_MINUTES, Math.min(DEBATE_MAX_MINUTES, state.debate.minutes || 60)) * 60 * 1000;
    state.round.endsAt = now + ms;
    debateTimer = setTimeout(() => endDebateRound('time'), ms);
  } else if (state.game === 'yama') {
    // Souls already queued before Start keep their place — judging begins
    // at once if anyone is waiting, otherwise the first join starts it.
    state.round.phase = 'judging';
    startYamaJudgement();
  } else if (state.game === 'squid') {
    // Everyone already on the field stays — back at the start line, fresh
    // light cycle (green first) and a fresh glass bridge (new safe sides).
    state.squid.players.forEach((pl) => { pl.pos = 0; pl.out = false; pl.lastPick = null; });
    state.squid.winner = null;
    state.squid.phase = 'playing';
    state.squid.light = 'green';
    state.squid.lightEndsAt = now + SQUID_GREEN_MS;
    state.squid.glass = Array.from({ length: SQUID_GLASS_PANELS }, () => (Math.random() < 0.5 ? 'L' : 'R'));
    state.squid.revealed = [];
    state.round.phase = 'playing';
    state.round.endsAt = now + SQUID_ROUND_MS;
    squidTimer = setTimeout(() => endSquidRound('time'), SQUID_ROUND_MS);
    squidLightTimer = setTimeout(squidFlipLight, SQUID_GREEN_MS);
  } else if (state.game === 'chairs') {
    // Everyone already in the room stays — fresh chairs, music starts.
    const alive = state.chairs.players.filter((pl) => !pl.out);
    if (alive.length === 0) { stopRound(); return; }
    state.chairs.players.forEach((pl) => { pl.seated = false; });
    state.chairs.winner = null;
    state.chairs.round = 0;
    state.chairs.hearts = 0;
    state.chairs.phase = 'music';
    state.round.phase = 'playing';
    state.round.endsAt = now + CHAIRS_ROUND_MS;
    chairsTimer = setTimeout(() => endChairsRound('time'), CHAIRS_ROUND_MS);
    startChairsMusic();
    if (alive.length === 1) { endChairsRound('finish', alive[0].uid); return; }
  } else if (state.game === 'slap') {
    // A fight needs a champion AND a challenger — without both there is
    // nothing to start; the host's Start just does nothing.
    if (!state.slap.champion || !state.slap.challenger) { stopRound(); return; }
    state.slap.hp = { champ: SLAP_HP, chall: SLAP_HP };
    state.slap.winner = null;
    state.slap.phase = 'fighting';
    state.round.phase = 'fighting';
    state.round.endsAt = now + SLAP_ROUND_MS;
    slapTimer = setTimeout(() => endSlapRound('time'), SLAP_ROUND_MS);
  } else if (state.game === 'dance') {
    // The floor is already full of dancers — Start just opens the party
    // (hype meter live, DROP can fire) with a final DROP at the end.
    state.dance.winner = null;
    state.dance.hype = 0;
    state.dance.drop = false;
    state.dance.phase = 'party';
    state.round.phase = 'party';
    state.round.endsAt = now + DANCE_ROUND_MS;
    danceTimer = setTimeout(() => endDanceRound('time'), DANCE_ROUND_MS);
  } else if (state.game === 'marble') {
    // Everyone in the lobby stays — back at the start line, marbles roll
    // on the server tick from the first gate drop.
    if (state.marble.racers.length === 0) { stopRound(); return; }
    state.marble.racers.forEach((r) => { r.pos = 0; r.boost = 0; r.out = false; });
    state.marble.winner = null;
    state.marble.phase = 'racing';
    state.round.phase = 'racing';
    state.round.endsAt = now + MARBLE_ROUND_MS;
    marbleTimer = setTimeout(() => endMarbleRound('time'), MARBLE_ROUND_MS);
    marbleTickTimer = setInterval(marbleTick, MARBLE_TICK_MS);
  } else if (state.game === 'evo') {
    // Every monster already in the arena stays — XP banked so far counts;
    // the round is a timed climb to the top of the ladder.
    if (state.evo.monsters.length === 0) { stopRound(); return; }
    state.evo.winner = null;
    state.evo.phase = 'arena';
    state.round.phase = 'arena';
    state.round.endsAt = now + EVO_ROUND_MS;
    evoTimer = setTimeout(() => endEvoRound('time'), EVO_ROUND_MS);
  } else if (state.game === 'stick') {
    // A bout needs a champion AND a challenger — without both there is
    // nothing to start; the host's Start just does nothing.
    if (!state.stick.champion || !state.stick.challenger) { stopRound(); return; }
    state.stick.winner = null;
    state.stick.phase = 'fighting';
    state.round.phase = 'fighting';
    state.round.endsAt = now + STICK_ROUND_MS;
    stickTimer = setTimeout(() => endStickRound('time'), STICK_ROUND_MS);
    stickHitTimer = setInterval(stickHitTick, STICK_HIT_MS);
  } else if (state.game === 'battle') {
    // A brawl needs at least one fighter on EACH side — without both there
    // is nothing to start; the host's Start just does nothing.
    if (state.battle.teamA.length === 0 || state.battle.teamB.length === 0) { stopRound(); return; }
    state.battle.teamA.forEach((f) => { f.hp = f.maxHp; f.dead = false; });
    state.battle.teamB.forEach((f) => { f.hp = f.maxHp; f.dead = false; });
    state.battle.kills = { a: 0, b: 0 };
    state.battle.winner = null;
    state.battle.phase = 'brawl';
    state.round.phase = 'brawl';
    state.round.endsAt = now + BATTLE_ROUND_MS;
    battleTimer = setTimeout(() => endBattleRound('time'), BATTLE_ROUND_MS);
    battleHitTimer = setInterval(battleHitTick, BATTLE_HIT_MS);
  } else if (state.game === 'horse') {
    // Horses line up at 0; 10s countdown, then the gifts decide the race.
    state.horse.lanes.forEach((l) => { l.pos = 0; });
    state.horse.winner = null;
    state.horse.phase = 'countdown';
    state.round.phase = 'countdown';
    state.round.endsAt = now + HORSE_COUNTDOWN_MS + HORSE_ROUND_MS;
    horseCountdownTimer = setTimeout(() => {
      if (state.game !== 'horse' || state.horse.phase !== 'countdown') return;
      state.horse.phase = 'racing';
      state.round.phase = 'racing';
      horseTimer = setTimeout(() => endHorseRound('time'), HORSE_ROUND_MS);
      broadcastState();
    }, HORSE_COUNTDOWN_MS);
  } else if (state.game === 'tower') {
    // Front line back to the middle; both towers at full strength.
    state.tower.pos = 50;
    state.tower.winner = null;
    state.tower.phase = 'fighting';
    state.round.phase = 'fighting';
    state.round.endsAt = now + TOWER_ROUND_MS;
    towerTimer = setTimeout(() => endTowerRound('time'), TOWER_ROUND_MS);
  } else if (state.game === 'football') {
    // Ball at centre, goals 0-0; first to 3 wins.
    state.football.pos = 50;
    state.football.goals = { a: 0, b: 0 };
    state.football.winner = null;
    state.football.phase = 'playing';
    state.round.phase = 'playing';
    state.round.endsAt = now + FOOTBALL_ROUND_MS;
    footballTimer = setTimeout(() => endFootballRound('time'), FOOTBALL_ROUND_MS);
  } else if (state.game === 'snake') {
    // Fresh snake in the middle of the grid (length 3), apples already out.
    state.snake.body = [[3, 7], [2, 7], [1, 7]];
    state.snake.dir = 'R';
    state.snake.apples = [];
    state.snake.bombs = [];
    state.snake.score = 0;
    state.snake.fed = {};
    state.snake.topFeeder = null;
    state.snake.winner = null;
    state.snake.phase = 'playing';
    state.round.phase = 'playing';
    state.round.endsAt = now + SNAKE_ROUND_MS;
    snakeTimer = setTimeout(() => endSnakeRound('time'), SNAKE_ROUND_MS);
    snakeTickTimer = setInterval(snakeTick, SNAKE_TICK_MS);
    snakeDropApple(null);
  } else if (state.game === 'math') {
    // 10 questions, 15s each; the round clock covers all of them.
    state.math.qIndex = -1;
    state.math.q = null;
    state.math.answered = [];
    state.math.scores = {};
    state.math.winner = null;
    state.math.phase = 'answering';
    state.round.phase = 'answering';
    state.round.endsAt = now + MATH_QUESTIONS * MATH_Q_MS;
    mathTimer = setTimeout(() => endMathRound('time'), MATH_QUESTIONS * MATH_Q_MS);
    nextMathQuestion();
  } else if (state.game === 'stairs') {
    // The climber starts at step 0; chat decides whether they make it.
    state.stairs.height = 0;
    state.stairs.ups = {};
    state.stairs.winner = null;
    state.stairs.phase = 'climbing';
    state.round.phase = 'climbing';
    state.round.endsAt = now + STAIRS_ROUND_MS;
    stairsTimer = setTimeout(() => endStairsRound('time'), STAIRS_ROUND_MS);
  } else if (state.game === 'tightrope') {
    // Walker at the left pole, balance dead centre; wind starts at once.
    state.tightrope.progress = 0;
    state.tightrope.balance = 0;
    state.tightrope.steadied = {};
    state.tightrope.winner = null;
    state.tightrope.crossed = false;
    state.tightrope.phase = 'walking';
    state.round.phase = 'walking';
    state.round.endsAt = now + TIGHTROPE_ROUND_MS;
    tightropeTimer = setTimeout(() => endTightropeRound('time'), TIGHTROPE_ROUND_MS);
    tightropeWindTimer = setInterval(tightropeWind, TIGHTROPE_WIND_MS);
    tightropeProgTimer = setInterval(tightropeProgress, 1000);
  } else if (state.game === 'tank') {
    // A duel needs an opponent — one tank alone cannot fight.
    if (state.tank.tanks.length < 2) { stopRound(); return; }
    tankDuel = false;
    state.tank.tanks.forEach((t) => { t.hp = t.maxHp; t.kills = 0; t.powerShots = 0; });
    state.tank.winner = null;
    state.tank.phase = 'fighting';
    state.round.phase = 'fighting';
    state.round.endsAt = now + TANK_ROUND_MS;
    tankTimer = setTimeout(() => endTankRound('time'), TANK_ROUND_MS);
    tankTickTimer = setInterval(tankTick, TANK_TICK_MS);
  } else if (state.game === 'boss') {
    // A fresh boss at level 1, full HP, damage board cleared.
    bossSpawn(1);
    state.boss.dmg = {};
    state.boss.mvp = null;
    state.boss.phase = 'fighting';
    state.round.phase = 'fighting';
    state.round.endsAt = now + BOSS_ROUND_MS;
    bossTimer = setTimeout(() => endBossRound('time'), BOSS_ROUND_MS);
    broadcastFx({ type: 'bossSpawn', game: 'boss', level: 1 });
  } else if (state.game === 'blob') {
    // Everyone already in the pit stays — full HP, scattered positions.
    if (state.blob.blobs.length === 0) { stopRound(); return; }
    state.blob.blobs.forEach((b) => { b.hp = b.maxHp; b.size = 0; });
    state.blob.winner = null;
    state.blob.phase = 'brawl';
    state.round.phase = 'brawl';
    state.round.endsAt = now + BLOB_ROUND_MS;
    blobTimer = setTimeout(() => endBlobRound('time'), BLOB_ROUND_MS);
    blobTickTimer = setInterval(blobTick, 1000);
  } else if (state.game === 'pimple') {
    // The skin starts clean — gifts grow the first pimples.
    state.pimple.pimples = [];
    state.pimple.pops = {};
    state.pimple.winner = null;
    state.pimple.phase = 'popping';
    state.round.phase = 'popping';
    state.round.endsAt = now + PIMPLE_ROUND_MS;
    pimpleTimer = setTimeout(() => endPimpleRound('time'), PIMPLE_ROUND_MS);
  } else if (state.game === 'flight') {
    state.flight.destIndex = 0;
    const d0 = FLIGHT_DESTINATIONS[0];
    state.flight.dest = d0.name;
    state.flight.destMy = d0.nameMy;
    state.flight.flightNo = 'SL 921';
    state.flight.gate = 'A6';
    state.flight.boarded = [];
    state.flight.queue = [];
    state.flight.lastBoard = null;
    state.flight.phase = 'boarding';
    state.round.phase = 'boarding';
    state.round.endsAt = null;
    clearInterval(flightTickTimer);
    flightTickTimer = setInterval(flightTick, FLIGHT_BOARD_MS);
  }
  broadcastState();
}

function stopRound() {
  // v26 announcer: the quiz has no timer end (it cycles forever), so the
  // host stopping the round IS the quiz ending — name the top scorer.
  const wasActive = state.round.active;
  if (wasActive && state.game === 'quiz' && state.quiz.scores?.length) {
    const w = state.quiz.scores[0];
    broadcastFx({ type: 'win', game: 'quiz', winner: w.uid, nickname: w.nickname, reason: 'stop' });
  }
  clearTimers();
  state.hype = { active: false, startedAt: null };
  state.round.active = false;
  state.round.phase = 'idle';
  state.round.endsAt = null;
  if (state.game === 'quiz') state.quiz.phase = 'idle';
  if (state.game === 'penalty') state.penalty.phase = 'idle';
  if (state.game === 'squid') {
    state.squid.phase = 'idle';
    state.squid.lightEndsAt = null;
  }
  if (state.game === 'chairs') {
    clearTimeout(chairsMusicTimer); chairsMusicTimer = null;
    clearTimeout(chairsSitTimer); chairsSitTimer = null;
    state.chairs.phase = 'idle';
    state.chairs.musicEndsAt = null;
    state.chairs.sitEndsAt = null;
  }
  if (state.game === 'slap') {
    state.slap.phase = 'idle';
    state.slap.roundEndsAt = null;
  }
  if (state.game === 'dance') {
    clearTimeout(danceDropTimer); danceDropTimer = null;
    clearTimeout(danceSpotTimer); danceSpotTimer = null;
    state.dance.phase = 'idle';
    state.dance.drop = false;
    state.dance.spotlightUid = null;
    state.dance.dropEndsAt = null;
    state.dance.spotlightEndsAt = null;
    state.dance.roundEndsAt = null;
  }
  if (state.game === 'marble') {
    clearInterval(marbleTickTimer); marbleTickTimer = null;
    state.marble.phase = 'idle';
    state.marble.roundEndsAt = null;
  }
  if (state.game === 'evo') {
    state.evo.phase = 'idle';
    state.evo.roundEndsAt = null;
  }
  if (state.game === 'stick') {
    clearInterval(stickHitTimer); stickHitTimer = null;
    state.stick.phase = 'idle';
    state.stick.roundEndsAt = null;
  }
  if (state.game === 'battle') {
    clearInterval(battleHitTimer); battleHitTimer = null;
    state.battle.phase = 'idle';
    state.battle.roundEndsAt = null;
  }
  if (state.game === 'horse') {
    clearTimeout(horseCountdownTimer); horseCountdownTimer = null;
    state.horse.phase = 'idle';
    state.horse.roundEndsAt = null;
  }
  if (state.game === 'tower') {
    state.tower.phase = 'idle';
    state.tower.roundEndsAt = null;
  }
  if (state.game === 'football') {
    clearTimeout(footballGoalTimer); footballGoalTimer = null;
    state.football.phase = 'idle';
    state.football.roundEndsAt = null;
  }
  if (state.game === 'snake') {
    clearInterval(snakeTickTimer); snakeTickTimer = null;
    state.snake.phase = 'idle';
    state.snake.roundEndsAt = null;
  }
  if (state.game === 'math') {
    clearTimeout(mathQTimer); mathQTimer = null;
    state.math.phase = 'idle';
    state.math.roundEndsAt = null;
  }
  if (state.game === 'stairs') {
    state.stairs.phase = 'idle';
    state.stairs.roundEndsAt = null;
  }
  if (state.game === 'tightrope') {
    clearInterval(tightropeWindTimer); tightropeWindTimer = null;
    clearInterval(tightropeProgTimer); tightropeProgTimer = null;
    state.tightrope.phase = 'idle';
    state.tightrope.roundEndsAt = null;
  }
  if (state.game === 'blob') {
    clearInterval(blobTickTimer); blobTickTimer = null;
    state.blob.phase = 'idle';
    state.blob.roundEndsAt = null;
  }
  if (state.game === 'tank') {
    clearInterval(tankTickTimer); tankTickTimer = null;
    tankDuel = false;
    state.tank.phase = 'idle';
    state.tank.roundEndsAt = null;
  }
  if (state.game === 'boss') {
    state.boss.phase = 'idle';
    state.boss.roundEndsAt = null;
  }
  if (state.game === 'pimple') {
    state.pimple.phase = 'idle';
    state.pimple.roundEndsAt = null;
  }
  if (state.game === 'flight') {
    clearInterval(flightTickTimer); flightTickTimer = null;
    clearTimeout(flightFinalCallTimer); flightFinalCallTimer = null;
    clearTimeout(flightNextTimer); flightNextTimer = null;
    state.flight.phase = 'idle';
    state.flight.roundEndsAt = null;
  }
  if (state.game === 'race') state.race.phase = 'idle';
  if (state.game === 'debate') state.debate.phase = 'idle';
  if (state.game === 'yama') {
    // A soul mid-judgement goes back to the front of the queue.
    if (state.yama.current) state.yama.queue.unshift(state.yama.current);
    state.yama.current = null;
    state.yama.votes = { heaven: 0, hell: 0 };
    state.yama.bribes = 0;
    yamaBribers.clear();
    state.yama.verdict = null;
    state.yama.bribeWorked = null;
    state.yama.judgeEndsAt = null;
    state.yama.phase = 'idle';
  }
  broadcastState();
}

// ------------------------------------------------------- teams + hype ------
function setTeams(sel) {
  if (!sel) return;
  if (sel.t1) state.teams.t1 = resolveTeam(sel.t1, state.teams.t1);
  if (sel.t2) state.teams.t2 = resolveTeam(sel.t2, state.teams.t2);
  broadcastState();
}

// Tug teams follow the single shared picker (Debate card): in debate team
// mode the two debate sides ARE the tug teams. PL clubs keep their brand
// colors; other leagues get a distinct palette color per league slot.
const DEBATE_TEAM_COLORS = [
  { color: '#dc2626', light: '#fca5a5' },
  { color: '#2563eb', light: '#93c5fd' },
  { color: '#16a34a', light: '#86efac' },
  { color: '#d97706', light: '#fcd34d' },
  { color: '#7c3aed', light: '#c4b5fd' },
  { color: '#0891b2', light: '#67e8f9' },
  { color: '#db2777', light: '#f9a8d4' },
  { color: '#65a30d', light: '#bef264' },
];
function debateSideToTeam(side, league) {
  const pl = PL_TEAMS.find((t) => t.id === side.preset);
  const list = DEBATE_LEAGUES[league] || [];
  const idx = Math.max(0, list.findIndex((t) => t.id === side.preset));
  const pal = DEBATE_TEAM_COLORS[idx % DEBATE_TEAM_COLORS.length];
  const name = (side.customName || side.name || '').trim() || pl?.name || side.preset;
  const short = side.customName
    ? teamInitials(name, side.short || '')
    : (side.short || teamInitials(name, pl?.short || ''));
  return {
    preset: side.preset,
    name,
    short,
    initials: short,
    color: pl?.color || pal.color,
    light: pl?.light || pal.light,
    logo: (side.customPhoto || side.logo || pl?.crest || '').trim(),
    customName: side.customName || '',
    customLogo: side.customPhoto || '',
  };
}

// Pre-match hype (လေတိုက်): VS screen on the overlay; fans pick a side with
// comment 1/2 while hype runs. Start (startRound) keeps the picked sides.
function startHype() {
  if (state.scene !== 'game' || state.game !== 'tugofwar') setGame('tugofwar');
  clearTimers();
  state.tug.pos = 0;
  state.tug.team1 = [];
  state.tug.team2 = [];
  state.tug.winner = null;
  players.forEach((p) => { p.team = null; });
  state.hype = { active: true, startedAt: Date.now() };
  state.round.active = false;
  state.round.phase = 'hype';
  state.round.endsAt = null;
  broadcastState();
}

function resetScores() {
  state.tug.score = { t1: 0, t2: 0 };
  state.race.positions = [0, 0, 0, 0, 0];
  state.race.supporters = [[], [], [], [], []];
  state.race.winner = null;
  state.race.phase = 'idle';
  state.debate.votes = { a: 0, b: 0 };
  state.debate.winner = null;
  state.debate.phase = 'idle';
  state.yama.queue = [];
  state.yama.current = null;
  state.yama.heaven = [];
  state.yama.hell = [];
  state.yama.heavenScore = 0;
  state.yama.hellScore = 0;
  state.yama.votes = { heaven: 0, hell: 0 };
  state.yama.bribes = 0;
  yamaBribers.clear();
  state.yama.verdict = null;
  state.yama.bribeWorked = null;
  state.yama.judgeEndsAt = null;
  state.squid.players = [];
  state.squid.winner = null;
  state.squid.phase = 'idle';
  state.squid.light = 'green';
  state.squid.lightEndsAt = null;
  state.squid.glass = [];
  state.squid.revealed = [];
  state.chairs.players = [];
  state.chairs.chairs = 0;
  state.chairs.round = 0;
  state.chairs.winner = null;
  state.chairs.phase = 'idle';
  state.chairs.musicEndsAt = null;
  state.chairs.sitEndsAt = null;
  state.chairs.hearts = 0;
  state.slap.champion = null;
  state.slap.challenger = null;
  state.slap.queue = [];
  state.slap.hp = { champ: SLAP_HP, chall: SLAP_HP };
  state.slap.phase = 'idle';
  state.slap.winner = null;
  state.slap.roundEndsAt = null;
  slapSides.clear();
  state.dance.dancers = [];
  state.dance.hype = 0;
  state.dance.drop = false;
  state.dance.spotlightUid = null;
  state.dance.phase = 'idle';
  state.dance.winner = null;
  state.dance.dropEndsAt = null;
  state.dance.spotlightEndsAt = null;
  state.dance.roundEndsAt = null;
  state.marble.racers = [];
  state.marble.phase = 'idle';
  state.marble.winner = null;
  state.marble.roundEndsAt = null;
  state.evo.monsters = [];
  state.evo.phase = 'idle';
  state.evo.winner = null;
  state.evo.roundEndsAt = null;
  evoLastChat.clear();
  marbleLastLike.clear();
  state.stick.champion = null;
  state.stick.challenger = null;
  state.stick.queue = [];
  state.stick.phase = 'idle';
  state.stick.winner = null;
  state.stick.roundEndsAt = null;
  state.battle.teamA = [];
  state.battle.teamB = [];
  state.battle.kills = { a: 0, b: 0 };
  state.battle.phase = 'idle';
  state.battle.winner = null;
  state.battle.roundEndsAt = null;
  battleLastLike.clear();
  battleSides.clear();
  // v24 games — full reset to lobby state.
  state.horse.lanes.forEach((l) => { l.pos = 0; l.backers = 0; });
  state.horse.phase = 'idle';
  state.horse.winner = null;
  state.horse.roundEndsAt = null;
  horseLastBack.clear();
  horseBacks.clear();
  state.tower.pos = 50;
  state.tower.phase = 'idle';
  state.tower.winner = null;
  state.tower.roundEndsAt = null;
  towerLastPush.clear();
  towerSides.clear();
  state.football.pos = 50;
  state.football.goals = { a: 0, b: 0 };
  state.football.phase = 'idle';
  state.football.winner = null;
  state.football.roundEndsAt = null;
  footballLastPush.clear();
  footballSides.clear();
  state.snake.body = [];
  state.snake.dir = 'R';
  state.snake.apples = [];
  state.snake.bombs = [];
  state.snake.score = 0;
  state.snake.topFeeder = null;
  state.snake.fed = {};
  state.snake.phase = 'idle';
  state.snake.winner = null;
  state.snake.roundEndsAt = null;
  snakeLastDrop.clear();
  state.math.qIndex = -1;
  state.math.q = null;
  state.math.answered = [];
  state.math.scores = {};
  state.math.phase = 'idle';
  state.math.winner = null;
  state.math.roundEndsAt = null;
  state.stairs.height = 0;
  state.stairs.ups = {};
  state.stairs.phase = 'idle';
  state.stairs.winner = null;
  state.stairs.roundEndsAt = null;
  stairsLastStep.clear();
  state.tightrope.progress = 0;
  state.tightrope.balance = 0;
  state.tightrope.steadied = {};
  state.tightrope.phase = 'idle';
  state.tightrope.winner = null;
  state.tightrope.crossed = false;
  state.tightrope.roundEndsAt = null;
  tightropeLastSteady.clear();
  state.blob.blobs = [];
  state.blob.phase = 'idle';
  state.blob.winner = null;
  state.blob.roundEndsAt = null;
  blobLastHit.clear();
  state.tank.tanks = [];
  state.tank.phase = 'idle';
  state.tank.winner = null;
  state.tank.roundEndsAt = null;
  tankDuel = false;
  tankLastFire.clear();
  tankLastLike.clear();
  state.boss.level = 1;
  state.boss.hp = BOSS_BASE_HP;
  state.boss.maxHp = BOSS_BASE_HP;
  state.boss.dmg = {};
  state.boss.phase = 'idle';
  state.boss.mvp = null;
  state.boss.roundEndsAt = null;
  state.boss.roar50 = false;
  state.boss.roar25 = false;
  bossLastHit.clear();
  bossLastLike.clear();
  state.pimple.pimples = [];
  state.pimple.pops = {};
  state.pimple.phase = 'idle';
  state.pimple.winner = null;
  state.pimple.roundEndsAt = null;
  pimpleLastPop.clear();
  clearInterval(flightTickTimer); flightTickTimer = null;
  clearTimeout(flightFinalCallTimer); flightFinalCallTimer = null;
  clearTimeout(flightNextTimer); flightNextTimer = null;
  state.flight.destIndex = 0;
  state.flight.dest = FLIGHT_DESTINATIONS[0].name;
  state.flight.destMy = FLIGHT_DESTINATIONS[0].nameMy;
  state.flight.flightNo = 'SL 921';
  state.flight.gate = 'A6';
  state.flight.boarded = [];
  state.flight.queue = [];
  state.flight.passports = {};
  state.flight.lastBoard = null;
  state.flight.phase = 'idle';
  state.flight.flightsDone = 0;
  state.flight.roundEndsAt = null;
  state.gamelist.votes = { slap: 0, stick: 0, tugofwar: 0, battle: 0, debate: 0, tower: 0, football: 0, race: 0, marble: 0, penalty: 0, horse: 0, stairs: 0, chairs: 0, squid: 0, yama: 0, snake: 0, tightrope: 0, tank: 0, boss: 0, quiz: 0, uno: 0, math: 0, dance: 0, evo: 0, blob: 0, pimple: 0, flight: 0 };
  state.festival.coins = {};
  state.festival.bought = [];
  state.temple.merit = {};
  state.temple.lanterns = [];
  state.temple.fortunes = [];
  state.temple.lastFishAt = 0;
  state.temple.lastBellAt = 0;
  templeLastLantern.clear();
  templeLastFortune.clear();
  state.printer.papers = [];
  printerLastPrint.clear();
  state.yama.phase = 'idle';
  quizScores.clear();
  penaltyScores.clear();
  state.quiz.scores = [];
  state.penalty.scores = [];
  broadcastState();
}

function setGame(game) {
  if (game === 'hall' || game === 'bar' || game === 'club' || game === 'protest' || game === 'gamelist' || game === 'festival' || game === 'printer') {
    // Switch the overlay to a hangout scene (Dhamma Hall / Bar / Club /
    // Protest / Game List menu / Festival market / Virtual printer).
    stopRound();
    state.scene = game;
    if (game === 'gamelist') {
      // Fresh vote every time the menu opens.
      state.gamelist.votes = { slap: 0, stick: 0, tugofwar: 0, battle: 0, debate: 0, tower: 0, football: 0, race: 0, marble: 0, penalty: 0, horse: 0, stairs: 0, chairs: 0, squid: 0, yama: 0, snake: 0, tightrope: 0, tank: 0, boss: 0, quiz: 0, uno: 0, math: 0, dance: 0, evo: 0, blob: 0, pimple: 0 };
    }
    broadcastState();
    return;
  }
  if (!GAMES[game]) return;
  stopRound();
  state.scene = 'game';
  state.game = game;
  state.round.roundNo = 0;
  broadcastState();
}

// ------------------------------------------------------------- tug of war ---
function endTugRound(reason) {
  if (!state.round.active || state.game !== 'tugofwar') return;
  clearTimeout(tugTimer);
  tugTimer = null;
  let winner = null;
  if (state.tug.pos > 0) winner = 't1';
  else if (state.tug.pos < 0) winner = 't2';
  state.tug.winner = winner;
  if (winner) state.tug.score[winner] += 1;
  state.round.phase = 'ended';
  state.round.active = false;
  state.round.endsAt = null;
  broadcastFx({ type: 'win', game: 'tugofwar', winner, reason });
  broadcastState();
}

function tugPush(team, amount) {
  if (!state.round.active || state.game !== 'tugofwar' || state.round.phase !== 'playing') return;
  state.tug.pos = Math.max(-TUG_WIN, Math.min(TUG_WIN, state.tug.pos + (team === 't1' ? amount : -amount)));
  if (Math.abs(state.tug.pos) >= TUG_WIN) endTugRound('pull');
  broadcastState();
}

// Join (or switch to) a tug side. fx fires only when the side changes.
function joinTugTeam(uid, player, team) {
  if (player.team === team) return;
  const from = team === 't1' ? state.tug.team2 : state.tug.team1;
  const to = team === 't1' ? state.tug.team1 : state.tug.team2;
  const i = from.indexOf(uid);
  if (i >= 0) from.splice(i, 1);
  if (!to.includes(uid)) to.push(uid);
  player.team = team;
  broadcastFx({ type: 'join', game: 'tugofwar', uid, nickname: player.nickname, team });
}

// ------------------------------------------------------------------- race ---
// 5 racers (lanes 1-5), viewers cheer by commenting the racer's number.
// First to 100% wins; on the 180s timer the leader wins (draw if nobody moved).
function setRaceType(type) {
  if (type !== 'running' && type !== 'swimming') return;
  if (state.round.active && state.game === 'race') stopRound();
  state.race.type = type;
  broadcastState();
}

// A viewer backs one racer — recorded for the supporter counts + like/gift pushes.
function supportRacer(uid, player, n) {
  for (let i = 0; i < 5; i++) {
    const list = state.race.supporters[i];
    const idx = list.indexOf(uid);
    if (idx >= 0 && i !== n - 1) list.splice(idx, 1);
  }
  const list = state.race.supporters[n - 1];
  if (!list.includes(uid)) list.push(uid);
  player.racePick = n;
}

function raceBoost(n, amount) {
  if (!state.round.active || state.game !== 'race' || state.round.phase !== 'racing') return;
  const i = n - 1;
  state.race.positions[i] = Math.min(RACE_WIN, state.race.positions[i] + amount);
  if (state.race.positions[i] >= RACE_WIN) {
    state.race.winner = n;
    endRaceRound('finish');
    return;
  }
  broadcastState();
}

function endRaceRound(reason) {
  if (!state.round.active || state.game !== 'race') return;
  clearTimeout(raceTimer);
  raceTimer = null;
  let winner = state.race.winner;
  if (reason !== 'finish') {
    // Time up — the leader wins; a draw if nobody moved at all.
    const max = Math.max(...state.race.positions);
    winner = max > 0 ? state.race.positions.indexOf(max) + 1 : null;
    state.race.winner = winner;
  }
  state.race.phase = 'finished';
  state.round.phase = 'finished';
  state.round.active = false;
  state.round.endsAt = null;
  broadcastFx({ type: 'win', game: 'race', winner, reason });
  broadcastState();
}

// ------------------------------------------------------------------ squid ---
// Squid Game — two modes on one field. Red Light Green Light: comment "1"
// steps forward on green; moving on red gets you shot (eliminated); first
// to SQUID_FINISH_STEPS wins. Glass Bridge: comment L/R per panel; the
// wrong side shatters (eliminated) and reveals the safe side; first across
// SQUID_GLASS_PANELS wins. The safe sides (state.squid.glass) are NEVER
// serialized — the overlay only learns them via state.squid.revealed.
// Likes step +1 on green, gifts step +2 on green; neither moves you on
// red or on glass (a gift is not movement). Join works any time the game
// is picked, even before Start — newcomers start at the start line.
// Changing the mode stops a running round — a new mode is a new game.
function squidJoin(uid, player) {
  if (state.squid.players.some((pl) => pl.uid === uid)) return false;
  if (state.squid.players.length >= SQUID_PLAYERS_MAX) return false;
  state.squid.players.push({ uid, nickname: player.nickname, pos: 0, out: false, lastPick: null });
  broadcastFx({ type: 'squidJoin', uid, nickname: player.nickname });
  broadcastState();
  return true;
}
function squidStep(uid, player, amount = 1, fromComment = false) {
  // Red Light Green Light: only during green, throttled 1.5s per viewer.
  if (state.game !== 'squid' || state.squid.mode !== 'redlight' || !state.round.active || state.squid.phase !== 'playing') return false;
  const pl = state.squid.players.find((x) => x.uid === uid);
  if (!pl || pl.out) return false;
  if (state.squid.light === 'red') {
    // Caught moving on red — eliminated. Likes/gifts are not movement,
    // so they never get you shot: only comment steps count as moving.
    if (!fromComment) return false;
    pl.out = true;
    broadcastFx({ type: 'squidOut', uid, nickname: pl.nickname, reason: 'red' });
    checkSquidEnd();
    broadcastState();
    return false;
  }
  const now = Date.now();
  if (now - (squidLastStep.get(uid) || 0) < SQUID_STEP_THROTTLE_MS) return false;
  squidLastStep.set(uid, now);
  pl.pos = Math.min(SQUID_FINISH_STEPS, pl.pos + amount);
  if (pl.pos >= SQUID_FINISH_STEPS) { endSquidRound('finish', uid); return true; }
  broadcastState();
  return true;
}
function squidPick(uid, player, side) {
  // Glass Bridge: L/R per panel; wrong side = fall (eliminated).
  if (state.game !== 'squid' || state.squid.mode !== 'glass' || !state.round.active || state.squid.phase !== 'playing') return false;
  const pl = state.squid.players.find((x) => x.uid === uid);
  if (!pl || pl.out) return false;
  const now = Date.now();
  if (now - (squidLastStep.get(uid) || 0) < SQUID_STEP_THROTTLE_MS) return false;
  squidLastStep.set(uid, now);
  const panel = pl.pos; // next panel to cross (0..7)
  if (panel >= SQUID_GLASS_PANELS) return false;
  const safe = state.squid.glass[panel];
  pl.lastPick = side;
  if (side === safe) {
    pl.pos += 1;
    if (!state.squid.revealed.some((r) => r.panel === panel)) state.squid.revealed.push({ panel, side });
    if (pl.pos >= SQUID_GLASS_PANELS) { endSquidRound('finish', uid); return true; }
    broadcastState();
    return true;
  }
  // Wrong side — the panel shatters; the other side is revealed safe.
  pl.out = true;
  if (!state.squid.revealed.some((r) => r.panel === panel)) state.squid.revealed.push({ panel, side: safe });
  broadcastFx({ type: 'squidOut', uid, nickname: pl.nickname, reason: 'glass' });
  checkSquidEnd();
  broadcastState();
  return false;
}
function squidFlipLight() {
  if (!state.round.active || state.game !== 'squid' || state.squid.mode !== 'redlight' || state.squid.phase !== 'playing') return;
  const now = Date.now();
  if (state.squid.light === 'green') {
    state.squid.light = 'red';
    state.squid.lightEndsAt = now + SQUID_RED_MS;
    squidLightTimer = setTimeout(squidFlipLight, SQUID_RED_MS);
  } else {
    state.squid.light = 'green';
    state.squid.lightEndsAt = now + SQUID_GREEN_MS;
    squidLightTimer = setTimeout(squidFlipLight, SQUID_GREEN_MS);
  }
  broadcastState();
}
function checkSquidEnd() {
  // Everyone out — the round ends with no winner.
  if (state.squid.players.length && state.squid.players.every((pl) => pl.out)) endSquidRound('allout');
}
function endSquidRound(reason, winnerUid) {
  if (!state.round.active || state.game !== 'squid') return;
  clearTimeout(squidTimer); squidTimer = null;
  clearTimeout(squidLightTimer); squidLightTimer = null;
  let winner = winnerUid || state.squid.winner || null;
  if (reason === 'time') {
    // Time up — the furthest alive player wins; a draw if nobody moved.
    const alive = state.squid.players.filter((pl) => !pl.out);
    const max = alive.length ? Math.max(...alive.map((pl) => pl.pos)) : 0;
    winner = max > 0 ? alive.find((pl) => pl.pos === max).uid : null;
  }
  state.squid.winner = winner;
  state.squid.phase = 'finished';
  state.squid.lightEndsAt = null;
  state.round.phase = 'finished';
  state.round.active = false;
  state.round.endsAt = null;
  const winnerName = winner ? (state.squid.players.find((pl) => pl.uid === winner)?.nickname || winner) : null;
  broadcastFx({ type: 'win', game: 'squid', winner, nickname: winnerName, reason });
  broadcastState();
}
function setSquidMode(mode) {
  if (mode !== 'redlight' && mode !== 'glass') return;
  if (state.round.active && state.game === 'squid') stopRound();
  state.squid.mode = mode;
  broadcastState();
}

// ------------------------------------------------------- musical chairs ---
// Musical Chairs — players walk while the music plays; when it stops,
// "sit" / "ထိုင်" claims one of (alive - 1) chairs. One player per round
// is left standing and is out; the last one sitting wins. Join works any
// time the game is picked, even before Start.
function chairsJoin(uid, player) {
  if (state.chairs.players.some((pl) => pl.uid === uid)) return false;
  if (state.chairs.players.length >= CHAIRS_PLAYERS_MAX) return false;
  state.chairs.players.push({ uid, nickname: player.nickname, seated: false, out: false, sat: 0 });
  broadcastFx({ type: 'chairsJoin', uid, nickname: player.nickname });
  broadcastState();
  return true;
}
function startChairsMusic() {
  // One music round: chairs = alive - 1, music for a random 8-14s.
  if (!state.round.active || state.game !== 'chairs' || state.chairs.phase === 'finished') return;
  const alive = state.chairs.players.filter((pl) => !pl.out);
  state.chairs.chairs = Math.max(0, alive.length - 1);
  state.chairs.round += 1;
  state.chairs.phase = 'music';
  const ms = CHAIRS_MUSIC_MIN_MS + Math.random() * (CHAIRS_MUSIC_MAX_MS - CHAIRS_MUSIC_MIN_MS);
  state.chairs.musicEndsAt = Date.now() + ms;
  state.chairs.sitEndsAt = null;
  chairsMusicTimer = setTimeout(stopChairsMusic, ms);
  broadcastState();
}
function stopChairsMusic() {
  // Music stopped — 5s to type "sit" and claim a chair.
  if (!state.round.active || state.game !== 'chairs' || state.chairs.phase !== 'music') return;
  state.chairs.phase = 'sit';
  state.chairs.musicEndsAt = null;
  state.chairs.sitEndsAt = Date.now() + CHAIRS_SIT_MS;
  chairsSitTimer = setTimeout(resolveChairsSit, CHAIRS_SIT_MS);
  broadcastState();
}
function chairsSit(uid, player) {
  if (state.game !== 'chairs' || !state.round.active || state.chairs.phase !== 'sit') return false;
  const pl = state.chairs.players.find((x) => x.uid === uid);
  if (!pl || pl.out || pl.seated) return false;
  const now = Date.now();
  if (now - (chairsLastSit.get(uid) || 0) < 1500) return false;
  chairsLastSit.set(uid, now);
  // Chairs are limited — first come, first seated.
  const seatedCount = state.chairs.players.filter((x) => x.seated && !x.out).length;
  if (seatedCount >= state.chairs.chairs) return false;
  pl.seated = true;
  pl.sat += 1;
  broadcastFx({ type: 'chairsSit', uid, nickname: pl.nickname });
  // Everyone alive sat already — resolve at once, no waiting.
  const alive = state.chairs.players.filter((x) => !x.out);
  if (alive.every((x) => x.seated)) {
    clearTimeout(chairsSitTimer); chairsSitTimer = null;
    resolveChairsSit();
    return true;
  }
  broadcastState();
  return true;
}
function resolveChairsSit() {
  if (!state.round.active || state.game !== 'chairs' || state.chairs.phase !== 'sit') return;
  clearTimeout(chairsSitTimer); chairsSitTimer = null;
  state.chairs.sitEndsAt = null;
  const leftOut = state.chairs.players.filter((pl) => !pl.out && !pl.seated);
  leftOut.forEach((pl) => { pl.out = true; });
  if (leftOut.length) {
    broadcastFx({ type: 'chairsOut', names: leftOut.map((pl) => pl.nickname) });
  }
  const alive = state.chairs.players.filter((pl) => !pl.out);
  if (alive.length === 0) { endChairsRound('allout'); return; }
  if (alive.length === 1) { endChairsRound('finish', alive[0].uid); return; }
  alive.forEach((pl) => { pl.seated = false; });
  startChairsMusic();
}
function endChairsRound(reason, winnerUid) {
  if (!state.round.active || state.game !== 'chairs') return;
  clearTimeout(chairsTimer); chairsTimer = null;
  clearTimeout(chairsMusicTimer); chairsMusicTimer = null;
  clearTimeout(chairsSitTimer); chairsSitTimer = null;
  let winner = winnerUid || state.chairs.winner || null;
  if (reason === 'time') {
    // Time up — the alive player who claimed the most chairs wins; a draw
    // if nobody sat at all.
    const alive = state.chairs.players.filter((pl) => !pl.out);
    const max = alive.length ? Math.max(...alive.map((pl) => pl.sat)) : 0;
    winner = max > 0 ? alive.find((pl) => pl.sat === max).uid : null;
  }
  state.chairs.winner = winner;
  state.chairs.phase = 'finished';
  state.chairs.musicEndsAt = null;
  state.chairs.sitEndsAt = null;
  state.round.phase = 'finished';
  state.round.active = false;
  state.round.endsAt = null;
  const winnerName = winner ? (state.chairs.players.find((pl) => pl.uid === winner)?.nickname || winner) : null;
  broadcastFx({ type: 'win', game: 'chairs', winner, nickname: winnerName, reason });
  broadcastState();
}

// ------------------------------------------------------------ slap arena ---
// Slap Arena — champion (with win streak) vs challenger, HP 100 each.
// Viewers back 'champ' or 'chall'; their slaps hurt the OTHER side.
// Join works any time the game is picked: first joiner becomes champion,
// second becomes challenger, the rest queue up.
function slapJoin(uid, player) {
  const s = state.slap;
  if (s.champion?.uid === uid || s.challenger?.uid === uid || s.queue.some((q) => q.uid === uid)) return false;
  if (!s.champion) {
    s.champion = { uid, nickname: player.nickname, streak: 0 };
    broadcastFx({ type: 'slapChampion', uid, nickname: player.nickname });
  } else if (!s.challenger) {
    s.challenger = { uid, nickname: player.nickname };
    broadcastFx({ type: 'slapChallenger', uid, nickname: player.nickname });
  } else {
    if (s.queue.length >= SLAP_QUEUE_MAX) return false;
    s.queue.push({ uid, nickname: player.nickname });
    broadcastFx({ type: 'slapQueue', uid, nickname: player.nickname });
  }
  broadcastState();
  return true;
}
function slapHit(uid, player, side, amount, fromComment = false) {
  // side = the side the viewer backs; damage lands on the OTHER side.
  if (state.game !== 'slap' || !state.round.active || state.slap.phase !== 'fighting') return false;
  if (side !== 'champ' && side !== 'chall') return false;
  if (fromComment) {
    const now = Date.now();
    if (now - (slapLastHit.get(uid) || 0) < SLAP_HIT_THROTTLE_MS) return false;
    slapLastHit.set(uid, now);
  }
  slapSides.set(uid, side);
  const target = side === 'champ' ? 'chall' : 'champ';
  state.slap.hp[target] = Math.max(0, state.slap.hp[target] - amount);
  broadcastFx({ type: 'slapHit', side: target, dmg: amount, hp: { ...state.slap.hp } });
  if (state.slap.hp[target] <= 0) { endSlapRound('ko', side); return true; }
  broadcastState();
  return true;
}
function slapHeal(side, amount) {
  if (state.game !== 'slap' || state.slap.phase !== 'fighting') return;
  if (side !== 'champ' && side !== 'chall') return;
  state.slap.hp[side] = Math.min(SLAP_HP, state.slap.hp[side] + amount);
}
function endSlapRound(reason, winnerSide) {
  if (!state.round.active || state.game !== 'slap') return;
  clearTimeout(slapTimer); slapTimer = null;
  let side = winnerSide;
  if (reason === 'time') {
    // Time up — higher HP wins; a draw if exactly tied.
    if (state.slap.hp.champ === state.slap.hp.chall) side = null;
    else side = state.slap.hp.champ > state.slap.hp.chall ? 'champ' : 'chall';
  }
  let winner = null;
  if (side === 'champ' && state.slap.champion) {
    // Champion keeps the seat and the streak grows; the beaten challenger
    // leaves and the next in queue steps up.
    state.slap.champion.streak += 1;
    winner = { side: 'champ', uid: state.slap.champion.uid, nickname: state.slap.champion.nickname };
    state.slap.challenger = state.slap.queue.shift() || null;
  } else if (side === 'chall' && state.slap.challenger) {
    // Challenger takes the champion seat; the next in queue steps up.
    const next = state.slap.queue.shift() || null;
    state.slap.champion = { uid: state.slap.challenger.uid, nickname: state.slap.challenger.nickname, streak: 1 };
    state.slap.challenger = next;
    winner = { side: 'chall', uid: state.slap.champion.uid, nickname: state.slap.champion.nickname };
  }
  state.slap.winner = winner;
  state.slap.phase = 'finished';
  state.slap.roundEndsAt = null;
  state.round.phase = 'finished';
  state.round.active = false;
  state.round.endsAt = null;
  broadcastFx({ type: 'win', game: 'slap', winner: winner?.uid || null, nickname: winner?.nickname || null, reason, streak: state.slap.champion?.streak || 0 });
  broadcastState();
}

// ------------------------------------------------------- Dance Floor ------
function danceJoin(uid, player) {
  if (state.game !== 'dance' || state.scene !== 'game') return false;
  if (state.dance.dancers.find((x) => x.uid === uid)) return true; // already on the floor — a chat is just hype
  if (state.dance.dancers.length >= DANCE_PLAYERS_MAX) return false;
  state.dance.dancers.push({ uid, nickname: player.nickname, size: 1, spotlight: false });
  broadcastFx({ type: 'danceJoin', game: 'dance', uid, nickname: player.nickname });
  broadcastState();
  return true;
}
function danceHype(n) {
  if (state.game !== 'dance' || state.scene !== 'game') return;
  if (state.dance.phase !== 'party' || state.dance.drop) return;
  state.dance.hype = Math.min(DANCE_HYPE_MAX, state.dance.hype + n);
  if (state.dance.hype >= DANCE_HYPE_MAX) danceDrop();
  broadcastState();
}
function danceDrop() {
  if (state.dance.drop) return;
  state.dance.drop = true;
  state.dance.dropEndsAt = Date.now() + DANCE_DROP_MS;
  state.dance.hype = 0;
  broadcastFx({ type: 'danceDrop', game: 'dance' });
  clearTimeout(danceDropTimer);
  danceDropTimer = setTimeout(() => {
    state.dance.drop = false;
    state.dance.dropEndsAt = null;
    broadcastState();
  }, DANCE_DROP_MS);
  broadcastState();
}
function danceSpotlight(uid, player) {
  if (state.game !== 'dance' || state.scene !== 'game') return false;
  danceJoin(uid, player);
  const d = state.dance.dancers.find((x) => x.uid === uid);
  if (!d) return false;
  // A gift grows the dancer one size tier (max 3) and takes the spotlight.
  d.size = Math.min(3, d.size + 1);
  state.dance.dancers.forEach((x) => { x.spotlight = false; });
  d.spotlight = true;
  state.dance.spotlightUid = uid;
  state.dance.spotlightEndsAt = Date.now() + DANCE_SPOTLIGHT_MS;
  broadcastFx({ type: 'danceSpotlight', game: 'dance', uid, nickname: player.nickname });
  clearTimeout(danceSpotTimer);
  danceSpotTimer = setTimeout(() => {
    d.spotlight = false;
    if (state.dance.spotlightUid === uid) state.dance.spotlightUid = null;
    state.dance.spotlightEndsAt = null;
    broadcastState();
  }, DANCE_SPOTLIGHT_MS);
  broadcastState();
  return true;
}
function endDanceRound(reason) {
  if (!state.round.active || state.game !== 'dance') return;
  clearTimeout(danceTimer); danceTimer = null;
  // The party ends with one last DROP for everyone still on the floor.
  state.dance.phase = 'finished';
  state.dance.roundEndsAt = null;
  state.round.phase = 'finished';
  state.round.active = false;
  state.round.endsAt = null;
  broadcastFx({ type: 'danceDrop', game: 'dance', final: true });
  broadcastState();
}

// ------------------------------------------------------- Marble Race ------
function marbleJoin(uid, player) {
  if (state.game !== 'marble' || state.scene !== 'game') return false;
  if (state.marble.phase === 'racing' || state.marble.phase === 'finished') return false; // lobby only
  if (state.marble.racers.find((r) => r.uid === uid)) return true;
  if (state.marble.racers.length >= MARBLE_RACERS_MAX) return false;
  state.marble.racers.push({ uid, nickname: player.nickname, pos: 0, boost: 0, out: false });
  broadcastFx({ type: 'marbleJoin', game: 'marble', uid, nickname: player.nickname });
  broadcastState();
  return true;
}
function marbleTick() {
  if (state.game !== 'marble' || state.marble.phase !== 'racing') return;
  let finished = null;
  for (const r of state.marble.racers) {
    if (r.out) continue;
    // Base roll 1-3 per tick; a boosted marble rolls +3 more per tick.
    let step = 1 + Math.floor(Math.random() * 3);
    if (r.boost > 0) { step += 3; r.boost -= 1; }
    r.pos = Math.min(MARBLE_WIN_POS, r.pos + step);
    if (r.pos >= MARBLE_WIN_POS) finished = r;
  }
  if (finished) endMarbleRound('finish', finished.uid);
  broadcastState();
}
function marbleBoost(uid, player) {
  if (state.game !== 'marble' || state.marble.phase !== 'racing') return false;
  const r = state.marble.racers.find((x) => x.uid === uid);
  if (!r || r.out) return false;
  r.boost += MARBLE_BOOST_TICKS;
  broadcastFx({ type: 'marbleBoost', game: 'marble', uid, nickname: player.nickname });
  broadcastState();
  return true;
}
function marbleBanana(uid, player) {
  if (state.game !== 'marble' || state.marble.phase !== 'racing') return false;
  // A banana peel lands in front of the leader — they skid back 5.
  const alive = state.marble.racers.filter((r) => !r.out);
  if (alive.length < 2) return false;
  const leader = alive.reduce((a, b) => (b.pos > a.pos ? b : a));
  leader.pos = Math.max(0, leader.pos - MARBLE_BANANA_DMG);
  broadcastFx({ type: 'marbleBanana', game: 'marble', uid: leader.uid, nickname: leader.nickname, by: player.nickname });
  broadcastState();
  return true;
}
function marbleLike(uid, player, n) {
  // A like nudges your own marble +1 (throttled per viewer).
  if (state.game !== 'marble' || state.marble.phase !== 'racing') return false;
  const now = Date.now();
  if (now - (marbleLastLike.get(uid) || 0) < 1500) return false;
  marbleLastLike.set(uid, now);
  const r = state.marble.racers.find((x) => x.uid === uid);
  if (!r || r.out) return false;
  r.pos = Math.min(MARBLE_WIN_POS, r.pos + 1);
  if (r.pos >= MARBLE_WIN_POS) endMarbleRound('finish', r.uid);
  broadcastState();
  return true;
}
function endMarbleRound(reason, winnerUid) {
  if (!state.round.active || state.game !== 'marble') return;
  clearInterval(marbleTickTimer); marbleTickTimer = null;
  clearTimeout(marbleTimer); marbleTimer = null;
  let winner = null;
  if (reason === 'finish') winner = winnerUid || null;
  else {
    const alive = state.marble.racers.filter((r) => !r.out);
    if (alive.length > 0) winner = alive.reduce((a, b) => (b.pos > a.pos ? b : a)).uid;
  }
  state.marble.winner = winner;
  state.marble.phase = 'finished';
  state.marble.roundEndsAt = null;
  state.round.phase = 'finished';
  state.round.active = false;
  state.round.endsAt = null;
  const wp = state.marble.racers.find((r) => r.uid === winner);
  broadcastFx({ type: 'win', game: 'marble', winner, nickname: wp?.nickname || null, reason });
  broadcastState();
}

// ------------------------------------------------------- Evo Monster ------
function evoStageOf(xp) {
  let stage = 0;
  for (let i = 0; i < EVO_STAGES.length; i++) if (xp >= EVO_STAGES[i].xp) stage = i;
  return stage;
}
function evoJoin(uid, player) {
  if (state.game !== 'evo' || state.scene !== 'game') return false;
  if (state.evo.monsters.find((x) => x.uid === uid)) return true;
  if (state.evo.monsters.length >= EVO_MONSTERS_MAX) return false;
  // The Legendary form (fire/ice/storm/dark) is fixed per viewer.
  const form = Math.abs([...uid].reduce((a, c) => a + c.charCodeAt(0), 0)) % EVO_FORMS.length;
  state.evo.monsters.push({ uid, nickname: player.nickname, xp: 0, stage: 0, form });
  broadcastFx({ type: 'evoJoin', game: 'evo', uid, nickname: player.nickname });
  broadcastState();
  return true;
}
function evoGainXp(uid, player, amount) {
  if (state.game !== 'evo' || state.scene !== 'game') return false;
  const m = state.evo.monsters.find((x) => x.uid === uid);
  if (!m) return false;
  const before = m.stage;
  m.xp += amount;
  m.stage = evoStageOf(m.xp);
  if (m.stage > before) {
    broadcastFx({ type: 'evoEvolve', game: 'evo', uid, nickname: player.nickname, stage: m.stage, stageName: EVO_STAGES[m.stage].name });
  }
  broadcastState();
  return true;
}
function endEvoRound(reason) {
  if (!state.round.active || state.game !== 'evo') return;
  clearTimeout(evoTimer); evoTimer = null;
  // Highest stage wins; XP breaks the tie.
  const ranked = [...state.evo.monsters].sort((a, b) => (b.stage - a.stage) || (b.xp - a.xp));
  const winner = ranked.length > 0 ? ranked[0].uid : null;
  state.evo.winner = winner;
  state.evo.phase = 'finished';
  state.evo.roundEndsAt = null;
  state.round.phase = 'finished';
  state.round.active = false;
  state.round.endsAt = null;
  const wp = state.evo.monsters.find((m) => m.uid === winner);
  broadcastFx({ type: 'win', game: 'evo', winner, nickname: wp?.nickname || null, reason, stageName: wp ? EVO_STAGES[wp.stage].name : null });
  broadcastState();
}

// ----------------------------------------------------- Stick Fighters ------
function stickNewFighter(uid, nickname) {
  return { uid, nickname, hp: STICK_HP, maxHp: STICK_HP, banked: 0, streak: 0, cls: 0 };
}
function stickClassOf(banked) {
  let cls = 0;
  for (let i = 0; i < STICK_CLASSES.length; i++) if (banked >= STICK_CLASSES[i].banked) cls = i;
  return cls;
}
function stickJoin(uid, player) {
  if (state.game !== 'stick' || state.scene !== 'game') return false;
  if (state.stick.champion?.uid === uid || state.stick.challenger?.uid === uid || state.stick.queue.some((q) => q.uid === uid)) return true;
  if (!state.stick.champion) {
    state.stick.champion = stickNewFighter(uid, player.nickname);
    broadcastFx({ type: 'stickChampion', game: 'stick', uid, nickname: player.nickname });
  } else if (!state.stick.challenger) {
    state.stick.challenger = stickNewFighter(uid, player.nickname);
    broadcastFx({ type: 'stickChallenger', game: 'stick', uid, nickname: player.nickname });
  } else {
    if (state.stick.queue.length >= STICK_QUEUE_MAX) return false;
    state.stick.queue.push({ uid, nickname: player.nickname });
    broadcastFx({ type: 'stickQueue', game: 'stick', uid, nickname: player.nickname });
  }
  broadcastState();
  return true;
}
function stickFighterOf(uid) {
  if (state.stick.champion?.uid === uid) return { f: state.stick.champion, side: 'champ' };
  if (state.stick.challenger?.uid === uid) return { f: state.stick.challenger, side: 'chall' };
  return null;
}
function stickHitTick() {
  if (state.game !== 'stick' || state.stick.phase !== 'fighting') return;
  const c = state.stick.champion, d = state.stick.challenger;
  if (!c || !d) return;
  // Each fighter hits the other: base 3-8 + class damage; the underdog
  // (lower HP) hits 50% harder, so a fresh challenger can topple a whale.
  const hit = (atk, def) => {
    const underdog = atk.hp < def.hp ? 1.5 : 1;
    return Math.max(1, Math.round((3 + Math.floor(Math.random() * 6) + STICK_CLASSES[atk.cls].dmg) * underdog));
  };
  const dmgToChall = hit(c, d);
  const dmgToChamp = hit(d, c);
  d.hp = Math.max(0, d.hp - dmgToChall);
  c.hp = Math.max(0, c.hp - dmgToChamp);
  broadcastFx({ type: 'stickHit', game: 'stick', side: 'chall', dmg: dmgToChall, hp: d.hp });
  broadcastFx({ type: 'stickHit', game: 'stick', side: 'champ', dmg: dmgToChamp, hp: c.hp });
  if (d.hp <= 0 && c.hp <= 0) endStickRound('ko', null); // double KO — draw
  else if (d.hp <= 0) endStickRound('ko', 'champ');
  else if (c.hp <= 0) endStickRound('ko', 'chall');
  else broadcastState();
}
function stickPowerUp(uid, player, amount) {
  // A gift banks HP onto your fighter (+10 per coin) and upgrades the
  // class at the banked thresholds; on stage it also heals live.
  if (state.game !== 'stick' || state.scene !== 'game') return false;
  const slot = stickFighterOf(uid);
  if (!slot) return false;
  const before = slot.f.cls;
  slot.f.banked += amount;
  slot.f.cls = stickClassOf(slot.f.banked);
  if (state.stick.phase === 'fighting') slot.f.hp = Math.min(slot.f.maxHp, slot.f.hp + amount);
  broadcastFx({ type: 'stickPowerUp', game: 'stick', uid, nickname: player.nickname, side: slot.side, cls: slot.f.cls, upgraded: slot.f.cls > before });
  broadcastState();
  return true;
}
function stickHeal(uid, player, amount) {
  if (state.game !== 'stick' || state.stick.phase !== 'fighting') return false;
  const slot = stickFighterOf(uid);
  if (!slot) return false;
  slot.f.hp = Math.min(slot.f.maxHp, slot.f.hp + amount);
  broadcastState();
  return true;
}
function endStickRound(reason, winnerSide) {
  if (!state.round.active || state.game !== 'stick') return;
  clearInterval(stickHitTimer); stickHitTimer = null;
  clearTimeout(stickTimer); stickTimer = null;
  let side = winnerSide;
  if (reason === 'time') {
    if (!state.stick.champion || !state.stick.challenger) side = null;
    else if (state.stick.champion.hp === state.stick.challenger.hp) side = null;
    else side = state.stick.champion.hp > state.stick.challenger.hp ? 'champ' : 'chall';
  }
  let winner = null;
  if (side === 'champ' && state.stick.champion) {
    // Champion keeps the seat AND the wounds — HP is never reset on a win.
    state.stick.champion.streak += 1;
    winner = { side: 'champ', uid: state.stick.champion.uid, nickname: state.stick.champion.nickname };
    const next = state.stick.queue.shift() || null;
    state.stick.challenger = next ? stickNewFighter(next.uid, next.nickname) : null;
  } else if (side === 'chall' && state.stick.challenger) {
    const next = state.stick.queue.shift() || null;
    state.stick.champion = { uid: state.stick.challenger.uid, nickname: state.stick.challenger.nickname, hp: state.stick.challenger.hp, maxHp: state.stick.challenger.maxHp, banked: state.stick.challenger.banked, streak: 1, cls: state.stick.challenger.cls };
    state.stick.challenger = next ? stickNewFighter(next.uid, next.nickname) : null;
    winner = { side: 'chall', uid: state.stick.champion.uid, nickname: state.stick.champion.nickname };
  }
  state.stick.winner = winner;
  state.stick.phase = 'finished';
  state.stick.roundEndsAt = null;
  state.round.phase = 'finished';
  state.round.active = false;
  state.round.endsAt = null;
  broadcastFx({ type: 'win', game: 'stick', winner: winner?.uid || null, nickname: winner?.nickname || null, reason, streak: state.stick.champion?.streak || 0 });
  broadcastState();
}

// ------------------------------------------------------ Battle Arena ------
function battleJoin(uid, player, side) {
  if (state.game !== 'battle' || state.scene !== 'game') return false;
  if (!side || (side !== 'a' && side !== 'b')) return false;
  const team = side === 'a' ? state.battle.teamA : state.battle.teamB;
  const other = side === 'a' ? state.battle.teamB : state.battle.teamA;
  if (team.some((f) => f.uid === uid)) return true;
  if (other.some((f) => f.uid === uid)) return false; // already on the other side
  if (team.length >= BATTLE_FIGHTERS_MAX) return false;
  team.push({ uid, nickname: player.nickname, hp: BATTLE_FIGHTER_HP, maxHp: BATTLE_FIGHTER_HP, dead: false });
  battleSides.set(uid, side);
  broadcastFx({ type: 'battleJoin', game: 'battle', uid, nickname: player.nickname, side });
  broadcastState();
  return true;
}
function battleHitTick() {
  if (state.game !== 'battle' || state.battle.phase !== 'brawl') return;
  const aliveA = state.battle.teamA.filter((f) => !f.dead);
  const aliveB = state.battle.teamB.filter((f) => !f.dead);
  if (aliveA.length === 0 || aliveB.length === 0) { endBattleRound('elimination'); return; }
  // Each alive fighter shoots one random enemy for 2-6 damage; a fighter
  // counts as a kill for the OTHER team only the moment it drops (the
  // `dead` flag stops double-counting across ticks).
  const shoot = (shooters, targets, killerSide) => {
    for (const f of shooters) {
      const alive = targets.filter((t) => !t.dead);
      if (alive.length === 0) break;
      const t = alive[Math.floor(Math.random() * alive.length)];
      t.hp = Math.max(0, t.hp - (2 + Math.floor(Math.random() * 5)));
      if (t.hp <= 0 && !t.dead) {
        t.dead = true;
        if (killerSide === 'a') state.battle.kills.a += 1;
        else state.battle.kills.b += 1;
        broadcastFx({ type: 'battleDown', game: 'battle', uid: t.uid, nickname: t.nickname });
      }
    }
  };
  shoot(aliveA, state.battle.teamB, 'a');
  shoot(aliveB, state.battle.teamA, 'b');
  if (state.battle.kills.a >= BATTLE_KILLS_TO_WIN || state.battle.kills.b >= BATTLE_KILLS_TO_WIN) endBattleRound('kills');
  else if (!state.battle.teamA.some((f) => !f.dead) || !state.battle.teamB.some((f) => !f.dead)) endBattleRound('elimination');
  else broadcastState();
}
function battleBarrage(uid, player, shots) {
  // A gift fires a barrage of random weapons on the enemy team, one shot
  // at a time — pistol 5, rocket 12, nuke 30 (a small gift can roll a nuke).
  if (state.game !== 'battle' || state.battle.phase !== 'brawl') return false;
  const side = battleSides.get(uid);
  if (!side) return false;
  const enemy = side === 'a' ? state.battle.teamB : state.battle.teamA;
  const alive = enemy.filter((f) => !f.dead);
  if (alive.length === 0) return false;
  for (let i = 0; i < shots; i++) {
    const roll = Math.random() * 100;
    const weapon = roll < 60 ? { name: '🔫', dmg: 5 } : roll < 90 ? { name: '🚀', dmg: 12 } : { name: '☢️', dmg: 30 };
    const targets = enemy.filter((f) => !f.dead);
    if (targets.length === 0) break;
    const t = targets[Math.floor(Math.random() * targets.length)];
    t.hp = Math.max(0, t.hp - weapon.dmg);
    broadcastFx({ type: 'battleShot', game: 'battle', uid: t.uid, nickname: t.nickname, weapon: weapon.name, dmg: weapon.dmg, hp: t.hp, by: player.nickname });
    if (t.hp <= 0 && !t.dead) {
      t.dead = true;
      if (side === 'a') state.battle.kills.a += 1;
      else state.battle.kills.b += 1;
    }
  }
  if (state.battle.kills.a >= BATTLE_KILLS_TO_WIN || state.battle.kills.b >= BATTLE_KILLS_TO_WIN) endBattleRound('kills');
  else if (!state.battle.teamA.some((f) => !f.dead) || !state.battle.teamB.some((f) => !f.dead)) endBattleRound('elimination');
  else broadcastState();
  return true;
}
function battleHeal(uid, player, amount) {
  if (state.game !== 'battle' || state.battle.phase !== 'brawl') return false;
  const now = Date.now();
  if (now - (battleLastLike.get(uid) || 0) < 1500) return false;
  battleLastLike.set(uid, now);
  const side = battleSides.get(uid);
  if (!side) return false;
  const team = side === 'a' ? state.battle.teamA : state.battle.teamB;
  const f = team.find((x) => x.uid === uid);
  if (!f || f.dead) return false;
  f.hp = Math.min(f.maxHp, f.hp + amount);
  broadcastState();
  return true;
}
function endBattleRound(reason) {
  if (!state.round.active || state.game !== 'battle') return;
  clearInterval(battleHitTimer); battleHitTimer = null;
  clearTimeout(battleTimer); battleTimer = null;
  let winner = null;
  if (reason === 'kills') winner = state.battle.kills.a >= BATTLE_KILLS_TO_WIN ? 'a' : 'b';
  else if (reason === 'elimination') {
    const aAlive = state.battle.teamA.some((f) => !f.dead);
    const bAlive = state.battle.teamB.some((f) => !f.dead);
    winner = aAlive && !bAlive ? 'a' : bAlive && !aAlive ? 'b' : null;
  } else { // time — most kills wins; tied kills = draw
    if (state.battle.kills.a === state.battle.kills.b) winner = null;
    else winner = state.battle.kills.a > state.battle.kills.b ? 'a' : 'b';
  }
  state.battle.winner = winner;
  state.battle.phase = 'finished';
  state.battle.roundEndsAt = null;
  state.round.phase = 'finished';
  state.round.active = false;
  state.round.endsAt = null;
  broadcastFx({ type: 'win', game: 'battle', winner, nickname: winner === 'a' ? 'အသင်း A' : winner === 'b' ? 'အသင်း B' : null, reason, kills: { ...state.battle.kills } });
  broadcastState();
}

function gamelistVote(uid, player, n) {
  // Interactive Game List: comment 1-26 votes for the next game (menu order).
  if (state.scene !== 'gamelist') return false;
  const game = GAMELIST_ORDER[n - 1];
  if (!game) return false;
  const now = Date.now();
  if (now - (gamelistLastVote.get(uid) || 0) < GAMELIST_VOTE_THROTTLE_MS) return false;
  gamelistLastVote.set(uid, now);
  state.gamelist.votes[game] += 1;
  broadcastState();
  return true;
}

// ------------------------------------------------------- v24: horse racing —
// Back a lane (comment 1-5) — the pick itself is free; gifts/likes do the
// pushing. Backers are recomputed from horseBacks so a switch moves the count.
function horseBack(uid, player, n) {
  if (state.game !== 'horse' || state.scene !== 'game') return false;
  if (n < 1 || n > HORSE_LANES.length) return false;
  horseBacks.set(uid, n - 1);
  state.horse.lanes.forEach((l, i) => { l.backers = [...horseBacks.values()].filter((v) => v === i).length; });
  player.horsePick = n;
  broadcastState();
  return true;
}
function horsePush(lane, amount) {
  if (!state.round.active || state.game !== 'horse' || state.horse.phase !== 'racing') return;
  const l = state.horse.lanes[lane];
  if (!l) return;
  l.pos = Math.min(HORSE_WIN_POS, l.pos + amount);
  if (l.pos >= HORSE_WIN_POS) endHorseRound('finish', lane);
  broadcastState();
}
function horseGiftPush(uid, player, diamonds) {
  // Gift pushes YOUR backed horse: dist = 5 + 3×√diamonds (repo formula).
  if (!state.round.active || state.game !== 'horse' || state.horse.phase !== 'racing') return false;
  const lane = horseBacks.get(uid);
  if (lane === undefined) return false;
  const d = Math.max(1, diamonds || 1);
  horsePush(lane, 5 + 3 * Math.sqrt(d));
  return true;
}
function endHorseRound(reason, winnerLane) {
  if (!state.round.active || state.game !== 'horse') return;
  clearTimeout(horseTimer); horseTimer = null;
  clearTimeout(horseCountdownTimer); horseCountdownTimer = null;
  let winner = null;
  if (reason === 'finish') winner = winnerLane ?? null;
  else {
    const best = Math.max(...state.horse.lanes.map((l) => l.pos));
    if (best > 0) {
      const leaders = state.horse.lanes.map((l, i) => (l.pos === best ? i : -1)).filter((i) => i >= 0);
      winner = leaders.length === 1 ? leaders[0] : null; // tie = draw
    }
  }
  state.horse.winner = winner;
  state.horse.phase = 'finished';
  state.horse.roundEndsAt = null;
  state.round.phase = 'finished';
  state.round.active = false;
  state.round.endsAt = null;
  const wl = winner !== null ? state.horse.lanes[winner] : null;
  broadcastFx({ type: 'win', game: 'horse', winner, nickname: wl ? `${wl.flag} ${wl.name}` : null, reason });
  broadcastState();
}

// ------------------------------------------------------- v24: tower battle —
function towerJoin(uid, player, side) {
  if (state.game !== 'tower' || state.scene !== 'game') return false;
  towerSides.set(uid, side);
  player.towerPick = side;
  broadcastState();
  return true;
}
function towerPush(side, amount) {
  if (!state.round.active || state.game !== 'tower' || state.tower.phase !== 'fighting') return;
  // Side A pushes the line right (toward B's tower at 100); B pushes left.
  state.tower.pos = Math.max(0, Math.min(100, state.tower.pos + (side === 'a' ? amount : -amount)));
  if (state.tower.pos >= 100) endTowerRound('push', 'a');
  else if (state.tower.pos <= 0) endTowerRound('push', 'b');
  broadcastState();
}
function setTowerTeams(names) {
  if (!names) return;
  if (typeof names.a === 'string' && names.a.trim()) state.tower.names.a = names.a.trim();
  if (typeof names.b === 'string' && names.b.trim()) state.tower.names.b = names.b.trim();
  broadcastState();
}
function endTowerRound(reason, winnerSide) {
  if (!state.round.active || state.game !== 'tower') return;
  clearTimeout(towerTimer); towerTimer = null;
  let winner = null;
  if (reason === 'push') winner = winnerSide ?? null;
  else if (state.tower.pos > 50) winner = 'a';
  else if (state.tower.pos < 50) winner = 'b';
  state.tower.winner = winner;
  state.tower.phase = 'finished';
  state.tower.roundEndsAt = null;
  state.round.phase = 'finished';
  state.round.active = false;
  state.round.endsAt = null;
  broadcastFx({ type: 'win', game: 'tower', winner, nickname: winner ? state.tower.names[winner] : null, reason });
  broadcastState();
}

// ----------------------------------------------------- v24: football push —
function footballJoin(uid, player, side) {
  if (state.game !== 'football' || state.scene !== 'game') return false;
  footballSides.set(uid, side);
  player.footballPick = side;
  broadcastState();
  return true;
}
function footballPush(side, amount) {
  if (!state.round.active || state.game !== 'football' || state.football.phase !== 'playing') return;
  // Side A pushes up (toward the far goal at 100); B pushes down (near, 0).
  state.football.pos = Math.max(0, Math.min(100, state.football.pos + (side === 'a' ? amount : -amount)));
  if (state.football.pos >= 100) footballGoal('a');
  else if (state.football.pos <= 0) footballGoal('b');
  broadcastState();
}
function footballGoal(side) {
  state.football.goals[side] += 1;
  broadcastFx({ type: 'footballGoal', game: 'football', side, goals: { ...state.football.goals } });
  if (state.football.goals[side] >= FOOTBALL_GOALS_TO_WIN) { endFootballRound('goals', side); return; }
  state.football.phase = 'goal';
  broadcastState();
  footballGoalTimer = setTimeout(() => {
    if (state.game !== 'football' || state.football.phase !== 'goal') return;
    state.football.pos = 50;
    state.football.phase = 'playing';
    broadcastState();
  }, 2000);
}
function endFootballRound(reason, winnerSide) {
  if (!state.round.active || state.game !== 'football') return;
  clearTimeout(footballTimer); footballTimer = null;
  clearTimeout(footballGoalTimer); footballGoalTimer = null;
  let winner = null;
  if (reason === 'goals') winner = winnerSide ?? null;
  else if (state.football.goals.a !== state.football.goals.b) winner = state.football.goals.a > state.football.goals.b ? 'a' : 'b';
  state.football.winner = winner;
  state.football.phase = 'finished';
  state.football.roundEndsAt = null;
  state.round.phase = 'finished';
  state.round.active = false;
  state.round.endsAt = null;
  broadcastFx({ type: 'win', game: 'football', winner, nickname: winner ? `အသင်း ${winner === 'a' ? 'A' : 'B'}` : null, reason, goals: { ...state.football.goals } });
  broadcastState();
}

// ------------------------------------------------------------ v24: snake ----
function snakeFreeCell() {
  const taken = new Set([
    ...state.snake.body.map(([c, r]) => `${c},${r}`),
    ...state.snake.apples.map((a) => `${a.col},${a.row}`),
    ...state.snake.bombs.map((b) => `${b.col},${b.row}`),
  ]);
  const free = [];
  for (let c = 0; c < SNAKE_COLS; c++) for (let r = 0; r < SNAKE_ROWS; r++) if (!taken.has(`${c},${r}`)) free.push([c, r]);
  if (!free.length) return null;
  return free[Math.floor(Math.random() * free.length)];
}
function snakeDropApple(byUid, byNickname) {
  const cell = snakeFreeCell();
  if (!cell) return false;
  state.snake.apples.push({ col: cell[0], row: cell[1], byUid: byUid || null, byNickname: byNickname || null });
  return true;
}
function snakeDrop(uid, player, kind) {
  // Chat drops an apple (grow) or a bomb (shrink) — 1.5s per viewer.
  if (state.game !== 'snake' || state.scene !== 'game' || state.snake.phase !== 'playing') return false;
  const now = Date.now();
  if (now - (snakeLastDrop.get(uid) || 0) < 1500) return false;
  snakeLastDrop.set(uid, now);
  if (kind === 'bomb') {
    if (state.snake.bombs.length >= SNAKE_BOMB_MAX) return false;
    const cell = snakeFreeCell();
    if (!cell) return false;
    state.snake.bombs.push({ col: cell[0], row: cell[1], byUid: uid, byNickname: player.nickname });
    broadcastFx({ type: 'snakeBomb', game: 'snake', uid, nickname: player.nickname });
  } else {
    if (!snakeDropApple(uid, player.nickname)) return false;
    broadcastFx({ type: 'snakeApple', game: 'snake', uid, nickname: player.nickname });
  }
  broadcastState();
  return true;
}
function snakeTick() {
  if (state.game !== 'snake' || state.snake.phase !== 'playing') return;
  const body = state.snake.body;
  if (!body.length) return;
  const head = body[0];
  // Prefer the current direction; turn if it would hit a wall or the body.
  // The snake never dies on walls — it steers to a safe cell; only bombs
  // (length 0) kill it.
  const dirs = { U: [0, -1], D: [0, 1], L: [-1, 0], R: [1, 0] };
  const rev = { U: 'D', D: 'U', L: 'R', R: 'L' };
  const order = [state.snake.dir, ...['U', 'D', 'L', 'R'].filter((d) => d !== state.snake.dir && d !== rev[state.snake.dir])].sort(() => Math.random() - 0.5);
  // Keep the current direction first 70% of the time so the snake reads as
  // purposeful instead of jittery.
  const cands = Math.random() < 0.7 ? [state.snake.dir, ...order.slice(1)] : order;
  const bodySet = new Set(body.map(([c, r]) => `${c},${r}`));
  let next = null;
  for (const d of cands) {
    const [dc, dr] = dirs[d];
    const c = head[0] + dc, r = head[1] + dr;
    if (c < 0 || c >= SNAKE_COLS || r < 0 || r >= SNAKE_ROWS) continue;
    if (bodySet.has(`${c},${r}`)) continue;
    next = [c, r, d];
    break;
  }
  if (!next) { endSnakeRound('trapped'); return; } // boxed in — round over
  const [nc, nr, nd] = next;
  state.snake.dir = nd;
  body.unshift([nc, nr]);
  const ai = state.snake.apples.findIndex((a) => a.col === nc && a.row === nr);
  if (ai >= 0) {
    const apple = state.snake.apples.splice(ai, 1)[0];
    state.snake.score += 1;
    if (apple.byUid) {
      const e = state.snake.fed[apple.byUid] || { nickname: apple.byNickname || apple.byUid, n: 0 };
      e.n += 1;
      state.snake.fed[apple.byUid] = e;
      const top = Object.entries(state.snake.fed).sort((a, b) => b[1].n - a[1].n)[0];
      state.snake.topFeeder = top ? top[0] : null;
    }
    broadcastFx({ type: 'snakeEat', game: 'snake', byUid: apple.byUid || null });
    snakeDropApple(null); // a fresh apple appears somewhere else
  } else {
    const bi = state.snake.bombs.findIndex((b) => b.col === nc && b.row === nr);
    if (bi >= 0) {
      state.snake.bombs.splice(bi, 1);
      // Bomb: the snake loses 2 segments (tail pops twice); length 0 = dead.
      body.pop(); body.pop();
      broadcastFx({ type: 'snakeBombHit', game: 'snake' });
      if (body.length === 0) { endSnakeRound('died'); return; }
    } else {
      body.pop(); // normal move — tail follows the head
    }
  }
  broadcastState();
}
function endSnakeRound(reason) {
  if (!state.round.active || state.game !== 'snake') return;
  clearInterval(snakeTickTimer); snakeTickTimer = null;
  clearTimeout(snakeTimer); snakeTimer = null;
  let winner = null;
  if (state.snake.score > 0) {
    const top = Object.entries(state.snake.fed).sort((a, b) => b[1].n - a[1].n)[0];
    winner = top ? top[0] : null;
  }
  state.snake.winner = winner;
  state.snake.phase = 'finished';
  state.snake.roundEndsAt = null;
  state.round.phase = 'finished';
  state.round.active = false;
  state.round.endsAt = null;
  const wp = winner ? state.snake.fed[winner] : null;
  broadcastFx({ type: 'win', game: 'snake', winner, nickname: wp?.nickname || null, reason, score: state.snake.score });
  broadcastState();
}

// -------------------------------------------------------- v24: math race ---
function mathMakeQuestion() {
  const op = ['+', '-', '×', '÷'][Math.floor(Math.random() * 4)];
  let a, b, answer;
  if (op === '+') { a = 2 + Math.floor(Math.random() * 48); b = 2 + Math.floor(Math.random() * 48); answer = a + b; }
  else if (op === '-') { a = 10 + Math.floor(Math.random() * 90); b = 2 + Math.floor(Math.random() * (a - 1)); answer = a - b; }
  else if (op === '×') { a = 2 + Math.floor(Math.random() * 11); b = 2 + Math.floor(Math.random() * 11); answer = a * b; }
  else { b = 2 + Math.floor(Math.random() * 11); answer = 2 + Math.floor(Math.random() * 11); a = b * answer; }
  const opts = new Set([answer]);
  while (opts.size < 4) {
    const d = answer + (Math.floor(Math.random() * 21) - 10);
    if (d >= 0 && d !== answer) opts.add(d);
  }
  const options = [...opts].sort(() => Math.random() - 0.5);
  return { a, op, b, answer, options, correct: options.indexOf(answer) };
}
function nextMathQuestion() {
  if (state.game !== 'math' || state.math.phase !== 'answering') return;
  state.math.qIndex += 1;
  if (state.math.qIndex >= MATH_QUESTIONS) { endMathRound('done'); return; }
  state.math.q = mathMakeQuestion();
  state.math.answered = [];
  broadcastState();
  mathQTimer = setTimeout(nextMathQuestion, MATH_Q_MS);
}
function mathAnswer(uid, player, letter) {
  if (state.game !== 'math' || state.math.phase !== 'answering' || !state.math.q) return false;
  const idx = ['A', 'B', 'C', 'D'].indexOf(letter);
  if (idx < 0 || state.math.answered.includes(uid)) return false;
  state.math.answered.push(uid);
  if (idx === state.math.q.correct) {
    const e = state.math.scores[uid] || { nickname: player.nickname, points: 0 };
    e.points += 1;
    state.math.scores[uid] = e;
    broadcastFx({ type: 'mathCorrect', game: 'math', uid, nickname: player.nickname });
  }
  broadcastState();
  return true;
}
function endMathRound(reason) {
  if (!state.round.active || state.game !== 'math') return;
  clearTimeout(mathQTimer); mathQTimer = null;
  clearTimeout(mathTimer); mathTimer = null;
  let winner = null;
  const entries = Object.entries(state.math.scores).sort((a, b) => b[1].points - a[1].points);
  if (entries.length && entries[0][1].points > 0) {
    const top = entries[0][1].points;
    const tied = entries.filter(([, v]) => v.points === top);
    winner = tied.length === 1 ? tied[0][0] : null; // tie = draw
  }
  state.math.winner = winner;
  state.math.phase = 'finished';
  state.math.roundEndsAt = null;
  state.round.phase = 'finished';
  state.round.active = false;
  state.round.endsAt = null;
  const wp = winner ? state.math.scores[winner] : null;
  broadcastFx({ type: 'win', game: 'math', winner, nickname: wp?.nickname || null, reason });
  broadcastState();
}

// --------------------------------------------------- v24: stair climb 1000 -
function stairsStep(uid, player, dir) {
  // dir +1 (up) or -1 (down) — one counted step per viewer per second.
  if (state.game !== 'stairs' || state.scene !== 'game' || state.stairs.phase !== 'climbing') return false;
  const now = Date.now();
  if (now - (stairsLastStep.get(uid) || 0) < STAIRS_THROTTLE_MS) return false;
  stairsLastStep.set(uid, now);
  state.stairs.height = Math.max(0, Math.min(STAIRS_GOAL, state.stairs.height + dir));
  if (dir > 0) {
    const e = state.stairs.ups[uid] || { nickname: player.nickname, ups: 0 };
    e.ups += 1;
    state.stairs.ups[uid] = e;
  }
  if (state.stairs.height >= STAIRS_GOAL) endStairsRound('climb');
  broadcastState();
  return true;
}
function endStairsRound(reason) {
  if (!state.round.active || state.game !== 'stairs') return;
  clearTimeout(stairsTimer); stairsTimer = null;
  let winner = null;
  if (reason === 'climb') {
    const entries = Object.entries(state.stairs.ups).sort((a, b) => b[1].ups - a[1].ups);
    winner = entries.length ? entries[0][0] : null;
  }
  state.stairs.winner = winner;
  state.stairs.phase = 'finished';
  state.stairs.roundEndsAt = null;
  state.round.phase = 'finished';
  state.round.active = false;
  state.round.endsAt = null;
  const wp = winner ? state.stairs.ups[winner] : null;
  broadcastFx({ type: 'win', game: 'stairs', winner, nickname: wp?.nickname || null, reason, height: state.stairs.height });
  broadcastState();
}

// -------------------------------------------------------- v24: tightrope ---
function tightropeTopSteadier() {
  const entries = Object.entries(state.tightrope.steadied).sort((a, b) => b[1].n - a[1].n);
  return entries.length ? entries[0][0] : null;
}
function tightropeSteady(uid, player, dir) {
  // dir -1 (ဘယ်/left) or +1 (ညာ/right) — one counted steady per viewer/sec.
  if (state.game !== 'tightrope' || state.scene !== 'game' || state.tightrope.phase !== 'walking') return false;
  const now = Date.now();
  if (now - (tightropeLastSteady.get(uid) || 0) < 1000) return false;
  tightropeLastSteady.set(uid, now);
  state.tightrope.balance = Math.max(-TIGHTROPE_FALL, Math.min(TIGHTROPE_FALL, state.tightrope.balance + dir * 5));
  const e = state.tightrope.steadied[uid] || { nickname: player.nickname, n: 0 };
  e.n += 1;
  state.tightrope.steadied[uid] = e;
  tightropeCheckFall();
  broadcastState();
  return true;
}
function tightropeWind() {
  if (state.game !== 'tightrope' || state.tightrope.phase !== 'walking') return;
  state.tightrope.balance = Math.max(-TIGHTROPE_FALL, Math.min(TIGHTROPE_FALL, state.tightrope.balance + (Math.random() * 16 - 8)));
  tightropeCheckFall();
  broadcastState();
}
function tightropeProgress() {
  if (state.game !== 'tightrope' || state.tightrope.phase !== 'walking') return;
  state.tightrope.progress = Math.min(100, state.tightrope.progress + 1);
  if (state.tightrope.progress >= 100) endTightropeRound('crossed');
  broadcastState();
}
function tightropeCheckFall() {
  if (Math.abs(state.tightrope.balance) >= TIGHTROPE_FALL) endTightropeRound('fall');
}
function endTightropeRound(reason) {
  if (!state.round.active || state.game !== 'tightrope') return;
  clearInterval(tightropeWindTimer); tightropeWindTimer = null;
  clearInterval(tightropeProgTimer); tightropeProgTimer = null;
  clearTimeout(tightropeTimer); tightropeTimer = null;
  if (reason === 'crossed') state.tightrope.crossed = true;
  state.tightrope.winner = tightropeTopSteadier();
  state.tightrope.phase = 'finished';
  state.tightrope.roundEndsAt = null;
  state.round.phase = 'finished';
  state.round.active = false;
  state.round.endsAt = null;
  const wp = state.tightrope.winner ? state.tightrope.steadied[state.tightrope.winner] : null;
  broadcastFx({ type: 'win', game: 'tightrope', winner: state.tightrope.winner, nickname: wp?.nickname || null, reason, progress: state.tightrope.progress });
  broadcastState();
}

// --------------------------------------------------------- v24: blob brawl --
function blobJoin(uid, player) {
  if (state.game !== 'blob' || state.scene !== 'game') return false;
  if (state.blob.phase === 'brawl' || state.blob.phase === 'finished') return false; // lobby only
  if (state.blob.blobs.find((b) => b.uid === uid)) return true;
  if (state.blob.blobs.length >= BLOB_MAX) return false;
  state.blob.blobs.push({ uid, nickname: player.nickname, x: 140 + Math.random() * 800, y: 300 + Math.random() * 1400, hp: BLOB_HP, maxHp: BLOB_HP, size: 0 });
  broadcastFx({ type: 'blobJoin', game: 'blob', uid, nickname: player.nickname });
  broadcastState();
  return true;
}
function blobAlive() { return state.blob.blobs.filter((b) => b.hp > 0); }
function blobDamage(target, dmg) {
  target.hp = Math.max(0, target.hp - dmg);
  if (target.hp <= 0) broadcastFx({ type: 'blobPop', game: 'blob', uid: target.uid, nickname: target.nickname });
}
function blobCheckEnd() {
  const alive = blobAlive();
  if (alive.length === 1) endBlobRound('last', alive[0].uid);
  else if (alive.length === 0) endBlobRound('last', null);
}
function blobTick() {
  if (state.game !== 'blob' || state.blob.phase !== 'brawl') return;
  // Blobs drift; neighbours that touch bump each other (-2 each, 30%).
  for (const b of blobAlive()) {
    b.x = Math.max(90, Math.min(990, b.x + (Math.random() * 60 - 30)));
    b.y = Math.max(280, Math.min(1780, b.y + (Math.random() * 60 - 30)));
  }
  const alive = blobAlive();
  for (let i = 0; i < alive.length; i++) for (let j = i + 1; j < alive.length; j++) {
    const a = alive[i], b = alive[j];
    if (Math.hypot(a.x - b.x, a.y - b.y) < 150 && Math.random() < 0.3) {
      blobDamage(a, 2); blobDamage(b, 2);
    }
  }
  blobCheckEnd();
  broadcastState();
}
function blobHit(uid, player) {
  // Your blob lunges at the nearest other blob (1.5s throttle, 5 dmg).
  if (state.game !== 'blob' || state.blob.phase !== 'brawl') return false;
  const now = Date.now();
  if (now - (blobLastHit.get(uid) || 0) < 1500) return false;
  blobLastHit.set(uid, now);
  const me = state.blob.blobs.find((b) => b.uid === uid && b.hp > 0);
  if (!me) return false;
  let best = null, bestD = 300;
  for (const b of blobAlive()) {
    if (b.uid === uid) continue;
    const d = Math.hypot(b.x - me.x, b.y - me.y);
    if (d < bestD) { bestD = d; best = b; }
  }
  if (!best) return false;
  blobDamage(best, BLOB_HIT_DMG);
  broadcastFx({ type: 'blobHit', game: 'blob', uid, nickname: player.nickname, target: best.nickname });
  blobCheckEnd();
  broadcastState();
  return true;
}
function blobGiftSaw(uid, player) {
  // Gift = spinning saw: every other blob within 150px of yours takes 10.
  if (state.game !== 'blob' || state.blob.phase !== 'brawl') return false;
  const me = state.blob.blobs.find((b) => b.uid === uid && b.hp > 0);
  if (!me) return false;
  me.size = Math.min(10, me.size + 1);
  for (const b of blobAlive()) {
    if (b.uid === uid) continue;
    if (Math.hypot(b.x - me.x, b.y - me.y) < 150) blobDamage(b, BLOB_GIFT_DMG);
  }
  broadcastFx({ type: 'blobSaw', game: 'blob', uid, nickname: player.nickname });
  blobCheckEnd();
  broadcastState();
  return true;
}
function endBlobRound(reason, winnerUid) {
  if (!state.round.active || state.game !== 'blob') return;
  clearInterval(blobTickTimer); blobTickTimer = null;
  clearTimeout(blobTimer); blobTimer = null;
  let winner = null;
  if (reason === 'last') winner = winnerUid ?? null;
  else {
    const alive = blobAlive();
    if (alive.length) {
      const best = Math.max(...alive.map((b) => b.hp));
      const tops = alive.filter((b) => b.hp === best);
      winner = tops.length === 1 ? tops[0].uid : null;
    }
  }
  state.blob.winner = winner;
  state.blob.phase = 'finished';
  state.blob.roundEndsAt = null;
  state.round.phase = 'finished';
  state.round.active = false;
  state.round.endsAt = null;
  const wp = state.blob.blobs.find((b) => b.uid === winner);
  broadcastFx({ type: 'win', game: 'blob', winner, nickname: wp?.nickname || null, reason });
  broadcastState();
}

// ------------------------------------------------------- v25: tank battle --
let tankDuel = false; // the finale tick is 1s; reset on start/stop/end
function tankJoin(uid, player) {
  if (state.game !== 'tank' || state.scene !== 'game') return false;
  if (state.tank.phase === 'finished') return false;
  if (state.tank.tanks.find((t) => t.uid === uid)) return true;
  if (state.tank.tanks.length >= TANK_PLAYERS_MAX) return false;
  state.tank.tanks.push({
    uid, nickname: player.nickname,
    x: 140 + Math.random() * 800, y: 500 + Math.random() * 1200,
    hp: TANK_HP, maxHp: TANK_HP, kills: 0, powerShots: 0,
    color: TANK_COLORS[state.tank.tanks.length % TANK_COLORS.length],
  });
  broadcastFx({ type: 'tankJoin', game: 'tank', uid, nickname: player.nickname });
  broadcastState();
  return true;
}
function tankAlive() { return state.tank.tanks.filter((t) => t.hp > 0); }
function tankTop5() {
  return [...state.tank.tanks]
    .sort((a, b) => (b.kills - a.kills) || (b.hp - a.hp))
    .slice(0, 5).map((t) => ({ uid: t.uid, nickname: t.nickname, kills: t.kills }));
}
function tankDamage(target, dmg, byUid) {
  target.hp = Math.max(0, target.hp - dmg);
  if (target.hp <= 0) {
    if (byUid) {
      const shooter = state.tank.tanks.find((t) => t.uid === byUid);
      if (shooter) shooter.kills += 1;
    }
    broadcastFx({ type: 'tankDown', game: 'tank', uid: target.uid, nickname: target.nickname });
    return true;
  }
  return false;
}
function tankCheckEnd() {
  const alive = tankAlive();
  if (alive.length === 1) endTankRound('last', alive[0].uid);
  else if (alive.length === 0) endTankRound('last', null);
}
function tankShoot(shooter, extraDmg, byCommand) {
  // One shot at a random other alive tank. POWER TANK adds +5 while its
  // boosted shots last. Returns the target (or null when nobody to hit).
  const enemies = tankAlive().filter((t) => t.uid !== shooter.uid);
  if (enemies.length === 0) return null;
  const target = enemies[Math.floor(Math.random() * enemies.length)];
  let dmg = TANK_SHOT_DMG_MIN + Math.floor(Math.random() * (TANK_SHOT_DMG_MAX - TANK_SHOT_DMG_MIN + 1)) + extraDmg;
  if (shooter.powerShots > 0) { dmg += TANK_POWER_BONUS; shooter.powerShots -= 1; }
  tankDamage(target, dmg, shooter.uid);
  broadcastFx({ type: 'tankShot', game: 'tank', uid: shooter.uid, nickname: shooter.nickname, target: target.nickname, targetUid: target.uid, dmg, hp: target.hp, byCommand: !!byCommand });
  return target;
}
function tankTick() {
  if (state.game !== 'tank' || state.tank.phase !== 'fighting') return;
  const alive = tankAlive();
  // Finale: exactly 2 tanks left → the tick shortens to 1s (Livecade's
  // LOW HP DUEL). The interval swaps back if a third tank joins.
  const duel = alive.length === 2;
  if (duel !== tankDuel) {
    tankDuel = duel;
    clearInterval(tankTickTimer);
    tankTickTimer = setInterval(tankTick, duel ? TANK_DUEL_TICK_MS : TANK_TICK_MS);
  }
  // Tanks drive a short random step (staying inside the arena) and fire.
  for (const t of alive) {
    t.x = Math.max(90, Math.min(990, t.x + (Math.random() * 60 - 30)));
    t.y = Math.max(480, Math.min(1780, t.y + (Math.random() * 60 - 30)));
  }
  for (const t of [...alive]) {
    if (t.hp <= 0) continue;
    tankShoot(t, 0, false);
    if (state.tank.phase !== 'fighting') return; // a kill may have ended it
  }
  tankCheckEnd();
  broadcastState();
}
function tankFire(uid, player) {
  // Viewer fires their tank NOW at a random enemy (+2 over the auto shot).
  if (state.game !== 'tank' || state.tank.phase !== 'fighting') return false;
  const now = Date.now();
  if (now - (tankLastFire.get(uid) || 0) < TANK_FIRE_THROTTLE_MS) return false;
  tankLastFire.set(uid, now);
  const me = state.tank.tanks.find((t) => t.uid === uid && t.hp > 0);
  if (!me) return false;
  tankShoot(me, 2, true);
  tankCheckEnd();
  broadcastState();
  return true;
}
function tankHeal(uid, player) {
  // A like heals your tank +1 (per like event, 2s throttle per viewer).
  if (state.game !== 'tank' || state.tank.phase !== 'fighting') return false;
  const now = Date.now();
  if (now - (tankLastLike.get(uid) || 0) < TANK_LIKE_THROTTLE_MS) return false;
  tankLastLike.set(uid, now);
  const me = state.tank.tanks.find((t) => t.uid === uid && t.hp > 0);
  if (!me) return false;
  me.hp = Math.min(me.maxHp, me.hp + TANK_LIKE_HEAL);
  broadcastState();
  return true;
}
function tankGiftPowerUp(uid, player, diamonds) {
  // Diamond-tier power-ups (Livecade's bottom bar). A gift from a viewer
  // with no tank joins them first; a full arena means no tank to power.
  // (No banking: tanks never leave the arena, so a banked power-up could
  // never pay out.)
  if (state.game !== 'tank' || state.tank.phase !== 'fighting') return false;
  let me = state.tank.tanks.find((t) => t.uid === uid && t.hp > 0);
  if (!me) {
    if (!tankJoin(uid, player)) return false;
    me = state.tank.tanks.find((t) => t.uid === uid);
  }
  const d = diamonds || 0;
  let power;
  if (d < 5) {
    power = 'surge';
    me.hp = Math.min(me.maxHp, me.hp + TANK_GIFT_HEAL);
  } else if (d < 50) {
    power = 'power';
    me.powerShots += TANK_POWER_SHOTS;
  } else if (d < 100) {
    power = 'blackhole';
    for (const t of tankAlive()) {
      if (t.uid === uid) continue;
      // Pulled 80px toward the centre, then -10 HP.
      t.x += (540 - t.x) * 0.15; t.y += (1130 - t.y) * 0.15;
      tankDamage(t, TANK_BLACKHOLE_DMG, uid);
    }
  } else {
    power = 'airstrike';
    const enemies = tankAlive().filter((t) => t.uid !== uid);
    if (enemies.length === 0) return false;
    const target = enemies[Math.floor(Math.random() * enemies.length)];
    tankDamage(target, TANK_AIRSTRIKE_DMG, uid);
    broadcastFx({ type: 'tankStrike', game: 'tank', uid: target.uid, nickname: target.nickname, x: target.x, y: target.y });
  }
  broadcastFx({ type: 'tankPower', game: 'tank', uid, nickname: player.nickname, power, diamonds: d });
  tankCheckEnd();
  broadcastState();
  return true;
}
function endTankRound(reason, winnerUid) {
  if (!state.round.active || state.game !== 'tank') return;
  clearInterval(tankTickTimer); tankTickTimer = null;
  clearTimeout(tankTimer); tankTimer = null;
  tankDuel = false;
  let winner = null;
  if (reason === 'last') winner = winnerUid ?? null;
  else { // time — most HP wins; tied HP = draw
    const alive = tankAlive();
    if (alive.length) {
      const best = Math.max(...alive.map((t) => t.hp));
      const tops = alive.filter((t) => t.hp === best);
      winner = tops.length === 1 ? tops[0].uid : null;
    }
  }
  state.tank.winner = winner;
  state.tank.phase = 'finished';
  state.tank.roundEndsAt = null;
  state.round.phase = 'finished';
  state.round.active = false;
  state.round.endsAt = null;
  const wp = state.tank.tanks.find((t) => t.uid === winner);
  broadcastFx({ type: 'win', game: 'tank', winner, nickname: wp?.nickname || null, reason, kills: wp?.kills || 0 });
  broadcastState();
}

// ------------------------------------------------- v26: boss battle --------
function bossTop5() {
  return Object.entries(state.boss.dmg)
    .map(([uid, v]) => ({ uid, nickname: v.nickname, dmg: v.dmg }))
    .sort((a, b) => b.dmg - a.dmg)
    .slice(0, 5);
}
function bossMvp() {
  const top = bossTop5()[0];
  return top ? top.uid : null;
}
function bossSpawn(level) {
  state.boss.level = level;
  state.boss.maxHp = BOSS_BASE_HP + BOSS_HP_PER_LEVEL * (level - 1);
  state.boss.hp = state.boss.maxHp;
  state.boss.roar50 = false;
  state.boss.roar25 = false;
}
function bossDamage(uid, player, dmg, source) {
  // One hit on the boss. Returns false when the fight is not running.
  if (state.game !== 'boss' || state.boss.phase !== 'fighting') return false;
  const rec = state.boss.dmg[uid] || (state.boss.dmg[uid] = { nickname: player.nickname, dmg: 0 });
  rec.nickname = player.nickname;
  rec.dmg += dmg;
  state.boss.hp = Math.max(0, state.boss.hp - dmg);
  broadcastFx({ type: 'bossHit', game: 'boss', uid, nickname: player.nickname, dmg, hp: state.boss.hp, maxHp: state.boss.maxHp, source });
  // Roar once at 50% and 25% HP (the overlay shakes the boss on this fx).
  if (!state.boss.roar50 && state.boss.hp <= state.boss.maxHp * 0.5) { state.boss.roar50 = true; broadcastFx({ type: 'bossRoar', game: 'boss', level: state.boss.level, hp: state.boss.hp }); }
  if (!state.boss.roar25 && state.boss.hp <= state.boss.maxHp * 0.25) { state.boss.roar25 = true; broadcastFx({ type: 'bossRoar', game: 'boss', level: state.boss.level, hp: state.boss.hp }); }
  if (state.boss.hp <= 0) bossKill();
  broadcastState();
  return true;
}
function bossKill() {
  // The boss falls: MVP = top damager, 5s celebration, then the next boss
  // spawns at Lv+1 — inside the same round, while time remains.
  const mvp = bossMvp();
  state.boss.mvp = mvp;
  const mvpName = mvp ? state.boss.dmg[mvp].nickname : null;
  broadcastFx({ type: 'bossDown', game: 'boss', level: state.boss.level, mvp, mvpNickname: mvpName });
  state.boss.phase = 'celebrating';
  broadcastState();
  clearTimeout(bossCelebrateTimer);
  bossCelebrateTimer = setTimeout(() => {
    bossCelebrateTimer = null;
    if (state.game !== 'boss' || state.boss.phase !== 'celebrating') return;
    if (!state.round.active) return;
    bossSpawn(state.boss.level + 1);
    state.boss.phase = 'fighting';
    broadcastFx({ type: 'bossSpawn', game: 'boss', level: state.boss.level });
    broadcastState();
  }, 5000);
}
function endBossRound(reason) {
  if (state.game !== 'boss') return;
  clearTimers();
  state.round.active = false;
  state.round.phase = 'idle';
  state.round.endsAt = null;
  state.boss.phase = 'finished';
  state.boss.roundEndsAt = null;
  // Time-up with the boss alive = the boss wins; MVP is still the top damager.
  const mvp = bossMvp();
  state.boss.mvp = mvp;
  broadcastFx({ type: 'bossEnd', game: 'boss', reason, level: state.boss.level, bossAlive: state.boss.hp > 0, mvp, mvpNickname: mvp ? state.boss.dmg[mvp].nickname : null });
  broadcastState();
}
function bossHit(uid, player) {
  // Comment တိုက်/attack/ဖျား = 5 dmg (1.5s throttle).
  if (state.game !== 'boss' || state.boss.phase !== 'fighting') return false;
  const now = Date.now();
  if (now - (bossLastHit.get(uid) || 0) < BOSS_HIT_THROTTLE_MS) return false;
  bossLastHit.set(uid, now);
  return bossDamage(uid, player, BOSS_HIT_DMG, 'hit');
}
function bossLike(uid, player) {
  // Like = 1 dmg (2s throttle per viewer).
  if (state.game !== 'boss' || state.boss.phase !== 'fighting') return false;
  const now = Date.now();
  if (now - (bossLastLike.get(uid) || 0) < BOSS_LIKE_THROTTLE_MS) return false;
  bossLastLike.set(uid, now);
  return bossDamage(uid, player, BOSS_LIKE_DMG, 'like');
}
function bossGift(uid, player, diamonds) {
  // Gift = fireball by diamond tier: <5 → 20, 5-49 → 50, 50-99 → 100, >=100 → 200.
  if (state.game !== 'boss' || state.boss.phase !== 'fighting') return false;
  const tier = diamonds >= 100 ? 3 : diamonds >= 50 ? 2 : diamonds >= 5 ? 1 : 0;
  return bossDamage(uid, player, BOSS_GIFT_DMG[tier], 'gift');
}

// ----------------------------------------------------- v24: pimple popper --
let pimpleNextId = 1;
function pimpleGrow(uid, player, delta) {
  // A gift grows `delta` pimples on the skin (cap 24 total).
  if (state.game !== 'pimple' || state.scene !== 'game' || state.pimple.phase !== 'popping') return false;
  let added = 0;
  for (let i = 0; i < delta && state.pimple.pimples.length < PIMPLE_MAX; i++) {
    state.pimple.pimples.push({ id: pimpleNextId++, x: 90 + Math.random() * 900, y: 300 + Math.random() * 1400, r: 18 + Math.random() * 16 });
    added += 1;
  }
  if (added) broadcastFx({ type: 'pimpleGrow', game: 'pimple', uid, nickname: player.nickname, n: added });
  broadcastState();
  return added > 0;
}
function pimplePop(uid, player) {
  // Comment "pop" pops one random pimple (1s throttle).
  if (state.game !== 'pimple' || state.scene !== 'game' || state.pimple.phase !== 'popping') return false;
  const now = Date.now();
  if (now - (pimpleLastPop.get(uid) || 0) < PIMPLE_THROTTLE_MS) return false;
  pimpleLastPop.set(uid, now);
  if (!state.pimple.pimples.length) return false;
  const idx = Math.floor(Math.random() * state.pimple.pimples.length);
  const popped = state.pimple.pimples.splice(idx, 1)[0];
  const e = state.pimple.pops[uid] || { nickname: player.nickname, pops: 0 };
  e.pops += 1;
  state.pimple.pops[uid] = e;
  broadcastFx({ type: 'pimplePop', game: 'pimple', uid, nickname: player.nickname, id: popped.id });
  broadcastState();
  return true;
}
function endPimpleRound(reason) {
  if (!state.round.active || state.game !== 'pimple') return;
  clearTimeout(pimpleTimer); pimpleTimer = null;
  let winner = null;
  const entries = Object.entries(state.pimple.pops).sort((a, b) => b[1].pops - a[1].pops);
  if (entries.length && entries[0][1].pops > 0) {
    const top = entries[0][1].pops;
    const tied = entries.filter(([, v]) => v.pops === top);
    winner = tied.length === 1 ? tied[0][0] : null;
  }
  state.pimple.winner = winner;
  state.pimple.phase = 'finished';
  state.pimple.roundEndsAt = null;
  state.round.phase = 'finished';
  state.round.active = false;
  state.round.endsAt = null;
  const wp = winner ? state.pimple.pops[winner] : null;
  broadcastFx({ type: 'win', game: 'pimple', winner, nickname: wp?.nickname || null, reason });
  broadcastState();
}

// --------------------------------------------------------------- flight (v27) --
const FLIGHT_ZONE_RANK = { economy: 0, business: 1, lounge: 2 };
function flightSeat(zone, boardedInZone) {
  if (zone === 'lounge') return 'LOUNGE';
  const base = zone === 'business' ? 1 : 11;
  const taken = new Set((boardedInZone || []).map((b) => b.seat));
  for (let n = 0; n < FLIGHT_CAPACITY; n++) {
    const code = `${base + Math.floor(n / 6)}${'ABCDEF'[n % 6]}`;
    if (!taken.has(code)) return code;
  }
  return `${base}A`;
}
function flightStamp(uid, player) {
  const p = state.flight.passports[uid] || { nickname: player.nickname, stamps: [] };
  if (!p.stamps.includes(state.flight.dest)) p.stamps.push(state.flight.dest);
  p.nickname = player.nickname;
  state.flight.passports[uid] = p;
  return p.stamps.length;
}
function flightBoard(uid, player, zone) {
  if (state.game !== 'flight' || state.scene !== 'game' || state.flight.phase !== 'boarding') return false;
  if (state.flight.boarded.some((b) => b.uid === uid)) return false;
  if (state.flight.boarded.length >= FLIGHT_CAPACITY) return false;
  const z = zone || 'economy';
  const inZone = state.flight.boarded.filter((b) => b.zone === z);
  const seat = flightSeat(z, inZone);
  const rec = { uid, nickname: player.nickname, avatar: player.avatar || null, color: player.color || '#64748b', seat, zone: z, ts: Date.now() };
  state.flight.boarded.push(rec);
  state.flight.queue = state.flight.queue.filter((q) => q.uid !== uid);
  const stamps = flightStamp(uid, player);
  state.flight.lastBoard = { ...rec, dest: state.flight.dest, destMy: state.flight.destMy, flightNo: state.flight.flightNo, gate: state.flight.gate, stamps };
  broadcastFx({ type: 'flightBoard', game: 'flight', uid, nickname: player.nickname, seat, zone: z, dest: state.flight.dest, stamps });
  broadcastState();
  if (state.flight.boarded.length >= FLIGHT_CAPACITY) flightFinalCall();
  return true;
}
function flightJoin(uid, player) {
  if (state.game !== 'flight' || state.scene !== 'game') return false;
  if (state.flight.phase !== 'boarding' && state.flight.phase !== 'finalcall' && state.flight.phase !== 'departed') return false;
  if (state.flight.boarded.some((b) => b.uid === uid)) return false;
  if (state.flight.queue.some((q) => q.uid === uid)) return false;
  if (state.flight.phase === 'boarding' && !state.flight.queue.length && state.flight.boarded.length < FLIGHT_CAPACITY) return flightBoard(uid, player, 'economy');
  state.flight.queue.push({ uid, nickname: player.nickname, avatar: player.avatar || null, color: player.color || '#64748b', ts: Date.now() });
  broadcastState();
  return true;
}
function flightGift(uid, player, diamondCount) {
  if (state.game !== 'flight' || state.scene !== 'game' || state.flight.phase !== 'boarding') return false;
  const zone = diamondCount >= FLIGHT_GIFT_LOUNGE ? 'lounge' : diamondCount >= FLIGHT_GIFT_BUSINESS ? 'business' : 'economy';
  const seated = state.flight.boarded.find((b) => b.uid === uid);
  if (seated) {
    if (FLIGHT_ZONE_RANK[zone] <= FLIGHT_ZONE_RANK[seated.zone]) return false;
    const inZone = state.flight.boarded.filter((b) => b.zone === zone);
    seated.zone = zone;
    seated.seat = flightSeat(zone, inZone);
    state.flight.lastBoard = { ...seated, ts: Date.now(), dest: state.flight.dest, destMy: state.flight.destMy, flightNo: state.flight.flightNo, gate: state.flight.gate, stamps: (state.flight.passports[uid]?.stamps.length || 0) };
    broadcastFx({ type: 'flightUpgrade', game: 'flight', uid, nickname: player.nickname, seat: seated.seat, zone });
    broadcastState();
    return true;
  }
  return flightBoard(uid, player, zone);
}
function flightTick() {
  if (state.game !== 'flight' || state.scene !== 'game' || state.flight.phase !== 'boarding') return;
  const next = state.flight.queue[0];
  if (!next) return;
  const player = players.get(next.uid) || { nickname: next.nickname, avatar: next.avatar, color: next.color };
  flightBoard(next.uid, player, 'economy');
}
function flightFinalCall() {
  if (state.game !== 'flight' || state.flight.phase !== 'boarding') return;
  state.flight.phase = 'finalcall';
  broadcastFx({ type: 'flightFinalCall', game: 'flight', flightNo: state.flight.flightNo, dest: state.flight.dest, gate: state.flight.gate });
  broadcastState();
  clearTimeout(flightFinalCallTimer);
  flightFinalCallTimer = setTimeout(flightDepart, FLIGHT_FINAL_CALL_MS);
}
function flightDepart() {
  if (state.game !== 'flight' || state.flight.phase !== 'finalcall') return;
  clearTimeout(flightFinalCallTimer); flightFinalCallTimer = null;
  state.flight.phase = 'departed';
  state.flight.flightsDone += 1;
  broadcastFx({ type: 'flightDepart', game: 'flight', flightNo: state.flight.flightNo, dest: state.flight.dest, gate: state.flight.gate });
  broadcastState();
  clearTimeout(flightNextTimer);
  flightNextTimer = setTimeout(() => {
    if (state.game !== 'flight' || state.scene !== 'game') return;
    startFlightCycle();
  }, FLIGHT_NEXT_MS);
}
function startFlightCycle() {
  state.flight.destIndex = (state.flight.destIndex + 1) % FLIGHT_DESTINATIONS.length;
  const d = FLIGHT_DESTINATIONS[state.flight.destIndex];
  state.flight.dest = d.name;
  state.flight.destMy = d.nameMy;
  state.flight.flightNo = `SL ${100 + Math.floor(Math.random() * 900)}`;
  state.flight.gate = `A${1 + Math.floor(Math.random() * 6)}`;
  state.flight.boarded = [];
  state.flight.lastBoard = null;
  state.flight.phase = 'boarding';
  state.round.phase = 'boarding';
  broadcastFx({ type: 'flightNew', game: 'flight', flightNo: state.flight.flightNo, dest: state.flight.dest, destMy: state.flight.destMy, gate: state.flight.gate });
  broadcastState();
}

function gamelistVote(uid, player, n) {
  // Interactive Game List: comment 1-26 votes for the next game (menu order).
  if (state.scene !== 'gamelist') return false;
  const game = GAMELIST_ORDER[n - 1];
  if (!game) return false;
  const now = Date.now();
  if (now - (gamelistLastVote.get(uid) || 0) < GAMELIST_VOTE_THROTTLE_MS) return false;
  gamelistLastVote.set(uid, now);
  state.gamelist.votes[game] += 1;
  broadcastState();
  return true;
}

// Festival market (ဘုရားပွဲဈေး): comment 1-6 buys a snack. Free snacks
// (1-4) cost nothing; the two most-wanted (5-6) cost 5 coins each.
// A coin-snack buyer gets the fancy look (gold outfit + crown) for the
// session. Returns 'ok' | 'nocoins' | false.
function festivalBuy(uid, player, n) {
  if (state.scene !== 'festival') return false;
  const snack = FESTIVAL_SNACKS[n - 1];
  if (!snack) return false;
  if (snack.cost > 0) {
    const balance = state.festival.coins[uid] || 0;
    if (balance < snack.cost) {
      broadcastFx({ type: 'festivalNoCoins', uid, nickname: player.nickname, snack: snack.name, emoji: snack.emoji, cost: snack.cost, balance });
      broadcastState();
      return 'nocoins';
    }
    state.festival.coins[uid] = balance - snack.cost;
  }
  state.festival.bought.unshift({ uid, nickname: player.nickname, snack: snack.key, name: snack.name, emoji: snack.emoji, paid: snack.cost > 0, ts: Date.now() });
  if (state.festival.bought.length > FESTIVAL_BOUGHT_MAX) state.festival.bought.length = FESTIVAL_BOUGHT_MAX;
  broadcastFx({ type: 'festivalBuy', uid, nickname: player.nickname, snack: snack.name, emoji: snack.emoji, paid: snack.cost > 0 });
  broadcastState();
  return 'ok';
}

// ------------------------------------------------------------ temple (hall) --
// Interactive Myanmar temple (တရားပွဲ upgrade): merit (ကုသိုလ်) from
// likes (wooden fish +1), follows/shares (big bell +10) and gifts (+5 per
// counted repeat). "ဆုတောင်း" floats a prayer lantern with the wish;
// "ဗေဒင်" draws a fortune stick. Gift tiers by diamondCount.
function templeMerit(uid, nickname, n) {
  const m = state.temple.merit[uid] || { uid, nickname, points: 0 };
  m.nickname = nickname;
  m.points += n;
  state.temple.merit[uid] = m;
}
function templeLantern(uid, player, wish) {
  if (state.scene !== 'hall') return false;
  const now = Date.now();
  if (now - (templeLastLantern.get(uid) || 0) < TEMPLE_LANTERN_THROTTLE_MS) return false;
  templeLastLantern.set(uid, now);
  const w = (wish || '').trim().slice(0, 24) || 'ဆုတောင်းပါတယ် 🙏';
  state.temple.lanterns.unshift({ uid, nickname: player.nickname, wish: w, bornAt: now });
  if (state.temple.lanterns.length > TEMPLE_LANTERN_MAX) state.temple.lanterns.length = TEMPLE_LANTERN_MAX;
  broadcastFx({ type: 'templeLantern', uid, nickname: player.nickname, wish: w });
  broadcastState();
  return true;
}
function templeFortune(uid, player) {
  if (state.scene !== 'hall') return false;
  const now = Date.now();
  if (now - (templeLastFortune.get(uid) || 0) < TEMPLE_FORTUNE_THROTTLE_MS) return false;
  templeLastFortune.set(uid, now);
  const result = TEMPLE_FORTUNES[Math.floor(Math.random() * TEMPLE_FORTUNES.length)];
  state.temple.fortunes.unshift({ uid, nickname: player.nickname, result, bornAt: now });
  if (state.temple.fortunes.length > 3) state.temple.fortunes.length = 3;
  broadcastFx({ type: 'templeFortune', uid, nickname: player.nickname, result });
  broadcastState();
  return true;
}
function templeGift(uid, player, delta, gift) {
  if (state.scene !== 'hall' || delta <= 0) return false;
  templeMerit(uid, player.nickname, TEMPLE_MERIT_GIFT * delta);
  const coins = gift?.diamondCount ?? gift?.diamond_count ?? 0;
  if (coins >= 100) {
    broadcastFx({ type: 'templeDragon', uid, nickname: player.nickname, coins });
  } else if (coins >= 5) {
    broadcastFx({ type: 'templeLamp', uid, nickname: player.nickname, coins });
  } else {
    broadcastFx({ type: 'templeLotus', uid, nickname: player.nickname, coins });
  }
  broadcastState();
  return true;
}

// ----------------------------------------------------------- virtual printer --
// "print <text>" prints a paper that floats down the wall; a gift prints
// a golden paper. Returns 'ok' | false (throttled / wrong scene).
function printerPrint(uid, player, text, gold, force = false) {
  if (state.scene !== 'printer') return false;
  const now = Date.now();
  if (!force && now - (printerLastPrint.get(uid) || 0) < PRINTER_THROTTLE_MS) return false;
  printerLastPrint.set(uid, now);
  const t = (text || '').trim().slice(0, PRINTER_TEXT_MAX) || 'မင်္ဂလာပါ! 👋';
  state.printer.papers.unshift({ uid, nickname: player.nickname, text: t, gold: !!gold, bornAt: now });
  if (state.printer.papers.length > PRINTER_PAPERS_MAX) state.printer.papers.length = PRINTER_PAPERS_MAX;
  broadcastFx({ type: gold ? 'printGold' : 'print', uid, nickname: player.nickname, text: t });
  broadcastState();
  return 'ok';
}

// ----------------------------------------------------------------- debate ---
// 2 sides, comment 1/2 = a vote. Dashboard-set minutes (default 60); when
// the timer ends the side with more votes wins (tie = draw). Likes add 1
// vote and gifts add 3 toward the side the viewer already backs.
// Changing the matchup (mode/league/sides/title/minutes) resets the votes
// and stops a running round — a new matchup is a new debate.
function setDebate(cfg) {
  if (!cfg) return;
  if (state.round.active && state.game === 'debate') stopRound();
  const db = state.debate;
  if (cfg.mode === 'player' || cfg.mode === 'team') db.mode = cfg.mode;
  if (cfg.league && DEBATE_LEAGUES[cfg.league]) db.league = cfg.league;
  if (cfg.sideA) db.sideA = resolveDebateSide(cfg.sideA, db.sideA, db.mode, db.league);
  if (cfg.sideB) db.sideB = resolveDebateSide(cfg.sideB, db.sideB, db.mode, db.league);
  // Mode/league switch can strand a side on a preset that no longer exists —
  // re-resolve both sides against the current list (null fallback = first
  // item of the new list; custom names survive only when the preset exists).
  db.sideA = resolveDebateSide({ preset: db.sideA.preset, name: db.sideA.customName, photo: db.sideA.customPhoto }, null, db.mode, db.league);
  db.sideB = resolveDebateSide({ preset: db.sideB.preset, name: db.sideB.customName, photo: db.sideB.customPhoto }, null, db.mode, db.league);
  if (typeof cfg.title === 'string' && cfg.title.trim()) db.title = cfg.title.trim().slice(0, 40);
  if (typeof cfg.minutes === 'number' && Number.isFinite(cfg.minutes)) {
    db.minutes = Math.max(DEBATE_MIN_MINUTES, Math.min(DEBATE_MAX_MINUTES, cfg.minutes));
  }
  // One shared picker: in team mode the two debate sides ARE the tug teams
  // too (the separate tug team card was removed) — player mode leaves the
  // tug teams untouched. Non-PL clubs have no brand color in the data, so
  // each league slot gets a distinct palette color to keep the sides apart.
  if (db.mode === 'team') {
    state.teams.t1 = debateSideToTeam(db.sideA, db.league);
    state.teams.t2 = debateSideToTeam(db.sideB, db.league);
  }
  db.votes = { a: 0, b: 0 };
  db.winner = null;
  db.phase = 'idle';
  broadcastState();
}

function debateVote(uid, player, side) {
  if (!state.round.active || state.game !== 'debate' || state.debate.phase !== 'voting') return;
  const now = Date.now();
  if (now - (debateLastVote.get(uid) || 0) < DEBATE_VOTE_THROTTLE_MS) return;
  debateLastVote.set(uid, now);
  player.debatePick = side;
  state.debate.votes[side] += 1;
  broadcastState();
}

function endDebateRound(reason) {
  if (!state.round.active || state.game !== 'debate') return;
  clearTimeout(debateTimer);
  debateTimer = null;
  const { a, b } = state.debate.votes;
  const winner = a > b ? 'a' : b > a ? 'b' : null;
  state.debate.winner = winner;
  state.debate.phase = 'finished';
  state.round.phase = 'finished';
  state.round.active = false;
  state.round.endsAt = null;
  broadcastFx({ type: 'win', game: 'debate', winner, reason });
  broadcastState();
}

// ------------------------------------------------------------------ yama ---
// Yama Judgement (ယမမင်း စီရင်ခန်း) — Heaven vs Hell. Viewers comment
// "join" to queue as souls; Yama judges one soul at a time in a vote
// window (default 15s): comment "heaven"/"hell" = a vote, "bribe" = one
// 70% roll for Heaven at verdict time, "drag" pulls a Heaven soul down to
// Hell, a Rose gift re-judges (fresh window, votes reset), Follow/Share
// sends that viewer straight to Heaven as VIP. Verdict = majority, tie
// goes to Hell (Yama is strict); the host can force a verdict from the
// dashboard. After the 4s reveal banner the next queued soul is judged;
// when the queue empties the round ends.
function yamaCrowdPush(list, nickname) {
  list.push(nickname);
  if (list.length > YAMA_CROWD_MAX) list.shift();
}

function yamaJoin(uid, player) {
  if (state.yama.queue.some((s) => s.uid === uid)) return false;
  if (state.yama.current?.uid === uid) return false;
  if (state.yama.queue.length >= YAMA_QUEUE_MAX) return false;
  state.yama.queue.push({ uid, nickname: player.nickname });
  broadcastFx({ type: 'yamaJoin', uid, nickname: player.nickname, queue: state.yama.queue.length });
  // First join while the round waits starts the judgement at once.
  if (state.round.active && state.game === 'yama' && state.yama.phase === 'idle') startYamaJudgement();
  broadcastState();
  return true;
}

function yamaHeavenVip(uid, player) {
  // Follow / Share — straight to Heaven as VIP (the reference stream's rule).
  if (state.yama.heaven.includes(player.nickname)) { broadcastState(); return; }
  yamaCrowdPush(state.yama.heaven, player.nickname);
  state.yama.heavenScore += 1;
  const hi = state.yama.hell.indexOf(player.nickname);
  if (hi >= 0) { state.yama.hell.splice(hi, 1); state.yama.hellScore = Math.max(0, state.yama.hellScore - 1); }
  broadcastFx({ type: 'yamaVip', uid, nickname: player.nickname });
  broadcastState();
}

function startYamaJudgement() {
  if (!state.round.active || state.game !== 'yama') return;
  if (state.yama.phase === 'judging') return;
  if (!state.yama.queue.length) { state.yama.phase = 'idle'; state.yama.current = null; return; }
  if (yamaTimer) { clearTimeout(yamaTimer); yamaTimer = null; }
  if (yamaRevealTimer) { clearTimeout(yamaRevealTimer); yamaRevealTimer = null; }
  state.yama.current = state.yama.queue.shift();
  state.yama.votes = { heaven: 0, hell: 0 };
  state.yama.bribes = 0;
  yamaBribers.clear();
  state.yama.verdict = null;
  state.yama.bribeWorked = null;
  state.yama.phase = 'judging';
  state.round.phase = 'judging';
  const ms = Math.max(YAMA_JUDGE_MIN_SECS, Math.min(YAMA_JUDGE_MAX_SECS, state.yama.judgeSecs || YAMA_JUDGE_SECS)) * 1000;
  state.yama.judgeEndsAt = Date.now() + ms;
  state.round.endsAt = state.yama.judgeEndsAt;
  yamaTimer = setTimeout(() => resolveYamaVerdict('time'), ms);
  broadcastState();
}

function yamaVote(uid, player, side) {
  if (!state.round.active || state.game !== 'yama' || state.yama.phase !== 'judging') return;
  const now = Date.now();
  if (now - (yamaLastVote.get(uid) || 0) < YAMA_VOTE_THROTTLE_MS) return;
  yamaLastVote.set(uid, now);
  state.yama.votes[side] += 1;
  broadcastState();
}

function yamaBribe(uid, player) {
  if (!state.round.active || state.game !== 'yama' || state.yama.phase !== 'judging') return;
  const now = Date.now();
  if (now - (yamaLastVote.get(uid) || 0) < YAMA_VOTE_THROTTLE_MS) return;
  yamaLastVote.set(uid, now);
  if (yamaBribers.has(uid)) return;
  yamaBribers.add(uid);
  state.yama.bribes = yamaBribers.size;
  broadcastState();
}

function yamaDrag(uid, player) {
  if (!state.round.active || state.game !== 'yama' || state.yama.phase !== 'judging') return;
  const now = Date.now();
  if (now - (yamaLastVote.get(uid) || 0) < YAMA_VOTE_THROTTLE_MS) return;
  yamaLastVote.set(uid, now);
  if (!state.yama.heaven.length) return;
  const name = state.yama.heaven.pop();
  state.yama.heavenScore = Math.max(0, state.yama.heavenScore - 1);
  yamaCrowdPush(state.yama.hell, name);
  state.yama.hellScore += 1;
  broadcastFx({ type: 'yamaDrag', uid, nickname: player.nickname, dragged: name });
  broadcastState();
}

function isRoseGift(gift) {
  const name = String(gift?.giftName || gift?.extendedGiftInfo?.name || '').toLowerCase();
  return gift?.giftId === YAMA_ROSE_GIFT_ID || name.includes('rose');
}

function yamaRejudge(uid, player) {
  if (!state.round.active || state.game !== 'yama' || state.yama.phase !== 'judging') return;
  // Rose gift: fresh judgement window, votes + bribes reset.
  if (yamaTimer) { clearTimeout(yamaTimer); yamaTimer = null; }
  state.yama.votes = { heaven: 0, hell: 0 };
  state.yama.bribes = 0;
  yamaBribers.clear();
  const ms = Math.max(YAMA_JUDGE_MIN_SECS, Math.min(YAMA_JUDGE_MAX_SECS, state.yama.judgeSecs || YAMA_JUDGE_SECS)) * 1000;
  state.yama.judgeEndsAt = Date.now() + ms;
  state.round.endsAt = state.yama.judgeEndsAt;
  yamaTimer = setTimeout(() => resolveYamaVerdict('time'), ms);
  broadcastState();
}

function resolveYamaVerdict(reason, forced) {
  if (!state.round.active || state.game !== 'yama') return;
  if (state.yama.phase !== 'judging') return;
  if (yamaTimer) { clearTimeout(yamaTimer); yamaTimer = null; }
  const soul = state.yama.current;
  let verdict = forced;
  let bribeWorked = null;
  if (!verdict) {
    if (state.yama.bribes > 0) {
      // One 70% roll for all bribes on this soul — a bribe usually works,
      // never guaranteed (the reference stream's rule).
      bribeWorked = Math.random() < YAMA_BRIBE_CHANCE;
      verdict = bribeWorked ? 'heaven' : (state.yama.votes.heaven > state.yama.votes.hell ? 'heaven' : 'hell');
    } else {
      verdict = state.yama.votes.heaven > state.yama.votes.hell ? 'heaven' : 'hell';
    }
  }
  state.yama.verdict = verdict;
  state.yama.bribeWorked = bribeWorked;
  state.yama.phase = 'revealed';
  state.round.phase = 'revealed';
  state.yama.judgeEndsAt = null;
  if (soul) {
    if (verdict === 'heaven') {
      yamaCrowdPush(state.yama.heaven, soul.nickname);
      state.yama.heavenScore += 1;
    } else {
      yamaCrowdPush(state.yama.hell, soul.nickname);
      state.yama.hellScore += 1;
    }
  }
  broadcastFx({ type: 'win', game: 'yama', winner: verdict, nickname: soul?.nickname || null, bribeWorked, reason });
  broadcastState();
  // Next soul after the banner — or the round ends when the queue is empty.
  yamaRevealTimer = setTimeout(() => {
    yamaRevealTimer = null;
    if (!state.round.active || state.game !== 'yama') return;
    if (state.yama.queue.length) {
      state.yama.current = null;
      startYamaJudgement();
    } else {
      state.yama.current = null;
      state.yama.phase = 'idle';
      state.round.active = false;
      state.round.phase = 'idle';
      state.round.endsAt = null;
      broadcastState();
    }
  }, YAMA_REVEAL_MS);
}

function setYama(cfg) {
  if (!cfg) return;
  if (typeof cfg.judgeSecs === 'number' && Number.isFinite(cfg.judgeSecs)) {
    state.yama.judgeSecs = Math.max(YAMA_JUDGE_MIN_SECS, Math.min(YAMA_JUDGE_MAX_SECS, cfg.judgeSecs));
  }
  broadcastState();
}

// ------------------------------------------------------------------- quiz ---
// Quiz pool = selected category (general / dhamma) + dashboard-added customs.
function allQuestions() {
  const base = state.quiz.category === 'dhamma' ? DHAMMA_QUESTIONS : QUIZ_QUESTIONS;
  return [...base, ...CUSTOM_QUESTIONS];
}

function setQuizCategory(category) {
  if (category !== 'general' && category !== 'dhamma') return;
  clearTimeout(quizTimer);
  quizTimer = null;
  state.quiz.category = category;
  state.quiz.qIndex = -1;
  state.quiz.question = null;
  quizAnswers.clear();
  state.quiz.answers = {};
  state.quiz.correctCount = 0;
  state.quiz.totalAnswers = 0;
  if (state.round.active && state.game === 'quiz') nextQuizQuestion();
  broadcastState();
}

function nextQuizQuestion() {
  const list = allQuestions();
  if (!list.length) { stopRound(); return; }
  state.quiz.qIndex = (state.quiz.qIndex + 1) % list.length;
  const q = list[state.quiz.qIndex];
  state.quiz.question = { q: q.q, options: q.options, correct: q.correct, total: list.length };
  quizAnswers.clear();
  state.quiz.answers = {};
  state.quiz.correctCount = 0;
  state.quiz.totalAnswers = 0;
  state.quiz.phase = 'answering';
  state.round.phase = 'answering';
  state.round.endsAt = Date.now() + QUIZ_ANSWER_MS;
  quizTimer = setTimeout(revealQuiz, QUIZ_ANSWER_MS);
  broadcastState();
}

function revealQuiz() {
  if (!state.round.active || state.game !== 'quiz') return;
  const q = state.quiz.question;
  let correct = 0;
  for (const [uid, choice] of quizAnswers) {
    if (choice === q.correct) {
      correct += 1;
      const p = players.get(uid);
      const entry = quizScores.get(uid) || { uid, nickname: p ? p.nickname : uid, points: 0, tier: p?.tier || 1 };
      entry.points += QUIZ_POINTS;
      entry.tier = p?.tier || 1;
      quizScores.set(uid, entry);
    }
  }
  state.quiz.correctCount = correct;
  state.quiz.totalAnswers = quizAnswers.size;
  state.quiz.scores = topScores(quizScores, 5).map((s) => ({ ...s }));
  state.quiz.phase = 'reveal';
  state.round.phase = 'reveal';
  state.round.endsAt = Date.now() + QUIZ_REVEAL_MS;
  broadcastFx({ type: 'reveal', game: 'quiz', correct: q.correct, correctCount: correct });
  broadcastState();
  quizTimer = setTimeout(() => {
    if (state.round.active && state.game === 'quiz') nextQuizQuestion();
  }, QUIZ_REVEAL_MS);
}

// ---------------------------------------------------------------- penalty ---
function endPenaltyRound() {
  if (!state.round.active || state.game !== 'penalty') return;
  state.penalty.scores = topScores(penaltyScores, 5).map((s) => ({ ...s }));
  state.penalty.phase = 'results';
  state.round.phase = 'results';
  state.round.endsAt = Date.now() + PENALTY_RESULTS_MS;
  // v26 announcer: each shooting round ends with a winner (top scorer).
  if (state.penalty.scores.length) {
    const w = state.penalty.scores[0];
    broadcastFx({ type: 'win', game: 'penalty', winner: w.uid, nickname: w.nickname, reason: 'time' });
  }
  broadcastState();
  penaltyTimer = setTimeout(() => {
    if (!state.round.active || state.game !== 'penalty') return;
    penaltyShooters.clear();
    state.penalty.shooters = {};
    state.penalty.lastShot = null;
    state.round.phase = 'shooting';
    state.round.endsAt = Date.now() + PENALTY_SHOOT_MS;
    penaltyTimer = setTimeout(endPenaltyRound, PENALTY_SHOOT_MS);
    broadcastState();
  }, PENALTY_RESULTS_MS);
}

// -------------------------------------------------------------------- UNO ---
// Card game INSIDE this server (not a separate app). Dashboard creates one
// room (4-letter invite code); players join from their own phone at
// /uno/join?room=XXXX and see ONLY their own hand. The overlay shows the
// public table only (top card, current color, turn, card counts) — hands
// never leave the server except to their owner. 2-4 players; bots fill seats.
const UNO_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I / O (confusing)
function genUnoCode() {
  let code = '';
  for (let i = 0; i < 4; i++) code += UNO_CODE_CHARS[Math.floor(Math.random() * UNO_CODE_CHARS.length)];
  return code;
}

// Send each room player their private view (own hand) — never broadcast hands.
function emitUnoToRoom(room) {
  if (!room) return;
  room.players.forEach((p, i) => {
    if (p.socketId && p.connected) io.to(p.socketId).emit('unoState', UNO.playerView(room, i));
  });
}

function scheduleUnoBot() {
  if (unoBotTimer) { clearTimeout(unoBotTimer); unoBotTimer = null; }
  const room = state.uno.room;
  if (!room || room.phase !== 'playing') return;
  const cur = room.players[room.turn];
  if (cur && cur.isBot) unoBotTimer = setTimeout(runUnoBotTurn, 1200);
}

function runUnoBotTurn() {
  unoBotTimer = null;
  const room = state.uno.room;
  if (!room || room.phase !== 'playing') return;
  const cur = room.players[room.turn];
  if (!cur || !cur.isBot) return;
  const res = UNO.botMove(room, room.turn);
  if (res.ok && res.won) {
    broadcastFx({ type: 'win', game: 'uno', winner: room.winner });
  }
  emitUnoToRoom(room);
  broadcastState();
  scheduleUnoBot(); // next player might be a bot too
}

function createUnoRoom(socket) {
  const existing = state.uno.room;
  if (existing && existing.phase !== 'finished') {
    socket.emit('controlResult', { action: 'createUnoRoom', ok: false, error: 'အခန်း ရှိနေပါပြီ — အရင် End လုပ်ပါ' });
    return;
  }
  const room = UNO.createRoom(genUnoCode());
  state.uno.room = room;
  socket.emit('controlResult', { action: 'createUnoRoom', ok: true, code: room.code });
  broadcastState();
}

function addUnoBot(socket) {
  const room = state.uno.room;
  if (!room) { socket.emit('controlResult', { action: 'addUnoBot', ok: false, error: 'အရင် အခန်း ဖွင့်ပါ' }); return; }
  if (room.phase !== 'lobby') { socket.emit('controlResult', { action: 'addUnoBot', ok: false, error: 'ပွဲစနေပါပြီ — bot ထပ်ထည့်လို့ မရပါ' }); return; }
  const used = new Set(room.players.map((p) => p.name));
  const name = BOT_NAMES.map((n) => `🤖 ${n}`).find((n) => !used.has(n)) || `🤖 Bot ${room.players.length + 1}`;
  const res = UNO.addPlayer(room, name, true);
  if (!res.ok) { socket.emit('controlResult', { action: 'addUnoBot', ok: false, error: res.error }); return; }
  socket.emit('controlResult', { action: 'addUnoBot', ok: true, name });
  emitUnoToRoom(room);
  broadcastState();
}

function startUno(socket) {
  const room = state.uno.room;
  if (!room) { socket.emit('controlResult', { action: 'startUno', ok: false, error: 'အရင် အခန်း ဖွင့်ပါ' }); return; }
  const res = UNO.startGame(room);
  if (!res.ok) { socket.emit('controlResult', { action: 'startUno', ok: false, error: res.error }); return; }
  socket.emit('controlResult', { action: 'startUno', ok: true });
  emitUnoToRoom(room);
  broadcastState();
  scheduleUnoBot(); // player 0 might be a bot
}

function endUno() {
  if (unoBotTimer) { clearTimeout(unoBotTimer); unoBotTimer = null; }
  state.uno.room = null;
  broadcastState();
}

// After a human UNO move: push private views, public state, and maybe a bot.
function afterUnoMove(room, res) {
  if (res && res.ok && res.won) {
    broadcastFx({ type: 'win', game: 'uno', winner: room.winner });
  }
  emitUnoToRoom(room);
  broadcastState();
  scheduleUnoBot();
}

// ------------------------------------------------------- live event intake ---
// All TikTok / sim events funnel through here — one code path, one rule set.
function handleChat(uid, nickname, avatar, rawText) {
  const text = (rawText || '').trim();
  if (!text) return;
  state.stats.chats += 1;
  const player = getPlayer(uid, nickname, avatar);
  player.eng.chat += 1; // engagement badge: comment
  pushChat(uid, player.nickname, text, 'chat');
  if (state.announcer.enabled && state.announcer.commentReader) {
    broadcastFx({ type: 'chat', uid, nickname: player.nickname, text });
  }
  const inHype = state.game === 'tugofwar' && state.hype?.active;
  const inYama = state.scene === 'game' && state.game === 'yama';
  const inSquid = state.scene === 'game' && state.game === 'squid';
  const inChairs = state.scene === 'game' && state.game === 'chairs';
  const inSlap = state.scene === 'game' && state.game === 'slap';
  const inDance = state.scene === 'game' && state.game === 'dance';
  const inMarble = state.scene === 'game' && state.game === 'marble';
  const inEvo = state.scene === 'game' && state.game === 'evo';
  const inStick = state.scene === 'game' && state.game === 'stick';
  const inBattle = state.scene === 'game' && state.game === 'battle';
  const inHorse = state.scene === 'game' && state.game === 'horse';
  const inTower = state.scene === 'game' && state.game === 'tower';
  const inFootball = state.scene === 'game' && state.game === 'football';
  const inSnake = state.scene === 'game' && state.game === 'snake';
  const inMath = state.scene === 'game' && state.game === 'math';
  const inStairs = state.scene === 'game' && state.game === 'stairs';
  const inTightrope = state.scene === 'game' && state.game === 'tightrope';
  const inBlob = state.scene === 'game' && state.game === 'blob';
  const inPimple = state.scene === 'game' && state.game === 'pimple';
  const inTank = state.scene === 'game' && state.game === 'tank';
  const inFlight = state.scene === 'game' && state.game === 'flight';
  const inGameList = state.scene === 'gamelist';
  const inFestival = state.scene === 'festival';
  const inTemple = state.scene === 'hall';
  const inPrinter = state.scene === 'printer';
  if (!state.round.active && !inHype && !inYama && !inSquid && !inChairs && !inSlap && !inDance && !inMarble && !inEvo && !inStick && !inBattle && !inHorse && !inTower && !inFootball && !inSnake && !inMath && !inStairs && !inTightrope && !inBlob && !inPimple && !inTank && !inFlight && !inGameList && !inFestival && !inTemple && !inPrinter) { broadcastState(); return; }

  if (state.scene === 'gamelist') {
    // Menu votes: comment 1-27 (Burmese digits too) for the next game.
    const t = text.replace(/\s+/g, '');
    const numMap = { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10, 11: 11, 12: 12, 13: 13, 14: 14, 15: 15, 16: 16, 17: 17, 18: 18, 19: 19, 20: 20, 21: 21, 22: 22, 23: 23, 24: 24, 25: 25, 26: 26, 27: 27, '၁': 1, '၂': 2, '၃': 3, '၄': 4, '၅': 5, '၆': 6, '၇': 7, '၈': 8, '၉': 9, '၁၀': 10, '၁၁': 11, '၁၂': 12, '၁၃': 13, '၁၄': 14, '၁၅': 15, '၁၆': 16, '၁၇': 17, '၁၈': 18, '၁၉': 19, '၂၀': 20, '၂၁': 21, '၂၂': 22, '၂၃': 23, '၂၄': 24, '၂၅': 25, '၂၆': 26, '၂၇': 27 };
    const n = numMap[t];
    if (n) gamelistVote(uid, player, n);
    broadcastState();
    return;
  }

  if (state.scene === 'festival') {
    // Festival market: comment 1-6 buys a snack (runs before the game
    // chain so the digits never leak into a stale game).
    const t = text.replace(/\s+/g, '');
    const numMap = { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, '၁': 1, '၂': 2, '၃': 3, '၄': 4, '၅': 5, '၆': 6 };
    const n = numMap[t];
    if (n) festivalBuy(uid, player, n);
    broadcastState();
    return;
  }

  if (state.scene === 'hall') {
    // Interactive temple: "ဆုတောင်း <wish>" floats a prayer lantern with
    // the wish; "ဗေဒင်" draws a fortune stick. Anything else just joins
    // the hall (the player already joined via getPlayer above).
    const t = text.toLowerCase();
    const m = t.match(/^(ဆုတောင်း|pray)\s*(.*)$/);
    if (m) templeLantern(uid, player, m[2]);
    else if (t.startsWith('ဗေဒင်') || t.startsWith('fortune')) templeFortune(uid, player);
    broadcastState();
    return;
  }

  if (state.scene === 'printer') {
    // Virtual printer: "print <text>" prints a paper on the wall.
    const m = text.match(/^(print|ပုံနှိပ်)\s*(.*)$/i);
    if (m) printerPrint(uid, player, m[2], false);
    broadcastState();
    return;
  }

  if (state.game === 'tugofwar') {
    const t = text.replace(/\s+/g, '');
    if (inHype) {
      // hype: fans pick a side — joining works, the rope does not move yet
      if (t === '1' || t === '၁') joinTugTeam(uid, player, 't1');
      else if (t === '2' || t === '၂') joinTugTeam(uid, player, 't2');
    } else if (t === '1' || t === '၁') {
      joinTugTeam(uid, player, 't1');
      tugPush('t1', TUG_JOIN_PUSH + TUG_COMMENT_PUSH);
    } else if (t === '2' || t === '၂') {
      joinTugTeam(uid, player, 't2');
      tugPush('t2', TUG_JOIN_PUSH + TUG_COMMENT_PUSH);
    } else if (player.team) {
      tugPush(player.team, TUG_COMMENT_PUSH);
    }
  } else if (state.game === 'race') {
    if (state.round.phase !== 'racing') { broadcastState(); return; }
    const t = text.replace(/\s+/g, '');
    const numMap = { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, '၁': 1, '၂': 2, '၃': 3, '၄': 4, '၅': 5 };
    const n = numMap[t];
    if (n) {
      // One counted cheer per viewer per 1.5s — one spammer can't win alone.
      const now = Date.now();
      if (now - (raceLastBoost.get(uid) || 0) >= RACE_COMMENT_THROTTLE_MS) {
        raceLastBoost.set(uid, now);
        supportRacer(uid, player, n);
        raceBoost(n, RACE_COMMENT_BOOST);
      }
    }
  } else if (state.game === 'debate') {
    if (state.debate.phase !== 'voting') { broadcastState(); return; }
    const t = text.replace(/\s+/g, '');
    if (t === '1' || t === '၁') debateVote(uid, player, 'a');
    else if (t === '2' || t === '၂') debateVote(uid, player, 'b');
  } else if (state.game === 'yama') {
    // Queueing works any time the game is picked (even before Start);
    // votes / bribe / drag only count while a soul is being judged.
    const t = text.toLowerCase().replace(/\s+/g, '');
    if (t === 'join' || t === 'ဝင်') yamaJoin(uid, player);
    else if (state.yama.phase === 'judging') {
      if (t === 'heaven' || t === 'နတ်ပြည်') yamaVote(uid, player, 'heaven');
      else if (t === 'hell' || t === 'ငရဲ') yamaVote(uid, player, 'hell');
      else if (t === 'bribe' || t === 'လာဘ်') yamaBribe(uid, player);
      else if (t === 'drag' || t === 'ဆွဲ') yamaDrag(uid, player);
    }
  } else if (state.game === 'squid') {
    // Joining works any time the game is picked (even before Start);
    // steps / picks only count while the round is playing.
    const t = text.toLowerCase().replace(/\s+/g, '');
    if (t === 'join' || t === 'ဝင်') { squidJoin(uid, player); return; }
    if (!state.round.active || state.squid.phase !== 'playing') { broadcastState(); return; }
    if (state.squid.mode === 'redlight') {
      if (t === '1' || t === '၁' || t === 'လှမ်း' || t === 'step') squidStep(uid, player, 1, true);
    } else {
      if (t === 'l' || t === 'left' || t === 'ဘယ်') squidPick(uid, player, 'L');
      else if (t === 'r' || t === 'right' || t === 'ညာ') squidPick(uid, player, 'R');
    }
    return;
  } else if (state.game === 'chairs') {
    // Joining works any time the game is picked (even before Start);
    // "sit" only counts while the music has stopped.
    const t = text.toLowerCase().replace(/\s+/g, '');
    if (t === 'join' || t === 'ဝင်') { chairsJoin(uid, player); return; }
    if (t === 'sit' || t === 'ထိုင်') chairsSit(uid, player);
    return;
  } else if (state.game === 'slap') {
    // Joining works any time the game is picked (even before Start);
    // "1" backs the champion, "2" backs the challenger, "ရိုက်" slaps
    // for the side you last backed (champion if you never picked).
    const t = text.toLowerCase().replace(/\s+/g, '');
    if (t === 'join' || t === 'ဝင်') { slapJoin(uid, player); return; }
    if (!state.round.active || state.slap.phase !== 'fighting') { broadcastState(); return; }
    if (t === '1' || t === '၁') slapHit(uid, player, 'champ', SLAP_COMMENT_DMG, true);
    else if (t === '2' || t === '၂') slapHit(uid, player, 'chall', SLAP_COMMENT_DMG, true);
    else if (t === 'ရိုက်' || t === 'slap') slapHit(uid, player, slapSides.get(uid) || 'champ', SLAP_COMMENT_DMG, true);
    return;
  } else if (state.game === 'dance') {
    // Any chat walks onto the floor as a dancer and hypes the crowd (+1
    // toward the DROP); gifts buy the spotlight (handleGift).
    danceJoin(uid, player);
    if (state.dance.phase === 'party') danceHype(1);
    return;
  } else if (state.game === 'marble') {
    // Joining works any time the game is picked (even before Start — the
    // lobby); "banana" skids the leader while racing.
    const t = text.toLowerCase().replace(/\s+/g, '');
    if (t === 'join' || t === 'ဝင်') { marbleJoin(uid, player); return; }
    if (t === 'banana' || t === 'ငှက်ပျောသီး') marbleBanana(uid, player);
    return;
  } else if (state.game === 'evo') {
    // Any chat spawns your monster (or banks +1 XP if it is already in —
    // throttled per viewer so one spammer can't max out alone).
    evoJoin(uid, player);
    const now = Date.now();
    if (now - (evoLastChat.get(uid) || 0) >= 1500) {
      evoLastChat.set(uid, now);
      evoGainXp(uid, player, EVO_XP_CHAT);
    }
    return;
  } else if (state.game === 'stick') {
    // Joining works any time the game is picked (even before Start); the
    // fighters trade blows on their own — gifts power up, likes heal.
    const t = text.toLowerCase().replace(/\s+/g, '');
    if (t === 'join' || t === 'ဝင်') { stickJoin(uid, player); return; }
    return;
  } else if (state.game === 'battle') {
    // "1" joins Team A (red), "2" joins Team B (blue) — any time the game
    // is picked; the teams auto-brawl once the round starts.
    const t = text.replace(/\s+/g, '');
    if (t === '1' || t === '၁') battleJoin(uid, player, 'a');
    else if (t === '2' || t === '၂') battleJoin(uid, player, 'b');
    return;
  } else if (state.game === 'horse') {
    // Comment 1-5 backs a horse (any time the game is picked); the race
    // itself runs on gifts/likes once Start begins the countdown.
    const t = text.replace(/\s+/g, '');
    const numMap = { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, '၁': 1, '၂': 2, '၃': 3, '၄': 4, '၅': 5 };
    const n = numMap[t];
    if (n) horseBack(uid, player, n);
    return;
  } else if (state.game === 'tower') {
    // "1" joins side A + pushes, "2" joins side B + pushes; any other chat
    // pushes the side you already back (like tug).
    const t = text.replace(/\s+/g, '');
    if (t === '1' || t === '၁') { towerJoin(uid, player, 'a'); towerPush('a', TOWER_COMMENT_PUSH); }
    else if (t === '2' || t === '၂') { towerJoin(uid, player, 'b'); towerPush('b', TOWER_COMMENT_PUSH); }
    else if (towerSides.get(uid)) towerPush(towerSides.get(uid), TOWER_COMMENT_PUSH);
    return;
  } else if (state.game === 'football') {
    // "1" pushes up (far goal), "2" pushes down (near goal); any other
    // chat pushes the side you already back.
    const t = text.replace(/\s+/g, '');
    if (t === '1' || t === '၁') { footballJoin(uid, player, 'a'); footballPush('a', FOOTBALL_PUSH_CHAT); }
    else if (t === '2' || t === '၂') { footballJoin(uid, player, 'b'); footballPush('b', FOOTBALL_PUSH_CHAT); }
    else if (footballSides.get(uid)) footballPush(footballSides.get(uid), FOOTBALL_PUSH_CHAT);
    return;
  } else if (state.game === 'snake') {
    // Drop an apple (the snake grows + scores) or a bomb (it shrinks).
    const t = text.toLowerCase().replace(/\s+/g, '');
    if (t === '🍎' || t === 'apple' || t === 'ပန်းသီး') snakeDrop(uid, player, 'apple');
    else if (t === '💣' || t === 'bomb' || t === 'ဗုံး') snakeDrop(uid, player, 'bomb');
    return;
  } else if (state.game === 'math') {
    if (state.math.phase !== 'answering') { broadcastState(); return; }
    const m = text.toUpperCase().replace(/\s+/g, '');
    if (['A', 'B', 'C', 'D'].includes(m[0])) mathAnswer(uid, player, m[0]);
    return;
  } else if (state.game === 'stairs') {
    // "up" helps the climber, "down" wrecks them (1s per viewer).
    const t = text.toLowerCase().replace(/\s+/g, '');
    if (t === 'up' || t === 'တက်' || t === '⬆️' || t === '⬆') stairsStep(uid, player, 1);
    else if (t === 'down' || t === 'ဆင်း' || t === '⬇️' || t === '⬇') stairsStep(uid, player, -1);
    return;
  } else if (state.game === 'tightrope') {
    // "left"/"ဘယ်" steadies left, "right"/"ညာ" steadies right (1s/viewer).
    const t = text.toLowerCase().replace(/\s+/g, '');
    if (t === 'left' || t === 'ဘယ်') tightropeSteady(uid, player, -1);
    else if (t === 'right' || t === 'ညာ') tightropeSteady(uid, player, 1);
    return;
  } else if (state.game === 'tank') {
    // "join" gets your tank; "1" / "ပစ်" / "fire" fires it now (1.5s).
    const t = text.toLowerCase().replace(/\s+/g, '');
    if (t === 'join' || t === 'ဝင်') { tankJoin(uid, player); return; }
    if (t === '1' || t === '၁' || t === 'ပစ်' || t === 'fire') tankFire(uid, player);
    return;
  } else if (state.game === 'boss') {
    // တိုက်/attack/ဖျား = hit the boss for 5 dmg (1.5s/viewer). No join —
    // everyone attacks the same boss together.
    const t = text.toLowerCase().replace(/\s+/g, '');
    if (t === 'တိုက်' || t === 'attack' || t === 'ဖျား') bossHit(uid, player);
    return;
  } else if (state.game === 'blob') {
    // Joining works any time the game is picked; "hit" lunges your blob.
    const t = text.toLowerCase().replace(/\s+/g, '');
    if (t === 'join' || t === 'ဝင်') { blobJoin(uid, player); return; }
    if (t === '💥' || t === 'hit' || t === 'ထု' || t === 'တိုက်') blobHit(uid, player);
    return;
  } else if (state.game === 'pimple') {
    // "pop" pops one pimple (1s throttle); gifts grow new ones.
    const t = text.toLowerCase().replace(/\s+/g, '');
    if (t === 'pop' || t === 'ဖောက်') pimplePop(uid, player);
    return;
  } else if (state.game === 'flight') {
    const t = text.toLowerCase().replace(/\s+/g, '');
    if (t === 'me' || t === 'စီး' || t === 'join' || t === 'ဝင်') flightJoin(uid, player);
    return;
  } else if (state.game === 'quiz') {
    if (state.quiz.phase !== 'answering') { broadcastState(); return; }
    const m = text.toUpperCase().replace(/\s+/g, '');
    const idx = ['A', 'B', 'C', 'D'].indexOf(m[0]);
    if (idx >= 0 && idx < (state.quiz.question?.options.length || 4) && !quizAnswers.has(uid)) {
      quizAnswers.set(uid, idx);
      state.quiz.answers = Object.fromEntries(
        [...quizAnswers.entries()].map(([u, c]) => [u, { nickname: players.get(u)?.nickname || u, choice: c }]),
      );
    }
  } else if (state.game === 'penalty') {
    if (state.round.phase !== 'shooting' || penaltyShooters.has(uid)) { broadcastState(); return; }
    const m = text.toUpperCase().replace(/\s+/g, '');
    const dirMap = { L: 'L', C: 'C', R: 'R', 'ဘယ်': 'L', 'လယ်': 'C', 'အလယ်': 'C', 'ညာ': 'R' };
    const dir = dirMap[m] || dirMap[text];
    if (dir) {
      const keeperDir = ['L', 'C', 'R'][Math.floor(Math.random() * 3)];
      const goal = dir !== keeperDir;
      penaltyShooters.set(uid, { uid, nickname: player.nickname, dir, keeperDir, goal });
      state.penalty.shooters = Object.fromEntries(penaltyShooters);
      if (goal) {
        const entry = penaltyScores.get(uid) || { uid, nickname: player.nickname, points: 0, tier: player.tier || 1 };
        entry.points += 1;
        entry.tier = player.tier || 1;
        penaltyScores.set(uid, entry);
      }
      state.penalty.lastShot = { uid, nickname: player.nickname, dir, keeperDir, goal };
      broadcastFx({ type: 'shot', game: 'penalty', uid, nickname: player.nickname, dir, keeperDir, goal });
    }
  }
  broadcastState();
}

function handleLike(uid, nickname, avatar, count) {
  const n = Math.max(1, count || 1);
  state.stats.likes += n;
  const player = getPlayer(uid, nickname, avatar);
  player.eng.like += n; // engagement badge: like
  pushChat(uid, player.nickname, `❤️ Like x${n}`, 'like');
  if (state.round.active && state.game === 'tugofwar' && player.team) {
    tugPush(player.team, TUG_LIKE_PUSH * n);
  }
  if (state.round.active && state.game === 'race' && player.racePick) {
    raceBoost(player.racePick, RACE_LIKE_BOOST * n);
  }
  if (state.round.active && state.game === 'debate' && state.debate.phase === 'voting' && player.debatePick) {
    state.debate.votes[player.debatePick] += DEBATE_LIKE_VOTES * n;
  }
  if (state.round.active && state.game === 'squid' && state.squid.mode === 'redlight') {
    // A like is not movement — it steps you forward on green only, and
    // never gets you shot on red (squidStep handles that).
    squidStep(uid, player, 1, false);
  }
  if (state.scene === 'game' && state.game === 'chairs') {
    // Every 20 likes = Heart hop (a heart burst over the dance floor).
    state.chairs.hearts += n;
    if (state.chairs.hearts >= CHAIRS_HEART_HOP_LIKES) {
      state.chairs.hearts = 0;
      broadcastFx({ type: 'heartHop', uid, nickname: player.nickname });
    }
  }
  if (state.scene === 'hall') {
    // Temple wooden fish: every like is +1 merit (one per like event,
    // not per count — a like burst must not flood the board).
    templeMerit(uid, player.nickname, TEMPLE_MERIT_LIKE);
    state.temple.lastFishAt = Date.now();
    broadcastFx({ type: 'templeFish', uid, nickname: player.nickname });
  }
  if (state.round.active && state.game === 'slap' && state.slap.phase === 'fighting') {
    // A like slaps for the side you last backed (champion if never picked).
    slapHit(uid, player, slapSides.get(uid) || 'champ', SLAP_LIKE_DMG * n, false);
  }
  if (state.scene === 'game' && state.game === 'dance') {
    // A like joins the floor and hypes the crowd (+1 toward the DROP).
    danceJoin(uid, player);
    if (state.dance.phase === 'party') danceHype(n);
  }
  if (state.round.active && state.game === 'marble') {
    // A like nudges your own marble forward (throttled per viewer).
    marbleLike(uid, player, n);
  }
  if (state.scene === 'game' && state.game === 'evo') {
    // Likes bank XP onto your monster (and buff its speed).
    evoJoin(uid, player);
    evoGainXp(uid, player, EVO_XP_LIKE * n);
  }
  if (state.round.active && state.game === 'stick' && state.stick.phase === 'fighting') {
    // A like heals your fighter on stage (+1 per like).
    stickHeal(uid, player, STICK_LIKE_HEAL * n);
  }
  if (state.round.active && state.game === 'battle' && state.battle.phase === 'brawl') {
    // A like heals your own fighter (+2 per like, throttled per viewer).
    battleHeal(uid, player, BATTLE_LIKE_HEAL * n);
  }
  if (state.round.active && state.game === 'tank' && state.tank.phase === 'fighting') {
    // A like heals your tank (+1 per like event, throttled per viewer).
    tankHeal(uid, player);
  }
  if (state.round.active && state.game === 'boss' && state.boss.phase === 'fighting') {
    // A like hits the boss (+1 dmg per like event, throttled per viewer).
    bossLike(uid, player);
  }
  if (state.round.active && state.game === 'horse' && state.horse.phase === 'racing' && horseBacks.get(uid) !== undefined) {
    // A like nudges your backed horse forward (+0.5 per like).
    horsePush(horseBacks.get(uid), HORSE_LIKE_PUSH * n);
  }
  if (state.round.active && state.game === 'tower' && state.tower.phase === 'fighting' && towerSides.get(uid)) {
    // A like pushes the front line toward the enemy tower (+1 per like).
    towerPush(towerSides.get(uid), TOWER_LIKE_PUSH * n);
  }
  if (state.round.active && state.game === 'football' && state.football.phase === 'playing' && footballSides.get(uid)) {
    // A like shoves the ball toward the enemy goal (+1 per like).
    footballPush(footballSides.get(uid), FOOTBALL_LIKE_PUSH * n);
  }
  if (state.scene === 'game' && state.game === 'blob') {
    // A like grows your blob one size tier (cosmetic, max +10).
    blobJoin(uid, player);
    const me = state.blob.blobs.find((b) => b.uid === uid);
    if (me) me.size = Math.min(10, me.size + 1);
  }
  if (state.round.active && state.game === 'stairs' && state.stairs.phase === 'climbing') {
    // A like lifts the climber one step (one per like event, not per count).
    state.stairs.height = Math.min(STAIRS_GOAL, state.stairs.height + 1);
    if (state.stairs.height >= STAIRS_GOAL) endStairsRound('climb');
  }
  if (state.round.active && state.game === 'tightrope' && state.tightrope.phase === 'walking') {
    // A like steadies the walker toward the centre by 2.
    const b = state.tightrope.balance;
    state.tightrope.balance = b > 0 ? Math.max(0, b - 2) : b < 0 ? Math.min(0, b + 2) : 0;
  }
  broadcastState();
}

function handleGift(uid, nickname, avatar, gift) {
  // Dedupe streak repeats: only count the delta of repeatCount.
  const key = `${uid}:${gift.giftId}`;
  const prev = giftStreaks.get(key) || 0;
  const delta = Math.max(0, Math.min((gift.repeatCount || 1) - prev, 5));
  giftStreaks.set(key, gift.repeatCount || 1);
  state.stats.gifts += 1;
  if (delta > 0) state.stats.diamonds += (gift.diamondCount || 0) * delta; // v26 dashboard Diamonds tile — diamonds actually received (delta only)
  const player = getPlayer(uid, nickname, avatar);
  player.eng.gift += (delta || 1); // engagement badge: gift
  // Festival coins: every counted gift earns 5 coins (any scene) — the
  // festival currency for the two coin-priced snacks.
  if (delta > 0) state.festival.coins[uid] = (state.festival.coins[uid] || 0) + FESTIVAL_COIN_PER_GIFT * delta;
  const giftName = gift.giftName || gift.extendedGiftInfo?.name || `Gift #${gift.giftId}`;
  pushChat(uid, player.nickname, `🎁 ${giftName}${delta > 1 ? ` x${delta}` : ''}`, 'gift');
  broadcastFx({ type: 'gift', game: state.game, uid, nickname: player.nickname, giftName, count: delta || 1 });
  // Tier 2 (VIP): first gift upgrades the character for the session —
  // golden outline + crown + VIP spot. Cosmetic only, never pay-to-win.
  const gEntry = giftCounts.get(uid) || { uid, nickname: player.nickname, points: 0 };
  gEntry.points += delta || 1;
  gEntry.nickname = player.nickname;
  giftCounts.set(uid, gEntry);
  if (player.tier !== 2) {
    player.tier = 2;
    const seat = state.audience.list.find((a) => a.uid === uid);
    if (seat) seat.tier = 2;
    broadcastFx({ type: 'vip', uid, nickname: player.nickname });
  }
  if (state.round.active && state.game === 'tugofwar' && player.team && delta > 0) {
    tugPush(player.team, TUG_GIFT_PUSH * delta);
  }
  if (state.round.active && state.game === 'race' && player.racePick && delta > 0) {
    raceBoost(player.racePick, RACE_GIFT_BOOST * delta);
  }
  if (state.round.active && state.game === 'debate' && state.debate.phase === 'voting' && player.debatePick && delta > 0) {
    state.debate.votes[player.debatePick] += DEBATE_GIFT_VOTES * delta;
  }
  if (state.round.active && state.game === 'yama' && state.yama.phase === 'judging' && delta > 0 && isRoseGift(gift)) {
    yamaRejudge(uid, player); // Rose = fresh judgement window, votes reset
  }
  if (state.round.active && state.game === 'squid' && state.squid.mode === 'redlight' && delta > 0) {
    // A gift is not movement — +2 steps on green only, never shot on red.
    squidStep(uid, player, 2, false);
  }
  if (state.scene === 'game' && state.game === 'chairs' && delta > 0) {
    // Gift = Spotlight on the giver (gold burst over the dance floor).
    broadcastFx({ type: 'spotlight', uid, nickname: player.nickname });
  }
  if (state.round.active && state.game === 'slap' && state.slap.phase === 'fighting' && delta > 0) {
    // Gift = a heavy slap on the other side + a heal for your own side.
    const side = slapSides.get(uid) || 'champ';
    slapHit(uid, player, side, SLAP_GIFT_DMG * delta, false);
    slapHeal(side, SLAP_GIFT_HEAL * delta);
  }
  if (state.scene === 'game' && state.game === 'dance' && delta > 0) {
    // Gift = Spotlight on the giver (the floor dims around them) + the
    // dancer grows one size tier.
    danceSpotlight(uid, player);
  }
  if (state.round.active && state.game === 'marble' && delta > 0) {
    // Gift = a boost for your own marble (+3 speed for 3 ticks).
    marbleBoost(uid, player);
  }
  if (state.scene === 'game' && state.game === 'evo' && delta > 0) {
    // Gift = XP for your monster (+5 per coin — the fastest way to evolve).
    evoJoin(uid, player);
    evoGainXp(uid, player, EVO_XP_GIFT * delta);
  }
  if (state.scene === 'game' && state.game === 'stick' && delta > 0) {
    // Gift = banked HP onto your fighter (+10 per coin) + class upgrade.
    stickPowerUp(uid, player, STICK_GIFT_HP * delta);
  }
  if (state.round.active && state.game === 'battle' && state.battle.phase === 'brawl' && delta > 0) {
    // Gift = a barrage of random weapons on the enemy team (3 + delta
    // shots — a small gift can still roll a nuke).
    battleBarrage(uid, player, BATTLE_GIFT_BARRAGE + delta);
  }
  if (state.round.active && state.game === 'tank' && state.tank.phase === 'fighting' && delta > 0) {
    // Gift = a diamond-tier power-up for your tank (HP Surge / Power Tank /
    // Black Hole / Air Strike).
    tankGiftPowerUp(uid, player, gift.diamondCount || 0);
  }
  if (state.round.active && state.game === 'boss' && state.boss.phase === 'fighting' && delta > 0) {
    // Gift = a fireball on the boss (diamond tier: 20 / 50 / 100 / 200).
    bossGift(uid, player, gift.diamondCount || 0);
  }
  if (state.round.active && state.game === 'horse' && delta > 0) {
    // Gift pushes YOUR backed horse (5 + 3×√diamonds).
    horseGiftPush(uid, player, gift.diamondCount || 1);
  }
  if (state.round.active && state.game === 'tower' && delta > 0 && towerSides.get(uid)) {
    // Gift shoves the front line (+5 per counted coin).
    towerPush(towerSides.get(uid), TOWER_GIFT_PUSH * delta);
  }
  if (state.round.active && state.game === 'football' && delta > 0 && footballSides.get(uid)) {
    // Gift shoves the ball toward the enemy goal (+5 per counted coin).
    footballPush(footballSides.get(uid), FOOTBALL_GIFT_PUSH * delta);
  }
  if (state.round.active && state.game === 'stairs' && delta > 0 && state.stairs.phase === 'climbing') {
    // A gift lifts the climber 5 steps per counted coin.
    state.stairs.height = Math.min(STAIRS_GOAL, state.stairs.height + 5 * delta);
    if (state.stairs.height >= STAIRS_GOAL) endStairsRound('climb');
  }
  if (state.round.active && state.game === 'tightrope' && delta > 0 && state.tightrope.phase === 'walking') {
    // A gift steadies the walker toward the centre by 10 per counted coin.
    const b = state.tightrope.balance;
    state.tightrope.balance = b > 0 ? Math.max(0, b - 10 * delta) : b < 0 ? Math.min(0, b + 10 * delta) : 0;
    const e = state.tightrope.steadied[uid] || { nickname: player.nickname, n: 0 };
    e.n += 1;
    state.tightrope.steadied[uid] = e;
  }
  if (state.scene === 'game' && state.game === 'blob' && delta > 0) {
    // Gift = spinning saw attack on every nearby blob.
    blobJoin(uid, player);
    blobGiftSaw(uid, player);
  }
  if (state.scene === 'game' && state.game === 'pimple' && delta > 0) {
    // Gift = new pimples on the skin (one per counted coin).
    pimpleGrow(uid, player, delta);
  }
  if (state.scene === 'game' && state.game === 'flight' && delta > 0) {
    flightGift(uid, player, gift.diamondCount || 0);
  }
  if (state.scene === 'hall' && delta > 0) templeGift(uid, player, delta, gift);
  if (state.scene === 'printer' && delta > 0) printerPrint(uid, player, `🎁 ${giftName}`, true, true);
  broadcastState();
}

function handleJoin(uid, nickname, avatar) {
  state.stats.joins += 1;
  const player = getPlayer(uid, nickname, avatar);
  pushChat(uid, player.nickname, 'ဝင်လာပါပြီ 👋', 'join');
  broadcastFx({ type: 'join', game: state.game, uid, nickname: player.nickname });
  broadcastState();
}

function handleFollow(uid, nickname, avatar) {
  state.stats.follows += 1;
  const player = getPlayer(uid, nickname, avatar);
  pushChat(uid, player.nickname, 'Follow လုပ်လိုက်ပါပြီ ⭐', 'follow');
  broadcastFx({ type: 'follow', uid, nickname: player.nickname });
  if (state.scene === 'game' && state.game === 'yama') yamaHeavenVip(uid, player);
  if (state.scene === 'hall') {
    // Temple big bell: a follow is +10 merit.
    templeMerit(uid, player.nickname, TEMPLE_MERIT_FOLLOW);
    state.temple.lastBellAt = Date.now();
    broadcastFx({ type: 'templeBell', uid, nickname: player.nickname });
  }
  broadcastState();
}

function handleShare(uid, nickname, avatar) {
  state.stats.shares += 1;
  const player = getPlayer(uid, nickname, avatar);
  player.eng.share += 1; // engagement badge: share
  pushChat(uid, player.nickname, 'Share လုပ်လိုက်ပါပြီ 🔁', 'share');
  broadcastFx({ type: 'share', uid, nickname: player.nickname });
  if (state.scene === 'game' && state.game === 'yama') yamaHeavenVip(uid, player);
  if (state.scene === 'hall') {
    // Temple big bell: a share is +10 merit, same as a follow.
    templeMerit(uid, player.nickname, TEMPLE_MERIT_FOLLOW);
    state.temple.lastBellAt = Date.now();
    broadcastFx({ type: 'templeBell', uid, nickname: player.nickname });
  }
  broadcastState();
}

// ------------------------------------------------------------ TikTok live ---
let tiktok = null;

// PirateTok (free local signing, no Euler key/server) — ESM-only package,
// so it is loaded with a dynamic import. Selected with TIKTOK_PROVIDER=piratetok.
// Default provider since v9 (proven live on 2026-11-29: connected + chat events
// flowed end-to-end); set TIKTOK_PROVIDER=connector to use the Euler-backed path.
async function buildPirateTokConnection(name) {
  const { TikTokLiveClient, EventType } = await import('piratetok-live-js');
  const conn = new TikTokLiveClient(name);
  const px = process.env.HTTPS_PROXY || process.env.https_proxy;
  if (px) { try { conn.proxy(px); } catch { /* ignore */ } }
  const u = (d) => d?.user || {};
  const avatarOf = (d) => u(d).profilePicture || u(d).profilePictureUrl || u(d).avatar || null;
  const uidOf = (d) => u(d).uniqueId || u(d).id || u(d).secUid || null;
  conn.on(EventType.chat, (d) => handleChat(uidOf(d), u(d).nickname, avatarOf(d), d.content ?? d.comment ?? ''));
  conn.on(EventType.member, (d) => handleJoin(uidOf(d), u(d).nickname, avatarOf(d)));
  conn.on(EventType.join, (d) => handleJoin(uidOf(d), u(d).nickname, avatarOf(d)));
  conn.on(EventType.gift, (d) => handleGift(uidOf(d), u(d).nickname, avatarOf(d), { giftId: d.gift?.id ?? d.gift?.giftId, repeatCount: d.repeatCount ?? 1, diamondCount: d.gift?.diamondCount ?? d.diamondCount ?? 0, giftName: d.gift?.name, extendedGiftInfo: undefined }));
  conn.on(EventType.like, (d) => handleLike(uidOf(d), u(d).nickname, avatarOf(d), d.total ?? d.likeCount ?? d.count ?? 1));
  conn.on(EventType.follow, (d) => handleFollow(uidOf(d), u(d).nickname, avatarOf(d)));
  conn.on(EventType.share, (d) => handleShare(uidOf(d), u(d).nickname, avatarOf(d)));
  conn.on(EventType.roomUserSeq, (d) => {
    const n = d.viewerCount ?? d.totalViewerCount ?? d.total;
    if (typeof n === 'number') { state.connection.viewerCount = n; broadcastState(); }
  });
  conn.on(EventType.liveEnded, () => {
    state.connection.status = 'offline';
    state.connection.error = 'Live ပြီးသွားပါပြီ (stream ended)';
    broadcastState();
  });
  conn.on(EventType.disconnected, () => {
    if (state.connection.status === 'live') {
      state.connection.status = 'offline';
      state.connection.error = 'TikTok နဲ့ ချိတ်ဆက်မှု ပြတ်သွားပါတယ်';
      broadcastState();
    }
  });
  return conn;
}

async function connectTikTok(username) {
  const name = (username || '').replace(/^@/, '').trim();
  if (!name) throw new Error('TikTok username လိုအပ်ပါတယ်');
  if (tiktok) { try { await tiktok.disconnect(); } catch { /* ignore */ } tiktok = null; }
  state.connection = { status: 'connecting', username: name, roomId: null, viewerCount: 0, error: null };
  broadcastState();

  const provider = (process.env.TIKTOK_PROVIDER || 'piratetok').trim().toLowerCase();
  let conn;
  if (provider === 'piratetok') {
    conn = await buildPirateTokConnection(name);
  } else {
    conn = new TikTokLiveConnection(name, { enableExtendedGiftInfo: true });
    conn.on(WebcastEvent.CHAT, (d) => handleChat(d.user?.uniqueId, d.user?.nickname, d.user?.profilePicture || d.user?.profilePictureUrl, d.comment));
    conn.on(WebcastEvent.MEMBER, (d) => handleJoin(d.user?.uniqueId, d.user?.nickname, d.user?.profilePicture || d.user?.profilePictureUrl));
    conn.on(WebcastEvent.GIFT, (d) => handleGift(d.user?.uniqueId, d.user?.nickname, d.user?.profilePicture || d.user?.profilePictureUrl, { giftId: d.giftId, repeatCount: d.repeatCount, diamondCount: d.diamondCount, giftName: d.giftName, extendedGiftInfo: d.extendedGiftInfo }));
    conn.on(WebcastEvent.LIKE, (d) => handleLike(d.user?.uniqueId, d.user?.nickname, d.user?.profilePicture || d.user?.profilePictureUrl, d.likeCount));
    conn.on(WebcastEvent.FOLLOW, (d) => handleFollow(d.user?.uniqueId, d.user?.nickname, d.user?.profilePicture || d.user?.profilePictureUrl));
    conn.on(WebcastEvent.SHARE, (d) => handleShare(d.user?.uniqueId, d.user?.nickname, d.user?.profilePicture || d.user?.profilePictureUrl));
    conn.on(WebcastEvent.ROOM_USER, (d) => {
      state.connection.viewerCount = d.viewerCount ?? d.totalViewerCount ?? state.connection.viewerCount;
      broadcastState();
    });
    conn.on(WebcastEvent.STREAM_END, () => {
      state.connection.status = 'offline';
      state.connection.error = 'Live ပြီးသွားပါပြီ (stream ended)';
      broadcastState();
    });
    conn.on(WebcastEvent.DISCONNECTED, () => {
      if (state.connection.status === 'live') {
        state.connection.status = 'offline';
        state.connection.error = 'TikTok နဲ့ ချိတ်ဆက်မှု ပြတ်သွားပါတယ်';
        broadcastState();
      }
    });
  }

  try {
    const s = await conn.connect();
    tiktok = conn;
    state.connection.status = 'live';
    state.connection.roomId = (typeof s === 'string' ? s : s?.roomId) || null;
    state.connection.error = null;
    broadcastState();
    return { ok: true, roomId: state.connection.roomId };
  } catch (err) {
    tiktok = null;
    state.connection.status = 'offline';
    const msg = String(err?.message || err);
    state.connection.error = /offline/i.test(msg) || /not currently live/i.test(msg) || /UserOffline/i.test(err?.name || '')
      ? 'အဲဒီ account က အခု LIVE မလွှင့်နေပါဘူး — LIVE စလွှင့်ပြီးမှ Connect နှိပ်ပါ'
      : `Connect မအောင်မြင်ပါ: ${msg}`;
    broadcastState();
    return { ok: false, error: state.connection.error };
  }
}

async function disconnectTikTok() {
  if (tiktok) { try { await tiktok.disconnect(); } catch { /* ignore */ } tiktok = null; }
  state.connection.status = 'offline';
  state.connection.roomId = null;
  state.connection.error = null;
  broadcastState();
}

// ------------------------------------------------------------ simulated mode -
let simTimer = null;

// Stable pool of 15 recurring bot viewers (same uid every time, so the
// hall audience and player lists stay stable instead of churning).
function simBot() {
  const idx = Math.floor(Math.random() * BOT_NAMES.length);
  return { uid: `bot_${idx}`, nickname: BOT_NAMES[idx] };
}

function simTick() {
  if (!state.sim) return;
  const r = Math.random();
  const bot = simBot();
  // Welcome simulation: a random viewer joins the live every ~45s, so the
  // join toast + spoken greeting can be tested offline. handleJoin touches
  // no game state, so this never disturbs the exact-count sections.
  if (r < 0.03) { const jb = simBot(); handleJoin(jb.uid, jb.nickname); return; }
  if ((state.round.active || state.hype?.active) && state.game === 'tugofwar') {
    if (r < 0.45) handleChat(bot.uid, bot.nickname, null, Math.random() < 0.5 ? '1' : '2');
    else if (r < 0.75) handleChat(bot.uid, bot.nickname, null, ['အားပေးတယ်!', 'ဆွဲ! 💪', 'ငါတို့အသင်းနိုင်မှာ', 'ဖိုက်တင်း!'][Math.floor(Math.random() * 4)]);
    else if (r < 0.9) handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 5));
    else handleGift(bot.uid, bot.nickname, null, { giftId: 5655, repeatCount: 1, giftName: 'Rose 🌹' });
  } else if (state.round.active && state.game === 'quiz') {
    if (r < 0.7) handleChat(bot.uid, bot.nickname, null, ['A', 'B', 'C', 'D'][Math.floor(Math.random() * 4)]);
    else if (r < 0.85) handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
    else handleJoin(bot.uid, bot.nickname, null);
  } else if (state.round.active && state.game === 'penalty') {
    if (r < 0.6) handleChat(bot.uid, bot.nickname, null, ['L', 'C', 'R'][Math.floor(Math.random() * 3)]);
    else if (r < 0.8) handleChat(bot.uid, bot.nickname, null, ['ဂိုးးး!', 'ကန်မယ် ⚽', 'ငါ့အလှည့်'][Math.floor(Math.random() * 3)]);
    else if (r < 0.9) handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 4));
    else handleGift(bot.uid, bot.nickname, null, { giftId: 5655, repeatCount: 1, giftName: 'Rose 🌹' });
  } else if (state.round.active && state.game === 'race') {
    if (r < 0.6) handleChat(bot.uid, bot.nickname, null, String(1 + Math.floor(Math.random() * 5)));
    else if (r < 0.8) handleChat(bot.uid, bot.nickname, null, ['ဖိုက်တင်း!', 'အားပေးတယ်!', 'မြန်မြန်ပြေး! 🏃', 'ငါ့လူနိုင်မှာ'][Math.floor(Math.random() * 4)]);
    else if (r < 0.9) handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
    else handleGift(bot.uid, bot.nickname, null, { giftId: 5655, repeatCount: 1, giftName: 'Rose 🌹' });
  } else if (state.round.active && state.game === 'debate') {
    if (r < 0.6) handleChat(bot.uid, bot.nickname, null, Math.random() < 0.5 ? '1' : '2');
    else if (r < 0.8) handleChat(bot.uid, bot.nickname, null, ['ဘယ်သူနိုင်မယ်ထင်လဲ?', 'ငါ့လူနိုင်မှာ 💪', 'ဒီပွဲကြည့်ရတာ ကောင်းတယ်', 'မဲ ပေးကြပါ!'][Math.floor(Math.random() * 4)]);
    else if (r < 0.9) handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
    else handleGift(bot.uid, bot.nickname, null, { giftId: 5655, repeatCount: 1, giftName: 'Rose 🌹' });
  } else if (state.round.active && state.game === 'yama') {
    if (r < 0.35) handleChat(bot.uid, bot.nickname, null, Math.random() < 0.5 ? 'heaven' : 'hell');
    else if (r < 0.5) handleChat(bot.uid, bot.nickname, null, 'join');
    else if (r < 0.6) handleChat(bot.uid, bot.nickname, null, 'bribe');
    else if (r < 0.7) handleChat(bot.uid, bot.nickname, null, 'drag');
    else if (r < 0.85) handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
    else handleGift(bot.uid, bot.nickname, null, { giftId: 5655, repeatCount: 1, giftName: 'Rose 🌹' });
  } else if (state.game === 'yama') {
    // Round not started yet — bots queue up so Start has souls waiting.
    if (r < 0.6) handleChat(bot.uid, bot.nickname, null, 'join');
    else if (r < 0.8) handleChat(bot.uid, bot.nickname, null, ['မင်္ဂလာပါ 👋', 'စောင့်နေတယ်', 'စီရင်ခံရတော့မယ်'][Math.floor(Math.random() * 3)]);
    else handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
  } else if (state.game === 'squid') {
    if (state.round.active && state.squid.phase === 'playing') {
      if (r < 0.4) handleChat(bot.uid, bot.nickname, null, state.squid.mode === 'redlight' ? '1' : (Math.random() < 0.5 ? 'L' : 'R'));
      else if (r < 0.55) handleChat(bot.uid, bot.nickname, null, 'join');
      else if (r < 0.7) handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
      else if (r < 0.85) handleChat(bot.uid, bot.nickname, null, ['မီးနီ သတိထား!', 'ဖိုက်တင်း!'][Math.floor(Math.random() * 2)]);
      else handleGift(bot.uid, bot.nickname, null, { giftId: 5655, repeatCount: 1, giftName: 'Rose 🌹' });
    } else {
      // Round not started yet — bots join the field so Start has players.
      if (r < 0.6) handleChat(bot.uid, bot.nickname, null, 'join');
      else if (r < 0.8) handleChat(bot.uid, bot.nickname, null, ['မင်္ဂလာပါ 👋', 'စောင့်နေတယ်', 'Squid Game စတော့မလား?'][Math.floor(Math.random() * 3)]);
      else handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
    }
  } else if (state.game === 'chairs') {
    if (state.round.active && state.chairs.phase === 'sit') {
      // Music stopped — bots scramble for a chair.
      if (r < 0.7) handleChat(bot.uid, bot.nickname, null, Math.random() < 0.5 ? 'sit' : 'ထိုင်');
      else if (r < 0.85) handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
      else handleGift(bot.uid, bot.nickname, null, { giftId: 5655, repeatCount: 1, giftName: 'Rose 🌹' });
    } else if (state.round.active) {
      // Music playing — bots dance (chat) and like; gifts spotlight.
      if (r < 0.5) handleChat(bot.uid, bot.nickname, null, ['သီချင်းကောင်းတယ် 🎵', 'ထိုင်ခုံ လုရတော့မယ်!', 'ဖိုက်တင်း!'][Math.floor(Math.random() * 3)]);
      else if (r < 0.7) handleChat(bot.uid, bot.nickname, null, 'join');
      else if (r < 0.85) handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
      else handleGift(bot.uid, bot.nickname, null, { giftId: 5655, repeatCount: 1, giftName: 'Rose 🌹' });
    } else {
      // Round not started yet — bots join the room so Start has players.
      if (r < 0.6) handleChat(bot.uid, bot.nickname, null, 'join');
      else if (r < 0.8) handleChat(bot.uid, bot.nickname, null, ['မင်္ဂလာပါ 👋', 'စောင့်နေတယ်', 'ထိုင်ခုံလုပွဲ စတော့မလား?'][Math.floor(Math.random() * 3)]);
      else handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
    }
  } else if (state.game === 'slap') {
    if (state.round.active && state.slap.phase === 'fighting') {
      if (r < 0.5) handleChat(bot.uid, bot.nickname, null, Math.random() < 0.5 ? '1' : '2');
      else if (r < 0.65) handleChat(bot.uid, bot.nickname, null, 'ရိုက်');
      else if (r < 0.8) handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
      else if (r < 0.9) handleChat(bot.uid, bot.nickname, null, ['ပါးရိုက်ပွဲ! 👋', 'ဖိုက်တင်း!'][Math.floor(Math.random() * 2)]);
      else handleGift(bot.uid, bot.nickname, null, { giftId: 5655, repeatCount: 1, giftName: 'Rose 🌹' });
    } else {
      // No fight yet — bots join the arena so Start has a champion pair.
      if (r < 0.6) handleChat(bot.uid, bot.nickname, null, 'join');
      else if (r < 0.8) handleChat(bot.uid, bot.nickname, null, ['မင်္ဂလာပါ 👋', 'စောင့်နေတယ်', 'ပါးရိုက်ပွဲ စတော့မလား?'][Math.floor(Math.random() * 3)]);
      else handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
    }
  } else if (state.game === 'dance') {
    // The floor fills from chat; likes push the hype meter toward DROP.
    if (r < 0.5) handleChat(bot.uid, bot.nickname, null, ['ကဲမယ်! 🕺', 'DROP လာတော့မယ်!', 'သီချင်းကောင်းတယ် 🎵'][Math.floor(Math.random() * 3)]);
    else if (r < 0.7) handleChat(bot.uid, bot.nickname, null, 'join');
    else if (r < 0.85) handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
    else handleGift(bot.uid, bot.nickname, null, { giftId: 5655, repeatCount: 1, giftName: 'Rose 🌹' });
  } else if (state.game === 'marble') {
    if (state.round.active && state.marble.phase === 'racing') {
      if (r < 0.4) handleChat(bot.uid, bot.nickname, null, 'banana');
      else if (r < 0.6) handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
      else if (r < 0.8) handleChat(bot.uid, bot.nickname, null, ['မာဘယ်လေး သွားပြီ!', 'ဖိုက်တင်း!'][Math.floor(Math.random() * 2)]);
      else handleGift(bot.uid, bot.nickname, null, { giftId: 5655, repeatCount: 1, giftName: 'Rose 🌹' });
    } else {
      // Lobby — bots join the race so Start has marbles.
      if (r < 0.6) handleChat(bot.uid, bot.nickname, null, 'join');
      else if (r < 0.8) handleChat(bot.uid, bot.nickname, null, ['မင်္ဂလာပါ 👋', 'စောင့်နေတယ်', 'မာဘယ်ပြိုင်ပွဲ စတော့မလား?'][Math.floor(Math.random() * 3)]);
      else handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
    }
  } else if (state.game === 'evo') {
    // Bots spawn monsters and feed them XP (chat + likes + gifts).
    if (r < 0.5) handleChat(bot.uid, bot.nickname, null, ['မွန်းစတား ကြီးလာပြီ!', 'Evolve လုပ်မယ်!', 'ဖိုက်တင်း!'][Math.floor(Math.random() * 3)]);
    else if (r < 0.7) handleChat(bot.uid, bot.nickname, null, 'join');
    else if (r < 0.85) handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
    else handleGift(bot.uid, bot.nickname, null, { giftId: 5655, repeatCount: 1, giftName: 'Rose 🌹' });
  } else if (state.game === 'stick') {
    if (state.round.active && state.stick.phase === 'fighting') {
      if (r < 0.5) handleChat(bot.uid, bot.nickname, null, ['တုတ်ဒိုင်း! 🥊', 'ဖိုက်တင်း!'][Math.floor(Math.random() * 2)]);
      else if (r < 0.65) handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
      else if (r < 0.85) handleChat(bot.uid, bot.nickname, null, 'join');
      else handleGift(bot.uid, bot.nickname, null, { giftId: 5655, repeatCount: 1, giftName: 'Rose 🌹' });
    } else {
      // No bout yet — bots join the ladder so Start has a champion pair.
      if (r < 0.6) handleChat(bot.uid, bot.nickname, null, 'join');
      else if (r < 0.8) handleChat(bot.uid, bot.nickname, null, ['မင်္ဂလာပါ 👋', 'စောင့်နေတယ်', 'တုတ်ဒိုင်း စတော့မလား?'][Math.floor(Math.random() * 3)]);
      else handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
    }
  } else if (state.game === 'battle') {
    if (state.round.active && state.battle.phase === 'brawl') {
      if (r < 0.4) handleChat(bot.uid, bot.nickname, null, ['တိုက်ပွဲ! 💥', 'ဖိုက်တင်း!'][Math.floor(Math.random() * 2)]);
      else if (r < 0.6) handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
      else if (r < 0.8) handleChat(bot.uid, bot.nickname, null, Math.random() < 0.5 ? '1' : '2');
      else handleGift(bot.uid, bot.nickname, null, { giftId: 5655, repeatCount: 1, giftName: 'Rose 🌹' });
    } else {
      // No brawl yet — bots pick a side so Start has two teams.
      if (r < 0.6) handleChat(bot.uid, bot.nickname, null, Math.random() < 0.5 ? '1' : '2');
      else if (r < 0.8) handleChat(bot.uid, bot.nickname, null, ['မင်္ဂလာပါ 👋', 'စောင့်နေတယ်', 'တိုက်ပွဲ စတော့မလား?'][Math.floor(Math.random() * 3)]);
      else handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
    }
  } else if (state.game === 'horse') {
    if (state.round.active && (state.horse.phase === 'countdown' || state.horse.phase === 'racing')) {
      if (r < 0.5) handleChat(bot.uid, bot.nickname, null, String(1 + Math.floor(Math.random() * 5)));
      else if (r < 0.7) handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
      else if (r < 0.9) handleChat(bot.uid, bot.nickname, null, ['မြင်းပြိုင်ပွဲ! 🏇', 'ဖိုက်တင်း!'][Math.floor(Math.random() * 2)]);
      else handleGift(bot.uid, bot.nickname, null, { giftId: 5655, repeatCount: 1, giftName: 'Rose 🌹', diamondCount: 5 });
    } else {
      if (r < 0.6) handleChat(bot.uid, bot.nickname, null, String(1 + Math.floor(Math.random() * 5)));
      else if (r < 0.8) handleChat(bot.uid, bot.nickname, null, ['မင်္ဂလာပါ 👋', 'မြင်းပြိုင်ပွဲ စတော့မလား?'][Math.floor(Math.random() * 2)]);
      else handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
    }
  } else if (state.game === 'tower') {
    if (r < 0.5) handleChat(bot.uid, bot.nickname, null, Math.random() < 0.5 ? '1' : '2');
    else if (r < 0.7) handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
    else if (r < 0.9) handleChat(bot.uid, bot.nickname, null, ['မျှော်စင်တိုက်ပွဲ! 🗼', 'ဖိုက်တင်း!'][Math.floor(Math.random() * 2)]);
    else handleGift(bot.uid, bot.nickname, null, { giftId: 5655, repeatCount: 1, giftName: 'Rose 🌹', diamondCount: 1 });
  } else if (state.game === 'football') {
    if (r < 0.5) handleChat(bot.uid, bot.nickname, null, Math.random() < 0.5 ? '1' : '2');
    else if (r < 0.7) handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
    else if (r < 0.9) handleChat(bot.uid, bot.nickname, null, ['ဘောလုံးတွန်းပွဲ! ⚽', 'ဂိုးးး!'][Math.floor(Math.random() * 2)]);
    else handleGift(bot.uid, bot.nickname, null, { giftId: 5655, repeatCount: 1, giftName: 'Rose 🌹', diamondCount: 1 });
  } else if (state.game === 'snake') {
    if (state.round.active && state.snake.phase === 'playing') {
      if (r < 0.45) handleChat(bot.uid, bot.nickname, null, Math.random() < 0.7 ? 'apple' : 'bomb');
      else if (r < 0.65) handleChat(bot.uid, bot.nickname, null, ['မြွေ ကြီးလာပြီ! 🐍', 'ပန်းသီး ပေး!'][Math.floor(Math.random() * 2)]);
      else if (r < 0.85) handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
      else handleGift(bot.uid, bot.nickname, null, { giftId: 5655, repeatCount: 1, giftName: 'Rose 🌹', diamondCount: 1 });
    } else {
      if (r < 0.6) handleChat(bot.uid, bot.nickname, null, ['မင်္ဂလာပါ 👋', 'မြွေ စတော့မလား?'][Math.floor(Math.random() * 2)]);
      else handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
    }
  } else if (state.game === 'math') {
    if (state.round.active && state.math.phase === 'answering') {
      if (r < 0.6) handleChat(bot.uid, bot.nickname, null, ['A', 'B', 'C', 'D'][Math.floor(Math.random() * 4)]);
      else if (r < 0.85) handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
      else handleGift(bot.uid, bot.nickname, null, { giftId: 5655, repeatCount: 1, giftName: 'Rose 🌹', diamondCount: 1 });
    } else {
      if (r < 0.6) handleChat(bot.uid, bot.nickname, null, ['မင်္ဂလာပါ 👋', 'သင်္ချာပြိုင်ပွဲ စတော့မလား?'][Math.floor(Math.random() * 2)]);
      else handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
    }
  } else if (state.game === 'stairs') {
    if (state.round.active && state.stairs.phase === 'climbing') {
      if (r < 0.5) handleChat(bot.uid, bot.nickname, null, Math.random() < 0.8 ? 'up' : 'down');
      else if (r < 0.7) handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
      else if (r < 0.9) handleChat(bot.uid, bot.nickname, null, ['လှေကားတက်! 🪜', 'ဖိုက်တင်း!'][Math.floor(Math.random() * 2)]);
      else handleGift(bot.uid, bot.nickname, null, { giftId: 5655, repeatCount: 1, giftName: 'Rose 🌹', diamondCount: 1 });
    } else {
      if (r < 0.6) handleChat(bot.uid, bot.nickname, null, ['မင်္ဂလာပါ 👋', 'လှေကားတက် စတော့မလား?'][Math.floor(Math.random() * 2)]);
      else handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
    }
  } else if (state.game === 'tightrope') {
    if (state.round.active && state.tightrope.phase === 'walking') {
      if (r < 0.5) handleChat(bot.uid, bot.nickname, null, Math.random() < 0.5 ? 'left' : 'right');
      else if (r < 0.7) handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
      else if (r < 0.9) handleChat(bot.uid, bot.nickname, null, ['ကြိုးတန်းလမ်းလျှောက်! 🪢', 'သတိထား!'][Math.floor(Math.random() * 2)]);
      else handleGift(bot.uid, bot.nickname, null, { giftId: 5655, repeatCount: 1, giftName: 'Rose 🌹', diamondCount: 1 });
    } else {
      if (r < 0.6) handleChat(bot.uid, bot.nickname, null, ['မင်္ဂလာပါ 👋', 'ကြိုးတန်း စတော့မလား?'][Math.floor(Math.random() * 2)]);
      else handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
    }
  } else if (state.game === 'tank') {
    if (state.round.active && state.tank.phase === 'fighting') {
      if (r < 0.35) handleChat(bot.uid, bot.nickname, null, '1');
      else if (r < 0.55) handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
      else if (r < 0.75) handleChat(bot.uid, bot.nickname, null, ['တင့်ကားတိုက်ပွဲ! 🛡️', 'ပစ်! 💥'][Math.floor(Math.random() * 2)]);
      else handleGift(bot.uid, bot.nickname, null, { giftId: 5655, repeatCount: 1, giftName: 'Rose 🌹', diamondCount: 1 });
    } else {
      if (r < 0.6) handleChat(bot.uid, bot.nickname, null, 'join');
      else if (r < 0.8) handleChat(bot.uid, bot.nickname, null, ['မင်္ဂလာပါ 👋', 'တင့်ကား စတော့မလား?'][Math.floor(Math.random() * 2)]);
      else handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
    }
  } else if (state.game === 'boss') {
    if (state.round.active && state.boss.phase === 'fighting') {
      if (r < 0.4) handleChat(bot.uid, bot.nickname, null, 'တိုက်');
      else if (r < 0.6) handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
      else if (r < 0.8) handleChat(bot.uid, bot.nickname, null, ['ဘီလူးတိုက်ပွဲ! ⚔️', 'ဖျား! 🔥'][Math.floor(Math.random() * 2)]);
      else handleGift(bot.uid, bot.nickname, null, { giftId: 5655, repeatCount: 1, giftName: 'Rose 🌹', diamondCount: 1 });
    } else {
      if (r < 0.6) handleChat(bot.uid, bot.nickname, null, ['မင်္ဂလာပါ 👋', 'ဘီလူး လာတော့မယ်!'][Math.floor(Math.random() * 2)]);
      else handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
    }
  } else if (state.game === 'blob') {
    if (state.round.active && state.blob.phase === 'brawl') {
      if (r < 0.4) handleChat(bot.uid, bot.nickname, null, 'hit');
      else if (r < 0.6) handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
      else if (r < 0.8) handleChat(bot.uid, bot.nickname, null, ['ဘလော့ဗ်တိုက်ပွဲ! 🫧', 'ဖိုက်တင်း!'][Math.floor(Math.random() * 2)]);
      else handleGift(bot.uid, bot.nickname, null, { giftId: 5655, repeatCount: 1, giftName: 'Rose 🌹', diamondCount: 1 });
    } else {
      if (r < 0.6) handleChat(bot.uid, bot.nickname, null, 'join');
      else if (r < 0.8) handleChat(bot.uid, bot.nickname, null, ['မင်္ဂလာပါ 👋', 'ဘလော့ဗ် စတော့မလား?'][Math.floor(Math.random() * 2)]);
      else handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
    }
  } else if (state.game === 'pimple') {
    if (state.round.active && state.pimple.phase === 'popping') {
      if (r < 0.5) handleChat(bot.uid, bot.nickname, null, 'pop');
      else if (r < 0.7) handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
      else if (r < 0.9) handleChat(bot.uid, bot.nickname, null, ['ဝက်ခြံဖောက်ပွဲ! 🫧', 'ဖောက်!'][Math.floor(Math.random() * 2)]);
      else handleGift(bot.uid, bot.nickname, null, { giftId: 5655, repeatCount: 1, giftName: 'Rose 🌹', diamondCount: 1 });
    } else {
      if (r < 0.6) handleChat(bot.uid, bot.nickname, null, ['မင်္ဂလာပါ 👋', 'ဝက်ခြံဖောက်ပွဲ စတော့မလား?'][Math.floor(Math.random() * 2)]);
      else handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
    }
  } else if (state.game === 'flight') {
    if (state.round.active && state.flight.phase === 'boarding') {
      if (r < 0.55) handleChat(bot.uid, bot.nickname, null, 'me');
      else if (r < 0.75) handleChat(bot.uid, bot.nickname, null, ['မင်္ဂလာပါ 👋', 'လေယာဉ်စီးမယ်! ✈️', 'ဘာလီ သွားမယ်'][Math.floor(Math.random() * 3)]);
      else if (r < 0.9) handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
      else handleGift(bot.uid, bot.nickname, null, { giftId: 5655, repeatCount: 1, giftName: 'Rose 🌹', diamondCount: r > 0.97 ? 200 : r > 0.94 ? 50 : 1 });
    } else {
      if (r < 0.6) handleChat(bot.uid, bot.nickname, null, ['မင်္ဂလာပါ 👋', 'လေယာဉ် ထွက်တော့မလား?'][Math.floor(Math.random() * 2)]);
      else handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
    }
  } else if (state.scene === 'hall') {
    // Interactive temple — bots pray, draw fortunes, ring the bell.
    if (r < 0.35) handleChat(bot.uid, bot.nickname, null, ['ဆုတောင်း မိသားစု ကျန်းမာပါစေ 🙏', 'ဆုတောင်း အောင်မြင်ပါစေ', 'ဗေဒင်'][Math.floor(Math.random() * 3)]);
    else if (r < 0.55) handleChat(bot.uid, bot.nickname, null, ['သာဓု 🙏', 'မင်္ဂလာပါ 👋', 'တရားနာမယ်'][Math.floor(Math.random() * 3)]);
    else if (r < 0.75) handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
    else if (r < 0.9) handleFollow(bot.uid, bot.nickname, null);
    else handleGift(bot.uid, bot.nickname, null, { giftId: 5655, repeatCount: 1, giftName: 'Rose 🌹', diamondCount: 1 });
  } else if (state.scene === 'printer') {
    // Virtual printer — bots print notes and gift golden paper.
    if (r < 0.5) handleChat(bot.uid, bot.nickname, null, ['print ' + ['မင်္ဂလာပါ!', 'ချစ်တယ် ❤️', 'ဖိုက်တင်း!', 'မနက်ဖြန် တွေ့မယ်'][Math.floor(Math.random() * 4)]]);
    else if (r < 0.7) handleChat(bot.uid, bot.nickname, null, ['စာရွက် ထုတ်မယ် 🖨️', 'မင်္ဂလာပါ 👋'][Math.floor(Math.random() * 2)]);
    else if (r < 0.85) handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
    else handleGift(bot.uid, bot.nickname, null, { giftId: 5655, repeatCount: 1, giftName: 'Rose 🌹', diamondCount: 1 });
  } else if (state.scene === 'gamelist') {
    // Menu open — bots vote for the next game so the list never looks dead.
    if (r < 0.7) handleChat(bot.uid, bot.nickname, null, String(1 + Math.floor(Math.random() * 24)));
    else if (r < 0.9) handleChat(bot.uid, bot.nickname, null, ['ဘယ်ဂိမ်းဆော့မလဲ?', 'မဲ ပေးကြပါ!'][Math.floor(Math.random() * 2)]);
    else handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
  } else if (state.scene === 'festival') {
    // Festival market — bots wander in, buy snacks, and gift for coins.
    if (r < 0.5) handleChat(bot.uid, bot.nickname, null, String(1 + Math.floor(Math.random() * 6)));
    else if (r < 0.7) handleChat(bot.uid, bot.nickname, null, ['မုန့်စားမယ် 😋', 'ပွဲဈေးရောက်ပြီ!', 'မုန့်လုံးကြီး ဝယ်မယ် 👑'][Math.floor(Math.random() * 3)]);
    else if (r < 0.85) handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
    else handleGift(bot.uid, bot.nickname, null, { giftId: 5655, repeatCount: 1, giftName: 'Rose 🌹' });
  } else {
    // idle: ambient joins / chat so the overlay never looks dead
    if (r < 0.5) handleJoin(bot.uid, bot.nickname, null);
    else if (r < 0.8) handleChat(bot.uid, bot.nickname, null, ['မင်္ဂလာပါ 👋', 'စောင့်နေတယ်', 'Game စတော့မလား?', 'အားပေးနေတယ် ❤️'][Math.floor(Math.random() * 4)]);
    else handleLike(bot.uid, bot.nickname, null, 1 + Math.floor(Math.random() * 3));
  }
  // viewer count drifts in sim mode
  state.connection.viewerCount = Math.max(5, (state.connection.viewerCount || 42) + Math.floor(Math.random() * 11) - 5);
  broadcastState();
}

function setSim(on) {
  state.sim = !!on;
  if (state.sim) {
    if (!state.connection.viewerCount) state.connection.viewerCount = 42;
    if (!simTimer) simTimer = setInterval(simTick, 1400);
    if (state.connection.status === 'offline') state.connection.status = 'sim';
  } else {
    if (simTimer) { clearInterval(simTimer); simTimer = null; }
    if (state.connection.status === 'sim') {
      state.connection.status = 'offline';
      state.connection.viewerCount = 0;
    }
  }
  broadcastState();
}

// ------------------------------------------------------------ socket controls
io.on('connection', (socket) => {
  socket.emit('state', serializeState());

  // Overlay viewport report — the overlay page tells us the Link source's
  // real viewport size (custom resolution). Shown on the dashboard so a
  // wrong size is a fact, not a guess.
  socket.on('overlayViewport', (v = {}) => {
    const w = Math.round(Number(v.w) || 0), h = Math.round(Number(v.h) || 0);
    if (w > 0 && h > 0 && (!state.overlayViewport || state.overlayViewport.w !== w || state.overlayViewport.h !== h)) {
      state.overlayViewport = { w, h, at: Date.now() };
      broadcastState();
    }
  });

  // --- UNO player events (join page on the player's own phone) ---
  // Seats are looked up by socket id every time (never a stored index —
  // a lobby leave shifts indexes, and a stale index would play the
  // wrong player's hand).
  const unoSeat = () => {
    const room = state.uno.room;
    if (!room) return null;
    const index = room.players.findIndex((p) => p.socketId === socket.id);
    if (index < 0) return null;
    return { room, index };
  };

  socket.on('unoJoin', (msg = {}) => {
    const room = state.uno.room;
    const code = String(msg.room || '').trim().toUpperCase();
    if (!room || room.code !== code) {
      socket.emit('unoError', { error: 'အခန်း မတွေ့ပါ — code မှန်မမှန် စစ်ပါ' });
      return;
    }
    const name = String(msg.name || '').trim().slice(0, 16);
    if (!name) { socket.emit('unoError', { error: 'နာမည် ရိုက်ထည့်ပါ' }); return; }
    // Rejoin: same name, seat went quiet (phone reloaded) — take it back.
    const existing = room.players.findIndex((p) => p.name === name && !p.connected && !p.isBot);
    if (existing >= 0) {
      const p = room.players[existing];
      p.connected = true;
      p.socketId = socket.id;
      socket.emit('unoState', UNO.playerView(room, existing));
      emitUnoToRoom(room);
      broadcastState();
      return;
    }
    const res = UNO.addPlayer(room, name, false);
    if (!res.ok) { socket.emit('unoError', { error: res.error }); return; }
    const p = room.players[res.index];
    p.socketId = socket.id;
    p.connected = true;
    socket.emit('unoState', UNO.playerView(room, res.index));
    emitUnoToRoom(room);
    broadcastState();
  });

  socket.on('unoPlay', (msg = {}) => {
    const seat = unoSeat();
    if (!seat) { socket.emit('unoError', { error: 'အခန်း ထဲ မဝင်ရသေးပါ' }); return; }
    const res = UNO.playCard(seat.room, seat.index, msg.cardId, msg.color);
    if (!res.ok) { socket.emit('unoError', { error: res.error }); return; }
    afterUnoMove(seat.room, res);
  });

  socket.on('unoDraw', () => {
    const seat = unoSeat();
    if (!seat) { socket.emit('unoError', { error: 'အခန်း ထဲ မဝင်ရသေးပါ' }); return; }
    const res = UNO.drawOne(seat.room, seat.index);
    if (!res.ok) { socket.emit('unoError', { error: res.error }); return; }
    afterUnoMove(seat.room, res);
  });

  socket.on('unoPass', () => {
    const seat = unoSeat();
    if (!seat) { socket.emit('unoError', { error: 'အခန်း ထဲ မဝင်ရသေးပါ' }); return; }
    const res = UNO.passTurn(seat.room, seat.index);
    if (!res.ok) { socket.emit('unoError', { error: res.error }); return; }
    afterUnoMove(seat.room, res);
  });

  socket.on('unoLeave', () => {
    const seat = unoSeat();
    if (!seat) return;
    const { room, index } = seat;
    const p = room.players[index];
    if (!p) return;
    if (room.phase === 'lobby') {
      room.players.splice(index, 1);
    } else {
      p.connected = false;
      p.socketId = null;
    }
    emitUnoToRoom(room);
    broadcastState();
  });

  socket.on('disconnect', () => {
    const seat = unoSeat();
    if (!seat) return;
    const p = seat.room.players[seat.index];
    if (p && !p.isBot) {
      p.connected = false;
      p.socketId = null;
      emitUnoToRoom(seat.room);
      broadcastState();
    }
  });

  socket.on('control', async (msg = {}) => {
    try {
      switch (msg.action) {
        case 'connect': {
          const res = await connectTikTok(msg.username || state.connection.username);
          socket.emit('controlResult', { action: 'connect', ...res });
          break;
        }
        case 'disconnect': await disconnectTikTok(); break;
        case 'setGame': setGame(msg.game); break;
        case 'setTeams': {
          setTeams(msg.teams);
          socket.emit('controlResult', { action: 'setTeams', ok: true, teams: state.teams });
          break;
        }
        case 'setTowerTeams': {
          setTowerTeams(msg.names);
          socket.emit('controlResult', { action: 'setTowerTeams', ok: true, names: state.tower.names });
          break;
        }
        case 'startHype': startHype(); break;
        case 'setRaceType': setRaceType(msg.type); break;
        case 'setSquidMode': setSquidMode(msg.mode); break;
        case 'setDebate': {
          setDebate(msg.debate);
          socket.emit('controlResult', { action: 'setDebate', ok: true, debate: state.debate });
          break;
        }
        case 'setYama': {
          setYama(msg.yama);
          socket.emit('controlResult', { action: 'setYama', ok: true, yama: { judgeSecs: state.yama.judgeSecs } });
          break;
        }
        case 'judgeYama': {
          const v = msg.verdict === 'heaven' || msg.verdict === 'hell' ? msg.verdict : null;
          if (v) resolveYamaVerdict('host', v);
          socket.emit('controlResult', { action: 'judgeYama', ok: !!v, verdict: state.yama.verdict });
          break;
        }
        case 'testFollow': handleFollow(msg.uid || 'tester', msg.nickname || 'Tester', null); break;
        case 'testShare': handleShare(msg.uid || 'tester', msg.nickname || 'Tester', null); break;
        case 'createUnoRoom': createUnoRoom(socket); break;
        case 'addUnoBot': addUnoBot(socket); break;
        case 'startUno': startUno(socket); break;
        case 'endUno': endUno(); break;
        case 'setAnnouncer': {
          if (typeof msg.enabled === 'boolean') state.announcer.enabled = msg.enabled;
          break;
        }
        case 'setWelcomeGreet': {
          if (typeof msg.enabled === 'boolean') state.announcer.welcomeGreet = msg.enabled;
          break;
        }
        case 'setCommentReader': {
          if (typeof msg.enabled === 'boolean') state.announcer.commentReader = msg.enabled;
          break;
        }
        case 'setSfxEnabled': {
          if (typeof msg.enabled === 'boolean') state.announcer.sfxEnabled = msg.enabled;
          break;
        }
        case 'playSfx': {
          const sfx = String(msg.sfx || '').trim();
          if (sfx) broadcastFx({ type: 'sfx', sfx });
          break;
        }
        case 'setAnnouncerVoice': {
          if (msg.voiceId === 'nilar' || msg.voiceId === 'thiha') state.announcer.voiceId = msg.voiceId;
          break;
        }
        case 'announcerVoice': {
          // Overlay reports which voice path it actually uses (for the dashboard).
          if (['synthesis', 'edge-api', 'clips', 'none'].includes(msg.mode)) {
            state.announcer.voice = { mode: msg.mode, voice: typeof msg.voice === 'string' ? msg.voice : null };
          }
          break;
        }
        case 'testAnnouncer': {
          broadcastFx({ type: 'announceTest' });
          socket.emit('controlResult', { action: 'testAnnouncer', ok: true });
          break;
        }
        case 'setQuizCategory': setQuizCategory(msg.category); break;
        case 'setRatio': {
          if (msg.ratio === '9:16' || msg.ratio === '16:9') {
            state.ratio = msg.ratio;
            socket.emit('controlResult', { action: 'setRatio', ok: true, ratio: state.ratio });
            broadcastState();
          }
          break;
        }
        case 'setMusic': {
          if (typeof msg.enabled === 'boolean') state.music.enabled = msg.enabled;
          if (['chill', 'dance', 'lofi', 'custom'].includes(msg.loop)) state.music.loop = msg.loop;
          if (typeof msg.customUrl === 'string') state.music.customUrl = msg.customUrl.trim();
          if (typeof msg.volume === 'number') state.music.volume = Math.max(0, Math.min(100, Math.round(msg.volume)));
          if (msg.source === 'loop' || msg.source === 'playlist') state.music.source = msg.source;
          if (Array.isArray(msg.tracks)) state.music.tracks = msg.tracks.slice(0, 5).map((t) => String(t || '').trim()).concat(['', '', '', '', '']).slice(0, 5);
          if (typeof msg.playlistLoop === 'boolean') state.music.playlistLoop = msg.playlistLoop;
          break;
        }
        case 'setTempleAudio': {
          if (typeof msg.enabled === 'boolean') state.templeAudio.enabled = msg.enabled;
          if (typeof msg.url === 'string') state.templeAudio.url = msg.url.trim();
          if (typeof msg.filename === 'string') state.templeAudio.filename = msg.filename.trim();
          if (typeof msg.volume === 'number') state.templeAudio.volume = Math.max(0, Math.min(100, Math.round(msg.volume)));
          break;
        }
        case 'startRound': startRound(); break;
        case 'stopRound': stopRound(); break;
        case 'reset': resetScores(); break;
        case 'toggleSim': setSim(msg.on); break;
        case 'testChat': handleChat(msg.uid || 'tester', msg.nickname || 'Tester', null, msg.text || ''); break;
        case 'testLike': handleLike(msg.uid || 'tester', msg.nickname || 'Tester', null, msg.count || 1); break;
        case 'testGift': handleGift(msg.uid || 'tester', msg.nickname || 'Tester', null, { giftId: 5655, repeatCount: 1, giftName: msg.giftName || 'Rose 🌹', diamondCount: msg.diamondCount || 0 }); break;
        case 'testJoin': handleJoin(msg.uid || 'tester', msg.nickname || 'Tester'); break;
        case 'addQuestion': {
          const q = msg.question;
          if (q && q.q && Array.isArray(q.options) && q.options.length >= 2 && Number.isInteger(q.correct)) {
            CUSTOM_QUESTIONS.push({ q: q.q, options: q.options.slice(0, 4), correct: Math.min(q.correct, q.options.length - 1) });
            socket.emit('controlResult', { action: 'addQuestion', ok: true, total: allQuestions().length });
          } else {
            socket.emit('controlResult', { action: 'addQuestion', ok: false, error: 'မေးခွန်း / ရွေးစရာ / အဖြေမှန် မပြည့်စုံပါ' });
          }
          break;
        }
        default: socket.emit('controlResult', { action: msg.action, ok: false, error: 'unknown action' });
      }
    } catch (err) {
      socket.emit('controlResult', { action: msg.action, ok: false, error: String(err?.message || err) });
    }
    broadcastState();
  });
});

// 500ms tick: keep timers visible on the overlay/dashboard.
setInterval(broadcastState, 500);

// ------------------------------------------------------------------- boot ---
if (SIM_DEFAULT) setSim(true);

server.listen(PORT, HOST, () => {
  console.log(`🎮 TikTok Live Games server running: http://localhost:${PORT}`);
  console.log(`   Dashboard : http://localhost:${PORT}/`);
  console.log(`   Overlay   : http://localhost:${PORT}/overlay?game=tugofwar`);
  console.log(`   TikTok user: ${DEFAULT_USERNAME || '(not set — use the dashboard)'} | SIM mode: ${state.sim ? 'ON' : 'OFF'}`);
});
