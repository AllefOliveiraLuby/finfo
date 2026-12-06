DROP TABLE IF EXISTS entries;
--> statement-breakpoint
CREATE TABLE profile (
  id INTEGER PRIMARY KEY,
  coins INTEGER NOT NULL DEFAULT 0,
  lifetime_active INTEGER NOT NULL DEFAULT 1,
  equipped_magic TEXT,
  theme TEXT NOT NULL DEFAULT 'dark'
);
--> statement-breakpoint
CREATE TABLE groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '🛡️',
  unlocked INTEGER NOT NULL DEFAULT 1,
  invite_code TEXT NOT NULL,
  is_supreme INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE tags (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT 'sky'
);
--> statement-breakpoint
CREATE TABLE members (
  group_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  pawn TEXT NOT NULL DEFAULT '👤',
  magic TEXT,
  is_self INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (group_id, id)
);
--> statement-breakpoint
CREATE TABLE member_tags (
  group_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  tag_id TEXT NOT NULL,
  PRIMARY KEY (group_id, member_id, tag_id)
);
--> statement-breakpoint
CREATE TABLE rooms (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  name TEXT NOT NULL,
  restricted INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE room_tags (
  room_id TEXT NOT NULL,
  tag_id TEXT NOT NULL,
  PRIMARY KEY (room_id, tag_id)
);
--> statement-breakpoint
CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id TEXT NOT NULL,
  sender_id TEXT NOT NULL,
  sender_name TEXT NOT NULL,
  pawn TEXT NOT NULL DEFAULT '👤',
  magic TEXT,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE owned_magics (
  magic_id TEXT PRIMARY KEY
);
--> statement-breakpoint
CREATE TABLE pv_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  peer_id TEXT NOT NULL,
  from_self INTEGER NOT NULL DEFAULT 1,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE trades (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  partner_id TEXT NOT NULL,
  partner_name TEXT NOT NULL,
  coins_offered INTEGER NOT NULL,
  item_label TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'concluido',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE voice_participants (
  room_id TEXT NOT NULL,
  peer_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  pawn TEXT NOT NULL DEFAULT '👤',
  muted INTEGER NOT NULL DEFAULT 0,
  sharing INTEGER NOT NULL DEFAULT 0,
  last_seen INTEGER NOT NULL,
  PRIMARY KEY (room_id, peer_id)
);
--> statement-breakpoint
CREATE TABLE voice_signals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id TEXT NOT NULL,
  from_peer TEXT NOT NULL,
  to_peer TEXT NOT NULL,
  kind TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
