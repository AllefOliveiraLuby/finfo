// FinFo schema: user accounts + sessions, private groups, tags, members,
// linked text+voice rooms, persistent chat, magics/coins economy, private
// chat and WebRTC voice presence + signaling.
// (O sistema de trade seguro foi removido na 1.0.13: a tabela `trades`
// continua existindo no banco — dormente, sem código que a leia ou
// escreva — porque apagar tabela de produção é irreversível; a migração
// 0002 que a criou nunca é editada.)

import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  username: text("username").notNull().unique(),
  email: text("email").unique(),
  displayName: text("display_name").notNull(),
  provider: text("provider", { enum: ["password", "google"] }).notNull().default("password"),
  passwordHash: text("password_hash"),
  createdAt: integer("created_at").notNull(),
  // LGPD (migração 0017): idade mínima 18 anos + registro de
  // consentimento. date_of_birth em ms, nullable para contas legadas
  // (sem consentimento registrado — passam pela tela de aceite no
  // próximo login). consent_version carimba a versão vigente da
  // política no momento do aceite (ver server/src/lgpd.ts).
  dateOfBirth: integer("date_of_birth"),
  consentPrivacyAt: integer("consent_privacy_at"),
  consentTermsAt: integer("consent_terms_at"),
  consentVersion: text("consent_version"),
  // Powers liberados para os 100 primeiros: 1 = a conta está entre as
  // 100 primeiras criadas e tem todos os 171 powers liberados de graça
  // (migração 0016). A ordem é a de criação da conta, não a do login.
  powersFree: integer("powers_free").notNull().default(0),
  // Banner do perfil e "sobre mim" POR USUÁRIO (1.0.9 — migração 0022):
  // até a 0021 viviam na linha global `profile` (quem equipava por
  // último vencia para todo mundo); agora cada conta tem os seus.
  // banner_url aceita data URL, link http(s) ou "banner:<id>" do
  // catálogo da loja (a posse é checada em owned_banners). about é
  // texto livre (máx. 200 chars, validado na action).
  bannerUrl: text("banner_url"),
  about: text("about"),
  // Avatar POR CONTA (1.0.15 — migração 0025): o avatar vivia só na
  // linha global `profile` (compartilhada — quem trocava por último
  // vencia para todo mundo) e no avatar por servidor
  // (`member_profiles.avatar_url`). Agora cada conta tem o seu, e é ele
  // que os outros usuários veem na lista, no chat e nos amigos. Sem
  // foto, o cliente mostra um avatar padrão determinístico por id.
  avatarUrl: text("avatar_url"),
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
  // Banner do perfil (1.0.9 — migração 0021): data URL de imagem (GIF
  // incluso), link http(s) ou "banner:<id>" do catálogo da loja. O
  // catálogo em si é trabalho do cliente; aqui só o campo + a action
  // setProfileBanner. "Sobre mim" do cartão de perfil (texto livre).
  // LEGADO desde a migração 0022: banner/about por usuário vivem em
  // `users.banner_url` / `users.about`; estas colunas globais ficam
  // intactas sem uso (leitura/rollback) — o servidor não escreve mais
  // nelas.
  bannerUrl: text("banner_url"),
  about: text("about"),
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
  // Conta que criou o grupo (1.0.9 — migração 0021, com backfill a
  // partir da linha do fundador). Decide o "admin invisível": o admin
  // do app (FINFO_ADMIN_USER_ID) é invisível nos grupos que NÃO criou
  // e aparece normalmente nos que criou.
  createdBy: text("created_by"),
});

export const tags = sqliteTable("tags", {
  id: text("id").primaryKey(),
  groupId: text("group_id").notNull(),
  name: text("name").notNull(),
  color: text("color").notNull().default("sky"),
});

