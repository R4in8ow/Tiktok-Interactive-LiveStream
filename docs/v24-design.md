# v24 design — Horse Racing + all 8 rebuildable itch.io games

Approved 2026-11-30 16:27 by Rainbow ("🏇 မြင်းပြိုင်ပွဲ + itch.io ဂိမ်းတွေပါ အကုန်ထည့်ပါ").
Sources: vamnguyen/tiktok-live-games (Horse Racing only — 83 stars; connection
code uses tiktok-live-connector 1.1.9 / Euler signing, NOT used; only the game
rebuilt in house style) + itch.io free/tag-tiktok catalogue (most entries are
standalone PC/Unity games — NOT droppable; 8 mechanics rebuilt in 2D canvas).

## Game List 15 → 24 (category order, renumbered like v22)

- duel ⚔️: 1 slap, 2 stick
- team 👥: 3 tugofwar, 4 battle, 5 debate, 6 tower, 7 football
- race 🏁: 8 race, 9 marble, 10 penalty, 11 horse, 12 stairs
- luck 🎲: 13 chairs, 14 squid, 15 yama, 16 snake, 17 tightrope
- mind 🧠: 18 quiz, 19 uno, 20 math
- party 🎉: 21 dance, 22 evo, 23 blob, 24 pimple

GAMELIST_MENU + vote numbers change for everything after 5. Vote mapping is by
game key, so only display numbers + menu order move. Wiring-test stub buttons
must match the new menu order.

## The 9 games

### 1. horse 🏇 မြင်းပြိုင်ပွဲ (race)
5 lanes — Myanmar 🇲🇲, Thailand 🇹🇭, Vietnam 🇻🇳, Indonesia 🇮🇩, China 🇨🇳.
Comment 1–5 (Burmese ၁–၅ too) backs a horse. Gift pushes YOUR backed horse:
dist = 5 + 3×√diamonds (repo formula, track 0–100). Like +0.5 to backed horse.
Phases: waiting → countdown 10s → racing (max 120s) → finished 8s → cooldown
5s → auto waiting. First to 100 wins. Top 3 backers on the winner overlay.
Constants: HORSE_LANES=5, HORSE_COUNTDOWN_MS=10000, HORSE_ROUND_MS=120000,
HORSE_WIN_POS=100, HORSE_LIKE_PUSH=0.5.
Bg horse-bg.jpg (1152×2048, viewed): 5-lane dirt track, finish line ~y 900,
start ~y 1780. Horse y = 1780 − pos×8.8; lane x = 540 + (lane−2)×(210 − pos×0.9)
(perspective narrowing toward the finish).

