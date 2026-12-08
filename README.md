# FinFo — Private communities with text, voice & Go Live screen sharing

[![Latest release](https://img.shields.io/github/v/release/AllefOliveiraLuby/finfo)](https://github.com/AllefOliveiraLuby/finfo/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Platform: Windows](https://img.shields.io/badge/platform-Windows-blue.svg)](https://github.com/AllefOliveiraLuby/finfo/releases/latest)

**FinFo is a free, open-source desktop app for private communities** — invite-only
groups with text and voice rooms, Discord-style screen sharing (Go Live), a
shop of animated powers and profile banners, roles, and safe private chat.
Made in Brazil. 🇧🇷

- **Website (live):** https://finfo.rtsystems.app
- **Download for Windows:** [FinFo_1.0.10_x64-setup.exe](https://github.com/AllefOliveiraLuby/finfo/releases/download/v1.0.10/FinFo_1.0.10_x64-setup.exe) (see [all releases](https://github.com/AllefOliveiraLuby/finfo/releases))
- **Status:** actively developed — current version **1.0.10** (Dec 2026)

> The Windows installer is not code-signed yet (SmartScreen will warn).
> Click "More info" → "Run anyway". Signing is planned once the project
> gains broader recognition.

## What you get

- **Private groups, by invite only** — nobody sees groups they were not invited to. Invite links with expiry, usage limits, temporary members and revoke.
- **Text & voice rooms** — separate text and voice channels, per-user volume and mute, join/leave sounds, microphone and headphone selection.
- **Go Live screen sharing** — share a screen, window or tab with system audio, powered by a [LiveKit](https://livekit.io/) SFU (falls back to P2P). Light by design: hardware-encoded video, spectator view, picture-in-picture, fullscreen.
- **Powers shop (xat-style)** — 171 collectible powers with real layered effects in chat and nicknames (Nameglow, Angel, hands, hair, costumes…), plus a combination lab.
- **Animated banner shop** — 85 real animated GIF profile banners (Dragon Ball, LoL, Mario, Tibia, CS2, Pokémon, MU, PoE2, Mortal Kombat, GTA 6, NFS, Monster Hunter, Valorant, Dota 2, Diablo 4, CoD…), 5,000 Coins each.
- **Roles (Cargos)** — Discord-style roles with colors, hierarchy, hoist and per-role permissions.
- **Profiles** — animated banner, avatar (photo or GIF), badges, "about me", per-server roles.
- **Private chat & safe trade** — 1:1 chat, friend requests, item trading.
- **Desktop app** — installable Windows app (Electron) with in-app updates, start-with-Windows and native voice/screen capture.
- **Privacy (LGPD)** — 18+ only, consent at signup, data export and account deletion. Privacy policy and terms in [`docs/`](docs/).

## Tech stack

| Layer | Tech |
|---|---|
| Server | Bun + SQLite (Drizzle ORM), `POST /actions` RPC, WebSocket |
| Client | React 19 + Tailwind, built with Bun |
| Voice | WebRTC (P2P) |
| Screen sharing | LiveKit SFU (self-hosted on a VPS) with P2P fallback |
| Desktop | Electron (Windows installer + auto-updater) |
| Auth | Username/password + real Google OAuth |

## Run it locally

```bash
bun install
bun run build     # build the React client into client/dist/
bun start         # server at http://localhost:3000 (fresh empty DB in ./data/finfo.db)
```

Other commands: `bun run dev` (build + start), `bun run typecheck`,
`./test-api.sh [url]` (API test battery — 736 checks, all passing).

The first account created becomes the founder and creates the first group.
The production database starts **empty**: no groups, no messages, no test
accounts.

## Deploy your own instance (RTCloud, Brazil)

The live site runs on [RTCloud](https://rtcloud.com.br/) (Brazilian cloud,
Pix payments). To host your own copy:

1. Fork/clone this repo.
2. Create an RTCloud app: type **Site ou API**, repo `finfo/main`.
3. Build: `npm run build`. Start command (exact):
   `cd node_modules/bun && node install.js && cd ../.. && npm run build && npm run start`
4. Environment variables (`PORT=80`, `HOST=0.0.0.0`, `DB_PATH=./data/finfo.db`,
   plus `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` for Google login and
   `LIVEKIT_URL` / `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` for the screen
   share SFU — secrets only in the panel, never in git).
5. Re-save the start command after every deploy (the RTCloud deploy flow
   wipes it) and confirm the saved value by reloading the page.

See [`TEST-REPORT.md`](TEST-REPORT.md) for the exact verified state of each
release, and [`docs/`](docs/) for Go Live, LGPD and native voice/capture
design notes.

## Contributing

Issues and pull requests are welcome — features, bug fixes, translations,
new powers and banners. The project is under active development and the
roadmap (Discord parity: threads, voice messages, polls, soundboard,
audit log, AutoMod…) lives in the issues.

## License

MIT — see [LICENSE](LICENSE).