// ---------------------------------------------------------------------------
// Cargos (1.0.9 — migração 0021): as Tags viram Cargos, igual ao Discord.
//
// - `roles`: um cargo por grupo — cor em hex livre, position (ordem /
//   hierarquia: MENOR = mais alto), hoist (separar por cargo na lista de
//   membros) e permissions (JSON: createInvite, manageRoles,
//   manageChannels, kick, moveMembers, manageGroup, editTags).
// - `member_roles`: cargos de cada membro (substitui member_tags).
// - A migração 0021 copia tags -> roles com o MESMO id (a cor vira hex,
//   a posição segue a ordem de criação e o Admin ganha todas as
//   permissões) e member_tags -> member_roles. As tabelas tags /
//   member_tags ficam congeladas como legado (leitura/rollback) — o
//   servidor não escreve mais nelas.
// ---------------------------------------------------------------------------

export const roles = sqliteTable("roles", {
  id: text("id").primaryKey(),
  groupId: text("group_id").notNull(),
  name: text("name").notNull(),
  color: text("color").notNull().default("#0ea5e9"),
  position: integer("position").notNull().default(0),
  hoist: integer("hoist").notNull().default(0),
  permissions: text("permissions").notNull().default("{}"),
});

export const memberRoles = sqliteTable(
  "member_roles",
  {
    groupId: text("group_id").notNull(),
    memberId: text("member_id").notNull(),
    roleId: text("role_id").notNull(),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.memberId, t.roleId] })],
);

// Convites do grupo (regras do Discord, 1.0.9 — migração 0021): um grupo
// pode ter VÁRIOS convites ativos, cada um com código aleatório único,
// expiração (expires_at NULL = nunca), limite de usos (max_uses NULL =
// sem limite), contador de usos e membro temporário (temporary = 1: quem
// entra por ele e não ganha cargo é expulso ao desconectar da voz).
// can_create_by registra como o convite foi autorizado ("admin" quando o
// criador é o admin do grupo, "role" quando foi pela permissão
// createInvite de um cargo). O código legado (groups.invite_code)
// continua funcionando até ser regenerado; a migração 0021 o importa
// como a primeira linha desta tabela.
export const groupInvites = sqliteTable(
  "group_invites",
  {
    id: text("id").primaryKey(),
    groupId: text("group_id").notNull(),
    code: text("code").notNull(),
    createdBy: text("created_by"),
    createdAt: integer("created_at").notNull(),
    expiresAt: integer("expires_at"),
    maxUses: integer("max_uses"),
    uses: integer("uses").notNull().default(0),
    temporary: integer("temporary").notNull().default(0),
    canCreateBy: text("can_create_by").notNull().default("admin"),
  },
  (t) => [uniqueIndex("group_invites_code_unique").on(t.code)],
);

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
    // Permissão de editar tags (criar/apagar/atribuir) concedida pelo
    // admin do grupo. Padrão 0; o admin sempre pode editar tags, com ou
    // sem a flag (ver actions.ts / requireTagEditor).
    canEditTags: integer("can_edit_tags").notNull().default(0),
    // Conta dona desta linha de membro. NULL nas linhas legadas (criadas
    // antes da identidade por usuário): o primeiro login depois da
    // migração reivindica a linha para si. Uma conta tem no máximo uma
    // linha por grupo (índice único em 0011).
    userId: text("user_id"),
    // Membro temporário (1.0.9 — migração 0021): entrou por um convite
    // temporário. Sem nenhum cargo, é expulso ao desconectar da voz
    // (voiceLeave / faxina periódica); com cargo, vira permanente.
    temporary: integer("temporary").notNull().default(0),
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
  // Categoria da sala (migração 0019): NULL = sem categoria.
  categoryId: text("category_id"),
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
  // Resposta efêmera de um bot (Fase 3): quando preenchido com o id da
  // conta de quem invocou o comando, só ela vê a mensagem — os outros
  // membros não a recebem em listMessages nem na API v1 (ver o filtro
  // em actions.ts / dev-api.ts) nem no gateway.
  ephemeralTo: text("ephemeral_to"),
  createdAt: integer("created_at").notNull(),
});

export const ownedMagics = sqliteTable("owned_magics", {
  magicId: text("magic_id").primaryKey(),
});

