// Telas de configuração e outras que quase nunca abrem. Ficam num arquivo à
// parte, baixado só no primeiro uso, para o app abrir mais leve.
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FIELDS } from "./fields";
import { api, type ApiResponse } from "./api";
import { type StreamFocus, type StreamFps, type StreamResolution } from "./livekit";
import { createRnnoiseChain, type RnnoiseChain } from "./audio/noise-chain";
import { closeWindow, isDesktopApp, isScreenSourceId, setAlwaysOnTop, type CaptureSource } from "./desktop";
import { DEFAULT_AVATARS, defaultAvatarLabel, defaultAvatarUrlForUser, resolveAvatarUrl } from "./avatars";
import { NameGlowEditor } from "./name-themes";
import { BannerPicker, ProfileBanner } from "./profile-banner";
import { IconClose } from "./icons";
import { loadLiveKit, MAX_USER_PHOTO_BYTES, userPhotoTooBigError, readFileAsDataURL, downscalePhoto, inputCls, btnPrimary, Modal, btnGhost, copyText, isImageIcon, ROLE_PERMISSION_LABELS, ROLE_PERMISSION_LABEL_BY_KEY, copyToClipboard, SESSION_KEY, readStoredStreamQuality, STREAM_RESOLUTIONS, STREAM_FPS_OPTIONS, STREAM_FOCUS_OPTIONS, GroupIcon, AvatarBadge, baseMemberName, formatMessageTime, VOICE_CUE_SOUNDS, CopyId, type Group, type ChannelOverrideDraft, type CapturePickerState, type StreamQuality, type VoiceApi, type SettingsTab, type AccountInfo, type UpdateStatus, type State } from "./App";


// ---------------------------------------------------------------------------
// AvatarPicker: foto ou GIF do usuário + avatares padrão do FinFo.
// Usado em Minha Conta. O valor é "default:<id>", data URL ou link — o
// servidor valida (setAvatar). Salvar é responsabilidade do pai (onSave).
// ---------------------------------------------------------------------------
function AvatarPicker({
  value,
  onSave,
  saving,
}: {
  value: string | null;
  onSave: (avatarUrl: string) => void;
  saving: boolean;
}) {
  const [draft, setDraft] = useState(value ?? "");
  const [error, setError] = useState("");
  useEffect(() => {
    setDraft(value ?? "");
  }, [value]);
  const previewSrc = resolveAvatarUrl(draft || null);
  const chosenDefault = defaultAvatarLabel(draft || null);

  const onAvatarFile = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Escolha um arquivo de imagem (foto ou GIF).");
      return;
    }
    if (file.size > MAX_USER_PHOTO_BYTES) {
      setError(userPhotoTooBigError(file, "uma foto ou GIF"));
      return;
    }
    try {
      const data = file.type === "image/gif" ? await readFileAsDataURL(file) : await downscalePhoto(file);
      if (!data) throw new Error("read");
      setDraft(data);
      setError("");
    } catch {
      setError("Não consegui ler essa imagem.");
    }
  };

  return (
    <section className="space-y-3" aria-label="Foto de avatar">
      <div className="flex items-center gap-3">
        {previewSrc ? (
          <img src={previewSrc} alt="Prévia do avatar" className="w-14 h-14 rounded-xl object-cover border border-[var(--border)] shrink-0" />
        ) : (
          <span className="w-14 h-14 rounded-xl bg-[var(--surface-3)] border border-[var(--border)] flex items-center justify-center text-2xl shrink-0" aria-hidden="true">
            🖼️
          </span>
        )}
        <div className="min-w-0">
          <p className="text-sm font-semibold">🖼️ Sua foto de avatar</p>
          <p className="text-[11px] text-[var(--dim)] mt-0.5 leading-relaxed">
            Aparece no lugar do peão no chat, na lista de membros e no seu perfil. Foto ou GIF animado de até 10 MB — os dois são gratuitos.
          </p>
          {chosenDefault && <p className="text-[11px] text-[var(--accent-soft)] mt-0.5">Avatar padrão escolhido: {chosenDefault}.</p>}
        </div>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <label className="px-3 py-2 rounded-xl bg-white/5 border border-[var(--border)] text-xs font-semibold cursor-pointer hover:bg-white/10">
          📷 Enviar foto ou GIF
          <input
            type="file"
            accept="image/*"
            className="hidden"
            aria-label="Enviar foto ou GIF de avatar"
            onChange={(e) => {
              void onAvatarFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
        <input
          {...FIELDS.setAvatar.avatarUrl}
          value={draft.startsWith("data:") || draft.startsWith("/media/") || draft.startsWith("default:") ? "" : draft}
          onChange={(e) => {
            setDraft(e.target.value);
            setError("");
          }}
          type="url"
          placeholder="…ou cole o link da imagem/GIF"
          aria-label="Link da foto ou GIF de avatar"
          className={`${inputCls} flex-1 min-w-[180px]`}
        />
        {draft && (
          <button type="button" onClick={() => setDraft("")} className="px-2 py-1 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs" aria-label="Remover foto de avatar">
            Remover
          </button>
        )}
      </div>
      {error && <p className="text-[11px] text-rose-300">{error}</p>}

      <div>
        <p className="text-xs font-bold text-[var(--dim)] mb-2">Avatares padrão — toque para escolher:</p>
        <div className="grid grid-cols-5 gap-2">
          {DEFAULT_AVATARS.map((a) => {
            const active = draft === `default:${a.id}`;
            return (
              <button
                key={a.id}
                type="button"
                aria-pressed={active}
                aria-label={`Avatar padrão ${a.label}`}
                title={a.label}
                onClick={() => {
                  setDraft(`default:${a.id}`);
                  setError("");
                }}
                className={`aspect-square rounded-xl overflow-hidden border-2 transition ${active ? "border-[var(--accent)] ring-2 ring-[var(--accent)]/40" : "border-transparent hover:border-white/40"}`}
              >
                <img src={a.url} alt={a.label} className="w-full h-full object-cover" />
              </button>
            );
          })}
        </div>
      </div>

      <button
        type="button"
        disabled={saving || draft.trim() === (value ?? "")}
        onClick={() => onSave(draft.trim())}
        className={`${btnPrimary} disabled:opacity-50 disabled:cursor-not-allowed`}
        aria-label="Salvar foto de avatar"
      >
        {saving ? "Salvando…" : "💾 Salvar avatar"}
      </button>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Portal do Desenvolvedor (Fase 1 da Plataforma de Desenvolvedores):
// aplicações, client_id/segredo, redirect URIs, scopes, token do bot e
// link de instalação do bot. Segredos e token do bot aparecem em claro
// UMA vez (no retorno da criação/regeneração) — depois, só regenerando.
// ---------------------------------------------------------------------------
type DevApp = ApiResponse<typeof api, "listDevApps">["apps"][number];

const DEV_SCOPE_INFO: { id: string; label: string; desc: string }[] = [
  { id: "identify", label: "identify", desc: "Ver o perfil básico (nome de usuário e nome de exibição)." },
  { id: "groups.read", label: "groups.read", desc: "Ver a lista dos grupos do usuário." },
  { id: "groups.join", label: "groups.join", desc: "Adicionar o usuário a grupos (só com consentimento)." },
  { id: "messages.read", label: "messages.read", desc: "Ler mensagens das salas dos grupos do usuário." },
  { id: "messages.write", label: "messages.write", desc: "Enviar mensagens em nome do usuário." },
  { id: "members.read", label: "members.read", desc: "Ver a lista de membros dos grupos do usuário." },
  { id: "bot", label: "bot", desc: "Adicionar o bot desta aplicação a um grupo (vira um membro do grupo)." },
];

export function DeveloperPortal({
  sessionToken,
  groups,
  onClose,
  notify,
}: {
  sessionToken: string;
  groups: { id: string; name: string; icon: string }[];
  onClose: () => void;
  notify: (m: string) => void;
}) {
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [editName, setEditName] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [newRedirectUri, setNewRedirectUri] = useState("");
  const [secretOnce, setSecretOnce] = useState<string | null>(null);
  const [botTokenOnce, setBotTokenOnce] = useState<string | null>(null);
  const [confirmRegen, setConfirmRegen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [inviteGroupId, setInviteGroupId] = useState("");
  const [inviteScopes, setInviteScopes] = useState<string[]>(["identify", "bot"]);
  // Activities (Fase 4): nome + URL da página web da atividade.
  const [newActivityName, setNewActivityName] = useState("");
  const [newActivityUrl, setNewActivityUrl] = useState("");
  const [newActivityDesc, setNewActivityDesc] = useState("");

  const appsQuery = useQuery({
    queryKey: ["devApps", sessionToken],
    queryFn: () => api.listDevApps({ token: sessionToken }),
    enabled: Boolean(sessionToken),
  });
  const apps = appsQuery.data?.apps ?? [];
  const selected = apps.find((a) => a.id === selectedId) ?? null;

  const botGroupsQuery = useQuery({
    queryKey: ["botGroups", selectedId, sessionToken],
    queryFn: () => api.listBotGroups({ appId: selectedId ?? "", token: sessionToken }),
    enabled: Boolean(selectedId && sessionToken),
  });

  // Activities da aplicação selecionada (Fase 4).
  const activitiesQuery = useQuery({
    queryKey: ["devActivities", selectedId, sessionToken],
    queryFn: () => api.listDevAppActivities({ appId: selectedId ?? "", token: sessionToken }),
    enabled: Boolean(selectedId && sessionToken),
  });

  const refreshApps = () => {
    void queryClient.invalidateQueries({ queryKey: ["devApps"] });
    void queryClient.invalidateQueries({ queryKey: ["botGroups"] });
    void queryClient.invalidateQueries({ queryKey: ["devActivities"] });
  };

  const createMut = useMutation({
    mutationFn: (args: { name: string; description: string }) =>
      api.createDevApp({ name: args.name, description: args.description || undefined, token: sessionToken }),
    onSuccess: (data) => {
      setSecretOnce(data.clientSecret);
      setSelectedId(data.app.id);
      setNewName("");
      setNewDesc("");
      notify("Aplicação criada — guarde o segredo, ele só aparece uma vez.");
      refreshApps();
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao criar a aplicação."),
  });

  const updateMut = useMutation({
    mutationFn: (args: { appId: string; name?: string; description?: string; redirectUris?: string[] }) =>
      api.updateDevApp({ ...args, token: sessionToken }),
    onSuccess: () => {
      notify("Aplicação atualizada.");
      refreshApps();
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao atualizar."),
  });

  const regenMut = useMutation({
    mutationFn: (appId: string) => api.regenerateDevAppSecret({ appId, token: sessionToken }),
    onSuccess: (data) => {
      setSecretOnce(data.clientSecret);
      setConfirmRegen(false);
      notify("Novo segredo gerado — o antigo parou de funcionar. Guarde este, ele só aparece uma vez.");
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao gerar novo segredo."),
  });

  const botTokenMut = useMutation({
    mutationFn: (appId: string) => api.rotateBotToken({ appId, token: sessionToken }),
    onSuccess: (data) => {
      setBotTokenOnce(data.botToken);
      notify("Novo token do bot gerado — ele só aparece uma vez.");
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao gerar o token do bot."),
  });

  const deleteMut = useMutation({
    mutationFn: (appId: string) => api.deleteDevApp({ appId, token: sessionToken }),
    onSuccess: () => {
      setSelectedId(null);
      setSecretOnce(null);
      setBotTokenOnce(null);
      setConfirmDelete(false);
      notify("Aplicação apagada.");
      refreshApps();
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao apagar."),
  });

  const removeBotMut = useMutation({
    mutationFn: (args: { appId: string; groupId: string }) => api.removeBotFromGroup({ ...args, token: sessionToken }),
    onSuccess: () => {
      notify("Bot removido do grupo.");
      refreshApps();
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao remover o bot."),
  });

  // Activities (Fase 4): registrar (mesmo nome atualiza) e apagar.
  const registerActivityMut = useMutation({
    mutationFn: (args: { appId: string; name: string; description?: string; url: string }) =>
      api.registerDevAppActivity({ ...args, token: sessionToken }),
    onSuccess: () => {
      setNewActivityName("");
      setNewActivityUrl("");
      setNewActivityDesc("");
      notify("Atividade registrada — lance-a pela 🎮 na barra de voz de uma sala onde o bot está instalado.");
      refreshApps();
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao registrar a atividade."),
  });

  const deleteActivityMut = useMutation({
    mutationFn: (args: { appId: string; activityId: string }) => api.deleteDevAppActivity({ ...args, token: sessionToken }),
    onSuccess: () => {
      notify("Atividade apagada.");
      refreshApps();
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao apagar a atividade."),
  });

  const openApp = (app: DevApp) => {
    setSelectedId(app.id);
    setEditName(app.name);
    setEditDesc(app.description);
    setSecretOnce(null);
    setBotTokenOnce(null);
    setConfirmRegen(false);
    setConfirmDelete(false);
    setNewActivityName("");
    setNewActivityUrl("");
    setNewActivityDesc("");
  };

  const toggleInviteScope = (scope: string) => {
    setInviteScopes((cur) => (cur.includes(scope) ? cur.filter((s) => s !== scope) : [...cur, scope]));
  };

  const inviteLink = (() => {
    if (!selected || !inviteGroupId) return "";
    const redirectUri = selected.redirectUris[0];
    if (!redirectUri) return "";
    const params = new URLSearchParams({
      client_id: selected.clientId,
      response_type: "code",
      redirect_uri: redirectUri,
      scope: inviteScopes.join(" "),
      group_id: inviteGroupId,
      session: sessionToken,
      state: `finfo-${Date.now().toString(36)}`,
    });
    return `${window.location.origin}/oauth2/authorize?${params.toString()}`;
  })();

  return (
    <Modal title="🧑‍💻 Portal do Desenvolvedor" onClose={onClose} wide>
      <p className="text-xs text-[var(--dim)] leading-relaxed">
        Crie aplicações com OAuth2 e bots para o FinFo — igual ao modelo de Bots &amp; Apps do Discord, sem sair daqui.
        O segredo do cliente e o token do bot só aparecem uma vez: guarde-os num lugar seguro.
      </p>

      {/* Lista + criação */}
      <div className="space-y-2">
        <h4 className="font-bold text-sm">Minhas aplicações</h4>
        {appsQuery.isPending && <p className="text-xs text-[var(--dim)]">Carregando…</p>}
        {apps.length === 0 && !appsQuery.isPending && (
          <p className="text-xs text-[var(--dim)]">Você ainda não tem aplicações. Crie a primeira abaixo.</p>
        )}
        <div className="space-y-1.5">
          {apps.map((app) => (
            <button
              key={app.id}
              type="button"
              onClick={() => openApp(app)}
              className={`w-full text-left px-3 py-2 rounded-xl border text-sm transition ${selectedId === app.id ? "border-[var(--accent)]/60 bg-white/5" : "border-[var(--border)] hover:bg-white/5"}`}
            >
              <span className="font-semibold block truncate">{app.name}</span>
              <span className="text-xs text-[var(--dim)] mono truncate block">{app.clientId}</span>
            </button>
          ))}
        </div>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!newName.trim()) return;
            createMut.mutate({ name: newName.trim(), description: newDesc.trim() });
          }}
        >
          <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Nome da aplicação" maxLength={80} className={inputCls} aria-label="Nome da aplicação" />
          <input value={newDesc} onChange={(e) => setNewDesc(e.target.value)} placeholder="Descrição (opcional)" maxLength={500} className={inputCls} aria-label="Descrição" />
          <button type="submit" className={btnPrimary} disabled={createMut.isPending || !newName.trim()}>
            + Criar
          </button>
        </form>
      </div>

      {selected && (
        <div className="space-y-4 border-t border-[var(--border)] pt-4">
          {/* Detalhe: nome/descrição */}
          <div className="space-y-2">
            <h4 className="font-bold text-sm">Aplicação</h4>
            <div className="flex gap-2">
              <input value={editName} onChange={(e) => setEditName(e.target.value)} maxLength={80} className={inputCls} aria-label="Nome" />
              <button
                type="button"
                className={btnGhost}
                disabled={updateMut.isPending || editName.trim() === selected.name}
                onClick={() => updateMut.mutate({ appId: selected.id, name: editName.trim() })}
              >
                Salvar nome
              </button>
            </div>
            <div className="flex gap-2">
              <input value={editDesc} onChange={(e) => setEditDesc(e.target.value)} maxLength={500} className={inputCls} aria-label="Descrição" placeholder="Descrição" />
              <button
                type="button"
                className={btnGhost}
                disabled={updateMut.isPending || editDesc === selected.description}
                onClick={() => updateMut.mutate({ appId: selected.id, description: editDesc })}
              >
                Salvar descrição
              </button>
            </div>
            <div className="flex items-center gap-2 text-sm">
              <span className="text-[var(--dim)] shrink-0">Client ID:</span>
              <code className="mono text-xs break-all">{selected.clientId}</code>
              <button type="button" className={`${btnGhost} !py-1 !px-2 text-xs shrink-0`} onClick={() => void copyText(selected.clientId, notify)}>
                📋 Copiar
              </button>
            </div>
          </div>

          {/* Segredo (só aparece uma vez) */}
          <div className="space-y-2">
            <h4 className="font-bold text-sm">Segredo do cliente</h4>
            {secretOnce ? (
              <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 space-y-2">
                <p className="text-xs text-amber-200 leading-relaxed">
                  ⚠️ Este segredo só aparece uma vez. Copie agora — depois desta tela, só gerando um novo.
                </p>
                <div className="flex items-center gap-2">
                  <code className="mono text-xs break-all flex-1">{secretOnce}</code>
                  <button type="button" className={`${btnGhost} !py-1 !px-2 text-xs shrink-0`} onClick={() => void copyText(secretOnce, notify)}>
                    📋 Copiar
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-xs text-[var(--dim)]">O segredo fica guardado só como hash no servidor. Gere um novo para vê-lo (o antigo para de funcionar).</p>
            )}
            {confirmRegen ? (
              <div className="flex gap-2">
                <button type="button" className={btnPrimary} disabled={regenMut.isPending} onClick={() => regenMut.mutate(selected.id)}>
                  Confirmar: gerar novo segredo
                </button>
                <button type="button" className={btnGhost} onClick={() => setConfirmRegen(false)}>
                  Cancelar
                </button>
              </div>
            ) : (
              <button type="button" className={btnGhost} onClick={() => setConfirmRegen(true)}>
                🔑 Mostrar segredo (gerar novo)
              </button>
            )}
          </div>

          {/* Redirect URIs */}
          <div className="space-y-2">
            <h4 className="font-bold text-sm">Redirect URIs</h4>
            <p className="text-xs text-[var(--dim)]">Só estes endereços podem receber o código OAuth2. Use https://… ou http://localhost… (máx. 10).</p>
            <div className="space-y-1.5">
              {selected.redirectUris.map((uri) => (
                <div key={uri} className="flex items-center gap-2 text-sm">
                  <code className="mono text-xs break-all flex-1">{uri}</code>
                  <button
                    type="button"
                    className="text-[var(--dim)] hover:text-white px-2"
                    aria-label={`Remover ${uri}`}
                    onClick={() => updateMut.mutate({ appId: selected.id, redirectUris: selected.redirectUris.filter((u) => u !== uri) })}
                  >
                    ✕
                  </button>
                </div>
              ))}
              {selected.redirectUris.length === 0 && <p className="text-xs text-[var(--dim)]">Nenhum endereço cadastrado — sem ele, o login OAuth2 não funciona.</p>}
            </div>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const uri = newRedirectUri.trim();
                if (!uri || selected.redirectUris.includes(uri)) return;
                updateMut.mutate({ appId: selected.id, redirectUris: [...selected.redirectUris, uri] });
                setNewRedirectUri("");
              }}
            >
              <input value={newRedirectUri} onChange={(e) => setNewRedirectUri(e.target.value)} placeholder="https://seu-app.com/auth/callback" className={inputCls} aria-label="Novo redirect URI" />
              <button type="submit" className={btnGhost} disabled={updateMut.isPending || !newRedirectUri.trim()}>
                + Adicionar
              </button>
            </form>
          </div>

          {/* Scopes */}
          <div className="space-y-2">
            <h4 className="font-bold text-sm">Permissões (scopes) do link de autorização</h4>
            <div className="space-y-1.5">
              {DEV_SCOPE_INFO.map((s) => (
                <label key={s.id} className="flex items-start gap-2 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={inviteScopes.includes(s.id)}
                    onChange={() => toggleInviteScope(s.id)}
                    className="mt-0.5 accent-[var(--accent)]"
                  />
                  <span>
                    <code className="mono text-xs font-semibold">{s.label}</code>
                    <span className="text-[var(--dim)] text-xs block">{s.desc}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>

          {/* Bot: token + instalar + grupos */}
          <div className="space-y-2">
            <h4 className="font-bold text-sm">🤖 Bot</h4>
            {botTokenOnce ? (
              <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 space-y-2">
                <p className="text-xs text-amber-200 leading-relaxed">⚠️ O token do bot só aparece uma vez. Copie agora.</p>
                <div className="flex items-center gap-2">
                  <code className="mono text-xs break-all flex-1">{botTokenOnce}</code>
                  <button type="button" className={`${btnGhost} !py-1 !px-2 text-xs shrink-0`} onClick={() => void copyText(botTokenOnce, notify)}>
                    📋 Copiar
                  </button>
                </div>
              </div>
            ) : (
              <button type="button" className={btnGhost} disabled={botTokenMut.isPending} onClick={() => botTokenMut.mutate(selected.id)}>
                🔑 Novo token do bot
              </button>
            )}
            <div className="space-y-2">
              <label className="text-xs text-[var(--dim)] block" htmlFor="dev-invite-group">
                Instalar o bot num grupo (você precisa ser admin do grupo):
              </label>
              <select
                id="dev-invite-group"
                value={inviteGroupId}
                onChange={(e) => setInviteGroupId(e.target.value)}
                className={inputCls}
              >
                <option value="">Escolha um grupo…</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {isImageIcon(g.icon) ? "🖼️" : g.icon} {g.name}
                  </option>
                ))}
              </select>
              {selected.redirectUris.length === 0 ? (
                <p className="text-xs text-amber-300">Cadastre um Redirect URI acima para gerar o link de instalação.</p>
              ) : inviteLink ? (
                <div className="flex items-center gap-2">
                  <code className="mono text-xs break-all flex-1 bg-black/30 rounded-lg px-2 py-1.5">{inviteLink}</code>
                  <button type="button" className={`${btnGhost} !py-1 !px-2 text-xs shrink-0`} onClick={() => void copyText(inviteLink, notify)}>
                    📋 Copiar link
                  </button>
                </div>
              ) : (
                <p className="text-xs text-[var(--dim)]">Escolha o grupo para gerar o link de instalação do bot.</p>
              )}
            </div>
            <div className="space-y-1.5">
              <h5 className="font-semibold text-xs text-[var(--dim)]">Grupos com o bot instalado</h5>
              {botGroupsQuery.isPending && <p className="text-xs text-[var(--dim)]">Carregando…</p>}
              {(botGroupsQuery.data?.groups ?? []).length === 0 && !botGroupsQuery.isPending && (
                <p className="text-xs text-[var(--dim)]">O bot ainda não está em nenhum grupo.</p>
              )}
              {(botGroupsQuery.data?.groups ?? []).map((g) => (
                <div key={g.id} className="flex items-center gap-2 text-sm">
                  <span>
                    {isImageIcon(g.icon) ? "🖼️" : g.icon} {g.name}
                  </span>
                  <button
                    type="button"
                    className="text-xs text-red-300 hover:text-red-200 px-2"
                    disabled={removeBotMut.isPending}
                    onClick={() => removeBotMut.mutate({ appId: selected.id, groupId: g.id })}
                  >
                    Remover
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Activities (Fase 4): páginas web abertas num iframe dentro do
              FinFo, a partir da barra de voz. A URL precisa ser https://…
              ou http://localhost…; a atividade fala com o FinFo pelo SDK
              (activity-sdk.js, servido em /activity-sdk.js). */}
          <div className="space-y-2">
            <h4 className="font-bold text-sm">🎮 Activities</h4>
            <p className="text-xs text-[var(--dim)] leading-relaxed">
              Registre a página web da atividade. Ela aparece no menu 🎮 da barra de voz das salas dos grupos onde o bot está instalado.
            </p>
            {(activitiesQuery.data?.activities ?? []).length > 0 && (
              <div className="space-y-1.5">
                {(activitiesQuery.data?.activities ?? []).map((a) => (
                  <div key={a.id} className="flex items-center gap-2 text-sm">
                    <span className="min-w-0 flex-1">
                      <span className="font-semibold">🎮 {a.name}</span>{" "}
                      <code className="mono text-xs text-[var(--dim)] break-all">{a.url}</code>
                    </span>
                    <button
                      type="button"
                      className="text-xs text-red-300 hover:text-red-200 px-2 shrink-0"
                      disabled={deleteActivityMut.isPending}
                      onClick={() => deleteActivityMut.mutate({ appId: selected.id, activityId: a.id })}
                    >
                      Remover
                    </button>
                  </div>
                ))}
              </div>
            )}
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!newActivityName.trim() || !newActivityUrl.trim()) return;
                registerActivityMut.mutate({
                  appId: selected.id,
                  name: newActivityName.trim(),
                  description: newActivityDesc.trim() || undefined,
                  url: newActivityUrl.trim(),
                });
              }}
            >
              <input value={newActivityName} onChange={(e) => setNewActivityName(e.target.value)} placeholder="Nome da atividade (ex.: Jogo da Velha)" className={inputCls} aria-label="Nome da atividade" />
              <input value={newActivityUrl} onChange={(e) => setNewActivityUrl(e.target.value)} placeholder="URL da atividade (https://… ou http://localhost…)" className={inputCls} aria-label="URL da atividade" />
              <input value={newActivityDesc} onChange={(e) => setNewActivityDesc(e.target.value)} placeholder="Descrição (opcional)" className={inputCls} aria-label="Descrição da atividade" />
              <button type="submit" className={btnGhost} disabled={registerActivityMut.isPending || !newActivityName.trim() || !newActivityUrl.trim()}>
                + Registrar atividade
              </button>
            </form>
          </div>

          {/* Apagar */}
          <div className="border-t border-[var(--border)] pt-3">
            {confirmDelete ? (
              <div className="flex gap-2 items-center">
                <span className="text-xs text-red-300">Apagar a aplicação e tudo ligado a ela (códigos, tokens, bots)?</span>
                <button type="button" className="bg-red-500 text-white font-semibold rounded-xl px-3 py-1.5 text-xs" disabled={deleteMut.isPending} onClick={() => deleteMut.mutate(selected.id)}>
                  Apagar
                </button>
                <button type="button" className={btnGhost} onClick={() => setConfirmDelete(false)}>
                  Cancelar
                </button>
              </div>
            ) : (
              <button type="button" className="text-xs text-red-300 hover:text-red-200" onClick={() => setConfirmDelete(true)}>
                🗑️ Apagar aplicação
              </button>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

export function RoomForm({
  group,
  room,
  initialType,
  canDelete,
  onCancel,
  onSave,
  onDelete,
}: {
  group: Group;
  room: Group["rooms"][number] | null;
  initialType: "text" | "voice";
  canDelete: boolean;
  onCancel: () => void;
  onSave: (args: { name: string; isPrivate: boolean; type: "text" | "announcement" | "forum" | "voice" | "stage" }) => void;
  onDelete: () => void;
}) {
  const [name, setName] = useState(room?.name ?? "");
  // 1.0.16 (P0-15): tipo do canal. A UI de fórum fica para a 1.1.0 —
  // aqui só a escolha do tipo na criação/edição; o anúncio já nasce
  // com Enviar mensagens negado para @everyone (servidor).
  const [type, setType] = useState<"text" | "announcement" | "forum" | "voice" | "stage">(room?.type ?? initialType);
  const [isPrivate, setIsPrivate] = useState(room?.isPrivate ?? false);
  const [error, setError] = useState("");
  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (!name.trim()) {
          setError("Informe o nome do canal.");
          return;
        }
        onSave({ name, isPrivate: room ? false : isPrivate, type });
      }}
      className="space-y-3"
    >
      <div>
        <label htmlFor="room-name" className="block text-xs text-[var(--dim)] mb-1">Nome do canal</label>
        <input id="room-name" {...FIELDS.saveRoom.name} value={name} onChange={(e) => setName(e.target.value)} type="text" placeholder="novo-canal" className={inputCls} />
        {error && <p className="text-xs text-rose-300 mt-1">{error}</p>}
      </div>
      <div>
        <label htmlFor="room-type" className="block text-xs text-[var(--dim)] mb-1">Tipo de canal</label>
        <select
          id="room-type"
          value={type}
          onChange={(e) => setType(e.target.value as "text" | "announcement" | "forum" | "voice" | "stage")}
          className={inputCls}
        >
          <option value="text">Texto</option>
          <option value="announcement">Anúncios (só quem tem permissão posta)</option>
          {room?.type === "forum" && <option value="forum">Fórum</option>}
          <option value="voice">Voz</option>
          <option value="stage">Palco</option>
        </select>
      </div>
      <div className="p-3 rounded-xl border border-[var(--border)] bg-black/30 space-y-2.5">
        <label className="flex items-center justify-between cursor-pointer gap-3">
          <span>
            <span className="block text-xs font-bold">🔒 Canal privado</span>
            <span className="block text-[11px] text-[var(--dim)]">{room ? "A privacidade é editada em Editar canal > Permissões (cargos e membros)." : "Só membros e cargos selecionados poderão ver este canal. Libere em Editar canal > Permissões depois de criar."}</span>
          </span>
          <input type="checkbox" checked={isPrivate} disabled={Boolean(room)} onChange={(e) => setIsPrivate(e.target.checked)} className="w-4 h-4 shrink-0" aria-label="Canal privado" />
        </label>
      </div>
      <div className="flex items-center justify-between pt-2">
        {room && canDelete ? (
          <button type="button" onClick={onDelete} className="px-3 py-2 rounded-xl bg-rose-500/15 text-rose-300 border border-rose-500/30 text-xs hover:bg-rose-500/25">
            Excluir canal
          </button>
        ) : (
          <span />
        )}
        <div className="flex items-center gap-2">
          <button type="button" onClick={onCancel} className={btnGhost}>Cancelar</button>
          <button type="submit" className={btnPrimary}>Salvar canal</button>
        </div>
      </div>
    </form>
  );
}

// Os 7 grupos de permissões do Discord (inspecao §12 — tela de
// criação/edição de cargo), com as chaves do modelo do Pacote 1
// mapeadas. Chave que não estiver em nenhum grupo cai em "Outras
// permissões" (nada some da tela). Mapeamento honesto, sem inventar:
// - "Alterar/Gerenciar apelidos" do Discord não existe no FinFo
//   (apelido por servidor é livre) — fora da lista.
// - "Usar atividades" / "Utilize Aplicativos Externos" (canal) não
//   existem no FinFo — só useApplicationCommands.
// - "Gerenciar permissões" do canal vive dentro de manageChannels.
const ROLE_PERMISSION_GROUPS: { title: string; keys: string[]; note?: string }[] = [
  { title: "Permissões gerais do servidor", keys: ["viewChannel", "manageChannels", "manageRoles", "manageExpressions", "viewAuditLog", "manageWebhooks", "manageGroup", "viewAnalytics"] },
  { title: "Permissões da assinatura", keys: ["createInvite", "kick", "ban", "timeout"] },
  {
    title: "Permissões de canal de texto",
    keys: ["sendMessages", "sendMessagesInThreads", "createPublicThreads", "createPrivateThreads", "embedLinks", "attachFiles", "addReactions", "useExternalEmojis", "useExternalStickers", "mentionEveryone", "mentionRoles", "manageMessages", "pinMessages", "bypassSlowmode", "manageThreads", "readMessageHistory", "sendTTSMessages", "sendVoiceMessages", "createPolls"],
  },
  { title: "Permissões de canal de voz", keys: ["connect", "speak", "video", "useSoundboard", "useVoiceActivity", "prioritySpeaker", "muteMembers", "deafenMembers", "moveMembers"] },
  { title: "Permissões de Aplicativos", keys: ["useApplicationCommands"] },
  { title: "Permissões de eventos", keys: ["manageEvents"] },
  { title: "Permissões avançadas", keys: ["administrator"], note: "Com Administrador, o cargo tem todas as permissões e ignora qualquer restrição de canal — igual ao dono do grupo." },
];
const ROLE_PERMISSION_GROUPED_KEYS = new Set(ROLE_PERMISSION_GROUPS.flatMap((g) => g.keys));
const ROLE_PERMISSION_OTHER_KEYS = ROLE_PERMISSION_LABELS.map((p) => p.key).filter((k) => !ROLE_PERMISSION_GROUPED_KEYS.has(k));

// Grupos de permissões do modal de edição do canal (inspecao §14 —
// "Editar canal" > Permissões): só as chaves que valem por canal.
// Texto/anúncio/fórum usam os 4 primeiros grupos; voz/palco, o de voz.
const CHANNEL_PERMISSION_GROUPS: { title: string; keys: string[] }[] = [
  { title: "Permissões gerais do canal", keys: ["viewChannel", "manageChannels", "manageWebhooks"] },
  { title: "Permissões da assinatura", keys: ["createInvite"] },
  {
    title: "Permissões de canal de texto",
    keys: ["sendMessages", "sendMessagesInThreads", "createPublicThreads", "createPrivateThreads", "embedLinks", "attachFiles", "addReactions", "useExternalEmojis", "useExternalStickers", "mentionEveryone", "manageMessages", "pinMessages", "bypassSlowmode", "manageThreads", "readMessageHistory", "sendTTSMessages", "sendVoiceMessages", "createPolls"],
  },
  { title: "Permissões de canal de voz", keys: ["connect", "speak", "video", "useSoundboard", "useVoiceActivity", "prioritySpeaker", "muteMembers", "deafenMembers", "moveMembers"] },
  { title: "Permissões de Aplicativos", keys: ["useApplicationCommands"] },
];

type RoleRow = Group["roles"][number];

// Cores padrão do Discord para cargos (20 amostras da tela de edição).
const ROLE_COLOR_SWATCHES = [
  "#1ABC9C", "#2ECC71", "#3498DB", "#9B59B6", "#E91E63",
  "#F1C40F", "#E67E22", "#E74C3C", "#95A5A6", "#607D8B",
  "#11806A", "#1F8B4C", "#206694", "#71368A", "#AD1457",
  "#C27C0E", "#A84300", "#992D22", "#979C9F", "#546E7A",
];
const ROLE_DEFAULT_COLOR = "#99aab5";
type RoleEditorTab = "display" | "permissions" | "links" | "members";

export function RoleManager({
  group,
  canManage,
  onCreate,
  onUpdate,
  onDelete,
  onReorder,
  onSetPermissions,
  onSetEveryonePermissions,
  onAssign,
  onViewAsRoles,
}: {
  group: Group;
  canManage: boolean;
  onCreate: (args: { name: string; color: string; hoist: boolean; mentionable: boolean; permissions: Record<string, boolean> }) => void;
  onUpdate: (args: { roleId: string; name?: string; color?: string; hoist?: boolean; mentionable?: boolean }) => void;
  onDelete: (roleId: string) => void;
  onReorder: (roleIds: string[]) => void;
  onSetPermissions: (roleId: string, permissions: Record<string, boolean>) => void;
  onSetEveryonePermissions: (permissions: string[]) => void;
  onAssign: (args: { memberId: string; roleId: string; assign: boolean }) => void;
  onViewAsRoles: (roleIds: string[]) => void;
}) {
  const [search, setSearch] = useState("");
  const [everyoneDraft, setEveryoneDraft] = useState<string[] | null>(null);
  const [editor, setEditor] = useState<null | { mode: "create" } | { mode: "edit"; role: RoleRow }>(null);
  const [menuRoleId, setMenuRoleId] = useState<string | null>(null);
  // Arrastar (reordenação): os ids vivem em refs, não em state — os
  // handlers de drag precisam do valor ATUAL mesmo quando os eventos
  // chegam em rajada (sem re-render entre eles); o state só alimenta
  // o estilo (opacidade/borda) da linha arrastada.
  const dragIdRef = useRef<string | null>(null);
  const dropIndexRef = useRef<number | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [everyoneOpen, setEveryoneOpen] = useState(false);
  const [previewPickerOpen, setPreviewPickerOpen] = useState(false);
  const [previewPicked, setPreviewPicked] = useState<string[]>([]);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const sorted = [...group.roles].sort((a, b) => a.position - b.position);
  const memberCount = (roleId: string) => group.members.filter((m) => m.roleIds.includes(roleId)).length;
  // Hierarquia (1.0.14, regra do Discord): meu cargo mais alto (menor
  // position). Cargos no nível ou acima dele são travados para mim — o
  // servidor reforça; aqui só somem os botões. null = sem linha de
  // membro (admin do app, fantasma): sem trava. O dono tem o Admin na
  // posição 0, então só o próprio Admin trava para ele (e o Admin já é
  // intocável por outras regras). Cargos sem permissão nenhuma (o VIP)
  // não contam para a hierarquia — mesmo critério do servidor.
  const me = group.members.find((m) => m.isSelf);
  const myRolePositions = (group.roles ?? [])
    .filter((r) => me?.roleIds.includes(r.id) && (r.name === "Admin" || Object.keys(r.permissions ?? {}).length > 0))
    .map((r) => r.position);
  const myHighestPosition = myRolePositions.length > 0 ? Math.min(...myRolePositions) : null;
  const iAmAdmin =
    group.isAdmin === true ||
    (me === undefined && myHighestPosition === null) ||
    (group.roles ?? []).some((r) => me?.roleIds.includes(r.id) && r.permissions["administrator"] === true);
  // Admin/dono edita qualquer cargo (inclusive a cor/hoist do Admin).
  const locked = (r: RoleRow) => !iAmAdmin && myHighestPosition !== null && r.position <= myHighestPosition;
  const filtered = sorted.filter((r) => r.name.toLowerCase().includes(search.trim().toLowerCase()));
  const applyDrop = (targetIndex: number) => {
    const dragId = dragIdRef.current;
    if (!dragId) return;
    const from = sorted.findIndex((r) => r.id === dragId);
    if (from === -1) return;
    const next = [...sorted];
    const [moved] = next.splice(from, 1);
    const to = targetIndex > from ? targetIndex - 1 : targetIndex;
    next.splice(Math.max(0, Math.min(next.length, to)), 0, moved!);
    // Não move um cargo travado nem atravessa a trava (o servidor
    // rejeita a reordenação que mexer no topo da hierarquia).
    const lockedCount = sorted.filter((r) => locked(r)).length;
    const atTop = next.slice(0, lockedCount).map((r) => r.id);
    const beforeTop = sorted.slice(0, lockedCount).map((r) => r.id);
    if (JSON.stringify(atTop) !== JSON.stringify(beforeTop)) return;
    onReorder(next.map((r) => r.id));
  };
  if (editor) {
    return (
      <RoleEditor
        group={group}
        role={editor.mode === "edit" ? editor.role : null}
        canManage={canManage}
        iAmAdmin={iAmAdmin}
        locked={editor.mode === "edit" ? locked(editor.role) : false}
        onClose={() => setEditor(null)}
        onCreate={onCreate}
        onUpdate={onUpdate}
        onDelete={(roleId) => {
          onDelete(roleId);
          setEditor(null);
        }}
        onSetPermissions={onSetPermissions}
        onAssign={onAssign}
        onViewAsRoles={onViewAsRoles}
      />
    );
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex-1 min-w-[180px]">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            type="text"
            placeholder="Buscar cargos"
            aria-label="Buscar cargos"
            className="w-full bg-[var(--surface-2)] border border-[var(--border)] rounded-lg px-3 py-1.5 text-xs outline-none"
          />
        </div>
        {canManage && (
          <>
            <button type="button" onClick={() => setPreviewPickerOpen((v) => !v)} aria-expanded={previewPickerOpen} className={btnGhost + " text-xs px-3 py-1.5"} title="Ver o servidor como se você só tivesse os cargos escolhidos">
              👁 Ver como…
            </button>
            <button type="button" onClick={() => setEditor({ mode: "create" })} className="bg-[#5865F2] hover:bg-[#4752C4] text-white font-semibold rounded-xl px-4 py-1.5 text-xs transition">
              Criar cargo
            </button>
          </>
        )}
      </div>
      {previewPickerOpen && canManage && (
        <div className="p-3 rounded-xl bg-black/30 border border-[var(--border)] space-y-2">
          <p className="text-xs font-bold">Ver servidor como um cargo</p>
          <p className="text-[11px] text-[var(--dim)]">Escolha um ou mais cargos para pré-visualizar o servidor como se você só tivesse eles. Só visualização — nada muda no servidor.</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {sorted.map((r) => (
              <label key={r.id} className="flex items-center gap-1.5 text-xs text-[var(--dim)] cursor-pointer">
                <input type="checkbox" checked={previewPicked.includes(r.id)} onChange={(e) => setPreviewPicked((v) => (e.target.checked ? [...v, r.id] : v.filter((x) => x !== r.id)))} />
                <span className="w-2.5 h-2.5 rounded-full" style={{ background: r.color }} aria-hidden="true" />
                {r.name}
              </label>
            ))}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                onViewAsRoles(previewPicked);
                setPreviewPickerOpen(false);
              }}
              className={btnPrimary + " text-xs px-3 py-1.5"}
            >
              Ativar visualização
            </button>
            <button type="button" onClick={() => setPreviewPickerOpen(false)} className={btnGhost + " text-xs px-3 py-1.5"}>Cancelar</button>
          </div>
        </div>
      )}
      {!canManage && (
        <p className="text-xs text-[var(--dim)] p-3 rounded-xl bg-black/30 border border-[var(--border)]">
          Só o admin ou quem tem a permissão de gerenciar cargos pode criar ou editar cargos — você pode ver os cargos do grupo abaixo.
        </p>
      )}
      <p className="text-[11px] text-[var(--dim)]">Os membros usam a cor do cargo mais alto que eles possuem nesta lista. Arraste os cargos para reordenar.</p>

      {/* @everyone — "Permissões padrão" editável, igual ao Discord:
          base de todo membro; cargos somam (OR) e o canal pode
          negar/permitir por cima. Administrador nunca entra aqui. */}
      <div className="p-2.5 rounded-xl bg-black/30 border border-[var(--border)] space-y-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-base" style={{ color: ROLE_DEFAULT_COLOR }} aria-hidden="true">🛡️</span>
          <span className="text-sm font-bold" style={{ color: ROLE_DEFAULT_COLOR }}>Permissões padrão</span>
          <span className="text-[11px] text-[var(--dim)]">@everyone · {group.members.length} {group.members.length === 1 ? "membro" : "membros"}</span>
          <span className="flex-1" />
          <button type="button" onClick={() => { setEveryoneOpen((v) => !v); setEveryoneDraft(null); }} aria-expanded={everyoneOpen} className="px-2 py-0.5 rounded text-xs hover:bg-white/10">
            {everyoneOpen ? "Fechar" : "Editar"}
          </button>
        </div>
        {everyoneOpen && (
          <div className="pt-2 border-t border-[var(--border)] space-y-3">
            <p className="text-[11px] text-[var(--dim)]">Permissões que todo membro tem antes dos cargos. Desligar “Ver canal” aqui esconde os canais de quem não tiver um cargo que permita.</p>
            {ROLE_PERMISSION_GROUPS.map((grp) => (
              <div key={grp.title} className="space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">{grp.title}</p>
                {grp.keys.filter((k) => k !== "administrator").map((k) => {
                  const draft = everyoneDraft ?? group.everyonePermissions ?? [];
                  const checked = draft.includes(k);
                  return (
                    <label key={k} className="flex items-center justify-between gap-3 text-xs py-0.5 cursor-pointer">
                      <span>{ROLE_PERMISSION_LABEL_BY_KEY[k] ?? k}</span>
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={!canManage}
                        aria-label={`@everyone: ${ROLE_PERMISSION_LABEL_BY_KEY[k] ?? k}`}
                        onChange={(e) => setEveryoneDraft(e.target.checked ? [...draft, k] : draft.filter((x) => x !== k))}
                        className="w-4 h-4 shrink-0"
                      />
                    </label>
                  );
                })}
              </div>
            ))}
            {canManage && everyoneDraft !== null && (
              <div className="flex gap-2">
                <button type="button" className={btnPrimary + " text-xs px-3 py-1.5"} onClick={() => { onSetEveryonePermissions(everyoneDraft); setEveryoneDraft(null); }}>
                  Salvar permissões padrão
                </button>
                <button type="button" className={btnGhost + " text-xs px-3 py-1.5"} onClick={() => setEveryoneDraft(null)}>Cancelar</button>
              </div>
            )}
          </div>
        )}
      </div>

      <div
        className="space-y-1.5"
        onDragOver={(e) => {
          if (dragIdRef.current) e.preventDefault();
        }}
        onDrop={(e) => {
          e.preventDefault();
          if (dragIdRef.current) {
            applyDrop(dropIndexRef.current ?? sorted.length);
            dragIdRef.current = null;
            dropIndexRef.current = null;
            setDragId(null);
            setDropIndex(null);
          }
        }}
      >
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Cargos do grupo (o de cima é o mais alto)</p>
        {filtered.map((r, idx) => {
          const isAdminRole = r.name === "Admin";
          const isLocked = locked(r);
          // Com busca ativa a lista é filtrada e os índices não batem
          // com a ordem real — o arrastar só vale na lista completa.
          const draggable = canManage && !isLocked && search.trim() === "";
          return (
            <div
              key={r.id}
              draggable={draggable}
              onDragStart={(e) => {
                if (!draggable) return;
                dragIdRef.current = r.id;
                setDragId(r.id);
                e.dataTransfer.effectAllowed = "move";
              }}
              onDragEnd={() => {
                dragIdRef.current = null;
                dropIndexRef.current = null;
                setDragId(null);
                setDropIndex(null);
              }}
              onDragOver={(e) => {
                if (!dragIdRef.current || dragIdRef.current === r.id) return;
                e.preventDefault();
                e.stopPropagation();
                const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                const idx2 = e.clientY < rect.top + rect.height / 2 ? idx : idx + 1;
                dropIndexRef.current = idx2;
                setDropIndex(idx2);
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (dragIdRef.current) {
                  applyDrop(dropIndexRef.current ?? idx);
                  dragIdRef.current = null;
                  dropIndexRef.current = null;
                  setDragId(null);
                  setDropIndex(null);
                }
              }}
              className={`p-2.5 rounded-xl bg-black/30 border space-y-2 ${dragId === r.id ? "opacity-40" : ""} ${dropIndex === idx ? "border-[var(--accent)]" : "border-[var(--border)]"} ${draggable ? "cursor-grab active:cursor-grabbing" : ""}`}
              title={draggable ? "Arraste para reordenar" : undefined}
            >
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-base" style={{ color: r.color }} aria-hidden="true">🛡️</span>
                <span className="text-sm font-bold" style={{ color: r.color }}>{r.name}</span>
                {r.hoist && <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/5 border border-[var(--border)] text-[var(--dim)]">exibido separadamente</span>}
                <span className="text-[11px] text-[var(--dim)]">
                  {memberCount(r.id)} {memberCount(r.id) === 1 ? "membro" : "membros"}
                </span>
                {isLocked && <span className="text-[11px] text-[var(--dim)]">🔒 acima do seu cargo</span>}
                <span className="flex-1" />
                {canManage && (
                  <span className="flex items-center gap-1 relative">
                    <button type="button" onClick={() => setEditor({ mode: "edit", role: r })} disabled={isLocked} title={isLocked ? "Você só pode gerenciar cargos abaixo do seu cargo mais alto." : "Editar cargo"} aria-label={`Editar o cargo ${r.name}`} className="px-2 py-0.5 rounded text-xs hover:bg-white/10 disabled:opacity-30">
                      ✏️ Editar
                    </button>
                    <button type="button" onClick={() => setMenuRoleId(menuRoleId === r.id ? null : r.id)} aria-label={`Mais opções do cargo ${r.name}`} aria-expanded={menuRoleId === r.id} className="px-2 py-0.5 rounded text-xs hover:bg-white/10">
                      …
                    </button>
                    {menuRoleId === r.id && (
                      <>
                        <button type="button" aria-label="Fechar menu do cargo" className="fixed inset-0 z-40 cursor-default" onClick={() => setMenuRoleId(null)} />
                        <div className="absolute right-0 top-full mt-1 z-50 w-56 rounded-xl bg-[var(--surface-2)] border border-[var(--border-strong)] shadow-2xl p-1.5 space-y-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              setMenuRoleId(null);
                              onViewAsRoles([r.id]);
                            }}
                            className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs hover:bg-white/10"
                          >
                            👁 Ver servidor como este cargo
                          </button>
                          {!isAdminRole && !isLocked &&
                            (confirmDeleteId === r.id ? (
                              <span className="flex items-center gap-2 px-2.5 py-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmDeleteId(null);
                                    setMenuRoleId(null);
                                    onDelete(r.id);
                                  }}
                                  aria-label={`Confirmar apagar o cargo ${r.name}`}
                                  className="text-rose-300 font-bold text-xs hover:text-rose-200"
                                >
                                  Apagar?
                                </button>
                                <button type="button" onClick={() => setConfirmDeleteId(null)} aria-label="Cancelar apagar cargo" className="text-xs hover:text-white">
                                  ✕
                                </button>
                              </span>
                            ) : (
                              <button type="button" onClick={() => setConfirmDeleteId(r.id)} aria-label={`Apagar o cargo ${r.name}`} className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-rose-300 hover:bg-rose-500/15">
                                🗑️ Excluir cargo
                              </button>
                            ))}
                        </div>
                      </>
                    )}
                  </span>
                )}
              </div>
            </div>
          );
        })}
        {filtered.length === 0 && <p className="text-xs text-[var(--dim)]">Nenhum cargo com esse nome.</p>}
      </div>
    </div>
  );
}

// Tela de criação/edição de cargo (inspecao §12): abas Exibição,
// Permissões, Links e Gerenciar membros. Diferente do Discord, o
// FinFo NÃO cria o cargo na hora do clique em "Criar cargo" — o fluxo
// aqui é explícito com salvar (decisão documentada no TEST-REPORT):
// no Discord, o clique cria o cargo na hora sem confirmação, e foi
// assim que nasceu o "novo cargo" no Servidor QA do Allef.
function RoleEditor({
  group,
  role,
  canManage,
  iAmAdmin,
  locked,
  onClose,
  onCreate,
  onUpdate,
  onDelete,
  onSetPermissions,
  onAssign,
  onViewAsRoles,
}: {
  group: Group;
  role: RoleRow | null;
  canManage: boolean;
  iAmAdmin: boolean;
  locked: boolean;
  onClose: () => void;
  onCreate: (args: { name: string; color: string; hoist: boolean; mentionable: boolean; permissions: Record<string, boolean> }) => void;
  onUpdate: (args: { roleId: string; name?: string; color?: string; hoist?: boolean; mentionable?: boolean }) => void;
  onDelete: (roleId: string) => void;
  onSetPermissions: (roleId: string, permissions: Record<string, boolean>) => void;
  onAssign: (args: { memberId: string; roleId: string; assign: boolean }) => void;
  onViewAsRoles: (roleIds: string[]) => void;
}) {
  const isAdminRole = role?.name === "Admin";
  const [tab, setTab] = useState<RoleEditorTab>("display");
  const [name, setName] = useState(role?.name ?? "");
  const [color, setColor] = useState(role?.color ?? ROLE_DEFAULT_COLOR);
  const [style, setStyle] = useState<"solid" | "gradient" | "holographic">("solid");
  const [hoist, setHoist] = useState(role?.hoist ?? false);
  const [mentionable, setMentionable] = useState(role?.mentionable ?? false);
  const [permissions, setPermissions] = useState<Record<string, boolean>>({ ...(role?.permissions ?? {}) });
  const [permSearch, setPermSearch] = useState("");
  const [memberSearch, setMemberSearch] = useState("");
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const readOnly = !canManage || locked;
  const save = () => {
    if (!isAdminRole && !name.trim()) {
      setError("Digite o nome do cargo.");
      return;
    }
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) {
      setError("A cor precisa ser hex (#rrggbb).");
      return;
    }
    setError("");
    if (role) {
      // Uma chamada só com todos os campos: chamadas paralelas
      // devolviam snapshots de estado fora de ordem e a tela
      // "desfazia" a edição até o próximo refetch.
      onUpdate({
        roleId: role.id,
        ...(isAdminRole ? {} : { name: name.trim() }),
        color: color.toLowerCase(),
        hoist,
        mentionable,
      });
      if (!isAdminRole) onSetPermissions(role.id, permissions);
    } else {
      // Cargo novo nasce com tudo desligado (regra do Discord).
      onCreate({ name: name.trim(), color: color.toLowerCase(), hoist, mentionable, permissions });
    }
    onClose();
  };
  const togglePerm = (key: string, checked: boolean) =>
    setPermissions((v) => ({ ...v, [key]: checked }));
  const permMatches = (key: string, label: string) =>
    permSearch.trim() === "" || label.toLowerCase().includes(permSearch.trim().toLowerCase()) || key.toLowerCase().includes(permSearch.trim().toLowerCase());
  const membersFiltered = group.members.filter((m) => m.name.toLowerCase().includes(memberSearch.trim().toLowerCase()));
  const tabs: { id: RoleEditorTab; label: string }[] = [
    { id: "display", label: "Exibição" },
    { id: "permissions", label: "Permissões" },
    { id: "links", label: "Links" },
    { id: "members", label: "Gerenciar membros" },
  ];
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 flex-wrap">
        <button type="button" onClick={onClose} className="px-2 py-1 rounded-lg text-xs hover:bg-white/10" aria-label="Voltar para a lista de cargos">
          ← Cargos
        </button>
        <span className="text-base" style={{ color }} aria-hidden="true">🛡️</span>
        <span className="text-sm font-bold" style={{ color }}>{role ? role.name : "Novo cargo"}</span>
        {isAdminRole && <span className="text-[11px] text-[var(--dim)]">O cargo Admin já tem todas as permissões e não pode ser renomeado nem apagado.</span>}
        <span className="flex-1" />
        {role && canManage && !locked && (
          <button type="button" onClick={() => onViewAsRoles([role.id])} className={btnGhost + " text-xs px-3 py-1.5"}>
            👁 Ver servidor como um cargo
          </button>
        )}
      </div>
      <div className="flex gap-1 flex-wrap border-b border-[var(--border)] pb-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            aria-selected={tab === t.id}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${tab === t.id ? "bg-white/10 text-white" : "text-[var(--dim)] hover:bg-white/5 hover:text-white"}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "display" && (
        <div className="space-y-4">
          <div>
            <label htmlFor="role-editor-name" className="block text-xs text-[var(--dim)] mb-1">Nome do cargo</label>
            <input
              id="role-editor-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              type="text"
              maxLength={30}
              disabled={readOnly || isAdminRole}
              title={isAdminRole ? "O cargo Admin não pode ser renomeado." : undefined}
              aria-label="Nome do cargo"
              placeholder="ex: Moderador"
              className={inputCls + " disabled:opacity-50"}
            />
          </div>
          <div>
            <p className="text-xs text-[var(--dim)] mb-1">Estilo do cargo</p>
            <div className="flex gap-2 flex-wrap">
              {(
                [
                  { id: "solid", label: "Sólido", blocked: false },
                  { id: "gradient", label: "Gradiente", blocked: true },
                  { id: "holographic", label: "Holográfico", blocked: true },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  disabled={s.blocked || readOnly}
                  onClick={() => setStyle(s.id)}
                  title={s.blocked ? "Estilo por impulso de servidor — impulsos não existem no FinFo." : undefined}
                  className={`px-3 py-1.5 rounded-lg text-xs border ${style === s.id ? "border-[var(--accent)] bg-[var(--accent)]/10 text-white" : "border-[var(--border)] text-[var(--dim)]"} disabled:opacity-50`}
                >
                  {s.label} {s.blocked && "🔒"}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-[var(--muted)] mt-1">Gradiente e Holográfico são estilos por impulso de servidor no Discord. O FinFo não tem impulsos, então ficam bloqueados — sem inventar um sistema de impulso.</p>
          </div>
          <div>
            <p className="text-xs text-[var(--dim)] mb-1">Cor do cargo</p>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={readOnly}
                onClick={() => setColor(ROLE_DEFAULT_COLOR)}
                title="Padrão #99aab5"
                aria-label="Cor padrão #99aab5"
                className={`w-8 h-8 rounded-lg border-2 ${color.toLowerCase() === ROLE_DEFAULT_COLOR ? "border-white" : "border-transparent"}`}
                style={{ background: ROLE_DEFAULT_COLOR }}
              />
              {ROLE_COLOR_SWATCHES.map((c) => (
                <button
                  key={c}
                  type="button"
                  disabled={readOnly}
                  onClick={() => setColor(c)}
                  title={c}
                  aria-label={`Cor ${c}`}
                  className={`w-8 h-8 rounded-lg border-2 ${color.toLowerCase() === c.toLowerCase() ? "border-white" : "border-transparent"}`}
                  style={{ background: c }}
                />
              ))}
              <label className="flex items-center gap-1.5 text-xs text-[var(--dim)] ml-1">
                Cor personalizada
                <input type="color" value={/^#[0-9a-fA-F]{6}$/.test(color) ? color : ROLE_DEFAULT_COLOR} disabled={readOnly} onChange={(e) => setColor(e.target.value)} aria-label="Cor personalizada do cargo" className="w-8 h-8 rounded cursor-pointer bg-transparent" />
                <span className="mono text-[11px]">{color}</span>
              </label>
            </div>
          </div>
          <div className="p-3 rounded-xl border border-[var(--border)] bg-black/30 flex items-center justify-between gap-3">
            <span>
              <span className="block text-xs font-bold">🔒 Ícone de cargo</span>
              <span className="block text-[11px] text-[var(--dim)]">Ícone ao lado do nome — precisa de impulso de servidor nível 2 no Discord. Impulsos não existem no FinFo.</span>
            </span>
            <span className="text-[11px] text-[var(--muted)] shrink-0">Bloqueado</span>
          </div>
          <div className="space-y-2">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <span>
                <span className="block text-xs font-bold">Exibir membros do cargo separadamente dos membros conectados</span>
                <span className="block text-[11px] text-[var(--dim)]">O cargo ganha uma seção própria na lista de membros.</span>
              </span>
              <input type="checkbox" checked={hoist} disabled={readOnly} onChange={(e) => setHoist(e.target.checked)} className="w-4 h-4 shrink-0" aria-label="Exibir membros do cargo separadamente" />
            </label>
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <span>
                <span className="block text-xs font-bold">Permitir que qualquer um @mencione este cargo</span>
                <span className="block text-[11px] text-[var(--dim)]">Sem isso, só quem tem a permissão de mencionar cargos pode mencionar este cargo.</span>
              </span>
              <input type="checkbox" checked={mentionable} disabled={readOnly} onChange={(e) => setMentionable(e.target.checked)} className="w-4 h-4 shrink-0" aria-label="Permitir que qualquer um mencione este cargo" />
            </label>
          </div>
        </div>
      )}

      {tab === "permissions" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={permSearch}
              onChange={(e) => setPermSearch(e.target.value)}
              type="text"
              placeholder="Buscar permissões"
              aria-label="Buscar permissões"
              className="flex-1 min-w-[180px] bg-[var(--surface-2)] border border-[var(--border)] rounded-lg px-3 py-1.5 text-xs outline-none"
            />
            <button type="button" disabled={readOnly || isAdminRole} onClick={() => setPermissions({})} className={btnGhost + " text-xs px-3 py-1.5 disabled:opacity-40"}>
              Limpar permissões
            </button>
          </div>
          {isAdminRole && <p className="text-[11px] text-[var(--muted)]">O cargo Admin já tem todas as permissões.</p>}
          {!role && <p className="text-[11px] text-[var(--dim)]">Cargo novo nasce com tudo desligado, como no Discord.</p>}
          {ROLE_PERMISSION_GROUPS.map((g) => {
            const visible = g.keys.filter((k) => permMatches(k, ROLE_PERMISSION_LABEL_BY_KEY[k] ?? k));
            if (visible.length === 0) return null;
            return (
              <div key={g.title} className="space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">{g.title}</p>
                {g.note && <p className="text-[11px] text-amber-200/80">{g.note}</p>}
                {visible.map((k) => (
                  <label key={k} className={`flex items-center justify-between gap-3 py-1 ${isAdminRole ? "text-[var(--muted)]" : "text-xs cursor-pointer"}`}>
                    <span className="text-xs">{ROLE_PERMISSION_LABEL_BY_KEY[k] ?? k}</span>
                    <input
                      type="checkbox"
                      checked={isAdminRole ? true : permissions[k] === true}
                      disabled={readOnly || isAdminRole || (k === "administrator" && !iAmAdmin)}
                      title={k === "administrator" && !iAmAdmin ? "Só quem tem Administrador pode conceder Administrador." : undefined}
                      onChange={(e) => togglePerm(k, e.target.checked)}
                      className="w-4 h-4 shrink-0"
                      aria-label={ROLE_PERMISSION_LABEL_BY_KEY[k] ?? k}
                    />
                  </label>
                ))}
              </div>
            );
          })}
          {ROLE_PERMISSION_OTHER_KEYS.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Outras permissões</p>
              {ROLE_PERMISSION_OTHER_KEYS.filter((k) => permMatches(k, ROLE_PERMISSION_LABEL_BY_KEY[k] ?? k)).map((k) => (
                <label key={k} className={`flex items-center justify-between gap-3 py-1 ${isAdminRole ? "text-[var(--muted)]" : "text-xs cursor-pointer"}`}>
                  <span className="text-xs">{ROLE_PERMISSION_LABEL_BY_KEY[k] ?? k}</span>
                  <input
                    type="checkbox"
                    checked={isAdminRole ? true : permissions[k] === true}
                    disabled={readOnly || isAdminRole || (k === "administrator" && !iAmAdmin)}
                    onChange={(e) => togglePerm(k, e.target.checked)}
                    className="w-4 h-4 shrink-0"
                    aria-label={ROLE_PERMISSION_LABEL_BY_KEY[k] ?? k}
                  />
                </label>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "links" && (
        <div className="space-y-3">
          <p className="text-xs text-[var(--dim)]">Cargos vinculados: no Discord, um cargo pode exigir uma conexão verificada (ex.: conta de jogo ou assinatura) para ser atribuído.</p>
          <div className="p-3 rounded-xl border border-[var(--border)] bg-black/30 space-y-2">
            <p className="text-xs font-bold">Adicionar requisito</p>
            <p className="text-[11px] text-[var(--dim)]">O FinFo não tem nenhuma conexão verificável (conta de jogo, assinatura, plataforma externa) para vincular a um cargo — por isso não há requisito a adicionar. Mostrar um seletor aqui seria inventar um sistema que não existe. Quando o FinFo tiver conexões verificáveis, o requisito entra nesta aba.</p>
            <button type="button" disabled title="Sem conexões verificáveis no FinFo" className={btnGhost + " text-xs px-3 py-1.5 disabled:opacity-40"}>
              + Adicionar requisito
            </button>
          </div>
        </div>
      )}

      {tab === "members" && (
        <div className="space-y-3">
          {!role ? (
            <p className="text-xs text-[var(--dim)]">Salve o cargo primeiro para adicionar membros a ele.</p>
          ) : (
            <>
              <input
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
                type="text"
                placeholder="Buscar membros"
                aria-label="Buscar membros"
                className="w-full bg-[var(--surface-2)] border border-[var(--border)] rounded-lg px-3 py-1.5 text-xs outline-none"
              />
              <p className="text-[11px] text-[var(--dim)]">Adicionar membros — marcar atribui o cargo na hora (o servidor valida a hierarquia).</p>
              <div className="space-y-1 max-h-72 overflow-y-auto custom-scroll">
                {membersFiltered.map((m) => {
                  const has = m.roleIds.includes(role.id);
                  return (
                    <label key={m.id} className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-white/5 text-xs cursor-pointer">
                      <input type="checkbox" checked={has} disabled={readOnly} onChange={(e) => onAssign({ memberId: m.id, roleId: role.id, assign: e.target.checked })} className="w-4 h-4 shrink-0" aria-label={`Atribuir o cargo ${role.name} a ${m.name}`} />
                      <span className="truncate">{m.name}</span>
                      {m.isSelf && <span className="text-[10px] text-[var(--dim)]">(você)</span>}
                    </label>
                  );
                })}
                {membersFiltered.length === 0 && <p className="text-xs text-[var(--dim)]">Nenhum membro com esse nome.</p>}
              </div>
            </>
          )}
        </div>
      )}

      {error && <p className="text-xs text-rose-300">{error}</p>}
      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border)]">
        <span>
          {role && !isAdminRole && canManage && !locked &&
            (confirmDelete ? (
              <span className="inline-flex items-center gap-2">
                <button type="button" onClick={() => onDelete(role.id)} className="text-rose-300 font-bold text-xs hover:text-rose-200">Excluir cargo?</button>
                <button type="button" onClick={() => setConfirmDelete(false)} className="text-xs hover:text-white">✕</button>
              </span>
            ) : (
              <button type="button" onClick={() => setConfirmDelete(true)} className="px-3 py-2 rounded-xl bg-rose-500/15 text-rose-300 border border-rose-500/30 text-xs hover:bg-rose-500/25">
                Excluir cargo
              </button>
            ))}
        </span>
        <span className="flex gap-2">
          <button type="button" onClick={onClose} className={btnGhost}>Cancelar</button>
          {!readOnly && (
            <button type="button" onClick={save} className={btnPrimary}>
              {role ? "Salvar cargo" : "Criar cargo"}
            </button>
          )}
        </span>
      </div>
    </div>
  );
}

// Modal "Configurações do canal" (1.0.16 — Pacote 6; inspecao §14):
// migalha "nome — categoria", X "Fechar" (ESC), abas Visão geral,
// Permissões, Convites, Integrações e "Excluir canal" (vermelho).
type ChannelSettingsTab = "overview" | "permissions" | "invites" | "integrations" | "delete";
const SLOWMODE_OPTIONS: { value: number; label: string }[] = [
  { value: 0, label: "Desligado" },
  { value: 5, label: "5 segundos" },
  { value: 10, label: "10 segundos" },
  { value: 15, label: "15 segundos" },
  { value: 30, label: "30 segundos" },
  { value: 60, label: "1 minuto" },
  { value: 120, label: "2 minutos" },
  { value: 300, label: "5 minutos" },
  { value: 600, label: "10 minutos" },
  { value: 900, label: "15 minutos" },
  { value: 1800, label: "30 minutos" },
  { value: 3600, label: "1 hora" },
  { value: 7200, label: "2 horas" },
  { value: 21600, label: "6 horas" },
];
const TOPIC_EMOJIS = ["😀", "😂", "❤️", "🔥", "🎮", "🎵", "📢", "💡", "⚠️", "✨", "👋", "🏆"];
const NAME_EMOJIS = ["📢", "💬", "🎮", "🎵", "📚", "💡", "🔥", "✨"];

export function ChannelSettingsModal({
  group,
  room,
  token,
  notify,
  onClose,
  onSaveOverview,
  onDelete,
}: {
  group: Group;
  room: Group["rooms"][number];
  token: string;
  notify: (m: string) => void;
  onClose: () => void;
  onSaveOverview: (args: { name: string; topic: string; slowmodeSeconds: number; isSpoiler: boolean; isAgeRestricted: boolean }) => void;
  onDelete: () => void;
}) {
  const [tab, setTab] = useState<ChannelSettingsTab>("overview");
  const category = (group.categories ?? []).find((c) => c.id === room.categoryId);
  const breadcrumb = `${room.name} — ${category ? category.name : "Sem categoria"}`;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const tabs: { id: ChannelSettingsTab; label: string; danger?: boolean }[] = [
    { id: "overview", label: "Visão geral" },
    { id: "permissions", label: "Permissões" },
    { id: "invites", label: "Convites" },
    { id: "integrations", label: "Integrações" },
    { id: "delete", label: "Excluir canal", danger: true },
  ];
  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-6" role="dialog" aria-modal="true" aria-label={`Configurações do canal ${room.name}`}>
      <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-2xl w-full max-w-4xl p-5 space-y-4 max-h-[90vh] overflow-y-auto custom-scroll shadow-2xl">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-base text-[var(--text)]">Configurações do canal</h3>
            <p className="text-[11px] text-[var(--dim)]">{breadcrumb}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar" title="Fechar (ESC)" className="text-[var(--dim)] hover:text-white text-lg px-2">
            ✕
          </button>
        </div>
        <div className="flex gap-1 flex-wrap border-b border-[var(--border)] pb-2">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              aria-selected={tab === t.id}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${t.danger ? "text-rose-300 hover:bg-rose-500/10" : tab === t.id ? "bg-white/10 text-white" : "text-[var(--dim)] hover:bg-white/5 hover:text-white"}`}
            >
              {t.id === "delete" ? "🗑️ " : ""}
              {t.label}
            </button>
          ))}
        </div>
        {tab === "overview" && <ChannelOverviewTab room={room} onSave={onSaveOverview} />}
        {tab === "permissions" && <ChannelPermissionsTab group={group} room={room} token={token} notify={notify} />}
        {tab === "invites" && <ChannelInvitesTab group={group} room={room} token={token} notify={notify} />}
        {tab === "integrations" && <ChannelIntegrationsTab notify={notify} />}
        {tab === "delete" && <ChannelDeleteTab group={group} room={room} onDelete={onDelete} />}
      </div>
    </div>
  );
}

function ChannelOverviewTab({
  room,
  onSave,
}: {
  room: Group["rooms"][number];
  onSave: (args: { name: string; topic: string; slowmodeSeconds: number; isSpoiler: boolean; isAgeRestricted: boolean }) => void;
}) {
  const [name, setName] = useState(room.name);
  const [topic, setTopic] = useState(room.topic ?? "");
  const [slowmode, setSlowmode] = useState(room.slowmodeSeconds ?? 0);
  const [visibility, setVisibility] = useState<"standard" | "spoiler" | "age">(room.isSpoiler ? "spoiler" : room.isAgeRestricted ? "age" : "standard");
  const [nameEmojiOpen, setNameEmojiOpen] = useState(false);
  const [topicEmojiOpen, setTopicEmojiOpen] = useState(false);
  const topicRef = useRef<HTMLTextAreaElement | null>(null);
  const [error, setError] = useState("");
  const remaining = 1024 - topic.length;
  const wrapTopic = (before: string, after: string) => {
    const el = topicRef.current;
    const s = el?.selectionStart ?? topic.length;
    const e = el?.selectionEnd ?? topic.length;
    const next = topic.slice(0, s) + before + topic.slice(s, e) + after + topic.slice(e);
    setTopic(next.slice(0, 1024));
    requestAnimationFrame(() => {
      topicRef.current?.focus();
      topicRef.current?.setSelectionRange(s + before.length, e + before.length);
    });
  };
  const save = () => {
    if (!name.trim()) {
      setError("Informe o nome do canal.");
      return;
    }
    if (topic.length > 1024) {
      setError("O assunto tem no máximo 1024 caracteres.");
      return;
    }
    setError("");
    onSave({ name: name.trim(), topic, slowmodeSeconds: slowmode, isSpoiler: visibility === "spoiler", isAgeRestricted: visibility === "age" });
  };
  return (
    <div className="space-y-4">
      <div>
        <label htmlFor="channel-name" className="block text-xs text-[var(--dim)] mb-1">Nome do canal</label>
        <div className="flex gap-2">
          <input id="channel-name" value={name} onChange={(e) => setName(e.target.value)} type="text" maxLength={100} aria-label="Nome do canal" className={inputCls + " flex-1"} />
          <div className="relative shrink-0">
            <button type="button" onClick={() => setNameEmojiOpen((v) => !v)} aria-expanded={nameEmojiOpen} className={btnGhost + " text-xs whitespace-nowrap"}>
              😀 Adicionar emoji
            </button>
            {nameEmojiOpen && (
              <>
                <button type="button" aria-label="Fechar emojis" className="fixed inset-0 z-40 cursor-default" onClick={() => setNameEmojiOpen(false)} />
                <div className="absolute right-0 top-full mt-1 z-50 p-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-strong)] shadow-2xl flex flex-wrap gap-1 w-48">
                  {NAME_EMOJIS.map((em) => (
                    <button key={em} type="button" onClick={() => { setName((v) => (v + em).slice(0, 100)); setNameEmojiOpen(false); }} className="text-lg px-1.5 py-0.5 rounded hover:bg-white/10" aria-label={`Adicionar ${em} ao nome`}>
                      {em}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      <div>
        <label htmlFor="channel-topic" className="block text-xs text-[var(--dim)] mb-1">Assunto do canal</label>
        <div className="flex flex-wrap gap-1 mb-1">
          {(
            [
              { label: "Negrito", before: "**", after: "**" },
              { label: "Itálico", before: "*", after: "*" },
              { label: "Sublinhado", before: "__", after: "__" },
              { label: "Tachado", before: "~~", after: "~~" },
              { label: "Spoiler", before: "||", after: "||" },
            ] as const
          ).map((f) => (
            <button key={f.label} type="button" onClick={() => wrapTopic(f.before, f.after)} title={f.label} className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-[var(--border)] text-[11px] font-bold">
              {f.label === "Negrito" ? "B" : f.label === "Itálico" ? "I" : f.label === "Sublinhado" ? "U" : f.label === "Tachado" ? "S" : "Spoiler"}
            </button>
          ))}
          <div className="relative">
            <button type="button" onClick={() => setTopicEmojiOpen((v) => !v)} aria-expanded={topicEmojiOpen} className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-[var(--border)] text-[11px]">
              😀 Adicionar emoji
            </button>
            {topicEmojiOpen && (
              <>
                <button type="button" aria-label="Fechar emojis" className="fixed inset-0 z-40 cursor-default" onClick={() => setTopicEmojiOpen(false)} />
                <div className="absolute left-0 top-full mt-1 z-50 p-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-strong)] shadow-2xl flex flex-wrap gap-1 w-52">
                  {TOPIC_EMOJIS.map((em) => (
                    <button key={em} type="button" onClick={() => { wrapTopic(em, ""); setTopicEmojiOpen(false); }} className="text-lg px-1.5 py-0.5 rounded hover:bg-white/10" aria-label={`Adicionar ${em} ao assunto`}>
                      {em}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
          <span className="flex-1" />
          <span className="text-[11px] text-[var(--dim)] self-center">{remaining} caracteres restantes</span>
        </div>
        <textarea
          id="channel-topic"
          ref={topicRef}
          value={topic}
          onChange={(e) => setTopic(e.target.value.slice(0, 1024))}
          rows={3}
          maxLength={1024}
          placeholder="Descreva do que este canal trata…"
          aria-label="Assunto do canal"
          className={inputCls + " resize-y"}
        />
      </div>
      <div>
        <label htmlFor="channel-slowmode" className="block text-xs text-[var(--dim)] mb-1">Modo Lento</label>
        <select id="channel-slowmode" value={slowmode} onChange={(e) => setSlowmode(Number(e.target.value))} className={inputCls} aria-label="Modo lento">
          {SLOWMODE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
        <p className="text-[11px] text-[var(--muted)] mt-1">Com o modo lento, cada membro só pode enviar uma mensagem a cada X segundos neste canal (quem tem "Ignorar o modo lento" não é afetado). O aviso aparece no campo de mensagem.</p>
      </div>
      <div>
        <p className="text-xs text-[var(--dim)] mb-1">Visibilidade do conteúdo</p>
        <div className="space-y-1.5">
          {(
            [
              { id: "standard", label: "Padrão", desc: "Canal normal, sem aviso." },
              { id: "spoiler", label: "Canal de spoiler", desc: "Avisa antes de mostrar o conteúdo. O opt-in por membro (P1-7) chega num pacote posterior — por enquanto, só a marcação." },
              { id: "age", label: "Canal com restrição de idade", desc: "Marcado como restrito por idade. O gate de idade em si não existe no FinFo — só a marcação fica pronta." },
            ] as const
          ).map((v) => (
            <label key={v.id} className={`flex items-start gap-2 p-2.5 rounded-xl border cursor-pointer ${visibility === v.id ? "border-[var(--accent)] bg-[var(--accent)]/10" : "border-[var(--border)] bg-black/30"}`}>
              <input type="radio" name="channel-visibility" checked={visibility === v.id} onChange={() => setVisibility(v.id)} className="mt-0.5" />
              <span>
                <span className="block text-xs font-bold">{v.label}</span>
                <span className="block text-[11px] text-[var(--dim)]">{v.desc}</span>
              </span>
            </label>
          ))}
        </div>
      </div>
      <div>
        <label htmlFor="channel-hide-after" className="block text-xs text-[var(--dim)] mb-1">Ocultar após inatividade</label>
        <select id="channel-hide-after" value="3d" disabled title="Vale para tópicos do canal — por enquanto o prazo é fixo em 3 dias." className={inputCls + " disabled:opacity-50"} aria-label="Ocultar após inatividade">
          <option value="1h">1 hora</option>
          <option value="24h">24 horas</option>
          <option value="3d">3 dias</option>
          <option value="7d">7 dias</option>
        </select>
        <p className="text-[11px] text-[var(--muted)] mt-1">Vale para tópicos do canal — por enquanto o prazo é fixo em 3 dias (a escolha por tópico chega na 1.1.0).</p>
      </div>
      {error && <p className="text-xs text-rose-300">{error}</p>}
      <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
        <button type="button" onClick={save} className={btnPrimary}>Salvar alterações</button>
      </div>
    </div>
  );
}

// Aba Permissões do modal de canal (inspecao §14): faixa de sincronização
// com a categoria + "Sincronizar agora", interruptor "Canal privado",
// "Permissões avançadas" recolhível com a lista Cargos/Membros (+),
// aba @everyone e os controles de 3 estados (Negar / Padrão / Permitir).
function ChannelPermissionsTab({ group, room, token, notify }: { group: Group; room: Group["rooms"][number]; token: string; notify: (m: string) => void }) {
  const queryClient = useQueryClient();
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [selectedTarget, setSelectedTarget] = useState<string>("@everyone");
  const [permSearch, setPermSearch] = useState("");
  const [addTarget, setAddTarget] = useState("");
  const [draft, setDraft] = useState<ChannelOverrideDraft[] | null>(null);
  const overridesQuery = useQuery({
    queryKey: ["room-overrides", group.id, room.id],
    queryFn: () => api.getRoomOverrides({ groupId: group.id, roomId: room.id, token }),
  });
  useEffect(() => {
    if (overridesQuery.data && draft === null) {
      setDraft(overridesQuery.data.overrides.map((o) => ({ targetType: o.targetType as "role" | "member", targetId: o.targetId, allow: [...o.allow], deny: [...o.deny] })));
    }
  }, [overridesQuery.data, draft]);
  const category = (group.categories ?? []).find((c) => c.id === room.categoryId);
  const permissionsSynced = overridesQuery.data?.permissionsSynced ?? room.permissionsSynced;
  const saveMut = useMutation({
    mutationFn: (overrides: ChannelOverrideDraft[]) => api.setRoomOverrides({ groupId: group.id, roomId: room.id, overrides, token }),
    onSuccess: () => {
      notify("Permissões do canal salvas.");
      void queryClient.invalidateQueries({ queryKey: ["state"] });
      void queryClient.invalidateQueries({ queryKey: ["room-overrides", group.id, room.id] });
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao salvar as permissões."),
  });
  const syncMut = useMutation({
    mutationFn: () => api.syncRoomPermissionsNow({ groupId: group.id, roomId: room.id, token }),
    onSuccess: () => {
      notify("Permissões sincronizadas com a categoria.");
      setDraft(null);
      void queryClient.invalidateQueries({ queryKey: ["state"] });
      void queryClient.invalidateQueries({ queryKey: ["room-overrides", group.id, room.id] });
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao sincronizar."),
  });
  if (overridesQuery.isPending) return <p className="text-xs text-[var(--dim)]">Carregando permissões…</p>;
  if (overridesQuery.isError || draft === null) {
    return (
      <p className="text-xs text-rose-300">
        Não consegui carregar as permissões deste canal ({overridesQuery.error instanceof Error ? overridesQuery.error.message : "erro desconhecido"}). Só quem tem "Gerenciar salas e categorias" vê esta aba.
      </p>
    );
  }
  const getOverride = (targetId: string): ChannelOverrideDraft | undefined =>
    draft.find((o) => o.targetId === targetId);
  const setOverrideState = (targetId: string, key: string, state: "allow" | "deny" | "default") => {
    setDraft((cur) => {
      const list = [...(cur ?? [])];
      const idx = list.findIndex((o) => o.targetId === targetId);
      const entry: ChannelOverrideDraft =
        idx >= 0 ? { ...list[idx]!, allow: [...list[idx]!.allow], deny: [...list[idx]!.deny] } : { targetType: targetId === "@everyone" || group.roles.some((r) => r.id === targetId) ? "role" : "member", targetId, allow: [], deny: [] };
      entry.allow = entry.allow.filter((k) => k !== key);
      entry.deny = entry.deny.filter((k) => k !== key);
      if (state === "allow") entry.allow.push(key);
      if (state === "deny") entry.deny.push(key);
      if (idx >= 0) list[idx] = entry;
      else list.push(entry);
      return list;
    });
  };
  const stateOf = (targetId: string, key: string): "allow" | "deny" | "default" => {
    const o = getOverride(targetId);
    if (!o) return "default";
    if (o.allow.includes(key)) return "allow";
    if (o.deny.includes(key)) return "deny";
    return "default";
  };
  const isPrivate = stateOf("@everyone", "viewChannel") === "deny";
  const setPrivate = (priv: boolean) => setOverrideState("@everyone", "viewChannel", priv ? "deny" : "default");
  const targets: { id: string; label: string; kind: string }[] = [
    { id: "@everyone", label: "@everyone", kind: "cargo" },
    ...[...group.roles].sort((a, b) => a.position - b.position).map((r) => ({ id: r.id, label: r.name, kind: "cargo" })),
    ...draft
      .filter((o) => o.targetType === "member")
      .map((o) => {
        const m = group.members.find((x) => x.userId === o.targetId || x.id === o.targetId);
        return { id: o.targetId, label: m ? m.name : o.targetId, kind: "membro" };
      }),
  ];
  const addableRoles = group.roles.filter((r) => !draft.some((o) => o.targetId === r.id));
  const addableMembers = group.members.filter((m) => m.userId && !draft.some((o) => o.targetId === m.userId));
  const isVoice = room.type === "voice" || room.type === "stage";
  const visibleGroups = CHANNEL_PERMISSION_GROUPS.filter((g) => {
    if (g.title === "Permissões de canal de texto") return !isVoice;
    if (g.title === "Permissões de canal de voz") return isVoice;
    return true;
  });
  const selectedLabel = targets.find((t) => t.id === selectedTarget)?.label ?? selectedTarget;
  const save = () => {
    // Entradas vazias (allow e deny vazios) não precisam ir ao servidor.
    const cleaned = draft.filter((o) => o.allow.length > 0 || o.deny.length > 0);
    saveMut.mutate(cleaned);
  };
  return (
    <div className="space-y-4">
      {category && (
        <div className="p-3 rounded-xl border border-[var(--border)] bg-black/30 flex flex-wrap items-center gap-2">
          <span className="text-xs">
            {permissionsSynced ? "Permissões sincronizadas com a categoria: " : "Permissões NÃO sincronizadas com a categoria: "}
            <strong>{category.name}</strong>
          </span>
          {!permissionsSynced && (
            <button type="button" onClick={() => syncMut.mutate()} disabled={syncMut.isPending} className={btnPrimary + " text-xs px-3 py-1.5 disabled:opacity-40"}>
              Sincronizar agora
            </button>
          )}
        </div>
      )}
      <label className="flex items-center justify-between gap-3 cursor-pointer">
        <span>
          <span className="block text-xs font-bold">🔒 Canal privado</span>
          <span className="block text-[11px] text-[var(--dim)]">Só cargos e membros com acesso veem este canal. No FinFo, é o "Ver canal" negado para @everyone.</span>
        </span>
        <input type="checkbox" checked={isPrivate} onChange={(e) => setPrivate(e.target.checked)} className="w-4 h-4 shrink-0" aria-label="Canal privado" />
      </label>
      <div>
        <button type="button" onClick={() => setAdvancedOpen((v) => !v)} aria-expanded={advancedOpen} className="w-full text-left px-2 py-1.5 rounded-lg text-xs font-bold hover:bg-white/5 flex items-center justify-between">
          <span>Permissões avançadas</span>
          <span>{advancedOpen ? "▾" : "▸"}</span>
        </button>
        {advancedOpen && (
          <div className="pt-2 space-y-3">
            <div className="flex flex-wrap gap-1.5 items-center">
              <span className="text-[11px] text-[var(--dim)]">Cargos/Membros:</span>
              {targets.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedTarget(t.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs border ${selectedTarget === t.id ? "border-[var(--accent)] bg-[var(--accent)]/10 text-white" : "border-[var(--border)] text-[var(--dim)] hover:text-white"}`}
                  title={t.kind}
                >
                  {t.label}
                </button>
              ))}
              <select value={addTarget} onChange={(e) => setAddTarget(e.target.value)} aria-label="Adicionar cargo ou membro" className="bg-[var(--surface-2)] border border-[var(--border)] rounded-lg px-2 py-1 text-xs outline-none max-w-[180px]">
                <option value="">+ Adicionar…</option>
                {addableRoles.map((r) => (
                  <option key={r.id} value={`role:${r.id}`}>Cargo: {r.name}</option>
                ))}
                {addableMembers.map((m) => (
                  <option key={m.userId!} value={`member:${m.userId}`}>Membro: {m.name}</option>
                ))}
              </select>
              {addTarget && (
                <button
                  type="button"
                  onClick={() => {
                    const [kind, id] = addTarget.split(":");
                    if (!id) return;
                    setDraft((cur) => [...(cur ?? []), { targetType: kind as "role" | "member", targetId: id, allow: [], deny: [] }]);
                    setSelectedTarget(id);
                    setAddTarget("");
                  }}
                  className={btnPrimary + " text-xs px-2.5 py-1"}
                >
                  Adicionar
                </button>
              )}
            </div>
            <input
              value={permSearch}
              onChange={(e) => setPermSearch(e.target.value)}
              type="text"
              placeholder="Buscar permissões"
              aria-label="Buscar permissões"
              className="w-full bg-[var(--surface-2)] border border-[var(--border)] rounded-lg px-3 py-1.5 text-xs outline-none"
            />
            <p className="text-[11px] text-[var(--dim)]">
              Editando: <strong className="text-white">{selectedLabel}</strong> — X nega, — herda do servidor, ✓ permite.
            </p>
            {visibleGroups.map((g) => {
              const keys = g.keys.filter((k) => permSearch.trim() === "" || (ROLE_PERMISSION_LABEL_BY_KEY[k] ?? k).toLowerCase().includes(permSearch.trim().toLowerCase()));
              if (keys.length === 0) return null;
              return (
                <div key={g.title} className="space-y-1.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">{g.title}</p>
                  {keys.map((k) => {
                    const st = stateOf(selectedTarget, k);
                    return (
                      <div key={k} className="flex items-center justify-between gap-3 py-1">
                        <span className="text-xs">{ROLE_PERMISSION_LABEL_BY_KEY[k] ?? k}</span>
                        <span className="flex items-center gap-1 shrink-0" role="group" aria-label={ROLE_PERMISSION_LABEL_BY_KEY[k] ?? k}>
                          <button
                            type="button"
                            onClick={() => setOverrideState(selectedTarget, k, "deny")}
                            aria-label={`Negar ${ROLE_PERMISSION_LABEL_BY_KEY[k] ?? k} para ${selectedLabel}`}
                            title="Negar"
                            className={`w-7 h-7 rounded-lg text-sm font-bold ${st === "deny" ? "bg-rose-500 text-white" : "bg-white/5 text-rose-300/60 hover:bg-rose-500/20"}`}
                          >
                            ✕
                          </button>
                          <button
                            type="button"
                            onClick={() => setOverrideState(selectedTarget, k, "default")}
                            aria-label={`Herdar ${ROLE_PERMISSION_LABEL_BY_KEY[k] ?? k} para ${selectedLabel}`}
                            title="Padrão (herdar)"
                            className={`w-7 h-7 rounded-lg text-sm font-bold ${st === "default" ? "bg-zinc-500 text-white" : "bg-white/5 text-zinc-400 hover:bg-white/10"}`}
                          >
                            —
                          </button>
                          <button
                            type="button"
                            onClick={() => setOverrideState(selectedTarget, k, "allow")}
                            aria-label={`Permitir ${ROLE_PERMISSION_LABEL_BY_KEY[k] ?? k} para ${selectedLabel}`}
                            title="Permitir"
                            className={`w-7 h-7 rounded-lg text-sm font-bold ${st === "allow" ? "bg-emerald-500 text-white" : "bg-white/5 text-emerald-300/60 hover:bg-emerald-500/20"}`}
                          >
                            ✓
                          </button>
                        </span>
                      </div>
                    );
                  })}
                </div>
              );
            })}
            <p className="text-[11px] text-[var(--muted)]">Dois itens do Discord não existem no FinFo e não aparecem aqui: "Gerenciar permissões" (vive dentro de "Gerenciar salas e categorias") e "Usar atividades / Aplicativos externos" (só "Usar comandos de aplicativo").</p>
          </div>
        )}
      </div>
      <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
        <button type="button" onClick={save} disabled={saveMut.isPending} className={btnPrimary + " disabled:opacity-40"}>
          Salvar permissões
        </button>
      </div>
    </div>
  );
}

function ChannelInvitesTab({ group, room, token, notify }: { group: Group; room: Group["rooms"][number]; token: string; notify: (m: string) => void }) {
  const queryClient = useQueryClient();
  const invitesQuery = useQuery({
    queryKey: ["invites", group.id],
    queryFn: () => api.listInvites({ groupId: group.id, token }),
  });
  const securityQuery = useQuery({
    queryKey: ["security-actions", group.id],
    queryFn: () => api.listSecurityActions({ token, groupId: group.id, activeOnly: true }),
  });
  const pauseMut = useMutation({
    mutationFn: () => api.pauseInvites({ token, groupId: group.id, durationMinutes: 60, reason: `Pausa pelo canal #${room.name}` }),
    onSuccess: () => {
      notify("Convites pausados por 1 h.");
      void queryClient.invalidateQueries({ queryKey: ["security-actions", group.id] });
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao pausar os convites."),
  });
  const invites = invitesQuery.data?.invites ?? [];
  const activePause = (securityQuery.data?.actions ?? []).find((a) => a.type === "pause_invites" && !a.resolved && a.until > Date.now());
  return (
    <div className="space-y-3">
      <p className="text-xs text-[var(--dim)]">Aqui está uma lista de todos os links de convite ativos deste grupo.</p>
      {invitesQuery.isPending ? (
        <p className="text-xs text-[var(--dim)]">Carregando convites…</p>
      ) : invites.length === 0 ? (
        <p className="text-xs text-[var(--dim)]">Nenhum convite ativo no momento.</p>
      ) : (
        <div className="space-y-1.5">
          {invites.map((inv) => (
            <div key={inv.code} className="p-2.5 rounded-lg bg-black/30 border border-[var(--border)] flex flex-wrap items-center gap-2">
              <span className="mono text-xs font-bold">{inv.code}</span>
              <span className="text-[11px] text-[var(--dim)]">
                {inv.uses} {inv.uses === 1 ? "uso" : "usos"}
                {inv.maxUses ? ` de ${inv.maxUses}` : ""} · criado por {inv.createdByName ?? "—"}
                {inv.expiresAt ? ` · expira em ${new Date(inv.expiresAt).toLocaleString("pt-BR")}` : " · nunca expira"}
              </span>
            </div>
          ))}
        </div>
      )}
      {activePause ? (
        <p className="text-xs text-amber-200/90">⏸️ Convites pausados até {new Date(activePause.until).toLocaleString("pt-BR")} ({activePause.reason || "sem motivo"}).</p>
      ) : (
        <button type="button" onClick={() => pauseMut.mutate()} disabled={pauseMut.isPending} className="px-3 py-2 rounded-xl bg-rose-500/15 text-rose-300 border border-rose-500/30 text-xs hover:bg-rose-500/25 disabled:opacity-40">
          ⏸️ Pausar convites
        </button>
      )}
    </div>
  );
}

function ChannelIntegrationsTab({ notify }: { notify: (m: string) => void }) {
  return (
    <div className="space-y-3">
      <div className="p-3 rounded-xl border border-[var(--border)] bg-black/30 flex items-center justify-between gap-3">
        <span>
          <span className="block text-xs font-bold">Webhooks — 0 webhooks</span>
          <span className="block text-[11px] text-[var(--dim)]">Nenhum webhook neste grupo ainda.</span>
        </span>
        <button type="button" onClick={() => notify("Os webhooks ficam em Configurações do servidor, na aba Integrações.")} className="text-xs text-[var(--link)] hover:underline shrink-0">
          Onde configurar
        </button>
      </div>
      <div className="p-3 rounded-xl border border-[var(--border)] bg-black/30 flex items-center justify-between gap-3">
        <span>
          <span className="block text-xs font-bold">Canais Seguidos — 0 canais</span>
          <span className="block text-[11px] text-[var(--dim)]">O FinFo não tem servidores públicos para seguir canais.</span>
        </span>
        <button type="button" onClick={() => notify("Os webhooks ficam em Configurações do servidor, na aba Integrações.")} className="text-xs text-[var(--link)] hover:underline shrink-0">
          Onde configurar
        </button>
      </div>
    </div>
  );
}

function ChannelDeleteTab({ group, room, onDelete }: { group: Group; room: Group["rooms"][number]; onDelete: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const canDelete = group.rooms.length > 1;
  return (
    <div className="space-y-3">
      <p className="text-xs text-[var(--dim)]">
        Excluir o canal <strong className="text-white">#{room.name}</strong> apaga o canal e todas as mensagens dele. Não dá para desfazer.
      </p>
      {!canDelete && <p className="text-xs text-amber-200/90">O grupo precisa manter pelo menos um canal.</p>}
      {confirm ? (
        <span className="inline-flex items-center gap-2">
          <button type="button" onClick={onDelete} disabled={!canDelete} className="px-3 py-2 rounded-xl bg-rose-500 text-white text-xs font-bold hover:bg-rose-400 disabled:opacity-40">
            Excluir #{room.name}?
          </button>
          <button type="button" onClick={() => setConfirm(false)} className="text-xs hover:text-white">✕ Cancelar</button>
        </span>
      ) : (
        <button type="button" onClick={() => setConfirm(true)} disabled={!canDelete} className="px-3 py-2 rounded-xl bg-rose-500/15 text-rose-300 border border-rose-500/30 text-xs hover:bg-rose-500/25 disabled:opacity-40">
          🗑️ Excluir canal
        </button>
      )}
    </div>
  );
}

// Convites do grupo (1.0.9, estilo Discord): criar com expiração e limite
// de usos, listar os ativos e revogar individualmente. As actions
// createInvite/listInvites/revokeInvite existem no servidor — o acesso é
// via cast de `api` porque os tipos do proxy genérico não cobrem o
// formato do pedido aqui. A resposta de listInvites segue o inviteShape
// do servidor: `{ invites: [{ id, code, groupId, createdBy,
// createdByName, createdAt, expiresAt, maxUses, uses, temporary,
// canCreateBy, legacy }] }` — campos ausentes aparecem como "—". O
// pedido de createInvite usa o enum do servidor (`expiresIn`:
// "30m"/"1h"/"6h"/"12h"/"1d"/"7d"/"never").
type InviteRow = {
  id?: string;
  code: string;
  groupId?: string;
  createdBy?: string | null;
  createdByName?: string | null;
  createdAt?: number;
  expiresAt?: number | string | null;
  maxUses?: number | null;
  uses?: number | null;
  temporary?: boolean | null;
  legacy?: boolean;
};
type InvitesApi = {
  createInvite: (args: { groupId: string; token: string; expiresIn: "30m" | "1h" | "6h" | "12h" | "1d" | "7d" | "never"; maxUses: number | null; temporary: boolean }) => Promise<unknown>;
  listInvites: (args: { groupId: string; token: string }) => Promise<{ invites: InviteRow[] }>;
  revokeInvite: (args: { groupId: string; token: string; code: string }) => Promise<unknown>;
};
const invitesApi = api as unknown as InvitesApi;

const INVITE_EXPIRY_OPTIONS: { value: string; label: string; expiresIn: "30m" | "1h" | "6h" | "12h" | "1d" | "7d" | "never" }[] = [
  { value: "30", label: "30 minutos", expiresIn: "30m" },
  { value: "60", label: "1 hora", expiresIn: "1h" },
  { value: "360", label: "6 horas", expiresIn: "6h" },
  { value: "720", label: "12 horas", expiresIn: "12h" },
  { value: "1440", label: "1 dia", expiresIn: "1d" },
  { value: "10080", label: "7 dias", expiresIn: "7d" },
  { value: "never", label: "Nunca", expiresIn: "never" },
];
const INVITE_MAX_USES_OPTIONS: { value: string; label: string; maxUses: number | null }[] = [
  { value: "unlimited", label: "Sem limite", maxUses: null },
  { value: "1", label: "1 uso", maxUses: 1 },
  { value: "5", label: "5 usos", maxUses: 5 },
  { value: "10", label: "10 usos", maxUses: 10 },
  { value: "25", label: "25 usos", maxUses: 25 },
  { value: "50", label: "50 usos", maxUses: 50 },
  { value: "100", label: "100 usos", maxUses: 100 },
];

function formatInviteExpiry(expiresAt: number | string | null | undefined): string {
  if (expiresAt === null || expiresAt === undefined) return "Nunca expira";
  const d = new Date(typeof expiresAt === "number" ? expiresAt : expiresAt);
  if (Number.isNaN(d.getTime())) return "Nunca expira";
  return `Expira ${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} às ${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
}

export function GroupInvitesSection({ groupId, token, notify }: { groupId: string; token: string; notify: (msg: string) => void }) {
  const queryClient = useQueryClient();
  const [expires, setExpires] = useState("never");
  const [maxUses, setMaxUses] = useState("unlimited");
  const [temporary, setTemporary] = useState(false);
  const invitesQuery = useQuery({
    queryKey: ["group-invites", groupId],
    queryFn: () => invitesApi.listInvites({ groupId, token }),
    enabled: Boolean(token),
    retry: false,
  });
  const createMut = useMutation({
    mutationFn: () => {
      const expiresIn = INVITE_EXPIRY_OPTIONS.find((o) => o.value === expires)?.expiresIn ?? "never";
      const max = INVITE_MAX_USES_OPTIONS.find((o) => o.value === maxUses)?.maxUses ?? null;
      return invitesApi.createInvite({ groupId, token, expiresIn, maxUses: max, temporary });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["group-invites", groupId] });
      notify("Convite criado.");
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Não consegui criar o convite."),
  });
  const revokeMut = useMutation({
    mutationFn: (code: string) => invitesApi.revokeInvite({ groupId, token, code }),
    onSuccess: (_res, code) => {
      void queryClient.invalidateQueries({ queryKey: ["group-invites", groupId] });
      notify(`Convite ${code} revogado.`);
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Não consegui revogar o convite."),
  });
  const invites = invitesQuery.data?.invites ?? [];
  return (
    <section className="space-y-2">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Convites ativos</p>
      <div className="flex gap-2 flex-wrap items-end">
        <label className="text-[11px] text-[var(--dim)]">
          Expira em
          <select value={expires} onChange={(e) => setExpires(e.target.value)} className={`${inputCls} mt-1 w-32`} aria-label="Expiração do convite">
            {INVITE_EXPIRY_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-[11px] text-[var(--dim)]">
          Limite de usos
          <select value={maxUses} onChange={(e) => setMaxUses(e.target.value)} className={`${inputCls} mt-1 w-32`} aria-label="Limite de usos do convite">
            {INVITE_MAX_USES_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-xs text-[var(--dim)] pb-2 cursor-pointer">
          <input type="checkbox" checked={temporary} onChange={(e) => setTemporary(e.target.checked)} />
          Membro temporário
        </label>
        <button type="button" onClick={() => createMut.mutate()} disabled={createMut.isPending} className={`${btnPrimary} disabled:opacity-50`}>
          {createMut.isPending ? "Criando…" : "+ Criar convite"}
        </button>
      </div>
      <p className="text-[11px] text-[var(--dim)]">Membro temporário: quem entra por este convite e não ganha cargo é expulso ao desconectar.</p>
      {invitesQuery.isPending ? (
        <p className="text-xs text-[var(--dim)]">Carregando convites…</p>
      ) : invitesQuery.isError ? (
        <p className="text-xs text-[var(--dim)]">A lista de convites ainda não está disponível no servidor — as actions de convite estão sendo publicadas.</p>
      ) : invites.length === 0 ? (
        <p className="text-xs text-[var(--dim)]">Nenhum convite ativo além do código principal do grupo.</p>
      ) : (
        <div className="space-y-1.5">
          {invites.map((inv) => (
            <div key={inv.code} className="p-2.5 rounded-lg bg-black/30 border border-[var(--border)] flex items-center gap-2 flex-wrap">
              <span className="mono text-xs font-bold break-all">{inv.code}</span>
              <span className="text-[11px] text-[var(--dim)]">
                por {inv.createdByName ?? inv.createdBy ?? "—"} · {inv.uses ?? 0}
                {inv.maxUses ? `/${inv.maxUses}` : ""} usos · {formatInviteExpiry(inv.expiresAt)}
                {inv.temporary ? " · temporário" : ""}
              </span>
              <span className="flex gap-1.5 ml-auto">
                <button
                  type="button"
                  onClick={async () => {
                    const url = `${window.location.origin}/invite/${inv.code}`;
                    const ok = await copyToClipboard(url);
                    notify(ok ? "Link de convite copiado" : "Não consegui copiar — selecione o link e copie manualmente.");
                  }}
                  className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-[11px]"
                >
                  🔗 Copiar
                </button>
                <button
                  type="button"
                  onClick={() => revokeMut.mutate(inv.code)}
                  disabled={revokeMut.isPending}
                  className="px-2 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-[11px] disabled:opacity-50"
                >
                  Revogar
                </button>
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Pop-out da transmissão (Go Live, 1.0.20): janela separada com a tela de
// quem transmite (?popout=screen&room=...&peer=...&title=...). Join
// watch-only no LiveKit com o token da sessão guardada (sem publicar
// nada, sem entrar na voz) — o pop-out conta como espectador. Vídeo +
// volume/mudo/tela cheia/fechar + "Ficar no topo" no desktop (IPC
// finfo:set-always-on-top). Fechar usa IPC finfo:close-window — NUNCA
// window.close() no renderer (contorna o handler de bandeja). No web, o
// pop-out é só uma aba normal (sem fixar no topo). Sem LiveKit ou sem
// token, mostra a mensagem de erro em vez de tela preta.
// ---------------------------------------------------------------------------
export function ScreenPopout() {
  const params = new URLSearchParams(window.location.search);
  const roomId = params.get("room") ?? "";
  const peerId = params.get("peer") ?? "";
  const title = params.get("title") ?? "Transmissão";
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(true);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(80);
  const [onTop, setOnTop] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const token = (() => {
      try {
        return localStorage.getItem(SESSION_KEY) ?? "";
      } catch {
        return "";
      }
    })();
    if (!token) {
      setError("Sem sessão — abra o pop-out a partir do app logado.");
      setConnecting(false);
      return;
    }
    if (!roomId || !peerId) {
      setError("Pop-out sem sala ou transmissor.");
      setConnecting(false);
      return;
    }
    let cancelled = false;
    let leave: () => void = () => undefined;
    void (async () => {
      const { ScreenShareSession } = await loadLiveKit();
      if (cancelled) return;
      const session = new ScreenShareSession({
        onRemoteScreen: (pid, s) => {
          if (pid === peerId) {
            setStream(s);
            setConnecting(false);
          }
        },
        onRemoteScreenGone: (pid) => {
          if (pid === peerId) setStream(null);
        },
        onQuality: () => undefined,
      });
      // Identidade própria no SFU (não colide com a conexão principal do
      // app): só assiste, nunca publica.
      const popoutPeerId = `popout-${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
      leave = () => void session.disconnect();
      await session.join(roomId, token, popoutPeerId, false);
    })().catch((e: unknown) => {
      if (cancelled) return;
      setError(e instanceof Error ? e.message : "Não consegui entrar na transmissão.");
      setConnecting(false);
    });
    return () => {
      cancelled = true;
      leave();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, peerId]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.srcObject = stream;
    if (stream) void el.play().catch(() => undefined);
  }, [stream]);

  useEffect(() => {
    const el = videoRef.current;
    if (el) el.volume = muted ? 0 : volume / 100;
  }, [muted, volume]);

  const toggleTop = async () => {
    const next = !onTop;
    const ok = await setAlwaysOnTop(next);
    if (ok) setOnTop(next);
  };

  return (
    <div data-theme="dark" className="h-screen w-screen bg-zinc-950 text-white flex flex-col overflow-hidden">
      <div className="px-3 py-2 border-b border-white/10 bg-zinc-900 flex items-center gap-2 text-xs shrink-0">
        <span className="px-2 py-0.5 rounded bg-[var(--danger)] text-white font-bold shrink-0">AO VIVO</span>
        <span className="font-semibold truncate flex-1">{title} está transmitindo</span>
        <span className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            className="px-2 py-1 rounded bg-white/5 hover:bg-white/10"
            title={muted ? "Ativar o som da transmissão" : "Silenciar a transmissão"}
            aria-label={muted ? "Ativar o som da transmissão" : "Silenciar a transmissão"}
          >
            {muted || volume === 0 ? "🔇" : "🔊"}
          </button>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={volume}
            onChange={(e) => {
              const v = Number(e.target.value);
              setVolume(v);
              if (v > 0) setMuted(false);
            }}
            aria-label="Volume da transmissão"
            className="w-20 accent-[var(--accent)]"
          />
          {isDesktopApp() && (
            <button
              type="button"
              onClick={() => void toggleTop()}
              className={`px-2 py-1 rounded ${onTop ? "bg-[var(--accent)]/20 text-[var(--accent-soft)] border border-[var(--accent)]/40" : "bg-white/5 hover:bg-white/10"}`}
              title={onTop ? "Remover do topo" : "Ficar no topo — a janela fica acima das outras"}
              aria-label={onTop ? "Remover do topo" : "Ficar no topo"}
            >
              📌 {onTop ? "No topo" : "Ficar no topo"}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              const el = videoRef.current;
              if (el?.requestFullscreen) void el.requestFullscreen().catch(() => undefined);
            }}
            className="px-2 py-1 rounded bg-white/5 hover:bg-white/10"
            title="Tela cheia"
            aria-label="Tela cheia"
          >
            ⛶
          </button>
          <button
            type="button"
            onClick={() => void closeWindow()}
            className="px-2 py-1 rounded bg-white/5 hover:bg-white/10"
            title="Fechar o pop-out"
            aria-label="Fechar o pop-out"
          >
            ✕
          </button>
        </span>
      </div>
      <div className="flex-1 min-h-0 bg-black flex items-center justify-center">
        {error ? (
          <div className="text-center px-6">
            <p className="text-sm font-semibold">Não consegui abrir a transmissão.</p>
            <p className="text-xs text-zinc-400 mt-1">{error}</p>
            <p className="text-[11px] text-zinc-500 mt-2">Feche esta janela e use “Assistir transmissão” no app.</p>
          </div>
        ) : stream ? (
          <video ref={videoRef} autoPlay playsInline muted={muted} className="w-full h-full object-contain" aria-label={`Transmissão de ${title}`} />
        ) : (
          <p className="text-sm text-zinc-400">{connecting ? "Conectando à transmissão" : "Aguardando a transmissão…"}</p>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Seletor próprio de fonte de captura (só no app de desktop, estilo
// Discord): grade com miniaturas das telas e janelas, opção de áudio do
// sistema quando a fonte é uma tela inteira. A escolha é gravada no main
// antes do getDisplayMedia — o picker do navegador nunca aparece no
// desktop. No web este modal nunca abre (o picker é o do navegador).
// ---------------------------------------------------------------------------
export function CaptureSourceModal({
  picker,
  onConfirm,
  onCancel,
}: {
  picker: CapturePickerState;
  onConfirm: (id: string, audio: boolean, quality: StreamQuality, hidePreview: boolean) => void;
  onCancel: () => void;
}) {
  const screens = picker.sources.filter((s) => isScreenSourceId(s.id));
  const windows = picker.sources.filter((s) => !isScreenSourceId(s.id));
  // Go Live (1.0.20): abas Aplicativos/Telas, igual ao Discord —
  // Aplicativos primeiro. "Somente o jogo" é a aba Aplicativos: a
  // detecção automática do jogo pelo processo não é possível aqui (o
  // desktopCapturer só entrega id/nome/miniatura) — a lista mostra as
  // janelas pelo título e quem transmite escolhe a do jogo. Detecção de
  // jogo + overlay ficam para depois da primeira leva.
  const [shareTab, setShareTab] = useState<"apps" | "screens">(picker.initialTab ?? "apps");
  const [selectedId, setSelectedId] = useState(
    () =>
      (picker.initialTab === "screens" ? screens[0]?.id : windows[0]?.id) ??
      picker.sources[0]?.id ??
      "",
  );
  const [includeAudio, setIncludeAudio] = useState(true);
  // Qualidade Go Live: 480p/720p/1080p/1440p/Fonte e 15/30/60 fps —
  // TUDO liberado para todos por enquanto (decisão do Allef, 2026-12-11
  // 10:38): sem plano pago, sem selo TURBO no seletor.
  const [initialQuality] = useState(readStoredStreamQuality);
  const [resolution, setResolution] = useState<StreamResolution>(initialQuality.resolution);
  const [fps, setFps] = useState<StreamFps>(initialQuality.fps);
  const [focus, setFocus] = useState<StreamFocus>(initialQuality.focus ?? "motion");
  const [hidePreview, setHidePreview] = useState(false);
  const selectedIsScreen = isScreenSourceId(selectedId);

  // Trocar a aba já deixa uma fonte válida selecionada (primeira janela
  // ou primeira tela) para o confirmar não ficar sem nada.
  const pickTab = (tab: "apps" | "screens") => {
    setShareTab(tab);
    if (tab === "apps") {
      if (!windows.some((w) => w.id === selectedId)) setSelectedId(windows[0]?.id ?? "");
    } else if (!screens.some((s) => s.id === selectedId)) {
      setSelectedId(screens[0]?.id ?? "");
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const confirm = () => {
    if (!selectedId) return;
    onConfirm(selectedId, selectedIsScreen && includeAudio, { resolution, fps, focus }, hidePreview);
  };

  const renderSource = (s: CaptureSource) => (
    <button
      key={s.id}
      type="button"
      onClick={() => setSelectedId(s.id)}
      onDoubleClick={confirm}
      aria-pressed={selectedId === s.id}
      title={s.name}
      className={`text-left rounded-xl overflow-hidden border transition ${
        selectedId === s.id
          ? "border-[var(--accent)] ring-2 ring-[var(--accent)]/40"
          : "border-[var(--border)] hover:border-white/30"
      } bg-black/40`}
    >
      {s.thumbnail ? (
        <img src={s.thumbnail} alt={s.name} className="w-full aspect-video object-cover bg-zinc-950" />
      ) : (
        <span className="w-full aspect-video flex items-center justify-center text-2xl bg-zinc-950">🖥️</span>
      )}
      <span className="flex items-center gap-1.5 px-2 py-1.5 text-xs min-w-0">
        {s.appIcon && <img src={s.appIcon} alt="" className="w-4 h-4 shrink-0 rounded-sm" />}
        <span className="truncate">{s.name}</span>
      </span>
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-6" role="dialog" aria-modal="true" aria-label="Escolher o que transmitir">
      <div className="bg-[#313338] rounded-lg w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden shadow-2xl">
        <div className="px-5 pt-4 pb-3 border-b border-[var(--border)]">
          <h3 className="font-bold text-base">
            {picker.mode === "switch" ? "⇄ Alterar janela" : "🖥️ Escolha o que transmitir"}
          </h3>
          <p className="text-xs text-[var(--dim)] mt-0.5">
            {picker.mode === "switch"
              ? "A transmissão atual continua até você confirmar a nova fonte — dá para trocar para só o jogo também."
              : "Aplicativo ou tela inteira — só o app de desktop vê esta lista."}
          </p>
        </div>
        <div className="flex-1 min-w-0 overflow-y-auto custom-scroll p-5 space-y-5">
          {/* Abas Aplicativos / Telas (Go Live, igual ao Discord):
              Aplicativos primeiro — é onde fica o jogo. */}
          <div className="flex gap-1 p-1 rounded-xl bg-black/30 border border-[var(--border)]" role="tablist" aria-label="O que transmitir">
            <button
              type="button"
              role="tab"
              aria-selected={shareTab === "apps"}
              onClick={() => pickTab("apps")}
              className={`flex-1 px-3 py-2 rounded-lg text-sm font-bold transition ${shareTab === "apps" ? "bg-[var(--accent)]/20 text-[var(--accent-soft)] ring-1 ring-[var(--accent)]/40" : "text-[var(--dim)] hover:text-white"}`}
            >
              📱 Aplicativos
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={shareTab === "screens"}
              onClick={() => pickTab("screens")}
              className={`flex-1 px-3 py-2 rounded-lg text-sm font-bold transition ${shareTab === "screens" ? "bg-[var(--accent)]/20 text-[var(--accent-soft)] ring-1 ring-[var(--accent)]/40" : "text-[var(--dim)] hover:text-white"}`}
            >
              🖥️ Telas
            </button>
          </div>
          {shareTab === "screens" ? (
            screens.length > 0 ? (
              <section>
                <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)] mb-2">Telas — tudo o que está no monitor</h4>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">{screens.map(renderSource)}</div>
              </section>
            ) : (
              <p className="text-sm text-[var(--dim)]">Nenhuma tela encontrada para transmitir.</p>
            )
          ) : windows.length > 0 ? (
            <section>
              <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)] mb-2">Aplicativos — escolha a janela (inclusive a do jogo)</h4>
              <p className="text-xs text-[var(--dim)] mb-2">Só a janela escolhida aparece para quem assiste. Procure o jogo pelo título e pela miniatura — a transmissão fica na janela, mesmo que você troque de janela depois. Se você minimizar a janela, quem assiste vê o último quadro congelado — prefira Tela inteira para mostrar várias janelas.</p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">{windows.map(renderSource)}</div>
            </section>
          ) : (
            <p className="text-sm text-[var(--dim)]">Nenhuma janela aberta para transmitir — abra o jogo ou o aplicativo e tente de novo.</p>
          )}
          {picker.sources.length === 0 && (
            <p className="text-sm text-[var(--dim)]">Nenhuma tela ou janela encontrada para transmitir.</p>
          )}
          {/* Qualidade da transmissão (Go Live): resolução e fps — tudo
              liberado para todos por enquanto (sem plano pago). */}
          <section className="space-y-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Qualidade da transmissão</h4>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Resolução">
              {STREAM_RESOLUTIONS.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setResolution(r.id)}
                  aria-pressed={resolution === r.id}
                  className={`px-2.5 py-1.5 rounded-lg border text-xs font-bold transition ${resolution === r.id ? "border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--accent-soft)]" : "border-[var(--border)] bg-black/30 hover:border-white/30"}`}
                >
                  {r.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quadros por segundo">
              {STREAM_FPS_OPTIONS.map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFps(f)}
                  aria-pressed={fps === f}
                  className={`px-2.5 py-1.5 rounded-lg border text-xs font-bold transition ${fps === f ? "border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--accent-soft)]" : "border-[var(--border)] bg-black/30 hover:border-white/30"}`}
                >
                  {f} fps
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Prioridade da imagem">
              {STREAM_FOCUS_OPTIONS.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => setFocus(o.id)}
                  aria-pressed={focus === o.id}
                  className={`px-3 py-2 rounded-lg border text-left transition ${focus === o.id ? "border-[var(--accent)] bg-[var(--accent)]/15" : "border-[var(--border)] bg-black/30 hover:border-white/30"}`}
                >
                  <span className="block text-xs font-bold">{o.label}</span>
                  <span className="block text-[11px] text-[var(--dim)]">{o.hint}</span>
                </button>
              ))}
            </div>
            <p className="text-[11px] text-[var(--dim)]">Dá para trocar a qualidade no meio da transmissão, pela engrenagem do player. Qualidade maior pesa mais na conexão.</p>
          </section>
        </div>
        <div className="px-5 py-3.5 border-t border-[var(--border)] flex items-center justify-between gap-3 flex-wrap">
          <div className="flex flex-col gap-2">
            <label className={`flex items-center gap-2 text-xs select-none ${selectedIsScreen ? "cursor-pointer" : "opacity-40 cursor-not-allowed"}`}>
              <input
                type="checkbox"
                checked={includeAudio}
                disabled={!selectedIsScreen}
                onChange={(e) => setIncludeAudio(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              🔊 Compartilhar áudio
              {!selectedIsScreen ? <span className="text-[var(--dim)]">(só para tela inteira)</span> : <span className="text-[var(--dim)]">— só a fonte compartilhada, sem a voz do canal</span>}
            </label>
            <label className="flex items-center gap-2 text-xs select-none cursor-pointer" title="Quem assiste não vê a prévia automática no palco — entra pelo botão Assistir transmissão">
              <input
                type="checkbox"
                checked={hidePreview}
                onChange={(e) => setHidePreview(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              🙈 Ocultar visualização da transmissão
            </label>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={onCancel} className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-[var(--border)] text-xs font-medium">
              Cancelar
            </button>
            <button
              type="button"
              onClick={confirm}
              disabled={!selectedId}
              className="px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:opacity-90 disabled:opacity-40 text-[var(--accent-ink)] text-xs font-bold"
            >
              {picker.mode === "switch" ? "Alterar janela" : "Transmitir ao vivo"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

type AdminMemberRow = Awaited<ReturnType<typeof api.listMembersAdmin>>["members"][number];

// ---------------------------------------------------------------------------
// Abas de moderação das Config. do servidor (1.0.16 — P0-6/P0-2/P0-3).
// ---------------------------------------------------------------------------

const AUDIT_ACTION_LABELS: Record<string, string> = {
  member_kick: "Expulsar membro",
  member_ban: "Banir membro",
  member_unban: "Desbanir membro",
  member_timeout: "Castigar membro",
  member_timeout_remove: "Remover castigo",
  member_prune: "Remover inativos",
  member_voice_move: "Mover/desconectar na voz",
  member_tag_permission: "Permissão de editar tags",
  message_delete: "Apagar mensagem",
  role_create: "Criar cargo",
  role_update: "Editar cargo",
  role_delete: "Apagar cargo",
  role_reorder: "Reordenar cargos",
  role_assign: "Atribuir cargo",
  role_remove: "Remover cargo",
  role_permissions: "Permissões do cargo",
  channel_create: "Criar canal",
  channel_update: "Editar canal",
  channel_delete: "Apagar canal",
  channel_permissions: "Permissões do canal",
  channel_permissions_sync: "Sincronizar canal",
  channel_category: "Mover canal de categoria",
  category_create: "Criar categoria",
  category_rename: "Renomear categoria",
  category_delete: "Apagar categoria",
  category_permissions: "Permissões da categoria",
  invite_create: "Criar convite",
  invite_revoke: "Revogar convite",
  invite_regenerate: "Regenerar convites",
  group_update: "Editar grupo",
  admin_transfer: "Transferir admin",
  report_resolve: "Resolver denúncia",
  automod_block: "AutoMod: bloquear mensagem",
  automod_warn: "AutoMod: avisar",
  automod_timeout: "AutoMod: castigar",
  automod_rule_create: "AutoMod: criar regra",
  automod_rule_update: "AutoMod: editar regra",
  automod_rule_delete: "AutoMod: apagar regra",
  security_alert: "Alerta de atividade",
  security_alert_channel: "Canal de alerta",
  security_settings: "Limiares de segurança",
  security_pause_invites: "Pausar convites",
  security_pause_dms: "Pausar DMs",
  security_resolve: "Resolver ação de segurança",
  command_override: "Permissão de comando",
  command_override_delete: "Remover permissão de comando",
  // Regras do servidor + nível de verificação (1.0.16 — P0-8/P0-9).
  rules_update: "Editar regras do servidor",
  rules_accept: "Aceitar regras do servidor",
  member_verify: "Verificação manual de membro",
  verification_level: "Nível de verificação",
};

/** Aba Membros (P0-6): visão de moderação — entrada, conta criada em,
    convite usado, cargos, nº de mensagens, aceite de regras (preparado
    para o P0-8) e Sinais (castigo, denúncia, conta nova). Busca,
    ordenação e filtros; ações por linha; ban em massa com confirmação
    (digitar o nome do grupo — o FinFo não tem 2FA); prune. */
// ---------------------------------------------------------------------------
// Config. do servidor — Pacote 7 (1.0.16): Tag do servidor, Engajamento,
// Vantagens de Impulso, Emoji, Figurinhas, Efeitos sonoros, Acesso,
// Integrações, Habilitar comunidade e Modelo do servidor. A ordem segue
// a seção 11 da inspeção ao vivo do Discord.
// ---------------------------------------------------------------------------

// Tag do servidor (Pacote 7): nome de até 4 caracteres + insígnia +
// cor, GRÁTIS no FinFo (no Discord precisa de boost; aqui não há
// boosts). Renderiza ao lado do nome dos membros na lista.
export function ServerTagTab({
  group,
  canEdit,
  saving,
  onSave,
}: {
  group: Group;
  canEdit: boolean;
  saving: boolean;
  onSave: (args: { name?: string | null; badge?: string | null; color?: string | null }) => void;
}) {
  const [name, setName] = useState(group.tag?.name ?? "");
  const [badge, setBadge] = useState(group.tag?.badge ?? "");
  const [color, setColor] = useState(group.tag?.color ?? "#99aab5");
  const [error, setError] = useState("");
  const COLORS = ["#99aab5", "#f04747", "#faa81a", "#f7c948", "#43b581", "#3ba55d", "#5865f2", "#9b59b6", "#e91e63", "#ed4245", "#ffffff", "#1abc9c"];
  return (
    <section className="space-y-3">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Tag do servidor</p>
      <p className="text-xs text-[var(--dim)] leading-relaxed">
        A tag aparece ao lado do nome de todos os membros do grupo. No Discord ela precisa de impulso do servidor — no FinFo é <strong className="text-[var(--text)]">grátis</strong>, porque o FinFo não tem boosts.
      </p>
      {group.tag && (
        <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-black/30 border border-[var(--border)]">
          <span className="text-xs text-[var(--dim)]">Prévia:</span>
          <span className="text-xs font-bold px-2 py-0.5 rounded-full border" style={{ color: group.tag.color, borderColor: group.tag.color }}>
            {group.tag.badge} {group.tag.name}
          </span>
        </div>
      )}
      <div className="space-y-2">
        <div>
          <label htmlFor="server-tag-name" className="block text-xs font-semibold mb-1">Escolha um nome (máx. 4 caracteres)</label>
          <input
            id="server-tag-name"
            value={name}
            onChange={(e) => setName(e.target.value.slice(0, 4))}
            disabled={!canEdit}
            placeholder="Ex.: N£GO"
            aria-label="Nome da tag do servidor"
            className={inputCls}
          />
          <p className="text-[11px] text-[var(--dim)] mt-1">{name.length}/4 caracteres — deixe em branco para remover a tag.</p>
        </div>
        <div>
          <label htmlFor="server-tag-badge" className="block text-xs font-semibold mb-1">Escolha uma insígnia (emoji)</label>
          <input
            id="server-tag-badge"
            value={badge}
            onChange={(e) => setBadge(e.target.value.slice(0, 8))}
            disabled={!canEdit}
            placeholder="Ex.: 👑"
            aria-label="Insígnia da tag do servidor"
            className={inputCls}
          />
        </div>
        <div>
          <span className="block text-xs font-semibold mb-1">Escolha a cor</span>
          <div className="flex flex-wrap gap-1.5 items-center">
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setColor(c)}
                disabled={!canEdit}
                aria-label={`Cor ${c}`}
                aria-pressed={color === c}
                className={`w-7 h-7 rounded-full border-2 ${color === c ? "border-white" : "border-transparent"}`}
                style={{ backgroundColor: c }}
              />
            ))}
            <input
              type="color"
              value={/^#[0-9a-fA-F]{6}$/.test(color) ? color : "#99aab5"}
              onChange={(e) => setColor(e.target.value)}
              disabled={!canEdit}
              aria-label="Cor personalizada da tag"
              className="w-8 h-8 rounded-full bg-transparent cursor-pointer disabled:opacity-40"
            />
          </div>
        </div>
      </div>
      {error && <p className="text-xs text-rose-300">{error}</p>}
      {canEdit && (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              const n = name.trim();
              if (n.length > 4) { setError("O nome da tag tem no máximo 4 caracteres."); return; }
              setError("");
              onSave(n ? { name: n, badge: badge.trim() || null, color } : { name: null });
            }}
            disabled={saving}
            className={btnPrimary}
          >
            {saving ? "Salvando…" : "Salvar tag"}
          </button>
          {group.tag && (
            <button
              type="button"
              onClick={() => { setName(""); setBadge(""); onSave({ name: null }); }}
              disabled={saving}
              className={btnGhost}
            >
              Remover tag
            </button>
          )}
        </div>
      )}
      {!canEdit && <p className="text-xs text-[var(--dim)]">Só o admin ou quem tem Gerenciar Servidor edita a tag.</p>}
    </section>
  );
}

// Engajamento (Pacote 7): notificação padrão do grupo e canal de
// ausentes — os dois controles com lastro existente. O resto é honesto
// "em breve" com o motivo (não inventado).
export function EngagementTab({
  group,
  canEdit,
  saving,
  onSave,
  welcomeSaving,
  onSaveWelcome,
}: {
  group: Group;
  canEdit: boolean;
  saving: boolean;
  onSave: (args: { defaultNotifications?: "all" | "mentions" | "none"; afkChannelId?: string | null; afkTimeoutMinutes?: 1 | 5 | 15 | 30 | 60 }) => void;
  welcomeSaving: boolean;
  onSaveWelcome: (args: { welcomeChannelId: string | null; systemChannelId: string | null; welcomeMessage: string | null }) => void;
}) {
  const [level, setLevel] = useState<"all" | "mentions" | "none">(group.defaultNotifications ?? "all");
  const [afkChannel, setAfkChannel] = useState(group.afkChannelId ?? "");
  const [afkTimeout, setAfkTimeout] = useState(group.afkTimeoutMinutes ?? 15);
  const voiceRooms = (group.rooms ?? []).filter((r) => r.type === "voice" || r.type === "stage");
  // Boas-vindas + mensagens de sistema (1.0.16 — Pacote 9, P1-15).
  const textRooms = (group.rooms ?? []).filter((r) => r.type === "text" || r.type === "announcement");
  const [welcomeChannel, setWelcomeChannel] = useState(group.welcomeChannelId ?? "");
  const [systemChannel, setSystemChannel] = useState(group.systemChannelId ?? "");
  const [welcomeMessage, setWelcomeMessage] = useState(group.welcomeMessage ?? "");
  return (
    <section className="space-y-5">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Engajamento</p>
      <div className="space-y-2">
        <label htmlFor="engagement-default-notif" className="block text-xs font-semibold">Notificação padrão do grupo</label>
        <select
          id="engagement-default-notif"
          value={level}
          onChange={(e) => setLevel(e.target.value as "all" | "mentions" | "none")}
          disabled={!canEdit}
          className={inputCls}
        >
          <option value="all">Todas as mensagens</option>
          <option value="mentions">Somente menções</option>
          <option value="none">Nada</option>
        </select>
        <p className="text-[11px] text-[var(--dim)]">Vale para quem entrar no grupo depois de configurada. Quem já tem uma configuração própria não muda — cada membro pode trocar a sua em Config. de notificação.</p>
      </div>
      <div className="space-y-2">
        <label htmlFor="engagement-afk-channel" className="block text-xs font-semibold">Canal de ausentes</label>
        <select
          id="engagement-afk-channel"
          value={afkChannel}
          onChange={(e) => setAfkChannel(e.target.value)}
          disabled={!canEdit}
          className={inputCls}
        >
          <option value="">Sem canal de ausentes</option>
          {voiceRooms.map((r) => (
            <option key={r.id} value={r.id}>🔊 {r.name}</option>
          ))}
        </select>
        <label htmlFor="engagement-afk-timeout" className="block text-xs font-semibold">Limite de ausência</label>
        <select
          id="engagement-afk-timeout"
          value={afkTimeout}
          onChange={(e) => setAfkTimeout(Number(e.target.value))}
          disabled={!canEdit}
          className={inputCls}
        >
          {[1, 5, 15, 30, 60].map((m) => (
            <option key={m} value={m}>{m === 1 ? "1 minuto" : `${m} minutos`}</option>
          ))}
        </select>
        <p className="text-[11px] text-[var(--dim)]">O canal e o tempo ficam guardados e aparecem aqui. A movimentação automática de quem fica ausente para este canal ainda não existe — não há job de voz no servidor — e por isso não está ligada.</p>
      </div>
      {canEdit && (
        <button
          type="button"
          onClick={() => onSave({ defaultNotifications: level, afkChannelId: afkChannel || null, afkTimeoutMinutes: afkTimeout as 1 | 5 | 15 | 30 | 60 })}
          disabled={saving}
          className={btnPrimary}
        >
          {saving ? "Salvando…" : "Salvar engajamento"}
        </button>
      )}
      {/* Boas-vindas + mensagens de sistema (1.0.16 — Pacote 9, P1-15):
          a mensagem de boas-vindas (editável, {user} pelo nome de quem
          entrou) vai para o canal de boas-vindas; "X entrou no grupo." /
          "X saiu do grupo." vão para o canal de sistema. */}
      <div className="border-t border-[var(--border)] pt-3 space-y-2">
        <p className="text-xs font-semibold">👋 Boas-vindas e mensagens do sistema</p>
        <label htmlFor="engagement-welcome-channel" className="block text-xs font-semibold">Canal de boas-vindas</label>
        <select
          id="engagement-welcome-channel"
          value={welcomeChannel}
          onChange={(e) => setWelcomeChannel(e.target.value)}
          disabled={!canEdit}
          className={inputCls}
        >
          <option value="">— Nenhum —</option>
          {textRooms.map((r) => (
            <option key={r.id} value={r.id}>#{r.name}</option>
          ))}
        </select>
        <label htmlFor="engagement-system-channel" className="block text-xs font-semibold">Canal do sistema</label>
        <select
          id="engagement-system-channel"
          value={systemChannel}
          onChange={(e) => setSystemChannel(e.target.value)}
          disabled={!canEdit}
          className={inputCls}
        >
          <option value="">— Nenhum —</option>
          {textRooms.map((r) => (
            <option key={r.id} value={r.id}>#{r.name}</option>
          ))}
        </select>
        <label htmlFor="engagement-welcome-message" className="block text-xs font-semibold">Mensagem de boas-vindas</label>
        <textarea
          id="engagement-welcome-message"
          value={welcomeMessage}
          onChange={(e) => setWelcomeMessage(e.target.value)}
          rows={2}
          maxLength={500}
          placeholder="Bem-vindo(a) ao grupo, {user}!"
          disabled={!canEdit}
          className={inputCls}
        />
        <p className="text-[11px] text-[var(--dim)]">Use {"{user}"} para o nome de quem entrou. Vazia usa o padrão.</p>
        {canEdit && (
          <button
            type="button"
            onClick={() =>
              onSaveWelcome({
                welcomeChannelId: welcomeChannel || null,
                systemChannelId: systemChannel || null,
                welcomeMessage: welcomeMessage.trim() || null,
              })
            }
            disabled={welcomeSaving}
            className={btnPrimary}
          >
            {welcomeSaving ? "Salvando…" : "Salvar boas-vindas"}
          </button>
        )}
      </div>
    </section>
  );
}

// Vantagens de Impulso (Pacote 7): seção INFORMATIVA — o FinFo não tem
// boosts (decisão do Allef). Mostra os equivalentes que já existem.
export function BoostPerksTab() {
  return (
    <section className="space-y-3">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Vantagens de Impulso</p>
      <p className="text-xs text-[var(--dim)] leading-relaxed">
        O FinFo <strong className="text-[var(--text)]">não tem impulsos de servidor</strong> — é uma decisão de produto do Allef. Nada aqui é pago com boost: os equivalentes já vêm liberados para todo mundo.
      </p>
      <div className="space-y-1.5">
        {[
          ["🖼️ Avatar e banner de perfil grátis", "Foto/GIF de avatar e banner do perfil são grátis para todos — envie a sua imagem ou cole um link."],
          ["🏷️ Tag do servidor grátis", "Nome + insígnia + cor ao lado do nome dos membros, sem precisar de impulso."],
          ["😀 Emojis personalizados grátis", "Emojis do próprio grupo são grátis para os membros (aba Emoji)."],
          ["🎙️ Qualidade de transmissão liberada", "Go Live em alta qualidade para todos, sem plano pago."],
        ].map(([title, desc]) => (
          <div key={title} className="px-3 py-2.5 rounded-xl bg-black/30 border border-[var(--border)]">
            <p className="text-sm font-semibold">{title}</p>
            <p className="text-[11px] text-[var(--dim)] mt-0.5">{desc}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

// Emoji (Pacote 7, P1-13): gestão — upload, nome, listar, excluir; sem
// paywall. O USO no chat (:nome:) é 1.1.0.
export function EmojiTab({
  group,
  token,
  notify,
  canManage,
}: {
  group: Group;
  token: string;
  notify: (msg: string) => void;
  canManage: boolean;
}) {
  const emojisQuery = useQuery({
    queryKey: ["custom-emojis", group.id],
    queryFn: () => api.listCustomEmojis({ groupId: group.id, token }),
  });
  const [name, setName] = useState("");
  const [fileName, setFileName] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement | null>(null);
  const createMut = useMutation({
    mutationFn: async () => api.createCustomEmoji({ groupId: group.id, name, imageUrl, token }),
    onSuccess: () => {
      setError("");
      setName("");
      setFileName("");
      setImageUrl("");
      void emojisQuery.refetch();
      notify("😀 Emoji enviado.");
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Não foi possível enviar o emoji."),
  });
  const deleteMut = useMutation({
    mutationFn: async (emojiId: string) => api.deleteCustomEmoji({ groupId: group.id, emojiId, token }),
    onSuccess: () => {
      void emojisQuery.refetch();
      notify("Emoji excluído.");
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Não foi possível excluir o emoji."),
  });
  const emojis = emojisQuery.data?.emojis ?? [];
  return (
    <section className="space-y-3">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Emoji</p>
      <p className="text-xs text-[var(--dim)] leading-relaxed">
        Emojis personalizados do grupo — grátis, sem paywall. O uso no chat (<span className="mono">:nome:</span>) chega na 1.1.0; aqui é só a gestão.
      </p>
      {canManage && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            if (!imageUrl) { setError("Escolha uma imagem para o emoji."); return; }
            if (!/^[a-z0-9_]{2,32}$/.test(name.trim().toLowerCase())) { setError("O nome precisa ter 2–32 caracteres (letras minúsculas, números e _)."); return; }
            createMut.mutate();
          }}
          className="space-y-2 rounded-xl border border-[var(--border)] bg-black/30 p-3"
        >
          <p className="text-xs font-semibold">Enviar emoji</p>
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            className="hidden"
            aria-label="Imagem do emoji"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              if (f.size > 256 * 1024) { setError("A imagem do emoji precisa ter no máximo 256 KB."); return; }
              const reader = new FileReader();
              reader.onload = () => {
                setImageUrl(String(reader.result ?? ""));
                setFileName(f.name);
                setError("");
              };
              reader.onerror = () => setError("Não consegui ler essa imagem.");
              reader.readAsDataURL(f);
            }}
          />
          <div className="flex items-center gap-2 flex-wrap">
            <button type="button" onClick={() => fileRef.current?.click()} className={btnGhost}>
              🖼️ Escolher imagem (máx. 256 KB)
            </button>
            {imageUrl && <img src={imageUrl} alt={`Prévia do emoji ${fileName}`} className="w-8 h-8 rounded object-contain bg-white/5 border border-[var(--border)]" />}
            <span className="text-xs text-[var(--dim)] truncate">{fileName}</span>
          </div>
          <div className="flex gap-2 flex-wrap">
            <input
              value={name}
              onChange={(e) => setName(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 32))}
              placeholder="nome_do_emoji"
              aria-label="Nome do emoji"
              className={`${inputCls} flex-1 min-w-[160px]`}
            />
            <button type="submit" disabled={createMut.isPending || !imageUrl || !name.trim()} className={btnPrimary}>
              {createMut.isPending ? "Enviando…" : "Enviar emoji"}
            </button>
          </div>
          {error && <p className="text-xs text-rose-300">{error}</p>}
          <p className="text-[11px] text-[var(--dim)]">Limite: 50 emojis por grupo (o mesmo do nível grátis do Discord). PNG, JPEG, GIF ou WebP.</p>
        </form>
      )}
      {!canManage && <p className="text-xs text-[var(--dim)]">Só o admin ou quem tem Criar/gerenciar expressões envia ou exclui emojis.</p>}
      {emojisQuery.isPending ? (
        <p className="text-xs text-[var(--dim)]">Carregando emojis…</p>
      ) : emojis.length === 0 ? (
        <p className="text-xs text-[var(--dim)]">Este grupo ainda não tem emojis personalizados.</p>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {emojis.map((emo) => (
            <div key={emo.id} className="flex items-center gap-2 px-2.5 py-2 rounded-xl bg-black/30 border border-[var(--border)]">
              <img src={emo.imageUrl} alt={`:${emo.name}:`} className="w-8 h-8 rounded object-contain bg-white/5 shrink-0" />
              <span className="text-xs font-semibold truncate flex-1">:{emo.name}:</span>
              {canManage && (
                <button
                  type="button"
                  onClick={() => deleteMut.mutate(emo.id)}
                  disabled={deleteMut.isPending}
                  aria-label={`Excluir emoji :${emo.name}:`}
                  className="px-2 py-1 rounded-lg bg-white/5 hover:bg-rose-500/15 text-rose-300 text-xs disabled:opacity-50"
                >
                  🗑️
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// Acesso (1.0.16 — Pacote 9, P1-11): modo de entrada clicável +
// perguntas de solicitação + tela de aprovação. Grupos são privados
// por decisão de produto, então "Descobrível" segue só informativa.
export function AccessTab({
  group,
  token,
  notify,
  onOpenSecurity,
  onOpenOnboarding,
  canManageJoin,
  canReview,
}: {
  group: Group;
  token: string;
  notify: (msg: string) => void;
  onOpenSecurity: () => void;
  onOpenOnboarding: () => void;
  canManageJoin: boolean;
  canReview: boolean;
}) {
  const queryClient = useQueryClient();
  const current = group.joinMode ?? "invite_only";
  const setModeMut = useMutation({
    mutationFn: (mode: "invite_only" | "request") => api.setJoinMode({ groupId: group.id, mode, token }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["state"] });
      notify("Modo de entrada salvo.");
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao salvar o modo de entrada."),
  });
  return (
    <section className="space-y-4">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Acesso</p>
      <div className="space-y-1.5">
        <p className="text-xs font-semibold">Como se entra neste grupo</p>
        {([
          ["invite_only", "Apenas por convite", "Quem tem o link de convite entra direto.", "invite_only"],
          ["request", "Mediante solicitação", "Quem pede para entrar responde perguntas e aguarda aprovação de um administrador ou de quem tem Expulsar. Links criados por quem tem Expulsar, admin ou o dono continuam entrando direto.", "request"],
          ["discover", "Descobrível", "Grupos públicos listados para qualquer um descobrir. Não se aplica ao FinFo: os grupos são privados por decisão de produto.", null],
        ] as const).map(([id, label, desc, mode]) => {
          const isCurrent = current === id;
          const clickable = mode !== null && canManageJoin;
          return (
            <button
              key={id}
              type="button"
              disabled={!clickable}
              onClick={() => mode && setModeMut.mutate(mode)}
              className={`w-full text-left px-3 py-2.5 rounded-xl border ${isCurrent ? "bg-[var(--accent)]/10 border-[var(--accent)]/40" : "bg-black/30 border-[var(--border)]"} ${clickable ? "hover:border-[var(--accent)]/60 cursor-pointer" : "opacity-70 cursor-default"}`}
            >
              <p className="text-sm font-semibold">
                {label}
                {isCurrent ? " ✓ atual" : ""}
              </p>
              <p className="text-[11px] text-[var(--dim)] mt-0.5">{desc}</p>
            </button>
          );
        })}
        <p className="text-[11px] text-[var(--dim)]">
          {canManageJoin ? "Clique num modo para trocar." : "Só quem tem Gerenciar Servidor troca o modo de entrada."}
          {" "}As perguntas do onboarding (aba “Canais e Cargos”) continuam valendo na entrada — responda-as depois de aceitar o convite.
        </p>
      </div>
      {current === "request" && canManageJoin && (
        <JoinQuestionsEditor group={group} token={token} notify={notify} />
      )}
      {current === "request" && canReview && (
        <JoinRequestsSection group={group} token={token} notify={notify} />
      )}
      <div className="space-y-1.5">
        <p className="text-xs font-semibold">Regras do servidor</p>
        <p className="text-xs text-[var(--dim)]">
          {group.rules.length === 0
            ? "Este grupo ainda não tem regras — quem entra pode falar sem aceitar nada."
            : `Este grupo tem ${group.rules.length} ${group.rules.length === 1 ? "regra" : "regras"} — novos membros precisam aceitar antes de falar.`}
        </p>
        <button type="button" onClick={onOpenSecurity} className={btnGhost}>
          🚨 Abrir Configurações de Segurança
        </button>
        <button type="button" onClick={onOpenOnboarding} className={btnGhost}>
          🎯 Abrir Onboarding (Canais e Cargos)
        </button>
      </div>
      <p className="text-xs text-[var(--dim)] leading-relaxed">
        Servidor com restrição de idade: o FinFo já exige 18+ no cadastro (LGPD), então não há uma trava extra por grupo.
      </p>
    </section>
  );
}

// Perguntas de solicitação de entrada (1.0.16 — Pacote 9, P1-11).
function JoinQuestionsEditor({ group, token, notify }: { group: Group; token: string; notify: (msg: string) => void }) {
  const queryClient = useQueryClient();
  const questionsQuery = useQuery({
    queryKey: ["join-questions", group.id],
    queryFn: () => api.listJoinQuestions({ groupId: group.id, token }),
  });
  const [draft, setDraft] = useState<string[] | null>(null);
  const shown = draft ?? questionsQuery.data?.questions.map((q) => q.question) ?? [];
  const saveMut = useMutation({
    mutationFn: (qs: string[]) => api.setJoinQuestions({ groupId: group.id, questions: qs, token }),
    onSuccess: () => {
      setDraft(null);
      void queryClient.invalidateQueries({ queryKey: ["join-questions", group.id] });
      notify("Perguntas de entrada salvas.");
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao salvar as perguntas."),
  });
  const clean = shown.map((s) => s.trim()).filter(Boolean);
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-semibold">Perguntas para quem pede para entrar</p>
      <p className="text-[11px] text-[var(--dim)]">Até 10 perguntas, de 1 a 200 caracteres. Quem pede responde todas; sem perguntas, o pedido vai direto para aprovação.</p>
      {shown.map((q, i) => (
        <div key={i} className="flex gap-2">
          <input
            value={q}
            onChange={(e) => {
              const next = [...shown];
              next[i] = e.target.value;
              setDraft(next);
            }}
            maxLength={200}
            placeholder={`Pergunta ${i + 1}`}
            className={inputCls}
          />
          <button
            type="button"
            onClick={() => setDraft(shown.filter((_, j) => j !== i))}
            className="px-2 py-1 rounded-lg bg-white/5 hover:bg-rose-500/15 text-rose-300 text-xs shrink-0"
          >
            🗑️
          </button>
        </div>
      ))}
      {shown.length < 10 && (
        <button type="button" onClick={() => setDraft([...shown, ""])} className={btnGhost}>
          + Adicionar pergunta
        </button>
      )}
      <button type="button" onClick={() => saveMut.mutate(clean)} disabled={saveMut.isPending} className={btnPrimary}>
        {saveMut.isPending ? "Salvando…" : "Salvar perguntas"}
      </button>
    </div>
  );
}

// Tela de aprovação de solicitações (1.0.16 — Pacote 9, P1-11).
function JoinRequestsSection({ group, token, notify }: { group: Group; token: string; notify: (msg: string) => void }) {
  const queryClient = useQueryClient();
  const requestsQuery = useQuery({
    queryKey: ["join-requests", group.id],
    queryFn: () => api.listJoinRequests({ groupId: group.id, token }),
    refetchInterval: 10000,
  });
  const reviewMut = useMutation({
    mutationFn: (args: { requestId: string; approve: boolean }) => api.reviewJoinRequest({ groupId: group.id, ...args, token }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["join-requests", group.id] });
      void queryClient.invalidateQueries({ queryKey: ["state"] });
      notify(res.status === "approved" ? "Solicitação aprovada — o membro entrou no grupo." : "Solicitação recusada.");
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao revisar a solicitação."),
  });
  const requests = requestsQuery.data?.requests ?? [];
  const pending = requests.filter((r) => r.status === "pending");
  const decided = requests.filter((r) => r.status !== "pending");
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-semibold">Solicitações de entrada {pending.length > 0 ? `(${pending.length} pendente${pending.length === 1 ? "" : "s"})` : ""}</p>
      {requestsQuery.isPending && <p className="text-xs text-[var(--dim)]">Carregando solicitações…</p>}
      {requests.length === 0 && !requestsQuery.isPending && (
        <p className="text-xs text-[var(--dim)]">Ninguém pediu para entrar ainda.</p>
      )}
      {pending.map((r) => (
        <div key={r.id} className="px-3 py-2.5 rounded-xl bg-black/30 border border-[var(--border)] space-y-1.5">
          <p className="text-sm font-semibold">{r.userName}</p>
          {r.answers.length === 0 && <p className="text-[11px] text-[var(--dim)]">Sem respostas (o grupo não tinha perguntas quando pediu).</p>}
          {r.answers.map((a, i) => (
            <p key={i} className="text-xs text-[var(--dim)] leading-relaxed">
              <span className="text-[var(--text)] font-semibold">Resposta {i + 1}:</span> {a || "—"}
            </p>
          ))}
          <p className="text-[11px] text-[var(--dim)]">Pedido em {new Date(r.createdAt).toLocaleString("pt-BR")}</p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => reviewMut.mutate({ requestId: r.id, approve: true })}
              disabled={reviewMut.isPending}
              className={btnPrimary}
            >
              ✓ Aprovar
            </button>
            <button
              type="button"
              onClick={() => reviewMut.mutate({ requestId: r.id, approve: false })}
              disabled={reviewMut.isPending}
              className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 text-xs font-semibold"
            >
              ✕ Recusar
            </button>
          </div>
        </div>
      ))}
      {decided.length > 0 && (
        <details className="text-xs text-[var(--dim)]">
          <summary className="cursor-pointer font-semibold text-[var(--text)]">Decididas ({decided.length})</summary>
          {decided.map((r) => (
            <p key={r.id} className="mt-1">
              {r.userName} — {r.status === "approved" ? "aprovada" : "recusada"}
              {r.reviewedByName ? ` por ${r.reviewedByName}` : ""}.
            </p>
          ))}
        </details>
      )}
    </div>
  );
}

// Integrações (1.0.16 — Pacote 9, P1-2): webhooks de verdade (criar,
// copiar URL, editar, excluir) + bots/apps do grupo.
export function IntegrationsTab({ group, token, notify }: { group: Group; token: string; notify: (msg: string) => void }) {
  const queryClient = useQueryClient();
  const commandsQuery = useQuery({
    queryKey: ["group-commands", group.id],
    queryFn: () => api.listGroupCommands({ groupId: group.id, token }),
  });
  const webhooksQuery = useQuery({
    queryKey: ["webhooks", group.id],
    queryFn: () => api.listWebhooks({ groupId: group.id, token }),
  });
  const appNames = new Set((commandsQuery.data?.commands ?? []).map((c) => c.appId));
  const textRooms = (group.rooms ?? []).filter((r) => r.type === "text" || r.type === "announcement");
  const [name, setName] = useState("");
  const [channelId, setChannelId] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string; channelId: string } | null>(null);
  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ["webhooks", group.id] });
  const createMut = useMutation({
    mutationFn: () => api.createWebhook({ groupId: group.id, channelId, name: name.trim() || "Webhook", token }),
    onSuccess: () => {
      invalidate();
      setName("");
      setChannelId("");
      notify("Webhook criado — copie a URL dele na lista.");
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao criar o webhook."),
  });
  const updateMut = useMutation({
    mutationFn: () => api.updateWebhook({ groupId: group.id, webhookId: editing!.id, name: editing!.name.trim() || undefined, channelId: editing!.channelId || undefined, token }),
    onSuccess: () => {
      invalidate();
      setEditing(null);
      notify("Webhook atualizado.");
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao atualizar o webhook."),
  });
  const deleteMut = useMutation({
    mutationFn: (webhookId: string) => api.deleteWebhook({ groupId: group.id, webhookId, token }),
    onSuccess: invalidate,
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao excluir o webhook."),
  });
  const webhooks = webhooksQuery.data?.webhooks ?? [];
  const copyUrl = (w: { id: string; token: string }) => {
    const url = `${window.location.origin}/webhooks/${w.id}/${w.token}`;
    void navigator.clipboard?.writeText(url).then(
      () => notify("URL do webhook copiada."),
      () => notify(`URL do webhook: ${url}`),
    );
  };
  return (
    <section className="space-y-3">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Integrações</p>
      <div className="space-y-2">
        <p className="text-xs font-semibold">Webhooks — {webhooks.length} {webhooks.length === 1 ? "webhook" : "webhooks"} (máx. 50 por grupo)</p>
        <p className="text-[11px] text-[var(--dim)] leading-relaxed">
          Um webhook recebe mensagens de fora (bots, alertas, automações) no formato do Discord — POST na URL dele com
          {" { content, embeds, username, avatar_url } "}. A mensagem chega no canal com o peão 🔗 e o nome do webhook.
        </p>
        {webhooksQuery.isPending && <p className="text-xs text-[var(--dim)]">Carregando webhooks…</p>}
        {webhooks.map((w) => (
          <div key={w.id} className="px-3 py-2.5 rounded-xl bg-black/30 border border-[var(--border)] space-y-1.5">
            {editing?.id === w.id ? (
              <>
                <input
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  maxLength={100}
                  className={inputCls}
                />
                <select value={editing.channelId} onChange={(e) => setEditing({ ...editing, channelId: e.target.value })} className={inputCls}>
                  {textRooms.map((r) => (
                    <option key={r.id} value={r.id}>#{r.name}</option>
                  ))}
                </select>
                <div className="flex gap-2">
                  <button type="button" onClick={() => updateMut.mutate()} disabled={updateMut.isPending} className={btnPrimary}>
                    {updateMut.isPending ? "Salvando…" : "Salvar"}
                  </button>
                  <button type="button" onClick={() => setEditing(null)} className={btnGhost}>Cancelar</button>
                </div>
              </>
            ) : (
              <>
                <p className="text-sm font-semibold">🔗 {w.name}</p>
                <p className="text-[11px] text-[var(--dim)]">#{w.channelName} · criado por {w.createdByName ?? "alguém"} · {new Date(w.createdAt).toLocaleDateString("pt-BR")}</p>
                <div className="flex gap-2 flex-wrap">
                  <button type="button" onClick={() => copyUrl(w)} className={btnGhost}>📋 Copiar URL</button>
                  <button type="button" onClick={() => setEditing({ id: w.id, name: w.name, channelId: w.channelId })} className={btnGhost}>✏️ Editar</button>
                  <button
                    type="button"
                    onClick={() => deleteMut.mutate(w.id)}
                    disabled={deleteMut.isPending}
                    className="px-2 py-1 rounded-lg bg-white/5 hover:bg-rose-500/15 text-rose-300 text-xs"
                  >
                    🗑️ Excluir
                  </button>
                </div>
              </>
            )}
          </div>
        ))}
        <div className="px-3 py-2.5 rounded-xl bg-black/30 border border-[var(--border)] space-y-2">
          <p className="text-xs font-semibold">Criar webhook</p>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={100}
            placeholder="Nome do webhook (ex.: Alertas)"
            className={inputCls}
          />
          <select value={channelId} onChange={(e) => setChannelId(e.target.value)} className={inputCls}>
            <option value="">Escolha o canal…</option>
            {textRooms.map((r) => (
              <option key={r.id} value={r.id}>#{r.name}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => createMut.mutate()}
            disabled={createMut.isPending || !channelId}
            className={btnPrimary}
          >
            {createMut.isPending ? "Criando…" : "Criar webhook"}
          </button>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-2">
        <div className="px-3 py-2.5 rounded-xl bg-black/30 border border-[var(--border)]">
          <p className="text-sm font-semibold">Bots e Apps — {appNames.size} {appNames.size === 1 ? "app" : "apps"}</p>
          <p className="text-[11px] text-[var(--dim)] mt-0.5">Apps instalados neste grupo (com comandos). A gestão de comandos fica na aba Comandos.</p>
        </div>
        <div className="px-3 py-2.5 rounded-xl bg-black/30 border border-[var(--border)]">
          <p className="text-sm font-semibold">Canais Seguidos — 0 canais</p>
          <p className="text-[11px] text-[var(--dim)] mt-0.5">Seguir canal de anúncio de outro servidor não se aplica ao FinFo: os grupos são isolados e privados.</p>
        </div>
      </div>
    </section>
  );
}

// Onboarding (1.0.16 — Pacote 9, P1-1): aba "Canais e Cargos" —
// editor das perguntas (quem pode gerenciar) + "Minhas respostas"
// (todo membro troca as suas depois).
export function OnboardingTab({
  group,
  token,
  notify,
  canManage,
}: {
  group: Group;
  token: string;
  notify: (msg: string) => void;
  canManage: boolean;
}) {
  const queryClient = useQueryClient();
  const onboardingQuery = useQuery({
    queryKey: ["onboarding", group.id],
    queryFn: () => api.listOnboarding({ groupId: group.id, token }),
  });
  const questions = onboardingQuery.data?.questions ?? [];
  const saveMut = useMutation({
    mutationFn: (draft: OnboardingDraft) =>
      api.setOnboarding({
        groupId: group.id,
        token,
        defaultChannels: draft.defaultChannels,
        questions: draft.questions.map((q) => ({
          id: q.id,
          question: q.question,
          askBeforeJoin: q.askBeforeJoin,
          allowMultiple: q.allowMultiple,
          required: q.required,
          answers: q.answers.map((a) => ({
            id: a.id,
            label: a.label,
            emoji: a.emoji || "",
            channelIds: a.channelIds,
            roleIds: a.roleIds,
          })),
        })),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["onboarding", group.id] });
      void queryClient.invalidateQueries({ queryKey: ["state"] });
      notify("Onboarding salvo.");
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao salvar o onboarding."),
  });
  return (
    <section className="space-y-4">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Canais e Cargos</p>
      <p className="text-xs text-[var(--dim)] leading-relaxed">
        As perguntas do onboarding aparecem para quem entra no grupo (depois de aceitar o convite e as regras). Cada resposta
        atribui canais e/ou cargos. As marcadas “antes de entrar” e obrigatórias precisam ser respondidas na entrada — depois,
        cada membro troca as suas aqui.
      </p>
      {onboardingQuery.isPending && <p className="text-xs text-[var(--dim)]">Carregando onboarding…</p>}
      {canManage && onboardingQuery.data && (
        <OnboardingEditor
          group={group}
          initial={onboardingQuery.data}
          saving={saveMut.isPending}
          onSave={(draft) => saveMut.mutate(draft)}
        />
      )}
      {!canManage && questions.length === 0 && !onboardingQuery.isPending && (
        <p className="text-xs text-[var(--dim)]">Este grupo ainda não tem perguntas de onboarding.</p>
      )}
      {questions.length > 0 && (
        <OnboardingAnswersForm
          group={group}
          token={token}
          notify={notify}
          questions={questions}
          submitLabel="Salvar minhas respostas"
        />
      )}
    </section>
  );
}

type OnboardingDraftQuestion = {
  id?: string;
  question: string;
  askBeforeJoin: boolean;
  allowMultiple: boolean;
  required: boolean;
  answers: { id?: string; label: string; emoji: string; channelIds: string[]; roleIds: string[] }[];
};
type OnboardingDraft = { defaultChannels: string[]; questions: OnboardingDraftQuestion[] };

// Editor de onboarding (quem pode gerenciar): canais padrão +
// perguntas com respostas (emoji, canais, cargos).
function OnboardingEditor({
  group,
  initial,
  saving,
  onSave,
}: {
  group: Group;
  initial: { defaultChannels: string[]; questions: Awaited<ReturnType<typeof api.listOnboarding>>["questions"] };
  saving: boolean;
  onSave: (draft: OnboardingDraft) => void;
}) {
  const textRooms = (group.rooms ?? []).filter((r) => r.type === "text" || r.type === "announcement" || r.type === "forum");
  const roles = group.roles ?? [];
  const [draft, setDraft] = useState<OnboardingDraft>(() => ({
    defaultChannels: initial.defaultChannels,
    questions: initial.questions.map((q) => ({
      id: q.id,
      question: q.question,
      askBeforeJoin: q.askBeforeJoin,
      allowMultiple: q.allowMultiple,
      required: q.required,
      answers: q.answers.map((a) => ({ id: a.id, label: a.label, emoji: a.emoji ?? "", channelIds: a.channelIds, roleIds: a.roleIds })),
    })),
  }));
  const setQ = (i: number, patch: Partial<OnboardingDraftQuestion>) =>
    setDraft((d) => ({ ...d, questions: d.questions.map((q, j) => (j === i ? { ...q, ...patch } : q)) }));
  const setA = (qi: number, ai: number, patch: Partial<OnboardingDraftQuestion["answers"][number]>) =>
    setDraft((d) => ({
      ...d,
      questions: d.questions.map((q, j) =>
        j === qi ? { ...q, answers: q.answers.map((a, k) => (k === ai ? { ...a, ...patch } : a)) } : q,
      ),
    }));
  const toggleIn = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <p className="text-xs font-semibold">Canais padrão</p>
        <p className="text-[11px] text-[var(--dim)]">Todo mundo que entra já vê estes canais (sem precisar responder nada). O Discord exige no mínimo 7 — o FinFo não impõe o mínimo.</p>
        <div className="flex flex-wrap gap-1.5">
          {textRooms.map((r) => {
            const on = draft.defaultChannels.includes(r.id);
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => setDraft((d) => ({ ...d, defaultChannels: toggleIn(d.defaultChannels, r.id) }))}
                className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${on ? "bg-[var(--accent)]/20 border-[var(--accent)]/50" : "bg-black/30 border-[var(--border)] text-[var(--dim)]"}`}
              >
                #{r.name}
              </button>
            );
          })}
        </div>
      </div>
      {draft.questions.map((q, qi) => (
        <div key={q.id ?? `new-${qi}`} className="px-3 py-2.5 rounded-xl bg-black/30 border border-[var(--border)] space-y-2">
          <input
            value={q.question}
            onChange={(e) => setQ(qi, { question: e.target.value })}
            maxLength={200}
            placeholder="Pergunta (ex.: Quais jogos você joga?)"
            className={inputCls}
          />
          <div className="flex flex-wrap gap-3 text-xs">
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={q.askBeforeJoin} onChange={(e) => setQ(qi, { askBeforeJoin: e.target.checked })} />
              Perguntar antes de entrar
            </label>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={q.allowMultiple} onChange={(e) => setQ(qi, { allowMultiple: e.target.checked })} />
              Várias respostas
            </label>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={q.required} onChange={(e) => setQ(qi, { required: e.target.checked })} />
              Obrigatória
            </label>
          </div>
          {q.answers.map((a, ai) => (
            <div key={a.id ?? `new-a-${ai}`} className="space-y-1.5 rounded-lg border border-[var(--border)] p-2">
              <div className="flex gap-2">
                <input
                  value={a.emoji}
                  onChange={(e) => setA(qi, ai, { emoji: e.target.value })}
                  maxLength={8}
                  placeholder="😀"
                  aria-label="Emoji da resposta"
                  className={`${inputCls} !w-14 shrink-0 text-center`}
                />
                <input
                  value={a.label}
                  onChange={(e) => setA(qi, ai, { label: e.target.value })}
                  maxLength={100}
                  placeholder="Resposta (ex.: Tibia)"
                  className={inputCls}
                />
                <button
                  type="button"
                  onClick={() => setQ(qi, { answers: q.answers.filter((_, k) => k !== ai) })}
                  className="px-2 py-1 rounded-lg bg-white/5 hover:bg-rose-500/15 text-rose-300 text-xs shrink-0"
                >
                  🗑️
                </button>
              </div>
              <p className="text-[11px] font-semibold">Atribui canais:</p>
              <div className="flex flex-wrap gap-1.5">
                {textRooms.map((r) => {
                  const on = a.channelIds.includes(r.id);
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setA(qi, ai, { channelIds: toggleIn(a.channelIds, r.id) })}
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${on ? "bg-[var(--accent)]/20 border-[var(--accent)]/50" : "bg-black/30 border-[var(--border)] text-[var(--dim)]"}`}
                    >
                      #{r.name}
                    </button>
                  );
                })}
              </div>
              {roles.length > 0 && (
                <>
                  <p className="text-[11px] font-semibold">Atribui cargos:</p>
                  <div className="flex flex-wrap gap-1.5">
                    {roles.map((role) => {
                      const on = a.roleIds.includes(role.id);
                      return (
                        <button
                          key={role.id}
                          type="button"
                          onClick={() => setA(qi, ai, { roleIds: toggleIn(a.roleIds, role.id) })}
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${on ? "bg-[var(--accent)]/20 border-[var(--accent)]/50" : "bg-black/30 border-[var(--border)] text-[var(--dim)]"}`}
                        >
                          {role.name}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          ))}
          {q.answers.length < 6 && (
            <button
              type="button"
              onClick={() => setQ(qi, { answers: [...q.answers, { label: "", emoji: "", channelIds: [], roleIds: [] }] })}
              className={btnGhost}
            >
              + Adicionar resposta
            </button>
          )}
          <button
            type="button"
            onClick={() => setDraft((d) => ({ ...d, questions: d.questions.filter((_, j) => j !== qi) }))}
            className="px-2 py-1 rounded-lg bg-white/5 hover:bg-rose-500/15 text-rose-300 text-xs"
          >
            🗑️ Excluir pergunta
          </button>
        </div>
      ))}
      {draft.questions.length < 10 && (
        <button
          type="button"
          onClick={() =>
            setDraft((d) => ({
              ...d,
              questions: [...d.questions, { question: "", askBeforeJoin: true, allowMultiple: false, required: false, answers: [{ label: "", emoji: "", channelIds: [], roleIds: [] }] }],
            }))
          }
          className={btnGhost}
        >
          + Adicionar pergunta
        </button>
      )}
      <button type="button" onClick={() => onSave(draft)} disabled={saving} className={btnPrimary}>
        {saving ? "Salvando…" : "Salvar onboarding"}
      </button>
    </div>
  );
}

// Formulário de respostas do onboarding (1.0.16 — Pacote 9, P1-1):
// usado na aba "Canais e Cargos" e no modal de entrada. `onlyBeforeJoin`
// filtra só as perguntas de antes de entrar (modal); `required` trava
// o botão Concluir até responder (o servidor não bloqueia o chat).
export function OnboardingAnswersForm({
  group,
  token,
  notify,
  questions,
  submitLabel,
  onlyBeforeJoin,
  onDone,
}: {
  group: Group;
  token: string;
  notify: (msg: string) => void;
  questions: Awaited<ReturnType<typeof api.listOnboarding>>["questions"];
  submitLabel: string;
  onlyBeforeJoin?: boolean;
  onDone?: () => void;
}) {
  const shown = onlyBeforeJoin ? questions.filter((q) => q.askBeforeJoin) : questions;
  const [picked, setPicked] = useState<Record<string, string[]>>(() =>
    Object.fromEntries(questions.map((q) => [q.id, q.myAnswerIds ?? []])),
  );
  const queryClient = useQueryClient();
  const submitMut = useMutation({
    mutationFn: () =>
      api.submitOnboarding({
        groupId: group.id,
        token,
        answers: shown.map((q) => ({ questionId: q.id, answerIds: picked[q.id] ?? [] })),
      }),
    onSuccess: (res) => {
      // O estado devolvido já traz os canais/cargos atribuídos —
      // aplica direto na query de estado (mesma chave do App).
      queryClient.setQueryData(["state", token], res.state);
      notify("Respostas salvas — canais e cargos aplicados.");
      onDone?.();
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao salvar as respostas."),
  });
  const missingRequired = shown.filter((q) => q.required && (picked[q.id] ?? []).length === 0);
  return (
    <div className="space-y-3">
      {shown.length === 0 && (
        <p className="text-xs text-[var(--dim)]">Nenhuma pergunta para responder aqui.</p>
      )}
      {shown.map((q) => {
        const sel = picked[q.id] ?? [];
        return (
          <div key={q.id} className="space-y-1.5">
            <p className="text-xs font-semibold">
              {q.question}
              {q.required ? " *" : ""}
              {q.allowMultiple ? " (várias)" : ""}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {q.answers.map((a) => {
                const on = sel.includes(a.id);
                return (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => {
                      const next = q.allowMultiple
                        ? on
                          ? sel.filter((x) => x !== a.id)
                          : [...sel, a.id]
                        : [a.id];
                      setPicked((p) => ({ ...p, [q.id]: next }));
                    }}
                    className={`px-2.5 py-1.5 rounded-full text-xs font-semibold border ${on ? "bg-[var(--accent)]/20 border-[var(--accent)]/50" : "bg-black/30 border-[var(--border)]"}`}
                  >
                    {a.emoji ? `${a.emoji} ` : ""}{a.label}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
      {missingRequired.length > 0 && (
        <p className="text-[11px] text-amber-300">
          Falta responder {missingRequired.length === 1 ? "a pergunta obrigatória" : "perguntas obrigatórias"}: {missingRequired.map((q) => q.question).join("; ")}.
        </p>
      )}
      <button
        type="button"
        onClick={() => submitMut.mutate()}
        disabled={submitMut.isPending || missingRequired.length > 0}
        className={btnPrimary}
      >
        {submitMut.isPending ? "Salvando…" : submitLabel}
      </button>
    </div>
  );
}

// Painel do palco (1.0.16 — Pacote 9, P1-3): tópico, ao vivo,
// oradores em cima, plateia embaixo, "Levantar a mão" e controles
// do moderador. Fica no topo da coluna de chat da sala de palco.
// Limites do FinFo sem impulsos: 50 com vídeo/tela, 10.000 só áudio.
export function StagePanel({
  group,
  room,
  token,
  notify,
  voice,
}: {
  group: Group;
  room: Group["rooms"][number];
  token: string;
  notify: (msg: string) => void;
  voice: VoiceApi;
}) {
  const queryClient = useQueryClient();
  const stageQuery = useQuery({
    queryKey: ["stage-state", room.id],
    queryFn: () => api.getStageState({ roomId: room.id, token }),
    refetchInterval: 5000,
  });
  const st = stageQuery.data;
  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ["stage-state", room.id] });
  const [topicDraft, setTopicDraft] = useState<string | null>(null);
  const topicMut = useMutation({
    mutationFn: (topic: string) => api.setStageTopic({ roomId: room.id, topic, token }),
    onSuccess: invalidate,
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao salvar o tópico."),
  });
  const liveMut = useMutation({
    mutationFn: (live: boolean) => api.setStageLive({ roomId: room.id, live, token }),
    onSuccess: invalidate,
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao mudar o estado ao vivo."),
  });
  const requestsMut = useMutation({
    mutationFn: (enabled: boolean) => api.setStageRequests({ roomId: room.id, enabled, token }),
    onSuccess: invalidate,
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao mudar os pedidos."),
  });
  const handMut = useMutation({
    mutationFn: (raise: boolean) => (raise ? api.raiseHand({ roomId: room.id, token }) : api.lowerHand({ roomId: room.id, token })),
    onSuccess: invalidate,
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao levantar/abaixar a mão."),
  });
  const inviteMut = useMutation({
    mutationFn: (userId: string) => api.inviteToSpeak({ roomId: room.id, userId, token }),
    onSuccess: () => {
      invalidate();
      notify("Convidado(a) para falar no palco.");
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao convidar para falar."),
  });
  const moveMut = useMutation({
    mutationFn: (userId: string) => api.moveToAudience({ roomId: room.id, userId, token }),
    onSuccess: invalidate,
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao mover para a plateia."),
  });
  const inVoice = voice.voiceRoomId === room.id;
  // Meu userId vem da minha linha de presença (peerId é aleatório por
  // sessão, não é o id da conta) — é ele que o hand raise carrega.
  const myUserId = voice.participants.find((p) => p.peerId === voice.peerId)?.userId ?? null;
  const iRaised = myUserId !== null && (st?.handRaises.some((h) => h.userId === myUserId) ?? false);
  return (
    <div className="mx-3 mt-2 rounded-xl border border-[var(--border)] bg-black/30 px-3 py-2.5 space-y-2 shrink-0">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-sm font-bold">🎤 Palco</span>
        {st?.live && <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[11px] font-bold">● AO VIVO</span>}
        {!st?.live && <span className="px-1.5 py-0.5 rounded bg-white/5 text-[var(--dim)] text-[11px] font-semibold">Parado</span>}
        {inVoice && voice.audience && <span className="px-1.5 py-0.5 rounded bg-white/5 text-[var(--dim)] text-[11px]">Você está na plateia — sem microfone</span>}
        {inVoice && !voice.audience && <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[11px] font-semibold">Você está falando</span>}
      </div>
      {st?.amModerator ? (
        <div className="flex gap-2 items-center flex-wrap">
          <input
            value={topicDraft ?? st?.topic ?? ""}
            onChange={(e) => setTopicDraft(e.target.value)}
            onBlur={() => {
              if (topicDraft !== null && topicDraft !== (st?.topic ?? "")) topicMut.mutate(topicDraft);
              setTopicDraft(null);
            }}
            maxLength={200}
            placeholder="Tópico do palco…"
            className={inputCls}
          />
          <button type="button" onClick={() => liveMut.mutate(!(st?.live ?? false))} disabled={liveMut.isPending} className={btnPrimary}>
            {st?.live ? "⏸️ Parar ao vivo" : "▶️ Entrar ao vivo"}
          </button>
          <label className="flex items-center gap-1.5 text-xs">
            <input
              type="checkbox"
              checked={st?.requestsEnabled ?? true}
              onChange={(e) => requestsMut.mutate(e.target.checked)}
            />
            Pedidos para falar ligados
          </label>
        </div>
      ) : (
        <p className="text-xs text-[var(--dim)]">{st?.topic ? st.topic : "Sem tópico definido."}</p>
      )}
      {stageQuery.isPending && <p className="text-xs text-[var(--dim)]">Carregando palco…</p>}
      {st && (
        <>
          <div className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">
              Oradores ({st.speakers.length})
            </p>
            {st.speakers.length === 0 && <p className="text-xs text-[var(--dim)]">Ninguém falando no momento.</p>}
            {st.speakers.map((s) => (
              <div key={s.userId} className="flex items-center gap-2 text-xs">
                <span className="font-semibold">{s.name}</span>
                {s.isModerator && <span className="text-[var(--dim)]">· moderador</span>}
                {st.amModerator && !s.isModerator && (
                  <button
                    type="button"
                    onClick={() => moveMut.mutate(s.userId)}
                    disabled={moveMut.isPending}
                    className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/10 text-[11px]"
                  >
                    Mover para a plateia
                  </button>
                )}
              </div>
            ))}
          </div>
          {st.handRaises.length > 0 && (
            <div className="space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">
                Mãos levantadas ({st.handRaises.length})
              </p>
              {st.handRaises.map((h) => (
                <div key={h.userId} className="flex items-center gap-2 text-xs">
                  <span>🙋 {h.name}</span>
                  {st.amModerator && (
                    <button
                      type="button"
                      onClick={() => inviteMut.mutate(h.userId)}
                      disabled={inviteMut.isPending}
                      className="px-1.5 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 text-[11px] font-semibold"
                    >
                      Convidar para falar
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
          <details className="text-xs text-[var(--dim)]">
            <summary className="cursor-pointer font-semibold text-[var(--text)]">
              Plateia ({st.audience.length} / {st.limits.audio.toLocaleString("pt-BR")} só áudio · {st.limits.video} com vídeo/tela)
            </summary>
            {st.audience.length === 0 && <p className="mt-1">Plateia vazia.</p>}
            {st.audience.slice(0, 30).map((a) => (
              <p key={a.userId} className="mt-0.5">{a.name}</p>
            ))}
            {st.audience.length > 30 && <p className="mt-0.5">…e mais {st.audience.length - 30}.</p>}
          </details>
          {inVoice && !st.amSpeaker && st.requestsEnabled && !iRaised && (
            <button type="button" onClick={() => handMut.mutate(true)} disabled={handMut.isPending} className={btnPrimary}>
              🙋 Levantar a mão para falar
            </button>
          )}
          {inVoice && !st.amSpeaker && iRaised && (
            <button type="button" onClick={() => handMut.mutate(false)} disabled={handMut.isPending} className={btnGhost}>
              Abaixar a mão
            </button>
          )}
          {!inVoice && (
            <p className="text-[11px] text-[var(--dim)]">
              Entre na voz do palco para ouvir — a plateia recebe o áudio sem enviar microfone. Limite: 50 com vídeo/tela, 10.000 só áudio.
            </p>
          )}
        </>
      )}
    </div>
  );
}

// Habilitar comunidade (Pacote 7): página informativa — comunidade e
// descoberta não se aplicam a grupos privados; o que existe (regras,
// boas-vindas) tem links.
export function CommunityTab({
  onOpenSecurity,
  onOpenEngagement,
}: {
  onOpenSecurity: () => void;
  onOpenEngagement: () => void;
}) {
  return (
    <section className="space-y-3">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Habilitar comunidade</p>
      <p className="text-xs text-[var(--dim)] leading-relaxed">
        Comunidade e Descoberta <strong className="text-[var(--text)]">não se aplicam</strong> ao FinFo: os grupos são privados por decisão de produto — ninguém vê grupos existentes e só se entra por convite. Não há diretório público nem página de servidor na web.
      </p>
      <p className="text-xs text-[var(--dim)] leading-relaxed">O que já existe neste grupo:</p>
      <div className="space-y-1.5">
        <button type="button" onClick={onOpenSecurity} className="w-full text-left px-3 py-2.5 rounded-xl bg-black/30 border border-[var(--border)] hover:bg-white/5">
          <span className="block text-sm font-semibold">📜 Regras do servidor</span>
          <span className="block text-[11px] text-[var(--dim)] mt-0.5">Novos membros leem e aceitam antes de falar.</span>
        </button>
        <button type="button" onClick={onOpenEngagement} className="w-full text-left px-3 py-2.5 rounded-xl bg-black/30 border border-[var(--border)] hover:bg-white/5">
          <span className="block text-sm font-semibold">📈 Engajamento</span>
          <span className="block text-[11px] text-[var(--dim)] mt-0.5">Notificação padrão do grupo e canal de ausentes.</span>
        </button>
      </div>
    </section>
  );
}

// Modelo do servidor (Pacote 7): link para os modelos do Pacote 9.
// ---------------------------------------------------------------------------
// Central do Servidor (1.0.16 — Pacote 10, P1-18): página do grupo com
// descrição, membros em destaque (fundador primeiro, depois os mais
// ativos por mensagem) e os jogos que a galera joga agora — só o que
// cada um optou por compartilhar na presença rica. Sem Whiteboard.
// ---------------------------------------------------------------------------
export function ServerHubModal({ group, token, onClose }: { group: Group; token: string; onClose: () => void }) {
  const hubQuery = useQuery({
    queryKey: ["server-hub", group.id],
    queryFn: () => api.getServerHub({ token, groupId: group.id }),
  });
  const hub = hubQuery.data;
  return (
    <Modal title={`🏠 Central do Servidor — ${group.name}`} onClose={onClose} xwide>
      {hubQuery.isPending ? (
        <p className="text-sm text-[var(--dim)]">Carregando a Central…</p>
      ) : hubQuery.isError || !hub ? (
        <p className="text-sm text-rose-300">Não consegui carregar a Central deste grupo.</p>
      ) : (
        <div className="space-y-4">
          {hub.group.bannerColor && <div className="h-2 rounded-full" style={{ backgroundColor: hub.group.bannerColor }} />}
          <div className="flex items-center gap-3">
            <GroupIcon icon={hub.group.icon} className="text-4xl" imgClassName="w-14 h-14 rounded-2xl object-cover" />
            <div className="min-w-0">
              <p className="text-lg font-bold truncate">{hub.group.name}</p>
              <p className="text-xs text-[var(--dim)]">
                {hub.memberCount} {hub.memberCount === 1 ? "membro" : "membros"}
              </p>
            </div>
          </div>
          {hub.group.description && <p className="text-sm text-[var(--dim)] whitespace-pre-wrap break-words">{hub.group.description}</p>}
          {hub.group.features.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {hub.group.features.map((f) => (
                <span key={f} className="px-2 py-0.5 rounded-full bg-white/5 border border-[var(--border)] text-[11px]">
                  {f}
                </span>
              ))}
            </div>
          )}
          <section className="space-y-2">
            <h5 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Membros em destaque</h5>
            {hub.featuredMembers.length === 0 ? (
              <p className="text-xs text-[var(--dim)]">Ninguém para destacar ainda.</p>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {hub.featuredMembers.map((m) => (
                  <div key={m.userId} className="flex items-center gap-2 rounded-xl bg-black/30 border border-[var(--border)] p-2">
                    <AvatarBadge avatarUrl={m.avatarUrl} userId={m.userId} round />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold truncate">
                        {m.name}
                        {m.isFounder && <span className="ml-1 text-[10px] text-[var(--dim)]">👑 Fundador</span>}
                        {m.isAdmin && !m.isFounder && <span className="ml-1 text-[10px] text-[var(--dim)]">Admin</span>}
                      </p>
                      <p className="text-[11px] text-[var(--dim)]">
                        {m.messageCount} {m.messageCount === 1 ? "mensagem" : "mensagens"}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
          <section className="space-y-2">
            <h5 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Jogando agora</h5>
            {hub.gamesNow.length === 0 ? (
              <p className="text-xs text-[var(--dim)]">Ninguém compartilhou um jogo agora. Cada um escolhe o que compartilha em Configurações → Privacidade nas atividades.</p>
            ) : (
              hub.gamesNow.map((g) => (
                <div key={g.game} className="rounded-xl bg-black/30 border border-[var(--border)] p-2.5">
                  <p className="text-sm font-bold">🎮 {g.game}</p>
                  <p className="text-[11px] text-[var(--dim)]">
                    {g.count} {g.count === 1 ? "jogando" : "jogando"}: {g.members.join(", ")}
                  </p>
                </div>
              ))
            )}
          </section>
          {hub.musicNow.length > 0 && (
            <section className="space-y-2">
              <h5 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Ouvindo agora</h5>
              {hub.musicNow.map((m) => (
                <div key={m.music} className="rounded-xl bg-black/30 border border-[var(--border)] p-2.5">
                  <p className="text-sm font-bold">🎵 {m.music}</p>
                  <p className="text-[11px] text-[var(--dim)]">
                    {m.count} {m.count === 1 ? "ouvindo" : "ouvindo"}: {m.members.join(", ")}
                  </p>
                </div>
              ))}
            </section>
          )}
        </div>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Configurações → Modelo do servidor (1.0.16 — Pacote 10, P1-9): criar
// modelo a partir deste grupo, listar (com "desatualizado" quando o
// original mudou), prévia antes de criar e usar o modelo para criar um
// grupo novo. O snapshot leva categorias, salas, cargos e permissões —
// não leva membros, mensagens nem convites.
// ---------------------------------------------------------------------------
export function TemplateTab({ group, token, notify }: { group: Group; token: string; notify: (msg: string) => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [newGroupName, setNewGroupName] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const templatesQuery = useQuery({
    queryKey: ["templates", group.id],
    queryFn: () => api.listTemplates({ token, groupId: group.id }),
  });
  const previewQuery = useQuery({
    queryKey: ["template-preview", selectedId],
    queryFn: () => api.getTemplatePreview({ token, templateId: selectedId ?? "" }),
    enabled: Boolean(selectedId),
  });
  const createMut = useMutation({
    mutationFn: () => api.createTemplate({ token, groupId: group.id, name: name.trim(), description: description.trim() || undefined }),
    onSuccess: () => {
      setName("");
      setDescription("");
      notify("Modelo criado a partir deste grupo.");
      void queryClient.invalidateQueries({ queryKey: ["templates", group.id] });
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Não foi possível criar o modelo."),
  });
  const syncMut = useMutation({
    mutationFn: (templateId: string) => api.syncTemplate({ token, templateId }),
    onSuccess: () => {
      notify("Modelo sincronizado com o grupo atual.");
      void queryClient.invalidateQueries({ queryKey: ["templates", group.id] });
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Não foi possível sincronizar o modelo."),
  });
  const deleteMut = useMutation({
    mutationFn: (templateId: string) => api.deleteTemplate({ token, templateId }),
    onSuccess: () => {
      setConfirmDeleteId(null);
      if (selectedId) setSelectedId(null);
      notify("Modelo apagado.");
      void queryClient.invalidateQueries({ queryKey: ["templates", group.id] });
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Não foi possível apagar o modelo."),
  });
  const useMut = useMutation({
    mutationFn: () => api.useTemplate({ token, templateId: selectedId ?? "", name: newGroupName.trim() }),
    onSuccess: (res) => {
      setSelectedId(null);
      setNewGroupName("");
      notify(`Grupo criado a partir do modelo: ${res.groupId}`);
      void queryClient.invalidateQueries({ queryKey: ["state"] });
      void queryClient.invalidateQueries({ queryKey: ["templates", group.id] });
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Não foi possível criar o grupo a partir do modelo."),
  });
  const templates = templatesQuery.data?.templates ?? [];
  const preview = previewQuery.data?.template ?? null;
  return (
    <section className="space-y-3">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Modelo do servidor</p>
      <p className="text-xs text-[var(--dim)] leading-relaxed">
        Um modelo clona as categorias, salas, cargos e permissões deste grupo para criar um grupo novo. Membros, mensagens e convites não entram no modelo.
      </p>
      <div className="space-y-2 rounded-xl bg-black/30 border border-[var(--border)] p-3">
        <h5 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Criar modelo deste grupo</h5>
        <input value={name} onChange={(e) => setName(e.target.value.slice(0, 60))} placeholder="Título do modelo" aria-label="Título do modelo" className={inputCls} />
        <input value={description} onChange={(e) => setDescription(e.target.value.slice(0, 500))} placeholder="Descrição do modelo (opcional)" aria-label="Descrição do modelo" className={inputCls} />
        <button type="button" onClick={() => createMut.mutate()} disabled={createMut.isPending || !name.trim()} className={btnPrimary}>
          {createMut.isPending ? "Criando…" : "Gerar modelo"}
        </button>
      </div>
      {templatesQuery.isPending ? (
        <p className="text-xs text-[var(--dim)]">Carregando modelos…</p>
      ) : templates.length === 0 ? (
        <p className="text-xs text-[var(--dim)]">Este grupo ainda não tem modelo.</p>
      ) : (
        <div className="space-y-2">
          {templates.map((t) => (
            <div key={t.id} className="rounded-xl bg-black/30 border border-[var(--border)] p-3 space-y-2">
              <div className="flex items-center gap-2 flex-wrap">
                <button type="button" onClick={() => { setSelectedId(selectedId === t.id ? null : t.id); setNewGroupName(""); }} className="font-bold text-sm text-left hover:underline" aria-label={`Prévia do modelo ${t.name}`}>
                  {t.name}
                </button>
                {t.outdated && <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 font-bold">Desatualizado — o grupo mudou</span>}
                <span className="text-[11px] text-[var(--dim)]">
                  {t.categories} {t.categories === 1 ? "categoria" : "categorias"} · {t.rooms} {t.rooms === 1 ? "sala" : "salas"} · {t.roles} {t.roles === 1 ? "cargo" : "cargos"}
                </span>
              </div>
              {t.description && <p className="text-xs text-[var(--dim)]">{t.description}</p>}
              <div className="flex gap-2 flex-wrap">
                <button type="button" onClick={() => { setSelectedId(selectedId === t.id ? null : t.id); setNewGroupName(""); }} className={btnGhost + " text-xs"}>
                  {selectedId === t.id ? "Fechar prévia" : "👁️ Prévia"}
                </button>
                {t.outdated && (
                  <button type="button" onClick={() => syncMut.mutate(t.id)} disabled={syncMut.isPending} className={btnGhost + " text-xs"}>
                    🔄 Sincronizar modelo
                  </button>
                )}
                {confirmDeleteId === t.id ? (
                  <>
                    <button type="button" onClick={() => deleteMut.mutate(t.id)} disabled={deleteMut.isPending} className="px-3 py-1.5 rounded-lg bg-[var(--danger)] hover:bg-[var(--danger-hover)] text-white text-xs font-semibold disabled:opacity-50">
                      Confirmar exclusão
                    </button>
                    <button type="button" onClick={() => setConfirmDeleteId(null)} className={btnGhost + " text-xs"}>
                      Cancelar
                    </button>
                  </>
                ) : (
                  <button type="button" onClick={() => setConfirmDeleteId(t.id)} className={btnGhost + " text-xs"}>
                    🗑️ Apagar
                  </button>
                )}
              </div>
              {selectedId === t.id && (
                <div className="rounded-lg bg-black/40 border border-[var(--border)] p-3 space-y-2">
                  {previewQuery.isPending ? (
                    <p className="text-xs text-[var(--dim)]">Carregando prévia…</p>
                  ) : preview ? (
                    <>
                      <p className="text-xs font-bold">O grupo novo vai nascer com:</p>
                      <p className="text-xs text-[var(--dim)]">
                        Categorias: {preview.categories.length > 0 ? preview.categories.map((c) => c.name).join(", ") : "nenhuma"}
                      </p>
                      <p className="text-xs text-[var(--dim)]">
                        Salas: {preview.rooms.length > 0 ? preview.rooms.map((r) => `#${r.name}`).join(", ") : "nenhuma"}
                      </p>
                      <p className="text-xs text-[var(--dim)]">
                        Cargos: {preview.roles.length > 0 ? preview.roles.map((r) => r.name).join(", ") : "nenhum"}
                      </p>
                      <div className="flex gap-2 flex-wrap items-center">
                        <input value={newGroupName} onChange={(e) => setNewGroupName(e.target.value.slice(0, 60))} placeholder="Nome do grupo novo" aria-label="Nome do grupo novo" className={inputCls + " flex-1 min-w-[180px]"} />
                        <button type="button" onClick={() => useMut.mutate()} disabled={useMut.isPending || newGroupName.trim().length < 2} className={btnPrimary}>
                          {useMut.isPending ? "Criando…" : "Criar grupo a partir do modelo"}
                        </button>
                      </div>
                    </>
                  ) : (
                    <p className="text-xs text-rose-300">Não consegui carregar a prévia deste modelo.</p>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Configurações → Análises do Servidor (1.0.16 — Pacote 10, P1-12):
// gráficos simples a partir dos dados que já existem — entradas por dia,
// mensagens por canal, membros ativos e retenção de 7/30 dias. Sem o
// limite de 500 membros do Discord e SEM dados de localização: o FinFo
// não coleta localização (e não deve coletar).
// ---------------------------------------------------------------------------
export function AnalyticsTab({ group, token }: { group: Group; token: string }) {
  const [days, setDays] = useState<7 | 30>(30);
  const analyticsQuery = useQuery({
    queryKey: ["analytics", group.id, days],
    queryFn: () => api.getServerAnalytics({ token, groupId: group.id, days }),
  });
  const a = analyticsQuery.data;
  const maxJoins = Math.max(1, ...(a?.joinsByDay.map((j) => j.count) ?? [0]));
  const maxMsgs = Math.max(1, ...(a?.messagesByRoom.map((r) => r.count) ?? [0]));
  const bar = (value: number, max: number, color: string) => (
    <div className="h-2 rounded-full bg-white/5 overflow-hidden">
      <div className="h-full rounded-full" style={{ width: `${Math.max(value > 0 ? 4 : 0, (value / max) * 100)}%`, backgroundColor: color }} />
    </div>
  );
  return (
    <section className="space-y-4">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Análises do Servidor</p>
      <div className="flex gap-2 flex-wrap items-center">
        <button type="button" onClick={() => setDays(7)} className={days === 7 ? btnPrimary : btnGhost}>
          Últimos 7 dias
        </button>
        <button type="button" onClick={() => setDays(30)} className={days === 30 ? btnPrimary : btnGhost}>
          Últimos 30 dias
        </button>
      </div>
      {analyticsQuery.isPending ? (
        <p className="text-xs text-[var(--dim)]">Carregando análises…</p>
      ) : analyticsQuery.isError || !a ? (
        <p className="text-xs text-rose-300">Não consegui carregar as análises deste grupo.</p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl bg-black/30 border border-[var(--border)] p-3">
              <p className="text-[11px] text-[var(--dim)]">Membros</p>
              <p className="text-xl font-bold">{a.memberCount}</p>
            </div>
            <div className="rounded-xl bg-black/30 border border-[var(--border)] p-3">
              <p className="text-[11px] text-[var(--dim)]">Mensagens ({a.days}d)</p>
              <p className="text-xl font-bold">{a.totalMessages}</p>
            </div>
            <div className="rounded-xl bg-black/30 border border-[var(--border)] p-3">
              <p className="text-[11px] text-[var(--dim)]">Membros ativos ({a.days}d)</p>
              <p className="text-xl font-bold">{a.activeMembers}</p>
            </div>
          </div>
          <div className="space-y-2">
            <h5 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Entradas por dia</h5>
            {a.joinsByDay.map((j) => (
              <div key={j.day} className="flex items-center gap-2 text-xs">
                <span className="w-24 shrink-0 text-[var(--dim)] mono">{j.day.slice(5)}</span>
                <div className="flex-1">{bar(j.count, maxJoins, "#5865f2")}</div>
                <span className="w-8 text-right font-bold">{j.count}</span>
              </div>
            ))}
          </div>
          <div className="space-y-2">
            <h5 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Mensagens por canal</h5>
            {a.messagesByRoom.length === 0 ? (
              <p className="text-xs text-[var(--dim)]">Nenhuma mensagem no período.</p>
            ) : (
              a.messagesByRoom.map((r) => (
                <div key={r.roomId} className="flex items-center gap-2 text-xs">
                  <span className="w-36 shrink-0 truncate">#{r.roomName}</span>
                  <div className="flex-1">{bar(r.count, maxMsgs, "#38bdf8")}</div>
                  <span className="w-8 text-right font-bold">{r.count}</span>
                </div>
              ))
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            {[
              { label: "Retenção de 7 dias", r: a.retention7 },
              { label: "Retenção de 30 dias", r: a.retention30 },
            ].map(({ label, r }) => (
              <div key={label} className="rounded-xl bg-black/30 border border-[var(--border)] p-3 space-y-1">
                <p className="text-[11px] text-[var(--dim)]">{label}</p>
                <p className="text-xl font-bold">{r.pct}%</p>
                <p className="text-[11px] text-[var(--dim)]">
                  {r.retained} de {r.eligible} {r.eligible === 1 ? "membro elegível" : "membros elegíveis"} {r.eligible === 1 ? "continuou" : "continuaram"} ativo(s)
                </p>
                {bar(r.pct, 100, "#f59e0b")}
              </div>
            ))}
          </div>
          <p className="text-[11px] text-[var(--dim)] leading-relaxed">
            O FinFo não coleta localização — não há dados de onde os membros são, nem nesta aba nem em nenhum outro lugar do app.
          </p>
        </>
      )}
    </section>
  );
}

export function MembersAdminTab({
  group,
  token,
  notify,
  onTimeout,
  onKick,
  onBan,
}: {
  group: Group;
  token: string;
  notify: (msg: string) => void;
  onTimeout: (m: { userId: string | null; name: string }) => void;
  onKick: (m: { userId: string | null; name: string }) => void;
  onBan: (m: { userId: string | null; name: string }) => void;
}) {
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<"joined" | "accountCreated" | "messages" | "name">("joined");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [filter, setFilter] = useState<"all" | "timedOut" | "newAccount" | "reported">("all");
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [massBanOpen, setMassBanOpen] = useState(false);
  const [massBanName, setMassBanName] = useState("");
  const [massBanReason, setMassBanReason] = useState("");
  const [massBanning, setMassBanning] = useState(false);
  const [pruneDays, setPruneDays] = useState<7 | 30>(7);
  const [pruneRoleId, setPruneRoleId] = useState("");
  const [pruneResult, setPruneResult] = useState<{ count: number; preview: { userId: string; name: string; lastSeenAt: number | null }[] } | null>(null);
  const PAGE_SIZE = 20;
  const membersQuery = useQuery({
    queryKey: ["members-admin", group.id, query, sortBy, sortDir, filter, page],
    queryFn: () =>
      api.listMembersAdmin({
        token,
        groupId: group.id,
        query: query.trim() || undefined,
        sortBy,
        sortDir,
        filter,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      }),
  });
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["members-admin", group.id] });
    void queryClient.invalidateQueries({ queryKey: ["state"] });
  };
  const assignRoleMut = useMutation({
    mutationFn: (args: { memberId: string; roleId: string; assign: boolean }) =>
      api.assignRole({ token, groupId: group.id, ...args }),
    onSuccess: invalidate,
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao atribuir o cargo."),
  });
  const removeTimeoutMut = useMutation({
    mutationFn: (targetUserId: string) => api.removeTimeout({ token, groupId: group.id, targetUserId }),
    onSuccess: () => {
      notify("Castigo removido.");
      invalidate();
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao remover o castigo."),
  });
  const pruneMut = useMutation({
    mutationFn: (args: { confirm: boolean }) =>
      api.pruneMembers({
        token,
        groupId: group.id,
        days: pruneDays,
        roleIds: pruneRoleId ? [pruneRoleId] : undefined,
        confirm: args.confirm,
      }),
    onSuccess: (res) => {
      if (res.pruned > 0) {
        notify(`${res.pruned} membro(s) inativo(s) removido(s).`);
        setPruneResult(null);
        invalidate();
      } else {
        setPruneResult({ count: res.count, preview: res.preview });
      }
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha no prune."),
  });
  const rows = membersQuery.data?.members ?? [];
  const total = membersQuery.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const toggleSelect = (userId: string) =>
    setSelected((prev) => (prev.includes(userId) ? prev.filter((x) => x !== userId) : [...prev, userId]));
  const massBan = async () => {
    if (massBanName.trim() !== group.name || !massBanReason.trim() || selected.length === 0) return;
    setMassBanning(true);
    try {
      for (const userId of selected) {
        await api.banMember({ token, groupId: group.id, targetUserId: userId, reason: massBanReason.trim() });
      }
      notify(`${selected.length} membro(s) banido(s).`);
      setSelected([]);
      setMassBanOpen(false);
      setMassBanName("");
      setMassBanReason("");
      invalidate();
    } catch (e) {
      notify(e instanceof Error ? e.message : "Falha no banimento em massa.");
    } finally {
      setMassBanning(false);
    }
  };
  const fmtDate = (ms: number | null) =>
    ms === null ? "—" : new Date(ms).toLocaleDateString("pt-BR");
  return (
    <section className="space-y-3">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Membros — visão de moderação</p>
      <div className="flex gap-2 flex-wrap">
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(0);
          }}
          type="text"
          placeholder="Buscar por nome ou usuário…"
          aria-label="Buscar membros"
          className={`${inputCls} flex-1 min-w-[180px]`}
        />
        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
          aria-label="Ordenar por"
          className={inputCls + " w-44"}
        >
          <option value="joined">Ordenar: entrada</option>
          <option value="accountCreated">Ordenar: conta criada</option>
          <option value="messages">Ordenar: mensagens</option>
          <option value="name">Ordenar: nome</option>
        </select>
        <select
          value={sortDir}
          onChange={(e) => setSortDir(e.target.value as typeof sortDir)}
          aria-label="Direção da ordenação"
          className={inputCls + " w-32"}
        >
          <option value="desc">Mais recente</option>
          <option value="asc">Mais antigo</option>
        </select>
        <select
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value as typeof filter);
            setPage(0);
          }}
          aria-label="Filtrar membros"
          className={inputCls + " w-44"}
        >
          <option value="all">Todos</option>
          <option value="timedOut">Em castigo</option>
          <option value="newAccount">Conta nova</option>
          <option value="reported">Denunciados</option>
        </select>
      </div>
      {membersQuery.isPending ? (
        <p className="text-xs text-[var(--dim)]">Carregando membros…</p>
      ) : membersQuery.isError ? (
        <p className="text-xs text-rose-300">Não consegui carregar os membros.</p>
      ) : rows.length === 0 ? (
        <p className="text-xs text-[var(--dim)]">Nenhum membro com estes filtros.</p>
      ) : (
        <div className="space-y-1.5">
          {rows.map((m: AdminMemberRow) => {
            const timedOut = m.timeoutUntil !== null && m.timeoutUntil > Date.now();
            const isOwner = group.createdBy !== null && m.userId === group.createdBy;
            return (
              <div key={m.memberId} className="p-2.5 rounded-lg bg-black/30 border border-[var(--border)]">
                <div className="flex items-center gap-2 flex-wrap">
                  <input
                    type="checkbox"
                    checked={m.userId !== null && selected.includes(m.userId)}
                    disabled={m.userId === null || isOwner}
                    onChange={() => m.userId && toggleSelect(m.userId)}
                    aria-label={`Selecionar ${baseMemberName(m.name)} para banimento em massa`}
                    className="shrink-0"
                  />
                  <span className="text-xs font-bold truncate">{baseMemberName(m.name)}</span>
                  {isOwner && <span className="text-[10px] px-1 py-px rounded border border-amber-400/40 text-amber-200">👑 Dono</span>}
                  {timedOut && (
                    <span className="text-[10px] px-1 py-px rounded border border-amber-400/40 text-amber-200" title={`Em castigo até ${new Date(m.timeoutUntil as number).toLocaleString("pt-BR")}`}>
                      ⏱️ Castigo
                    </span>
                  )}
                  {m.signals.includes("reported") && (
                    <span className="text-[10px] px-1 py-px rounded border border-rose-400/40 text-rose-200" title={`${m.reportsCount} denúncia(ões) aberta(s) mencionando este membro`}>
                      🚩 Denunciado ({m.reportsCount})
                    </span>
                  )}
                  {m.signals.includes("newAccount") && (
                    <span className="text-[10px] px-1 py-px rounded border border-emerald-400/40 text-emerald-200">🆕 Conta nova</span>
                  )}
                  <span className="ml-auto text-[11px] text-[var(--muted)]">{m.messageCount} msg</span>
                </div>
                <p className="text-[11px] text-[var(--dim)] mt-1">
                  Entrou em {fmtDate(m.joinedAt)} · conta criada em {fmtDate(m.accountCreatedAt)} · convite: {m.inviteCode ?? "—"} · regras: {m.rulesAccepted ? "aceitas" : m.verified ? "verificado manualmente" : "—"}
                </p>
                <div className="flex items-center gap-1.5 flex-wrap mt-2">
                  {m.roleIds.map((rid) => {
                    const r = group.roles.find((x) => x.id === rid);
                    if (!r) return null;
                    return (
                      <span key={rid} className="inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded bg-white/5 border border-[var(--border)]">
                        <span className="w-2 h-2 rounded-full" style={{ background: r.color }} />
                        {r.name}
                        <button
                          type="button"
                          title={`Remover o cargo ${r.name}`}
                          aria-label={`Remover o cargo ${r.name} de ${baseMemberName(m.name)}`}
                          onClick={() => assignRoleMut.mutate({ memberId: m.memberId, roleId: rid, assign: false })}
                          className="text-[var(--dim)] hover:text-white px-0.5"
                        >
                          ✕
                        </button>
                      </span>
                    );
                  })}
                  <select
                    value=""
                    onChange={(e) => {
                      if (!e.target.value) return;
                      assignRoleMut.mutate({ memberId: m.memberId, roleId: e.target.value, assign: true });
                    }}
                    aria-label={`Atribuir cargo a ${baseMemberName(m.name)}`}
                    className="bg-[var(--surface-2)] border border-[var(--border)] rounded-lg px-2 py-1 text-[11px]"
                  >
                    <option value="">+ Cargo…</option>
                    {group.roles
                      .filter((r) => !m.roleIds.includes(r.id))
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                  </select>
                </div>
                <div className="flex gap-1.5 mt-2">
                  {timedOut ? (
                    <button
                      type="button"
                      onClick={() => m.userId && removeTimeoutMut.mutate(m.userId)}
                      className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-[11px]"
                    >
                      ⏱️ Remover castigo
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onTimeout({ userId: m.userId, name: m.name })}
                      className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-[11px]"
                    >
                      ⏱️ Castigar…
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isOwner}
                    onClick={() => onKick({ userId: m.userId, name: m.name })}
                    className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-[11px] disabled:opacity-40"
                  >
                    🚪 Expulsar
                  </button>
                  <button
                    type="button"
                    disabled={isOwner}
                    onClick={() => onBan({ userId: m.userId, name: m.name })}
                    className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-[11px] text-rose-200 disabled:opacity-40"
                  >
                    🔨 Banir
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <div className="flex items-center gap-2 text-xs text-[var(--dim)]">
        <span>
          {total} membro(s) · página {page + 1} de {pages}
        </span>
        <button type="button" disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))} className={btnGhost + " !py-1 !px-2 disabled:opacity-40"}>
          ← Anterior
        </button>
        <button type="button" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)} className={btnGhost + " !py-1 !px-2 disabled:opacity-40"}>
          Próxima →
        </button>
      </div>
      {selected.length > 0 && (
        <div className="p-3 rounded-lg bg-black/30 border border-rose-400/30 space-y-2">
          <p className="text-xs font-bold text-rose-200">{selected.length} membro(s) selecionado(s) para banimento em massa.</p>
          {!massBanOpen ? (
            <button type="button" onClick={() => setMassBanOpen(true)} className="px-3 py-2 rounded-lg bg-[var(--danger)] hover:bg-[var(--danger-hover)] text-white text-sm font-semibold">
              🔨 Banir selecionados…
            </button>
          ) : (
            <div className="space-y-2">
              <p className="text-xs text-[var(--dim)]">
                Para confirmar, digite o nome do grupo (<strong className="text-white">{group.name}</strong>) e o motivo. O FinFo não tem 2FA — a confirmação é o nome do grupo.
              </p>
              <input
                value={massBanName}
                onChange={(e) => setMassBanName(e.target.value)}
                type="text"
                placeholder={group.name}
                aria-label="Digite o nome do grupo para confirmar"
                className={inputCls}
              />
              <input
                value={massBanReason}
                onChange={(e) => setMassBanReason(e.target.value)}
                type="text"
                placeholder="Motivo do banimento (obrigatório)"
                maxLength={500}
                aria-label="Motivo do banimento em massa"
                className={inputCls}
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={massBanName.trim() !== group.name || !massBanReason.trim() || massBanning}
                  onClick={() => void massBan()}
                  className="px-3 py-2 rounded-lg bg-[var(--danger)] hover:bg-[var(--danger-hover)] text-white text-sm font-semibold disabled:opacity-50"
                >
                  {massBanning ? "Banindo…" : `Banir ${selected.length} membro(s)`}
                </button>
                <button type="button" onClick={() => setMassBanOpen(false)} className={btnGhost}>
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      <div className="p-3 rounded-lg bg-black/30 border border-[var(--border)] space-y-2">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Remover membros inativos</p>
        <p className="text-xs text-[var(--dim)]">
          Expulsa quem não tem atividade registrada há 7 ou 30 dias. Nunca o dono, nunca quem tem Administrador, nunca bots. Veja a quantidade antes de confirmar.
        </p>
        <div className="flex gap-2 flex-wrap">
          <select
            value={pruneDays}
            onChange={(e) => {
              setPruneDays(Number(e.target.value) as 7 | 30);
              setPruneResult(null);
            }}
            aria-label="Dias sem atividade"
            className={inputCls + " w-44"}
          >
            <option value={7}>Sem atividade há 7 dias</option>
            <option value={30}>Sem atividade há 30 dias</option>
          </select>
          <select
            value={pruneRoleId}
            onChange={(e) => {
              setPruneRoleId(e.target.value);
              setPruneResult(null);
            }}
            aria-label="Filtrar por cargo (opcional)"
            className={inputCls + " w-44"}
          >
            <option value="">Todos os cargos</option>
            {group.roles.map((r) => (
              <option key={r.id} value={r.id}>
                Só {r.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => pruneMut.mutate({ confirm: false })}
            disabled={pruneMut.isPending}
            className={btnGhost}
          >
            {pruneMut.isPending ? "Contando…" : "Ver quantos"}
          </button>
        </div>
        {pruneResult && (
          <div className="space-y-2">
            <p className="text-xs font-bold">
              {pruneResult.count === 0
                ? "Ninguém inativo neste período."
                : `${pruneResult.count} membro(s) inativo(s) seria(m) removido(s): ${pruneResult.preview.map((p) => p.name).join(", ")}${pruneResult.count > pruneResult.preview.length ? ", …" : ""}`}
            </p>
            {pruneResult.count > 0 && (
              <button
                type="button"
                onClick={() => pruneMut.mutate({ confirm: true })}
                disabled={pruneMut.isPending}
                className="px-3 py-2 rounded-lg bg-[var(--danger)] hover:bg-[var(--danger-hover)] text-white text-sm font-semibold disabled:opacity-50"
              >
                {pruneMut.isPending ? "Removendo…" : `Remover ${pruneResult.count} membro(s)`}
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

/** Aba Registro de Auditoria (P0-2): filtro por ação e por ator,
    paginação. O motivo do castigo e os detalhes de cada ação aparecem
    na linha. */
export function AuditLogTab({ group, token }: { group: Group; token: string }) {
  const [actionFilter, setActionFilter] = useState("");
  const [actorFilter, setActorFilter] = useState("");
  const [page, setPage] = useState(0);
  const PAGE_SIZE = 20;
  const auditQuery = useQuery({
    queryKey: ["audit-log", group.id, actionFilter, actorFilter, page],
    queryFn: () =>
      api.listAuditLog({
        token,
        groupId: group.id,
        action: actionFilter || undefined,
        actorId: actorFilter || undefined,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      }),
  });
  const entries = auditQuery.data?.entries ?? [];
  const total = auditQuery.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const actionOptions = Object.keys(AUDIT_ACTION_LABELS).sort();
  return (
    <section className="space-y-3">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Registro de Auditoria</p>
      <div className="flex gap-2 flex-wrap">
        <select
          value={actionFilter}
          onChange={(e) => {
            setActionFilter(e.target.value);
            setPage(0);
          }}
          aria-label="Filtrar por ação"
          className={inputCls + " flex-1 min-w-[180px]"}
        >
          <option value="">Todas as ações</option>
          {actionOptions.map((a) => (
            <option key={a} value={a}>
              {AUDIT_ACTION_LABELS[a]}
            </option>
          ))}
        </select>
        <select
          value={actorFilter}
          onChange={(e) => {
            setActorFilter(e.target.value);
            setPage(0);
          }}
          aria-label="Filtrar por autor"
          className={inputCls + " flex-1 min-w-[180px]"}
        >
          <option value="">Todos os autores</option>
          {group.members
            .filter((m) => m.userId)
            .map((m) => (
              <option key={m.userId as string} value={m.userId as string}>
                {baseMemberName(m.name)}
              </option>
            ))}
        </select>
      </div>
      {auditQuery.isPending ? (
        <p className="text-xs text-[var(--dim)]">Carregando registro…</p>
      ) : auditQuery.isError ? (
        <p className="text-xs text-rose-300">Não consegui carregar o registro de auditoria.</p>
      ) : entries.length === 0 ? (
        <p className="text-xs text-[var(--dim)]">Nenhuma ação registrada com estes filtros.</p>
      ) : (
        <div className="space-y-1.5">
          {entries.map((e) => (
            <div key={e.id} className="p-2.5 rounded-lg bg-black/30 border border-[var(--border)]">
              <p className="text-xs">
                <strong>{AUDIT_ACTION_LABELS[e.action] ?? e.action}</strong>{" "}
                <span className="text-[var(--dim)]">— por {e.actorName}</span>
                {e.targetName && (
                  <span className="text-[var(--dim)]"> em {e.targetName}</span>
                )}
              </p>
              {e.reason && <p className="text-xs text-[var(--dim)] mt-0.5">Motivo: {e.reason}</p>}
              <p className="text-[11px] text-[var(--muted)] mt-1">
                {formatMessageTime(new Date(e.createdAt).toISOString(), "")}
              </p>
            </div>
          ))}
        </div>
      )}
      <div className="flex items-center gap-2 text-xs text-[var(--dim)]">
        <span>
          {total} registro(s) · página {page + 1} de {pages}
        </span>
        <button type="button" disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))} className={btnGhost + " !py-1 !px-2 disabled:opacity-40"}>
          ← Anterior
        </button>
        <button type="button" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)} className={btnGhost + " !py-1 !px-2 disabled:opacity-40"}>
          Próxima →
        </button>
      </div>
    </section>
  );
}

/** Aba Banimentos (P0-3): lista de banidos com busca e desbanir. */
export function BansTab({ group, token, notify }: { group: Group; token: string; notify: (msg: string) => void }) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const bansQuery = useQuery({
    queryKey: ["bans", group.id],
    queryFn: () => api.listBans({ token, groupId: group.id }),
  });
  const unbanMut = useMutation({
    mutationFn: (targetUserId: string) => api.unbanMember({ token, groupId: group.id, targetUserId }),
    onSuccess: () => {
      notify("Usuário desbanido.");
      void queryClient.invalidateQueries({ queryKey: ["bans", group.id] });
      void queryClient.invalidateQueries({ queryKey: ["state"] });
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao desbanir."),
  });
  const bans = (bansQuery.data?.bans ?? []).filter((b) =>
    search.trim() ? b.userName.toLowerCase().includes(search.trim().toLowerCase()) : true,
  );
  return (
    <section className="space-y-3">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Banimentos</p>
      <input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        type="text"
        placeholder="Buscar banido…"
        aria-label="Buscar banido"
        className={inputCls}
      />
      {bansQuery.isPending ? (
        <p className="text-xs text-[var(--dim)]">Carregando banidos…</p>
      ) : bansQuery.isError ? (
        <p className="text-xs text-rose-300">Não consegui carregar os banidos.</p>
      ) : bans.length === 0 ? (
        <p className="text-xs text-[var(--dim)]">Sem banimentos.</p>
      ) : (
        <div className="space-y-1.5">
          {bans.map((b) => (
            <div key={b.userId} className="p-2.5 rounded-lg bg-black/30 border border-[var(--border)] flex items-center gap-2 flex-wrap">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold truncate">{b.userName}</p>
                <p className="text-xs text-[var(--dim)]">Motivo: {b.reason}</p>
                <p className="text-[11px] text-[var(--muted)]">
                  Banido por {b.bannedByName} em {new Date(b.createdAt).toLocaleDateString("pt-BR")}
                </p>
              </div>
              <button
                type="button"
                disabled={unbanMut.isPending}
                onClick={() => unbanMut.mutate(b.userId)}
                className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-[11px] disabled:opacity-50"
              >
                Desbanir
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/** Aba AutoMod (P0-5 — Pacote 3): as 4 regras padrão do Discord, com
    criar/editar/ligar-desligar/apagar. O canal de alerta é definido na
    aba Segurança; sem ele, os alertas só vão para o banner e o registro. */
export function AutomodTab({ group, token, notify }: { group: Group; token: string; notify: (msg: string) => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [type, setType] = useState<"palavras" | "spam" | "link">("palavras");
  const [pattern, setPattern] = useState("");
  const [action, setAction] = useState<"block" | "warn" | "timeout">("block");
  const [timeoutDuration, setTimeoutDuration] = useState(600);
  const rulesQuery = useQuery({
    queryKey: ["automod-rules", group.id],
    queryFn: () => api.listAutomodRules({ token, groupId: group.id }),
  });
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["automod-rules", group.id] });
  };
  const createMut = useMutation({
    mutationFn: () =>
      api.createAutomodRule({
        token,
        groupId: group.id,
        name: name.trim(),
        type,
        pattern: pattern.split(",").map((p) => p.trim()).filter(Boolean),
        action,
        timeoutDuration: action === "timeout" ? timeoutDuration : undefined,
      }),
    onSuccess: () => {
      notify("Regra do AutoMod criada.");
      setName("");
      setPattern("");
      invalidate();
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao criar a regra."),
  });
  const updateMut = useMutation({
    mutationFn: (args: { ruleId: string; enabled?: boolean; pattern?: string[]; action?: "block" | "warn" | "timeout"; timeoutDuration?: number }) =>
      api.updateAutomodRule({ token, groupId: group.id, ...args }),
    onSuccess: () => {
      notify("Regra atualizada.");
      invalidate();
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao atualizar a regra."),
  });
  const deleteMut = useMutation({
    mutationFn: (ruleId: string) => api.deleteAutomodRule({ token, groupId: group.id, ruleId }),
    onSuccess: () => {
      notify("Regra apagada.");
      invalidate();
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao apagar a regra."),
  });
  const rules = rulesQuery.data?.rules ?? [];
  const typeLabel: Record<string, string> = { palavras: "Palavras", spam: "Spam", link: "Links" };
  const actionLabel: Record<string, string> = { block: "Bloquear", warn: "Avisar", timeout: "Castigar" };
  return (
    <section className="space-y-3">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">AutoMod</p>
      <p className="text-xs text-[var(--dim)] leading-relaxed">
        Filtros automáticos do grupo — as 4 regras padrão do Discord. Mensagem bloqueada: só o autor vê o aviso (resposta
        efêmera); o canal de alerta recebe o post do AutoMod e o registro de auditoria ganha a linha. Defina o canal de alerta
        na aba Segurança.
      </p>
      {rulesQuery.isPending ? (
        <p className="text-xs text-[var(--dim)]">Carregando regras…</p>
      ) : rulesQuery.isError ? (
        <p className="text-xs text-rose-300">Não consegui carregar as regras do AutoMod.</p>
      ) : rules.length === 0 ? (
        <p className="text-xs text-[var(--dim)]">Nenhuma regra — recarregue para semear as 4 padrão.</p>
      ) : (
        <div className="space-y-1.5">
          {rules.map((r) => (
            <div key={r.id} className="p-2.5 rounded-lg bg-black/30 border border-[var(--border)]">
              <div className="flex items-center gap-2 flex-wrap">
                <p className="text-xs font-bold flex-1 min-w-[120px]">{r.name}</p>
                <span className="text-[11px] text-[var(--dim)]">{typeLabel[r.type] ?? r.type}</span>
                <span className="text-[11px] text-[var(--dim)]">{actionLabel[r.action] ?? r.action}</span>
                {r.action === "timeout" && r.timeoutDuration && (
                  <span className="text-[11px] text-[var(--dim)]">{r.timeoutDuration >= 3600 ? `${r.timeoutDuration / 3600}h` : `${r.timeoutDuration / 60}min`}</span>
                )}
                <label className="flex items-center gap-1 text-[11px] text-[var(--dim)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={r.enabled}
                    disabled={updateMut.isPending}
                    onChange={(e) => updateMut.mutate({ ruleId: r.id, enabled: e.target.checked })}
                  />
                  Ativa
                </label>
                <button
                  type="button"
                  disabled={deleteMut.isPending}
                  onClick={() => deleteMut.mutate(r.id)}
                  className="px-2 py-1 rounded-lg bg-white/5 hover:bg-rose-500/20 text-[11px] text-rose-300 disabled:opacity-50"
                >
                  Apagar
                </button>
              </div>
              <p className="text-[11px] text-[var(--muted)] mt-1 break-words">
                {r.type === "link" ? "Qualquer link dispara." : r.pattern.length > 0 ? r.pattern.join(", ") : "Sem palavras — edite a regra para preencher a lista."}
              </p>
            </div>
          ))}
        </div>
      )}
      <div className="p-3 rounded-lg bg-black/30 border border-[var(--border)] space-y-2">
        <p className="text-xs font-bold">Nova regra</p>
        <input value={name} onChange={(e) => setName(e.target.value)} type="text" placeholder="Nome da regra" aria-label="Nome da regra" className={inputCls} />
        <div className="flex gap-2 flex-wrap">
          <select value={type} onChange={(e) => setType(e.target.value as "palavras" | "spam" | "link")} aria-label="Tipo da regra" className={inputCls + " flex-1 min-w-[120px]"}>
            <option value="palavras">Palavras</option>
            <option value="spam">Spam</option>
            <option value="link">Links</option>
          </select>
          <select value={action} onChange={(e) => setAction(e.target.value as "block" | "warn" | "timeout")} aria-label="Ação da regra" className={inputCls + " flex-1 min-w-[120px]"}>
            <option value="block">Bloquear</option>
            <option value="warn">Avisar</option>
            <option value="timeout">Castigar</option>
          </select>
          {action === "timeout" && (
            <select value={timeoutDuration} onChange={(e) => setTimeoutDuration(Number(e.target.value))} aria-label="Duração do castigo" className={inputCls + " flex-1 min-w-[120px]"}>
              <option value={60}>60 s</option>
              <option value={300}>5 min</option>
              <option value={600}>10 min</option>
              <option value={3600}>1 h</option>
              <option value={86400}>1 dia</option>
              <option value={604800}>1 semana</option>
            </select>
          )}
        </div>
        {type !== "link" && (
          <input
            value={pattern}
            onChange={(e) => setPattern(e.target.value)}
            type="text"
            placeholder={type === "palavras" ? "Palavras separadas por vírgula" : "Limites: mentions:5, repeat:3"}
            aria-label="Padrão da regra"
            className={inputCls}
          />
        )}
        <button
          type="button"
          disabled={!name.trim() || createMut.isPending}
          onClick={() => createMut.mutate()}
          className={btnPrimary + " disabled:opacity-40"}
        >
          {createMut.isPending ? "Criando…" : "Criar regra"}
        </button>
      </div>
    </section>
  );
}

/** Níveis de verificação (1.0.16 — P0-9, Pacote 4, ADAPTADOS ao
    FinFo): 0–3, cumulativos como no Discord. NÃO há nível de telefone
    — o FinFo não verifica telefone. Nível 1 = conta Google (e-mail
    verificado pelo Google); conta por usuário/senha não tem e-mail
    verificado. */
const VERIFICATION_LEVELS = [
  { level: 0, label: "Nenhum", desc: "Sem verificação — qualquer membro pode falar e entrar na voz." },
  { level: 1, label: "Baixo", desc: "E-mail verificado — só quem tem conta Google (e-mail verificado pelo Google)." },
  { level: 2, label: "Médio", desc: "E-mail verificado e conta criada há mais de 5 minutos." },
  { level: 3, label: "Alto", desc: "E-mail verificado, conta criada há mais de 5 minutos e membro do grupo há mais de 10 minutos." },
] as const;

/** Aba Segurança (art. 30 — Pacote 3): canal de alerta, limiares de
    rajada, status ao vivo, pausas de convites/DMs e histórico com
    resolução com nota. Pacote 4 (P0-8/P0-9): regras do servidor, nível
    de verificação, verificação manual e link para o AutoMod. */
export function SecurityTab({ group, token, notify, canEditRules, onOpenAutomod }: { group: Group; token: string; notify: (msg: string) => void; canEditRules: boolean; onOpenAutomod: () => void }) {
  const queryClient = useQueryClient();
  const [alertChannel, setAlertChannel] = useState(group.alertChannelId ?? "");
  const [joinThreshold, setJoinThreshold] = useState(5);
  const [joinWindow, setJoinWindow] = useState(10);
  const [dmThreshold, setDmThreshold] = useState(10);
  const [dmWindow, setDmWindow] = useState(10);
  const [pauseReason, setPauseReason] = useState("");
  const [resolveNote, setResolveNote] = useState("");
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  // Regras do servidor (P0-8): rascunho da lista (texto por regra),
  // canal de regras e nível de verificação — inicializados do estado.
  const [rulesDraft, setRulesDraft] = useState<string[]>(group.rules.map((r) => r.text));
  const [rulesChannel, setRulesChannel] = useState(group.rulesChannelId ?? "");
  const [newRule, setNewRule] = useState("");
  const [verificationLevel, setVerificationLevel] = useState(group.verificationLevel ?? 0);
  const statusQuery = useQuery({
    queryKey: ["security-status", group.id],
    queryFn: () => api.getSecurityStatus({ token, groupId: group.id }),
  });
  const historyQuery = useQuery({
    queryKey: ["security-actions", group.id],
    queryFn: () => api.listSecurityActions({ token, groupId: group.id }),
  });
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["security-status", group.id] });
    void queryClient.invalidateQueries({ queryKey: ["security-actions", group.id] });
    void queryClient.invalidateQueries({ queryKey: ["state"] });
  };
  const status = statusQuery.data;
  const alertMut = useMutation({
    mutationFn: (roomId: string | null) => api.setAlertChannel({ token, groupId: group.id, roomId }),
    onSuccess: () => {
      notify("Canal de alerta salvo.");
      invalidate();
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao salvar o canal de alerta."),
  });
  const settingsMut = useMutation({
    mutationFn: () =>
      api.setSecuritySettings({
        token,
        groupId: group.id,
        joinBurstThreshold: joinThreshold,
        joinBurstWindowMinutes: joinWindow,
        dmBurstThreshold: dmThreshold,
        dmBurstWindowMinutes: dmWindow,
      }),
    onSuccess: () => {
      notify("Limiares salvos.");
      invalidate();
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao salvar os limiares."),
  });
  const pauseInvitesMut = useMutation({
    mutationFn: () => api.pauseInvites({ token, groupId: group.id, durationMinutes: 60, reason: pauseReason.trim() || undefined }),
    onSuccess: () => {
      notify("Convites pausados por 1 h.");
      invalidate();
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao pausar os convites."),
  });
  const pauseDMsMut = useMutation({
    mutationFn: () => api.pauseDMs({ token, groupId: group.id, durationMinutes: 60, reason: pauseReason.trim() || undefined }),
    onSuccess: () => {
      notify("DMs pausadas por 1 h.");
      invalidate();
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao pausar as DMs."),
  });
  const resolveMut = useMutation({
    mutationFn: (actionId: string) => api.resolveSecurityAction({ token, actionId, note: resolveNote.trim() }),
    onSuccess: () => {
      notify("Ação marcada como resolvida.");
      setResolvingId(null);
      setResolveNote("");
      invalidate();
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao resolver."),
  });
  // Regras do servidor + verificação manual (P0-8/P0-9): salvar regras
  // e canal, salvar nível, listar membros pendentes de aceite e
  // verificar manualmente. O gate das regras no servidor é Gerenciar
  // Servidor; a verificação manual aceita qualquer moderador.
  const pendingQuery = useQuery({
    queryKey: ["members-admin", group.id, "pending-rules"],
    queryFn: () => api.listMembersAdmin({ token, groupId: group.id, limit: 100 }),
  });
  const rulesMut = useMutation({
    mutationFn: () =>
      api.setServerRules({
        token,
        groupId: group.id,
        rules: rulesDraft.map((r) => r.trim()).filter(Boolean),
        rulesChannelId: rulesChannel || null,
      }),
    onSuccess: () => {
      notify("Regras do servidor salvas.");
      invalidate();
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao salvar as regras."),
  });
  const levelMut = useMutation({
    mutationFn: () => api.setVerificationLevel({ token, groupId: group.id, level: verificationLevel }),
    onSuccess: (res) => {
      notify(`Nível de verificação salvo: ${res.label}.`);
      invalidate();
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao salvar o nível de verificação."),
  });
  const verifyMut = useMutation({
    mutationFn: (targetUserId: string) => api.verifyMember({ token, groupId: group.id, targetUserId, verified: true }),
    onSuccess: () => {
      notify("Membro verificado manualmente — não precisa mais aceitar as regras.");
      void queryClient.invalidateQueries({ queryKey: ["members-admin", group.id, "pending-rules"] });
      invalidate();
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao verificar o membro."),
  });
  const settings = status?.settings;
  const actions = historyQuery.data?.actions ?? [];
  const pendingMembers = (pendingQuery.data?.members ?? []).filter((m) => !m.rulesAccepted && !m.verified);
  return (
    <section className="space-y-3">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Segurança — Alertas de Atividade e Ações</p>
      {statusQuery.isPending ? (
        <p className="text-xs text-[var(--dim)]">Carregando segurança…</p>
      ) : !status?.canView ? (
        <p className="text-xs text-rose-300">Só quem tem Administrador, Expulsar, Banir ou Gerenciar Servidor vê esta aba.</p>
      ) : (
        <>
          {(status.alerts.length > 0 || status.actions.length > 0) && (
            <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/40 space-y-1">
              {status.alerts.map((a) => (
                <p key={a.kind} className="text-xs text-amber-100">
                  ⚠️ Atividade incomum: {a.kind === "join_burst" ? `${a.count} entradas` : `${a.count} DMs entre não-amigos`} nos últimos{" "}
                  {a.windowMinutes} min.
                </p>
              ))}
              {status.actions.map((a) => (
                <p key={a.id} className="text-xs text-amber-100">
                  ⏸️ {a.type === "pause_invites" ? "Convites pausados" : "DMs pausadas"} até {new Date(a.until).toLocaleString("pt-BR")}
                  {a.reason ? ` — ${a.reason}` : ""}
                </p>
              ))}
            </div>
          )}
          <div className="space-y-2">
            <p className="text-xs font-bold">Regras do servidor</p>
            <p className="text-[11px] text-[var(--muted)]">
              Enquanto o grupo tem regras, novos membros precisam lê-las e aceitá-las antes de poder falar, reagir ou enviar mensagens diretas a membros do grupo. Sem regras, não há essa trava.
            </p>
            {canEditRules ? (
              <>
                <div className="space-y-1.5">
                  {rulesDraft.map((r, i) => (
                    <div key={i} className="flex gap-1.5 items-start">
                      <span className="text-xs text-[var(--dim)] font-bold pt-2 shrink-0 w-5 text-right">{i + 1}.</span>
                      <textarea
                        value={r}
                        onChange={(e) => setRulesDraft((old) => old.map((x, j) => (j === i ? e.target.value : x)))}
                        maxLength={500}
                        rows={2}
                        aria-label={`Regra ${i + 1}`}
                        className={inputCls + " flex-1 min-w-0 resize-y"}
                      />
                      <button type="button" onClick={() => setRulesDraft((old) => old.filter((_, j) => j !== i))} aria-label={`Remover regra ${i + 1}`} className="px-2 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs shrink-0">
                        ✕
                      </button>
                    </div>
                  ))}
                  {rulesDraft.length === 0 && <p className="text-xs text-[var(--dim)]">Nenhuma regra — o grupo não exige aceite.</p>}
                </div>
                {rulesDraft.length < 16 && (
                  <div className="flex gap-2">
                    <input
                      value={newRule}
                      onChange={(e) => setNewRule(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key !== "Enter") return;
                        e.preventDefault();
                        const v = newRule.trim().slice(0, 500);
                        if (v) {
                          setRulesDraft((old) => [...old, v]);
                          setNewRule("");
                        }
                      }}
                      type="text"
                      maxLength={500}
                      placeholder="Nova regra… (Enter para adicionar, máx. 16)"
                      aria-label="Nova regra do servidor"
                      className={inputCls + " flex-1 min-w-[180px]"}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const v = newRule.trim().slice(0, 500);
                        if (v) {
                          setRulesDraft((old) => [...old, v]);
                          setNewRule("");
                        }
                      }}
                      className={btnGhost + " text-xs"}
                    >
                      + Adicionar
                    </button>
                  </div>
                )}
                <div className="flex gap-2 flex-wrap items-center">
                  <select
                    value={rulesChannel}
                    onChange={(e) => setRulesChannel(e.target.value)}
                    aria-label="Canal de regras"
                    className={inputCls + " flex-1 min-w-[180px]"}
                  >
                    <option value="">Sem canal de regras (só a tela de aceite)</option>
                    {group.rooms
                      .filter((r) => r.type === "text")
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          #{r.name}
                        </option>
                      ))}
                  </select>
                  <button type="button" disabled={rulesMut.isPending} onClick={() => rulesMut.mutate()} className={btnPrimary + " disabled:opacity-40"}>
                    Salvar regras
                  </button>
                </div>
              </>
            ) : (
              <p className="text-xs text-[var(--dim)]">
                {group.rules.length > 0
                  ? `${group.rules.length} regra(s) configurada(s) — só quem tem Gerenciar Servidor edita.`
                  : "Nenhuma regra configurada — só quem tem Gerenciar Servidor cria."}
              </p>
            )}
          </div>
          <div className="space-y-2">
            <p className="text-xs font-bold">Nível de verificação</p>
            <p className="text-[11px] text-[var(--muted)]">
              Trava o envio de mensagens e a entrada na voz até o membro cumprir os requisitos. Admins e moderadores ignoram. Sem nível de telefone: o FinFo não verifica telefone.
            </p>
            {canEditRules ? (
              <div className="flex gap-2 flex-wrap items-center">
                <select
                  value={verificationLevel}
                  onChange={(e) => setVerificationLevel(Number(e.target.value))}
                  aria-label="Nível de verificação"
                  className={inputCls + " flex-1 min-w-[220px]"}
                >
                  {VERIFICATION_LEVELS.map((v) => (
                    <option key={v.level} value={v.level}>
                      {v.label} — {v.desc}
                    </option>
                  ))}
                </select>
                <button type="button" disabled={levelMut.isPending} onClick={() => levelMut.mutate()} className={btnPrimary + " disabled:opacity-40"}>
                  Salvar nível
                </button>
              </div>
            ) : (
              <p className="text-xs text-[var(--dim)]">Nível atual: {VERIFICATION_LEVELS[group.verificationLevel ?? 0]?.label ?? "Nenhum"} — só quem tem Gerenciar Servidor altera.</p>
            )}
          </div>
          <div className="space-y-2">
            <p className="text-xs font-bold">Verificação manual — membros aguardando aceite</p>
            {pendingQuery.isPending ? (
              <p className="text-xs text-[var(--dim)]">Carregando membros…</p>
            ) : group.rules.length === 0 ? (
              <p className="text-xs text-[var(--dim)]">Sem regras configuradas — ninguém precisa aceitar nada.</p>
            ) : pendingMembers.length === 0 ? (
              <p className="text-xs text-[var(--dim)]">Ninguém aguardando — todos aceitaram ou foram verificados.</p>
            ) : (
              <div className="space-y-1.5">
                {pendingMembers.map((m) => (
                  <div key={m.memberId} className="flex items-center justify-between gap-2 p-2 rounded-lg bg-black/30 border border-[var(--border)]">
                    <span className="text-xs min-w-0 truncate">{m.name}</span>
                    <button
                      type="button"
                      disabled={verifyMut.isPending}
                      onClick={() => m.userId && verifyMut.mutate(m.userId)}
                      className="px-2 py-1 rounded-lg bg-[var(--accent)]/15 hover:bg-[var(--accent)]/25 text-[var(--accent-soft)] text-[11px] font-semibold shrink-0 disabled:opacity-40"
                    >
                      ✓ Verificar manualmente
                    </button>
                  </div>
                ))}
                <p className="text-[11px] text-[var(--muted)]">A verificação manual ignora o aceite das regras para esse membro.</p>
              </div>
            )}
          </div>
          <div className="space-y-2">
            <p className="text-xs font-bold">AutoMod</p>
            <p className="text-[11px] text-[var(--muted)]">Filtros automáticos de mensagens do grupo (palavras, spam, links).</p>
            <button type="button" onClick={onOpenAutomod} className={btnGhost + " text-xs"}>
              🛡️ Abrir AutoMod →
            </button>
          </div>
          <div className="space-y-2">
            <p className="text-xs font-bold">Canal de alerta</p>
            <div className="flex gap-2 flex-wrap">
              <select
                value={alertChannel}
                onChange={(e) => setAlertChannel(e.target.value)}
                aria-label="Canal de alerta"
                className={inputCls + " flex-1 min-w-[180px]"}
              >
                <option value="">Nenhum (só banner e registro)</option>
                {group.rooms
                  .filter((r) => r.type === "text")
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      #{r.name}
                    </option>
                  ))}
              </select>
              <button type="button" disabled={alertMut.isPending} onClick={() => alertMut.mutate(alertChannel || null)} className={btnPrimary + " disabled:opacity-40"}>
                Salvar
              </button>
            </div>
            <p className="text-[11px] text-[var(--muted)]">O AutoMod e os alertas de atividade postam neste canal.</p>
          </div>
          <div className="space-y-2">
            <p className="text-xs font-bold">Limiares de rajada</p>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-[11px] text-[var(--dim)] space-y-1">
                Entradas para alertar
                <input type="number" min={2} max={100} value={settings ? joinThreshold : 5} onChange={(e) => setJoinThreshold(Number(e.target.value))} aria-label="Entradas para alertar" className={inputCls + " w-full"} />
              </label>
              <label className="text-[11px] text-[var(--dim)] space-y-1">
                Janela (min)
                <input type="number" min={1} max={1440} value={settings ? joinWindow : 10} onChange={(e) => setJoinWindow(Number(e.target.value))} aria-label="Janela de entradas em minutos" className={inputCls + " w-full"} />
              </label>
              <label className="text-[11px] text-[var(--dim)] space-y-1">
                DMs entre não-amigos
                <input type="number" min={2} max={100} value={settings ? dmThreshold : 10} onChange={(e) => setDmThreshold(Number(e.target.value))} aria-label="DMs para alertar" className={inputCls + " w-full"} />
              </label>
              <label className="text-[11px] text-[var(--dim)] space-y-1">
                Janela (min)
                <input type="number" min={1} max={1440} value={settings ? dmWindow : 10} onChange={(e) => setDmWindow(Number(e.target.value))} aria-label="Janela de DMs em minutos" className={inputCls + " w-full"} />
              </label>
            </div>
            <p className="text-[11px] text-[var(--muted)]">Padrões: 5 entradas em 10 min; 10 DMs entre não-amigos em 10 min.</p>
            <button type="button" disabled={settingsMut.isPending} onClick={() => settingsMut.mutate()} className={btnPrimary + " disabled:opacity-40"}>
              Salvar limiares
            </button>
          </div>
          <div className="space-y-2">
            <p className="text-xs font-bold">Pausar (1 h)</p>
            <input value={pauseReason} onChange={(e) => setPauseReason(e.target.value)} type="text" placeholder="Motivo (opcional)" aria-label="Motivo da pausa" className={inputCls} />
            <div className="flex gap-2 flex-wrap">
              <button type="button" disabled={pauseInvitesMut.isPending} onClick={() => pauseInvitesMut.mutate()} className={btnGhost + " disabled:opacity-40"}>
                ⏸️ Pausar convites
              </button>
              <button type="button" disabled={pauseDMsMut.isPending} onClick={() => pauseDMsMut.mutate()} className={btnGhost + " disabled:opacity-40"}>
                ⏸️ Pausar DMs
              </button>
            </div>
          </div>
          <div className="space-y-2">
            <p className="text-xs font-bold">Histórico de ações</p>
            {historyQuery.isPending ? (
              <p className="text-xs text-[var(--dim)]">Carregando histórico…</p>
            ) : actions.length === 0 ? (
              <p className="text-xs text-[var(--dim)]">Nenhuma ação de segurança registrada.</p>
            ) : (
              <div className="space-y-1.5">
                {actions.map((a) => (
                  <div key={a.id} className="p-2.5 rounded-lg bg-black/30 border border-[var(--border)]">
                    <p className="text-xs">
                      <strong>{a.type === "pause_invites" ? "Pausar convites" : "Pausar DMs"}</strong>{" "}
                      <span className="text-[var(--dim)]">— por {a.createdByName} · {a.active ? "ativa" : a.resolved ? "resolvida" : "vencida"}</span>
                    </p>
                    <p className="text-[11px] text-[var(--muted)] mt-0.5">
                      Até {new Date(a.until).toLocaleString("pt-BR")}{a.reason ? ` · Motivo: ${a.reason}` : ""}
                      {a.resolved && a.resolvedNote ? ` · Resolvida: ${a.resolvedNote}` : ""}
                    </p>
                    {a.active && (
                      resolvingId === a.id ? (
                        <div className="flex gap-2 mt-2 flex-wrap">
                          <input
                            value={resolveNote}
                            onChange={(e) => setResolveNote(e.target.value)}
                            type="text"
                            placeholder="Nota de resolução (obrigatória)"
                            aria-label="Nota de resolução"
                            className={inputCls + " flex-1 min-w-[180px]"}
                          />
                          <button type="button" disabled={!resolveNote.trim() || resolveMut.isPending} onClick={() => resolveMut.mutate(a.id)} className={btnPrimary + " disabled:opacity-40"}>
                            Resolver
                          </button>
                          <button type="button" onClick={() => { setResolvingId(null); setResolveNote(""); }} className={btnGhost}>
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <button type="button" onClick={() => setResolvingId(a.id)} className="mt-2 px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-[11px]">
                          Marcar como resolvido
                        </button>
                      )
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}

/** Aba Comandos (art. 32 — Pacote 3): permissões por comando de
    aplicativo dos bots instalados no grupo. O seletor "/" esconde os
    comandos negados para quem está olhando. */
export function CommandOverridesTab({ group, token, notify }: { group: Group; token: string; notify: (msg: string) => void }) {
  const queryClient = useQueryClient();
  const [commandId, setCommandId] = useState("");
  const [targetType, setTargetType] = useState<"role" | "member" | "everyone">("everyone");
  const [targetId, setTargetId] = useState("");
  const [allow, setAllow] = useState(true);
  const commandsQuery = useQuery({
    queryKey: ["group-commands", group.id],
    queryFn: () => api.listGroupCommands({ groupId: group.id, token }),
  });
  const commands = commandsQuery.data?.commands ?? [];
  const selectedId = commandId || commands[0]?.id || "";
  const selected = commands.find((c) => c.id === selectedId);
  const overridesQuery = useQuery({
    queryKey: ["command-overrides", group.id, selectedId],
    queryFn: () => api.listCommandOverrides({ token, groupId: group.id, commandId: selectedId }),
    enabled: Boolean(selectedId),
  });
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["command-overrides", group.id, selectedId] });
    void queryClient.invalidateQueries({ queryKey: ["group-commands", group.id] });
  };
  const setMut = useMutation({
    mutationFn: () =>
      api.setCommandOverride({ token, groupId: group.id, commandId: selectedId, targetType, targetId: targetType === "everyone" ? "@everyone" : targetId, allow }),
    onSuccess: () => {
      notify("Permissão de comando salva.");
      invalidate();
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao salvar a permissão."),
  });
  const deleteMut = useMutation({
    mutationFn: (args: { targetType: "role" | "member" | "everyone"; targetId: string }) =>
      api.deleteCommandOverride({ token, groupId: group.id, commandId: selectedId, ...args }),
    onSuccess: () => {
      notify("Permissão removida.");
      invalidate();
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Falha ao remover a permissão."),
  });
  const overrides = overridesQuery.data?.overrides ?? [];
  const targetOptions =
    targetType === "role"
      ? group.roles.map((r) => ({ id: r.id, label: r.name }))
      : targetType === "member"
        ? group.members.filter((m) => m.userId).map((m) => ({ id: m.userId as string, label: baseMemberName(m.name) }))
        : [{ id: "@everyone", label: "@everyone" }];
  return (
    <section className="space-y-3">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Permissões de comandos</p>
      <p className="text-xs text-[var(--dim)] leading-relaxed">
        Permissões por comando como exceção às gerais do aplicativo. O dono, o admin do grupo e o admin do app nunca se
        trancam — e negar o @everyone sem antes liberar explicitamente o próprio cargo é recusado, para ninguém se trancar
        para fora.
      </p>
      {commandsQuery.isPending ? (
        <p className="text-xs text-[var(--dim)]">Carregando comandos…</p>
      ) : commands.length === 0 ? (
        <p className="text-xs text-[var(--dim)]">Nenhum bot instalado neste grupo — instale um bot para gerenciar os comandos dele.</p>
      ) : (
        <>
          <select
            value={selectedId}
            onChange={(e) => setCommandId(e.target.value)}
            aria-label="Comando"
            className={inputCls + " w-full"}
          >
            {commands.map((c) => (
              <option key={c.id} value={c.id}>
                /{c.name} — {c.appName} {c.allowed ? "" : "(negado para mim)"}
              </option>
            ))}
          </select>
          {selected && (
            <p className="text-xs text-[var(--dim)]">{selected.description || "Sem descrição."}</p>
          )}
          {overridesQuery.isPending ? (
            <p className="text-xs text-[var(--dim)]">Carregando permissões…</p>
          ) : overrides.length === 0 ? (
            <p className="text-xs text-[var(--dim)]">Sem exceções — todos podem usar este comando (valem as permissões gerais).</p>
          ) : (
            <div className="space-y-1.5">
              {overrides.map((o) => (
                <div key={o.id} className="p-2.5 rounded-lg bg-black/30 border border-[var(--border)] flex items-center gap-2 flex-wrap">
                  <p className="text-xs flex-1 min-w-[120px]">
                    <strong>{o.targetName}</strong>{" "}
                    <span className="text-[var(--dim)]">({o.targetType === "everyone" ? "todos" : o.targetType === "role" ? "cargo" : "membro"}) — {o.allow ? "✅ Permitir" : "🚫 Negar"}</span>
                  </p>
                  <button
                    type="button"
                    disabled={deleteMut.isPending}
                    onClick={() => deleteMut.mutate({ targetType: o.targetType, targetId: o.targetId })}
                    className="px-2 py-1 rounded-lg bg-white/5 hover:bg-rose-500/20 text-[11px] text-rose-300 disabled:opacity-50"
                  >
                    Remover
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="p-3 rounded-lg bg-black/30 border border-[var(--border)] space-y-2">
            <p className="text-xs font-bold">Nova exceção</p>
            <div className="flex gap-2 flex-wrap">
              <select value={targetType} onChange={(e) => { setTargetType(e.target.value as "role" | "member" | "everyone"); setTargetId(""); }} aria-label="Alvo da permissão" className={inputCls + " flex-1 min-w-[120px]"}>
                <option value="everyone">@everyone</option>
                <option value="role">Cargo</option>
                <option value="member">Membro</option>
              </select>
              {targetType !== "everyone" && (
                <select value={targetId} onChange={(e) => setTargetId(e.target.value)} aria-label="Cargo ou membro" className={inputCls + " flex-1 min-w-[140px]"}>
                  <option value="">Escolher…</option>
                  {targetOptions.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              )}
              <select value={allow ? "allow" : "deny"} onChange={(e) => setAllow(e.target.value === "allow")} aria-label="Permitir ou negar" className={inputCls + " flex-1 min-w-[120px]"}>
                <option value="allow">✅ Permitir</option>
                <option value="deny">🚫 Negar</option>
              </select>
            </div>
            <button
              type="button"
              disabled={(targetType !== "everyone" && !targetId) || setMut.isPending}
              onClick={() => setMut.mutate()}
              className={btnPrimary + " disabled:opacity-40"}
            >
              {setMut.isPending ? "Salvando…" : "Salvar exceção"}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

/** Abas das Config. do servidor (sidebar estilo Discord, 1.0.14). Membros, Registro de Auditoria e Banimentos chegam na 1.0.16 (P0-6/P0-2/P0-3). AutoMod, Segurança e Comandos chegam no Pacote 3 (P0-5/art. 30/art. 32). */
// ---------------------------------------------------------------------------
// Config. de notificação do servidor (1.0.16 — Pacote 7, menu do
// servidor): silenciar o grupo (com durações), nível de notificação do
// grupo e ocultar canais silenciados. As mesmas actions do menu de botão
// direito (setGroupMute / setGroupNotifications / setHideMutedChannels).
// ---------------------------------------------------------------------------
export function ServerNotificationModal({
  group,
  onClose,
  onSetMute,
  onSetNotifications,
  onToggleHideMuted,
  onToggleSuppressRoleMentions,
}: {
  group: Group;
  onClose: () => void;
  onSetMute: (mutedUntil: number | null) => void;
  onSetNotifications: (level: "all" | "mentions" | "none") => void;
  onToggleHideMuted: () => void;
  onToggleSuppressRoleMentions: () => void;
}) {
  const now = Date.now();
  const isMuted = group.mySettings?.mutedUntil !== null && (group.mySettings?.mutedUntil ?? 0) > now;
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
    <Modal title={`🔔 Notificações — ${group.name}`} onClose={onClose}>
      <div className="space-y-5">
        <section className="space-y-2">
          <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Silenciar servidor</h4>
          {isMuted && (
            <p className="text-xs text-[var(--dim)]">
              Silenciado até {new Date(group.mySettings?.mutedUntil ?? 0).toLocaleString("pt-BR")}.
            </p>
          )}
          <div className="flex flex-wrap gap-1.5">
            {DURATIONS.map((d) => (
              <button key={d.label} type="button" onClick={() => onSetMute(Date.now() + (d.ms ?? 0))} className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-[var(--border)] text-xs">
                {d.label}
              </button>
            ))}
            <button type="button" onClick={() => onSetMute(null)} className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-[var(--border)] text-xs">
              {isMuted ? "🔊 Ativar som" : "🔊 Ativar som ✓"}
            </button>
          </div>
        </section>
        <section className="space-y-2">
          <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Nível de notificação</h4>
          <div className="space-y-1">
            {([
              ["all", "Todas as mensagens", "Você é notificado de tudo que acontece no grupo."],
              ["mentions", "Somente menções", "Só quando alguém mencionar você, um cargo seu ou @everyone/@here."],
              ["none", "Nada", "Nenhuma notificação deste grupo."],
            ] as const).map(([level, label, desc]) => (
              <button
                key={level}
                type="button"
                onClick={() => onSetNotifications(level)}
                className={`w-full text-left px-3 py-2 rounded-xl border ${group.mySettings?.notifications === level ? "bg-[var(--accent)]/10 border-[var(--accent)]/40" : "bg-black/30 border-[var(--border)] hover:bg-white/5"}`}
              >
                <span className="block text-sm font-semibold">
                  {label}
                  {group.mySettings?.notifications === level ? " ✓" : ""}
                </span>
                <span className="block text-[11px] text-[var(--dim)] mt-0.5">{desc}</span>
              </button>
            ))}
          </div>
        </section>
        <section className="space-y-2">
          <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Canais</h4>
          <button
            type="button"
            role="checkbox"
            aria-checked={group.mySettings?.hideMutedChannels ?? false}
            onClick={onToggleHideMuted}
            className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border border-[var(--border)] bg-black/30 text-left"
          >
            <span>
              <span className="block text-sm font-semibold">🙈 Ocultar canais silenciados</span>
              <span className="block text-[11px] text-[var(--dim)] mt-0.5">Canais que você silenciou somem da lista de canais deste grupo.</span>
            </span>
            <span className={`relative w-11 h-6 rounded-full shrink-0 transition ${(group.mySettings?.hideMutedChannels ?? false) ? "bg-[var(--accent)]" : "bg-white/15"}`}>
              <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${(group.mySettings?.hideMutedChannels ?? false) ? "left-[22px]" : "left-0.5"}`} />
            </span>
          </button>
        </section>
        <section className="space-y-2">
          <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Menções de cargo</h4>
          <button
            type="button"
            role="checkbox"
            aria-checked={group.mySettings?.suppressRoleMentions ?? false}
            onClick={onToggleSuppressRoleMentions}
            className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border border-[var(--border)] bg-black/30 text-left"
          >
            <span>
              <span className="block text-sm font-semibold">🔕 Suprimir pings de @cargo</span>
              <span className="block text-[11px] text-[var(--dim)] mt-0.5">Menções de cargos seus e @everyone/@here não chegam na aba Menções deste grupo. Menções diretas a você continuam chegando.</span>
            </span>
            <span className={`relative w-11 h-6 rounded-full shrink-0 transition ${(group.mySettings?.suppressRoleMentions ?? false) ? "bg-[var(--accent)]" : "bg-white/15"}`}>
              <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${(group.mySettings?.suppressRoleMentions ?? false) ? "left-[22px]" : "left-0.5"}`} />
            </span>
          </button>
        </section>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Diretório de Apps (1.0.16 — Pacote 7): os apps instalados no grupo
// (comandos via listGroupCommands) + "Usar" (insere "/comando" no chat).
// Instalar app novo é pelo portal do desenvolvedor (OAuth2) — o botão
// leva para lá. Sem apps instalados, o estado vazio é honesto.
// ---------------------------------------------------------------------------
export function AppsDirectoryModal({
  groupId,
  groupName,
  token,
  notify,
  onClose,
  onUseCommand,
  onOpenDevPortal,
}: {
  groupId: string;
  groupName: string;
  token: string;
  notify: (msg: string) => void;
  onClose: () => void;
  onUseCommand: (name: string) => void;
  onOpenDevPortal: () => void;
}) {
  const commandsQuery = useQuery({
    queryKey: ["group-commands", groupId],
    queryFn: () => api.listGroupCommands({ groupId, token }),
  });
  const commands = commandsQuery.data?.commands ?? [];
  const apps = new Map<string, { appName: string; commands: { id: string; name: string; description: string }[] }>();
  for (const c of commands) {
    const entry = apps.get(c.appId) ?? { appName: c.appName, commands: [] };
    entry.commands.push({ id: c.id, name: c.name, description: c.description });
    apps.set(c.appId, entry);
  }
  return (
    <Modal title={`▦ Diretório de Apps — ${groupName}`} onClose={onClose}>
      <div className="space-y-3">
        {commandsQuery.isPending ? (
          <p className="text-xs text-[var(--dim)]">Carregando apps instalados…</p>
        ) : commandsQuery.isError ? (
          <p className="text-xs text-rose-300">Não foi possível carregar os apps instalados.</p>
        ) : apps.size === 0 ? (
          <p className="text-xs text-[var(--dim)] leading-relaxed">
            Nenhum app instalado neste grupo ainda. Os apps chegam aqui por OAuth2, no portal do desenvolvedor.
          </p>
        ) : (
          [...apps.values()].map((app) => (
            <section key={app.appName} className="rounded-xl border border-[var(--border)] bg-black/30 p-3 space-y-1.5">
              <p className="text-sm font-bold">{app.appName}</p>
              {app.commands.map((c) => (
                <div key={c.id} className="flex items-center justify-between gap-2">
                  <p className="text-xs min-w-0">
                    <span className="font-semibold">/{c.name}</span>
                    <span className="text-[var(--dim)]"> — {c.description || "Sem descrição"}</span>
                  </p>
                  <button
                    type="button"
                    onClick={() => onUseCommand(c.name)}
                    className="px-2.5 py-1 rounded-lg bg-[var(--accent)]/15 hover:bg-[var(--accent)]/25 text-[var(--accent-soft)] text-xs font-semibold shrink-0"
                  >
                    Usar
                  </button>
                </div>
              ))}
            </section>
          ))
        )}
        <button
          type="button"
          onClick={() => {
            onOpenDevPortal();
            notify("🧑‍💻 Portal do desenvolvedor aberto.");
          }}
          className={btnGhost}
        >
          🧑‍💻 Abrir portal do desenvolvedor
        </button>
      </div>
    </Modal>
  );
}

export function SystemSettings({
  tab,
  onTab,
  onClose,
  account,
  token,
  onLogout,
  notify,
  onSaveName,
  savingName,
  voice,
  theme,
  onTheme,
  themeSaving,
  isDesktop,
  appVersion,
  updateStatus,
  updateVersion,
  updateProgress,
  updateError,
  onCheckUpdates,
  onDownloadUpdate,
  onQuitAndInstall,
  autoStart,
  autoStartSaving,
  onToggleAutoStart,
  minimizeToTray,
  minimizeToTraySaving,
  onToggleMinimizeToTray,
  avatarUrl,
  onSaveAvatar,
  savingAvatar,
  about,
  onSaveAbout,
  savingAbout,
  bannerUrl,
  onSaveBanner,
  savingBanner,
  nameStyle,
  onSaveNameStyle,
  savingNameStyle,
  statusText,
  onSaveStatusText,
  savingStatusText,
  lgpd,
  textSize,
  onTextSize,
  reduceMotion,
  onToggleReduceMotion,
  highContrast,
  onToggleHighContrast,
  onOpenDevPortal,
}: {
  tab: SettingsTab;
  onTab: (t: SettingsTab) => void;
  onClose: () => void;
  account: AccountInfo;
  token: string;
  onLogout: () => void;
  notify: (msg: string) => void;
  onSaveName: (name: string) => void;
  savingName: boolean;
  voice: VoiceApi;
  theme: string;
  onTheme: (t: "dark" | "graphite" | "nebula") => void;
  themeSaving: boolean;
  /** true só no app de desktop (.exe); no web a aba Atualizações é só aviso. */
  isDesktop: boolean;
  /** Versão do app instalado (package.json); null enquanto carrega. */
  appVersion: string | null;
  updateStatus: UpdateStatus;
  /** Versão da atualização disponível/baixada, quando houver. */
  updateVersion: string | null;
  /** Progresso do download, 0–100. */
  updateProgress: number;
  /** Mensagem de erro do updater, já em pt-BR, quando houver. */
  updateError: string | null;
  onCheckUpdates: () => void;
  onDownloadUpdate: () => void;
  onQuitAndInstall: () => void;
  /** Iniciar com o Windows, lido do SO; null enquanto carrega / no web. */
  autoStart: boolean | null;
  /** true enquanto o toggle está gravando no SO. */
  autoStartSaving: boolean;
  /** Liga/desliga iniciar com o Windows. */
  onToggleAutoStart: (next: boolean) => void;
  /** Fechar minimiza para a bandeja, lido do main; null enquanto carrega / no web. */
  minimizeToTray: boolean | null;
  /** true enquanto o toggle está gravando. */
  minimizeToTraySaving: boolean;
  /** Liga/desliga "fechar minimiza para a bandeja". */
  onToggleMinimizeToTray: (next: boolean) => void;
  /** Foto de avatar atual do perfil (data URL, link ou "default:<id>"). */
  avatarUrl: string | null;
  /** Salva só o avatar (setAvatar), sem mexer no nick. */
  onSaveAvatar: (avatarUrl: string) => void;
  savingAvatar: boolean;
  /** "Sobre mim" atual do perfil (null sem texto). */
  about: string | null;
  onSaveAbout: (about: string) => void;
  savingAbout: boolean;
  bannerUrl: string | null;
  onSaveBanner: (bannerUrl: string) => void;
  savingBanner: boolean;
  nameStyle: string | null;
  onSaveNameStyle: (nameStyle: string) => void;
  savingNameStyle: boolean;
  statusText: string | null;
  onSaveStatusText: (statusText: string) => void;
  savingStatusText: boolean;
  /** Bloco LGPD do estado (versão da política, DPO e registro de
   * consentimento da conta); null enquanto o estado carrega. */
  lgpd: State["lgpd"] | null;
  /** Acessibilidade (Pacote 7): tamanho do texto, movimento reduzido e
   * alto contraste — prefs pessoais em localStorage, aplicadas no
   * container raiz do app. */
  textSize: "normal" | "grande" | "extra";
  onTextSize: (t: "normal" | "grande" | "extra") => void;
  reduceMotion: boolean;
  onToggleReduceMotion: () => void;
  highContrast: boolean;
  onToggleHighContrast: () => void;
  /** Abre o portal do desenvolvedor (aba "Desenvolvedor"). */
  onOpenDevPortal: () => void;
}) {
  const tabs: { id: SettingsTab; label: string }[] = [
    // "Geral" só existe no app instalado — no web não há inicialização
    // com o Windows nem login persistente do app para configurar aqui.
    ...(isDesktop ? [{ id: "general" as const, label: "Geral" }] : []),
    { id: "account", label: "Conta e perfil" },
    { id: "privacy", label: "Dados e privacidade" },
    { id: "messages", label: "Permissões de mensagens" },
    { id: "notifications", label: "Notificações" },
    { id: "voice", label: "Voz e Vídeo" },
    { id: "appearance", label: "Aparência" },
    { id: "accessibility", label: "Acessibilidade" },
    { id: "system", label: "Sistema" },
    { id: "language", label: "Idioma e Horário" },
    { id: "activity", label: "Privacidade nas atividades" },
    { id: "connections", label: "Apps conectados" },
    { id: "updates", label: "Atualizações" },
  ];
  // "Sair" com confirmação em dois passos (Pacote 7).
  const [confirmLogout, setConfirmLogout] = useState(false);
  const updateStatusText =
    updateStatus === "idle"
      ? "Ainda não verificado nesta sessão — o app verifica sozinho logo depois de abrir."
      : updateStatus === "checking"
        ? "Verificando atualizações…"
        : updateStatus === "available"
          ? `Nova versão disponível: v${updateVersion ?? "?"} — baixe quando quiser.`
          : updateStatus === "not-available"
            ? "Você já está na versão mais recente. 🎉"
            : updateStatus === "downloading"
              ? `Baixando atualização… ${updateProgress}%`
              : updateStatus === "downloaded"
                ? `Atualização v${updateVersion ?? "?"} baixada e pronta para instalar.`
                : "Não foi possível verificar atualizações.";
  const micValue = voice.micDevices.some((d) => d.deviceId === voice.selectedMicId)
    ? voice.selectedMicId
    : (voice.micDevices[0]?.deviceId ?? "");
  const outValue = voice.outputDevices.some((d) => d.deviceId === voice.selectedOutputId) ? voice.selectedOutputId : "";
  // Go Live — teste de microfone (Voz e Vídeo): grava ~5 s com o
  // microfone escolhido, mostra o nível em tempo real e reproduz para
  // ouvir como os outros ouvem você.
  const [micTestState, setMicTestState] = useState<"idle" | "recording" | "recorded">("idle");
  const [micLevel, setMicLevel] = useState(0);
  const [micTestUrl, setMicTestUrl] = useState<string | null>(null);
  const [micTestError, setMicTestError] = useState<string | null>(null);
  const micTestStreamRef = useRef<MediaStream | null>(null);
  const micTestChainRef = useRef<RnnoiseChain | null>(null);
  const micTestRecorderRef = useRef<MediaRecorder | null>(null);
  const micTestChunksRef = useRef<Blob[]>([]);
  const micTestRafRef = useRef<number | null>(null);
  const micTestTimerRef = useRef<number | null>(null);
  const micTestAudioCtxRef = useRef<AudioContext | null>(null);
  const micTestUrlRef = useRef<string | null>(null);
  const startMicTest = useCallback(async () => {
    setMicTestError(null);
    if (micTestUrlRef.current) {
      URL.revokeObjectURL(micTestUrlRef.current);
      micTestUrlRef.current = null;
      setMicTestUrl(null);
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: voice.selectedMicId ? { exact: voice.selectedMicId } : undefined,
          echoCancellation: true,
          // Mesmo contrato da voz: só o modo "webrtc" liga o supressor
          // do navegador; no RNNoise quem suprime é a cadeia abaixo.
          noiseSuppression: voice.noiseMode === "webrtc",
          autoGainControl: true,
          channelCount: 1,
        },
      });
    } catch {
      setMicTestError("Não consegui abrir o microfone para o teste. Confira a permissão do navegador e o microfone escolhido acima.");
      return;
    }
    micTestStreamRef.current = stream;
    micTestChunksRef.current = [];
    // O teste grava o microfone PROCESSADO (o que os outros ouvem):
    // no modo RNNoise, a gravação passa pela mesma cadeia da voz.
    let recordStream = stream;
    if (voice.noiseMode === "rnnoise") {
      try {
        const chain = await createRnnoiseChain(stream);
        micTestChainRef.current = chain;
        recordStream = chain.stream;
      } catch {
        setMicTestError("Não consegui carregar o RNNoise para o teste — gravando com a redução padrão do navegador.");
        stream.getAudioTracks().forEach((t) => {
          void t.applyConstraints({ noiseSuppression: true }).catch(() => undefined);
        });
      }
    }
    // Medidor de nível em tempo real (AnalyserNode, RMS).
    try {
      const ctx = new AudioContext();
      micTestAudioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(recordStream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      src.connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      const tick = () => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) {
          const v = ((data[i] ?? 128) - 128) / 128;
          sum += v * v;
        }
        setMicLevel(Math.min(100, Math.round(Math.sqrt(sum / data.length) * 100 * 2.2)));
        micTestRafRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      // Sem medidor, a gravação continua.
    }
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(recordStream);
    } catch {
      micTestChainRef.current?.dispose();
      micTestChainRef.current = null;
      stream.getTracks().forEach((t) => t.stop());
      setMicTestError("Este navegador não suporta gravação de áudio para o teste.");
      return;
    }
    micTestRecorderRef.current = recorder;
    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) micTestChunksRef.current.push(ev.data);
    };
    recorder.onstop = () => {
      if (micTestRafRef.current) {
        cancelAnimationFrame(micTestRafRef.current);
        micTestRafRef.current = null;
      }
      micTestChainRef.current?.dispose();
      micTestChainRef.current = null;
      stream.getTracks().forEach((t) => t.stop());
      micTestStreamRef.current = null;
      void micTestAudioCtxRef.current?.close().catch(() => undefined);
      micTestAudioCtxRef.current = null;
      setMicLevel(0);
      const blob = new Blob(micTestChunksRef.current, { type: recorder.mimeType || "audio/webm" });
      if (blob.size > 0) {
        const url = URL.createObjectURL(blob);
        micTestUrlRef.current = url;
        setMicTestUrl(url);
        setMicTestState("recorded");
      } else {
        setMicTestState("idle");
      }
    };
    recorder.start(250);
    setMicTestState("recording");
    micTestTimerRef.current = window.setTimeout(() => {
      if (micTestRecorderRef.current && micTestRecorderRef.current.state !== "inactive") {
        micTestRecorderRef.current.stop();
      }
    }, 5000);
  }, [voice.selectedMicId, voice.noiseMode]);
  const stopMicTest = useCallback(() => {
    if (micTestTimerRef.current) {
      window.clearTimeout(micTestTimerRef.current);
      micTestTimerRef.current = null;
    }
    const rec = micTestRecorderRef.current;
    if (rec && rec.state !== "inactive") rec.stop();
  }, []);
  const playMicTest = useCallback(() => {
    if (!micTestUrlRef.current) return;
    const audio = new Audio(micTestUrlRef.current);
    voice.applyOutputSink(audio);
    void audio.play().catch(() => setMicTestError("Não consegui reproduzir a gravação."));
  }, [voice]);
  // Limpeza do teste ao fechar as Configurações.
  useEffect(
    () => () => {
      if (micTestTimerRef.current) window.clearTimeout(micTestTimerRef.current);
      if (micTestRafRef.current) cancelAnimationFrame(micTestRafRef.current);
      const rec = micTestRecorderRef.current;
      if (rec && rec.state !== "inactive") {
        try {
          rec.stop();
        } catch {
          // ignore
        }
      }
      micTestChainRef.current?.dispose();
      micTestChainRef.current = null;
      micTestStreamRef.current?.getTracks().forEach((t) => t.stop());
      if (micTestUrlRef.current) URL.revokeObjectURL(micTestUrlRef.current);
      void micTestAudioCtxRef.current?.close().catch(() => undefined);
    },
    [],
  );
  // Clean (correção 1.0.9): só o tema escuro existe — Grafite (azul) e
  // Nebula (roxo) contrariavam a proposta ("verde como único destaque").
  const themes: { id: "dark" | "graphite" | "nebula"; label: string; desc: string }[] = [
    { id: "dark", label: "Dark (Padrão)", desc: "O tema escuro clássico do FinFo." },
  ];
  return (
    <div className="fixed inset-0 z-50 bg-[var(--surface)] flex" role="dialog" aria-modal="true" aria-label="Configurações do sistema">
        {/* Tela cheia: menu encostado no conteúdo, os dois centralizados. */}
        <aside className="flex-[0_0_300px] xl:flex-[1_0_300px] bg-[var(--surface-2)] flex justify-end overflow-y-auto custom-scroll">
          <div className="w-[256px] px-3 py-14 flex flex-col gap-0.5">
          <h3 className="font-semibold text-xs px-2.5 pb-1.5 text-[var(--muted)]">Configurações de usuário</h3>
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onTab(t.id)}
              aria-current={tab === t.id ? "true" : undefined}
              className={`w-full min-h-0 h-8 text-left px-2.5 rounded text-[15px] font-medium truncate ${tab === t.id ? "bg-[var(--selected)] text-white" : "text-[var(--dim)] hover:bg-[var(--hover)] hover:text-[var(--text)]"}`}
            >
              {t.label}
            </button>
          ))}
          <div className="h-px mx-2.5 my-2 bg-[var(--border)]" aria-hidden="true" />
          <button
            type="button"
            onClick={() => { onClose(); onOpenDevPortal(); }}
            className="w-full min-h-0 h-8 text-left px-2.5 rounded text-[15px] font-medium text-[var(--dim)] hover:bg-[var(--hover)] hover:text-[var(--text)]"
          >
            Desenvolvedor
          </button>
          {confirmLogout ? (
            <div className="space-y-1.5 px-1 py-1">
              <p className="text-xs text-rose-300 font-semibold px-2">Sair da conta?</p>
              <div className="flex gap-1.5">
                <button type="button" onClick={onLogout} className="flex-1 px-3 py-2 rounded-lg bg-[var(--danger)] hover:bg-[var(--danger-hover)] text-white text-xs font-semibold">
                  Sim, sair
                </button>
                <button type="button" onClick={() => setConfirmLogout(false)} className="flex-1 px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 text-xs">
                  Cancelar
                </button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirmLogout(true)} className="w-full min-h-0 h-8 text-left px-2.5 rounded text-[15px] font-medium text-[var(--danger-soft)] hover:bg-[var(--hover)]">
              Sair
            </button>
          )}
          <div className="px-2.5 pt-3 mt-2 text-xs text-[var(--muted)] space-y-1 border-t border-[var(--border)]">
            <p>FinFo v{appVersion ?? "…"}</p>
            <p className="flex gap-3">
              <a href="/privacidade" target="_blank" rel="noreferrer" className="hover:underline">Política de privacidade</a>
              <a href="/termos" target="_blank" rel="noreferrer" className="hover:underline">Termos</a>
            </p>
          </div>
          </div>
        </aside>
        <div className="flex-[1_1_800px] min-w-0 overflow-y-auto custom-scroll flex">
          <div className="w-full max-w-[740px] min-w-0 px-10 py-14">
          {tab === "general" && (
            <div className="space-y-6">
              <div>
                <h4 className="font-bold text-xl text-[var(--heading)]">Geral</h4>
                <p className="text-xs text-[var(--dim)] mt-0.5">
                  Opções do app instalado no Windows.
                </p>
              </div>
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-black/30 border border-[var(--border)]">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">Iniciar o FinFo junto com o Windows</p>
                    <p className="text-xs text-[var(--dim)] mt-0.5">
                      O app abre sozinho quando você liga o computador, já logado na sua conta.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoStart === true}
                    aria-label="Iniciar o FinFo junto com o Windows"
                    disabled={autoStart === null || autoStartSaving}
                    onClick={() => onToggleAutoStart(autoStart !== true)}
                    className={`shrink-0 w-11 h-6 rounded-full relative transition disabled:opacity-40 ${
                      autoStart === true ? "bg-[var(--accent)]" : "bg-white/15"
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
                        autoStart === true ? "left-[22px]" : "left-0.5"
                      }`}
                    />
                  </button>
                </div>
                <p className="text-[11px] text-[var(--dim)] px-1">
                  {autoStart === null
                    ? "Lendo a configuração do Windows…"
                    : autoStart
                      ? "Ligado — o FinFo vai abrir junto com o Windows, já logado."
                      : "Desligado — o FinFo só abre quando você abrir o app."}
                </p>
              </section>
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-black/30 border border-[var(--border)]">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">Fechar minimiza para a bandeja</p>
                    <p className="text-xs text-[var(--dim)] mt-0.5">
                      Clicar no ✕ não fecha o app: ele fica minimizado perto do relógio, com a voz e a tela continuando. Para sair de verdade, use “Sair” no menu da bandeja.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={minimizeToTray === true}
                    aria-label="Fechar minimiza para a bandeja"
                    disabled={minimizeToTray === null || minimizeToTraySaving}
                    onClick={() => onToggleMinimizeToTray(minimizeToTray !== true)}
                    className={`shrink-0 w-11 h-6 rounded-full relative transition disabled:opacity-40 ${
                      minimizeToTray === true ? "bg-[var(--accent)]" : "bg-white/15"
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
                        minimizeToTray === true ? "left-[22px]" : "left-0.5"
                      }`}
                    />
                  </button>
                </div>
                <p className="text-[11px] text-[var(--dim)] px-1">
                  {minimizeToTray === null
                    ? "Lendo a configuração…"
                    : minimizeToTray
                      ? "Ligado — fechar a janela deixa o FinFo na bandeja."
                      : "Desligado — fechar a janela fecha o app de verdade."}
                </p>
              </section>
              <section className="space-y-3">
                <div className="px-3 py-2.5 rounded-xl bg-black/30 border border-[var(--border)]">
                  <p className="text-sm font-semibold">Ficar logado</p>
                  <p className="text-xs text-[var(--dim)] mt-0.5">
                    Sua sessão dura 30 dias contados do último uso — quem abre o app com frequência nunca é deslogado. Você só sai da conta quando clicar em Sair (em Minha Conta).
                  </p>
                </div>
              </section>
            </div>
          )}
          {tab === "account" && (
            <AccountPanel
              account={account}
              token={token}
              onLogout={onLogout}
              notify={notify}
              onSaveName={onSaveName}
              savingName={savingName}
              avatarUrl={avatarUrl}
              onSaveAvatar={onSaveAvatar}
              savingAvatar={savingAvatar}
              about={about}
              onSaveAbout={onSaveAbout}
              savingAbout={savingAbout}
              bannerUrl={bannerUrl}
              onSaveBanner={onSaveBanner}
              savingBanner={savingBanner}
              nameStyle={nameStyle}
              onSaveNameStyle={onSaveNameStyle}
              savingNameStyle={savingNameStyle}
              statusText={statusText}
              onSaveStatusText={onSaveStatusText}
              savingStatusText={savingStatusText}
            />
          )}
          {tab === "voice" && (
            <div className="space-y-6">
              <div>
                <h4 className="font-bold text-xl text-[var(--heading)]">Voz e Vídeo</h4>
                <p className="text-xs text-[var(--dim)] mt-0.5">Microfone, fone de ouvido e sons da chamada. As escolhas ficam salvas neste navegador.</p>
                {voice.isDesktop && (
                  <p className="mt-2 inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[var(--accent)]/10 border border-[var(--accent)]/30 text-[11px] text-[var(--accent-soft)] font-semibold">
                    🖥️ Áudio nativo (Electron) — microfone e fone usam o caminho nativo do app de desktop.
                  </p>
                )}
              </div>

              <section className="space-y-3">
                <h5 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Dispositivos de voz</h5>
                <div>
                  <label htmlFor="settings-mic" className="block text-xs font-semibold mb-1">
                    🎙️ Microfone
                  </label>
                  {voice.micDevices.length > 0 ? (
                    <select
                      id="settings-mic"
                      aria-label="Selecionar microfone"
                      value={micValue}
                      onChange={(e) => void voice.selectMic(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-[#09090b]/60 border border-[var(--border)] text-sm text-[var(--text)] outline-none"
                    >
                      {voice.micDevices.map((d) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <p className="text-xs text-[var(--dim)] px-3 py-2 rounded-lg bg-black/30 border border-[var(--border)]">
                      Nenhum microfone listado ainda — entre na voz uma vez para o navegador liberar a lista de dispositivos.
                    </p>
                  )}
                  <p className="text-[11px] text-[var(--dim)] mt-1">
                    Vale na próxima entrada e troca no meio da chamada, sem sair da voz. Se o microfone escolhido desconectar, o FinFo volta sozinho para o padrão.
                  </p>
                </div>
                <div>
                  <label htmlFor="settings-output" className="block text-xs font-semibold mb-1">
                    🎧 Fone / Saída de áudio
                  </label>
                  {voice.supportsOutputSelection ? (
                    <>
                      <select
                        id="settings-output"
                        aria-label="Selecionar fone de ouvido ou saída de áudio"
                        value={outValue}
                        onChange={(e) => voice.selectOutput(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-[#09090b]/60 border border-[var(--border)] text-sm text-[var(--text)] outline-none"
                      >
                        <option value="">Padrão do sistema</option>
                        {voice.outputDevices.map((d) => (
                          <option key={d.deviceId} value={d.deviceId}>
                            {d.label}
                          </option>
                        ))}
                      </select>
                      <p className="text-[11px] text-[var(--dim)] mt-1">A voz dos outros e os sons de entrada/saída passam a sair neste dispositivo.</p>
                    </>
                  ) : (
                    <p className="text-xs text-[var(--dim)] px-3 py-2 rounded-lg bg-black/30 border border-[var(--border)]">
                      Este navegador não permite escolher a saída de áudio — o som sai no dispositivo padrão do sistema. Use o Chrome ou o Edge no desktop para escolher o fone.
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void voice.refreshMicDevices();
                    void voice.refreshOutputDevices();
                  }}
                  className="text-xs px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-[var(--border)]"
                >
                  ↻ Atualizar lista de dispositivos
                </button>
              </section>

              <section className="space-y-3">
                <h5 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Microfone</h5>
                <div className="px-3 py-2.5 rounded-xl border border-[var(--border)] bg-black/30">
                  <span className="block text-sm font-semibold">🎧 Supressão de ruído</span>
                  <span className="block text-[11px] text-[var(--dim)] mt-0.5">
                    Corta barulho de fundo (ventilador, teclado, rua) do seu microfone — só filtra você, não os outros. Em lugar silencioso e com microfone bom, o RNNoise pode deixar a voz artificial; nesse caso use “Padrão do navegador” ou “Desligada”.
                  </span>
                  <div className="grid grid-cols-3 gap-1.5 mt-2" role="radiogroup" aria-label="Supressão de ruído">
                    {(
                      [
                        { id: "off", label: "Desligada" },
                        { id: "webrtc", label: "Padrão do navegador" },
                        { id: "rnnoise", label: "RNNoise" },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={voice.noiseMode === opt.id}
                        onClick={() => voice.setNoiseMode(opt.id)}
                        className={`px-2 py-1.5 rounded-lg text-xs font-bold border ${
                          voice.noiseMode === opt.id
                            ? "bg-[var(--accent)]/15 text-[var(--accent-soft)] border-[var(--accent)]/40"
                            : "bg-white/5 hover:bg-white/10 border-[var(--border)]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] text-[var(--dim)] mt-2">
                    {voice.noiseMode === "rnnoise"
                      ? "RNNoise: rede neural rodando no seu aparelho, sem enviar nada para fora — o equivalente ao Krisp do Discord."
                      : voice.noiseMode === "webrtc"
                        ? "Padrão do navegador: o filtro básico do Chromium — leve, mas fraco para teclado e ventilador."
                        : "Desligada: seu microfone vai como está, sem filtro nenhum."}
                  </p>
                  {voice.noiseMode === "rnnoise" && voice.noiseCpuStats && (
                    <p className="text-[11px] text-[var(--dim)] mt-1">
                      RNNoise ativo · CPU: {voice.noiseCpuStats.avgMsPerFrame.toFixed(2)} ms por frame de 10 ms no último segundo.
                    </p>
                  )}
                  {voice.noiseAutoOff && (
                    <div className="mt-2 flex items-start justify-between gap-2 px-2.5 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30">
                      <p className="text-[11px] text-amber-200">
                        A supressão RNNoise foi desligada sozinha porque a CPU estava alta — a redução padrão do navegador continua ligada. Volte a ligar quando quiser.
                      </p>
                      <button
                        type="button"
                        onClick={voice.dismissNoiseAutoOff}
                        className="text-[11px] font-bold text-amber-200 shrink-0 hover:underline"
                      >
                        Dispensar
                      </button>
                    </div>
                  )}
                </div>
                {/* Go Live — teste de microfone (guia do Discord): grava
                    ~5 s e reproduz para ouvir como os outros ouvem você. */}
                <div className="px-3 py-2.5 rounded-xl border border-[var(--border)] bg-black/30">
                  <div className="flex items-center justify-between gap-3">
                    <span>
                      <span className="block text-sm font-semibold">🎙️ Teste de microfone</span>
                      <span className="block text-[11px] text-[var(--dim)] mt-0.5">Grave ~5 s e ouça como os outros ouvem você. O medidor mostra o nível em tempo real.</span>
                    </span>
                    {micTestState === "recording" ? (
                      <button type="button" onClick={stopMicTest} className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/30 text-rose-200 text-xs font-bold shrink-0">
                        ⏹ Parar
                      </button>
                    ) : (
                      <button type="button" onClick={() => void startMicTest()} className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-[var(--border)] text-xs font-bold shrink-0">
                        ▶ Testar microfone
                      </button>
                    )}
                  </div>
                  {micTestState === "recording" && (
                    <div className="mt-2">
                      <div className="h-2 rounded bg-white/10 overflow-hidden">
                        <div className="h-full bg-[var(--accent)] transition-[width] duration-100" style={{ width: `${micLevel}%` }} />
                      </div>
                      <p className="text-[11px] text-[var(--dim)] mt-1">Gravando… para sozinho em 5 s. Fale normalmente — se o medidor quase não mexer, o microfone pode estar baixo ou errado.</p>
                    </div>
                  )}
                  {micTestState === "recorded" && micTestUrl && (
                    <div className="mt-2 flex items-center gap-2 flex-wrap">
                      <button type="button" onClick={playMicTest} className="px-3 py-1.5 rounded-lg bg-[var(--accent)]/15 hover:bg-[var(--accent)]/25 border border-[var(--accent)]/40 text-[var(--accent-soft)] text-xs font-bold">
                        ▶ Ouvir gravação
                      </button>
                      <span className="text-[11px] text-[var(--dim)]">Se a sua voz saiu baixa ou cortada, troque o microfone acima.</span>
                    </div>
                  )}
                  {micTestError && <p className="text-[11px] text-rose-300 mt-2">{micTestError}</p>}
                </div>
              </section>

              <section className="space-y-3">
                <h5 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Entrada de voz</h5>
                <p className="text-xs text-[var(--dim)] px-3 py-2.5 rounded-xl bg-black/30 border border-[var(--border)] leading-relaxed">
                  O FinFo usa detecção de voz automática (atividade de voz). O teste de microfone fica na seção Microfone acima. Apertar para falar (PTT) e sensibilidade de entrada chegam na 1.1.0. O cancelamento de eco já vem ligado na captura.
                </p>
              </section>

              {/* Go Live — Videochamada (guia do Discord): prévia da
                  transmissão e aceleração de hardware. */}
              <section className="space-y-3">
                <h5 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Videochamada</h5>
                <button
                  type="button"
                  onClick={() => voice.setStreamPreviewsEnabled(!voice.streamPreviewsEnabled)}
                  aria-pressed={voice.streamPreviewsEnabled}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border text-left ${
                    voice.streamPreviewsEnabled ? "bg-[var(--accent)]/10 border-[var(--accent)]/30" : "bg-black/30 border-[var(--border)]"
                  }`}
                >
                  <span>
                    <span className="block text-sm font-semibold">👁️ Pré-visualizações de transmissão</span>
                    <span className="block text-[11px] text-[var(--dim)] mt-0.5">Quando alguém começa a transmitir, a tela abre sozinha no palco. Desligada, você entra pelo botão “Assistir transmissão”.</span>
                  </span>
                  <span className={`text-xs font-bold shrink-0 ${voice.streamPreviewsEnabled ? "text-[var(--accent-soft)]" : "text-[var(--dim)]"}`}>
                    {voice.streamPreviewsEnabled ? "Ligadas" : "Desligadas"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => voice.setHardwareAcceleration(!voice.hardwareAcceleration)}
                  aria-pressed={voice.hardwareAcceleration}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border text-left ${
                    voice.hardwareAcceleration ? "bg-[var(--accent)]/10 border-[var(--accent)]/30" : "bg-black/30 border-[var(--border)]"
                  }`}
                >
                  <span>
                    <span className="block text-sm font-semibold">⚡ Aceleração de hardware</span>
                    <span className="block text-[11px] text-[var(--dim)] mt-0.5">Usa a placa de vídeo para codificar a transmissão. Se a transmissão estiver atrasada ou travando, desligue — pode resolver. (Nesta versão o interruptor é só o ajuste salvo; a aplicação no pipeline de captura vem na próxima leva.)</span>
                  </span>
                  <span className={`text-xs font-bold shrink-0 ${voice.hardwareAcceleration ? "text-[var(--accent-soft)]" : "text-[var(--dim)]"}`}>
                    {voice.hardwareAcceleration ? "Ligada" : "Desligada"}
                  </span>
                </button>
              </section>

              <section className="space-y-3">
                <h5 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Sons de entrada e saída</h5>
                <button
                  type="button"
                  onClick={voice.toggleVoiceSounds}
                  aria-pressed={voice.voiceSounds}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border text-left ${
                    voice.voiceSounds ? "bg-[var(--accent)]/10 border-[var(--accent)]/30" : "bg-black/30 border-[var(--border)]"
                  }`}
                >
                  <span>
                    <span className="block text-sm font-semibold">🔔 Sons de entrada/saída da voz</span>
                    <span className="block text-[11px] text-[var(--dim)] mt-0.5">Toca um som quando alguém entra ou sai da voz. Não toca quando você está ensurdecido.</span>
                  </span>
                  <span className={`text-xs font-bold shrink-0 ${voice.voiceSounds ? "text-[var(--accent-soft)]" : "text-[var(--dim)]"}`}>
                    {voice.voiceSounds ? "Ligados" : "Desligados"}
                  </span>
                </button>
                <div className="grid grid-cols-1 gap-3">
                  <div>
                    <label htmlFor="settings-join-sound" className="block text-xs font-semibold mb-1">
                      Som de entrada (alguém entra na voz)
                    </label>
                    <div className="flex gap-2">
                      <select
                        id="settings-join-sound"
                        aria-label="Som de entrada da voz"
                        value={voice.joinSound}
                        onChange={(e) => voice.setJoinSound(e.target.value)}
                        disabled={!voice.voiceSounds}
                        className="flex-1 px-3 py-2 rounded-xl bg-[#09090b]/60 border border-[var(--border)] text-sm text-[var(--text)] outline-none disabled:opacity-40"
                      >
                        {VOICE_CUE_SOUNDS.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => voice.previewVoiceCue("join")}
                        disabled={!voice.voiceSounds || voice.joinSound === "none"}
                        title="Ouvir o som de entrada escolhido"
                        className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-[var(--border)] text-sm disabled:opacity-40"
                      >
                        ▶️ Ouvir
                      </button>
                    </div>
                  </div>
                  <div>
                    <label htmlFor="settings-leave-sound" className="block text-xs font-semibold mb-1">
                      Som de saída (alguém sai da voz)
                    </label>
                    <div className="flex gap-2">
                      <select
                        id="settings-leave-sound"
                        aria-label="Som de saída da voz"
                        value={voice.leaveSound}
                        onChange={(e) => voice.setLeaveSound(e.target.value)}
                        disabled={!voice.voiceSounds}
                        className="flex-1 px-3 py-2 rounded-xl bg-[#09090b]/60 border border-[var(--border)] text-sm text-[var(--text)] outline-none disabled:opacity-40"
                      >
                        {VOICE_CUE_SOUNDS.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => voice.previewVoiceCue("leave")}
                        disabled={!voice.voiceSounds || voice.leaveSound === "none"}
                        title="Ouvir o som de saída escolhido"
                        className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-[var(--border)] text-sm disabled:opacity-40"
                      >
                        ▶️ Ouvir
                      </button>
                    </div>
                  </div>
                </div>
              </section>
            </div>
          )}
          {tab === "appearance" && (
            <div className="space-y-6">
              <div>
                <h4 className="font-bold text-xl text-[var(--heading)]">Aparência</h4>
                <p className="text-xs text-[var(--dim)] mt-0.5">O tema vale para todo o FinFo e fica salvo na sua conta.</p>
              </div>
              <div className="space-y-2">
                {themes.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onTheme(t.id)}
                    disabled={themeSaving}
                    aria-pressed={theme === t.id}
                    className={`w-full flex items-center justify-between gap-3 px-3 py-3 rounded-xl border text-left transition disabled:opacity-50 ${
                      theme === t.id ? "bg-[var(--accent)]/10 border-[var(--accent)]/40" : "bg-black/30 border-[var(--border)] hover:bg-white/5"
                    }`}
                  >
                    <span>
                      <span className="block text-sm font-semibold">{t.label}</span>
                      <span className="block text-[11px] text-[var(--dim)] mt-0.5">{t.desc}</span>
                    </span>
                    {theme === t.id && <span className="text-[var(--link)] font-bold shrink-0">✓ Ativo</span>}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-[var(--dim)] px-1 leading-relaxed">
                Só existe o tema escuro no FinFo (proposta Clean, 1.0.9 — o verde é o único destaque). Não há temas Claro, Cinza nem Ônix, e o modo streamer não existe.
              </p>
            </div>
          )}
          {tab === "privacy" && (
            <PrivacyPanel
              lgpd={lgpd}
              token={token}
              onLogout={onLogout}
              notify={notify}
              onOpenAccount={() => onTab("account")}
            />
          )}
          {tab === "messages" && <MessagesPermissionsPanel token={token} notify={notify} />}
          {tab === "notifications" && <NotificationsPanel voice={voice} />}
          {tab === "accessibility" && (
            <AccessibilityPanel
              textSize={textSize}
              onTextSize={onTextSize}
              reduceMotion={reduceMotion}
              onToggleReduceMotion={onToggleReduceMotion}
              highContrast={highContrast}
              onToggleHighContrast={onToggleHighContrast}
            />
          )}
          {tab === "system" && <SystemShortcutsPanel />}
          {tab === "language" && <LanguagePanel />}
          {tab === "activity" && <ActivityPrivacyPanel token={token} notify={notify} />}
          {tab === "connections" && <ConnectionsPanel account={account} token={token} notify={notify} onOpenDevPortal={() => { onClose(); onOpenDevPortal(); }} />}
          {tab === "updates" && (
            <div className="space-y-6">
              <div>
                <h4 className="font-bold text-xl text-[var(--heading)]">Atualizações</h4>
                <p className="text-xs text-[var(--dim)] mt-0.5">
                  O app verifica se há versão nova sozinho alguns segundos depois de abrir. Você também pode verificar, baixar e instalar por aqui — o app nunca reinicia sozinho.
                </p>
              </div>
              {!isDesktop ? (
                <p className="text-sm text-[var(--dim)] px-3 py-3 rounded-xl bg-black/30 border border-[var(--border)]">
                  Você está usando o FinFo na web — a versão da web atualiza sozinha quando a página é recarregada. A verificação de atualizações é só para o app instalado no Windows.
                </p>
              ) : (
                <>
                  <section className="space-y-3">
                    <div className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-black/30 border border-[var(--border)]">
                      <span className="text-sm font-semibold">Versão instalada</span>
                      <span className="text-sm font-mono">{appVersion ?? "…"}</span>
                    </div>
                    <p className="text-sm text-[var(--dim)] px-1">{updateStatusText}</p>
                    {updateStatus === "downloading" && (
                      <div>
                        <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                          <div className="h-full bg-[var(--accent)] transition-all" style={{ width: `${Math.min(100, Math.max(0, updateProgress))}%` }} />
                        </div>
                        <p className="text-[11px] text-[var(--dim)] mt-1">{updateProgress}% baixado — não feche o app até terminar.</p>
                      </div>
                    )}
                    {updateStatus === "error" && updateError && (
                      <p className="text-sm text-red-300 px-3 py-2 rounded-xl bg-red-500/10 border border-red-500/30">{updateError}</p>
                    )}
                  </section>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={onCheckUpdates}
                      disabled={updateStatus === "checking" || updateStatus === "downloading"}
                      className="text-sm font-semibold px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-[var(--border)] disabled:opacity-40"
                    >
                      🔄 Verificar atualizações
                    </button>
                    {updateStatus === "available" && updateVersion && (
                      <button
                        type="button"
                        onClick={onDownloadUpdate}
                        className="text-sm font-semibold px-4 py-2 rounded-xl bg-[var(--accent)]/15 hover:bg-[var(--accent)]/25 border border-[var(--accent)]/40 text-[var(--accent-soft)]"
                      >
                        ⬇️ Baixar atualização (v{updateVersion})
                      </button>
                    )}
                    {updateStatus === "downloaded" && (
                      <button
                        type="button"
                        onClick={onQuitAndInstall}
                        className="text-sm font-semibold px-4 py-2 rounded-xl bg-[var(--accent)]/20 hover:bg-[var(--accent)]/30 border border-[var(--accent)]/40 text-[var(--accent-soft)]"
                      >
                        ↻ Reiniciar e instalar{updateVersion ? ` (v${updateVersion})` : ""}
                      </button>
                    )}
                  </div>
                  {updateStatus === "downloaded" && (
                    <p className="text-[11px] text-[var(--dim)]">
                      A atualização já está baixada. Ao clicar, o app fecha, instala e abre de novo na versão nova. Se fechar o app sem instalar, ela instala sozinha no fechamento.
                    </p>
                  )}
                </>
              )}
            </div>
          )}
          </div>
          <div className="w-[76px] shrink-0 pt-14">
            <button type="button" onClick={onClose} aria-label="Fechar" className="group/esc sticky top-14 flex flex-col items-center gap-1.5 text-[var(--dim)] hover:text-white">
              <span className="w-9 h-9 rounded-full border-2 border-current flex items-center justify-center"><IconClose className="w-4 h-4" /></span>
              <span className="text-[13px] font-semibold">ESC</span>
            </button>
          </div>
        </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Configurações → Permissões de mensagens (1.0.16 — Pacote 7): quem eu
// bloqueei/ignorei (com desbloqueio) + o estado honesto do resto —
// filtros de conteúdo e spam são do AutoMod do servidor (não há filtro
// por usuário), DMs e pedidos de amizade não têm configuração por
// usuário no FinFo.
// ---------------------------------------------------------------------------
function MessagesPermissionsPanel({ token, notify }: { token: string; notify: (msg: string) => void }) {
  const blocksQuery = useQuery({
    queryKey: ["my-blocks"],
    queryFn: () => api.listBlocks({ token }),
  });
  const unblockMut = useMutation({
    mutationFn: async (targetUserId: string) => api.unblockUser({ targetUserId, token }),
    onSuccess: () => {
      void blocksQuery.refetch();
      notify("Usuário desbloqueado.");
    },
    onError: (e) => notify(e instanceof Error ? e.message : "Não foi possível desbloquear."),
  });
  const blocks = blocksQuery.data?.blocks ?? [];
  return (
    <div className="space-y-6">
      <div>
        <h4 className="font-bold text-xl text-[var(--heading)]">Permissões de mensagens</h4>
        <p className="text-xs text-[var(--dim)] mt-0.5">Quem pode falar com você e o que é filtrado.</p>
      </div>
      <section className="space-y-3">
        <h5 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Bloqueados e ignorados</h5>
        {blocksQuery.isPending ? (
          <p className="text-xs text-[var(--dim)]">Carregando…</p>
        ) : blocks.length === 0 ? (
          <p className="text-xs text-[var(--dim)] px-3 py-2.5 rounded-xl bg-black/30 border border-[var(--border)]">
            Você não bloqueou nem ignorou ninguém. Para bloquear alguém, clique com o botão direito no nome dele e escolha Bloquear (ou Ignorar, que só esconde para você).
          </p>
        ) : (
          <div className="space-y-1.5">
            {blocks.map((b) => (
              <div key={b.targetUserId} className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-black/30 border border-[var(--border)]">
                <p className="text-xs min-w-0">
                  <span className="font-semibold">{b.name}</span>
                  <span className="text-[var(--dim)]"> @{b.username} · {b.kind === "block" ? "bloqueado" : "ignorado"}</span>
                </p>
                <button
                  type="button"
                  onClick={() => unblockMut.mutate(b.targetUserId)}
                  disabled={unblockMut.isPending}
                  className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-xs shrink-0 disabled:opacity-50"
                >
                  Desbloquear
                </button>
              </div>
            ))}
          </div>
        )}
        <p className="text-[11px] text-[var(--dim)] px-1">Bloquear também recusa as mensagens privadas, os pedidos de amizade, as chamadas e os pedidos de transmissão dessa pessoa. Ignorar só esconde para você.</p>
      </section>
      <section className="space-y-2">
        <h5 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Filtros de conteúdo e spam</h5>
        <p className="text-xs text-[var(--dim)] px-3 py-2.5 rounded-xl bg-black/30 border border-[var(--border)] leading-relaxed">
          O FinFo não tem filtro de conteúdo por usuário — o filtro é o AutoMod de cada grupo (Config. do servidor → AutoMod), configurado pelo admin.
        </p>
      </section>
      <section className="space-y-2">
        <h5 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Mensagens diretas e pedidos de amizade</h5>
        <p className="text-xs text-[var(--dim)] px-3 py-2.5 rounded-xl bg-black/30 border border-[var(--border)] leading-relaxed">
          Qualquer membro de um grupo em comum pode te mandar mensagem direta ou pedido de amizade — não há uma configuração de "só amigos" no FinFo. Para não receber de alguém específico, bloqueie a pessoa acima.
        </p>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Configurações → Notificações (1.0.16 — Pacote 7): visão geral, sons com
// prévia (os sons de voz), insígnias e e-mail. Os níveis por grupo ficam
// no sino do cabeçalho do chat e no menu do servidor.
// ---------------------------------------------------------------------------
function NotificationsPanel({ voice }: { voice: VoiceApi }) {
  return (
    <div className="space-y-6">
      <div>
        <h4 className="font-bold text-base">🔔 Notificações</h4>
        <p className="text-xs text-[var(--dim)] mt-0.5">Como o FinFo te avisa — sons, selos e o nível de cada grupo.</p>
      </div>
      <section className="space-y-3">
        <h5 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Visão geral</h5>
        <p className="text-xs text-[var(--dim)] px-3 py-2.5 rounded-xl bg-black/30 border border-[var(--border)] leading-relaxed">
          O nível de notificação é por grupo (Todas as mensagens, Somente menções ou Nada) e fica no sino do cabeçalho do chat ou em Config. de notificação no menu do servidor. Canais silenciados individualmente param de notificar — o sino do canal fica em Config. de notificação, no cabeçalho.
        </p>
      </section>
      <section className="space-y-3">
        <h5 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Sons</h5>
        <button
          type="button"
          onClick={voice.toggleVoiceSounds}
          aria-pressed={voice.voiceSounds}
          className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border text-left ${
            voice.voiceSounds ? "bg-[var(--accent)]/10 border-[var(--accent)]/30" : "bg-black/30 border-[var(--border)]"
          }`}
        >
          <span>
            <span className="block text-sm font-semibold">🔔 Sons de entrada/saída da voz</span>
            <span className="block text-[11px] text-[var(--dim)] mt-0.5">Toca um som quando alguém entra ou sai da voz. Não toca quando você está ensurdecido.</span>
          </span>
          <span className={`text-xs font-bold shrink-0 ${voice.voiceSounds ? "text-[var(--accent-soft)]" : "text-[var(--dim)]"}`}>
            {voice.voiceSounds ? "Ligados" : "Desligados"}
          </span>
        </button>
        <div className="grid grid-cols-1 gap-3">
          <div>
            <label htmlFor="notif-join-sound" className="block text-xs font-semibold mb-1">Som de entrada (alguém entra na voz)</label>
            <div className="flex gap-2">
              <select
                id="notif-join-sound"
                aria-label="Som de entrada da voz"
                value={voice.joinSound}
                onChange={(e) => voice.setJoinSound(e.target.value)}
                disabled={!voice.voiceSounds}
                className="flex-1 px-3 py-2 rounded-xl bg-[#09090b]/60 border border-[var(--border)] text-sm text-[var(--text)] outline-none disabled:opacity-40"
              >
                {VOICE_CUE_SOUNDS.map((s) => (
                  <option key={s.id} value={s.id}>{s.label}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => voice.previewVoiceCue("join")}
                disabled={!voice.voiceSounds || voice.joinSound === "none"}
                title="Ouvir o som de entrada escolhido"
                className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-[var(--border)] text-sm disabled:opacity-40"
              >
                ▶️ Ouvir
              </button>
            </div>
          </div>
          <div>
            <label htmlFor="notif-leave-sound" className="block text-xs font-semibold mb-1">Som de saída (alguém sai da voz)</label>
            <div className="flex gap-2">
              <select
                id="notif-leave-sound"
                aria-label="Som de saída da voz"
                value={voice.leaveSound}
                onChange={(e) => voice.setLeaveSound(e.target.value)}
                disabled={!voice.voiceSounds}
                className="flex-1 px-3 py-2 rounded-xl bg-[#09090b]/60 border border-[var(--border)] text-sm text-[var(--text)] outline-none disabled:opacity-40"
              >
                {VOICE_CUE_SOUNDS.map((s) => (
                  <option key={s.id} value={s.id}>{s.label}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => voice.previewVoiceCue("leave")}
                disabled={!voice.voiceSounds || voice.leaveSound === "none"}
                title="Ouvir o som de saída escolhido"
                className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-[var(--border)] text-sm disabled:opacity-40"
              >
                ▶️ Ouvir
              </button>
            </div>
          </div>
        </div>
      </section>
      <section className="space-y-2">
        <h5 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Insígnias</h5>
        <p className="text-xs text-[var(--dim)] px-3 py-2.5 rounded-xl bg-black/30 border border-[var(--border)] leading-relaxed">
          O FinFo mostra o selo de salas não lidas na Caixa de Entrada (topo da janela) e o selo de notificações pendentes no sino do cabeçalho do chat. Não há insígnia por grupo no trilho.
        </p>
      </section>
      <section className="space-y-2">
        <h5 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">E-mail</h5>
        <p className="text-xs text-[var(--dim)] px-3 py-2.5 rounded-xl bg-black/30 border border-[var(--border)] leading-relaxed">
          O FinFo não envia notificações por e-mail — os avisos aparecem dentro do app.
        </p>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Configurações → Acessibilidade (1.0.16 — Pacote 7): tamanho do texto
// (reescala as vars --text-* do Tailwind), movimento reduzido e alto
// contraste — todos reais, aplicados no container raiz. Densidade e
// texto-para-voz são honestos "não tem".
// ---------------------------------------------------------------------------
function AccessibilityPanel({
  textSize,
  onTextSize,
  reduceMotion,
  onToggleReduceMotion,
  highContrast,
  onToggleHighContrast,
}: {
  textSize: "normal" | "grande" | "extra";
  onTextSize: (t: "normal" | "grande" | "extra") => void;
  reduceMotion: boolean;
  onToggleReduceMotion: () => void;
  highContrast: boolean;
  onToggleHighContrast: () => void;
}) {
  const toggle = (label: string, desc: string, checked: boolean, onToggle: () => void, ariaLabel: string) => (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={onToggle}
      className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border border-[var(--border)] bg-black/30 text-left"
    >
      <span>
        <span className="block text-sm font-semibold">{label}</span>
        <span className="block text-[11px] text-[var(--dim)] mt-0.5">{desc}</span>
      </span>
      <span className={`relative w-11 h-6 rounded-full shrink-0 transition ${checked ? "bg-[var(--accent)]" : "bg-white/15"}`}>
        <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${checked ? "left-[22px]" : "left-0.5"}`} />
      </span>
    </button>
  );
  return (
    <div className="space-y-6">
      <div>
        <h4 className="font-bold text-base">♿ Acessibilidade</h4>
        <p className="text-xs text-[var(--dim)] mt-0.5">Leitura, movimento e contraste — as escolhas ficam salvas neste navegador.</p>
      </div>
      <section className="space-y-3">
        <h5 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Tamanho do texto</h5>
        <div className="flex gap-1.5" role="group" aria-label="Tamanho do texto">
          {([
            ["normal", "Normal"],
            ["grande", "Grande"],
            ["extra", "Extra grande"],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => onTextSize(id)}
              aria-pressed={textSize === id}
              className={`flex-1 px-3 py-2 rounded-xl border text-sm font-semibold ${
                textSize === id ? "bg-[var(--accent)]/10 border-[var(--accent)]/40" : "bg-black/30 border-[var(--border)] hover:bg-white/5"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-[var(--dim)] px-1">Vale para todo o app — chat, lista de membros e menus.</p>
      </section>
      <section className="space-y-3">
        <h5 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Movimento e contraste</h5>
        {toggle("Movimento reduzido", "Desliga as animações do app (gradientes, pulsos e transições).", reduceMotion, onToggleReduceMotion, "Movimento reduzido")}
        {toggle("Alto contraste", "Clareia os textos e as bordas para facilitar a leitura.", highContrast, onToggleHighContrast, "Alto contraste")}
      </section>
      <section className="space-y-2">
        <h5 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Densidade visual e texto-para-voz</h5>
        <p className="text-xs text-[var(--dim)] px-3 py-2.5 rounded-xl bg-black/30 border border-[var(--border)] leading-relaxed">
          O FinFo tem uma densidade só (a do layout aprovado) — não há modo compacto. Texto-para-voz (ler mensagens em voz alta) ainda não existe no FinFo.
        </p>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Configurações → Sistema (1.0.16 — Pacote 7): atalhos de teclado PADRÃO
// do FinFo — só os que existem de verdade. Atalhos personalizados não
// existem no navegador.
// ---------------------------------------------------------------------------
function SystemShortcutsPanel() {
  const SHORTCUTS: [string, string][] = [
    ["Ctrl+K", "Troca rápida — pular para grupo, DM ou canal"],
    ["Enter", "Enviar a mensagem"],
    ["Esc", "Fechar menus, painéis e o seletor de emoji"],
    ["@", "Mencionar um membro (digite @ no chat)"],
    ["/", "Usar um comando de app (digite / no chat)"],
    ["Seta para cima", "Editar a última mensagem (com o campo vazio)"],
    ["Ctrl+V", "Colar um print no chat (também dá para arrastar)"],
  ];
  return (
    <div className="space-y-6">
      <div>
        <h4 className="font-bold text-base">⌨️ Sistema</h4>
        <p className="text-xs text-[var(--dim)] mt-0.5">Atalhos de teclado do FinFo.</p>
      </div>
      <section className="space-y-1.5">
        {SHORTCUTS.map(([keys, desc]) => (
          <div key={keys} className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-black/30 border border-[var(--border)] text-xs">
            <span className="text-[var(--dim)]">{desc}</span>
            <kbd className="font-mono font-bold bg-white/10 rounded px-2 py-0.5 shrink-0">{keys}</kbd>
          </div>
        ))}
      </section>
      <p className="text-xs text-[var(--dim)] px-1 leading-relaxed">
        Atalhos personalizados não existem no FinFo — no navegador não há como registrar combinações próprias.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Configurações → Idioma e Horário (1.0.16 — Pacote 7): só pt-BR, formato
// 24h. Sem seletor morto — é informativo até haver outro idioma.
// ---------------------------------------------------------------------------
function LanguagePanel() {
  return (
    <div className="space-y-6">
      <div>
        <h4 className="font-bold text-base">🌐 Idioma e Horário</h4>
        <p className="text-xs text-[var(--dim)] mt-0.5">O idioma e o formato de hora do seu FinFo.</p>
      </div>
      <section className="space-y-1.5">
        <div className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-black/30 border border-[var(--border)] text-xs">
          <span className="text-[var(--dim)]">Idioma</span>
          <span className="font-semibold">Português (Brasil)</span>
        </div>
        <div className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-black/30 border border-[var(--border)] text-xs">
          <span className="text-[var(--dim)]">Formato de hora</span>
          <span className="font-semibold">24 horas</span>
        </div>
      </section>
      <p className="text-xs text-[var(--dim)] px-1 leading-relaxed">
        O FinFo só existe em português (Brasil) e usa o formato de 24 horas. Outros idiomas e o formato de 12 horas chegam junto com a internacionalização — não há opção para trocar por enquanto.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Configurações → Privacidade nas atividades (1.0.16 — Pacote 7): o que
// eu compartilho (Rich Presence — jogo/atividade) e onde (todos os
// grupos; não há escolha por grupo). Liga no setMyPresence existente.
// ---------------------------------------------------------------------------
function ActivityPrivacyPanel({ token, notify }: { token: string; notify: (msg: string) => void }) {
  const [name, setName] = useState("");
  const [details, setDetails] = useState("");
  const [stateText, setStateText] = useState("");
  // Presença rica (1.0.16 — Pacote 10, P1-19): jogo e música em campo
  // livre — sem detecção automática e sem Spotify: você digita.
  const [game, setGame] = useState("");
  const [music, setMusic] = useState("");
  const [error, setError] = useState("");
  const saveMut = useMutation({
    mutationFn: async () =>
      api.setMyPresence({
        name: name.trim() || undefined,
        details: details.trim() || undefined,
        state: stateText.trim() || undefined,
        game: game.trim() || undefined,
        music: music.trim() || undefined,
        token,
      }),
    onSuccess: () => {
      setError("");
      notify("🎮 Atividade atualizada — aparece na lista de membros.");
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Não foi possível atualizar a atividade."),
  });
  const clearMut = useMutation({
    mutationFn: async () => api.setMyPresence({ token }),
    onSuccess: () => {
      setName("");
      setDetails("");
      setStateText("");
      setGame("");
      setMusic("");
      setError("");
      notify("Atividade limpa — nada aparece na lista de membros.");
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Não foi possível limpar a atividade."),
  });
  return (
    <div className="space-y-6">
      <div>
        <h4 className="font-bold text-base">🎮 Privacidade nas atividades</h4>
        <p className="text-xs text-[var(--dim)] mt-0.5">O que você compartilha sobre o que está fazendo.</p>
      </div>
      <section className="space-y-3">
        <h5 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Que atividade eu compartilho</h5>
        <div className="space-y-2">
          <input value={name} onChange={(e) => setName(e.target.value.slice(0, 128))} placeholder="O que você está jogando/fazendo (ex.: Jogo da Velha)" aria-label="Atividade atual" className={inputCls} />
          <input value={details} onChange={(e) => setDetails(e.target.value.slice(0, 128))} placeholder="Detalhes (opcional)" aria-label="Detalhes da atividade" className={inputCls} />
          <input value={stateText} onChange={(e) => setStateText(e.target.value.slice(0, 128))} placeholder="Estado (opcional)" aria-label="Estado da atividade" className={inputCls} />
          <input value={game} onChange={(e) => setGame(e.target.value.slice(0, 128))} placeholder="🎮 Jogo atual (campo livre, ex.: Tibia)" aria-label="Jogo atual" className={inputCls} />
          <input value={music} onChange={(e) => setMusic(e.target.value.slice(0, 128))} placeholder="🎵 Música que estou ouvindo (campo livre)" aria-label="Música atual" className={inputCls} />
        </div>
        <p className="text-[11px] text-[var(--dim)] leading-relaxed">
          O jogo e a música são campos livres — você digita o que está jogando/ouvindo. Não há detecção automática nem integração com o Spotify: nada é lido do seu computador.
        </p>
        {error && <p className="text-xs text-rose-300">{error}</p>}
        <div className="flex gap-2 flex-wrap">
          <button type="button" onClick={() => saveMut.mutate()} disabled={saveMut.isPending || (!name.trim() && !game.trim() && !music.trim())} className={btnPrimary}>
            {saveMut.isPending ? "Salvando…" : "Compartilhar atividade"}
          </button>
          <button type="button" onClick={() => clearMut.mutate()} disabled={clearMut.isPending} className={btnGhost}>
            Parar de compartilhar
          </button>
        </div>
      </section>
      <section className="space-y-2">
        <h5 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Onde eu compartilho</h5>
        <p className="text-xs text-[var(--dim)] px-3 py-2.5 rounded-xl bg-black/30 border border-[var(--border)] leading-relaxed">
          A atividade aparece na lista de membros de <strong className="text-[var(--text)]">todos os grupos</strong> que você participa — não há escolha por grupo nem por jogo no FinFo. Atividades de apps (botões "Jogar" na voz) definem a presença sozinhas enquanto duram.
        </p>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Configurações → Apps conectados (1.0.16 — Pacote 7): só a conexão
// Google (o login do FinFo) + os aplicativos autorizados da plataforma
// de dev (apps que você criou). Sem as 22 plataformas do Discord.
// ---------------------------------------------------------------------------
function ConnectionsPanel({
  account,
  token,
  notify,
  onOpenDevPortal,
}: {
  account: AccountInfo;
  token: string;
  notify: (msg: string) => void;
  onOpenDevPortal: () => void;
}) {
  const appsQuery = useQuery({
    queryKey: ["my-dev-apps"],
    queryFn: () => api.listDevApps({ token }),
  });
  const apps = appsQuery.data?.apps ?? [];
  return (
    <div className="space-y-6">
      <div>
        <h4 className="font-bold text-base">🔗 Apps conectados</h4>
        <p className="text-xs text-[var(--dim)] mt-0.5">Contas conectadas e aplicativos autorizados.</p>
      </div>
      <section className="space-y-3">
        <h5 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Conexões</h5>
        <div className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-black/30 border border-[var(--border)]">
          <div className="min-w-0">
            <p className="text-sm font-semibold">Google</p>
            <p className="text-[11px] text-[var(--dim)] mt-0.5">
              {account.provider === "google"
                ? `Conectado — login por Google (${account.email ?? "sem e-mail"})`
                : "Não conectado — esta conta entra por usuário e senha."}
            </p>
          </div>
          <span className={`text-xs font-bold shrink-0 ${account.provider === "google" ? "text-[var(--accent-soft)]" : "text-[var(--dim)]"}`}>
            {account.provider === "google" ? "✓ Conectado" : "—"}
          </span>
        </div>
        <p className="text-[11px] text-[var(--dim)] px-1 leading-relaxed">
          O FinFo só tem uma conexão — o Google, usado no login. Não há Twitch, YouTube, Spotify nem as outras plataformas do Discord; conectar uma conta nova é na tela de login.
        </p>
      </section>
      <section className="space-y-3">
        <h5 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Aplicativos autorizados</h5>
        {appsQuery.isPending ? (
          <p className="text-xs text-[var(--dim)]">Carregando…</p>
        ) : apps.length === 0 ? (
          <p className="text-xs text-[var(--dim)] px-3 py-2.5 rounded-xl bg-black/30 border border-[var(--border)]">
            Você não criou nenhum aplicativo na plataforma de dev do FinFo ainda.
          </p>
        ) : (
          <div className="space-y-1.5">
            {apps.map((a) => (
              <div key={a.id} className="px-3 py-2 rounded-xl bg-black/30 border border-[var(--border)]">
                <p className="text-xs font-semibold">{a.name}</p>
                <p className="text-[11px] text-[var(--dim)] truncate">{a.description || "Sem descrição"}</p>
              </div>
            ))}
          </div>
        )}
        <button
          type="button"
          onClick={() => {
            onOpenDevPortal();
            notify("🧑‍💻 Portal do desenvolvedor aberto.");
          }}
          className={btnGhost}
        >
          🧑‍💻 Abrir portal do desenvolvedor
        </button>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Configurações → Privacidade (LGPD): registro de consentimento, links
// para a política/termos, exportação dos próprios dados e exclusão da
// conta. O texto do que será excluído lista SÓ o que de fato é apagado
// ou anonimizado; avatar/banner/status são da conta e saem com ela.
// O tema é preferência global (profile, linha única).
// ---------------------------------------------------------------------------
function PrivacyPanel({
  lgpd,
  token,
  onLogout,
  notify,
  onOpenAccount,
}: {
  lgpd: State["lgpd"] | null;
  token: string;
  onLogout: () => void;
  notify: (msg: string) => void;
  /** Vai para Minha Conta (corrigir nome/avatar). */
  onOpenAccount: () => void;
}) {
  const [exportError, setExportError] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const exportMut = useMutation({
    mutationFn: async () => api.exportMyData({ token }),
    onSuccess: (data) => {
      setExportError("");
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `finfo-meus-dados-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      notify("📥 Seus dados foram exportados.");
    },
    onError: (e) => setExportError(e instanceof Error ? e.message : "Não foi possível exportar seus dados. Tente de novo."),
  });

  const deleteMut = useMutation({
    mutationFn: async () => api.deleteMyAccount({ token, confirm: true }),
    onSuccess: () => {
      // A sessão já foi invalidada no servidor; o logout só limpa o
      // token guardado neste app e volta à tela de login.
      onLogout();
    },
    onError: (e) => setDeleteError(e instanceof Error ? e.message : "Não foi possível excluir sua conta. Tente de novo."),
  });

  const consent = lgpd?.consent ?? null;
  const fmtDate = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString("pt-BR") : "—";

  return (
    <div className="space-y-6">
      <div>
        <h4 className="font-bold text-base">🔒 Privacidade</h4>
        <p className="text-xs text-[var(--dim)] mt-0.5">
          Seus dados no FinFo, o que você aceitou e o que pode fazer com eles (LGPD).
        </p>
      </div>

      <section className="space-y-3">
        <h5 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Seu consentimento</h5>
        <div className="px-3 py-2.5 rounded-xl bg-black/30 border border-[var(--border)] space-y-1.5 text-xs">
          {consent ? (
            <>
              <p>
                <span className="text-[var(--dim)]">Política de Privacidade aceita em: </span>
                <span className="font-semibold">{fmtDate(consent.privacyAt)}</span>
              </p>
              <p>
                <span className="text-[var(--dim)]">Termos de Uso aceitos em: </span>
                <span className="font-semibold">{fmtDate(consent.termsAt)}</span>
              </p>
              <p>
                <span className="text-[var(--dim)]">Versão da política: </span>
                <span className="font-semibold">{consent.version ?? lgpd?.policyVersion ?? "—"}</span>
              </p>
            </>
          ) : (
            <p className="text-[var(--dim)]">Nenhum aceite registrado para esta conta ainda.</p>
          )}
          <p>
            <span className="text-[var(--dim)]">Encarregado de dados (DPO): </span>
            <span className="font-semibold">{lgpd?.dpoName ?? "Allef Oliveira"}</span>{" — "}
            <a href={`mailto:${lgpd?.dpoEmail ?? "allef.oliveira.silva@gmail.com"}`} className="text-[var(--link)] font-semibold hover:underline">
              {lgpd?.dpoEmail ?? "allef.oliveira.silva@gmail.com"}
            </a>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href="/privacidade" target="_blank" rel="noreferrer" className="text-xs font-semibold px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-[var(--border)]">
            📄 Ler a Política de Privacidade
          </a>
          <a href="/termos" target="_blank" rel="noreferrer" className="text-xs font-semibold px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-[var(--border)]">
            📜 Ler os Termos de Uso
          </a>
        </div>
      </section>

      <section className="space-y-3">
        <h5 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Seus dados</h5>
        <div className="px-3 py-2.5 rounded-xl bg-black/30 border border-[var(--border)]">
          <p className="text-sm font-semibold">Exportar meus dados</p>
          <p className="text-xs text-[var(--dim)] mt-0.5">
            Baixa um arquivo .json com os seus dados: conta, grupos em que você está, mensagens que você enviou,
            conversas privadas e amigos. Ninguém mais aparece além do necessário (só o nome do outro
            participante do privado). O tema é uma preferência global nesta versão e não entra na exportação como dado pessoal.
          </p>
        </div>
        {exportError && <p className="text-xs text-rose-300">{exportError}</p>}
        <button
          type="button"
          onClick={() => exportMut.mutate()}
          disabled={exportMut.isPending}
          className="text-sm font-semibold px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-[var(--border)] disabled:opacity-50"
        >
          {exportMut.isPending ? "Exportando…" : "📥 Exportar meus dados"}
        </button>
        <div className="px-3 py-2.5 rounded-xl bg-black/30 border border-[var(--border)]">
          <p className="text-sm font-semibold">Corrigir seus dados</p>
          <p className="text-xs text-[var(--dim)] mt-0.5">
            Para corrigir seu nome de exibição ou trocar seu avatar, vá em Minha Conta.
          </p>
        </div>
        <button type="button" onClick={onOpenAccount} className="text-xs font-semibold px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-[var(--border)]">
          👤 Abrir Minha Conta
        </button>
      </section>

      <section className="space-y-3">
        <h5 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Excluir minha conta</h5>
        {!confirmDelete ? (
          <>
            <p className="text-xs text-[var(--dim)] px-1">
              Excluir a conta é permanente e não pode ser desfeito. Você sai de todos os grupos e perde o acesso ao FinFo com esta conta.
            </p>
            <button
              type="button"
              onClick={() => {
                setDeleteError("");
                setConfirmDelete(true);
              }}
              className="text-sm font-semibold px-4 py-2 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/40 text-red-200"
            >
              🗑️ Excluir minha conta
            </button>
          </>
        ) : (
          <div className="px-3 py-3 rounded-xl bg-red-500/10 border border-red-500/40 space-y-2">
            <p className="text-sm font-bold text-red-200">Tem certeza? Esta ação não pode ser desfeita.</p>
            <p className="text-xs text-[var(--dim)]">O que acontece ao excluir:</p>
            <ul className="text-xs text-[var(--dim)] list-disc pl-5 space-y-1">
              <li>Apagados: sua conta, suas sessões, suas amizades, suas mensagens no privado, suas reações e suas linhas de membro nos grupos.</li>
              <li>Anonimizados: suas mensagens nos grupos passam a mostrar “Usuário excluído” — o conteúdo fica como histórico do grupo, sem identificar você.</li>
              <li>Os grupos que você criou continuam com os outros membros (ou vazios, se você era o único membro).</li>
              <li>Seu avatar, banner e status são da sua conta e são apagados junto com ela. O tema é uma preferência global nesta versão.</li>
            </ul>
            {deleteError && <p className="text-xs text-rose-300">{deleteError}</p>}
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => deleteMut.mutate()}
                disabled={deleteMut.isPending}
                className="text-sm font-semibold px-4 py-2 rounded-xl bg-red-500 hover:bg-red-600 text-white disabled:opacity-50"
              >
                {deleteMut.isPending ? "Excluindo…" : "Sim, excluir minha conta para sempre"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                disabled={deleteMut.isPending}
                className="text-sm font-semibold px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-[var(--border)] disabled:opacity-50"
              >
                Cancelar
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

function AccountPanel({
  account,
  token,
  onLogout,
  notify,
  onSaveName,
  savingName,
  avatarUrl,
  onSaveAvatar,
  savingAvatar,
  about,
  onSaveAbout,
  savingAbout,
  bannerUrl,
  onSaveBanner,
  savingBanner,
  nameStyle,
  onSaveNameStyle,
  savingNameStyle,
  statusText,
  onSaveStatusText,
  savingStatusText,
}: {
  account: AccountInfo;
  token: string;
  onLogout: () => void;
  notify: (msg: string) => void;
  onSaveName: (name: string) => void;
  savingName: boolean;
  /** Foto de avatar atual do perfil (data URL, link ou "default:<id>"). */
  avatarUrl: string | null;
  /** Salva só o avatar (setAvatar), sem mexer no nick. */
  onSaveAvatar: (avatarUrl: string) => void;
  savingAvatar: boolean;
  /** "Sobre mim" atual do perfil (null sem texto). */
  about: string | null;
  onSaveAbout: (about: string) => void;
  savingAbout: boolean;
  bannerUrl: string | null;
  onSaveBanner: (bannerUrl: string) => void;
  savingBanner: boolean;
  nameStyle: string | null;
  onSaveNameStyle: (nameStyle: string) => void;
  savingNameStyle: boolean;
  statusText: string | null;
  onSaveStatusText: (statusText: string) => void;
  savingStatusText: boolean;
}) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [error, setError] = useState("");
  const [newName, setNewName] = useState(account.displayName);
  const [nameError, setNameError] = useState("");
  const [aboutText, setAboutText] = useState(about ?? "");
  const [aboutError, setAboutError] = useState("");
  const [bannerDraft, setBannerDraft] = useState(bannerUrl ?? "");
  const [bannerError, setBannerError] = useState("");
  const [customStatus, setCustomStatus] = useState(statusText ?? "");

  const changeMut = useMutation({
    mutationFn: async () => api.changePassword({ token, currentPassword: current, newPassword: next }),
    onSuccess: () => {
      setCurrent("");
      setNext("");
      setError("");
      notify("🔐 Senha alterada com sucesso!");
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Algo deu errado. Tente de novo."),
  });

  const submitChange = (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (next.length < 6) {
      setError("A nova senha precisa de pelo menos 6 caracteres.");
      return;
    }
    changeMut.mutate();
  };

  const rows: [string, string][] = [
    ["Nome de exibição", account.displayName],
    ["Usuário", `@${account.username}`],
    ["E-mail", account.email ?? "—"],
    ["Forma de acesso", account.provider === "google" ? "Google (Gmail)" : "Usuário e senha"],
    ["Conta criada em", new Date(account.createdAt).toLocaleDateString("pt-BR")],
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        {(() => {
          // Prévia da conta (1.0.15): sem foto, o avatar padrão
          // determinístico — a inicial só aparece se nem o id existir.
          const previewSrc = resolveAvatarUrl(avatarUrl) ?? defaultAvatarUrlForUser(account.id);
          return previewSrc ? (
            <img src={previewSrc} alt="Sua foto de avatar" className="w-12 h-12 rounded-full object-cover border border-[var(--border)] shrink-0" />
          ) : (
            <span className="w-12 h-12 rounded-full bg-[var(--accent)] text-[var(--accent-ink)] flex items-center justify-center text-lg font-bold">
              {account.displayName.charAt(0).toUpperCase()}
            </span>
          );
        })()}
        <div className="min-w-0">
          <p className="font-bold truncate">{account.displayName}</p>
          <p className="text-xs text-[var(--dim)] truncate">@{account.username}</p>
        </div>
      </div>

      <AvatarPicker value={avatarUrl} onSave={onSaveAvatar} saving={savingAvatar} />

      <section className="space-y-2" aria-label="Banner do perfil">
        <p className="text-sm font-bold">🖼️ Trocar banner do perfil (grátis)</p>
        <p className="text-[11px] text-[var(--dim)]">Escolha um dos 85 banners animados abaixo ou envie sua imagem/GIF de até 10 MB. Aparece no seu perfil e atrás do seu nome na lista de membros.</p>
        <div className="relative h-20 rounded-xl overflow-hidden border border-[var(--border)]">
          {bannerDraft ? <ProfileBanner bannerId={bannerDraft} className="absolute inset-0 w-full h-full object-cover" /> : <div className="absolute inset-0" style={{ backgroundImage: "linear-gradient(90deg,#5865f2,#eb459e)" }} aria-hidden="true" />}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <label className="px-3 py-2 rounded-xl bg-white/5 border border-[var(--border)] text-xs font-semibold cursor-pointer hover:bg-white/10">
            📷 Enviar imagem/GIF
            <input type="file" accept="image/*" className="hidden" aria-label="Enviar imagem ou GIF de banner" onChange={(e) => {
              const f = e.target.files?.[0]; e.target.value = "";
              if (!f) return;
              if (!f.type.startsWith("image/")) { setBannerError("Escolha um arquivo de imagem."); return; }
              if (f.size > MAX_USER_PHOTO_BYTES) { setBannerError(userPhotoTooBigError(f, "uma imagem ou GIF")); return; }
              void (f.type === "image/gif" ? readFileAsDataURL(f) : downscalePhoto(f, 1024)).then((d) => { setBannerDraft(d); setBannerError(""); }).catch(() => setBannerError("Não consegui ler essa imagem."));
            }} />
          </label>
          <input value={bannerDraft.startsWith("data:") || bannerDraft.startsWith("/media/") || bannerDraft.startsWith("banner:") ? "" : bannerDraft} onChange={(e) => { setBannerDraft(e.target.value); setBannerError(""); }} placeholder="…ou cole um link https:// da imagem" aria-label="Link do banner" className={`${inputCls} flex-1 min-w-[180px]`} />
        </div>
        {bannerError && <p className="text-xs text-rose-300">{bannerError}</p>}
        <div className="flex gap-2">
          <button type="button" className={btnPrimary} disabled={savingBanner || bannerDraft === (bannerUrl ?? "")} onClick={() => onSaveBanner(bannerDraft.trim())}>{savingBanner ? "Salvando…" : "Salvar banner"}</button>
          {bannerUrl && <button type="button" className={btnGhost} disabled={savingBanner} onClick={() => { setBannerDraft(""); onSaveBanner(""); }}>Remover banner</button>}
        </div>
        <BannerPicker value={bannerUrl} saving={savingBanner} onPick={(v) => { setBannerDraft(v); onSaveBanner(v); }} />
      </section>

      <section className="space-y-2" aria-label="Nameglow">
        <NameGlowEditor displayName={account.displayName} value={nameStyle} saving={savingNameStyle} onSave={onSaveNameStyle} />
      </section>

      <form onSubmit={(e) => { e.preventDefault(); onSaveStatusText(customStatus.trim()); }} className="space-y-2 pt-1">
        <label htmlFor="account-custom-status" className="block text-xs font-semibold">Status personalizado</label>
        <div className="flex gap-2">
          <input id="account-custom-status" value={customStatus} onChange={(e) => setCustomStatus(e.target.value.slice(0, 110))} maxLength={110} placeholder="O que você está fazendo?" className={inputCls} />
          <button type="submit" className={btnPrimary} disabled={savingStatusText || customStatus.trim() === (statusText ?? "")}>{savingStatusText ? "Salvando…" : "Salvar"}</button>
        </div>
        <p className="text-[11px] text-[var(--dim)]">Aparece na lista de membros e no seu perfil. O estado (Online/Ausente/Não perturbe/Invisível) fica no painel do seu perfil, embaixo da barra de canais.</p>
      </form>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          const name = newName.trim();
          if (name.length < 1) {
            setNameError("Digite um nome de exibição.");
            return;
          }
          if (name.length > 30) {
            setNameError("O nome tem no máximo 30 caracteres.");
            return;
          }
          setNameError("");
          onSaveName(name);
        }}
        className="space-y-2 pt-1"
      >
        <label htmlFor="account-display-name" className="block text-xs font-semibold">
          Alterar nome de exibição
        </label>
        <div className="flex gap-2">
          <input
            id="account-display-name"
            {...FIELDS.updateDisplayName.displayName}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            type="text"
            className={inputCls}
          />
          <button type="submit" className={btnPrimary} disabled={savingName || newName.trim() === account.displayName}>
            {savingName ? "Salvando…" : "Salvar"}
          </button>
        </div>
        {nameError && <p className="text-xs text-rose-300">{nameError}</p>}
        <p className="text-[11px] text-[var(--dim)]">O nome novo aparece no chat, na lista de membros e na barra de voz para todo mundo, inclusive nas mensagens já enviadas.</p>
      </form>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          const text = aboutText.trim();
          if (text.length > 200) {
            setAboutError("O \"sobre mim\" tem no máximo 200 caracteres.");
            return;
          }
          setAboutError("");
          onSaveAbout(text);
        }}
        className="space-y-2 pt-1"
      >
        <label htmlFor="account-about" className="block text-xs font-semibold">
          Sobre mim
        </label>
        <textarea
          id="account-about"
          value={aboutText}
          onChange={(e) => setAboutText(e.target.value.slice(0, 200))}
          rows={3}
          maxLength={200}
          placeholder="Conte um pouco sobre você…"
          aria-label="Sobre mim"
          className={`${inputCls} resize-y`}
        />
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] text-[var(--dim)]">{aboutText.length}/200 caracteres — aparece no seu perfil.</p>
          <button type="submit" className={btnPrimary} disabled={savingAbout || aboutText.trim() === (about ?? "")}>
            {savingAbout ? "Salvando…" : "Salvar"}
          </button>
        </div>
        {aboutError && <p className="text-xs text-rose-300">{aboutError}</p>}
      </form>

      <dl className="space-y-1.5">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-black/30 border border-[var(--border)] text-xs">
            <dt className="text-[var(--dim)]">{label}</dt>
            <dd className="font-semibold truncate">{value}</dd>
          </div>
        ))}
        {/* ID estável da conta (1.0.13, item 5): camuflado, clicável
            para copiar — é o valor que o FINFO_ADMIN_USER_ID casa. */}
        <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-black/30 border border-[var(--border)] text-xs">
          <dt className="text-[var(--dim)]">ID da conta</dt>
          <dd className="min-w-0">
            <CopyId id={account.id} prefix="" />
          </dd>
        </div>
      </dl>

      {account.provider === "password" ? (
        <form onSubmit={submitChange} className="space-y-3 pt-1">
          <p className="text-xs font-semibold">Trocar senha</p>
          <div>
            <label htmlFor="pw-current" className="block text-xs text-[var(--dim)] mb-1">Senha atual</label>
            <input id="pw-current" {...FIELDS.changePassword.currentPassword} value={current} onChange={(e) => setCurrent(e.target.value)} type="password" className={inputCls} autoComplete="current-password" />
          </div>
          <div>
            <label htmlFor="pw-new" className="block text-xs text-[var(--dim)] mb-1">Nova senha</label>
            <input id="pw-new" {...FIELDS.changePassword.newPassword} value={next} onChange={(e) => setNext(e.target.value)} type="password" placeholder="Mínimo 6 caracteres" className={inputCls} autoComplete="new-password" />
          </div>
          {error && <p className="text-xs text-rose-300">{error}</p>}
          <button type="submit" className={`${btnPrimary} w-full`} disabled={changeMut.isPending}>
            {changeMut.isPending ? "Salvando…" : "Salvar nova senha"}
          </button>
        </form>
      ) : (
        <p className="text-xs text-[var(--dim)] px-3 py-2 rounded-lg bg-black/30 border border-[var(--border)]">
          Você entra com o Google: sua conta FinFo está vinculada ao e-mail {account.email ?? ""} e não usa senha aqui dentro.
        </p>
      )}

      <button
        type="button"
        onClick={onLogout}
        className="w-full bg-rose-500/10 text-rose-300 border border-rose-500/30 hover:bg-rose-500/20 rounded-xl px-4 py-2 text-sm font-semibold transition"
      >
        Sair da conta
      </button>
    </div>
  );
}