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
  // Cor/glow do nome, peão e status POR USUÁRIO (migração 0035): até a
  // 0034 viviam só na linha global `profile` (quem salvava por último
  // vencia para todo mundo — a cor do Leo mudava o nome do Allef).
  // nick_code guarda o código `(glow#...)`; NULL = nunca escolhido
  // (conta nova recebe um sorteado — ver randomNickCode em actions.ts;
  // a migração semeia um aleatório para as contas existentes).
  nickCode: text("nick_code"),
  pawnFx: text("pawn_fx"),
  statusText: text("status_text"),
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
  // LEGADO desde a migração 0035: nick/status/peão por usuário vivem em
  // `users.nick_code` / `users.status_text` / `users.pawn_fx`; estas
  // colunas globais ficam intactas sem uso (leitura/rollback) — o
  // servidor não escreve mais nelas.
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
  // Perfil do servidor (1.0.16 — migração 0026, P0-13): descrição,
  // cor da faixa (banner_color, hex) e características/tags (features,
  // JSON de strings). Edição em updateGroup; a UI vem em pacotes
  // posteriores. "Jogos jogados" e "perfil privado" não se aplicam
  // (o FinFo não detecta jogos e os grupos já são privados).
  description: text("description"),
  bannerColor: text("banner_color"),
  features: text("features").notNull().default("[]"),
  // Segurança (1.0.16 — migração 0028, Pacote 3): canal de alerta do
  // AutoMod e dos Alertas de Atividade (room id, NULL = sem canal —
  // os alertas só aparecem no banner e no registro) + limiares da
  // detecção de rajada, configuráveis em setSecuritySettings.
  // Padrões: 5 entradas em 10 min; 10 DMs entre não-amigos em 10 min.
  alertChannelId: text("alert_channel_id"),
  joinBurstThreshold: integer("join_burst_threshold").notNull().default(5),
  joinBurstWindowMinutes: integer("join_burst_window_minutes").notNull().default(10),
  dmBurstThreshold: integer("dm_burst_threshold").notNull().default(10),
  dmBurstWindowMinutes: integer("dm_burst_window_minutes").notNull().default(10),
  // Regras do servidor (1.0.16 — migração 0029, P0-8): canal onde as
  // regras são exibidas (room id de uma sala de texto do grupo, NULL
  // = sem canal — as regras aparecem só na tela de aceite) e nível de
  // verificação (P0-9): 0 Nenhum, 1 e-mail verificado, 2 conta criada
  // há +5 min, 3 membro do grupo há +10 min. NÃO há nível de telefone
  // — o FinFo não verifica telefone (adaptação documentada em
  // actions.ts / checkVerificationLevel); se um dia houver, o nível 4
  // volta a ser o "Mais alto" do Discord.
  rulesChannelId: text("rules_channel_id"),
  verificationLevel: integer("verification_level").notNull().default(0),
  // Tag do servidor (1.0.16 — migração 0031, Pacote 7): nome de até 4
  // caracteres + insígnia (emoji) + cor — GRÁTIS no FinFo (no Discord
  // precisa de boost; aqui não há boosts). NULL = sem tag.
  tagName: text("tag_name"),
  tagBadge: text("tag_badge"),
  tagColor: text("tag_color"),
  // Engajamento (1.0.16 — migração 0031, Pacote 7): notificação padrão
  // do grupo (vale para quem entra depois; quem já tem configuração
  // própria não muda) + canal de ausentes e tempo de ausência
  // (1/5/15/30/60 min; a movimentação automática ainda não existe).
  defaultNotifications: text("default_notifications").notNull().default("all"),
  afkChannelId: text("afk_channel_id"),
  afkTimeoutMinutes: integer("afk_timeout_minutes").notNull().default(15),
  // Onboarding + solicitação de entrada + boas-vindas (1.0.16 —
  // migração 0033, Pacote 9): canais padrão do onboarding (JSON de
  // ids de salas de texto); modo de entrada do grupo (invite_only |
  // request); canal de boas-vindas, canal de mensagens de sistema
  // ("X entrou/saiu do grupo") e texto editável da boas-vinda
  // ({user} vira o nome de quem entrou).
  defaultChannels: text("default_channels").notNull().default("[]"),
  joinMode: text("join_mode").notNull().default("invite_only"),
  welcomeChannelId: text("welcome_channel_id"),
  systemChannelId: text("system_channel_id"),
  welcomeMessage: text("welcome_message"),
  // Convite personalizado (1.0.16 — migração 0034, Pacote 10, P1-14):
  // apelido do grupo, sem o prefixo FNF- (ex.: "nego" vira o link
  // FNF-nego). Único no mundo inteiro; minúsculas, números e hífen,
  // 3–25 caracteres (validado na action setVanityCode). NULL = sem
  // código personalizado (só os convites FNF-XXXX-NN aleatórios).
  // Sem boosts: no Discord isto exigiria impulso N3; no FinFo é
  // grátis para o admin do grupo.
  vanityCode: text("vanity_code"),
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
  // "Permitir que qualquer um @mencione este cargo" (1.0.16 —
  // migração 0030, Pacote 6): o controle de menção em si é o P1-8
  // (pacote posterior); aqui só o campo + o interruptor.
  mentionable: integer("mentionable").notNull().default(0),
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
    // Moderação (1.0.16 — migração 0027, P0-4/P0-6/P1-10): castigo até
    // este instante (ms, NULL = sem castigo — expira sozinho, sem job:
    // toda leitura trata valor passado como ausente); última atividade
    // registrada (base do prune); data de entrada no grupo; código do
    // convite usado para entrar; aceite das regras (P0-8 — a coluna
    // nasceu preparada na 0027 e o gate vive no Pacote 4); verificação
    // manual (P0-8 — migração 0029): 1 = um admin/moderador marcou o
    // membro como verificado, ignorando o aceite das regras.
    timeoutUntil: integer("timeout_until"),
    lastSeenAt: integer("last_seen_at"),
    joinedAt: integer("joined_at"),
    inviteCode: text("invite_code"),
    rulesAccepted: integer("rules_accepted").notNull().default(0),
    verified: integer("verified").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.id] })],
);

