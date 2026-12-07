// FinFo schema: user accounts + sessions, private groups, tags, members,
// linked text+voice rooms, persistent chat, magics/coins economy, private
// chat, trades and WebRTC voice presence + signaling.

import { integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  username: text("username").notNull().unique(),
  email: text("email").unique(),
  displayName: text("display_name").notNull(),
  provider: text("provider", { enum: ["password", "google"] }).notNull().default("password"),
  passwordHash: text("password_hash"),
  createdAt: integer("created_at").notNull(),
});

export const sessions = sqliteTable("sessions", {
  token: text("token").primaryKey(),
  userId: text("user_id").notNull(),
  createdAt: integer("created_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
});

export const profile = sqliteTable("profile", {
  id: integer("id").primaryKey(),
  coins: integer("coins").notNull().default(0),
  lifetimeActive: integer("lifetime_active").notNull().default(1),
  equippedMagic: text("equipped_magic"),
  theme: text("theme").notNull().default("dark"),
  nickCode: text("nick_code"),
  statusText: text("status_text"),
  pawnFx: text("pawn_fx"),
  avatarUrl: text("avatar_url"),
});

export const groups = sqliteTable("groups", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  icon: text("icon").notNull().default("🛡️"),
  unlocked: integer("unlocked").notNull().default(1),
  inviteCode: text("invite_code").notNull(),
  isSupreme: integer("is_supreme").notNull().default(0),
  sort: integer("sort").notNull().default(0),
  createdAt: integer("created_at").notNull().default(0),
});

export const tags = sqliteTable("tags", {
  id: text("id").primaryKey(),
  groupId: text("group_id").notNull(),
  name: text("name").notNull(),
  color: text("color").notNull().default("sky"),
});

export const members = sqliteTable(
  "members",
  {
    groupId: text("group_id").notNull(),
    id: text("id").notNull(),
    name: text("name").notNull(),
    pawn: text("pawn").notNull().default("👤"),
    magic: text("magic"),
    isSelf: integer("is_self").notNull().default(0),
    sort: integer("sort").notNull().default(0),
    // Conta dona desta linha de membro. NULL nas linhas legadas (criadas
    // antes da identidade por usuário): o primeiro login depois da
    // migração reivindica a linha para si. Uma conta tem no máximo uma
    // linha por grupo (índice único em 0011).
    userId: text("user_id"),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.id] })],
);

export const memberTags = sqliteTable(
  "member_tags",
  {
    groupId: text("group_id").notNull(),
    memberId: text("member_id").notNull(),
    tagId: text("tag_id").notNull(),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.memberId, t.tagId] })],
);

export const rooms = sqliteTable("rooms", {
  id: text("id").primaryKey(),
  groupId: text("group_id").notNull(),
  name: text("name").notNull(),
  restricted: integer("restricted").notNull().default(0),
  sort: integer("sort").notNull().default(0),
});

export const roomTags = sqliteTable(
  "room_tags",
  {
    roomId: text("room_id").notNull(),
    tagId: text("tag_id").notNull(),
  },
  (t) => [primaryKey({ columns: [t.roomId, t.tagId] })],
);

export const messages = sqliteTable("messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  roomId: text("room_id").notNull(),
  senderId: text("sender_id").notNull(),
  senderName: text("sender_name").notNull(),
  pawn: text("pawn").notNull().default("👤"),
  magic: text("magic"),
  text: text("text").notNull(),
  image: text("image"),
  authorId: text("author_id"),
  edited: integer("edited").notNull().default(0),
  replyTo: integer("reply_to"),
  pinned: integer("pinned").notNull().default(0),
  usedPowers: text("used_powers"),
  nickCode: text("nick_code"),
  createdAt: integer("created_at").notNull(),
});

export const ownedMagics = sqliteTable("owned_magics", {
  magicId: text("magic_id").primaryKey(),
});

export const pvMessages = sqliteTable("pv_messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  peerId: text("peer_id").notNull(),
  fromSelf: integer("from_self").notNull().default(1),
  text: text("text").notNull(),
  image: text("image"),
  authorId: text("author_id"),
  edited: integer("edited").notNull().default(0),
  replyTo: integer("reply_to"),
  usedPowers: text("used_powers"),
  createdAt: integer("created_at").notNull(),
});

// Reações com emoji nas mensagens (sala ou PV): uma linha por
// (mensagem, emoji, usuário); clicar de novo remove a reação.
export const messageReactions = sqliteTable(
  "message_reactions",
  {
    messageId: integer("message_id").notNull(),
    kind: text("kind").notNull().default("room"),
    emoji: text("emoji").notNull(),
    userId: text("user_id").notNull(),
    userName: text("user_name").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.messageId, t.kind, t.emoji, t.userId] })],
);

// "Digitando..." na sala: heartbeat leve — cada linha expira sozinha
// depois de ~6 s sem atualização; não é tempo real perfeito, é presença.
export const typingIndicators = sqliteTable(
  "typing_indicators",
  {
    roomId: text("room_id").notNull(),
    userId: text("user_id").notNull(),
    displayName: text("display_name").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.roomId, t.userId] })],
);

export const trades = sqliteTable("trades", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  partnerId: text("partner_id").notNull(),
  partnerName: text("partner_name").notNull(),
  coinsOffered: integer("coins_offered").notNull(),
  itemLabel: text("item_label").notNull(),
  status: text("status").notNull().default("concluido"),
  createdAt: integer("created_at").notNull(),
});

export const voiceParticipants = sqliteTable(
  "voice_participants",
  {
    roomId: text("room_id").notNull(),
    peerId: text("peer_id").notNull(),
    displayName: text("display_name").notNull(),
    pawn: text("pawn").notNull().default("👤"),
    muted: integer("muted").notNull().default(0),
    sharing: integer("sharing").notNull().default(0),
    lastSeen: integer("last_seen").notNull(),
  },
  (t) => [primaryKey({ columns: [t.roomId, t.peerId] })],
);

export const voiceSignals = sqliteTable("voice_signals", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  roomId: text("room_id").notNull(),
  fromPeer: text("from_peer").notNull(),
  toPeer: text("to_peer").notNull(),
  kind: text("kind").notNull(),
  payload: text("payload").notNull(),
  createdAt: integer("created_at").notNull(),
});

// Amizades entre contas: pedido pendente vira amizade aceita; uma linha
// por par (quem pediu, quem recebeu) — nunca duplicada nem com si mesmo.
export const friendships = sqliteTable(
  "friendships",
  {
    requesterId: text("requester_id").notNull(),
    addresseeId: text("addressee_id").notNull(),
    status: text("status").notNull().default("pending"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.requesterId, t.addresseeId] })],
);
