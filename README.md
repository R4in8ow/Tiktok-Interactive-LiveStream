<div align="center">

<img src="https://readme-typing-svg.demolab.com?font=Inter&weight=800&size=32&duration=3000&pause=1000&color=D9F900&center=true&vCenter=true&width=720&lines=TikTok+Interactive+LiveStream+Studio;26%2B+Real-Time+Comment-to-Play+Games;Burmese+Voice+Over+%E2%80%A2+Soundboard+%E2%80%A2+9%3A16+%2F+16%3A9;Created+By+R4in8ow" alt="TikTok Interactive LiveStream" />

<h3>⚡ Turn Your TikTok LIVE Chat, Likes & Gifts into Real-Time Interactive Games & Hangout Scenes</h3>

[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20.0-339933?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org/)
[![Socket.IO](https://img.shields.io/badge/Socket.IO-4.8-010101?style=for-the-badge&logo=socket.io&logoColor=white)](https://socket.io/)
[![Games](https://img.shields.io/badge/Interactive%20Games-26%2B-D9F900?style=for-the-badge&labelColor=12151C)](https://github.com/)
[![Aspect Ratio](https://img.shields.io/badge/Studio%20Ratio-9%3A16%20%7C%2016%3A9-3B82F6?style=for-the-badge)](https://github.com/)
[![License: MIT](https://img.shields.io/badge/License-MIT-10B981?style=for-the-badge)](LICENSE)
[![Creator](https://img.shields.io/badge/Created%20By-R4in8ow-F59E0B?style=for-the-badge)](https://github.com/R4in8ow)

</div>

---

## ✨ Key Highlights

- **🎛️ Pro 3-Column Broadcast Studio Dashboard** — Dark obsidian control room inspired by modern live-production studios: live `9:16` / `16:9` aspect ratio switcher, visual game catalog with search & category filters, contextual game inspector, and live activity feed.
- **📱 9:16 Portrait & 🖥️ 16:9 Landscape Support** — One-click ratio switching from the Host Dashboard (`1080×1920` for TikTok Mobile LIVE / `1920×1080` for OBS Desktop) with dynamic Studio Preview resizing.
- **🎙️ Real-Time Voice Over & Auto-Greeting** — Greets every viewer who joins with **`"မင်္ဂလာပါ [username]! ကြိုဆိုပါတယ်"`**, announces Gifts, Follows, Shares, Winners, and optional Comment Reader via a smooth non-overlapping TTS queue (`/api/tts` + Edge `my-MM` voices).
- **🔊 In-Game Music, Crowd Cheer & 15-Pad Soundboard** — Built-in WebAudio SFX synthesizer (`crowdCheer`, `airhorn`, `clap`, `laugh`, `gong`, `whistle`, `gallop`, `win`, etc.), per-game ambient hype, and custom MP3/Playlist BGM.
- **🙏 Temple Dhamma Scene (`တရားပွဲ`)** — Viewers walk up the red carpet in traditional Myanmar attire and sit on cushions facing the golden pagoda, with **streaming MP3 Dhamma Sermon Loop** upload support.
- **🤖 Built-in Offline Simulation Mode (`Sim Mode`)** — Test all 26+ games, gifts, joins, and overlays offline with simulated viewers before going live.

---

## 🖼️ Studio & In-Game Screenshots

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/screenshots/studio-dashboard.jpg" alt="Pro Studio Dashboard" width="100%" /><br/>
      <b>🎛️ 3-Column Broadcast Studio Dashboard & Protest Scene</b>
    </td>
    <td align="center" width="50%">
      <img src="docs/screenshots/temple-scene.jpg" alt="Temple Dhamma Scene" width="100%" /><br/>
      <b>🙏 Temple Dhamma Hall (Myanmar Attire + Dhamma Loop)</b>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="docs/screenshots/horse-race.jpg" alt="Horse Racing" width="100%" /><br/>
      <b>🏇 3D Perspective Horse Racing + Live SIM Feed</b>
    </td>
    <td align="center" width="50%">
      <img src="public/assets/protest-bg.jpg" alt="Screen-Printed Banner" width="100%" /><br/>
      <b>✊ Screen-Printed Fabric Banner & Peace March</b>
    </td>
  </tr>
</table>

<details>
<summary>🎨 <b>More Game Artwork Previews (Click to expand)</b></summary>
<br/>
<table>
  <tr>
    <td align="center"><img src="public/assets/squid-bg.jpg" width="180"/><br/><b>🦑 Squid Game</b></td>
    <td align="center"><img src="public/assets/boss-biloo.jpg" width="180"/><br/><b>😈 Boss Battle</b></td>
    <td align="center"><img src="public/assets/yama-stage-bg.jpg" width="180"/><br/><b>⚖️ Yama Judgement</b></td>
    <td align="center"><img src="public/assets/tank-bg.jpg" width="180"/><br/><b>🛡️ Tank Battle</b></td>
  </tr>
</table>
</details>

---

## 🏗️ System Architecture

```mermaid
flowchart LR
    TT["📱 TikTok LIVE<br/>(Chat, Likes, Gifts, Joins)"] -->|WebCast Feed| SRV["⚡ Node.js Server<br/>localhost:3100"]
    HOST["🎛️ Host Dashboard<br/>http://localhost:3100/"] <-->|Socket.IO| SRV
    SRV -->|HTTPS Tunnel| CF["☁️ Cloudflared Tunnel<br/>https://*.trycloudflare.com"]
    CF -->|Browser Source /overlay| TLS["🎬 TikTok LIVE Studio / OBS<br/>1080×1920 (9:16) or 1920×1080 (16:9)"]
```

---

## 📋 Requirements

| Requirement | Version / Notes |
|---|---|
| **Node.js** | `v20.0.0` or higher ([Download](https://nodejs.org/)) |
| **npm** | Included with Node.js |
| **TikTok LIVE Studio** or **OBS Studio** | For displaying the `/overlay` Browser Source |
| **Cloudflare Tunnel (`cloudflared`)** | Required for `https://` URL (TikTok LIVE Studio rejects `http://localhost`) |
| **TikTok Account** | Username only (`@username`) — **no login or password required** |

---

## 🚀 Quick Start (Local Installation)

```bash
# 1. Clone the repository
git clone https://github.com/R4in8ow/Tiktok-Interactive-LiveStream.git
cd Tiktok-Interactive-LiveStream

# 2. Install dependencies
npm install

# 3. Start the server (runs on http://localhost:3100)
npm start
```

Open **`http://localhost:3100/`** in your browser to access the **Host Control Dashboard**.

---

## ☁️ HTTPS Setup with Cloudflare Tunnel (For TikTok LIVE Studio)

> [!IMPORTANT]
> **TikTok LIVE Studio** requires an **`https://`** URL for Link/Browser Sources and will reject plain `http://localhost:3100`. Use **Cloudflare Quick Tunnel** (`cloudflared`) to get a free, instant `https://` link with zero account setup!

### Step 1 — Install `cloudflared` (Windows PowerShell)

```powershell
winget install Cloudflare.cloudflared
```

### Step 2 — Refresh your PowerShell `PATH`

```powershell
$env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User")
```

### Step 3 — Start the HTTPS Tunnel (Keep `npm start` running in another terminal!)

```powershell
cloudflared tunnel --url http://localhost:3100
```

You will see a public HTTPS URL printed in the terminal, for example:
```text
https://your-random-name.trycloudflare.com
```

### Step 4 — Add Overlay to TikTok LIVE Studio

1. Open **TikTok LIVE Studio** → **Add Source** → **Link** (Browser Source).
2. Paste your Cloudflare tunnel overlay URL:
   ```text
   https://your-random-name.trycloudflare.com/overlay
   ```
   *(Or open `https://your-random-name.trycloudflare.com/` in your browser and click the **🔗 Overlay Link** button in the top-right corner of the Host Dashboard!)*
3. Set **Custom Resolution**:
   - **Portrait (`9:16`)**: `1080 × 1920` *(Default — matches the 9:16 button on Dashboard)*
   - **Landscape (`16:9`)**: `1920 × 1080` *(Matches the 16:9 button on Dashboard)*
4. **Audio**: Ensure **Control audio via LIVE Studio** / Browser audio is unmuted so Voice Over, Soundboard SFX, Crowd Cheers, and In-Game Music play cleanly on stream.

### Step 5 — Avoid TikTok LIVE Bot Detection (Host Presence Tip)

> [!TIP]
> **Prevent "Non-Interactive / Bot Stream" Flags on TikTok LIVE:**
> TikTok LIVE moderation may flag streams that only show a static/automated game overlay without a visible host. To stay safe and natural:
> 1. **Webcam / Face Cam (Recommended)**: Add your **Camera** source in TikTok LIVE Studio in a corner (Picture-in-Picture) or split frame so viewers see a real host reacting.
> 2. **Character Avatar / Talking Video Loop**: If you prefer not to show your face, add a **Media / Video Source** in TikTok LIVE Studio (e.g., an animated character / VTuber / avatar `.mp4` clip) with **Loop** enabled (`🔁`) in a corner of the canvas.
> 3. **Use Voice Over + Live Interaction**: Keep the Burmese Voice Over & Soundboard active or talk on your mic so the stream has continuous human-like engagement.

---

## 🎮 Interactive Games & Hangout Scenes (33 Total)

| Category | Games & Scenes | How Viewers Play |
|---|---|---|
| **⚔️ Team vs Team** | 🪢 Tug of War, 🗣️ Debate (12 Stars + 5 Football Leagues), 💥 Battle Arena, 🗼 Tower Battle, ⚽ Football Push | Comment `1` / `2`, Like, Gift |
| **🥊 1v1 / Solo** | 🦑 Squid Game (Red Light + Glass Bridge), 👋 Slap Arena, 🥊 Stick Fighters, 🪑 Musical Chairs, 🔴 Marble Race, 👾 Evo Monster, 🛡️ Tank Battle, 🫧 Blob Brawl, ⚽ Penalty | `join`, `1`/`2`, `sit`, `hit`, `L`/`R`, Like, Gift |
| **🤝 Co-op / Boss** | 😈 Boss Battle (Biloo), 🐍 Snake, 🪜 Stair Climb 1000, 🪢 Tightrope | `တိုက်`/`attack`, `apple`/`bomb`, `up`/`down`, `left`/`right` |
| **🧠 Quiz & Brain** | 🧠 Quiz (General + Dhamma + Custom Qs), 🧮 Math Race | Comment `A` / `B` / `C` / `D` |
| **✨ Party & Fun** | 🏇 3D Horse Racing, 🏁 Race (Run/Swim), 🕺 Dance Floor, ⚖️ Yama Judgement, 🫧 Pimple Popper, 🃏 UNO (Phone Join) | `1`–`5`, `heaven`/`hell`/`bribe`, `pop`, Phone `/uno/join` |
| **🏠 Hangout Scenes** | 🙏 Temple Dhamma (`တရားပွဲ`), ✊ Peace Protest (`ဆန္ဒပြ`), 🛕 Festival Market (`ဘုရားပွဲဈေး`), 🖨️ Virtual Printer, 🍹 Bar, 🎧 Club + DJ, 🎮 Game List | Join, Like, Follow, Share, `ဆုတောင်း`, `ဗေဒင်`, `print` |

---

## 🧪 Running Tests

```bash
npm test
```

Runs:
- `test/sim-test.js` — Full Socket.IO & game engine simulation
- `test/dashboard-wiring-test.js` — Dashboard DOM & control event regression suite
- `test/overlay-smoke-test.js` — Canvas draw smoke tests for all 33 scenes/games
- `test/music-playlist-test.js` — Audio & playlist engine tests

---

<div align="center">

### © Create By R4in8ow

If this project helps your TikTok LIVE stream, please consider giving it a **⭐ Star**!

</div>