// ---------------------------------------------------------------------------
// Moderação (1.0.16 — migração 0027, P0-2/P0-3).
//
// - `audit_log`: registro de auditoria imutável por grupo — quem fez
//   (actor_id), o quê (action), quando (created_at), motivo (reason),
//   alvo (target_id: id da conta no caso de membro, id do cargo/canal
//   no caso de cargo/canal, código no caso de convite) e detalhes em
//   JSON. Escrito por logAudit() em toda ação de moderação/
//   administração; lido por listAuditLog.
// - `group_bans`: banidos por grupo (PK grupo+usuário). O banido não
//   entra por convite (joinByInvite checa antes de criar a linha).
// ---------------------------------------------------------------------------

export const auditLog = sqliteTable(
  "audit_log",
  {
    id: text("id").primaryKey(),
    groupId: text("group_id").notNull(),
    actorId: text("actor_id").notNull(),
    action: text("action").notNull(),
    targetId: text("target_id"),
    reason: text("reason"),
    details: text("details").notNull().default("{}"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("audit_log_group_created_idx").on(t.groupId, t.createdAt)],
);

export const groupBans = sqliteTable(
  "group_bans",
  {
    groupId: text("group_id").notNull(),
    userId: text("user_id").notNull(),
    reason: text("reason").notNull(),
    bannedBy: text("banned_by").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.userId] })],
);

// ---------------------------------------------------------------------------
// AutoMod + Alertas de Atividade + Ações de Segurança + Lockout de
// comandos (1.0.16 — migração 0028, Pacote 3).
//
// - `automod_rules`: uma regra por grupo — tipo (palavras|spam|link),
//   pattern em JSON (palavras: lista de palavras/frases; spam:
//   entradas "mentions:N" e/ou "repeat:M"; link: lista ignorada —
//   qualquer link dispara), ação (block|warn|timeout),
//   timeout_duration em segundos (só quando action = timeout) e
//   enabled. Checada em sendMessage antes de gravar.
// - `security_actions`: pausas (pause_invites|pause_dms) com prazo
//   (until em ms), motivo, quem criou e resolução (resolved,
//   resolved_by, resolved_note, resolved_at). A pausa ativa barra
//   joinByInvite (convites) e sendPv entre não-amigos (DMs).
// - `command_overrides`: permissão por comando de aplicativo como
//   exceção às permissões gerais — por grupo, por comando e por alvo
//   (cargo, membro ou @everyone), allow 1/0. Resolvida em
//   runAppCommand; o dono/admin nunca se tranca (bypass na resolução
//   + rejeição na gravação).
// ---------------------------------------------------------------------------