// Posse de banners animados da loja, POR USUÁRIO (1.0.9 — migração
// 0022): uma linha por (conta, banner do catálogo). O preço é fixo
// (5.000 Coins, ver BANNER_PRICE em actions.ts); o débito usa o saldo
// global de `profile.coins` (limitação pré-existente do app — o saldo
// de Coins é uma linha global, não por conta), mas a POSSE é por conta.
export const ownedBanners = sqliteTable(
  "owned_banners",
  {
    userId: text("user_id").notNull(),
    bannerId: text("banner_id").notNull(),
    boughtAt: integer("bought_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.bannerId] })],
);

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

export const voiceParticipants = sqliteTable(
  "voice_participants",
  {
    roomId: text("room_id").notNull(),
    peerId: text("peer_id").notNull(),
    displayName: text("display_name").notNull(),
    pawn: text("pawn").notNull().default("👤"),
    muted: integer("muted").notNull().default(0),
    sharing: integer("sharing").notNull().default(0),
    // Câmera ligada (1.0.12): 1 enquanto o peer publica vídeo.
    video: integer("video").notNull().default(0),
    lastSeen: integer("last_seen").notNull(),
    // Conta dona do peer (migração 0019): NULL nas linhas antigas, que
    // o heartbeat preenche quando o dono volta à voz.
    userId: text("user_id"),
  },
  (t) => [primaryKey({ columns: [t.roomId, t.peerId] })],
);

// Sessão de compartilhamento sem voz (1.0.12): o direito de publicar
// tela/vídeo no SFU sem estar na voz é uma sessão explícita criada pelo
// próprio usuário, com dono (user_id + peer_id) checado no servidor —
// nunca um canPublish genérico. Expira sem heartbeat (last_seen).
export const shareSessions = sqliteTable(
  "share_sessions",
  {
    id: text("id").primaryKey(),
    roomId: text("room_id").notNull(),
    userId: text("user_id").notNull(),
    peerId: text("peer_id").notNull(),
    kind: text("kind").notNull(),
    displayName: text("display_name").notNull(),
    createdAt: integer("created_at").notNull(),
    lastSeen: integer("last_seen").notNull(),
  },
  (t) => [index("share_sessions_room_idx").on(t.roomId)],
);

export const voiceSignals = sqliteTable(
  "voice_signals",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    roomId: text("room_id").notNull(),
    fromPeer: text("from_peer").notNull(),
    toPeer: text("to_peer").notNull(),
    kind: text("kind").notNull(),
    payload: text("payload").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  // 1.0.7.1 (migração 0020): o poll filtra por (room_id, to_peer, id)
  // a cada 1,2 s por usuário em voz — sem índice era full table scan.
  (t) => [index("voice_signals_room_to_idx").on(t.roomId, t.toPeer, t.id)],
);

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

// ---------------------------------------------------------------------------
// Plataforma de Desenvolvedores (Fase 1): aplicações, OAuth2 e bots.
// Segredos e tokens NUNCA são guardados em claro: só o hash SHA-256.
// ---------------------------------------------------------------------------

// Uma aplicação registrada no Portal do Desenvolvedor: client_id público,
// segredo guardado só como hash (mostrado em claro uma única vez na
// criação/regeneração), redirect URIs em JSON.
export const devApps = sqliteTable("dev_apps", {
  id: text("id").primaryKey(),
  ownerUserId: text("owner_user_id").notNull(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  iconUrl: text("icon_url"),
  clientId: text("client_id").notNull().unique(),
  clientSecretHash: text("client_secret_hash").notNull(),
  redirectUris: text("redirect_uris").notNull().default("[]"),
  isPublic: integer("is_public").notNull().default(0),
  createdAt: integer("created_at").notNull(),
});

// Códigos de autorização OAuth2: uso único, 10 min, guardados por hash.
export const oauthCodes = sqliteTable("oauth_codes", {
  codeHash: text("code_hash").primaryKey(),
  appId: text("app_id").notNull(),
  userId: text("user_id").notNull(),
  scopes: text("scopes").notNull().default(""),
  redirectUri: text("redirect_uri").notNull(),
  expiresAt: integer("expires_at").notNull(),
  createdAt: integer("created_at").notNull(),
});

// Tokens OAuth2: access tokens (bearer, 1 h) e tokens de bot (longa
// duração, sem usuário). O refresh_hash vive na linha do access token
// que ele renova; ao rotacionar, a linha antiga é apagada.
export const oauthTokens = sqliteTable("oauth_tokens", {
  tokenHash: text("token_hash").primaryKey(),
  appId: text("app_id").notNull(),
  userId: text("user_id"),
  scopes: text("scopes").notNull().default(""),
  kind: text("kind", { enum: ["bearer", "bot"] }).notNull().default("bearer"),
  refreshHash: text("refresh_hash"),
  expiresAt: integer("expires_at").notNull(),
  createdAt: integer("created_at").notNull(),
});

// Grupos em que o bot de uma aplicação foi instalado (via OAuth2 com o
// scope `bot`). O bot também tem uma linha de membro (id `bot-<appId>`,
// userId NULL) em cada um desses grupos.
export const botMemberships = sqliteTable(
  "bot_memberships",
  {
    appId: text("app_id").notNull(),
    groupId: text("group_id").notNull(),
    addedBy: text("added_by").notNull(),
    joinedAt: integer("joined_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.appId, t.groupId] })],
);

// ---------------------------------------------------------------------------
// Plataforma de Desenvolvedores (Fase 3): comandos de aplicação (slash
// commands) e interações.
//
// - dev_app_commands: um comando por (app_id, name); opções em JSON.
// - dev_interactions: uma linha por invocação. O token de continuação
//   é guardado só como hash SHA-256 (tokenHash); o valor em claro viaja
//   só dentro do evento INTERACTION_CREATE do gateway. O callback é
//   autenticado pelo token do bot, não por este token (ver dev-api.ts).
// ---------------------------------------------------------------------------

export const devAppCommands = sqliteTable(
  "dev_app_commands",
  {
    id: text("id").primaryKey(),
    appId: text("app_id").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    options: text("options").notNull().default("[]"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [uniqueIndex("dev_app_commands_app_name_unique").on(t.appId, t.name)],
);

export const devInteractions = sqliteTable("dev_interactions", {
  id: text("id").primaryKey(),
  tokenHash: text("token_hash").notNull().unique(),
  appId: text("app_id").notNull(),
  groupId: text("group_id").notNull(),
  roomId: text("room_id").notNull(),
  userId: text("user_id").notNull(),
  commandName: text("command_name").notNull(),
  options: text("options").notNull().default("{}"),
  status: text("status").notNull().default("pending"),
  createdAt: integer("created_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
});

// ---------------------------------------------------------------------------
// Plataforma de Desenvolvedores (Fase 4): Activities.
//
// - dev_app_activities: uma atividade por (app_id, name); a URL é o
//   endereço da página web da atividade, aberta num iframe dentro do
//   FinFo (ver client/src/activity-sdk.ts). A URL precisa ser https://
//   ou http://localhost... (mesma regra dos redirect URIs do OAuth2).
// - A presença (Rich Presence) é estado em memória, sem tabela — ver
//   server/src/dev-presence.ts.
// ---------------------------------------------------------------------------

export const devAppActivities = sqliteTable(
  "dev_app_activities",
  {
    id: text("id").primaryKey(),
    appId: text("app_id").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    url: text("url").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [uniqueIndex("dev_app_activities_app_name_unique").on(t.appId, t.name)],
);

// ---------------------------------------------------------------------------
// Menus de contexto estilo Discord (1.0.6 — migração 0019).
//
// - room_categories: categorias de salas dentro de um grupo.
// - group_events / event_rsvps: eventos do grupo + RSVP por usuário.
// - group_folders / group_folder_items: pastas de grupos do usuário.
// - user_notes / friend_nicknames: nota e apelido de amigo por usuário.
// - user_blocks: bloqueio (block) ou ignorar (ignore) por usuário.
// - member_profiles: apelido e avatar por servidor (por usuário+grupo).
// - user_group_settings: silêncio, notificações e esconder canais
//   silenciados por usuário+grupo.
// - user_room_settings: silêncio por usuário+sala.
// - user_room_read: última leitura por usuário+sala (não lidas).
// - server_reports: denúncias de servidor.
// - calls: chamadas 1:1 (ringing/accepted/declined/ended).
// - notifications: notificações (stream-request, call-invite...).
// ---------------------------------------------------------------------------

export const roomCategories = sqliteTable("room_categories", {
  id: text("id").primaryKey(),
  groupId: text("group_id").notNull(),
  name: text("name").notNull(),
  sort: integer("sort").notNull().default(0),
  createdAt: integer("created_at").notNull(),
});

export const groupEvents = sqliteTable("group_events", {
  id: text("id").primaryKey(),
  groupId: text("group_id").notNull(),
  roomId: text("room_id"),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  startsAt: integer("starts_at").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: integer("created_at").notNull(),
});

export const eventRsvps = sqliteTable(
  "event_rsvps",
  {
    eventId: text("event_id").notNull(),
    userId: text("user_id").notNull(),
    status: text("status").notNull().default("going"),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.userId] })],
);

export const groupFolders = sqliteTable("group_folders", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  name: text("name").notNull(),
  sort: integer("sort").notNull().default(0),
  createdAt: integer("created_at").notNull(),
});

export const groupFolderItems = sqliteTable(
  "group_folder_items",
  {
    folderId: text("folder_id").notNull(),
    groupId: text("group_id").notNull(),
    sort: integer("sort").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.folderId, t.groupId] })],
);

export const userNotes = sqliteTable(
  "user_notes",
  {
    ownerId: text("owner_id").notNull(),
    targetUserId: text("target_user_id").notNull(),
    note: text("note").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.ownerId, t.targetUserId] })],
);

