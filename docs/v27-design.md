# v27 design — Flight Boarding (လေယာဉ်စီးခြင်း)

Game #27, 🎉 party+progression. Modelled on the @tnkh2480 "kithuw" live
studied Dec 4, 2026 (20:12–20:19 BKK): a fully automated, overlay-only,
no-camera flight-attendant live that ran 70+ min unflagged.

## Why this game

The model runs ONE game, ONE theme, ONE slow loop — a single flight fills
over several minutes, then a new destination starts. No PK/battle, no vote
bars, no timers, no leaderboard on the game itself. Interaction is
TikTok-native only (chat keyword + TikTok gifts, viewer's real avatar/name
personalised on screen). This game copies that shape into our engine:
non-competitive, low-stakes, repeat-viewer progression (passport stamps).

## Mechanics

- Join: comment `"me"` / `"စီး"` / `"join"` / `"ဝင်"`. Boards at once when
  a seat is free and the queue is empty; otherwise joins the queue. One
  queued viewer boards every 3s (`FLIGHT_BOARD_MS`).
- Capacity 50 (`FLIGHT_CAPACITY`). At 50 → FINAL CALL banner (8s,
  `FLIGHT_FINAL_CALL_MS`) → flight departs (`flightsDone` +1) → next
  destination starts after 5s (`FLIGHT_NEXT_MS`). Queue carries over to
  the next flight; passports persist.
- Destinations rotate through 17 (`FLIGHT_DESTINATIONS`): Bali, Rome,
  Bangkok, Chiang Mai, Mandalay, Singapore, Tokyo + 10 more. First flight
  of the session is always Bali, SL 921, gate A6 (the model's opening
  flight). Later flights: `SL` + random 3 digits, gate A1–A6.
- Seats: Economy rows 11–40 (`11A`…), Business rows 1–10 (`1A`…),
  LOUNGE has no seat number.
- Gift tiers: any gift boards the giver (Economy); ≥50 diamonds
  (`FLIGHT_GIFT_BUSINESS`) → Business; ≥200 (`FLIGHT_GIFT_LOUNGE`) →
  LOUNGE. A seated Economy viewer upgrades on a big gift (zone rank:
  economy < business < lounge). No downgrade, no banking.
- Boarding pass: every boarding issues one (avatar + name + seat +
  destination + red BOARDED stamp), shown on screen for 8s.
- Passport: one stamp per destination visited, per viewer
  (`PASSPORT n / 17` for the latest boarded viewer).
- No round timer — the flight fills, FINAL CALLs, departs and the next
  destination starts on its own.
- Announcer (Burmese, throttled, dashboard ON/OFF respected): round
  start, lobby prompt while the plane is still filling (<10 boarded,
  30s), boarded / upgraded (8s throttle), FINAL CALL, departure, new
  destination.
- SIM bots queue with `"me"` so the game self-populates offline.

## Overlay scene (1080×1920)

`public/assets/flight-bg.jpg` — airport check-in hall, flat cartoon:
blank dark departures board top, teal walls, wooden counter with the
waving attendant, red carpet, suitcases, clear cream floor at the bottom
for the queue. `public/assets/flight-attendant.png` — full-body mascot
(navy uniform, red scarf, cap with gold wings) on solid deep teal;
drawn as a circular head crop next to the speech bubble.
`drawFlight()` draws, on top of the art: departures board (destination,
flight no, gate), BOARDED x/50 progress bar with the plane moving along
it, zone chips (CAFÉ = queue, ECONOMY, BUSINESS, LOUNGE), attendant
speech bubble ("<name> Welcome aboard! 💖"), queue avatar heads walking
the red carpet (two rows, up to 16), boarding-pass popup, FINAL CALL /
departed banner, passport bar, bottom guide line.

## Wiring

- `server.js`: GAMES `flight` (party), `GAMELIST_ORDER` appends `flight`
  (vote #27, boss stays #26), `numMap` 27 / `၂၇`, state `flight`,
  `flightSeat` / `flightStamp` / `flightBoard` / `flightJoin` /
  `flightGift` / `flightTick` / `flightFinalCall` / `flightDepart` /
  `startFlightCycle`, sim-bot flight branch, reset clears flight.
- `public/overlay.js`: `drawFlight()`, GAMELIST_MENU card #27, PINNED,
  header name + status line, `1–27 မဲ ပေးပါ`, announcer flight lines +
  fx branches (`flightBoard` / `flightUpgrade` / `flightFinalCall` /
  `flightDepart` / `flightNew`).
- `public/dashboard.js` + `public/index.html`: flight card (mascot img,
  kv `flightPhase` / `flightDest` / `flightBoarded` / `flightQueue` /
  `flightFlights`), score-box inspector, overlay URL, game button.

## Tests

`npm test` — 735 checks, all passing (sim-test 560, dashboard-wiring
93, overlay-smoke 72, music-playlist 10). Flight coverage: 8 static
checks, 8 live checks (join via "me", 50 → FINAL CALL → depart → Rome,
gift upgrades Economy→Business and straight-to-LOUNGE, passport stamp,
vote "27" / "၂၇"), 6 overlay-smoke draws + fx + announcer lines.
Log: `test/v27-npm-full.log`.