export const automodRules = sqliteTable(
  "automod_rules",
  {
    id: text("id").primaryKey(),
    groupId: text("group_id").notNull(),
    name: text("name").notNull(),
    type: text("type").notNull(),
    pattern: text("pattern").notNull().default("[]"),
    action: text("action").notNull().default("block"),
    timeoutDuration: integer("timeout_duration"),
    enabled: integer("enabled").notNull().default(1),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("automod_rules_group_idx").on(t.groupId)],
);

export const securityActions = sqliteTable(
  "security_actions",
  {
    id: text("id").primaryKey(),
    groupId: text("group_id").notNull(),
    type: text("type").notNull(),
    until: integer("until").notNull(),
    reason: text("reason").notNull().default(""),
    createdBy: text("created_by").notNull(),
    createdAt: integer("created_at").notNull(),
    resolved: integer("resolved").notNull().default(0),
    resolvedBy: text("resolved_by"),
    resolvedNote: text("resolved_note"),
    resolvedAt: integer("resolved_at"),
  },
  (t) => [index("security_actions_group_idx").on(t.groupId, t.createdAt)],
);

export const commandOverrides = sqliteTable(
  "command_overrides",
  {
    id: text("id").primaryKey(),
    commandId: text("command_id").notNull(),
    groupId: text("group_id").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id").notNull(),
    allow: integer("allow").notNull().default(1),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("command_overrides_unique").on(t.commandId, t.groupId, t.targetType, t.targetId),
  ],
);

// ---------------------------------------------------------------------------
// Regras do servidor + níveis de verificação (1.0.16 — migração 0029,
// Pacote 4, P0-8/P0-9).
//
// - `server_rules`: as regras do grupo, em ordem (position, 0-based,
//   máx. 16 — o limite do Discord), cada uma com até 500 chars.
//   Enquanto o grupo tem ≥1 regra, o gate de aceite vale: quem não
//   aceitou nem foi verificado manualmente não envia mensagem, não
//   reage e não manda DM a membros do grupo (ver actions.ts /
//   requireRulesAccepted). Sem regra, não há gate — o grupo funciona
//   como antes.
// - `groups.rules_channel_id` / `groups.verification_level`: ver o
//   comentário na tabela groups. O nível é 0–3 (sem telefone — o
//   FinFo não verifica telefone; adaptação documentada em actions.ts).
// - `members.verified`: verificação manual — o admin/moderador marcou
//   o membro como verificado e o aceite das regras deixa de ser
//   exigido para ele.
// ---------------------------------------------------------------------------

export const serverRules = sqliteTable(
  "server_rules",
  {
    id: text("id").primaryKey(),
    groupId: text("group_id").notNull(),
    position: integer("position").notNull().default(0),
    text: text("text").notNull(),
  },
  (t) => [index("server_rules_group_idx").on(t.groupId)],
);

// ---------------------------------------------------------------------------
// Emojis personalizados do servidor (1.0.16 — migração 0031, Pacote 7,
// P1-13): gestão (upload, nome, listar, excluir) sem paywall. A imagem
// é guardada como data URL (máx. 256 KB, validado na action — o mesmo
// limite do Discord para emoji). O USO no chat (:nome:) é 1.1.0.
// ---------------------------------------------------------------------------

export const customEmojis = sqliteTable(
  "custom_emojis",
  {
    id: text("id").primaryKey(),
    groupId: text("group_id").notNull(),
    name: text("name").notNull(),
    imageUrl: text("image_url").notNull(),
    createdBy: text("created_by"),
    createdAt: integer("created_at").notNull().default(0),
  },
  (t) => [
    index("custom_emojis_group_idx").on(t.groupId),
    uniqueIndex("custom_emojis_group_name_idx").on(t.groupId, t.name),
  ],
);

// ---------------------------------------------------------------------------
// PACOTE 9 da 1.0.16 (migração 0033): Onboarding, webhooks, palco,
// solicitação de entrada.
//
// - `onboarding_questions` / `onboarding_answers`: perguntas de
//   personalização — cada RESPOSTA atribui canais e/ou cargos
//   (channel_ids / role_ids em JSON). A pergunta carrega
//   ask_before_join, allow_multiple e required. As respostas dadas
//   por cada conta vivem em `onboarding_responses` (PK
//   grupo+conta+pergunta; answer_ids em JSON).
// - `webhooks`: webhook de um grupo — nome, canal, avatar e o token
//   (único) que compõe a URL POST /webhooks/:id/:token. O token é o
//   segredo: quem tem a URL publica no canal.
// - `stage_speakers` / `stage_hand_raises`: oradores do palco e mãos
//   levantadas (PK sala+conta). O tópico, o ao-vivo e o liga/desliga
//   de pedidos vivem em rooms (stage_topic / stage_live /
//   stage_requests_enabled).
// - `join_questions` / `join_requests`: perguntas e pedidos de
//   entrada quando groups.join_mode = 'request' (answers em JSON;
//   status pending|approved|rejected; reviewed_by).
// ---------------------------------------------------------------------------