export const friendNicknames = sqliteTable(
  "friend_nicknames",
  {
    ownerId: text("owner_id").notNull(),
    friendUserId: text("friend_user_id").notNull(),
    nickname: text("nickname").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.ownerId, t.friendUserId] })],
);

export const userBlocks = sqliteTable(
  "user_blocks",
  {
    blockerId: text("blocker_id").notNull(),
    blockedUserId: text("blocked_user_id").notNull(),
    kind: text("kind").notNull().default("block"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.blockerId, t.blockedUserId] })],
);

export const memberProfiles = sqliteTable(
  "member_profiles",
  {
    groupId: text("group_id").notNull(),
    userId: text("user_id").notNull(),
    nickname: text("nickname"),
    avatarUrl: text("avatar_url"),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.userId] })],
);

export const userGroupSettings = sqliteTable(
  "user_group_settings",
  {
    userId: text("user_id").notNull(),
    groupId: text("group_id").notNull(),
    mutedUntil: integer("muted_until"),
    notifications: text("notifications").notNull().default("all"),
    hideMutedChannels: integer("hide_muted_channels").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.groupId] })],
);

export const userRoomSettings = sqliteTable(
  "user_room_settings",
  {
    userId: text("user_id").notNull(),
    roomId: text("room_id").notNull(),
    muted: integer("muted").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.roomId] })],
);

export const userRoomRead = sqliteTable(
  "user_room_read",
  {
    userId: text("user_id").notNull(),
    roomId: text("room_id").notNull(),
    lastReadAt: integer("last_read_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.roomId] })],
);

export const serverReports = sqliteTable("server_reports", {
  id: text("id").primaryKey(),
  groupId: text("group_id").notNull(),
  reporterId: text("reporter_id").notNull(),
  reason: text("reason").notNull(),
  details: text("details").notNull().default(""),
  status: text("status").notNull().default("open"),
  createdAt: integer("created_at").notNull(),
});

export const calls = sqliteTable("calls", {
  id: text("id").primaryKey(),
  callerId: text("caller_id").notNull(),
  calleeId: text("callee_id").notNull(),
  status: text("status").notNull().default("ringing"),
  createdAt: integer("created_at").notNull(),
  endedAt: integer("ended_at"),
});

export const notifications = sqliteTable("notifications", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  kind: text("kind").notNull(),
  payload: text("payload").notNull().default("{}"),
  status: text("status").notNull().default("pending"),
  createdAt: integer("created_at").notNull(),
  readAt: integer("read_at"),
});
