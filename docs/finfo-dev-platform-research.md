# FinFo Developer Platform — Research note (Phase 0)

Research done 2026-12-07 from the Discord developer docs (docs.discord.com/developers/intro,
discord.com/developers/docs — OAuth2, Gateway, Application Commands, Receiving and
Responding to Interactions, Activities Overview, Social SDK guides). Summarized in my own
words; nothing below is copied verbatim from Discord's docs.

## 1. What an Application is (Discord model)

A developer registers an **Application** in a developer portal. The application gets:
- a **client ID** (public identifier) and a **client secret** (private credential, shown once,
  used to prove the app's identity when exchanging codes);
- an optional **bot user** attached to the application — a special automated user account
  with its own token, which is added to servers and acts there like a member;
- a list of **redirect URIs** (exact URLs the OAuth flow is allowed to return to);
- **scopes** the app may request from users.

FinFo equivalent: a `dev_apps` row per application, owned by a FinFo user account. Same
 trio: public `client_id`, secret stored only as a hash and shown once, optional bot flag.
 Redirect URIs stored as JSON. No Discord branding anywhere in the UI.

## 2. OAuth2 (Discord model)

- **Authorization code flow** (the standard one): the user is sent to the authorization URL
  with `client_id`, `redirect_uri`, `response_type=code`, `scope` (space-separated) and a
  `state` nonce. The provider shows a consent screen (app name + requested scopes); on
  approval it redirects back with a one-time `code` (+ the same `state`, which the client
  must validate to prevent CSRF). The app then POSTs the code + client credentials to the
  token endpoint and receives `access_token`, `token_type=Bearer`, `expires_in` and a
  `refresh_token`. Refresh tokens are exchanged the same way (`grant_type=refresh_token`).
  Tokens can be revoked at a revocation endpoint.
- **Client credentials flow**: the app authenticates with its own id/secret and gets a
  token that represents the app itself (no user). Used for app-level calls such as
  managing its own commands.
- **Bot tokens**: a bot user authenticates with a long-lived token (`Authorization: Bot
  <token>`) and has broad API access; bots are added to servers through the OAuth2 flow
  with the `bot` scope, never by accepting a normal invite.
- **Scopes** gate what a token may do: `identify` (basic profile), `email`, `guilds`
  (list the user's servers), `guilds.join` (add the user to a server), `guilds.members.read`,
  `messages.read`, `applications.commands` (register commands), `bot` (add the bot), and
  others. A token only ever sees what its scopes + the user's own access allow.

FinFo equivalent: `GET /oauth2/authorize` (consent screen, logged-in FinFo user required),
`POST /oauth2/token` (`authorization_code`, `refresh_token`, `client_credentials`),
`GET /oauth2/@me`. Scopes: `identify`, `groups.read`, `groups.join`, `messages.read`,
`messages.write`, `members.read` (+ `bot` for the bot-install step). Codes are single-use,
short-lived, stored hashed; access tokens random, stored hashed, with expiry; bot tokens
long-lived, shown once. Token endpoint accepts client auth via Basic or form body.

## 3. Gateway (Discord model)

Real-time events travel over a persistent **WebSocket**. Lifecycle:
1. Client fetches the gateway WebSocket URL, connects, and receives **Hello (op 10)** with a
   `heartbeat_interval`.
2. Client starts sending **Heartbeats (op 1)** on that interval (including the last sequence
   number), and the server answers **Heartbeat ACK (op 11)**. Missing ACKs mean a dead
   connection: reconnect.
3. Client sends **Identify (op 2)** with its token (and intents — a bitmask declaring which
   event families it wants). Server answers with a **Ready** dispatch containing session
   state (`session_id`, `resume_gateway_url`, the servers the app is in).
4. Afterwards the server pushes **Dispatch (op 0)** events: `{op:0, t:<EVENT_NAME>,
   s:<sequence>, d:{...}}`. The client caches the last sequence number.
5. On disconnect, the client may **Resume (op 6)** with `session_id` + last sequence to
   replay missed events, or re-identify from scratch.

FinFo equivalent: one WebSocket at `/gateway` (JSON only, no compression, no sharding).
Same opcode set (10 Hello, 1 Heartbeat, 11 Heartbeat ACK, 2 Identify, 6 Resume, 0 Dispatch,
7 Reconnect, 9 Invalid Session). Identify with a bot token or a user Bearer token. Events
(phase 3): `MESSAGE_CREATE`, `MESSAGE_UPDATE`, `MESSAGE_DELETE`, `GROUP_MEMBER_ADD`,
`GROUP_MEMBER_REMOVE`, `TYPING_START`, `PRESENCE_UPDATE`, `INTERACTION_CREATE`.
A connection only receives events for groups the token's identity is a member of.

## 4. Interactions — slash commands (Discord model)

- **Application commands** come in types: `CHAT_INPUT` (slash commands typed with `/`),
  `USER` and `MESSAGE` (context-menu commands on a user/message). A chat-input command has
  a name (lowercase, 1–32 chars), a description, and up to 25 **options** (STRING, INTEGER,
  BOOLEAN, USER, CHANNEL, ROLE, NUMBER, ATTACHMENT…), each with required flag, choices,
  min/max. Commands are registered globally (available everywhere the app is installed) or
  per-server (instant updates, good for testing). Names are unique per app, type and scope.
- When a user runs a command, the app receives an **Interaction** object: id, application
  id, type (`APPLICATION_COMMAND` = 2), `data` (command id/name/options + resolved users/
  channels), the server/channel/member who invoked it, and a **token** used to answer.
  Delivery is either the `INTERACTION_CREATE` gateway event or an HTTP webhook — mutually
  exclusive.
- Answering uses **callback types**: `PONG` (1, ack a ping), `CHANNEL_MESSAGE_WITH_SOURCE`
  (4, reply in the channel), `DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE` (5, ack now, edit the
  reply later), `APPLICATION_COMMAND_AUTOCOMPLETE_RESULT` (8), `MODAL` (9), `LAUNCH_ACTIVITY`
  (12). Callback data is a message (content, embeds, flags) — flag `EPHEMERAL` (64) makes
  the reply visible only to the invoker.

FinFo equivalent: commands stored per app (`dev_app_commands`: name, description, options
JSON, scope global/group). Registration via REST. The client shows a `/` picker listing the
commands of bots installed in the current group. On send, the server creates an interaction
row (id + continuation token), dispatches `INTERACTION_CREATE` to the bot's gateway, and the
bot answers via `POST /api/v1/interactions/:id/callback` with a type + message; ephemeral
replies are delivered only to the invoker (private reply in the room). Keep option types to
STRING, INTEGER, BOOLEAN, USER, CHANNEL for v1.

## 5. Activities (Discord model)

An Activity is a **web app hosted in an iframe** inside the client. It talks to the host
through the **Embedded App SDK**, which wraps a message bridge: the SDK offers *commands*
(the activity asks the host for things — authenticate the user, fetch activity info, update
the activity) and *events* (the host pushes things — connected user changes, activity
instance updates). Activities can be multiplayer/social experiences launched from a voice
channel or a command entry point.

FinFo equivalent: an app registers an activity (name + URL). From a room's voice bar a user
launches it; it opens in a panel/frame inside FinFo. The FinFo Activity SDK is a minimal
`postMessage` bridge (`client/src/activity-sdk.ts`): the frame asks for `getContext`
(user, group, room, voice state) and `setActivity`, and receives events. No Discord SDK
code is reused; the bridge is FinFo's own, same-shape idea, different protocol. A tiny
sample activity (shared counter or tic-tac-toe) ships in `examples/`.

## 6. Social SDK / Rich Presence (Discord model)

Games embed Discord's social layer with a native SDK: initialize a client, authenticate via
OAuth2 (or a provisional account for players without Discord), then read the friends list
(`GetRelationships`), send invites, join lobbies/voice, and set **Rich Presence** — an
activity object with a type (e.g. Playing), a `state` line ("In Competitive Match") and a
`details` line ("Rank: Diamond II") — which shows on the player's profile and friends list.

FinFo equivalent: presence is a first-class FinFo concept, not a native SDK. `POST
/api/v1/users/@me/presence` sets `{name, details, state}` (or clears it); the member list
shows the activity line under the name; `PRESENCE_UPDATE` goes out on the gateway. No
provisional accounts in v1 — presence belongs to a logged-in FinFo user (or a bot).

## 7. Architecture alignment — same technology as Discord (user direction, 2026-12-07)

Discord's client is React: it runs on the WEB in the browser and on DESKTOP inside
**Electron** (Chromium + Node, one shared codebase). Discord's backend is a WebSocket
gateway (Elixir) + REST API + WebRTC SFU for voice/video, Opus audio, VP8/H264/AV1 video.

FinFo today matches Discord on the web (React client) and on the wire (WebSocket gateway
with events, REST API, WebRTC voice/video through the LiveKit SFU, Opus). Two deliberate
differences, documented not hidden:
- **Server runtime**: Bun/TypeScript instead of Elixir; SQLite instead of Cassandra-scale
  storage; no sharding. Correct at FinFo's scale; the *protocols* are the same, the
  *internals* are simpler.
- **Desktop (was wrong, being fixed)**: the .exe built first (run #7) is **Tauri** (Rust +
  system webview) whose window just loads https://finfo.rtsystems.app — NOT Electron, NOT
  the same technology as Discord's desktop app. The desktop is moving to **Electron**:
  new `desktop-electron/` next to `desktop/` (Tauri files stay untouched until Electron is
  proven), Electron main process + preload bridge, same React bundle as web, auto-updater
  via electron-updater pointed at the AllefOliveiraLuby/finfo GitHub releases, Windows
  installer via electron-builder (NSIS), workflow `.github/workflows/desktop-electron.yml`.
- **Parity rule**: the developer platform (portal, OAuth2 consent, REST API, gateway, slash
  commands, Activities) works identically in web and Electron — same bundle, same API base,
  same gateway URL. Activities run in the Electron window too (same postMessage SDK).
  Deep links `finfo://invite/<code>` (Electron registers the protocol) and
  `https://finfo.rtsystems.app/invite/<code>` (web route) both land in the app.

## 8. FinFo design decisions (what v1 will and will not do)

- **Naming**: groups = Discord guilds, rooms = channels, members per user with `userId`,
  membership-gated reads. API routes under `/api/v1` with `Bearer` auth; JSON errors in
  Discord style (`{code, message}`).
- **Membership is the security boundary**: a bot only sees/acts in groups it was added to
  (a `bot_memberships` row); a user token only sees that user's groups. Reuse the existing
  `requireUser` / `requireGroupMember` / `requireRoomMember` helpers in `server/src/actions.ts`.
- **Secrets**: client secrets and bot tokens are generated with the existing `randomHex`,
  stored only as SHA-256 hashes (`sha256Hex` already exists in actions.ts), shown once,
  never logged, never committed, never in test fixtures (tests create apps through the API
  and use the returned values in-memory).
- **Rate limiting**: simple in-memory per-token bucket on `/api/v1` (generous, e.g. 120
  requests/minute), returning `429` with a Discord-style error body.
- **What is intentionally NOT in v1**: webhooks / interactions endpoint URL (gateway-only
  delivery), message components / modals, threads, roles/permissions bitfields beyond
  group admin, monetization/entitlements, sharding, ETF/binary gateway encoding, and any
  Discord branding. Those are future work, not silent gaps.
- **Docs**: `docs/finfo-api.md` documents every endpoint with examples, plus the portal UI
  carries the same reference. The ping-bot example (`examples/ping-bot/`) proves the
  whole loop end-to-end.
