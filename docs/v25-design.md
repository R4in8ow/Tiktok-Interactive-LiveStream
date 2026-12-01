# v25 design — Tank Battle 🛡️ တင့်ကားတိုက်ပွဲ (Livecade rebuild)

Approved 2026-11-30 19:01 BKK by Rainbow ("Tank Battle ကို ငါတို့ဂိမ်းထဲ ထည့်ပါ").
Source: Livecade Tank Battle screenshot he sent 19:00 BKK
(`~/workspace/user/media_library/image/image-00cfbdfe.png`, viewed) — a
top-down green arena, small coloured tanks with HP bars, a top-left
leaderboard (Destroyer / Thunder / WarMachine with skull counts), a
"LOW HP DUEL" banner, and a bottom power-up bar: JOIN, HP SURGE, POWER
TANK, BLACK HOLE, AIR STRIKE, CRAZY TANK. Round 1, $4.99/mo, simulator +
music + overlay URL. Livecade is a paid SaaS — NO source to copy; the
mechanic is rebuilt in house style, same as the v22 Livecade games
("repos are docs-only, no source"). Do NOT copy Livecade branding,
watermark, or the exact arena art — our own arena, our own tanks.

Closest house template: Battle Arena (auto-brawl, 1.5s hit tick, gift
barrage, like-heal) + Blob Brawl (free-for-all, max 12, last standing
wins). Tank Battle is FFA, not teams — it goes in the luck category
(ကံ + ရှင်သန်မှု), not team.

## Game List 24 → 25 (category order, renumbered like v22/v24)

- duel ⚔️: 1 slap, 2 stick
- team 👥: 3 tugofwar, 4 battle, 5 debate, 6 tower, 7 football
- race 🏁: 8 race, 9 marble, 10 penalty, 11 horse, 12 stairs
- luck 🎲: 13 chairs, 14 squid, 15 yama, 16 snake, 17 tightrope, **18 tank**
- mind 🧠: 19 quiz, 20 uno, 21 math (was 18–20)
- party 🎉: 22 dance, 23 evo, 24 blob, 25 pimple (was 21–24)

GAMELIST_MENU + vote numbers change for everything after 17. Vote mapping
is by game key, so only display numbers + menu order move. Wiring-test
stub buttons must match the new menu order. Dashboard game card for tank
sits in the luck row.

## The game — tank 🛡️ တင့်ကားတိုက်ပွဲ (luck / survival)

Free-for-all tank battle on a top-down arena. Every viewer who joins gets
their own tank; tanks drive and fire on their own, viewers steer the fight
with chat / likes / gifts. Last tank standing wins.

- Join: comment `join` / `ဝင်` — max 12 tanks. Each tank 100 HP, colour
  by uid hash (red / blue / yellow / green / purple / pink, like the
  Livecade screenshot), name + HP bar drawn above the tank.
- Auto-battle: every 1.5s tick each alive tank moves a short random step
  (stays inside the arena bounds, no overlap correction beyond a small
  separation push) and fires at a random other alive tank: 5–12 dmg.
  A hit draws a short tracer + a small explosion puff; a kill draws a
  "KO!" floater over the wreck for 2s and +1 kill for the shooter.
- Viewer fire: comment `1` / `ပစ်` / `fire` — your tank fires NOW at a
  random enemy (1.5s/viewer throttle, +2 dmg over the auto shot).
  Burmese ၁ counts too.
- Like: +1 HP heal to your tank (throttle 2s/viewer, like Battle Arena's
  battleLastLike). Dead tanks cannot be healed back.
- Gift power-ups (Livecade bottom bar, mapped to diamond tiers):
  - <5 coins — HP SURGE: your tank +20 HP (cap 100).
  - 5–49 — POWER TANK: your next 3 shots +5 dmg each.
  - 50–99 — BLACK HOLE: all enemy tanks pulled 80px toward the centre
    + 10 dmg each.
  - ≥100 — AIR STRIKE: 30 dmg to a random enemy tank + a strike marker
    on the arena for 1s. (Livecade's CRAZY TANK = the ≥100 tier's
    alternate name on the overlay legend only — one tier, not two.)
  A gift from a viewer with no tank still counts: it applies to the
  tank they most recently had, or is banked to their next join.
- LOW HP DUEL: when exactly 2 tanks remain, show the "LOW HP DUEL"
  banner (Livecade screenshot) and the tick shortens to 1.0s for the
  finale.
- Round: 120s max. Last tank standing wins immediately; time-up →
  most HP wins (tie → draw). Phases: idle → fighting → finished (8s
  winner celebration: winner tank gold-ringed + fireworks) → cooldown
  5s → auto waiting. Winner's top-3 killers shown on the overlay.
- Leaderboard: top-left, top 5 by kills (rank, name, skull count) —
  same position as the Livecade screenshot.
- Engagement badges (v20) apply: tank names carry 💬 ❤️ 🔁 🎁 counts.

