// Menus de contexto estilo Discord (1.0.6): componente base reutilizável
// (posição fixa com clamp na viewport, submenus ao passar o mouse,
// separadores, linhas com checkbox/slider, item de perigo) + os três
// menus de botão direito do FinFo (usuário, servidor e sala).
//
// O visual segue o menu de mensagem existente em App.tsx (surface-2,
// borda forte, sombra, itens com hover branco/10).
import { useEffect, useState, type ReactNode } from "react";

// ---------------------------------------------------------------------------
// Primitivas
// ---------------------------------------------------------------------------

export type MenuPos = { x: number; y: number };

export function clampMenuPos(x: number, y: number, width: number, height: number): { left: number; top: number } {
  return {
    left: Math.max(8, Math.min(x, window.innerWidth - width)),
    top: Math.max(8, Math.min(y, window.innerHeight - height)),
  };
}

export function ContextMenuShell({
  x,
  y,
  width = 264,
  estimatedHeight = 420,
  label,
  onClose,
  children,
}: {
  x: number;
  y: number;
  width?: number;
  estimatedHeight?: number;
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const pos = clampMenuPos(x, y, width, estimatedHeight);
  return (
    <>
      <button type="button" aria-label="Fechar menu" className="fixed inset-0 z-40 cursor-default" onClick={onClose} />
      <div
        className="fixed z-50 rounded-xl bg-[var(--surface-2)] border border-[var(--border-strong)] shadow-2xl p-1.5 space-y-0.5 max-h-[80vh] overflow-y-auto custom-scroll"
        style={{ left: pos.left, top: pos.top, width }}
        role="menu"
        aria-label={label}
      >
        {children}
      </div>
    </>
  );
}

export function CtxItem({
  onClick,
  danger,
  disabled,
  children,
}: {
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className={`w-full text-left px-3 py-2 rounded-lg text-sm ${danger ? "text-rose-300 hover:bg-rose-500/15" : "hover:bg-white/10"} disabled:opacity-50`}
    >
      {children}
    </button>
  );
}

export function CtxSep() {
  return <div className="border-t border-[var(--border)] my-1" aria-hidden="true" />;
}

export function CtxCaption({ children }: { children: ReactNode }) {
  return <p className="px-3 pt-1.5 pb-0.5 text-[11px] text-[var(--dim)] leading-relaxed">{children}</p>;
}

export function CtxCheck({
  checked,
  onToggle,
  children,
}: {
  checked: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitemcheckbox"
      aria-checked={checked}
      onClick={onToggle}
      className="w-full text-left px-3 py-2 rounded-lg text-sm hover:bg-white/10 flex items-center gap-2"
    >
      <span className={`w-4 h-4 rounded border flex items-center justify-center text-[11px] shrink-0 ${checked ? "bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-ink)]" : "border-[var(--border-strong)]"}`}>
        {checked ? "✓" : ""}
      </span>
      <span className="min-w-0">{children}</span>
    </button>
  );
}

export function CtxSlider({
  label,
  value,
  min = 0,
  max = 200,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  onChange: (v: number) => void;
}) {
  return (
    <div className="px-3 py-2" role="menuitem" aria-label={label}>
      <p className="text-xs font-bold truncate">
        {label}: {value}%
      </p>
      <input
        type="range"
        min={min}
        max={max}
        step={5}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={label}
        className="w-full mt-1.5"
      />
    </div>
  );
}

export function CtxSub({
  label,
  openLeft,
  children,
}: {
  label: ReactNode;
  openLeft?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button
        type="button"
        role="menuitem"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="w-full text-left px-3 py-2 rounded-lg text-sm hover:bg-white/10 flex items-center justify-between gap-2"
      >
        <span className="min-w-0">{label}</span>
        <span className="text-[var(--dim)] shrink-0">{openLeft ? "‹" : "›"}</span>
      </button>
      {open && (
        <div
          className={`absolute top-0 z-50 w-60 rounded-xl bg-[var(--surface-2)] border border-[var(--border-strong)] shadow-2xl p-1.5 space-y-0.5 max-h-[70vh] overflow-y-auto custom-scroll ${openLeft ? "right-full mr-1" : "left-full ml-1"}`}
          role="menu"
        >
          {children}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tipos mínimos que os menus precisam (estruturais: Member/Group do App
// são atribuíveis; os campos novos vêm do contrato com o servidor).
// ---------------------------------------------------------------------------

export type MenuMember = {
  id: string;
  name: string;
  userId: string | null;
  friendNickname?: string | null;
  note?: string | null;
};

export type MenuActivity = {
  id: string;
  name: string;
  appName: string;
  description: string;
};

export type MenuGroupRef = { id: string; name: string; icon: string };

export type MenuVoiceRoomRef = { id: string; name: string };

/** Cargo do servidor para o submenu "Cargos" (1.0.13, item 7). */
export type MenuRole = { id: string; name: string; color: string; position: number };

// ---------------------------------------------------------------------------
// Menu de usuário
// ---------------------------------------------------------------------------

export function UserContextMenu({
  x,
  y,
  member,
  isSelf,
  isFriend,
  isAdmin,
  canMoveVoice,
  inVoiceRoomId,
  voiceRooms,
  activities,
  myGroups,
  volume,
  userMuted,
  soundMuted,
  videoHidden,
  isBlocked,
  isIgnored,
  onClose,
  onRequestStream,
  onProfile,
  onMention,
  onMessage,
  onStartCall,
  onEditNote,
  onEditFriendNickname,
  onVolumeChange,
  onToggleUserMute,
  onToggleSoundMute,
  onToggleVideoHidden,
  onEditServerNickname,
  onLaunchActivity,
  onOpenDevPortal,
  onOpenActivities,
  onInviteToGroup,
  onUnfriend,
  onToggleIgnore,
  onToggleBlock,
  onMoveVoice,
  onEditServerProfile,
  onCopyId,
  roles,
  memberRoleIds,
  myHighestRolePosition,
  canManageRoles,
  onToggleRole,
  canKick,
  canBan,
  canTimeout,
  isTimedOut,
  onKick,
  onBan,
  onTimeout,
  onRemoveTimeout,
}: {
  x: number;
  y: number;
  member: MenuMember;
  isSelf: boolean;
  isFriend: boolean;
  /** Sou admin do grupo atual (para "Alterar apelido"). */
  isAdmin: boolean;
  /** Admin/tag-editor e o alvo está na voz (para "Mover para..."). */
  canMoveVoice: boolean;
  inVoiceRoomId: string | null;
  voiceRooms: MenuVoiceRoomRef[];
  activities: MenuActivity[];
  myGroups: MenuGroupRef[];
  /** Volume individual atual (0–200, chave = nome de exibição da voz). */
  volume: number;
  userMuted: boolean;
  soundMuted: boolean;
  videoHidden: boolean;
  isBlocked: boolean;
  isIgnored: boolean;
  onClose: () => void;
  onRequestStream: () => void;
  onProfile: () => void;
  onMention: () => void;
  onMessage: () => void;
  onStartCall: () => void;
  onEditNote: () => void;
  onEditFriendNickname: () => void;
  onVolumeChange: (v: number) => void;
  onToggleUserMute: () => void;
  onToggleSoundMute: () => void;
  onToggleVideoHidden: () => void;
  onEditServerNickname: () => void;
  onLaunchActivity: (a: MenuActivity) => void;
  onOpenDevPortal: () => void;
  onOpenActivities: () => void;
  onInviteToGroup: (groupId: string) => void;
  onUnfriend: () => void;
  onToggleIgnore: () => void;
  onToggleBlock: () => void;
  onMoveVoice: (roomId: string | null) => void;
  onEditServerProfile: () => void;
  /** Copia o ID estável da conta (1.0.13, item 5); sem conta, ausente. */
  onCopyId?: () => void;
  /** Cargos do servidor, ordenados por posição (1.0.13, item 7). */
  roles: MenuRole[];
  /** Cargos que o membro já tem. */
  memberRoleIds: string[];
  /** Posição do meu cargo mais alto (menor = mais alto); null = sem
      linha de membro (admin do app) ou sem cargo. Hierarquia 1.0.14:
      cargos no nível ou acima dele ficam travados. */
  myHighestRolePosition?: number | null;
  /** Posso gerenciar cargos (manageRoles ou admin). */
  canManageRoles: boolean;
  /** Marca/desmarca um cargo no membro. */
  onToggleRole: (roleId: string) => void;
  /** Moderação (1.0.16 — P0-3/P0-4): só aparecem as ações que o
      usuário pode executar (o servidor reforça permissão +
      hierarquia). Sem nenhuma, a seção nem renderiza. */
  canKick?: boolean;
  canBan?: boolean;
  canTimeout?: boolean;
  /** O membro já está em castigo (mostra "Remover castigo"). */
  isTimedOut?: boolean;
  onKick?: () => void;
  onBan?: () => void;
  onTimeout?: () => void;
  onRemoveTimeout?: () => void;
}) {
  // Nome sem o sufixo de cargo ("(Fundador)" não aparece na interface,
  // 1.0.14 — o selo de fundador vive no cartão de perfil).
  const stripSuffix = (n: string) => {
    const i = n.indexOf(" (");
    return (i >= 0 ? n.slice(0, i) : n).trim();
  };
  const displayName = member.friendNickname ?? stripSuffix(member.name);
  const firstName = displayName.split(" ")[0];
  const openLeft = x > window.innerWidth - 560;
  return (
    <ContextMenuShell x={x} y={y} label={`Opções de ${displayName}`} onClose={onClose} estimatedHeight={560}>
      {isSelf ? (
        <>
          <CtxItem onClick={onProfile}>👤 Perfil</CtxItem>
          <CtxItem onClick={onEditServerProfile}>✏️ Editar perfil por servidor</CtxItem>
          {/* ID estável da conta (1.0.13, item 5): copiar, estilo Discord. */}
          {onCopyId && (
            <>
              <CtxSep />
              <CtxItem onClick={onCopyId}>🆔 Copiar meu ID</CtxItem>
            </>
          )}
        </>
      ) : (
        <>
          <CtxItem onClick={onRequestStream}>🖥️ Pedir para transmitir</CtxItem>
          <CtxItem onClick={onProfile}>👤 Perfil</CtxItem>
          <CtxItem onClick={onMention}>@ Mencionar</CtxItem>
          <CtxItem onClick={onMessage}>💬 Mensagem</CtxItem>
          <CtxItem onClick={onStartCall}>📞 Iniciar chamada</CtxItem>
          <CtxSep />
          <CtxItem onClick={onEditNote}>📝 Adicionar nota</CtxItem>
          <CtxItem onClick={onEditFriendNickname}>🏷️ Adicionar apelido de amigo</CtxItem>
          <CtxSep />
          <CtxSlider label={`Volume de ${firstName}`} value={volume} onChange={onVolumeChange} />
          <CtxCheck checked={userMuted} onToggle={onToggleUserMute}>
            🔇 Silenciar
          </CtxCheck>
          <CtxCheck checked={soundMuted} onToggle={onToggleSoundMute}>
            🔕 Silenciar efeitos sonoros
          </CtxCheck>
          <CtxCheck checked={videoHidden} onToggle={onToggleVideoHidden}>
            📵 Desativar vídeo
          </CtxCheck>
          <CtxCaption>Oculta a câmera e a transmissão de tela desta pessoa para você.</CtxCaption>
          <CtxSep />
          {isAdmin && <CtxItem onClick={onEditServerNickname}>✏️ Alterar apelido</CtxItem>}
          {/* Cargos (1.0.13, item 7): marcar/desmarcar os cargos do membro.
              Só aparece para quem gerencia cargos; o cargo Admin só pode
              ser atribuído/removido pelo admin do grupo ou do app (o
              servidor reforça — ver requireAdminForTag). */}
          {canManageRoles && (
            <CtxSub label="🏷️ Cargos" openLeft={openLeft}>
              {roles.length === 0 ? (
                <CtxCaption>Nenhum cargo neste servidor.</CtxCaption>
              ) : (
                [...roles]
                  .sort((a, b) => a.position - b.position)
                  .map((r) => {
                    const has = memberRoleIds.includes(r.id);
                    // Travado: o cargo Admin só para o admin; e a
                    // hierarquia (1.0.14) trava os cargos no nível ou
                    // acima do meu cargo mais alto. O servidor reforça.
                    const adminLocked = r.name === "Admin" && !isAdmin;
                    const hierarchyLocked = myHighestRolePosition != null && r.position <= myHighestRolePosition;
                    const locked = adminLocked || hierarchyLocked;
                    const label = (
                      <span className="flex items-center gap-2 min-w-0">
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: r.color }} aria-hidden="true" />
                        <span className="truncate">{r.name}</span>
                        {locked && <span className="text-[11px] text-[var(--dim)] shrink-0">{adminLocked ? "· só o admin" : "· acima do seu cargo"}</span>}
                      </span>
                    );
                    return locked ? (
                      <CtxItem key={r.id} disabled onClick={() => undefined}>
                        <span className="flex items-center gap-2">
                          <span className="w-4 text-center text-[11px] shrink-0">{has ? "✓" : ""}</span>
                          {label}
                        </span>
                      </CtxItem>
                    ) : (
                      <CtxCheck key={r.id} checked={has} onToggle={() => onToggleRole(r.id)}>
                        {label}
                      </CtxCheck>
                    );
                  })
              )}
            </CtxSub>
          )}
          <CtxSub label="🎮 Apps" openLeft={openLeft}>
            {activities.length === 0 ? (
              <>
                <CtxItem onClick={onOpenDevPortal}>Nenhum app instalado neste grupo</CtxItem>
                <CtxItem onClick={onOpenActivities}>Ver Activities</CtxItem>
              </>
            ) : (
              <>
                {activities.map((a) => (
                  <CtxItem key={a.id} onClick={() => onLaunchActivity(a)}>
                    🎮 {a.name}
                  </CtxItem>
                ))}
                <CtxSep />
                <CtxItem onClick={onOpenDevPortal}>🧑‍💻 Portal do Desenvolvedor</CtxItem>
              </>
            )}
          </CtxSub>
          {/* Moderação (1.0.16 — P0-3/P0-4): só as ações permitidas
              aparecem; as demais nem são oferecidas (o servidor reforça
              permissão + hierarquia, e nunca o dono nem a si mesmo). */}
          {(canKick || canBan || canTimeout) && (
            <>
              <CtxSep />
              {canTimeout && (
                isTimedOut ? (
                  <CtxItem onClick={() => onRemoveTimeout?.()}>⏱️ Remover castigo</CtxItem>
                ) : (
                  <CtxItem onClick={() => onTimeout?.()}>⏱️ Castigar…</CtxItem>
                )
              )}
              {canKick && <CtxItem onClick={() => onKick?.()}>🚪 Expulsar</CtxItem>}
              {canBan && <CtxItem onClick={() => onBan?.()}>🔨 Banir…</CtxItem>}
            </>
          )}
          <CtxSub label="➕ Convidar para o servidor" openLeft={openLeft}>
            {myGroups.length === 0 ? (
              <CtxCaption>Você não tem grupos para convidar.</CtxCaption>
            ) : (
              myGroups.map((g) => (
                <CtxItem key={g.id} onClick={() => onInviteToGroup(g.id)}>
                  {g.icon} {g.name}
                </CtxItem>
              ))
            )}
          </CtxSub>
          {canMoveVoice && (
            <CtxSub label="↔️ Mover para..." openLeft={openLeft}>
              {voiceRooms.map((r) => (
                <CtxItem key={r.id} onClick={() => onMoveVoice(r.id)} disabled={inVoiceRoomId === r.id}>
                  🔊 {r.name}
                  {inVoiceRoomId === r.id ? " ✓" : ""}
                </CtxItem>
              ))}
              <CtxSep />
              <CtxItem danger onClick={() => onMoveVoice(null)}>
                🔌 Desconectar da voz
              </CtxItem>
            </CtxSub>
          )}
          <CtxSep />
          {isFriend && (
            <CtxItem onClick={onUnfriend}>💔 Desfazer amizade</CtxItem>
          )}
          <CtxItem onClick={onToggleIgnore}>{isIgnored ? "👁️ Deixar de ignorar" : "🙈 Ignorar"}</CtxItem>
          <CtxItem danger onClick={onToggleBlock}>
            {isBlocked ? "🔓 Desbloquear" : "🚫 Bloquear"}
          </CtxItem>
          {/* ID estável da conta (1.0.13, item 5): copiar, estilo Discord. */}
          {onCopyId && (
            <>
              <CtxSep />
              <CtxItem onClick={onCopyId}>🆔 Copiar ID do usuário</CtxItem>
            </>
          )}
        </>
      )}
    </ContextMenuShell>
  );
}

// ---------------------------------------------------------------------------
// Menu do servidor/grupo
// ---------------------------------------------------------------------------

export type GroupMenuInfo = {
  id: string;
  name: string;
  icon: string;
  inviteCode: string;
  mutedUntil: number | null;
  notifications: "all" | "mentions" | "none";
  hideMutedChannels: boolean;
  memberCount: number;
};

export function GroupContextMenu({
  x,
  y,
  group,
  canOpenServerSettings,
  folders,
  currentFolderId,
  onClose,
  onMarkRead,
  onCopyInvite,
  onSetMute,
  onSetNotifications,
  onToggleHideMuted,
  onServerSettings,
  onPrivacySettings,
  onEditServerProfile,
  onCreateChannel,
  onCreateCategory,
  onCreateEvent,
  onMoveToFolder,
  onCreateFolder,
  onReport,
  onLeave,
  onCopyInfo,
  onOpenHub,
}: {
  x: number;
  y: number;
  group: GroupMenuInfo;
  canOpenServerSettings: boolean;
  folders: { id: string; name: string }[];
  currentFolderId: string | null;
  onClose: () => void;
  onMarkRead: () => void;
  onCopyInvite: () => void;
  onSetMute: (mutedUntil: number | null) => void;
  onSetNotifications: (level: "all" | "mentions" | "none") => void;
  onToggleHideMuted: () => void;
  onServerSettings: () => void;
  onPrivacySettings: () => void;
  onEditServerProfile: () => void;
  onCreateChannel: () => void;
  onCreateCategory: () => void;
  onCreateEvent: () => void;
  onMoveToFolder: (folderId: string | null) => void;
  onCreateFolder: () => void;
  onReport: () => void;
  onLeave: () => void;
  onCopyInfo: (what: "id" | "name" | "invite" | "members") => void;
  // Central do Servidor (1.0.16 — Pacote 10, P1-18).
  onOpenHub: () => void;
}) {
  const openLeft = x > window.innerWidth - 560;
  const now = Date.now();
  const isMuted = group.mutedUntil !== null && group.mutedUntil > now;
  const muteUntilLabel =
    group.mutedUntil !== null && group.mutedUntil > now
      ? new Date(group.mutedUntil).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
      : null;
  const DURATIONS: { label: string; ms: number | null }[] = [
    { label: "15 minutos", ms: 15 * 60_000 },
    { label: "1 hora", ms: 60 * 60_000 },
    { label: "8 horas", ms: 8 * 60 * 60_000 },
    { label: "24 horas", ms: 24 * 60 * 60_000 },
    // "Até eu reativar": sem duração no contrato (mutedUntil é um
    // timestamp ou null) — usa 10 anos como "indefinido" prático.
    { label: "Até eu reativar", ms: 10 * 365 * 24 * 60 * 60_000 },
  ];
  return (
    <ContextMenuShell x={x} y={y} label={`Opções do servidor ${group.name}`} onClose={onClose} estimatedHeight={560}>
      <CtxItem onClick={onMarkRead}>✓ Marcar como lida</CtxItem>
      <CtxItem onClick={onOpenHub}>🏠 Central do Servidor</CtxItem>
      <CtxItem onClick={onCopyInvite}>🔗 Convidar para o servidor</CtxItem>
      <CtxSub label={`🔇 Silenciar servidor${isMuted ? " ✓" : ""}`} openLeft={openLeft}>
        {isMuted && <CtxCaption>Silenciado até {muteUntilLabel}.</CtxCaption>}
        {DURATIONS.map((d) => (
          <CtxItem key={d.label} onClick={() => onSetMute(Date.now() + (d.ms ?? 0))}>
            {d.label}
          </CtxItem>
        ))}
        <CtxSep />
        <CtxItem onClick={() => onSetMute(null)}>{isMuted ? "🔊 Ativar som" : "🔊 Ativar som ✓"}</CtxItem>
      </CtxSub>
      <CtxSub label="🔔 Config. de notificação" openLeft={openLeft}>
        {(
          [
            ["all", "Todas as mensagens"],
            ["mentions", "Somente menções"],
            ["none", "Nada"],
          ] as const
        ).map(([level, label]) => (
          <CtxItem key={level} onClick={() => onSetNotifications(level)}>
            {label}
            {group.notifications === level ? " ✓" : ""}
          </CtxItem>
        ))}
      </CtxSub>
      <CtxCheck checked={group.hideMutedChannels} onToggle={onToggleHideMuted}>
        🙈 Ocultar canais silenciados
      </CtxCheck>
      <CtxSep />
      {canOpenServerSettings && <CtxItem onClick={onServerSettings}>⚙️ Config. do servidor</CtxItem>}
      <CtxItem onClick={onPrivacySettings}>🔒 Config. de privacidade</CtxItem>
      <CtxItem onClick={onEditServerProfile}>✏️ Editar perfil por servidor</CtxItem>
      {canOpenServerSettings && (
        <>
          <CtxItem onClick={onCreateChannel}>＋ Criar canal</CtxItem>
          <CtxItem onClick={onCreateCategory}>📁 Criar categoria</CtxItem>
        </>
      )}
      <CtxItem onClick={onCreateEvent}>📅 Criar evento</CtxItem>
      <CtxSub label="📂 Mover para..." openLeft={openLeft}>
        {folders.map((f) => (
          <CtxItem key={f.id} onClick={() => onMoveToFolder(f.id)}>
            📁 {f.name}
            {currentFolderId === f.id ? " ✓" : ""}
          </CtxItem>
        ))}
        <CtxItem onClick={onCreateFolder}>＋ Criar pasta</CtxItem>
        <CtxSep />
        <CtxItem onClick={() => onMoveToFolder(null)}>Remover da pasta</CtxItem>
      </CtxSub>
      <CtxSep />
      <CtxItem onClick={onReport}>🚩 Denunciar servidor</CtxItem>
      <CtxItem danger onClick={onLeave}>
        🚪 Sair do servidor
      </CtxItem>
      <CtxSub label="📋 Copiar informações do servidor" openLeft={openLeft}>
        <CtxItem onClick={() => onCopyInfo("id")}>Copiar ID do servidor</CtxItem>
        <CtxItem onClick={() => onCopyInfo("name")}>Copiar nome</CtxItem>
        <CtxItem onClick={() => onCopyInfo("invite")}>Copiar link de convite</CtxItem>
        <CtxItem onClick={() => onCopyInfo("members")}>Copiar número de membros</CtxItem>
      </CtxSub>
    </ContextMenuShell>
  );
}

// ---------------------------------------------------------------------------
// Menu da sala
// ---------------------------------------------------------------------------

export type RoomMenuInfo = {
  id: string;
  name: string;
  muted: boolean;
  categoryId: string | null;
};

export function RoomContextMenu({
  x,
  y,
  room,
  canManage,
  categories,
  onClose,
  onEdit,
  onDelete,
  onToggleMute,
  onMarkRead,
  onSetCategory,
  onCopyId,
}: {
  x: number;
  y: number;
  room: RoomMenuInfo;
  canManage: boolean;
  categories: { id: string; name: string }[];
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onToggleMute: () => void;
  onMarkRead: () => void;
  onSetCategory: (categoryId: string | null) => void;
  onCopyId: () => void;
}) {
  const openLeft = x > window.innerWidth - 560;
  return (
    <ContextMenuShell x={x} y={y} label={`Opções da sala ${room.name}`} onClose={onClose} estimatedHeight={320}>
      <CtxItem onClick={onEdit}>✎ Editar sala</CtxItem>
      {canManage && (
        <CtxItem danger onClick={onDelete}>
          🗑️ Excluir sala
        </CtxItem>
      )}
      <CtxItem onClick={onToggleMute}>{room.muted ? "🔊 Ativar som da sala" : "🔇 Silenciar sala"}</CtxItem>
      <CtxItem onClick={onMarkRead}>✓ Marcar como lida</CtxItem>
      <CtxSub label="📁 Mover para categoria" openLeft={openLeft}>
        {categories.map((c) => (
          <CtxItem key={c.id} onClick={() => onSetCategory(c.id)}>
            {c.name}
            {room.categoryId === c.id ? " ✓" : ""}
          </CtxItem>
        ))}
        <CtxSep />
        <CtxItem onClick={() => onSetCategory(null)}>
          Sem categoria
          {room.categoryId === null ? " ✓" : ""}
        </CtxItem>
      </CtxSub>
      <CtxItem onClick={onCopyId}>🆔 Copiar ID da sala</CtxItem>
    </ContextMenuShell>
  );
}

// ---------------------------------------------------------------------------
// Menu da pasta (cabeçalho da pasta no trilho)
// ---------------------------------------------------------------------------

export function FolderContextMenu({
  x,
  y,
  folderName,
  color,
  onClose,
  onRename,
  onDelete,
  onSetColor,
  onMarkRead,
}: {
  x: number;
  y: number;
  folderName: string;
  color: string | null;
  onClose: () => void;
  onRename: () => void;
  onDelete: () => void;
  // Cor da pasta + marcar como lida (1.0.16 — Pacote 10, P1-16).
  onSetColor: (color: string | null) => void;
  onMarkRead: () => void;
}) {
  // Paleta de cores da pasta (mesma ideia do Discord: cor identifica a
  // pasta no trilho). "Sem cor" volta ao cinza padrão.
  const COLORS = ["#f43f5e", "#f59e0b", "#22c55e", "#38bdf8", "#a78bfa", "#ec4899"];
  return (
    <ContextMenuShell x={x} y={y} label={`Opções da pasta ${folderName}`} onClose={onClose} estimatedHeight={260}>
      <CtxItem onClick={onRename}>✏️ Renomear pasta</CtxItem>
      <CtxItem onClick={onMarkRead}>✓ Marcar pasta como lida</CtxItem>
      <CtxSep />
      <CtxCaption>🎨 Cor da pasta</CtxCaption>
      <div className="flex gap-1.5 px-3 py-1.5 flex-wrap">
        {COLORS.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => onSetColor(c)}
            title={`Cor ${c}`}
            aria-label={`Cor da pasta ${c}`}
            className={`w-6 h-6 rounded-full border-2 ${color === c ? "border-white" : "border-transparent"}`}
            style={{ backgroundColor: c }}
          />
        ))}
        <button
          type="button"
          onClick={() => onSetColor(null)}
          title="Sem cor"
          aria-label="Remover cor da pasta"
          className={`w-6 h-6 rounded-full border-2 ${color === null ? "border-white" : "border-white/30"} bg-[var(--surface-3)] text-[10px]`}
        >
          ✕
        </button>
      </div>
      <CtxSep />
      <CtxItem danger onClick={onDelete}>
        🗑️ Excluir pasta
      </CtxItem>
    </ContextMenuShell>
  );
}

// ---------------------------------------------------------------------------
// Menu da categoria (cabeçalho da categoria na lista de salas)
// ---------------------------------------------------------------------------

export function CategoryContextMenu({
  x,
  y,
  categoryName,
  onClose,
  onRename,
  onDelete,
}: {
  x: number;
  y: number;
  categoryName: string;
  onClose: () => void;
  onRename: () => void;
  onDelete: () => void;
}) {
  return (
    <ContextMenuShell x={x} y={y} label={`Opções da categoria ${categoryName}`} onClose={onClose} estimatedHeight={160}>
      <CtxItem onClick={onRename}>✏️ Renomear categoria</CtxItem>
      <CtxItem danger onClick={onDelete}>
        🗑️ Excluir categoria
      </CtxItem>
    </ContextMenuShell>
  );
}