export const onboardingQuestions = sqliteTable(
  "onboarding_questions",
  {
    id: text("id").primaryKey(),
    groupId: text("group_id").notNull(),
    question: text("question").notNull(),
    askBeforeJoin: integer("ask_before_join").notNull().default(1),
    allowMultiple: integer("allow_multiple").notNull().default(0),
    required: integer("required").notNull().default(0),
    position: integer("position").notNull().default(0),
    createdAt: integer("created_at").notNull().default(0),
  },
  (t) => [index("onboarding_questions_group_idx").on(t.groupId)],
);

export const onboardingAnswers = sqliteTable(
  "onboarding_answers",
  {
    id: text("id").primaryKey(),
    questionId: text("question_id").notNull(),
    label: text("label").notNull(),
    emoji: text("emoji").notNull().default(""),
    channelIds: text("channel_ids").notNull().default("[]"),
    roleIds: text("role_ids").notNull().default("[]"),
    position: integer("position").notNull().default(0),
  },
  (t) => [index("onboarding_answers_question_idx").on(t.questionId)],
);

export const onboardingResponses = sqliteTable(
  "onboarding_responses",
  {
    groupId: text("group_id").notNull(),
    userId: text("user_id").notNull(),
    questionId: text("question_id").notNull(),
    answerIds: text("answer_ids").notNull().default("[]"),
    createdAt: integer("created_at").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.userId, t.questionId] })],
);

export const webhooks = sqliteTable(
  "webhooks",
  {
    id: text("id").primaryKey(),
    groupId: text("group_id").notNull(),
    channelId: text("channel_id").notNull(),
    name: text("name").notNull(),
    avatar: text("avatar"),
    token: text("token").notNull(),
    createdBy: text("created_by"),
    createdAt: integer("created_at").notNull().default(0),
  },
  (t) => [
    index("webhooks_group_idx").on(t.groupId),
    uniqueIndex("webhooks_token_unique").on(t.token),
  ],
);

export const stageSpeakers = sqliteTable(
  "stage_speakers",
  {
    roomId: text("room_id").notNull(),
    userId: text("user_id").notNull(),
    createdAt: integer("created_at").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.roomId, t.userId] })],
);

export const stageHandRaises = sqliteTable(
  "stage_hand_raises",
  {
    roomId: text("room_id").notNull(),
    userId: text("user_id").notNull(),
    createdAt: integer("created_at").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.roomId, t.userId] })],
);

export const joinQuestions = sqliteTable(
  "join_questions",
  {
    id: text("id").primaryKey(),
    groupId: text("group_id").notNull(),
    question: text("question").notNull(),
    position: integer("position").notNull().default(0),
    createdAt: integer("created_at").notNull().default(0),
  },
  (t) => [index("join_questions_group_idx").on(t.groupId)],
);

export const joinRequests = sqliteTable(
  "join_requests",
  {
    id: text("id").primaryKey(),
    groupId: text("group_id").notNull(),
    userId: text("user_id").notNull(),
    answers: text("answers").notNull().default("[]"),
    status: text("status").notNull().default("pending"),
    reviewedBy: text("reviewed_by"),
    createdAt: integer("created_at").notNull().default(0),
    reviewedAt: integer("reviewed_at"),
  },
  (t) => [index("join_requests_group_status_idx").on(t.groupId, t.status)],
);

// ---------------------------------------------------------------------------
// PACOTE 10 da 1.0.16 (migração 0034): modelos de servidor (P1-9).
//
// - `server_templates`: um modelo pertence a UM grupo (group_id) e
//   guarda um snapshot JSON com categorias, salas, cargos e
//   permissões (por canal e por categoria). Não guarda membros,
//   mensagens nem convites — o grupo novo nasce vazio, só com a
//   estrutura. `source_hash` é o hash da estrutura atual do grupo no
//   momento da criação/sincronização: quando o original muda, o hash
//   diverge e o modelo fica "desatualizado" até sincronizar.
// ---------------------------------------------------------------------------