Constants: TANK_PLAYERS_MAX=12, TANK_HP=100, TANK_TICK_MS=1500,
TANK_DUEL_TICK_MS=1000, TANK_ROUND_MS=120000, TANK_SHOT_DMG_MIN=5,
TANK_SHOT_DMG_MAX=12, TANK_FIRE_THROTTLE_MS=1500,
TANK_LIKE_HEAL=1, TANK_LIKE_THROTTLE_MS=2000, TANK_GIFT_HEAL=20,
TANK_POWER_SHOTS=3, TANK_POWER_BONUS=5, TANK_BLACKHOLE_DMG=10,
TANK_AIRSTRIKE_DMG=30.
Bg tank-bg.jpg (1152×2048, TO GENERATE + view): top-down green arena
with white pitch-style lines and a border wall, centre circle, empty
middle for the tanks — no painted tanks, no text, no watermark.
Tank drawing: rounded body ~46×34 + barrel pointing at its current
target + coloured outline ring; name (fitText) + HP bar above.

## Implementation order
1. server.js: GAMES map + constants + state + serialize + reset +
   setGame + functions + handleChat/Like/Gift branches + simTick
   branches + clearTimers.
2. overlay.js: drawTank + PINNED + frame dispatch + drawGameList 25 +
   fx visuals (tracer, explosion, KO floater, air-strike marker,
   LOW HP DUEL banner) + announcer lines.
3. dashboard.js + index.html: tank game card + scoreBox branch.
4. Tests: sim-test live section for tank, wiring (new button order),
   smoke (draw run), statics (bg check + gamelist count 25).
5. PIL proofs, view, fix. Ship like v21–v24 (server restart, zip,
   Drive update in place, MEMORY.md, deliver). His laptop still runs
   an older zip — he must re-download to get v25.

## Out of scope
- No teams mode (Livecade Tank Battle is FFA; team tanks would be a
  separate variant if he asks).
- No paid Livecade subscription — this rebuild replaces it.
- No change to the overlay-size / Studio box issue — separate thread.

## Welcome toast + spoken welcome (APPROVED 19:21 Nov 30 — option 2)

He tapped "Toast + အသံနဲ့ပါ ကြိုဆိုပါ" on the Team Alpha comparison: Alpha
greets every joiner by username the moment they join the live. Our server
ALREADY receives the join (handleJoin: stats.joins++, chat line, fx
{type:'join'}); only the visual banner + the spoken greeting were missing
(the announcer spoke joins ONLY in tug-of-war).

Design (fold into v25 before ship):
- **Server:** no new state. New control `testJoin` (deterministic test
  path, next to testChat/testLike/testGift). SIM: simTick gets a small
  join branch at the top — `r < 0.03` → random bot handleJoin + return
  (a join every ~45s; handleJoin touches nothing the exact-count
  sections assert: no game state, no audience-size assertion).
- **Overlay toast:** `let welcomeToast = null` ({nickname, t0}, next to
  tankTracers). Socket fx handler: `fx.type === 'join'` sets it (latest
  join wins, timer resets). `drawWelcomeToast()` runs LAST in frame()
  (after drawFloaters/drawParticles, on top of everything): gold pill
  rr(140,250,800,64,32) #facc15 over the status-pill zone + dark text
  `👋 {trunc(nickname,12)} Live ထဲ ဝင်လာပါပြီ!` via fitText maxW 720.
  Lifetime WELCOME_TOAST_MS = 5000; expired → null (draws nothing).
  Sitting on the status-pill zone is deliberate: that zone is reserved
  in every scene, so the toast never covers game content; it only
  covers the status line for 5s.
- **Announcer (spoken):** remove the `&& fx.game === 'tugofwar'` gate on
  the join branch in Announcer.onFx — speak `{nickname} ဝင်လာပါပြီ!`
  in every scene, same 15s throttle (lastJoinAt). Also add the four
  missing scenes to the onFx allowlist — 'gamelist', 'bar', 'club',
  'protest' — so joins speak while the menu or a scene is showing.
  (The allowlist widening only affects where the announcer MAY speak;
  every fx-type branch still gates what it says.)
- **Tests:** sim-test statics (testJoin control, simTick join branch,
  overlay welcomeToast/drawWelcomeToast/join fx wiring, announcer join
  without the tugofwar gate); sim-test LIVE welcome section (testJoin
  → fx 'join' seen + stats.joins +1); smoke test (driver exports
  drawWelcomeToast + setWelcome/getWelcome + emitFx via the socket
  stub handlers: join fx → toast set with the nickname; expired toast
  draws nothing).
- **PIL proof:** proof-welcome.jpg — gold toast pill over the status
  zone on a live scene (tank bg), viewed before ship.

## Test fixes folded into v25 (no server change)
- **tg3 POWER TANK race (first full run, 19:22):** the waitFor polled
  for `powerShots === 3`, but the auto-fire tick consumes one per shot
  (tankShoot eats a powerShot on every shot, auto or command) — a tick
  landing before the 250ms poll made the value 2 forever. Fix: watch
  every state with a powerWatcher (hpWatcher pattern) and assert the
  watcher SAW 3. Server code proven correct by a standalone repro
  (all 4 gift tiers, SIM off).
- **snake topFeeder flake (re-run 2, 19:29):** the check waited for
  `score >= 1`, but the round starts with one SYSTEM apple (byUid
  null) that sets no topFeeder — which apple the snake eats first is
  chance. Fix: wait for `topFeeder !== null` (a viewer apple eaten).