### 2. tower 🗼 မျှော်စင်တိုက်ပွဲ (team)
Two towers (left A, right B; dashboard-editable names, default Boys vs Girls).
Comment 1/2 picks a side; like +1 power, gift +5 power to your side. Front line
pos 0–100 (starts 50); reach 0 → A wins (B's tower falls), 100 → B wins.
Round 120s; time-up → further side wins.
Constants: TOWER_ROUND_MS=120000, TOWER_LIKE_PUSH=1, TOWER_GIFT_PUSH=5.
Bg tower-bg.jpg (viewed): left tower x ~0–350, right tower x ~830–1080,
battlefield middle. Front-line marker x = 170 + pos×7.4; tower HP bars.

### 3. football ⚽ ဘောလုံးတွန်းပွဲ (team)
Ball pos 0–100 (50 centre). Comment 1 pushes up (toward the far goal),
2 pushes down (toward the near goal); like ±1, gift ±5 in your side's
direction. Goal at top (100) = team 1 scores; goal at bottom (0) = team 2
scores. Ball resets to centre after a goal (2s celebration). First to 3 goals
wins; 120s time-up → most goals wins (tie → draw).
Constants: FOOTBALL_PUSH_CHAT=2, FOOTBALL_LIKE_PUSH=1, FOOTBALL_GIFT_PUSH=5,
FOOTBALL_GOALS_TO_WIN=3, FOOTBALL_ROUND_MS=120000.
Bg football-bg.jpg (viewed): near goal bottom y ~1850, far goal top y ~1050.
Ball y = 1850 − pos×8, x = 540 + sway.

### 4. snake 🐍 မြွေ (luck)
8×15 grid on snake-bg.jpg (viewed: 8 cols, grid cells ~125×128, origin (40,40)).
Snake auto-moves (tick 500ms, random turns, avoids walls/self). Chat 🍎/apple/
ပန်းသီး drops an apple at a random free cell (1.5s/viewer throttle); chat
💣/bomb/ဗုံး drops a bomb (3s/viewer, max 3 bombs). Apple eaten → +1 length,
+1 score, credit the viewer who dropped it. Bomb hit → −2 length. Length 0 →
snake dies, round ends. Round 120s; most apples eaten wins (top feeder).
Constants: SNAKE_COLS=8, SNAKE_ROWS=15, SNAKE_TICK_MS=500,
SNAKE_ROUND_MS=120000, SNAKE_BOMB_MAX=3.

### 5. math 🧮 သင်္ချာပြိုင်ပွဲ (mind)
10 questions/round: a+b / a−b / a×b / a÷b (integer results). 4 options A/B/C/D
on the chalkboard; comment the letter. One answer per viewer per question
(answered set). 15s/question, then next. Most correct wins.
Constants: MATH_QUESTIONS=10, MATH_Q_MS=15000.
Bg math-bg.jpg (viewed): blank board y ~100–1450, desk bottom. Question ~y 500,
options 2×2 grid y ~800–1200.

### 6. stairs 🪜 လှေကားတက် ၁၀၀၀ (race)
One shared climber. Chat ⬆️/up/တက် = +1 step, ⬇️/down/ဆင်း = −1 step
(1s/viewer throttle); like +1, gift +5 steps. Height 0–1000; reach 1000
before 180s → celebration (top helper crowned); time-up → height shown.
Top helper = most ups.
Constants: STAIRS_GOAL=1000, STAIRS_ROUND_MS=180000, STAIRS_THROTTLE_MS=1000.
Bg stairs-bg.jpg (viewed): spiral tower centre. Climber y = 1780 − height×1.5,
x = 540 + sin(height/100)×120.

### 7. tightrope 🪢 ကြိုးတန်းလမ်းလျှောက် (luck)
Stickman walks left→right (progress 0–100, auto +0.5/s). Balance −50..+50
(starts 0); wind drifts ±8 every 2s; chat ဘယ်/left = −5, ညာ/right = +5
(1s throttle); like steadies toward 0 by 2; gift steadies by 10.
|balance| ≥ 50 → falls, round ends (distance = progress). Progress 100 →
crossed, wins. Round max 120s. Score = progress; top stabilizer = most
steadying inputs.
Constants: TIGHTROPE_ROUND_MS=120000, TIGHTROPE_WIND_MS=2000, TIGHTROPE_FALL=50.
Bg tightrope-bg.jpg (viewed): rope (150,~350) sagging to (540,~620) to
(930,~350). Walker x = 150 + progress×7.8; rope y = 350 + 270×(1 − ((x−540)/390)²);
tilt = balance×0.02 rad.

### 8. blob 🫧 ဘလော့ဗ်တိုက်ပွဲ (party)
Every chatter = a blob (max 12). Blobs drift (random walk, 1s tick). Comment
💥/hit/ထု = your blob lunges at the nearest blob (1.5s throttle, 5 dmg);
like = +2 size (max +10); gift = spinning saw attack (10 dmg to all blobs
within 150px + you grow). HP 50 each; 0 HP → pops out. Last standing wins;
120s time-up → most HP wins.
Constants: BLOB_MAX=12, BLOB_HP=50, BLOB_HIT_DMG=5, BLOB_GIFT_DMG=10,
BLOB_ROUND_MS=120000.
Bg blob-bg.jpg (viewed): glossy teal/purple arena pit, oval x ~40–1040,
y ~100–1900. Player blobs distinguished by name + HP bar + saw blade.

### 9. pimple 🫧 ဝက်ခြံဖောက်ပွဲ (party)
Gift → +1 pimple (cap 24, random spot). Comment pop/ဖောက် pops a random
pimple (+1 pop for you, 1s throttle); like = jiggle (no score). Most pops at
120s wins.
Constants: PIMPLE_MAX=24, PIMPLE_ROUND_MS=120000, PIMPLE_THROTTLE_MS=1000.
Bg pimple-bg.jpg — TO GENERATE (macro skin texture, no face, no features).

## Backgrounds (all 1152×2048, viewed except pimple)
horse-bg.jpg 702,468 B · tower-bg.jpg 574,628 B · football-bg.jpg 490,304 B ·
snake-bg.jpg 733,920 B · math-bg.jpg 429,904 B · stairs-bg.jpg 638,703 B ·
tightrope-bg.jpg 428,826 B · blob-bg.jpg 485,468 B · pimple-bg.jpg PENDING.

## Implementation order
1. server.js: GAMES map + constants + state + serialize + reset + setGame +
   functions + handleChat/Like/Gift branches + simTick branches + clearTimers.
2. overlay.js: 9 draw functions + PINNED + frame dispatch + drawGameList 24 +
   fx visuals + announcer lines.
3. dashboard.js + index.html: 9 game cards + scoreBox branches.
4. Tests: sim-test live sections per game, wiring (new button order), smoke
   (9 draw runs), statics (bg checks + gamelist count 24).
5. PIL proofs per game, view, fix. Ship like v21/v22 (server restart, zip,
   Drive update in place, MEMORY.md, deliver).