export const serverTemplates = sqliteTable(
  "server_templates",
  {
    id: text("id").primaryKey(),
    groupId: text("group_id").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    snapshot: text("snapshot").notNull().default("{}"),
    sourceHash: text("source_hash").notNull().default(""),
    createdBy: text("created_by"),
    createdAt: integer("created_at").notNull().default(0),
    updatedAt: integer("updated_at").notNull().default(0),
  },
  (t) => [index("server_templates_group_idx").on(t.groupId)],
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
  // Tipos de canal (1.0.16 — migração 0026, P0-15): text | announcement
  // | forum | voice | stage. Por enquanto só estrutura: o canal de
  // anúncio nasce com sendMessages negado para @everyone (via
  // room_overrides); a UI de fórum fica para a 1.1.0.
  type: text("type").notNull().default("text"),
  // Modo lento (1.0.16 — migração 0026, P0-10): cooldown em segundos
  // por usuário (0 = desligado). Só o campo aqui; a checagem em
  // sendMessage e a UI ficam para o pacote do P0-10.
  slowmodeSeconds: integer("slowmode_seconds").notNull().default(0),
  // Canal com spoiler (1.0.16 — migração 0026, P1-7): só a flag aqui;
  // o aviso/opt-in fica para o pacote do P1-7.
  isSpoiler: integer("is_spoiler").notNull().default(0),
  // Permissões sincronizadas com a categoria (1.0.16 — migração 0026,
  // P0-7): 1 = o canal herda as permissões da categoria e é atualizado
  // quando ela muda; 0 = divergiu (editar as permissões do canal
  // desmarca). Sem categoria, o valor não significa nada.
  permissionsSynced: integer("permissions_synced").notNull().default(1),
  // Assunto do canal + restrição de idade (1.0.16 — migração 0030,
  // Pacote 6): o "Assunto do canal" do modal de edição (máx. 1024
  // chars) e a 3ª opção de "Visibilidade do conteúdo". O gate de idade
  // em si não existe no FinFo — o campo fica pronto para quando houver.
  topic: text("topic"),
  isAgeRestricted: integer("is_age_restricted").notNull().default(0),
  // Palco (1.0.16 — migração 0033, Pacote 9, P1-3): tópico exibido no
  // topo da lista de canais quando ao vivo, se o palco está ao vivo e
  // se os pedidos para falar estão ligados. Oradores e mãos
  // levantadas vivem em stage_speakers / stage_hand_raises.
  stageTopic: text("stage_topic"),
  stageLive: integer("stage_live").notNull().default(0),
  stageRequestsEnabled: integer("stage_requests_enabled").notNull().default(1),
});

// ---------------------------------------------------------------------------
// Permissões por canal (1.0.16 — migração 0026, P0-1/P0-7).
//
// - `room_overrides`: sobrescritas de UM canal — por cargo (target_id =
//   id do cargo, ou "@everyone" para o cargo de todos) ou por membro
//   (target_id = id da conta). allow/deny são JSON com listas de chaves
//   de ROLE_PERMISSIONS (ver actions.ts / resolveChannelPermissions).
// - `category_overrides`: as mesmas sobrescritas, mas da CATEGORIA.
//   Um canal sincronizado (rooms.permissions_synced = 1) herda uma
//   CÓPIA delas: ao mudar a categoria, a cópia é propagada; ao editar
//   o canal, ele desmarca a sincronização e ignora a categoria. O
//   resolver (actions.ts) lê SÓ a lista do canal — a categoria é o
//   modelo, não uma camada aplicada por cima (é assim no Discord: o
//   canal divergente não acompanha a categoria).
// ---------------------------------------------------------------------------

export const roomOverrides = sqliteTable(
  "room_overrides",
  {
    id: text("id").primaryKey(),
    roomId: text("room_id").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id").notNull(),
    allow: text("allow").notNull().default("[]"),
    deny: text("deny").notNull().default("[]"),
  },
  (t) => [uniqueIndex("room_overrides_room_target_unique").on(t.roomId, t.targetType, t.targetId)],
);

export const categoryOverrides = sqliteTable(
  "category_overrides",
  {
    id: text("id").primaryKey(),
    categoryId: text("category_id").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id").notNull(),
    allow: text("allow").notNull().default("[]"),
    deny: text("deny").notNull().default("[]"),
  },
  (t) => [uniqueIndex("category_overrides_category_target_unique").on(t.categoryId, t.targetType, t.targetId)],
);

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
  // Tópico de canal (1.0.16 — PACOTE 8, migração 0032): NULL = mensagem
  // da sala; preenchido = mensagem dentro do tópico. A lista da sala
  // filtra thread_id IS NULL.
  threadId: text("thread_id"),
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
  // Polimento P1-6 (1.0.16 — PACOTE 8, migração 0032): tipo do evento
  // (voice|stage|external), capa e local ("Em outro lugar").
  kind: text("kind").notNull().default("voice"),
  coverImage: text("cover_image"),
  location: text("location"),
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

