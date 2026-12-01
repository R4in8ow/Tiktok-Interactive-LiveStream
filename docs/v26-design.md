# v26 Design — Boss Battle + Announcer always-on + Dashboard like Team Alpha

**Status:** APPROVED 19:34 Nov 30 (Rainbow tapped "⚔️ Boss Battle ထည့် (v26)" + "သူတို့ dashboard လိုလုပ်ပါ" + 4 announcer behaviours). Builds AFTER v25 ships (tank + welcome).

## Part 1 — Boss Battle (ဘီလူး တိုက်ပွဲ) — game #26, co-op

Reference: Team Alpha's အတူတိုက် game "ဘီလူး တိုက်ပွဲ" — ON AIR card: "Like = ဖျား, Gift = မီးလုံး / မီးကြီး — အထိအများဆုံး MVP". Mechanics only — **NO Alpha art/branding copied**; boss art generated in-house.

- **Game key:** `boss`; name `ဘီလူး တိုက်ပွဲ`, nameEn `Boss Battle`.
- **Category:** NEW `coop` (🤝 အတူတိုက်) — Alpha's co-op tab has exactly 2 games; ours starts with 1. GAMELIST_ORDER: boss appended last → **#26**. Gamelist grid 4 cols × 7 rows; 26 cards = last row 2 cards, bottom ends 1876 (same as 25).
- **Boss:** ဘီလူးမင်း (Myanmar guardian deity, Bagan). Level 1, HP **1000**. On kill: 5s celebration, next boss spawns **Lv+1, HP = 1000 + 500×(level−1)**. Round 180s; time-up with the boss alive = **boss wins** (MVP still announced).
- **Damage (all viewers attack ONE boss together):**
  - Like = **1 dmg** (2s throttle per viewer, per EVENT).
  - Comment `တိုက်` / `attack` / `ဖျား` = **5 dmg** (1.5s throttle).
  - Gift = **fireball by diamond tier**: <5 → 20, 5–49 → 50, 50–99 → 100, ≥100 → 200 + screen flash. Gift with no boss fight running → ignored (no banking).
  - Damage numbers float up on hits (floaters). Boss shakes/roars at 50% / 25% HP.
- **MVP:** top damager at boss kill AND at round end. Damage per viewer tracked (uid → total dmg); **top-5 damage leaderboard** on the overlay (like tank top5).
- **Boss art:** generate `public/assets/boss-biloo.jpg` (1152×2048, Myanmar guardian deity full-body in Bagan, NO text, NO other people) + view it. Overlay draws the boss large centre-stage with a big HP bar above (rr pill + fill width by hp%).
- **Announcer:** boss appears ("ဘီလူးမင်း ထွက်လာပြီ!"), 50%/25% HP roar, boss defeated + MVP name, boss wins.
- **Dashboard:** boss card (level / HP / damage top-5 / MVP) + urlBoss.
- **SIM:** bots like (40%), comment တိုက် (30%), gift (15%), chatter (15%) during the round.
- **Tests:** same pattern as v25 (statics + live: like dmg, တိုက် dmg, all 4 gift tiers, boss kill → Lv+1, MVP, time-up → boss wins, damage leaderboard). PIL proofs: boss fight + boss defeated/MVP + gamelist (26 cards).

## Part 2 — Announcer always-on (his 4 behaviours, 19:34)

All in `Announcer.onState` (state-driven, like the race leader lines) + fixed lines via `speak()` (synth — no new pre-rendered clips needed).

1. **"ကိုယ့်အားပေးမယ့်အသင်းကို comment မှာ မန့်ပါ!"** — during tug/debate **hype + lobby**, every **30s**, speak the prompt (comment which team you support). One throttle flag, resets per round.
2. **"ပွဲကို {Team} က ဦးဆောင်နေပါတယ်"** — during a team match, **on lead change** (15s throttle): tug (score leader), debate (vote leader). Race already has it (10s throttle) — keep.
3. **"နောက်ဆုံးအချိန် ရောက်နေပါပြီ!"** — once per round when **≤10s** remain, speak it. Per-round flag (reset on round start).
4. **"ဘယ်အသင်း အနိုင်ရသွားပြီ"** — **audit every game's win line**: verify each game's win speaks (tug, debate, race, quiz, penalty, horse, tower, football, snake, math, stairs, tightrope, tank, boss, …); add where missing. Boss MVP line is part of Part 1.

## Part 3 — Dashboard like Team Alpha's

What Alpha's dashboard has (from his screenshots 19:11–19:29) vs ours:

| Alpha | Ours now | v26 action |
|---|---|---|
| Live stats grid: Diamonds / Gift / Like / viewers / Follow / Comment / ဝင်လာသူ | Stats strip exists: Comment / Like / Gift / ဝင်လာသူ (dashboard.js 504–507). `stats.follows` tracked but NOT displayed; **no Diamonds total** | Add 💎 Diamonds (new `state.stats.diamonds`, accumulated in handleGift: `diamondCount × delta`) + Follow tile. Viewers already in the header — verify. |
| Studio Preview (9:16 live preview of the overlay) | None — only overlay URLs | Add a **Studio Preview** card: 9:16 iframe of `/overlay?preview=1`. Preview flag disables announcer + music inside the iframe (so it never double-plays with the real Studio overlay). |
| Game picker with category tabs + thumbnail cards | Game buttons + cards (no thumbnails, no tabs) | Keep existing cards; category tabs only if the mockup earns it — NOT a rebuild of the picker. |
| Sound board | Music card exists | Keep. |
| "အခု Live နေသူ" other-streamers list | — | **NOT built** — Alpha is a multi-user SaaS; ours is single-user self-hosted. There is no other streamer to list. |
| Free-minutes quota / Pro | — | **NOT built** — no quota in self-hosted. |

- **Process (his "အပေါစားဆန်တယ်" history):** design doc (this file) + **ONE polished mockup for his OK** before touching `public/index.html` / `public/dashboard.js`. Dark theme + lime/yellow accent (Alpha's look), fully Burmese UI, stats strip stays at top, preview card near top. No tab reorganisation (too invasive for the value).

## Order

v25 ships first (tank + welcome) → v26 build: boss (Part 1) → announcer (Part 2) → dashboard mockup → dashboard rebuild after his OK. If he wants the dashboard before the boss, he says so.