// Tópicos de canal (1.0.16 — PACOTE 8, migração 0032): um tópico
// pertence a um grupo + uma sala de texto. `private` = só moderadores
// e convidados (thread_members) veem; `archived` = fechado (só
// leitura); `lastActivityAt` alimenta a ordenação e o "Ativo pela
// última vez em" do painel de tópicos.
export const channelThreads = sqliteTable(
  "channel_threads",
  {
    id: text("id").primaryKey(),
    groupId: text("group_id").notNull(),
    roomId: text("room_id").notNull(),
    name: text("name").notNull(),
    private: integer("private").notNull().default(0),
    createdBy: text("created_by").notNull(),
    createdByName: text("created_by_name").notNull(),
    lastActivityAt: integer("last_activity_at").notNull().default(0),
    archived: integer("archived").notNull().default(0),
    createdAt: integer("created_at").notNull().default(0),
  },
  (t) => [index("channel_threads_group_room_idx").on(t.groupId, t.roomId)],
);

export const threadMembers = sqliteTable(
  "thread_members",
  {
    threadId: text("thread_id").notNull(),
    userId: text("user_id").notNull(),
    joinedAt: integer("joined_at").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.threadId, t.userId] })],
);

// Mensagens favoritadas por usuário (1.0.16 — PACOTE 8): alimenta a
// aba Favoritos da Caixa de Entrada. `kind` = "room" | "pv".
export const messageFavorites = sqliteTable(
  "message_favorites",
  {
    userId: text("user_id").notNull(),
    kind: text("kind").notNull(),
    messageId: integer("message_id").notNull(),
    createdAt: integer("created_at").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.kind, t.messageId] })],
);

// Lembretes de mensagem (1.0.16 — PACOTE 8): sem job — o vencimento
// é verificado na leitura (listReminders devolve `due: true` quando
// remindAt passou).
export const messageReminders = sqliteTable(
  "message_reminders",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    kind: text("kind").notNull(),
    messageId: integer("message_id").notNull(),
    text: text("text").notNull(),
    remindAt: integer("remind_at").notNull(),
    createdAt: integer("created_at").notNull().default(0),
  },
  (t) => [index("message_reminders_user_idx").on(t.userId)],
);

export const groupFolders = sqliteTable("group_folders", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  name: text("name").notNull(),
  sort: integer("sort").notNull().default(0),
  createdAt: integer("created_at").notNull(),
  // Cor da pasta (1.0.16 — migração 0034, Pacote 10, P1-16): hex
  // (#rrggbb) ou NULL = sem cor (o cinza padrão do trilho).
  color: text("color"),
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
    // Supressão de pings de cargo (1.0.16 — migração 0033, Pacote 9,
    // P1-8): 1 = menções a cargos (e @everyone/@here) não entram na
    // aba Menções da Caixa de Entrada deste grupo. Menção direta
    // (@nome) continua notificando.
    suppressRoleMentions: integer("suppress_role_mentions").notNull().default(0),
    // Colapso de categorias sincronizado (1.0.16 — migração 0034,
    // Pacote 10, P1-17): JSON com os ids das categorias que o usuário
    // deixou recolhidas NESTE grupo. O estado vive no servidor (não
    // só no localStorage) e chega no getState — outro cliente mostra
    // o mesmo colapso. Vazio = tudo expandido.
    collapsedCategories: text("collapsed_categories").notNull().default("[]"),
  },
  (t) => [primaryKey({ columns: [t.userId, t.groupId] })],
);

export const userRoomSettings = sqliteTable(
  "user_room_settings",
  {
    userId: text("user_id").notNull(),
    roomId: text("room_id").notNull(),
    muted: integer("muted").notNull().default(0),
    // Opt-in do canal com spoiler (1.0.16 — migração 0033, Pacote 9,
    // P1-7): 1 = o usuário já viu o aviso "Este canal pode conter
    // spoilers" e entrou. 0 = o cliente mostra o aviso na primeira
    // visita e não renderiza o conteúdo antes do opt-in.
    spoilerOptIn: integer("spoiler_opt_in").notNull().default(0),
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
