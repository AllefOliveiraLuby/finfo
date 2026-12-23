import { createContext, lazy, startTransition, Suspense, type ComponentType, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type MouseEvent as ReactMouseEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FIELDS } from "./fields";
import { LandingPage } from "./landing";
import { gatewayLive, useGateway } from "./gateway";
import type { Actions } from "../../server/src/actions";
import { api, type ApiRequest, type ApiResponse } from "./api";
import {
  CategoryContextMenu,
  FolderContextMenu,
  GroupContextMenu,
  RoomContextMenu,
  UserContextMenu,
  type GroupMenuInfo,
  type MenuActivity,
  type MenuGroupRef,
  type RoomMenuInfo,
} from "./context-menus";
import { fetchLiveKitHealth, type LiveKitHealth } from "./livekit-health";
import { type ScreenShareSession, type ScreenMeta, type ScreenShareQuality, type StreamFocus, type StreamFps, type StreamResolution } from "./livekit";
// Supressão de ruído RNNoise (estilo Krisp): cadeia WASM/AudioWorklet do
// microfone local. Desenho em docs/supressao-ruido-krisp-rnnoise.md.
import { createSignalOutbox, listenSignals, listenVoiceActivity, voiceActivityLive, type VoicePresence } from "./voice-signal";
import { createRnnoiseChain, preloadRnnoise, type NoiseCpuStats, type NoiseMode, type RnnoiseChain } from "./audio/noise-chain";
// Ponte do app de desktop (Electron): detecção, fontes de captura de tela
// e áudio nativo. No web, window.finfo não existe e tudo degrada sem
// mudar o comportamento do navegador.
import { checkForUpdates, downloadUpdate, getAppVersion, getAutoStart, getMinimizeToTray, isDesktopApp, isScreenSourceId, keepaliveStart, keepaliveStop, keepaliveUpdate, listCaptureSources, onKeepaliveLost, onUpdateEvent, openGoogleAuth, quitAndInstall, setAutoStart, setCaptureSource, setMinimizeToTray, type CaptureSource, type UpdateEvent } from "./desktop";
// Sons de voz (Task 9): o som de entrada é o arquivo divine-drop.mp3
// (som estilo Divine do PoE, do vídeo indicado pelo usuário); o de saída é
// o arquivo chaos-saida.wav (estilo Chaos). Viram assets do build.
// Desde a escolha de sons, o usuário pode trocar entrada/saída entre
// Divine, Chaos, Sino, Pop e Nenhum — ver VOICE_CUE_SOUNDS abaixo
// (sino.wav e pop.wav são sintetizados no mesmo padrão do chaos-saida.wav).
import divineDropUrl from "./sounds/divine-drop.mp3";
import chaosSaidaUrl from "./sounds/chaos-saida.wav";
import sinoUrl from "./sounds/sino.wav";
import popUrl from "./sounds/pop.wav";
import { DEFAULT_AVATARS, defaultAvatarUrlForUser, resolveAvatarUrl } from "./avatars";
// Cor do nome pelo cargo (name-themes) e banner de perfil grátis.
import { MemberName, highestRoleColor, nameInk, nameStyleCss, parseNameStyle, roleColorHex } from "./name-themes";
import { ProfileBanner } from "./profile-banner";
import { startKbpsFor, withVideoStartBitrate } from "./sdp";
import { SpeakingStore, WhileSpeaking } from "./speaking";
import {
  IconActivity, IconApps, IconBell, IconBellOff, IconCalendar, IconChat, IconCheck, IconChevronDown, IconChevronRight, IconClose, IconCode,
  IconCompass, IconCopy, IconDots, IconDownload, IconExpand, IconEye, IconFocus, IconFolder, IconForward, IconFriends, IconGear, IconGif,
  IconGift, IconGrid, IconHangup, IconHash, IconHeadphones, IconHeadphonesOff, IconHelp, IconHome, IconInbox, IconLock, IconMic, IconMicOff, IconNoise,
  IconNoiseOff, IconPencil, IconPin, IconPlus, IconPlusCircle, IconPopout, IconReply, IconScreen, IconScreenStop, IconSearch, IconSend, IconShield,
  IconSmile, IconSpeaker, IconSpeakerOff, IconStage, IconSticker, IconSwap, IconTag, IconThread, IconTrash, IconUserPlus, IconVideo, IconVideoOff,
} from "./icons";
import { CallGrid, StreamVideo } from "./call-view";
import { DraftStore, Frozen, WithDraft } from "./draft";

// Tela que só entra na memória quando é aberta (ver settings-screens.tsx).
type Screens = typeof import("./settings-screens");
let screens: Screens | null = null;
const loadScreens = () => import("./settings-screens").then((m) => (screens = m));
function onDemand<K extends keyof Screens>(name: K): Screens[K] {
  const Later = lazy(() =>
    loadScreens().then(
      (m) => ({ default: m[name] as ComponentType<object> }),
      () => ({ default: StaleAppNotice as ComponentType<object> }),
    ),
  );
  return ((props: object) => {
    // Com o arquivo já na memória a tela abre direto: passar pelo lazy de
    // novo deixava cada aba em branco por uns 300 ms.
    const [Screen] = useState(() => (screens?.[name] as ComponentType<object> | undefined) ?? Later);
    return (
      <Suspense fallback={null}>
        <Screen {...props} />
      </Suspense>
    );
  }) as Screens[K];
}
/** O arquivo da tela não existe mais no servidor: saiu versão nova. */
function StaleAppNotice() {
  return (
    <div role="alert" className="fixed z-50 left-1/2 -translate-x-1/2 bottom-6 px-4 py-3 rounded-lg bg-[var(--surface-3)] text-sm flex items-center gap-3 shadow-xl">
      O FinFo foi atualizado. Recarregue para abrir esta tela.
      <button type="button" className={btnPrimary} onClick={() => window.location.reload()}>Recarregar</button>
    </div>
  );
}
const SystemSettings = onDemand("SystemSettings");
const DeveloperPortal = onDemand("DeveloperPortal");
const ChannelSettingsModal = onDemand("ChannelSettingsModal");
const RoomForm = onDemand("RoomForm");
const CaptureSourceModal = onDemand("CaptureSourceModal");
const AppsDirectoryModal = onDemand("AppsDirectoryModal");
const ServerHubModal = onDemand("ServerHubModal");
const ServerNotificationModal = onDemand("ServerNotificationModal");
const StagePanel = onDemand("StagePanel");
const OnboardingAnswersForm = onDemand("OnboardingAnswersForm");
const ScreenPopout = onDemand("ScreenPopout");
const AuditLogTab = onDemand("AuditLogTab");
const BansTab = onDemand("BansTab");
const AutomodTab = onDemand("AutomodTab");
const SecurityTab = onDemand("SecurityTab");
const CommandOverridesTab = onDemand("CommandOverridesTab");
const ServerTagTab = onDemand("ServerTagTab");
const EngagementTab = onDemand("EngagementTab");
const BoostPerksTab = onDemand("BoostPerksTab");
const EmojiTab = onDemand("EmojiTab");
const AccessTab = onDemand("AccessTab");
const OnboardingTab = onDemand("OnboardingTab");
const IntegrationsTab = onDemand("IntegrationsTab");
const CommunityTab = onDemand("CommunityTab");
const TemplateTab = onDemand("TemplateTab");
const AnalyticsTab = onDemand("AnalyticsTab");
const RoleManager = onDemand("RoleManager");
const MembersAdminTab = onDemand("MembersAdminTab");
const GroupInvitesSection = onDemand("GroupInvitesSection");

// Sons de entrada/saída da voz que o usuário pode escolher em
// Configurações do sistema → Voz e Vídeo. "none" = sem som.
export const VOICE_CUE_SOUNDS: { id: string; label: string; url: string | null }[] = [
  { id: "divine", label: "Divine (PoE)", url: divineDropUrl },
  { id: "chaos", label: "Chaos (PoE)", url: chaosSaidaUrl },
  { id: "sino", label: "Sino", url: sinoUrl },
  { id: "pop", label: "Pop", url: popUrl },
  { id: "none", label: "Nenhum", url: null },
];

// O SDK do LiveKit (Go Live) pesa ~1 MB e só faz sentido para quem entra na
// voz ou transmite tela: ele é carregado sob demanda, e o bundle inicial do
// FinFo continua leve. O import() vira um chunk separado no build.
let lkModulePromise: Promise<typeof import("./livekit")> | null = null;
/** true só com a permissão do microfone já dada (sem perguntar nada). */
async function micPermissionGranted(): Promise<boolean> {
  try {
    return (await navigator.permissions.query({ name: "microphone" as PermissionName })).state === "granted";
  } catch {
    return false;
  }
}

export function loadLiveKit() {
  if (!lkModulePromise) {
    lkModulePromise = import("./livekit");
    lkModulePromise.catch(() => (lkModulePromise = null));
  }
  return lkModulePromise;
}


// Quem está no fim da conversa continua no fim quando a janela encolhe, o
// campo de texto cresce ou uma imagem termina de carregar.
function useStickToEnd(nearEnd: RefObject<boolean>) {
  const size = useRef(0);
  const ref = useCallback(
    (el: HTMLDivElement | null) => {
      if (!el) return;
      const observer = new ResizeObserver(() => {
        if (nearEnd.current) el.scrollTop = el.scrollHeight;
      });
      observer.observe(el);
      if (el.firstElementChild) observer.observe(el.firstElementChild);
      return () => observer.disconnect();
    },
    [nearEnd],
  );
  /** Anota se a rolagem está no fim. Rolagem causada por mudança de tamanho
   * não conta como a pessoa saindo do fim. */
  const track = useCallback(
    (el: HTMLElement) => {
      const near = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
      const resized = size.current !== el.clientHeight;
      size.current = el.clientHeight;
      if (near || !resized) nearEnd.current = near;
    },
    [nearEnd],
  );
  return [ref, track] as const;
}

export type State = ApiResponse<typeof api, "getState">;
export type Group = State["groups"][number];

/** Cargos ainda não salvos, que só quem está editando vê (roles.tsx). */
export interface RolePreview {
  groupId: string;
  roles: Group["roles"];
  /** membro -> cargos */
  roleIds: Record<string, string[]>;
}
function withRolePreview(groups: Group[], p: RolePreview | null): Group[] {
  if (!p) return groups;
  return groups.map((g) =>
    g.id !== p.groupId
      ? g
      : {
          ...g,
          // As permissões continuam as salvas: a prévia é só de aparência.
          roles: p.roles.map((r) => ({ ...r, permissions: g.roles.find((x) => x.id === r.id)?.permissions ?? {} })),
          members: g.members.map((m) => {
            const roleIds = p.roleIds[m.id] ?? m.roleIds;
            return { ...m, roleIds, highestRoleColor: p.roles.find((r) => roleIds.includes(r.id))?.color ?? null };
          }),
        },
  );
}
type Member = Group["members"][number];
// `deafened` não vem do servidor: chega direto do outro peer (ver
// PeerLiveState) e só existe quando os dois lados estão conectados.
type Participant = ApiResponse<typeof api, "voiceParticipants">["participants"][number] & { deafened?: boolean };
export type AccountInfo = NonNullable<ApiResponse<typeof api, "getSession">["account"]>;

export const SESSION_KEY = "tracfe_session_token";


// Convite por LINK: o código chega no caminho (/invite/FNF-...) ou na
// query (?invite=FNF-...) e sobrevive em localStorage até ser aceito ou
// descartado — o redirect do Google volta para /?token=... sem o código.
const PENDING_INVITE_KEY = "finfo_pending_invite";

function readPendingInviteFromUrl(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get("invite")?.trim() ?? "";
    const fromPath = /^\/invite\/([A-Za-z0-9-]+)\/?$/.exec(window.location.pathname)?.[1] ?? "";
    const code = (fromQuery || fromPath).trim().toUpperCase();
    return code || null;
  } catch {
    return null;
  }
}

function readStoredPendingInvite(): string | null {
  try {
    return localStorage.getItem(PENDING_INVITE_KEY)?.trim().toUpperCase() || null;
  } catch {
    return null;
  }
}

// Convite personalizado (1.0.16 — Pacote 10, P1-14): um grupo casa com
// o código pendente pelo convite primário OU pelo vanity ("FNF-nego" ou
// "nego" — o servidor resolve os dois, aqui só o atalho da tela).
function groupMatchesInviteCode(g: { inviteCode: string; vanityCode?: string | null }, code: string): boolean {
  const normalized = code.trim().toUpperCase();
  if (!normalized) return false;
  if (g.inviteCode.toUpperCase() === normalized) return true;
  const vanity = (g.vanityCode ?? "").trim();
  if (!vanity) return false;
  return `FNF-${vanity}`.toUpperCase() === normalized || vanity.toUpperCase() === normalized;
}

// Texto da mensagem (estilo Discord): links + @menções. Sem códigos de
// power/smilie xat — emoji é Unicode, inserido pelo seletor.
function MessageText({ text, memberNames, selfBaseName }: { text: string; memberNames?: string[]; selfBaseName?: string }) {
  return <>{renderPlainChat(text, memberNames, selfBaseName)}</>;
}

const EMOJI_PICKER = ["😀","😂","🥰","😎","🤔","😴","😭","😡","👍","👎","👏","🙏","🔥","❤️","💯","🎉","🎮","🎵","⚽","🍕","☕","🌙","⭐","✨","💎","👑","🚀","🐱","🐶","🌸"];

export function AvatarBadge({ avatarUrl, userId, big, round: roundProp, chat, status }: { avatarUrl?: string | null; userId?: string | null; big?: boolean; round?: boolean; chat?: boolean; status?: string | null }) {
  const size = big ? "w-14 h-14 text-3xl" : chat ? "w-10 h-10 text-xl" : "w-8 h-8 text-base";
  const round = roundProp || chat;
  const src = resolveAvatarUrl(avatarUrl) ?? (userId ? defaultAvatarUrlForUser(userId) : null);
  const rounding = round ? "rounded-full" : "rounded-xl";
  const imgRounding = round ? "rounded-full" : "rounded-[10px]";
  return (
    <span className={`relative inline-flex items-center justify-center ${size} ${rounding} bg-[var(--surface-2)] shrink-0`}>
      {src ? <img src={src} alt="" className={`w-full h-full object-cover ${imgRounding}`} /> : <span className="leading-none">👤</span>}
      {status ? <StatusDot status={status} className="absolute -bottom-0.5 -right-0.5" /> : null}
    </span>
  );
}

/** Ponto de presença estilo Discord: online verde, ausente amarelo,
    não perturbe vermelho, invisível/offline cinza. */
function StatusDot({ status, className, size }: { status: string; className?: string; size?: number }) {
  const color =
    status === "online" ? "#23a55a" : status === "idle" ? "#f0b232" : status === "dnd" ? "#f23f43" : "#80848e";
  const label =
    status === "online" ? "Online" : status === "idle" ? "Ausente" : status === "dnd" ? "Não perturbe" : status === "invisible" ? "Invisível" : "Offline";
  return (
    <span
      className={`inline-block rounded-full border-[3px] border-[var(--surface-2)] shrink-0 ${className ?? ""}`}
      style={{ backgroundColor: color, width: size ?? 14, height: size ?? 14 }}
      title={label}
      aria-label={label}
    />
  );
}

// Cronômetro verde ao vivo da chamada (1.0.16 — Pacote 5): conta a
// partir do início REAL da sessão de voz (startedAt do servidor). Sem
// startedAt não renderiza nada — nunca inventa tempo.
function VoiceCallTimer({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  const s = Math.max(0, Math.floor((now - startedAt) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const label = h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  return (
    <span className="text-[11px] font-semibold text-[var(--ok)] tabular-nums shrink-0" title="Tempo da chamada">
      {label}
    </span>
  );
}

function voiceAvatarSrc(avatarUrl: string | null | undefined, userId: string | null | undefined): string | null {
  return resolveAvatarUrl(avatarUrl) ?? (userId ? defaultAvatarUrlForUser(userId) : null);
}

// Fotos do usuário (1.1.2): avatar, banner de perfil e ícone de grupo
// aceitam arquivo de até 10 MB — o mesmo limite que o servidor impõe
// (MAX_USER_PHOTO_BYTES em server/src/actions.ts). Foto parada é
// reduzida no cliente antes de enviar; GIF animado vai inteiro, sem
// passar pelo canvas, para não perder a animação.
export const MAX_USER_PHOTO_BYTES = 10 * 1024 * 1024;

export function userPhotoTooBigError(file: File, what: string): string {
  const mb = (file.size / (1024 * 1024)).toFixed(1).replace(".", ",");
  return `Imagem muito grande (${mb} MB): use ${what} de até 10 MB.`;
}

export function readFileAsDataURL(file: File | Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(typeof r.result === "string" ? r.result : "");
    r.onerror = () => reject(new Error("read"));
    r.readAsDataURL(file);
  });
}

// Foto parada: reduz para no máximo `maxDim` px no maior lado (JPEG
// 0,85; PNG mantém a transparência) para não pesar no banco — avatar e
// ícone de grupo usam 512, banner usa 1024. Arquivo pequeno e já dentro
// do tamanho vai como está; arquivo pesado (>1 MB) é recomprimido mesmo
// sem reduzir as dimensões. Se a recompressão sair maior que o
// original, fica o original. GIF NÃO passa por aqui — é lido direto
// para continuar animado. Se algo falhar, volta a data URL original
// (que o servidor aceita até 10 MB), nunca rejeita por causa da redução.
export async function downscalePhoto(file: File, maxDim = 512): Promise<string> {
  const src = await readFileAsDataURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error("img"));
      im.src = src;
    });
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    if (scale >= 1 && file.size <= 1024 * 1024) return src;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return src;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const outType = file.type === "image/png" ? "image/png" : "image/jpeg";
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, outType, 0.85));
    if (!blob) return src;
    const out = await readFileAsDataURL(blob);
    return out.length < src.length ? out : src;
  } catch {
    return src;
  }
}

function StyledName({ name, color, fallbackClass, className, nameStyle }: { name: string; color?: string | null; fallbackClass?: string; className?: string; nameStyle?: string | null }) {
  const hex = roleColorHex(color);
  const glow = parseNameStyle(nameStyle);
  return (
    <span className={`${hex || glow ? "" : (fallbackClass ?? "")} ${className ?? ""}`} style={{ ...(hex ? { color: nameInk(hex) } : {}), ...nameStyleCss(glow) }}>
      {name}
    </span>
  );
}

/** Status personalizado (texto livre, estilo Discord). Legado xat
    "TEXTO#GLOW#COR#fx:..." mostra só o texto antes do #. */
function StyledStatus({ raw, className }: { raw: string | null | undefined; className?: string }) {
  const text = (raw ?? "").split("#")[0]?.trim() ?? "";
  if (!text) return null;
  return <span className={className}>{text}</span>;
}

// Hora da mensagem no horário do computador de quem está vendo (Task 4):
// o servidor manda createdAt em ISO (UTC); o cliente formata no fuso
// local. O `time` do servidor só vale como fallback se createdAt faltar.
export function formatMessageTime(createdAt: string | undefined | null, fallback: string): string {
  if (createdAt) {
    const d = new Date(createdAt);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    }
  }
  return fallback;
}

// Chat estilo Discord: separador de dia, agrupamento, menções e links.
function dayLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const same = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (same(d, today)) return "Hoje";
  if (same(d, yesterday)) return "Ontem";
  return d.toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" });
}

function sameDayIso(a: string, b: string): boolean {
  const da = new Date(a);
  const db = new Date(b);
  return da.getFullYear() === db.getFullYear() && da.getMonth() === db.getMonth() && da.getDate() === db.getDate();
}

// Nome base do membro, sem o sufixo de cargo ("Você (Fundador)" -> "Você").
export function baseMemberName(name: string): string {
  const idx = name.indexOf(" (");
  return (idx >= 0 ? name.slice(0, idx) : name).trim();
}

// Nome exibido de um membro (1.0.6): apelido de amigo (só meu) tem
// prioridade; o name já vem com o apelido por servidor aplicado pelo
// servidor. O sufixo de cargo ("(Fundador)") nunca aparece (1.0.14):
// linhas legadas ainda o trazem no banco, e o selo de fundador vive
// no cartão de perfil. Mensagens mantêm o nome gravado no envio (não
// passam daqui).
function displayNameOf(m: { friendNickname?: string | null; name: string }): string {
  return m.friendNickname ?? baseMemberName(m.name);
}

// Data/hora curta de um evento (startsAt em ms).
function formatEventTime(startsAt: number): string {
  try {
    return new Date(startsAt).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

// Payload JSON das notificações (listNotifications): campos opcionais,
// conforme o tipo da notificação.
type NotificationPayload = { callId?: string; fromUserId?: string; fromName?: string; groupId?: string; roomId?: string };
function parseNotificationPayload(raw: string): NotificationPayload {
  try {
    const v = JSON.parse(raw) as unknown;
    return v && typeof v === "object" ? (v as NotificationPayload) : {};
  } catch {
    return {};
  }
}

function extractFirstLink(text: string): string | null {
  const m = text.match(/\bhttps?:\/\/[^\s<>"')]+/);
  return m ? m[0] : null;
}

// Divide texto simples em trechos: links clicáveis + @menções destacadas.
// A menção casa com o nome base mais longo ("@Usuário Novo" antes de "@Usuário").
function renderPlainChat(text: string, memberNames: string[] | undefined, selfBaseName: string | undefined): ReactNode {
  const urlParts = text.split(/(\bhttps?:\/\/[^\s<>"')]+)/g);
  const names = [...(memberNames ?? [])].sort((a, b) => b.length - a.length);
  return (
    <>
      {urlParts.map((part, i) => {
        if (/^https?:\/\//.test(part)) {
          return (
            <a key={i} href={part} target="_blank" rel="noreferrer" className="text-[var(--link)] underline break-all">
              {part}
            </a>
          );
        }
        if (!names.length || !part.includes("@")) return <span key={i}>{part}</span>;
        const segs: ReactNode[] = [];
        let rest = part;
        let k = 0;
        while (rest.length > 0) {
          const at = rest.indexOf("@");
          if (at < 0) {
            segs.push(<span key={k++}>{rest}</span>);
            break;
          }
          if (at > 0) segs.push(<span key={k++}>{rest.slice(0, at)}</span>);
          const after = rest.slice(at + 1);
          const hit = names.find((n) => after.toLowerCase().startsWith(n.toLowerCase()));
          if (!hit) {
            segs.push(<span key={k++}>@</span>);
            rest = after;
            continue;
          }
          const isSelf = selfBaseName !== undefined && hit.toLowerCase() === selfBaseName.toLowerCase();
          segs.push(
            <span key={k++} className={isSelf ? "bg-[var(--accent)]/30 text-[var(--accent-soft)] rounded px-0.5 font-semibold" : "bg-white/10 text-zinc-100 rounded px-0.5 font-semibold"}>
              @{hit}
            </span>,
          );
          rest = after.slice(hit.length);
        }
        return <span key={i}>{segs}</span>;
      })}
    </>
  );
}

const REACTION_EMOJIS = ["❤️", "😂", "🔥", "👍", "😮", "😢"] as const;

// Pré-visualizar link: busca título/descrição/imagem no servidor (com
// cache por URL); quando não dá para ler a página, o cartão mostra só
// domínio + URL.
const MESSAGES_PAGE = 60;
const MESSAGES_MAX = 2000;
type ChatMessage = ApiResponse<typeof api, "listMessages">["messages"][number];
const NO_MESSAGES: ChatMessage[] = [];
type OutgoingMessage = { tempId: number; groupId: string; roomId: string; text: string; image: string | null; reply: ChatMessage["reply"]; slowmodeSeconds: number };
type PvMessage = ApiResponse<typeof api, "listPv">["messages"][number];
type OutgoingPv = { tempId: number; peerKey: string; peerId: string; text: string; image: string | null; reply: PvMessage["reply"] };
type LinkPreview = { domain: string; title: string | null; description: string | null; image: string | null };
const linkPreviewPending = new Map<string, Promise<LinkPreview | null>>();
const linkPreviewCache = new Map<string, LinkPreview | null>();
function LinkPreviewCard({ url }: { url: string | null }) {
  const [preview, setPreview] = useState<{ domain: string; title: string | null; description: string | null; image: string | null } | null>(() => linkPreviewCache.get(url ?? "") ?? null);
  useEffect(() => {
    if (!url) return;
    if (linkPreviewCache.has(url)) {
      setPreview(linkPreviewCache.get(url) ?? null);
      return;
    }
    let alive = true;
    // O mesmo link em várias mensagens faz um pedido só.
    const pending =
      linkPreviewPending.get(url) ??
      api
        .linkPreview({ url })
        .catch(() => null)
        .then((res) => {
          linkPreviewCache.set(url, res);
          linkPreviewPending.delete(url);
          return res;
        });
    linkPreviewPending.set(url, pending);
    void pending.then((res) => {
      if (alive) setPreview(res);
    });
    return () => {
      alive = false;
    };
  }, [url]);
  if (!url) return null;
  let domain = "";
  try {
    domain = new URL(url).hostname;
  } catch {
    domain = url;
  }
  return (
    <a href={url} target="_blank" rel="noreferrer" className="mt-1.5 flex items-stretch gap-2.5 rounded-lg border border-[var(--border)] bg-black/30 overflow-hidden max-w-md hover:border-[var(--border-strong)]">
      {preview?.image && <img src={preview.image} alt="" className="w-24 object-cover shrink-0" />}
      <span className="min-w-0 py-2 pr-2.5">
        <span className="block text-xs font-semibold text-zinc-200 truncate">{preview?.title ?? domain}</span>
        {preview?.description && <span className="block text-[11px] text-zinc-400 leading-snug line-clamp-2">{preview.description}</span>}
        <span className="block text-[11px] text-[var(--muted)] truncate">{preview?.title ? domain : url}</span>
      </span>
    </a>
  );
}

// Prints no chat: reduz a imagem no navegador antes de enviar (máx. 1280px
// no maior lado, JPEG 0.82, teto de ~2 MB em base64). GIF animado não passa
// pelo canvas — reduzir mataria a animação — então vai como está se já
// couber no limite; se for grande demais, recusa em vez de quebrar o GIF.
const CHAT_IMAGE_MAX_DATA_URL = 2_800_000;
async function processChatImage(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Só dá para enviar imagens (PNG, JPEG, GIF ou WebP).");
  }
  if (file.size > 8 * 1024 * 1024) {
    throw new Error("Essa imagem é grande demais (máx. 8 MB antes de reduzir).");
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Não consegui ler essa imagem."));
    reader.readAsDataURL(file);
  });
  if (file.type === "image/gif") {
    if (dataUrl.length > CHAT_IMAGE_MAX_DATA_URL) {
      throw new Error("Esse GIF é grande demais (máx. 2 MB).");
    }
    return dataUrl;
  }
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Não consegui abrir essa imagem."));
    el.src = dataUrl;
  });
  const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Não consegui processar essa imagem.");
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const out = canvas.toDataURL("image/jpeg", 0.82);
  if (out.length > CHAT_IMAGE_MAX_DATA_URL) {
    throw new Error("Essa imagem continua grande demais mesmo reduzida (máx. 2 MB).");
  }
  return out;
}

function myPeerId(): string {
  const key = "tracfe_peer_id";
  let id = sessionStorage.getItem(key);
  if (!id) {
    id = `peer-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
    sessionStorage.setItem(key, id);
  }
  return id;
}

// ---------------------------------------------------------------------------
// Real voice: WebRTC mesh + server presence/signaling
// ---------------------------------------------------------------------------
// Screen share quality ladder: adaptive, lightweight, low-latency.
// Capture starts light (720p30) and steps up/down from real connection stats
// (RTT, packet loss, available bandwidth, encoder quality limitation).
// ---------------------------------------------------------------------------
const SHARE_TIERS = [
  { label: "1080p60", width: 1920, height: 1080, fps: 60, bitrate: 7_000_000 },
  { label: "1080p30", width: 1920, height: 1080, fps: 30, bitrate: 4_000_000 },
  { label: "1080p15", width: 1920, height: 1080, fps: 15, bitrate: 2_500_000 },
  { label: "720p60", width: 1280, height: 720, fps: 60, bitrate: 3_500_000 },
  { label: "720p30", width: 1280, height: 720, fps: 30, bitrate: 2_000_000 },
  { label: "720p15", width: 1280, height: 720, fps: 15, bitrate: 1_200_000 },
  { label: "480p30", width: 854, height: 480, fps: 30, bitrate: 900_000 },
  { label: "480p15", width: 854, height: 480, fps: 15, bitrate: 500_000 },
  { label: "360p10", width: 640, height: 360, fps: 10, bitrate: 250_000 },
] as const;
const SHARE_START_TIER = 4; // 720p30: leve por padrão

// Go Live (1.0.20): qualidade escolhida no seletor. Decisão do Allef
// (2026-12-11 10:38, atualizada): TUDO LIBERADO para todos por enquanto
// — sem plano pago: todas as resoluções (480p, 720p, 1080p, 1440p,
// Fonte) e todos os fps (15, 30, 60) para qualquer usuário. Teto de 50
// espectadores por transmissão (decisão do Allef 2026-12-11 10:39,
// corrigindo o "sem limite" de 10:38 — client-side, ver MAX_STREAM_VIEWERS).
export type StreamQuality = ScreenShareQuality;
const DEFAULT_STREAM_QUALITY: StreamQuality = { resolution: "720p", fps: 30 };
export const STREAM_RESOLUTIONS: { id: StreamResolution; label: string }[] = [
  { id: "480p", label: "480p" },
  { id: "720p", label: "720p" },
  { id: "1080p", label: "1080p" },
  { id: "1440p", label: "1440p" },
  { id: "source", label: "Fonte" },
];
export const STREAM_FPS_OPTIONS: StreamFps[] = [15, 30, 60];
// Teto de captura/bitrate por qualidade (espelha STREAM_QUALITY_PRESETS
// do livekit.ts; aqui também serve o caminho P2P).
// Áudio da transmissão (Go Live, igual ao Discord): SÓ a fonte
// compartilhada. `restrictOwnAudio` (Chrome 141+/Electron 44, Windows e
// macOS) exclui da captura loopback todo o áudio produzido por ESTA
// página/app — é isso que impede a voz do canal (o microfone de quem
// assiste, tocando no fone/caixa de quem transmite) de voltar para
// dentro da stream como eco. Sem ele, o loopback do sistema captura a
// mixagem inteira, incluindo a voz do FinFo. Sem processamento de voz
// (AGC/supressão/eco abafam música e efeitos), em estéreo.
const SCREEN_AUDIO_CONSTRAINTS = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
  channelCount: 2,
  restrictOwnAudio: true,
} as MediaTrackConstraints;

// Teto de captura por qualidade no caminho P2P (o bitrate vem da escada).
const STREAM_QUALITY_CAPS: Record<StreamResolution, { width: number; height: number }> = {
  "480p": { width: 854, height: 480 },
  "720p": { width: 1280, height: 720 },
  "1080p": { width: 1920, height: 1080 },
  "1440p": { width: 2560, height: 1440 },
  source: { width: 3840, height: 2160 },
};
// Última qualidade escolhida, lembrada entre sessões.
export function readStoredStreamQuality(): StreamQuality {
  try {
    const v = JSON.parse(localStorage.getItem("finfo_stream_quality") ?? "null") as Partial<StreamQuality> | null;
    const resolution = STREAM_RESOLUTIONS.find((r) => r.id === v?.resolution)?.id;
    const fps = STREAM_FPS_OPTIONS.find((f) => f === v?.fps);
    if (resolution && fps) return { resolution, fps, focus: v?.focus === "detail" ? "detail" : "motion" };
  } catch {
    /* valor antigo ou corrompido */
  }
  return DEFAULT_STREAM_QUALITY;
}
function streamQualityLabel(q: StreamQuality): string {
  return `${q.resolution === "source" ? "Fonte" : q.resolution} · ${q.fps} fps`;
}

// Layout da tela de voz (1.0.20): rótulo da fonte na linha ao vivo do
// topo ("{nome} está ao vivo · Janela do aplicativo · 720p/30fps · com
// áudio"). Sem detecção de jogo (fora da primeira leva), a janela não
// tem nome de jogo — o rótulo é o tipo da fonte, como no Discord.
function liveSourceLabel(kind: "window" | "screen" | null | undefined): string {
  return kind === "screen" ? "Tela inteira" : "Janela do aplicativo";
}

// "720p/30" para o selo do tile da transmissão (o Discord mostra
// "720p/30" no tile e "720p/30fps" na linha do topo).
function liveQualityShort(resolution: StreamResolution, fps: number): string {
  return `${resolution === "source" ? "Fonte" : resolution.toUpperCase()} ${fps} FPS`;
}

// Cor de fundo do bloco de quem está sem câmera: fixa por pessoa.
function callTileColor(id: string): string {
  let h = 0;
  for (const c of id) h = (Math.imul(h ^ c.charCodeAt(0), 16777619) + 2654435761) >>> 0;
  return `hsl(${h % 360} 28% 34%)`;
}

// Go Live — menu da engrenagem da transmissão (qualidade no meio da
// live, Alterar janela e Encerrar) renderizado em PORTAL no
// document.body. Antes ele era filho do .pip-box (w-[320px] com
// overflow-hidden) e do .stage-box (overflow-hidden): o menu w-72,
// alinhado à direita da engrenagem, transbordava ~115 px para a
// esquerda e ~50 px para baixo e era CORTADO — o título lia
// "ANSMISSÃO", "1080p" virava "080p" e o "Encerrar transmissão" nem
// aparecia (bug 2026-12-11, prova em golive-implementado-pip.png). Em
// portal, com posição fixa medida no botão-âncora, o menu nunca é
// cortado pela caixa do PiP/palco: abre para baixo quando cabe e para
// cima quando não cabe, sempre contido na janela.
function ShareGearMenuPortal(props: {
  anchorRef: RefObject<HTMLButtonElement | null>;
  quality: StreamQuality;
  onChangeQuality: (q: StreamQuality) => void;
  onSwitchSource: () => void;
  onEnd: () => void;
  onClose: () => void;
}) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(props.onClose);
  onCloseRef.current = props.onClose;
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  // Mede o botão-âncora e o próprio menu para posicionar (e inverter
  // para cima quando não cabe embaixo). Roda no layout effect, antes
  // da pintura, para não piscar.
  useLayoutEffect(() => {
    const place = () => {
      const anchor = props.anchorRef.current;
      const menu = menuRef.current;
      if (!anchor || !menu) return;
      const r = anchor.getBoundingClientRect();
      const w = 288; // w-72
      const h = menu.offsetHeight;
      const left = Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8));
      const below = r.bottom + 4;
      const top = below + h <= window.innerHeight - 8 ? below : Math.max(8, r.top - 4 - h);
      setPos({ top, left });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fechar clicando fora (exceto no botão-âncora, que alterna o menu)
  // ou com Escape.
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const t = e.target as Node | null;
      if (!t) return;
      if (menuRef.current?.contains(t)) return;
      if (props.anchorRef.current?.contains(t)) return;
      onCloseRef.current();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const q = props.quality;
  return createPortal(
    <div
      ref={menuRef}
      data-share-gear-menu
      className="fixed z-[100] w-72 rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl p-3 text-left"
      style={pos ? { top: pos.top, left: pos.left } : { visibility: "hidden", top: 0, left: 0 }}
      onClick={(e) => e.stopPropagation()}
    >
      <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--dim)] mb-1.5">Qualidade da transmissão</p>
      <div className="flex flex-wrap gap-1" role="group" aria-label="Resolução">
        {STREAM_RESOLUTIONS.map((r) => (
          <button
            key={r.id}
            type="button"
            onClick={() => props.onChangeQuality({ ...q, resolution: r.id })}
            aria-pressed={q.resolution === r.id}
            className={`px-2 py-1 rounded-lg border text-[11px] font-bold ${q.resolution === r.id ? "border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--accent-soft)]" : "border-[var(--border)] bg-black/30 hover:border-white/30"}`}
          >
            {r.label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-1 mt-1" role="group" aria-label="Quadros por segundo">
        {STREAM_FPS_OPTIONS.map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => props.onChangeQuality({ ...q, fps: f })}
            aria-pressed={q.fps === f}
            className={`px-2 py-1 rounded-lg border text-[11px] font-bold ${q.fps === f ? "border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--accent-soft)]" : "border-[var(--border)] bg-black/30 hover:border-white/30"}`}
          >
            {f} fps
          </button>
        ))}
      </div>
      <div className="flex gap-1 mt-1" role="group" aria-label="Prioridade da imagem">
        {STREAM_FOCUS_OPTIONS.map((o) => {
          const on = (q.focus ?? "motion") === o.id;
          return (
            <button
              key={o.id}
              type="button"
              title={o.hint}
              onClick={() => props.onChangeQuality({ ...q, focus: o.id })}
              aria-pressed={on}
              className={`flex-1 px-2 py-1 rounded-lg border text-[11px] font-bold ${on ? "border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--accent-soft)]" : "border-[var(--border)] bg-black/30 hover:border-white/30"}`}
            >
              {o.label}
            </button>
          );
        })}
      </div>
      <p className="text-[11px] text-[var(--dim)] mt-1.5">
        {STREAM_FOCUS_OPTIONS.find((o) => o.id === (q.focus ?? "motion"))?.hint}.
      </p>
      <div className="border-t border-[var(--border)] mt-2 pt-2 flex flex-col gap-1">
        <button
          type="button"
          onClick={() => {
            props.onClose();
            props.onSwitchSource();
          }}
          className="px-2 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-medium text-left"
        >
          ⇄ Alterar janela
        </button>
        <button
          type="button"
          onClick={() => {
            props.onClose();
            props.onEnd();
          }}
          className="px-2 py-1.5 rounded-lg bg-[var(--danger)] hover:bg-[var(--danger-hover)] text-white text-xs font-medium text-left"
        >
          ⏹ Encerrar transmissão
        </button>
      </div>
    </div>,
    document.body,
  );
}
// Degraus da escada P2P que respeitam a qualidade escolhida, do melhor
// para o mais leve. O adaptativo só anda DENTRO desta lista: desce por
// congestionamento e nunca passa da escolha. Em "motion" pula os degraus
// de 15 fps enquanto dá para baixar a resolução (jogo travado é pior
// que jogo menos nítido).
function allowedShareTiers(q: StreamQuality): number[] {
  const cap = STREAM_QUALITY_CAPS[q.resolution];
  const smooth = (q.focus ?? "motion") === "motion" && q.fps > 15;
  const out: number[] = [];
  SHARE_TIERS.forEach((t, i) => {
    if (t.width > cap.width || t.height > cap.height || t.fps > q.fps) return;
    if (smooth && t.fps === 15 && t.height > 480) return;
    out.push(i);
  });
  return out;
}

function qualityCapTierIdx(q: StreamQuality): number {
  return allowedShareTiers(q)[0] ?? SHARE_TIERS.length - 1;
}

function shareDegradation(q: StreamQuality): RTCDegradationPreference {
  return q.focus === "detail" ? "maintain-resolution" : "maintain-framerate";
}

export const STREAM_FOCUS_OPTIONS: { id: StreamFocus; label: string; hint: string }[] = [
  { id: "motion", label: "Fluidez", hint: "Jogos e vídeos: segura os quadros por segundo" },
  { id: "detail", label: "Nitidez", hint: "Texto e código: segura a resolução" },
];

// Estado do outro lado, recebido direto pela conexão P2P da voz: mudo,
// ensurdecido, tela e câmera mudam na hora, sem esperar o heartbeat de
// 4 s. O servidor continua sendo a fonte para quem não está na chamada.
type PeerLiveState = { muted: boolean; deafened: boolean; sharing: boolean; video: boolean };

function parsePeerLiveState(raw: unknown): PeerLiveState | null {
  if (typeof raw !== "string" || raw.length > 500) return null;
  try {
    const m = JSON.parse(raw) as Record<string, unknown>;
    if (m?.t !== "state") return null;
    return { muted: m.muted === true, deafened: m.deafened === true, sharing: m.sharing === true, video: m.video === true };
  } catch {
    return null;
  }
}

/** Meta de uma transmissão remota (recebida pelo data channel do SFU):
 * espectadores, último quadro segurado e ocultar-prévia. `heldLocal`
 * é o watchdog local do espectador (sem quadros novos há 3 s).
 * Layout da tela de voz (1.0.20): qualidade, fonte e áudio também
 * chegam na meta (opcionais — sem eles, a linha ao vivo do topo cai
 * para "{nome} está ao vivo", sem inventar dados). */
export type RemoteStreamMeta = {
  viewers: number;
  held: boolean;
  hidePreview: boolean;
  heldLocal?: boolean;
  resolution?: StreamResolution;
  fps?: StreamFps;
  sourceKind?: "window" | "screen";
  audio?: boolean;
};

type PeerConn = {
  pc: RTCPeerConnection;
  audioEl: HTMLAudioElement;
  makingOffer: boolean;
  polite: boolean;
  // Remetente do MICROFONE desta conexão. A troca de microfone usa só
  // ele: o primeiro remetente de áudio pode ser o som da tela.
  micSender: RTCRtpSender | null;
  // Entrada da pessoa a que esta conexão pertence. Se ela sair e voltar, o
  // valor muda e a conexão antiga é descartada na hora.
  joinedAt: number | null;
  // Canal de estado (mudo, ensurdecido, tela, câmera) com o outro peer.
  stateChannel: RTCDataChannel | null;
  /** Meu estado já foi para esta pessoa pelo canal direto. */
  stateSent: boolean;
  videoSender: RTCRtpSender | null;
  // Áudio do sistema da tela (quando quem transmite inclui): enviado
  // junto com o vídeo e tocado no <video> da tela, não no áudio da voz.
  screenAudioSender: RTCRtpSender | null;
  // Stream só da tela (vídeo + áudio do sistema): o <video> remoto toca
  // o áudio daqui; o áudio do microfone fica no remoteStream (voz).
  screenStream: MediaStream;
  remoteStream: MediaStream;
  // Espectador de tela (sem voz): conexão só de vídeo, criada por quem
  // assiste sem entrar na chamada. O syncPeers não fecha a conexão de um
  // espectador enquanto estivermos transmitindo tela para ele.
  spectator: boolean;
  // Volume individual (Task 8): 0–100% usa o volume do próprio <audio>;
  // acima de 100% o som sai do STREAM remoto via MediaStreamSource ->
  // GainNode -> destino. NÃO usar createMediaElementSource no elemento:
  // no Chromium/Electron ele entrega silêncio para elementos tocando
  // MediaStream (o slider mudava o ganho, mas o som seguia a 100%).
  gain: GainNode | null;
  volSource: MediaStreamAudioSourceNode | null;
  // Recuperação de queda de áudio no meio da sessão: quando o ICE cai
  // para "disconnected", espera 5s (pode ser um soluço transitório) e,
  // se não voltar, fecha para o syncPeers recriar do zero. Sem isso o
  // peer ficava mudo para sempre e só sair/entrar na sala resolvia.
  iceRestartTimer: number | null;
  // Recuperação de negociação travada (1.0.7): quando a troca de
  // oferta/resposta morre no meio (oferta descartada por colisão sem
  // retentativa), o peer fica em "new" para sempre e o áudio some no
  // rejoin. O watchdog do heartbeat re-oferece quando a conexão nunca
  // saiu de "new", ou reenvia a oferta local sem resposta há 8 s.
  createdAt: number;
  lastOfferAt: number | null;
  // Nome de exibição do peer (chave do volume): o ontrack reaplica o
  // volume quando a faixa remota chega (o grafo só existe com a faixa).
  peerName: string;
  // 1.0.7.1: mídia anexada (microfone/tela) — só para peers autenticados
  // pela presença da voz (ou espectadores, só tela). Ver attachMedia.
  micAttached: boolean;
  screenAttached: boolean;
  // 1.0.7.1b: ICEs que chegaram antes da oferta (o POST do ICE pode
  // passar o da oferta) — sem buffer o addIceCandidate lança sem
  // remoteDescription e o candidato se perde para sempre.
  pendingIce: RTCIceCandidateInit[];
  // 1.0.7.1b: id do MediaStream remoto da tela + origem (stream id) de
  // cada faixa de áudio recebida como "voz" — o áudio da tela pode
  // chegar antes do vídeo (ordem do ontrack não é garantida); quando o
  // vídeo do mesmo stream chega, o áudio é movido para a tela.
  screenStreamId: string | null;
  remoteAudioOrigins: Map<string, string>;
  // 1.0.14: diagnóstico da conexão P2P — o par veio via relay (TURN)
  // ou direto, e se esta conexão já falhou (o re-offer usa ICE restart).
  viaRelay: boolean | null;
  hadFailure: boolean;
};

// Estado da conexão P2P de um peer, exposto à UI (1.0.14): sem ele, um
// par mudo por falha de ICE (ex.: Allef ↔ Magri) era invisível — os
// dois se viam "na voz", mas o áudio não fluía em nenhum sentido.
export type PeerConnState = {
  connection: string;
  ice: string;
  viaRelay: boolean | null;
};

// Ping da voz (medidor estilo Discord no painel "Voz conectada"): RTT
// do PIOR peer conectado — é o delay que o usuário sente. null =
// nenhum peer conectado (sozinho na sala ou ainda conectando): a UI
// mostra o estado neutro, nunca um número inventado.
export type VoicePing = {
  ms: number;
  // O pior peer veio via relay (TURN) ou direto; null = desconhecido.
  viaRelay: boolean | null;
  // Buffer de jitter médio do áudio recebido desse peer (ms), quando
  // as stats trazem — parte do delay ouvido, além do ping.
  jitterMs: number | null;
  // Quantos peers conectados entraram na medição.
  peers: number;
};

/** Nível (0 a 1) a partir do qual o anel de quem fala acende (-46 dB). */
const SPEAKING_LEVEL = 0.005;

// Mede o volume do microfone num contexto próprio, sem saída de som e em
// taxa baixa: medir pelo contexto normal mantinha a placa de som aberta a
// chamada inteira.
function createLevelMeter(stream: MediaStream): { read: () => number; stop: () => void } | null {
  if (stream.getAudioTracks().length === 0) return null;
  try {
    const ctx = new AudioContext({ sampleRate: 16000, latencyHint: "playback", sinkId: { type: "none" } } as AudioContextOptions);
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    if (ctx.state === "suspended") void ctx.resume().catch(() => undefined);
    const samples = new Float32Array(analyser.fftSize);
    return {
      read: () => {
        analyser.getFloatTimeDomainData(samples);
        let sum = 0;
        for (const v of samples) sum += v * v;
        return Math.sqrt(sum / samples.length);
      },
      stop: () => void ctx.close().catch(() => undefined),
    };
  } catch {
    return null; // o anel é só visual
  }
}

// Qualidade do Opus na descrição local. Voz: 96 kbps mono, sem DTX (sem
// corte no início da fala), em pacotes de 20 ms, que somados ao RED (ver
// preferRedundantAudio) perdem bem menos som do que os de 10 ms sem ele e
// ainda são metade dos pacotes. Áudio da tela: estéreo, 256 kbps. Se não
// der para saber qual seção é a da voz, devolve o SDP intacto.
function tuneVoiceOpusSdp(sdp: string, voiceMid: string | null): string {
  if (!sdp) return sdp;
  const sections = sdp.split(/(?=^m=)/m);
  const audio = sections.filter((x) => x.startsWith("m=audio"));
  // Sem mid identificado (plateia sem microfone): só mexe se houver UMA
  // seção de áudio. Com duas, uma é a da tela e não dá para saber qual.
  const byMid = voiceMid === null ? undefined : audio.find((x) => new RegExp(`^a=mid:${voiceMid}\\r?$`, "m").test(x));
  const voice = byMid ?? (audio.length === 1 ? audio[0] : undefined);
  if (!voice) return sdp;
  return sections
    .map((x) => {
      if (x === voice) return setOpusParams(x, { minptime: "10", usedtx: "0", stereo: "0", "sprop-stereo": "0", maxaveragebitrate: "96000" }, 20);
      if (byMid && x.startsWith("m=audio")) return setOpusParams(x, { stereo: "1", "sprop-stereo": "1", usedtx: "0", maxaveragebitrate: "256000" });
      return x;
    })
    .join("");
}

function setOpusParams(section: string, wanted: Record<string, string>, ptime?: number): string {
  const pt = /^a=rtpmap:(\d+) opus\/48000/im.exec(section)?.[1];
  if (!pt) return section;
  const lines = section.split(/\r?\n/).filter((l) => ptime === undefined || !/^a=(max)?ptime:/.test(l));
  const params = new Map<string, string>([["useinbandfec", "1"]]);
  const at = lines.findIndex((l) => l.startsWith(`a=fmtp:${pt} `));
  for (const part of (at >= 0 ? lines[at]!.slice(lines[at]!.indexOf(" ") + 1) : "").split(";")) {
    const [k, v] = part.split("=").map((x) => x.trim());
    if (k) params.set(k, v ?? "");
  }
  for (const [k, v] of Object.entries(wanted)) params.set(k, v);
  const fmtp = `a=fmtp:${pt} ${[...params].map(([k, v]) => (v === "" ? k : `${k}=${v}`)).join(";")}`;
  if (at >= 0) lines[at] = fmtp;
  else lines.splice(lines.findIndex((l) => l.startsWith(`a=rtpmap:${pt} `)) + 1, 0, fmtp);
  if (ptime !== undefined) lines.splice(1, 0, `a=ptime:${ptime}`, `a=maxptime:${ptime}`);
  return lines.join("\r\n");
}

// RED: cada pacote de voz leva junto o anterior, então perder um não corta
// o som. A correção embutida do Opus não atua nas taxas que usamos. Com 5%
// de perda, medimos 300 falhas por minuto sem RED e 8 com ele.
function preferRedundantAudio(transceiver: RTCRtpTransceiver): void {
  try {
    const codecs = RTCRtpReceiver.getCapabilities("audio")?.codecs ?? [];
    const red = codecs.filter((c) => c.mimeType.toLowerCase() === "audio/red");
    if (red.length > 0) transceiver.setCodecPreferences([...red, ...codecs.filter((c) => !red.includes(c))]);
  } catch {
    /* navegador sem RED: segue no Opus puro */
  }
}

export type VoiceApi = {
  peerId: string;
  voiceRoomId: string | null;
  participants: Participant[];
  // Início da sessão de voz da sala atual (1.0.16 — Pacote 5): epoch ms
  // do primeiro join; null sem chamada ou sem registro real no servidor.
  voiceStartedAt: number | null;
  muted: boolean;
  deafened: boolean;
  sharing: boolean;
  // Quem está falando. Fica fora do estado do React: muda várias vezes por
  // segundo e redesenhava o app inteiro a cada sílaba.
  speaking: SpeakingStore;
  // Estado da conexão P2P por peerId (1.0.14): "connected"/"failed"/…,
  // estado ICE e se o áudio vem via relay (TURN) ou direto.
  peerConnStates: Record<string, PeerConnState>;
  // Ping da voz para o medidor do painel "Voz conectada": RTT do pior
  // peer conectado, medido a cada 2 s via getStats. null sem peers.
  voicePing: VoicePing | null;
  localScreenStream: MediaStream | null;
  remoteScreen: { peerId: string; stream: MediaStream } | null;
  // Telas remotas ATIVAS (1.0.7): antes só cabia UMA (remoteScreen) — com
  // 2+ pessoas transmitindo, só a última aparecia, e quem transmitia nem
  // via a do outro (o palco mostrava só a própria). Agora a lista guarda
  // todas; `remoteScreen` é a tela SELECIONADA (a exibida no palco/PiP).
  remoteScreens: { peerId: string; stream: MediaStream }[];
  selectedScreenPeerId: string | null;
  selectRemoteScreen: (peerId: string | null) => void;
  shareQuality: { tier: string; rttMs: number | null } | null;
  // Go Live (1.0.20): qualidade escolhida no seletor (padrão 720p/30),
  // troca no meio da transmissão, espectadores da minha tela, meta das
  // telas remotas (viewers/held/hidePreview), se o meu último quadro
  // está segurado (janela minimizada) e o tipo da fonte atual.
  shareQualityChoice: StreamQuality;
  changeShareQuality: (q: StreamQuality) => Promise<void>;
  shareViewers: number;
  remoteStreamMeta: Record<string, RemoteStreamMeta>;
  // Marca/desmarca o "último quadro segurado" detectado LOCALMENTE pelo
  // espectador (watchdog de quadros) — sem tocar na meta vinda do data
  // channel do transmissor.
  setRemoteStreamHeld: (peerId: string, heldLocal: boolean) => void;
  shareHeld: boolean;
  shareSourceKind: "window" | "screen" | null;
  // Pré-visualizações da transmissão (global, ligada por padrão): quando
  // desligada, a tela de quem transmite não abre sozinha no palco —
  // entra-se pelo botão "Assistir transmissão".
  streamPreviewsEnabled: boolean;
  setStreamPreviewsEnabled: (enabled: boolean) => void;
  // Aceleração de hardware (Videochamada): ligada por padrão, usa o
  // encoder da GPU na tela e na câmera (SFU). Desligada, codifica em VP8
  // pela CPU, para placas/drivers com vídeo travado ou verde. Vale na
  // próxima vez que a tela ou a câmera for ligada.
  hardwareAcceleration: boolean;
  setHardwareAcceleration: (enabled: boolean) => void;
  micError: string | null;
  micDetail: string | null;
  micDevices: { deviceId: string; label: string }[];
  selectedMicId: string;
  selectMic: (deviceId: string) => void;
  refreshMicDevices: () => Promise<{ deviceId: string; label: string }[]>;
  // Saída de áudio (Fone): lista de audiooutput, dispositivo escolhido e
  // se o navegador permite escolher a saída (setSinkId). Sem suporte, o
  // seletor some e a saída segue a do sistema.
  outputDevices: { deviceId: string; label: string }[];
  selectedOutputId: string;
  selectOutput: (deviceId: string) => void;
  refreshOutputDevices: () => Promise<{ deviceId: string; label: string }[]>;
  supportsOutputSelection: boolean;
  // Direciona um elemento de mídia (<audio> da voz ou <video> da tela)
  // para o fone escolhido (setSinkId); sem suporte, não faz nada.
  applyOutputSink: (el: HTMLMediaElement) => void;
  // App de desktop (Electron): true quando roda no .exe. No desktop a
  // captura de tela usa o seletor próprio (desktopCapturer) e a voz usa o
  // caminho nativo (enumeração/permissão pela sessão); no web, tudo segue
  // como antes (getDisplayMedia / WebRTC do navegador).
  isDesktop: boolean;
  // Seletor próprio de fonte de captura (só no desktop): estado do modal
  // e as ações de confirmar/cancelar a escolha do usuário. O confirmar
  // leva a qualidade Go Live e o ocultar-prévia escolhidos no seletor.
  capturePicker: CapturePickerState | null;
  confirmCaptureSource: (id: string, audio: boolean, quality?: StreamQuality, hidePreview?: boolean) => void;
  cancelCapturePicker: () => void;
  // Troca a tela/janela transmitida no meio da transmissão, sem sair da
  // voz (desktop e web — no web, parar + recomeçar com novo
  // getDisplayMedia). `tab` pré-seleciona a aba do seletor ("screens"
  // para o botão "Tela inteira" do aviso de quadro segurado).
  switchShareSource: (tab?: "apps" | "screens") => Promise<void>;
  joining: boolean;
  clearMicError: () => void;
  // Entrar na voz; com opts.audience, entra como PLATEIA de palco
  // (1.0.16 — Pacote 9, P1-3): sem microfone — não adquire o mic e os
  // peers não recebem faixa de áudio, só recebem. `audience` diz se a
  // chamada atual é como plateia; `setStageRoom` desliga os sons de
  // entrada/saída na sala (no palco não há sons, art. 71).
  audience: boolean;
  setStageRoom: (isStage: boolean) => void;
  join: (roomId: string, opts?: { audience?: boolean }) => Promise<void>;
  /** A sala em que estou agora. `voiceRoomId` só muda no próximo desenho da
   * tela, tarde demais para quem acabou de esperar o `join`. */
  isIn: (roomId: string) => boolean;
  leave: () => Promise<void>;
  // Assistir à tela sem entrar na voz (modo espectador, estilo Discord):
  // entra só no stream da tela — LiveKit subscribe-only ou P2P só-vídeo.
  spectating: boolean;
  spectateRoomId: string | null;
  watchScreen: (roomId: string) => Promise<void>;
  stopWatching: () => void;
  toggleMute: () => void;
  toggleDeafen: () => void;
  // Supressão de ruído do microfone em 3 modos (estilo Krisp):
  // "off" | "webrtc" (padrão do navegador) | "rnnoise" (rede neural).
  noiseMode: NoiseMode;
  setNoiseMode: (mode: NoiseMode) => void;
  // Botão rápido do painel "Voz conectada": alterna entre o modo atual
  // e "off", lembrando o último modo ligado.
  toggleNoiseReduction: () => void;
  // true quando o RNNoise foi desligado sozinho por CPU alta (§6 do
  // desenho) — a aba Voz e Vídeo mostra o aviso até dispensar/religar.
  noiseAutoOff: boolean;
  dismissNoiseAutoOff: () => void;
  // Última estatística de CPU do RNNoise (null fora do RNNoise).
  noiseCpuStats: NoiseCpuStats | null;
  toggleShare: (roomId?: string) => Promise<void>;
  // Começa a transmitir (só o "ligar" do toggleShare): usado pelo
  // aceite de um pedido de transmissão (1.0.6). Com roomId, transmite
  // naquela sala mesmo sem estar na voz (sessão de compartilhamento,
  // 1.0.12) — sem roomId, usa a sala de voz atual.
  startShare: (roomId?: string) => Promise<void>;
  // Câmera/vídeo (1.0.12): publica o vídeo local no SFU (mesma sala de
  // tela, mesmo token de publicação da tela). Sem SFU configurado, o
  // vídeo não liga — o caminho P2P não distingue vídeo de câmera de
  // vídeo de tela no ontrack.
  videoOn: boolean;
  localVideoStream: MediaStream | null;
  remoteCameras: { peerId: string; stream: MediaStream }[];
  toggleVideo: (roomId?: string) => Promise<void>;
  startVideo: (roomId?: string) => Promise<void>;
  stopVideo: () => void;
  // Id da sessão de compartilhamento sem voz, quando há uma ativa.
  shareSessionId: string | null;
  registerAudioHost: (el: HTMLDivElement | null) => void;
  // Volume individual por participante (Task 8): 0–200% por nome de exibição.
  peerVolumes: Record<string, number>;
  peerMuted: Record<string, boolean>;
  setPeerVolume: (displayName: string, volume: number) => void;
  togglePeerMute: (displayName: string) => void;
  // Menus de botão direito (1.0.6): silenciar / efeitos sonoros / vídeo
  // por CONTA (userId), persistidos em localStorage. O volume continua
  // por nome de exibição (sistema existente); o mudo por userId é
  // aplicado junto no applyPeerVolume (qualquer um dos dois cala).
  mutedUserIds: string[];
  isUserMuted: (userId: string) => boolean;
  toggleUserMute: (userId: string) => void;
  soundMutedUserIds: string[];
  isSoundMuted: (userId: string) => boolean;
  toggleSoundMute: (userId: string) => void;
  hiddenVideoUserIds: string[];
  isVideoHidden: (userId: string) => boolean;
  toggleHiddenVideo: (userId: string) => void;
  // Sons de entrada/saída da voz (Task 9): estilo Divine / estilo Chaos.
  voiceSounds: boolean;
  toggleVoiceSounds: () => void;
  // Som de entrada/saída escolhido (id de VOICE_CUE_SOUNDS) + prévia.
  joinSound: string;
  leaveSound: string;
  setJoinSound: (id: string) => void;
  setLeaveSound: (id: string) => void;
  previewVoiceCue: (kind: "join" | "leave") => void;
  // Áudio remoto bloqueado pelo navegador (autoplay): true quando o play()
  // do áudio do outro usuário foi recusado; resumeRemoteAudio tenta de
  // novo (gesto do usuário) e limpa a flag quando volta a tocar.
  audioBlocked: boolean;
  resumeRemoteAudio: () => void;
};

// Maps a getUserMedia failure to what the user can actually do about it, in
// plain PT-BR. It takes Chrome's own permission state into account: when the
// permission is already "granted" but capture still fails with
// NotAllowedError, the problem is NOT the site permission (telling the user
// to re-grant it loops forever) — Chrome refused to open the capture device
// itself, so the fix is picking a working microphone, which the voice bar
// now offers, or fixing the system-level block.
function describeMicError(e: unknown, permState: string | null): string {
  const name = (e as { name?: string } | null)?.name ?? "";
  switch (name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
    case "SecurityError":
      if (permState === "granted") {
        return "O Chrome informa que a permissão do microfone JÁ está liberada para este site, mas a captura foi recusada ao abrir o dispositivo. Isso acontece quando o microfone padrão do Chrome está indisponível (fone Bluetooth desligado, microfone virtual ou desconectado) ou quando o sistema bloqueia o Chrome. Faça isto: 1) escolha outro microfone em Configurações do sistema (⚙️ no trilho esquerdo, embaixo) → Voz e Vídeo → Microfone; 2) em chrome://settings/content/microphone, confira qual microfone está marcado como Padrão; 3) no Windows, Configurações → Privacidade e segurança → Microfone → ative 'Permitir que os aplicativos acessem seu microfone' e 'Permitir que os aplicativos de área de trabalho acessem seu microfone'; no macOS, Ajustes do Sistema → Privacidade e Segurança → Microfone → libere o Chrome. Depois clique em Tentar de novo.";
      }
      return "A permissão do microfone foi negada ou bloqueada. Para liberar: clique no ícone de cadeado/microfone na barra de endereços do navegador e defina Microfone como Permitir para este site; no Windows, confira Configurações → Privacidade e segurança → Microfone; no macOS, Ajustes do Sistema → Privacidade e Segurança → Microfone (libere o navegador ou o app Muse). Depois clique em Tentar de novo. Se nenhum aviso de permissão aparecer nesta janela, abra o FinFo direto no Chrome ou no Edge.";
    case "NotFoundError":
    case "DevicesNotFoundError":
      return "Nenhum microfone foi encontrado neste computador. Conecte um fone de ouvido ou microfone, confira se ele está selecionado como dispositivo de entrada do sistema e tente de novo.";
    case "NotReadableError":
    case "TrackStartError":
      return "O microfone está ocupado ou travado por outro programa (como Discord, Teams, Zoom ou outra aba). Feche o outro uso do microfone e tente de novo.";
    case "OverconstrainedError":
      return "O microfone conectado não aceitou as configurações de áudio pedidas. Reconecte o microfone ou tente outro dispositivo de entrada.";
    case "AbortError":
      return "O pedido de microfone foi interrompido antes de concluir. Clique em Tentar de novo.";
    default:
      return "Não foi possível acessar o microfone neste navegador. Use o Chrome ou o Edge atualizados no desktop e tente de novo.";
  }
}

// Seletor próprio de fonte de captura (só no desktop): estado do modal
// aberto pelo useVoice. `nonce` muda a cada abertura para o modal
// reiniciar a seleção local. `initialTab` pré-seleciona a aba
// (o aviso de quadro segurado abre direto em "Telas").
export type CapturePickerState = {
  mode: "start" | "switch";
  sources: CaptureSource[];
  nonce: number;
  initialTab?: "apps" | "screens";
};

// Resultado da escolha de fonte no desktop:
// - "direct": não é desktop, ou o seletor falhou — chama getDisplayMedia
//   direto (no desktop o handler do main resolve com a primeira tela).
// - "choice": fonte escolhida e já gravada no main, com a qualidade Go
//   Live e o ocultar-prévia escolhidos no seletor.
// - "cancelled": o usuário fechou o modal — não chama getDisplayMedia.
type CapturePick =
  | { kind: "direct" }
  | { kind: "choice"; id: string; audio: boolean; quality: StreamQuality; hidePreview: boolean }
  | { kind: "cancelled" };

function readStoredIdList(key: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "[]") as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function writeStoredIdList(key: string, ids: string[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(ids));
  } catch {
    /* best-effort */
  }
}

function useVoice(
  selfName: string,
  notify: (msg: string) => void,
  sessionToken: string | null,
  // Chamado quando chega o sinal "call-end" do outro lado da chamada 1:1
  // (1.0.6): o App encerra a UI da chamada e sai da sala call-*.
  onCallEnd?: () => void,
): VoiceApi {
  const peerId = useRef(myPeerId()).current;
  // Sessão espelhada em ref: os callbacks de voz/sinalização leem o token
  // atual fora do render (e a privacidade do servidor exige o token em
  // voiceJoin/heartbeat/leave/participants e na sinalização).
  const tokenRef = useRef(sessionToken);
  useEffect(() => {
    tokenRef.current = sessionToken;
  }, [sessionToken]);
  // Sinais "move"/"disconnect"/"call-end" (menus 1.0.6): o handleSignal é
  // definido antes de join/leave, então fala com eles por refs — os
  // efeitos de sincronização ficam logo depois de join/leave.
  const joinRef = useRef<((roomId: string, opts?: { audience?: boolean }) => Promise<void>) | null>(null);
  const leaveRef = useRef<(() => Promise<void>) | null>(null);
  const onCallEndRef = useRef(onCallEnd);
  useEffect(() => {
    onCallEndRef.current = onCallEnd;
  }, [onCallEnd]);
  const [voiceRoomId, setVoiceRoomId] = useState<string | null>(null);
  const [participants, setParticipants] = useState<Participant[]>([]);
  // Plateia de palco (1.0.16 — Pacote 9, P1-3): true quando entrei na
  // voz de um palco como plateia (sem microfone — só recebo áudio).
  const [audience, setAudience] = useState(false);
  // Sala de palco atual (ref, lida pelo playVoiceCue): no palco não
  // há sons de entrada/saída (art. 71) — o App atualiza via setStageRoom.
  const isStageRoomRef = useRef(false);
  // Início da sessão de voz da sala atual (1.0.16 — Pacote 5): vem do
  // voiceJoin/voiceHeartbeat; null sem chamada ou sem registro real.
  const [voiceStartedAt, setVoiceStartedAt] = useState<number | null>(null);
  const [muted, setMuted] = useState(false);
  const [deafened, setDeafened] = useState(false);
  // Supressão de ruído do microfone em 3 modos (estilo Krisp, desenho
  // em docs/supressao-ruido-krisp-rnnoise.md): "off", "webrtc" (o
  // noiseSuppression do Chromium, comportamento antigo) e "rnnoise"
  // (rede neural WASM no AudioWorklet). Padrão continua "webrtc" até o
  // teste de audição do Allef aprovar o RNNoise como padrão.
  // Migração: a chave antiga tracfe_noise_reduction ("0" = desligado)
  // vira "off"; "1"/ausente vira o padrão "webrtc". A chave antiga é
  // apagada depois de migrar.
  const [noiseMode, setNoiseModeState] = useState<NoiseMode>(() => {
    try {
      const stored = localStorage.getItem("finfo_noise_suppression");
      if (stored === "off" || stored === "webrtc" || stored === "rnnoise") return stored;
      const legacy = localStorage.getItem("tracfe_noise_reduction");
      const migrated: NoiseMode = legacy === "0" ? "off" : "webrtc";
      localStorage.setItem("finfo_noise_suppression", migrated);
      localStorage.removeItem("tracfe_noise_reduction");
      return migrated;
    } catch {
      return "webrtc";
    }
  });
  const noiseModeRef = useRef(noiseMode);
  // Último modo ligado (para o botão rápido alternar off <-> ligado).
  const lastNoiseModeRef = useRef<NoiseMode>(noiseMode === "off" ? "webrtc" : noiseMode);
  const [noiseAutoOff, setNoiseAutoOff] = useState(false);
  const [noiseCpuStats, setNoiseCpuStats] = useState<NoiseCpuStats | null>(null);
  const [sharing, setSharing] = useState(false);
  const [speaking] = useState(() => new SpeakingStore());
  const [localScreenStream, setLocalScreenStream] = useState<MediaStream | null>(null);
  // Câmera/vídeo (1.0.12) + sessão de compartilhamento sem voz.
  const [videoOn, setVideoOn] = useState(false);
  const videoRef = useRef(false);
  const [localVideoStream, setLocalVideoStream] = useState<MediaStream | null>(null);
  const localVideoStreamRef = useRef<MediaStream | null>(null);
  const [remoteCameras, setRemoteCameras] = useState<{ peerId: string; stream: MediaStream }[]>([]);
  const remoteCamerasRef = useRef<Map<string, MediaStream>>(new Map());
  const [shareSessionId, setShareSessionId] = useState<string | null>(null);
  const shareSessionIdRef = useRef<string | null>(null);
  const shareSessionKindRef = useRef<"screen" | "video">("screen");
  const [remoteScreen, setRemoteScreen] = useState<{ peerId: string; stream: MediaStream } | null>(null);
  // Telas remotas ativas por peerId (1.0.7) + qual delas está selecionada
  // para o palco (null = minha própria tela, quando transmito, ou a
  // primeira da lista quando só assisto). `remoteScreen` continua sendo
  // a tela EFETIVA (a exibida), derivada desta lista.
  const [remoteScreens, setRemoteScreens] = useState<{ peerId: string; stream: MediaStream }[]>([]);
  const remoteScreensRef = useRef<Map<string, MediaStream>>(new Map());
  const [selectedScreenPeerId, setSelectedScreenPeerId] = useState<string | null>(null);
  const selectedScreenPeerIdRef = useRef<string | null>(null);
  // Modo espectador (assistir à tela sem entrar na voz): a sala assistida
  // e o estado espelhados em refs, porque os callbacks de sinalização e
  // teardown leem o valor atual fora do render.
  const [spectating, setSpectating] = useState(false);
  const [spectateRoomId, setSpectateRoomId] = useState<string | null>(null);
  const spectatingRef = useRef(false);
  const spectateRoomRef = useRef<string | null>(null);
  const remoteScreenRef = useRef<{ peerId: string; stream: MediaStream } | null>(null);
  const [shareQuality, setShareQuality] = useState<{ tier: string; rttMs: number | null } | null>(null);
  // App de desktop (Electron): o preload expõe window.finfo; no web é
  // sempre false e nada aqui muda o comportamento do navegador.
  const isDesktop = useRef(isDesktopApp()).current;
  // Seletor próprio de fonte de captura (só no desktop): o modal vive no
  // componente principal, mas a promessa da escolha vive aqui — o
  // toggleShare/switchShareSource aguardam o usuário escolher.
  const [capturePicker, setCapturePicker] = useState<CapturePickerState | null>(null);
  const capturePickRef = useRef<((pick: CapturePick) => void) | null>(null);
  const captureNonceRef = useRef(0);

  // Go Live (1.0.20): qualidade escolhida no seletor (padrão 720p/30),
  // lembrada entre transmissões; espectadores da minha tela; meta das
  // telas remotas (viewers/held/hidePreview, via data channel do SFU);
  // se o meu último quadro está segurado (janela minimizada); o tipo da
  // fonte atual (janela ou tela inteira — decide o auto-pause do PiP);
  // pré-visualizações ligadas por padrão (localStorage).
  const [shareQualityChoice, setShareQualityChoice] = useState<StreamQuality>(readStoredStreamQuality);
  const shareQualityChoiceRef = useRef<StreamQuality>(shareQualityChoice);
  useEffect(() => {
    try { localStorage.setItem("finfo_stream_quality", JSON.stringify(shareQualityChoice)); } catch { /* best-effort */ }
  }, [shareQualityChoice]);
  const [shareViewers, setShareViewers] = useState(0);
  const [remoteStreamMeta, setRemoteStreamMeta] = useState<Record<string, RemoteStreamMeta>>({});
  const remoteStreamMetaRef = useRef<Record<string, RemoteStreamMeta>>({});
  const [shareHeld, setShareHeld] = useState(false);
  const shareHeldRef = useRef(false);
  const [shareSourceKind, setShareSourceKind] = useState<"window" | "screen" | null>(null);
  // Layout da tela de voz (1.0.20): a meta publicada inclui qualidade,
  // fonte e áudio — o publishMyMeta é useCallback sem dependências, então
  // a fonte viaja por ref. O setter abaixo mantém estado e ref juntos
  // (só o estado atrasaria um render e a meta sairia com a fonte velha).
  const shareSourceKindRef = useRef<"window" | "screen" | null>(null);
  const setShareSourceKindBoth = useCallback((kind: "window" | "screen" | null) => {
    shareSourceKindRef.current = kind;
    setShareSourceKind(kind);
  }, []);
  const hidePreviewRef = useRef(false);
  const [streamPreviewsEnabled, setStreamPreviewsEnabledState] = useState<boolean>(() => {
    try {
      return localStorage.getItem("finfo_stream_previews") !== "0";
    } catch {
      return true;
    }
  });
  const streamPreviewsEnabledRef = useRef(streamPreviewsEnabled);
  // Aceleração de hardware (Go Live, guia do Discord art. 33030151293079):
  // ligada por padrão; desligar ajuda quando a transmissão está com lag.
  // Decide o codec em ScreenShareSession.startShare/startVideo.
  const [hardwareAcceleration, setHardwareAccelerationState] = useState<boolean>(() => {
    try {
      return localStorage.getItem("finfo_hardware_acceleration") !== "0";
    } catch {
      return true;
    }
  });
  const hardwareAccelerationRef = useRef(hardwareAcceleration);
  const setHardwareAcceleration = useCallback((enabled: boolean) => {
    hardwareAccelerationRef.current = enabled;
    setHardwareAccelerationState(enabled);
    try {
      localStorage.setItem("finfo_hardware_acceleration", enabled ? "1" : "0");
    } catch {
      // ignore
    }
  }, []);
  // Quando comecei a assistir (para o teto de 50: quem já assistia antes
  // do teto estourar não é expulso — só novos espectadores são barrados).
  const spectateStartedAtRef = useRef(0);
  // Teto de espectadores por transmissão (decisão do Allef, igual ao
  // Discord): 50. Só client-side — o servidor não impõe no
  // /livekit/token (limitação documentada no TEST-REPORT).
  const MAX_STREAM_VIEWERS = 50;
  // Handler da meta de transmissão remota (data channel): vive num ref
  // porque o ensureLkRoom (definido antes) precisa dele, mas o teto de
  // 50 precisa do stopWatching (definido depois).
  const handleScreenMetaRef = useRef<((peerId: string, meta: ScreenMeta) => void) | null>(null);
  const handleLkLostRef = useRef<(() => void) | null>(null);

  // Abre o seletor próprio de fonte (desktop) e aguarda a escolha.
  // No web, ou se a lista de fontes falhar, devolve "direct" — quem chama
  // segue com getDisplayMedia como hoje (no desktop o handler do main
  // resolve com a primeira tela). Cancelar devolve "cancelled".
  // `initialTab` pré-seleciona a aba do seletor (apps/screens).
  const openCapturePicker = useCallback(
    async (mode: "start" | "switch", initialTab?: "apps" | "screens"): Promise<CapturePick> => {
      if (!isDesktop) return { kind: "direct" };
      if (capturePickRef.current) return { kind: "cancelled" };
      let sources: CaptureSource[];
      try {
        sources = await listCaptureSources();
      } catch {
        sources = [];
      }
      if (sources.length === 0) return { kind: "direct" };
      captureNonceRef.current += 1;
      setCapturePicker({ mode, sources, nonce: captureNonceRef.current, initialTab });
      const pick = await new Promise<CapturePick>((resolve) => {
        capturePickRef.current = resolve;
      });
      capturePickRef.current = null;
      setCapturePicker(null);
      if (pick.kind === "choice") {
        // Grava antes do getDisplayMedia: o handler do main resolve com
        // esta fonte (validada lá contra um getSources fresco). Se gravar
        // falhar, segue mesmo assim — o handler cai para a primeira tela.
        await setCaptureSource(pick.id, { audio: pick.audio });
      }
      return pick;
    },
    [isDesktop],
  );

  const confirmCaptureSource = useCallback(
    (id: string, audio: boolean, quality?: StreamQuality, hidePreview?: boolean) => {
      capturePickRef.current?.({
        kind: "choice",
        id,
        audio,
        quality: quality ?? shareQualityChoiceRef.current,
        hidePreview: hidePreview ?? false,
      });
    },
    [],
  );

  const cancelCapturePicker = useCallback(() => {
    capturePickRef.current?.({ kind: "cancelled" });
  }, []);

  // Publica a meta da minha transmissão (viewers/held/hidePreview) no
  // data channel do SFU — quem assiste recebe e mostra no palco. No P2P
  // não há data channel: a meta só existe localmente.
  // Layout da tela de voz (1.0.20): a meta também leva qualidade, fonte
  // e áudio, para a linha ao vivo do topo de quem assiste ("{nome} está
  // ao vivo · Janela do aplicativo · 720p/30fps · com áudio"). O áudio
  // é lido da faixa real da captura (sem faixa = sem áudio).
  const publishMyMeta = useCallback(() => {
    const lk = lkRef.current;
    if (!lk?.connected) return;
    const q = shareQualityChoiceRef.current;
    void lk.publishScreenMeta({
      viewers: lk.getScreenViewers(),
      held: shareHeldRef.current,
      hidePreview: hidePreviewRef.current,
      resolution: q.resolution,
      fps: q.fps,
      sourceKind: shareSourceKindRef.current ?? undefined,
      audio: (screenStreamRef.current?.getAudioTracks().length ?? 0) > 0,
    });
  }, []);

  const setStreamPreviewsEnabled = useCallback((enabled: boolean) => {
    streamPreviewsEnabledRef.current = enabled;
    setStreamPreviewsEnabledState(enabled);
    try {
      localStorage.setItem("finfo_stream_previews", enabled ? "1" : "0");
    } catch {
      /* best-effort */
    }
  }, []);
  const [micError, setMicError] = useState<string | null>(null);
  const [micDetail, setMicDetail] = useState<string | null>(null);
  const [micDevices, setMicDevices] = useState<{ deviceId: string; label: string }[]>([]);
  const [selectedMicId, setSelectedMicId] = useState<string>(() => {
    try {
      return localStorage.getItem("tracfe_mic_device") ?? "";
    } catch {
      return "";
    }
  });
  const [joining, setJoining] = useState(false);
  // Volume individual por participante (Task 8): lembrado entre sessões
  // por nome de exibição — o peerId muda a cada sessão do navegador, o
  // nome não. 100 = normal; 0–200 no slider.
  const [peerVolumes, setPeerVolumes] = useState<Record<string, number>>(() => {
    try {
      return (JSON.parse(localStorage.getItem("finfo_peer_volumes") ?? "{}") ?? {}) as Record<string, number>;
    } catch {
      return {};
    }
  });
  const [peerMuted, setPeerMuted] = useState<Record<string, boolean>>(() => {
    try {
      return (JSON.parse(localStorage.getItem("finfo_peer_muted") ?? "{}") ?? {}) as Record<string, boolean>;
    } catch {
      return {};
    }
  });
  const peerVolumesRef = useRef(peerVolumes);
  const peerMutedRef = useRef(peerMuted);
  // Menus de botão direito (1.0.6): listas por userId (conta), não por
  // nome de exibição — o nome muda com apelido por servidor, o userId não.
  const [mutedUserIds, setMutedUserIds] = useState<string[]>(() => readStoredIdList("finfo_muted_users"));
  const mutedUserIdsRef = useRef(mutedUserIds);
  const [soundMutedUserIds, setSoundMutedUserIds] = useState<string[]>(() => readStoredIdList("finfo_sound_muted_users"));
  const soundMutedUserIdsRef = useRef(soundMutedUserIds);
  const [hiddenVideoUserIds, setHiddenVideoUserIds] = useState<string[]>(() => readStoredIdList("finfo_hidden_videos"));
  const hiddenVideoUserIdsRef = useRef(hiddenVideoUserIds);
  // userId da conta de um peer (o servidor devolve userId em
  // participants/voiceOccupants): resolve peerId -> userId pela presença.
  const userIdForPeer = useCallback((peerId: string): string | null => {
    const p = participantsRef.current.find((x) => x.peerId === peerId);
    return p?.userId ?? null;
  }, []);
  // Sons de entrada/saída (Task 9): ligados por padrão, lembrados.
  const [voiceSounds, setVoiceSounds] = useState(() => {
    try {
      return localStorage.getItem("finfo_voice_sounds") !== "0";
    } catch {
      return true;
    }
  });
  const voiceSoundsRef = useRef(voiceSounds);
  // Som de entrada/saída escolhido (id de VOICE_CUE_SOUNDS): Divine ao
  // entrar e Chaos ao sair por padrão, lembrados entre sessões.
  const [joinSound, setJoinSoundState] = useState(() => {
    try {
      return localStorage.getItem("finfo_join_sound") ?? "divine";
    } catch {
      return "divine";
    }
  });
  const [leaveSound, setLeaveSoundState] = useState(() => {
    try {
      return localStorage.getItem("finfo_leave_sound") ?? "chaos";
    } catch {
      return "chaos";
    }
  });
  const joinSoundRef = useRef(joinSound);
  const leaveSoundRef = useRef(leaveSound);
  // Dispositivo de saída (Fone): "" = padrão do sistema. Lembrado.
  const [outputDevices, setOutputDevices] = useState<{ deviceId: string; label: string }[]>([]);
  const [selectedOutputId, setSelectedOutputId] = useState<string>(() => {
    try {
      return localStorage.getItem("finfo_output_device") ?? "";
    } catch {
      return "";
    }
  });
  const selectedOutputRef = useRef(selectedOutputId);
  // Áudio remoto bloqueado pelo navegador (ver playRemote): a barra de
  // voz mostra o aviso e o botão de liberar enquanto for true.
  const [audioBlocked, setAudioBlocked] = useState(false);
  const audioBlockedRef = useRef(false);
  const setAudioBlockedBoth = useCallback((v: boolean) => {
    audioBlockedRef.current = v;
    setAudioBlocked(v);
  }, []);
  const participantsRef = useRef<Participant[]>([]);
  // Último estado recebido direto de cada peer (ver PeerLiveState).
  const peerLiveRef = useRef<Map<string, PeerLiveState>>(new Map());
  // Última lista de participantes vista: o diff dela dispara os sons de
  // entrada/saída. null = ainda não entramos (não toca som de quem já
  // estava na sala quando chegamos).
  const prevParticipantsRef = useRef<Participant[] | null>(null);

  const roomRef = useRef<string | null>(null);
  const isIn = useCallback((roomId: string) => roomRef.current === roomId, []);
  // Stream PUBLICADO do microfone: no modo RNNoise é a saída processada
  // da cadeia; nos outros modos é o próprio stream cru (rawMicStreamRef
  // === localStreamRef). Quem para o microfone usa stopLocalMic().
  const localStreamRef = useRef<MediaStream | null>(null);
  const rawMicStreamRef = useRef<MediaStream | null>(null);
  const noiseChainRef = useRef<RnnoiseChain | null>(null);
  // Janela de estatísticas de CPU do RNNoise (auto-off §6) + instante em
  // que a cadeia atual subiu (carência inicial sem auto-off).
  const noiseCpuWindowRef = useRef<number[]>([]);
  const noiseChainStartedAtRef = useRef(0);
  const screenStreamRef = useRef<MediaStream | null>(null);
  // Faixa do canvas de hold (último quadro segurado): quando ativa, é
  // ela que está publicada (SFU/P2P) — peers que entram no meio da
  // transmissão recebem o hold, não a faixa crua (preta).
  const holdTrackRef = useRef<MediaStreamTrack | null>(null);
  const pcsRef = useRef<Map<string, PeerConn>>(new Map());
  const lastSignalRef = useRef(0);
  // Fila de sinais por peer (1.0.7): os sinais chegavam em rajada e eram
  // processados EM PARALELO (void, sem ordem) — um candidato ICE podia
  // ser processado ANTES da oferta que o precedia (addIceCandidate sem
  // remote description = candidato PERDIDO) e duas ofertas simultâneas
  // no rejoin brigavam (colisão + descarte sem retentativa = peer mudo
  // para sempre). Agora cada peer tem sua fila: os sinais dele são
  // processados em ordem, um por vez.
  const signalQueueRef = useRef<Map<string, Promise<void>>>(new Map());
  // 1.0.7.1b: geração da sala — incrementada a cada join/leave/stopWatching.
  // Sinais enfileirados antes da saída (ou de antes do join) não podem
  // executar depois: o handleSignalInner recriaria um peer fora de
  // qualquer sala. A fila e o inner conferem a geração antes de agir.
  const roomGenerationRef = useRef(0);
  const mutedRef = useRef(false);
  const sharingRef = useRef(false);
  // A transmissão atual está publicada no SFU (e não na malha P2P).
  const shareOnSfuRef = useRef(false);
  const deafenedRef = useRef(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioCtxIdleRef = useRef<number | null>(null);
  // Sons de entrada/saída decodificados (1.0.7): o buffer fica em cache
  // para o som tocar na hora, sem buscar o arquivo a cada entrada/saída.
  const cueBuffersRef = useRef<Map<string, AudioBuffer>>(new Map());
  const shareTierRef = useRef(SHARE_START_TIER);
  const shareGoodStreakRef = useRef(0);
  const shareTierChangedAtRef = useRef(0);
  const shareStatsRef = useRef<Map<string, { sent: number; lost: number }>>(new Map());
  // Go Live via SFU (LiveKit): uma sala de tela por sala de voz. Sem LiveKit
  // configurado no servidor, estes refs ficam vazios e tudo segue no P2P.
  const lkRef = useRef<ScreenShareSession | null>(null);
  const lkConfigRef = useRef<LiveKitHealth>({ configured: false, url: null });
  // Entrada na sala SFU em andamento: quem chega no meio espera por ela
  // em vez de desistir (clicar em transmitir enquanto a sala abria para
  // assistir caía no P2P sem motivo).
  const lkJoiningRef = useRef<Promise<unknown> | null>(null);
  // Sala de tela do SFU que a sessão LiveKit atual cobre (voz ou espectador).
  const lkRoomRef = useRef<string | null>(null);
  // Medidor do MEU microfone (anel de quem fala). O nível dos outros vem
  // pronto do WebRTC, sem grafo de áudio por pessoa.
  const micMeterRef = useRef<{ read: () => number; stop: () => void } | null>(null);
  const audioHostRef = useRef<HTMLDivElement | null>(null);
  const selectedMicRef = useRef(selectedMicId);
  const joinInFlightRef = useRef(false);
  const nextJoinRef = useRef<{ roomId: string; opts?: { audience?: boolean } } | null>(null);
  // Estado da conexão P2P por peer (1.0.14, diagnóstico visível): a UI
  // mostra por usuário se a conexão está conectando/conectada/falhou e
  // se o áudio vem via relay (TURN) ou direto — um par mudo por ICE
  // (ex.: Allef ↔ Magri) ficava invisível antes.
  const [peerConnStates, setPeerConnStates] = useState<Record<string, PeerConnState>>({});
  const setPeerConnState = useCallback((remoteId: string, patch: Partial<PeerConnState>) => {
    setPeerConnStates((prev) => {
      const cur = prev[remoteId] ?? { connection: "new", ice: "new", viaRelay: null };
      const next = { ...cur, ...patch };
      if (cur.connection === next.connection && cur.ice === next.ice && cur.viaRelay === next.viaRelay) return prev;
      return { ...prev, [remoteId]: next };
    });
  }, []);
  // Ping da voz (medidor estilo Discord): a cada 2 s lê as stats de
  // cada peer de voz conectado e guarda o RTT do PIOR — é o delay que
  // o usuário sente. Só cliente (getStats local), sem polling novo no
  // servidor e sem mudar o contrato de actions. Sozinho na sala (sem
  // peer conectado), volta para null e o medidor mostra o neutro.
  const [voicePing, setVoicePing] = useState<VoicePing | null>(null);
  useEffect(() => {
    if (!voiceRoomId) {
      setVoicePing(null);
      return;
    }
    let cancelled = false;
    const measure = async () => {
      let worst: VoicePing | null = null;
      let peers = 0;
      for (const entry of pcsRef.current.values()) {
        // Espectador de tela não é voz: fora da medição.
        if (entry.spectator || entry.pc.connectionState !== "connected") continue;
        try {
          const stats = await entry.pc.getStats();
          let rttMs: number | null = null;
          let viaRelay: boolean | null = null;
          let jitterMs: number | null = null;
          stats.forEach((r) => {
            const rep = r as unknown as Record<string, unknown>;
            if (rep.type === "candidate-pair" && rep.state === "succeeded" && rep.nominated === true) {
              if (typeof rep.currentRoundTripTime === "number") rttMs = rep.currentRoundTripTime * 1000;
              const local = typeof rep.localCandidateId === "string"
                ? (stats.get(rep.localCandidateId) as unknown as { candidateType?: string } | undefined)
                : undefined;
              if (local?.candidateType) viaRelay = local.candidateType === "relay";
            }
            if (rep.type === "inbound-rtp" && rep.kind === "audio") {
              const delay = rep.jitterBufferDelay;
              const emitted = rep.jitterBufferEmittedCount;
              if (typeof delay === "number" && typeof emitted === "number" && emitted > 0) {
                jitterMs = (delay / emitted) * 1000;
              }
            }
          });
          if (rttMs === null) continue;
          peers += 1;
          const ms = Math.max(1, Math.round(rttMs));
          if (!worst || ms > worst.ms) {
            worst = { ms, viaRelay, jitterMs: jitterMs !== null ? Math.round(jitterMs) : null, peers: 0 };
          }
        } catch {
          /* stats indisponíveis neste peer */
        }
      }
      if (cancelled) return;
      const next = worst ? { ...worst, peers } : null;
      setVoicePing((prev) => {
        if (prev === null && next === null) return prev;
        if (
          prev && next &&
          prev.ms === next.ms && prev.viaRelay === next.viaRelay &&
          prev.jitterMs === next.jitterMs && prev.peers === next.peers
        ) return prev;
        return next;
      });
    };
    void measure();
    const iv = window.setInterval(() => void measure(), 2000);
    return () => {
      cancelled = true;
      window.clearInterval(iv);
    };
  }, [voiceRoomId]);
  // Última tentativa de reconexão imediata por peer (1.0.14): sem o
  // guarda, um peer que falha em loop recriaria a conexão sem parar.
  const failRetryAtRef = useRef<Map<string, number>>(new Map());
  // Servidores ICE da voz P2P (1.0.14): STUN sempre + TURN (relay) da VPS
  // quando o servidor tem LiveKit. A credencial TURN é efêmera (6h) e
  // vem do servidor — o segredo nunca chega ao cliente.
  const iceServersRef = useRef<RTCIceServer[]>([{ urls: "stun:stun.l.google.com:19302" }]);
  const iceExpiresAtRef = useRef(0);
  const ensureIceServers = useCallback(async () => {
    const nowS = Math.floor(Date.now() / 1000);
    if (iceExpiresAtRef.current - nowS > 600) return;
    try {
      const res = await api.getIceServers({ token: tokenRef.current ?? "" });
      const servers = (res.iceServers ?? []) as unknown as RTCIceServer[];
      if (servers.length > 0) {
        iceServersRef.current = servers;
        // Só STUN não expira: guarda por 1 h, senão cada entrada na voz
        // esperava esta consulta de novo.
        iceExpiresAtRef.current = res.expiresAt ?? nowS + 3600;
      }
    } catch {
      /* sem TURN: segue só com STUN, como antes */
    }
  }, []);
  // Espelho do syncPeers para o handler de falha do peer (1.0.14): o
  // createPeer não pode depender do syncPeers (dependência circular) —
  // a reconexão imediata passa por este ref.
  const beatNowRef = useRef<(() => void) | null>(null);
  // Sinalização: caixa de saída agrupada, versão da presença conhecida e
  // sala em que a entrada já terminou (só então a escuta começa).
  const [sendSignal] = useState(() => createSignalOutbox(peerId, () => tokenRef.current ?? ""));
  const presenceSeqRef = useRef(0);
  const [voiceReadyRoomId, setVoiceReadyRoomId] = useState<string | null>(null);
  // Quem apareceu depois de mim: quem chega é que faz a oferta. Se os dois
  // ofertassem juntos, uma das ofertas teria de ser desfeita.
  const arrivedAtRef = useRef<Map<string, number>>(new Map());
  // Saída ainda a caminho do servidor: entrar de novo na mesma sala espera
  // por ela, senão a saída atrasada apagaria a entrada nova.
  const leavingRef = useRef<{ roomId: string; done: Promise<unknown> } | null>(null);
  const audienceRef = useRef(false);
  const lkRetryAtRef = useRef(0);
  const syncPeersRef = useRef<((list: Participant[]) => void) | null>(null);

  // Busca os servidores ICE (com TURN) ao logar, para a primeira entrada
  // na voz já ter o relay — o join também aguarda antes do syncPeers.
  useEffect(() => {
    if (!sessionToken) return;
    void ensureIceServers();
    // Renova antes de vencer, para a entrada na voz nunca esperar por isto.
    if (noiseModeRef.current === "rnnoise") preloadRnnoise();
    const iv = window.setInterval(() => void ensureIceServers(), 5 * 60_000);
    return () => window.clearInterval(iv);
  }, [sessionToken, ensureIceServers]);

  const ensureAudioCtx = () => {
    if (!audioCtxRef.current) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctx) audioCtxRef.current = new Ctx();
      // O contexto novo nasce na saída padrão; direciona para o fone
      // escolhido em Configurações (o <audio> da voz já respeita o
      // setSinkId — sem isto, o som amplificado >100% e os sons de
      // entrada/saída sairiam no dispositivo errado).
      const withSink = audioCtxRef.current as unknown as { setSinkId?: (id: string) => Promise<void> } | null;
      if (withSink && typeof withSink.setSinkId === "function" && selectedOutputRef.current) {
        void withSink.setSinkId(selectedOutputRef.current).catch(() => undefined);
      }
    }
    // Browsers start the context suspended until a user gesture; without a
    // resume, remote audio and the speaking indicator stay silent/dead.
    if (audioCtxRef.current?.state === "suspended") {
      void audioCtxRef.current.resume().catch(() => undefined);
    }
    // Sem som tocando nem volume acima de 100%, o contexto dorme: acordado
    // ele gasta CPU a chamada inteira para tocar silêncio.
    if (audioCtxIdleRef.current) window.clearTimeout(audioCtxIdleRef.current);
    audioCtxIdleRef.current = window.setTimeout(() => {
      const amplifying = [...pcsRef.current.values()].some((e) => e.gain);
      if (!amplifying) void audioCtxRef.current?.suspend().catch(() => undefined);
    }, 6000);
    return audioCtxRef.current;
  };

  // Espelha a tela remota num ref para os callbacks (leave/teardown) lerem
  // o valor atual sem depender do render.
  useEffect(() => {
    remoteScreenRef.current = remoteScreen;
  }, [remoteScreen]);

  // Escolhe a tela remota EFETIVA (a que o palco/PiP exibe) a partir da
  // lista de telas ativas: a selecionada pelo usuário, se ainda estiver
  // no ar; senão, quando NÃO estou transmitindo, a primeira da lista
  // (comportamento de antes); transmitindo sem seleção, nenhuma (o palco
  // mostra a minha prévia). Chamado a cada mudança de lista, seleção ou
  // estado de transmissão.
  const refreshEffectiveRemoteScreen = useCallback(() => {
    const list = Array.from(remoteScreensRef.current.entries());
    const selected = selectedScreenPeerIdRef.current;
    let next: { peerId: string; stream: MediaStream } | null = null;
    if (selected) {
      const hit = list.find(([pid]) => pid === selected);
      if (hit) next = { peerId: hit[0], stream: hit[1] };
    }
    if (!next && !sharingRef.current && list.length > 0) {
      const first = list[0];
      if (first) next = { peerId: first[0], stream: first[1] };
    }
    const cur = remoteScreenRef.current;
    if ((cur?.peerId ?? null) !== (next?.peerId ?? null) || (cur && next && cur.stream !== next.stream)) {
      remoteScreenRef.current = next;
      setRemoteScreen(next);
    }
  }, []);

  const addRemoteScreen = useCallback(
    (peerIdArg: string, stream: MediaStream) => {
      // Vídeo desativado para esta pessoa (menu de usuário 1.0.6): a
      // transmissão dela nunca entra na lista.
      const uid = participantsRef.current.find((x) => x.peerId === peerIdArg)?.userId;
      if (uid && hiddenVideoUserIdsRef.current.includes(uid)) return;
      const map = remoteScreensRef.current;
      if (map.get(peerIdArg) !== stream) {
        map.set(peerIdArg, stream);
        setRemoteScreens(Array.from(map.entries()).map(([pid, s]) => ({ peerId: pid, stream: s })));
      }
      refreshEffectiveRemoteScreen();
    },
    [refreshEffectiveRemoteScreen],
  );

  const removeRemoteScreen = useCallback(
    (peerIdArg: string) => {
      if (remoteScreensRef.current.delete(peerIdArg)) {
        setRemoteScreens(Array.from(remoteScreensRef.current.entries()).map(([pid, s]) => ({ peerId: pid, stream: s })));
      }
      refreshEffectiveRemoteScreen();
    },
    [refreshEffectiveRemoteScreen],
  );
  const addRemoteCamera = useCallback((peerIdArg: string, stream: MediaStream) => {
    const map = remoteCamerasRef.current;
    if (map.get(peerIdArg) !== stream) {
      map.set(peerIdArg, stream);
      setRemoteCameras(Array.from(map.entries()).map(([pid, st]) => ({ peerId: pid, stream: st })));
    }
  }, []);

  const removeRemoteCamera = useCallback((peerIdArg: string) => {
    if (remoteCamerasRef.current.delete(peerIdArg)) {
      setRemoteCameras(Array.from(remoteCamerasRef.current.entries()).map(([pid, st]) => ({ peerId: pid, stream: st })));
    }
  }, []);

  const selectRemoteScreen = useCallback(
    (peerIdArg: string | null) => {
      selectedScreenPeerIdRef.current = peerIdArg;
      setSelectedScreenPeerId(peerIdArg);
      refreshEffectiveRemoteScreen();
    },
    [refreshEffectiveRemoteScreen],
  );

  const clearRemoteScreens = useCallback(() => {
    remoteScreensRef.current.clear();
    setRemoteScreens([]);
    // As câmeras vêm da mesma sala SFU: sem limpar junto, o quadro
    // congelado de quem ficou na sala antiga aparecia na nova.
    remoteCamerasRef.current.clear();
    setRemoteCameras([]);
    // 1.0.7.1b: a seleção obsoleta sobrevivia — se o mesmo peerId
    // voltasse a transmitir noutra sala, o palco pré-selecionava a
    // tela dele sem o usuário ter escolhido.
    selectedScreenPeerIdRef.current = null;
    setSelectedScreenPeerId(null);
    refreshEffectiveRemoteScreen();
  }, [refreshEffectiveRemoteScreen]);
  // participante no elemento de áudio dele. 0–100% usa o volume do
  // elemento; acima de 100% amplifica pelo grafo (ver PeerConn).
  const applyPeerVolume = useCallback((entry: PeerConn, displayName: string) => {
    entry.peerName = displayName;
    const vol = peerVolumesRef.current[displayName] ?? 100;
    // Mudo por userId (menu de usuário 1.0.6) OU pelo mudo antigo por
    // nome de exibição: qualquer um dos dois cala o peer.
    const peer = participantsRef.current.find((x) => x.displayName === displayName);
    const userMuted = peer?.userId ? mutedUserIdsRef.current.includes(peer.userId) : false;
    const muted = (peerMutedRef.current[displayName] ?? false) || userMuted;
    const deafened = deafenedRef.current;
    // Acima de 100% o elemento sozinho não amplifica (volume máx. 1):
    // o som sai do STREAM remoto via MediaStreamSource -> GainNode.
    // (O caminho antigo, MediaElementSource no elemento, entrega
    // silêncio para MediaStream no Chromium — o slider mexia o ganho
    // de um grafo mudo e o elemento seguia tocando a 100%.)
    if (vol > 100 && !muted && !deafened) {
      const ctx = ensureAudioCtx();
      if (ctx && entry.remoteStream.getAudioTracks().length > 0) {
        if (!entry.volSource) {
          try {
            entry.volSource = ctx.createMediaStreamSource(entry.remoteStream);
            entry.gain = ctx.createGain();
            // Limitador depois do ganho: sem ele, quem já fala alto
            // estoura e distorce acima de 100%.
            const limiter = ctx.createDynamicsCompressor();
            limiter.threshold.value = -3;
            limiter.knee.value = 0;
            limiter.ratio.value = 20;
            limiter.attack.value = 0.002;
            limiter.release.value = 0.1;
            entry.volSource.connect(entry.gain);
            entry.gain.connect(limiter);
            limiter.connect(ctx.destination);
          } catch {
            entry.volSource = null;
            entry.gain = null;
          }
        }
        if (entry.gain) {
          entry.gain.gain.value = vol / 100;
          entry.audioEl.volume = 0; // o som sai pelo grafo, não pelo elemento
          return;
        }
        // Sem grafo (AudioContext indisponível): cai para o elemento.
      }
    }
    // 0–100% (ou mudo/ensurdecido): volume direto do elemento — sem
    // grafo. Mantém o fone escolhido (setSinkId) funcionando.
    if (entry.volSource) {
      try { entry.volSource.disconnect(); } catch { /* já desconectado */ }
      entry.volSource = null;
    }
    if (entry.gain) {
      try { entry.gain.disconnect(); } catch { /* já desconectado */ }
      entry.gain = null;
    }
    entry.audioEl.volume = muted || deafened ? 0 : Math.min(1, vol / 100);
  }, []);

  const setPeerVolume = useCallback(
    (displayName: string, volume: number) => {
      const v = Math.max(0, Math.min(200, Math.round(volume)));
      peerVolumesRef.current = { ...peerVolumesRef.current, [displayName]: v };
      setPeerVolumes(peerVolumesRef.current);
      try {
        localStorage.setItem("finfo_peer_volumes", JSON.stringify(peerVolumesRef.current));
      } catch {
        /* best-effort */
      }
      const peer = participantsRef.current.find((x) => x.displayName === displayName);
      const entry = peer ? pcsRef.current.get(peer.peerId) : undefined;
      if (entry) applyPeerVolume(entry, displayName);
    },
    [applyPeerVolume],
  );

  const togglePeerMute = useCallback(
    (displayName: string) => {
      const next = !(peerMutedRef.current[displayName] ?? false);
      peerMutedRef.current = { ...peerMutedRef.current, [displayName]: next };
      setPeerMuted(peerMutedRef.current);
      try {
        localStorage.setItem("finfo_peer_muted", JSON.stringify(peerMutedRef.current));
      } catch {
        /* best-effort */
      }
      const peer = participantsRef.current.find((x) => x.displayName === displayName);
      const entry = peer ? pcsRef.current.get(peer.peerId) : undefined;
      if (entry) applyPeerVolume(entry, displayName);
    },
    [applyPeerVolume],
  );

  // Menus de botão direito (1.0.6): mudo / efeitos sonoros / vídeo por
  // userId, persistidos em localStorage. Ao mudar, reaplica no peer
  // correspondente quando ele está na chamada.
  const toggleUserMute = useCallback(
    (userId: string) => {
      const next = mutedUserIdsRef.current.includes(userId)
        ? mutedUserIdsRef.current.filter((id) => id !== userId)
        : [...mutedUserIdsRef.current, userId];
      mutedUserIdsRef.current = next;
      setMutedUserIds(next);
      writeStoredIdList("finfo_muted_users", next);
      const peer = participantsRef.current.find((x) => x.userId === userId);
      const entry = peer ? pcsRef.current.get(peer.peerId) : undefined;
      if (entry && entry.peerName) applyPeerVolume(entry, entry.peerName);
    },
    [applyPeerVolume],
  );

  const toggleSoundMute = useCallback((userId: string) => {
    const next = soundMutedUserIdsRef.current.includes(userId)
      ? soundMutedUserIdsRef.current.filter((id) => id !== userId)
      : [...soundMutedUserIdsRef.current, userId];
    soundMutedUserIdsRef.current = next;
    setSoundMutedUserIds(next);
    writeStoredIdList("finfo_sound_muted_users", next);
  }, []);

  const toggleHiddenVideo = useCallback(
    (userId: string) => {
      const hiding = !hiddenVideoUserIdsRef.current.includes(userId);
      const next = hiding
        ? [...hiddenVideoUserIdsRef.current, userId]
        : hiddenVideoUserIdsRef.current.filter((id) => id !== userId);
      hiddenVideoUserIdsRef.current = next;
      setHiddenVideoUserIds(next);
      writeStoredIdList("finfo_hidden_videos", next);
      // Se eu estava assistindo à tela desta pessoa, paro na hora; ao
      // reativar, a tela volta se a faixa de vídeo ainda estiver no ar.
      const peer = participantsRef.current.find((x) => x.userId === userId);
      if (hiding) {
        if (peer) removeRemoteScreen(peer.peerId);
      } else if (peer) {
        const entry = pcsRef.current.get(peer.peerId);
        if (entry && entry.screenStream.getVideoTracks().length > 0) {
          addRemoteScreen(peer.peerId, entry.screenStream);
        }
      }
    },
    [addRemoteScreen, removeRemoteScreen],
  );

  const toggleVoiceSounds = useCallback(() => {
    const next = !voiceSoundsRef.current;
    voiceSoundsRef.current = next;
    setVoiceSounds(next);
    try {
      localStorage.setItem("finfo_voice_sounds", next ? "1" : "0");
    } catch {
      /* best-effort */
    }
  }, []);

  const setJoinSound = useCallback((id: string) => {
    const valid = VOICE_CUE_SOUNDS.some((s) => s.id === id) ? id : "divine";
    joinSoundRef.current = valid;
    setJoinSoundState(valid);
    try {
      localStorage.setItem("finfo_join_sound", valid);
    } catch {
      /* best-effort */
    }
  }, []);

  const setLeaveSound = useCallback((id: string) => {
    const valid = VOICE_CUE_SOUNDS.some((s) => s.id === id) ? id : "chaos";
    leaveSoundRef.current = valid;
    setLeaveSoundState(valid);
    try {
      localStorage.setItem("finfo_leave_sound", valid);
    } catch {
      /* best-effort */
    }
  }, []);

  // Direciona um elemento de mídia para o fone escolhido (setSinkId).
  // Navegadores sem suporte (Safari, Firefox) ignoram: a saída segue a
  // do sistema. "" = dispositivo padrão do sistema. Vale para áudio da
  // voz e para o <video> da tela (o áudio do sistema da transmissão
  // também respeita o fone escolhido).
  const applyOutputSink = useCallback((el: HTMLMediaElement) => {
    const sink = selectedOutputRef.current;
    const withSink = el as HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> };
    if (typeof withSink.setSinkId !== "function") return;
    void withSink.setSinkId(sink).catch(() => undefined);
  }, []);

  // Toca o áudio remoto de um peer de forma explícita. CORREÇÃO do "não
  // escuto o outro usuário": antes o código confiava SÓ no atributo
  // autoplay do <audio>. O Chrome só deixa tocar com som depois de um
  // gesto do usuário (ou MEI alto) — e a faixa remota costuma chegar
  // segundos depois do clique de entrar na voz (voiceJoin + poll de
  // sinalização de 1,2 s + troca de oferta/resposta + ICE), quando a
  // ativação transitória já expirou; quando o OUTRO entra depois de
  // nós, nem gesto recente há. O autoplay era recusado em silêncio, sem
  // erro, sem retry e sem nada na tela: o elemento ficava pausado para
  // sempre. Agora o play() é chamado de verdade, a recusa (NotAllowed)
  // acende o aviso na barra de voz e o próximo gesto do usuário tenta
  // de novo (ver o efeito abaixo).
  const playRemote = useCallback(
    (entry: PeerConn) => {
      const el = entry.audioEl;
      if (!el.srcObject) return;
      // Acima de 100% o volume passa por um AudioContext (grafo do
      // stream remoto): se ele estiver suspenso, o som amplificado não
      // sai mesmo com o elemento tocando — retoma aqui, dentro do
      // gesto/fluxo de entrada.
      ensureAudioCtx();
      let p: Promise<void> | undefined;
      try {
        p = el.play();
      } catch {
        return;
      }
      if (!p) return;
      p.then(() => {
        if (audioBlockedRef.current) setAudioBlockedBoth(false);
      }).catch((e: unknown) => {
        if ((e as { name?: string } | null)?.name === "NotAllowedError") setAudioBlockedBoth(true);
      });
    },
    [setAudioBlockedBoth],
  );

  // Tenta liberar o áudio remoto: retoma o AudioContext e dá play() em
  // todos os áudios dos peers. Chamado pelo botão do aviso e por qualquer
  // gesto do usuário enquanto o áudio estiver bloqueado.
  const resumeRemoteAudio = useCallback(() => {
    ensureAudioCtx();
    for (const entry of pcsRef.current.values()) {
      if (entry.audioEl.srcObject) playRemote(entry);
    }
  }, [playRemote]);

  // Enquanto o áudio remoto estiver bloqueado, o próximo gesto do usuário
  // (clique ou tecla) tenta liberar o som — o Discord faz o mesmo ao
  // retomar o contexto de áudio no primeiro gesto.
  useEffect(() => {
    if (!audioBlocked) return;
    const onGesture = () => resumeRemoteAudio();
    window.addEventListener("pointerdown", onGesture);
    window.addEventListener("keydown", onGesture);
    return () => {
      window.removeEventListener("pointerdown", onGesture);
      window.removeEventListener("keydown", onGesture);
    };
  }, [audioBlocked, resumeRemoteAudio]);

  // Toca um som de entrada/saída pelo AudioContext compartilhado (1.0.7):
  // o `new Audio(url).play()` antigo partia de um timer (heartbeat, sem
  // gesto recente) e o elemento, sem nenhuma referência guardada, podia
  // ser coletado antes de tocar — o navegador recusava em silêncio e
  // quem já estava na sala não ouvia nada quando alguém entrava/saía.
  // O contexto é retomado no gesto de entrar na voz e fica rodando;
  // tocar por ele não depende de gesto novo. O buffer fica em cache e a
  // fonte é guardada até terminar, para o GC não cortar o som no meio.
  // Cai para `new Audio()` se a decodificação falhar. Fica aqui, depois
  // do applyOutputSink, porque o fallback usa ele.
  const playCueUrl = useCallback(
    async (url: string) => {
      const ctx = ensureAudioCtx();
      if (ctx) {
        try {
          let buf = cueBuffersRef.current.get(url);
          if (!buf) {
            const res = await fetch(url);
            const data = await res.arrayBuffer();
            buf = await ctx.decodeAudioData(data);
            cueBuffersRef.current.set(url, buf);
          }
          if (ctx.state === "suspended") await ctx.resume().catch(() => undefined);
          const src = ctx.createBufferSource();
          src.buffer = buf;
          const gain = ctx.createGain();
          gain.gain.value = 0.6;
          src.connect(gain);
          gain.connect(ctx.destination);
          src.start();
          return;
        } catch {
          /* cai para o Audio elementar */
        }
      }
      try {
        const audio = new Audio(url);
        audio.volume = 0.6;
        applyOutputSink(audio);
        void audio.play().catch(() => undefined);
      } catch {
        /* sem som */
      }
    },
    [applyOutputSink],
  );

  // Sons de entrada/saída (Task 9): tocam para quem JÁ está na sala quando
  // outro entra/sai; nunca para quem está entrando/saindo, e nunca quando
  // ensurdecido. O áudio só toca depois de um gesto do usuário (entrar na
  // voz), então o autoplay não bloqueia. O som usado é o escolhido em
  // Configurações → Voz e Vídeo (Divine/Chaos por padrão); "Nenhum" silencia.
  const playVoiceCue = useCallback(
    (kind: "join" | "leave", peerIdArg?: string) => {
      if (!voiceSoundsRef.current || deafenedRef.current) return;
      // Palco (1.0.16 — Pacote 9, P1-3): sem sons de entrada/saída no
      // palco (art. 71) — a plateia entrando e saindo não toca nada.
      if (isStageRoomRef.current) return;
      // Menu de usuário (1.0.6): efeitos sonoros silenciados para esta
      // pessoa não tocam (peerId -> userId pela presença da sala).
      if (peerIdArg) {
        const uid = participantsRef.current.find((x) => x.peerId === peerIdArg)?.userId;
        if (uid && soundMutedUserIdsRef.current.includes(uid)) return;
      }
      const soundId = kind === "join" ? joinSoundRef.current : leaveSoundRef.current;
      const url = VOICE_CUE_SOUNDS.find((s) => s.id === soundId)?.url ?? null;
      if (!url) return;
      // Toca pelo AudioContext (1.0.7): o `new Audio().play()` daqui era
      // chamado pelo timer do heartbeat e morria em silêncio — ver
      // playCueUrl. O som ouvido é o escolhido por QUEM OUVE (cada
      // membro ouve o seu som de entrada/saída); "Nenhum" não toca.
      void playCueUrl(url);
    },
    [playCueUrl],
  );

  // Prévia do som escolhido: toca o som de entrada ou de saída (respeita
  // o fone escolhido; ignora o toggle de sons, porque é um teste manual).
  const previewVoiceCue = useCallback(
    (kind: "join" | "leave") => {
      if (deafenedRef.current) return;
      const soundId = kind === "join" ? joinSoundRef.current : leaveSoundRef.current;
      const url = VOICE_CUE_SOUNDS.find((s) => s.id === soundId)?.url ?? null;
      if (!url) return;
      void playCueUrl(url);
    },
    [playCueUrl],
  );

  // Diff da lista de participantes: entrada/saída de outro membro toca o
  // som correspondente. A primeira lista (quando entramos) não toca nada.
  const handleParticipantChange = useCallback(
    (list: Participant[]) => {
      // O estado recebido direto do peer vale mais que o do servidor, que
      // pode estar até 4 s atrasado.
      const next = list.map((p) => {
        const live = peerLiveRef.current.get(p.peerId);
        return live ? { ...p, ...live } : p;
      });
      const prev = prevParticipantsRef.current;
      prevParticipantsRef.current = next;
      participantsRef.current = next;
      setParticipants(next);
      if (!prev) return;
      for (const pt of next) {
        if (pt.peerId !== peerId && !prev.some((q) => q.peerId === pt.peerId)) playVoiceCue("join", pt.peerId);
      }
      for (const pt of prev) {
        if (pt.peerId !== peerId && !next.some((q) => q.peerId === pt.peerId)) playVoiceCue("leave", pt.peerId);
      }
    },
    [peerId, playVoiceCue],
  );
  const handleParticipantChangeRef = useRef<((list: Participant[]) => void) | null>(null);

  const stopMicMeter = useCallback(() => {
    micMeterRef.current?.stop();
    micMeterRef.current = null;
  }, []);
  const startMicMeter = useCallback((stream: MediaStream) => {
    stopMicMeter();
    micMeterRef.current = createLevelMeter(stream);
  }, [stopMicMeter]);

  // Para o microfone por completo: desmonta a cadeia RNNoise (se
  // houver), para a faixa crua e a publicada (quando são streams
  // diferentes) e limpa os refs. Todo caminho que encerra o mic
  // (sair da voz, plateia, join que falhou) passa por aqui — parar só
  // o localStreamRef vazaria a cadeia e o microfone cru continuaria
  // aberto (indicador do navegador aceso sem estar na voz).
  const stopLocalMic = useCallback(() => {
    if (noiseChainRef.current) {
      noiseChainRef.current.dispose();
      noiseChainRef.current = null;
    }
    const raw = rawMicStreamRef.current;
    const published = localStreamRef.current;
    raw?.getTracks().forEach((t) => t.stop());
    if (published && published !== raw) published.getTracks().forEach((t) => t.stop());
    rawMicStreamRef.current = null;
    localStreamRef.current = null;
    noiseCpuWindowRef.current = [];
    setNoiseCpuStats(null);
  }, []);

  // Mudo/ensurdecer valem para a faixa publicada E para a crua: sem
  // isso o worklet do RNNoise continuaria processando (CPU) e o
  // indicador de "falando" leria a faixa processada viva.
  // Cada pessoa recebe a voz por uma conexão própria: a taxa cai em chamadas
  // grandes para caber no envio de uma internet comum, e mudo não envia nada
  // (antes ia silêncio na taxa cheia para todo mundo).
  const tuneMicSenders = useCallback(() => {
    const active = !mutedRef.current && !deafenedRef.current;
    const people = pcsRef.current.size;
    const maxBitrate = people <= 5 ? 96_000 : people <= 9 ? 64_000 : 40_000;
    for (const { micSender } of pcsRef.current.values()) {
      if (!micSender) continue;
      const params = micSender.getParameters();
      const encoding = params.encodings?.[0];
      if (!encoding || (encoding.active === active && encoding.maxBitrate === maxBitrate)) continue;
      encoding.active = active;
      encoding.maxBitrate = maxBitrate;
      void micSender.setParameters(params).catch(() => undefined);
    }
  }, []);
  const applyMicEnabled = useCallback(() => {
    const enabled = !mutedRef.current && !deafenedRef.current;
    localStreamRef.current?.getAudioTracks().forEach((t) => (t.enabled = enabled));
    if (rawMicStreamRef.current && rawMicStreamRef.current !== localStreamRef.current) {
      rawMicStreamRef.current.getAudioTracks().forEach((t) => (t.enabled = enabled));
    }
    tuneMicSenders();
  }, [tuneMicSenders]);

  // Lists the real audio input devices Chrome can see. Labels only come
  // populated once the origin has mic permission; before that we still get
  // stable deviceIds, so the selector can offer "Microfone 1/2" and the
  // capture sweep can try each physical device instead of only the default.
  const refreshMicDevices = useCallback(async (): Promise<{ deviceId: string; label: string }[]> => {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      const seen = new Set<string>();
      const list: { deviceId: string; label: string }[] = [];
      let unnamed = 0;
      for (const d of all) {
        if (d.kind !== "audioinput" || !d.deviceId || seen.has(d.deviceId)) continue;
        seen.add(d.deviceId);
        if (d.deviceId === "default") {
          list.unshift({ deviceId: d.deviceId, label: d.label || "Microfone padrão do sistema" });
        } else if (d.label) {
          list.push({ deviceId: d.deviceId, label: d.label });
        } else {
          unnamed += 1;
          list.push({ deviceId: d.deviceId, label: `Microfone ${unnamed}` });
        }
      }
      setMicDevices(list);
      return list;
    } catch {
      return [];
    }
  }, []);

  const selectMic = useCallback((deviceId: string) => {
    selectedMicRef.current = deviceId;
    setSelectedMicId(deviceId);
    setMicError(null);
    setMicDetail(null);
    try {
      if (deviceId) localStorage.setItem("tracfe_mic_device", deviceId);
      else localStorage.removeItem("tracfe_mic_device");
    } catch {
      /* storage is best-effort */
    }
  }, []);

  // Lista os dispositivos de SAÍDA (fones/caixas) que o Chrome vê.
  // Rótulos só vêm populados com permissão de microfone; sem rótulo,
  // oferece "Fone 1/2" com o deviceId estável.
  const refreshOutputDevices = useCallback(async (): Promise<{ deviceId: string; label: string }[]> => {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      const seen = new Set<string>();
      const list: { deviceId: string; label: string }[] = [];
      let unnamed = 0;
      for (const d of all) {
        if (d.kind !== "audiooutput" || !d.deviceId || seen.has(d.deviceId)) continue;
        seen.add(d.deviceId);
        if (d.deviceId === "default") {
          list.unshift({ deviceId: d.deviceId, label: d.label || "Fone padrão do sistema" });
        } else if (d.label) {
          list.push({ deviceId: d.deviceId, label: d.label });
        } else {
          unnamed += 1;
          list.push({ deviceId: d.deviceId, label: `Fone ${unnamed}` });
        }
      }
      setOutputDevices(list);
      return list;
    } catch {
      return [];
    }
  }, []);

  // Troca o fone de saída e aplica a TODOS os áudios remotos já abertos
  // (e aos próximos, via createPeer). "" = padrão do sistema.
  const selectOutput = useCallback(
    (deviceId: string) => {
      selectedOutputRef.current = deviceId;
      setSelectedOutputId(deviceId);
      try {
        if (deviceId) localStorage.setItem("finfo_output_device", deviceId);
        else localStorage.removeItem("finfo_output_device");
      } catch {
        /* storage is best-effort */
      }
      for (const entry of pcsRef.current.values()) applyOutputSink(entry.audioEl);
      // O contexto de áudio compartilhado (sons de entrada/saída e o
      // volume >100%) também muda de saída — sem isto ele ficaria no
      // dispositivo padrão depois da troca.
      const ctxWithSink = audioCtxRef.current as unknown as { setSinkId?: (id: string) => Promise<void> } | null;
      if (ctxWithSink && typeof ctxWithSink.setSinkId === "function") {
        void ctxWithSink.setSinkId(deviceId).catch(() => undefined);
      }
    },
    [applyOutputSink],
  );

  useEffect(() => {
    void fetchLiveKitHealth().then((h) => {
      lkConfigRef.current = h;
    });
  }, []);

  useEffect(() => {
    void refreshMicDevices();
    void refreshOutputDevices();
    if (!navigator.mediaDevices?.addEventListener) return;
    const onChange = () => {
      void refreshMicDevices();
      void refreshOutputDevices();
    };
    navigator.mediaDevices.addEventListener("devicechange", onChange);
    return () => navigator.mediaDevices.removeEventListener("devicechange", onChange);
  }, [refreshMicDevices, refreshOutputDevices]);

  // Applies one ladder tier: caps the capture itself (less CPU to encode)
  // and the sender (bitrate/FPS ceiling, frames win over resolution).
  const applyShareTier = useCallback(async (tierIdx: number) => {
    const tier = SHARE_TIERS[tierIdx] ?? SHARE_TIERS[SHARE_START_TIER];
    shareTierRef.current = tierIdx;
    shareTierChangedAtRef.current = Date.now();
    const track = screenStreamRef.current?.getVideoTracks()[0];
    if (track) {
      try {
        await track.applyConstraints({
          width: { max: tier.width },
          height: { max: tier.height },
          frameRate: { max: tier.fps },
        });
      } catch {
        /* browser keeps current capture settings */
      }
    }
    for (const entry of pcsRef.current.values()) {
      if (!entry.videoSender) continue;
      try {
        const params = entry.videoSender.getParameters();
        params.degradationPreference = shareDegradation(shareQualityChoiceRef.current);
        params.encodings = [
          {
            ...(params.encodings?.[0] ?? {}),
            maxBitrate: tier.bitrate,
            maxFramerate: tier.fps,
            scaleResolutionDownBy: 1,
          },
        ];
        await entry.videoSender.setParameters(params);
      } catch {
        /* sender params are best-effort */
      }
    }
    setShareQuality((cur) => ({ tier: tier.label, rttMs: cur?.rttMs ?? null }));
  }, []);

  // Entra na sala de tela do SFU (ou confirma que já estamos nela).
  // Devolve false quando o SFU não está configurado ou a entrada falhou —
  // nesse caso o chamador cai para o P2P de antes. Sem roomId, usa a sala
  // de voz atual; com roomId, entra naquela sala só para assistir
  // (modo espectador, sem publicar nada).
  const ensureLkRoom = useCallback(async (roomId?: string, publish = false): Promise<boolean> => {
    if (!lkConfigRef.current.configured) return false;
    while (lkJoiningRef.current) await lkJoiningRef.current;
    const target = roomId ?? roomRef.current;
    if (!target) return false;
    if (lkRef.current?.connected) {
      if (lkRoomRef.current === target) {
        // 1.0.7.1: a sala já está conectada — mas com token de espectador
        // (sem publicar) não dá para transmitir: reconecta com o token
        // de publicação antes de publicar a tela.
        if (!publish || lkRef.current.publish) return true;
      }
      // 1.0.7.1b: trocando de sala LiveKit, as telas da sala antiga não
      // podem ficar na lista (só limpa na troca de sala — no upgrade
      // para token de publicação, na mesma sala, as telas voltam pelo
      // TrackSubscribed e a limpeza seria só um piscar).
      if (lkRoomRef.current !== target) clearRemoteScreens();
      const old = lkRef.current;
      lkRef.current = null;
      lkRoomRef.current = null;
      void old.disconnect();
    }
    let sessionToken = "";
    try {
      sessionToken = localStorage.getItem(SESSION_KEY) ?? "";
    } catch {
      sessionToken = "";
    }
    if (!sessionToken) return false;
    let joinDone: () => void = () => undefined;
    lkJoiningRef.current = new Promise<void>((resolve) => { joinDone = resolve; });
    try {
      const { ScreenShareSession } = await loadLiveKit();
      const session = new ScreenShareSession({
        // 1.0.7: a tela remota entra na LISTA de telas ativas (o filtro
        // de vídeo desativado vive no addRemoteScreen). No modo
        // espectador a presença da voz está vazia e o filtro final fica
        // para o palco no App; aqui vale na voz.
        onRemoteScreen: (remotePeerId, stream) => addRemoteScreen(remotePeerId, stream),
        onRemoteScreenGone: (remotePeerId) => removeRemoteScreen(remotePeerId),
        onRemoteCamera: (remotePeerId, stream) => addRemoteCamera(remotePeerId, stream),
        onRemoteCameraGone: (remotePeerId) => removeRemoteCamera(remotePeerId),
        onQuality: (label) =>
          setShareQuality((cur) => (cur ? { ...cur, tier: `SFU · ${label}` } : cur)),
        // Meta da transmissão (data channel): espectadores, hold do
        // último quadro e ocultar-prévia. O handler real vive em
        // handleScreenMetaRef (definido depois do stopWatching, que o
        // teto de 50 precisa) — aqui só despacha.
        onScreenMeta: (peerIdArg, meta) => handleScreenMetaRef.current?.(peerIdArg, meta),
        onScreenViewers: (count) => setShareViewers(count),
        onDisconnected: () => {
          if (lkRef.current !== session) return;
          lkRef.current = null;
          lkRoomRef.current = null;
          handleLkLostRef.current?.();
        },
      });
      await session.join(target, sessionToken, peerId, publish);
      // Saí da sala (ou parei de assistir) enquanto a conexão abria: sem
      // isto a sessão ficava pendurada recebendo vídeo à toa.
      if ((roomRef.current ?? spectateRoomRef.current ?? target) !== target) {
        void session.disconnect();
        return false;
      }
      lkRef.current = session;
      lkRoomRef.current = target;
      return true;
    } catch {
      return false;
    } finally {
      lkJoiningRef.current = null;
      joinDone();
    }
  }, [addRemoteScreen, addRemoteCamera, clearRemoteScreens, peerId, removeRemoteScreen, removeRemoteCamera]);

  // Quem está na sala e vê alguém transmitindo entra na sala SFU só para
  // assistir (sem publicar nada). Quem transmite já entrou em toggleShare.
  // 1.0.7: SEM o guarda de "se estou transmitindo, não entro" — antes,
  // quem transmitia nunca entrava na sala SFU como espectador e não
  // recebia a tela do outro transmissor (Bug 1 no caminho SFU). Quem já
  // está na sala (transmitindo ou não) não entra de novo.
  const maybeJoinLkWatch = useCallback(
    (list: Participant[]) => {
      if (!lkConfigRef.current.configured) return;
      if (lkRef.current?.connected || lkJoiningRef.current) return;
      const room = roomRef.current;
      if (!room) return;
      // Câmera conta igual à tela: só com `sharing`, quem ligava a câmera
      // sem transmitir a tela não aparecia para ninguém.
      const needed = list.some((pt) => pt.peerId !== peerId && (pt.sharing || pt.video));
      // Sem ninguém transmitindo, a conexão com o SFU já fica pronta: abrir
      // só na hora da transmissão custava várias idas e voltas para quem
      // transmite e para quem assiste. Se falhar, tenta de novo em 30 s.
      // Chamada 1:1 não tem sala no SFU.
      if (!needed && (room.startsWith("call-") || Date.now() < lkRetryAtRef.current)) return;
      lkRetryAtRef.current = Date.now() + 30_000;
      void (async () => {
        // Já com direito de publicar, para transmitir sem reconectar.
        if (!audienceRef.current && (await ensureLkRoom(room, true))) return;
        if (needed && roomRef.current === room) await ensureLkRoom(room);
      })();
    },
    [ensureLkRoom, peerId],
  );

  const closePeer = useCallback((remoteId: string) => {
    const entry = pcsRef.current.get(remoteId);
    if (entry) {
      if (entry.iceRestartTimer) {
        window.clearTimeout(entry.iceRestartTimer);
        entry.iceRestartTimer = null;
      }
      entry.pc.close();
      entry.audioEl.remove();
      // Desliga o grafo de volume (amplificação >100%): sem isso os nós
      // vazam e o próximo peer herdaria ganho de um stream morto.
      if (entry.volSource) {
        try { entry.volSource.disconnect(); } catch { /* já desconectado */ }
        entry.volSource = null;
      }
      if (entry.gain) {
        try { entry.gain.disconnect(); } catch { /* já desconectado */ }
        entry.gain = null;
      }
      pcsRef.current.delete(remoteId);
    }
    peerLiveRef.current.delete(remoteId);
    removeRemoteScreen(remoteId);
    setPeerConnStates((prev) => {
      if (!(remoteId in prev)) return prev;
      const next = { ...prev };
      delete next[remoteId];
      return next;
    });
  }, [removeRemoteScreen]);

  // Espelha o estado da conexão de um peer no estado React (1.0.14).
  const refreshPeerConnState = useCallback((remoteId: string) => {
    const entry = pcsRef.current.get(remoteId);
    if (!entry) return;
    setPeerConnState(remoteId, {
      connection: entry.pc.connectionState,
      ice: entry.pc.iceConnectionState,
      viaRelay: entry.viaRelay,
    });
  }, [setPeerConnState]);

  // Descobre se o par conectado usa o relay TURN (1.0.14): lê o par de
  // candidatos nomeado nas stats da conexão. null = ainda sem par.
  // Aplica a descrição local (oferta ou resposta) com os parâmetros de
  // qualidade do Opus (tuneVoiceOpusSdp) e a voz com RED.
  // Substitui o setLocalDescription() implícito nos caminhos de voz:
  // cria a descrição, ajusta o SDP e aplica. Uma colisão de oferta
  // nesse meio cai no catch de quem chamou e o watchdog re-oferece,
  // como já acontecia com a forma implícita.
  const applyLocalDescription = useCallback(async (entry: PeerConn, opts?: { iceRestart?: boolean }) => {
    const pc = entry.pc;
    const micTrack = localStreamRef.current?.getAudioTracks()[0] ?? null;
    const audio = pc.getTransceivers().filter((t) => t.receiver.track.kind === "audio");
    const voice = (micTrack && audio.find((t) => t.sender.track?.id === micTrack.id)) ?? (audio.length === 1 ? audio[0] : undefined);
    if (voice) preferRedundantAudio(voice);
    const desc = pc.signalingState === "have-remote-offer"
      ? await pc.createAnswer()
      : await pc.createOffer(opts?.iceRestart ? { iceRestart: true } : undefined);
    // Mid da seção da voz = transceiver que envia o microfone. Sem
    // microfone (plateia de palco), null — e o ajuste só entra se
    // houver uma única seção de áudio (ver tuneVoiceOpusSdp).
    let voiceMid: string | null = null;
    if (micTrack) {
      for (const t of pc.getTransceivers()) {
        if (t.sender.track?.id === micTrack.id) {
          voiceMid = t.mid;
          break;
        }
      }
    }
    await pc.setLocalDescription({ type: desc.type, sdp: tuneVoiceOpusSdp(desc.sdp ?? "", voiceMid) });
  }, []);

  const refreshViaRelay = useCallback(async (remoteId: string) => {
    const entry = pcsRef.current.get(remoteId);
    if (!entry || entry.pc.connectionState !== "connected") return;
    try {
      const stats = await entry.pc.getStats();
      let localId: string | null = null;
      stats.forEach((r) => {
        const pair = r as unknown as { type?: string; state?: string; nominated?: boolean; localCandidateId?: string };
        if (pair.type === "candidate-pair" && pair.state === "succeeded" && pair.nominated) localId = pair.localCandidateId ?? null;
      });
      if (!localId) return;
      const cand = stats.get(localId) as unknown as { candidateType?: string } | undefined;
      if (cand?.candidateType) {
        const viaRelay = cand.candidateType === "relay";
        if (entry.viaRelay !== viaRelay) {
          entry.viaRelay = viaRelay;
          setPeerConnState(remoteId, { viaRelay });
        }
      }
    } catch {
      /* stats indisponíveis */
    }
  }, [setPeerConnState]);

  // Manda o meu estado a um peer: só a quem está na presença da voz (uma
  // oferta forjada abre conexão, mas não recebe nada).
  const sendLiveStateTo = useCallback((remoteId: string) => {
    const entry = pcsRef.current.get(remoteId);
    const ch = entry?.stateChannel;
    if (!entry || ch?.readyState !== "open" || !participantsRef.current.some((p) => p.peerId === remoteId)) return;
    try {
      ch.send(JSON.stringify({ t: "state", muted: mutedRef.current, deafened: deafenedRef.current, sharing: sharingRef.current, video: videoRef.current }));
      entry.stateSent = true;
    } catch {
      /* canal fechando */
    }
  }, []);

  const createPeer = useCallback(
    (remoteId: string, opts?: { recvOnly?: boolean }): PeerConn => {
      const existing = pcsRef.current.get(remoteId);
      if (existing) return existing;
      const pc = new RTCPeerConnection({
        // 1.0.14: STUN + TURN (relay) da VPS quando o servidor tem
        // LiveKit — sem relay, pares atrás de NATs restritivos nunca se
        // conectam (ex.: Allef ↔ Magri). Sem TURN, só o STUN (como antes).
        iceServers: iceServersRef.current,
      });
      const audioEl = document.createElement("audio");
      audioEl.autoplay = true;
      audioEl.muted = deafenedRef.current;
      applyOutputSink(audioEl);
      if (audioHostRef.current) audioHostRef.current.appendChild(audioEl);
      const entry: PeerConn = {
        pc,
        audioEl,
        makingOffer: false,
        polite: peerId > remoteId,
        micSender: null,
        joinedAt: participantsRef.current.find((p) => p.peerId === remoteId)?.joinedAt ?? null,
        stateChannel: null,
        stateSent: false,
        videoSender: null,
        screenAudioSender: null,
        screenStream: new MediaStream(),
        remoteStream: new MediaStream(),
        spectator: opts?.recvOnly ?? false,
        gain: null,
        volSource: null,
        iceRestartTimer: null,
        createdAt: Date.now(),
        lastOfferAt: null,
        viaRelay: null,
        hadFailure: false,
        peerName: "",
        micAttached: false,
        screenAttached: false,
        pendingIce: [],
        screenStreamId: null,
        remoteAudioOrigins: new Map(),
      };
      pcsRef.current.set(remoteId, entry);

      // Canal direto de estado (mudo, fone, tela, câmera). Só um lado cria,
      // e só depois de conectado: com o canal já na primeira oferta, o
      // rollback de uma colisão (dois entrando juntos) deixava a conexão
      // travada no Chrome. Versões antigas do app ignoram o canal e seguem
      // só com o heartbeat.
      const useStateChannel = (ch: RTCDataChannel) => {
        entry.stateChannel = ch;
        ch.onopen = () => sendLiveStateTo(remoteId);
        ch.onmessage = (ev) => {
          const live = parsePeerLiveState(ev.data);
          // Guarda mesmo que a pessoa ainda não esteja na minha lista de
          // presença: o estado só aparece para quem está nela.
          if (!live) return;
          peerLiveRef.current.set(remoteId, live);
          handleParticipantChangeRef.current?.(participantsRef.current);
        };
        if (ch.readyState === "open") sendLiveStateTo(remoteId);
      };
      pc.ondatachannel = (ev) => {
        if (ev.channel.label === "finfo-state") useStateChannel(ev.channel);
      };

      // Conexão morta (o outro lado fechou ou o ICE falhou de vez): limpa
      // a entrada para o próximo sync recriar do zero, em vez de segurar
      // uma conexão zumbi. "disconnected" no meio da sessão (troca de
      // rede/Wi-Fi, NAT) não é transitório para sempre: espera 5s e, se
      // não voltar sozinho, fecha também — o syncPeers (heartbeat) recria
      // a conexão e o áudio volta sem precisar sair e entrar na sala.
      pc.onconnectionstatechange = () => {
        refreshPeerConnState(remoteId);
        tuneMicSenders();
        if (pc.connectionState === "connected") {
          if (entry.iceRestartTimer) {
            window.clearTimeout(entry.iceRestartTimer);
            entry.iceRestartTimer = null;
          }
          void refreshViaRelay(remoteId);
          if (!entry.polite && !entry.stateChannel) {
            try {
              useStateChannel(pc.createDataChannel("finfo-state"));
            } catch {
              /* sem canal direto: o heartbeat cobre */
            }
          }
        } else if (pc.connectionState === "failed" || pc.connectionState === "closed") {
          entry.hadFailure = true;
          // Reconexão imediata (1.0.14): não espera o próximo heartbeat
          // (até 4 s) — o syncPeers recria o peer do zero (nova coleta
          // ICE, com relay) e re-oferece. Limitada a 1 tentativa a cada
          // 10 s por peer; o watchdog do heartbeat continua como
          // retaguarda. Sem isto, um par que falha no ICE (ex.: Allef ↔
          // Magri) só voltava no próximo ciclo — e sem TURN, nunca.
          const now = Date.now();
          const lastRetry = failRetryAtRef.current.get(remoteId) ?? 0;
          if (now - lastRetry > 10000) {
            failRetryAtRef.current.set(remoteId, now);
            window.setTimeout(() => {
              if (roomRef.current && syncPeersRef.current) syncPeersRef.current(participantsRef.current);
            }, 500);
          }
          if (pcsRef.current.get(remoteId) === entry) closePeer(remoteId);
        } else if (pc.connectionState === "disconnected") {
          entry.hadFailure = true;
          if (entry.iceRestartTimer) window.clearTimeout(entry.iceRestartTimer);
          entry.iceRestartTimer = window.setTimeout(() => {
            entry.iceRestartTimer = null;
            if (pcsRef.current.get(remoteId) === entry && entry.pc.connectionState === "disconnected") {
              closePeer(remoteId);
            }
          }, 5000);
        }
      };

      // Estado ICE para o diagnóstico (1.0.14): "checking" prolongado ou
      // "failed" aqui é o sintoma visível do par que não conecta.
      pc.oniceconnectionstatechange = () => {
        refreshPeerConnState(remoteId);
      };

      // A mídia NÃO é anexada aqui: ver attachMedia (1.0.7.1).
      const sigRoom = () => roomRef.current ?? spectateRoomRef.current;
      pc.onicecandidate = (ev) => {
        const sig = sigRoom();
        if (ev.candidate && sig) {
          void sendSignal(sig, { toPeer: remoteId, kind: "ice", payload: JSON.stringify(ev.candidate.toJSON()) }).catch(() => undefined);
        }
      };
      pc.ontrack = (ev) => {
        const track = ev.track;
        // Baixa latência no lado que recebe. Voz: buffer de jitter alvo
        // de ~20 ms — pequeno o bastante para não pesar no delay, sem
        // forçar 0 (buffer zero picota em conexão instável). Tela
        // (vídeo e áudio do sistema): como antes, sem buffer extra.
        // Feature-detect com fallback silencioso onde a API não existe.
        const tuneReceiver = (voice: boolean) => {
          try {
            const receiver = ev.receiver as RTCRtpReceiver & { playoutDelayHint?: number; jitterBufferTarget?: number };
            if (voice) {
              if ("jitterBufferTarget" in receiver) receiver.jitterBufferTarget = 20;
              receiver.playoutDelayHint = 0.02;
            } else {
              receiver.playoutDelayHint = 0;
              receiver.jitterBufferTarget = 0;
            }
          } catch {
            /* hint unsupported */
          }
        };
        // Áudio do microfone e áudio da tela chegam na mesma conexão:
        // quem transmite agrupa o áudio da tela no mesmo stream do
        // vídeo (addTrack com o stream da tela); o microfone vem no
        // stream só dele. O stream que acompanha a faixa denuncia qual
        // é: com faixa de vídeo junto, é áudio do sistema da tela — vai
        // para o <video> da tela, não para o áudio da voz (senão tocava
        // duas vezes: no <video> e no <audio> da voz, e ainda passava
        // pelo ganho do volume individual da pessoa).
        if (track.kind === "audio") {
          const originStreamId = ev.streams[0]?.id ?? "";
          // 1.0.7.1b: o áudio da tela pode chegar ANTES do vídeo (a ordem
          // do ontrack não é garantida) — nesse caso o stream ainda não
          // tem a faixa de vídeo e o áudio cairia na voz para sempre.
          // Se o id do stream for o da tela (já vista), é áudio de tela
          // mesmo sem vídeo junto; senão guarda a origem para a
          // reclassificação quando o vídeo chegar.
          const isScreenAudio =
            (ev.streams[0]?.getVideoTracks().length ?? 0) > 0 ||
            (entry.screenStreamId !== null && originStreamId === entry.screenStreamId);
          if (isScreenAudio) {
            tuneReceiver(false);
            entry.screenStream.addTrack(track);
            track.onended = () => {
              try { entry.screenStream.removeTrack(track); } catch { /* ignore */ }
            };
          } else {
            // Áudio de voz (o da tela que chega antes do vídeo também
            // cai aqui e ganha 20 ms — inofensivo, e ajuda a sincronia
            // quando ele é reclassificado para a tela).
            tuneReceiver(true);
            entry.remoteStream.addTrack(track);
            entry.remoteAudioOrigins.set(track.id, originStreamId);
            audioEl.srcObject = entry.remoteStream;
            // Não basta confiar no autoplay (ver playRemote): dá o play de
            // verdade quando a faixa remota chega.
            playRemote(entry);
            // A faixa chegou: reaplica o volume desta pessoa — acima de
            // 100% o grafo de amplificação só pode ser criado agora, com
            // a faixa no stream (o syncPeers roda antes do ontrack).
            if (entry.peerName) applyPeerVolume(entry, entry.peerName);
          }
        } else if (track.kind === "video") {
          tuneReceiver(false);
          const videoStreamId = ev.streams[0]?.id ?? "";
          entry.screenStreamId = videoStreamId;
          // Reclassifica o áudio da tela que chegou antes do vídeo:
          // estava na voz (com volume/mudo de voz), move para a tela.
          for (const at of Array.from(entry.remoteStream.getAudioTracks())) {
            if (entry.remoteAudioOrigins.get(at.id) === videoStreamId) {
              try { entry.remoteStream.removeTrack(at); } catch { /* ignore */ }
              entry.remoteAudioOrigins.delete(at.id);
              entry.screenStream.addTrack(at);
              at.onended = () => {
                try { entry.screenStream.removeTrack(at); } catch { /* ignore */ }
              };
            }
          }
          entry.screenStream.addTrack(track);
          // 1.0.7: a tela entra na LISTA de telas ativas (não num slot
          // único) — com 2+ transmitindo, todas ficam disponíveis e o
          // palco deixa escolher qual assistir, mesmo transmitindo.
          addRemoteScreen(remoteId, entry.screenStream);
          track.onended = () => removeRemoteScreen(remoteId);
        }
      };
      pc.onnegotiationneeded = async () => {
        const sig = sigRoom();
        if (!sig) return;
        // Oferta remota sendo respondida (handleSignal): o setLocalDescription
        // de lá é o dono da resposta — criar uma oferta aqui no meio faria
        // as duas chamadas brigarem e a oferta remota cairia. O evento
        // dispara de novo quando voltar a "stable".
        if (pc.signalingState !== "stable") return;
        try {
          entry.makingOffer = true;
          await applyLocalDescription(entry);
          if (pc.localDescription) {
            entry.lastOfferAt = Date.now();
            await sendSignal(sig, { toPeer: remoteId, kind: "offer", payload: JSON.stringify(pc.localDescription) });
          }
        } catch {
          /* retried on next negotiation */
        } finally {
          entry.makingOffer = false;
        }
      };
      return entry;
    },
    [addRemoteScreen, applyLocalDescription, applyOutputSink, applyPeerVolume, closePeer, peerId, playRemote, refreshPeerConnState, refreshViaRelay, removeRemoteScreen, sendLiveStateTo],
  );

  // 1.0.7.1 — anexa microfone/tela a uma conexão EXISTENTE, só para peers
  // autenticados: antes, o createPeer anexava o microfone a QUALQUER
  // conexão criada por uma oferta recebida, então um membro do grupo
  // podia forjar uma oferta e ouvir o microfone de outro sem ele saber
  // (o syncPeers fechava a conexão em até 4 s, mas bastava re-ofertar).
  // O espectador recebe só vídeo + áudio da tela, nunca o microfone.
  const attachMedia = useCallback((entry: PeerConn, opts: { mic: boolean; screen: boolean }) => {
    // Espectador (só assiste, fora da voz) nunca publica microfone na
    // conexão da stream — defesa em profundidade além do token SFU
    // canPublish:false e da oferta recvonly do P2P. Microfone só existe
    // dentro do canal de voz (roomRef), separado da transmissão.
    if (opts.mic && entry.spectator) opts = { ...opts, mic: false };
    if (opts.mic && !roomRef.current) opts = { ...opts, mic: false };
    if (opts.mic && !entry.micAttached) {
      const local = localStreamRef.current;
      if (local) {
        for (const track of local.getAudioTracks()) entry.micSender = entry.pc.addTrack(track, local);
        entry.micAttached = true;
      }
    }
    if (opts.screen && !entry.screenAttached) {
      const stream = screenStreamRef.current;
      if (stream) {
        // Hold do último quadro ativo? O peer novo recebe a faixa do
        // canvas (quadro congelado), não a faixa crua (preta).
        const vt = holdTrackRef.current ?? stream.getVideoTracks()[0];
        if (vt) {
          entry.videoSender = entry.pc.addTrack(vt, stream);
          const sender = entry.videoSender;
          const tier = SHARE_TIERS[shareTierRef.current] ?? SHARE_TIERS[SHARE_START_TIER];
          queueMicrotask(() => {
            try {
              const params = sender.getParameters();
              params.degradationPreference = shareDegradation(shareQualityChoiceRef.current);
              params.encodings = [{ maxBitrate: tier.bitrate, maxFramerate: tier.fps, scaleResolutionDownBy: 1 }];
              void sender.setParameters(params);
            } catch {
              /* best-effort */
            }
          });
        }
        // Áudio do sistema da tela (quando a captura inclui): vai no
        // mesmo stream do vídeo, para o outro lado saber que é áudio
        // de tela — e não microfone.
        const at = stream.getAudioTracks()[0];
        if (at) {
          entry.screenAudioSender = entry.pc.addTrack(at, stream);
          // Bitrate alto para o áudio da tela (1.0.13): o Opus padrão
          // do WebRTC fica em ~32 kbps e soa abafado — 256 kbps deixa
          // música e efeitos limpos. O estéreo vem do SDP (tuneVoiceOpusSdp).
          const audioSender = entry.screenAudioSender;
          queueMicrotask(() => {
            try {
              const params = audioSender.getParameters();
              params.encodings = [{ maxBitrate: 256000 }];
              void audioSender.setParameters(params);
            } catch {
              /* best-effort */
            }
          });
        }
        entry.screenAttached = true;
      }
    }
  }, []);

  // Sinalização WebRTC (oferta/resposta/ICE) de uma sala. A sala vem por
  // parâmetro porque o espectador sinaliza sem estar na voz (roomRef null).
  // O corpo é handleSignalInner; o handleSignal público serializa por
  // peer (ver signalQueueRef) — nunca chame o inner direto.
  const handleSignalInner = useCallback(
    async (roomId: string, fromPeer: string, kind: string, payload: string) => {
      // 1.0.7.1b: sinal de uma sala que já saímos (ou de antes do join):
      // descarta — sem isto um sinal enfileirado antes do leave
      // recriava um peer fora de qualquer sala.
      if (roomRef.current !== roomId && spectateRoomRef.current !== roomId) return;
      const genAtStart = roomGenerationRef.current;
      // Sinais de controle dos menus (1.0.6): tratados ANTES de criar
      // PeerConnection — nenhum deles é oferta/resposta/ICE.
      if (kind === "move" || kind === "disconnect" || kind === "call-end") {
        // 1.0.7.1: só o servidor envia sinais de controle (fromPeer
        // "server", via moveVoiceUser/endCall) — um peer forjando um
        // "disconnect" derrubava outro da voz.
        if (fromPeer !== "server") return;
        if (kind === "call-end") {
          // O outro lado encerrou a chamada 1:1: o App fecha a UI da
          // chamada e sai da sala call-*.
          onCallEndRef.current?.();
          return;
        }
        // "move"/"disconnect" só valem dentro de uma chamada de voz.
        if (!roomRef.current) return;
        if (kind === "disconnect") {
          void leaveRef.current?.();
          return;
        }
        try {
          const to = (JSON.parse(payload) as { toRoomId?: string | null }).toRoomId ?? null;
          if (to === null) void leaveRef.current?.();
          else if (to !== roomRef.current) {
            // Mover para um palco: quem não é orador entra como
            // plateia (sem microfone) — o estado do palco diz quem
            // fala; sala comum entra com microfone, como antes.
            void (async () => {
              let audience = false;
              try {
                const st = await api.getStageState({ roomId: to, token: tokenRef.current ?? "" });
                audience = !st.amSpeaker;
              } catch {
                /* sala comum ou sem acesso ao palco: entra normal */
              }
              void joinRef.current?.(to, audience ? { audience: true } : undefined);
            })();
          }
        } catch {
          /* payload inválido; presença mantém a chamada consistente */
        }
        return;
      }
      const entry = createPeer(fromPeer);
      const pc = entry.pc;
      try {
        if (kind === "offer" || kind === "answer") {
          const desc = JSON.parse(payload) as RTCSessionDescriptionInit;
          if (kind === "offer") {
            // Oferta só de vídeo (sem faixa de áudio) = espectador: marca
            // a conexão para o syncPeers não fechá-la enquanto
            // transmitimos tela para ele (ele não está na presença da voz).
            const isSpectatorOffer =
              (desc as RTCSessionDescriptionInit & { finfoSpectator?: boolean }).finfoSpectator === true ||
              !(desc.sdp ?? "").includes("m=audio");
            if (isSpectatorOffer) entry.spectator = true;
            // 1.0.7.1: a mídia só vai para quem está na presença da voz
            // (ou é espectador, que recebe só a tela). Antes, qualquer
            // oferta forjada criava uma conexão COM o nosso microfone.
            const inVoice = participantsRef.current.some((p) => p.peerId === fromPeer);
            if (inVoice) {
              attachMedia(entry, { mic: true, screen: sharingRef.current && !shareOnSfuRef.current });
            } else if (isSpectatorOffer) {
              attachMedia(entry, { mic: false, screen: sharingRef.current });
            } else {
              // Oferta de um peer que ainda não apareceu na nossa lista
              // de presença (race do join): confere no servidor — se ele
              // está na voz, anexa na hora; senão o syncPeers anexa no
              // próximo heartbeat (atraso de até ~4 s só nesse caso).
              try {
                const fresh = await api.voiceParticipants({ roomId, token: tokenRef.current ?? "" });
                if (fresh.participants.some((p) => p.peerId === fromPeer)) {
                  attachMedia(entry, { mic: true, screen: sharingRef.current && !shareOnSfuRef.current });
                }
              } catch {
                /* syncPeers resolve no próximo heartbeat */
              }
            }
            // 1.0.7.1b: a sala mudou enquanto o fetch rodava — descarta.
            if (roomGenerationRef.current !== genAtStart) return;
            const collision = entry.makingOffer || pc.signalingState === "have-local-offer";
            // Colisão de verdade: temos uma oferta local pendente (ou
            // criando uma). Em "have-remote-offer" NÃO há colisão — somos
            // nós que devemos responder; antes, o `!== "stable"` tratava
            // esse estado como colisão e o lado impolite descartava até o
            // reenvio do watchdog, travando a negociação até o pc morrer
            // (Bug 2: rejoin mudo por mais de 25 s no smoke).
            if (collision && !entry.polite) return;
            // Rollback só desfaz uma oferta local JÁ aplicada: se a nossa
            // oferta ainda está sendo criada (makingOffer, mas "stable"),
            // não há nada para desfazer — o rollback lançaria e a oferta
            // remota seria descartada em silêncio, travando a chamada.
            if (pc.signalingState === "have-local-offer") await pc.setLocalDescription({ type: "rollback" });
            await pc.setRemoteDescription(desc);
            // Drena os ICEs que chegaram antes da oferta (ver ramo ice).
            for (const c of entry.pendingIce.splice(0)) {
              try { await pc.addIceCandidate(c); } catch { /* stale */ }
            }
            await applyLocalDescription(entry);
            if (pc.localDescription) {
              await sendSignal(roomId, { toPeer: fromPeer, kind: "answer", payload: JSON.stringify(pc.localDescription) });
            }
          } else {
            if (pc.signalingState === "have-local-offer") {
              const tier = SHARE_TIERS[shareTierRef.current] ?? SHARE_TIERS[SHARE_START_TIER];
              const sdp = entry.videoSender ? withVideoStartBitrate(desc.sdp ?? "", startKbpsFor(tier.bitrate)) : desc.sdp;
              await pc.setRemoteDescription({ type: desc.type, sdp });
              // Drena os ICEs que chegaram antes da resposta.
              for (const c of entry.pendingIce.splice(0)) {
                try { await pc.addIceCandidate(c); } catch { /* stale */ }
              }
            }
          }
        } else if (kind === "ice") {
          const cand = JSON.parse(payload) as RTCIceCandidateInit;
          if (!pc.remoteDescription) {
            // 1.0.7.1b: o POST do ICE pode passar o da oferta na rede —
            // sem remoteDescription o addIceCandidate lança e o candidato
            // se perde para sempre. Guarda e drena após o
            // setRemoteDescription (ramos offer/answer acima).
            if (entry.pendingIce.length < 100) entry.pendingIce.push(cand);
          } else {
            await pc.addIceCandidate(cand);
          }
        }
      } catch {
        /* stale signal; presence polling keeps the call consistent */
      }
    },
    [applyLocalDescription, attachMedia, createPeer, peerId],
  );

  // Fila por peer (1.0.7): enfileira os sinais de cada peer em ordem de
  // chegada e só processa o próximo quando o anterior termina. Sinais de
  // controle (move/disconnect/call-end) passam pela mesma fila — são
  // rápidos e não travam nada (não aguardam join/leave).
  const handleSignal = useCallback(
    (roomId: string, fromPeer: string, kind: string, payload: string) => {
      // 1.0.7.1b: a geração é capturada no enfileiramento — sinais de
      // antes de um leave/join não executam nem depois do teardown.
      const gen = roomGenerationRef.current;
      const prev = signalQueueRef.current.get(fromPeer) ?? Promise.resolve();
      const next = prev
        .then(() => {
          if (roomGenerationRef.current !== gen) return;
          return handleSignalInner(roomId, fromPeer, kind, payload);
        })
        .catch(() => undefined);
      signalQueueRef.current.set(fromPeer, next);
      void next.then(() => {
        if (signalQueueRef.current.get(fromPeer) === next) signalQueueRef.current.delete(fromPeer);
      });
    },
    [handleSignalInner],
  );

  const syncPeers = useCallback(
    (list: Participant[], opts?: { create?: boolean }) => {
      const others = list.filter((p) => p.peerId !== peerId);
      for (const p of others) {
        // Quem acabou de chegar é que oferta. Só crio a conexão daqui se a
        // oferta dele não vier.
        const waitOffer = opts?.create === false || Date.now() - (arrivedAtRef.current.get(p.peerId) ?? 0) < 2500;
        if (waitOffer && !pcsRef.current.has(p.peerId)) continue;
        const entry = createPeer(p.peerId);
        entry.spectator = false;
        entry.joinedAt ??= p.joinedAt ?? null;
        // 1.0.7.1: a mídia vai para quem está na presença da voz — aqui
        // o peer é conhecido (está na lista), então anexa na hora.
        // Transmitindo pelo SFU, a tela NÃO vai também pela malha: eram
        // dois envios (mais um por amigo na sala) disputando a mesma
        // conexão, e o P2P ainda sobrepunha a imagem do SFU.
        attachMedia(entry, { mic: true, screen: sharingRef.current && !shareOnSfuRef.current });
        applyPeerVolume(entry, p.displayName);
        // O canal abriu antes de a pessoa aparecer na lista: manda agora.
        if (!entry.stateSent) sendLiveStateTo(p.peerId);
      }
      for (const remoteId of Array.from(pcsRef.current.keys())) {
        const entry = pcsRef.current.get(remoteId);
        // Espectador de tela não aparece na presença da voz: não fecha a
        // conexão dele enquanto estivermos transmitindo tela para ele.
        // Quando a transmissão acaba (sem videoSender), o próximo sync
        // limpa a conexão.
        if (!others.some((p) => p.peerId === remoteId) && !(entry?.spectator && entry.videoSender)) closePeer(remoteId);
      }
    },
    [applyPeerVolume, attachMedia, closePeer, createPeer, peerId, sendLiveStateTo],
  );

  // Aplica uma lista de presença vinda do servidor (entrada, heartbeat ou
  // aviso na hora). Devolve false se ela é mais velha que a já aplicada:
  // uma resposta atrasada fecharia a conexão de quem acabou de entrar.
  const applyPresence = useCallback(
    (res: Omit<VoicePresence, "present">, source: "join" | "beat" | "push") => {
      if (res.presenceSeq !== undefined) {
        if (res.presenceSeq < presenceSeqRef.current) return false;
        presenceSeqRef.current = res.presenceSeq;
      }
      const known = prevParticipantsRef.current;
      if (source === "join" || !known) arrivedAtRef.current.clear();
      for (const p of res.participants) {
        const entry = pcsRef.current.get(p.peerId);
        const cameBack = Boolean(entry?.joinedAt && p.joinedAt && entry.joinedAt !== p.joinedAt);
        // Saiu e voltou: a conexão antiga morreu do outro lado, e a oferta
        // nova não pode cair nela.
        if (cameBack) closePeer(p.peerId);
        if (source !== "join" && known && (cameBack || !known.some((k) => k.peerId === p.peerId))) {
          arrivedAtRef.current.set(p.peerId, Date.now());
        }
      }
      handleParticipantChange(res.participants);
      setVoiceStartedAt(res.startedAt);
      syncPeers(res.participants, { create: source !== "push" });
      maybeJoinLkWatch(res.participants);
      return true;
    },
    [closePeer, handleParticipantChange, maybeJoinLkWatch, syncPeers],
  );

  // Espelho do syncPeers (ver createPeer): a reconexão imediata após
  // falha usa este ref para não criar dependência circular.
  useEffect(() => {
    syncPeersRef.current = syncPeers;
  }, [syncPeers]);

  // Re-oferece para um peer cuja negociação travou (1.0.7): usado pelo
  // watchdog do heartbeat. Só quando o sinal está "stable" (nada em
  // voo) e a conexão nunca conectou — recriar oferta com sinalização
  // estável é seguro; o outro lado responde como a uma oferta normal.
  const renegotiatePeer = useCallback(
    async (remoteId: string) => {
      const entry = pcsRef.current.get(remoteId);
      if (!entry) return;
      const pc = entry.pc;
      if (pc.signalingState !== "stable" || entry.makingOffer) return;
      const sig = roomRef.current ?? spectateRoomRef.current;
      if (!sig) return;
      try {
        entry.makingOffer = true;
        entry.lastOfferAt = Date.now();
        // 1.0.14: peer que já falhou re-oferece com ICE restart — força
        // nova coleta de candidatos (inclui o relay TURN) em vez de
        // reutilizar os candidatos que falharam.
        if (entry.hadFailure) {
          await applyLocalDescription(entry, { iceRestart: true });
          entry.hadFailure = false;
        } else {
          await applyLocalDescription(entry);
        }
        if (pc.localDescription) {
          await sendSignal(sig, { toPeer: remoteId, kind: "offer", payload: JSON.stringify(pc.localDescription) });
        }
      } catch {
        /* próximo ciclo tenta de novo */
      } finally {
        entry.makingOffer = false;
      }
    },
    [applyLocalDescription, peerId],
  );

  // Reenvia a oferta local que nunca foi respondida (1.0.7): quando os
  // dois lados ofertam ao mesmo tempo e as duas ofertas caem (colisão
  // nos dois sentidos), os dois ficam em "have-local-offer" esperando
  // uma resposta que nunca chega. Reenviar dá ao lado educado
  // (polite) uma segunda chance de responder — e é ele quem desfaz o
  // impasse com o rollback. Sem isto o peer ficava mudo para sempre.
  const resendOffer = useCallback(
    async (remoteId: string) => {
      const entry = pcsRef.current.get(remoteId);
      if (!entry || !entry.pc.localDescription) return;
      const sig = roomRef.current ?? spectateRoomRef.current;
      if (!sig) return;
      entry.lastOfferAt = Date.now();
      try {
        await sendSignal(sig, { toPeer: remoteId, kind: "offer", payload: JSON.stringify(entry.pc.localDescription) });
      } catch {
        /* próximo ciclo tenta de novo */
      }
    },
    [peerId],
  );

  // Para de transmitir (só a nossa tela). No SFU isto despublica a tela e
  // a sala continua aberta para assistir aos outros; no P2P remove o
  // remetente de vídeo de cada conexão.
  const stopShareInternal = useCallback(() => {
    // No SFU, isto despublica a tela (o SDK para a faixa de captura); a
    // sala SFU continua aberta para assistir aos outros.
    if (lkRef.current) void lkRef.current.stopShare();
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    setLocalScreenStream(null);
    pcsRef.current.forEach((entry) => {
      if (entry.videoSender) {
        try {
          entry.pc.removeTrack(entry.videoSender);
        } catch {
          /* already closed */
        }
        entry.videoSender = null;
      }
      // 1.0.7.1: o áudio da tela também saía do sender — antes só o
      // vídeo era removido e o sender de áudio morto acumulava a cada
      // ciclo de transmitir/parar.
      if (entry.screenAudioSender) {
        try {
          entry.pc.removeTrack(entry.screenAudioSender);
        } catch {
          /* already closed */
        }
        entry.screenAudioSender = null;
      }
      entry.screenAttached = false;
    });
    sharingRef.current = false;
    shareOnSfuRef.current = false;
    setSharing(false);
    setShareQuality(null);
    shareTierRef.current = SHARE_START_TIER;
    shareGoodStreakRef.current = 0;
    shareStatsRef.current.clear();
    // Go Live: zera o estado da transmissão (espectadores, hold, fonte).
    setShareViewers(0);
    setShareHeld(false);
    shareHeldRef.current = false;
    hidePreviewRef.current = false;
    setShareSourceKindBoth(null);
    // Parei de transmitir: se outro transmite, a tela dele assume o
    // palco sozinha (antes o palco ficava sem tela até o refetch).
    refreshEffectiveRemoteScreen();
  }, [refreshEffectiveRemoteScreen]);

  // Tears down the current room's call state. With stopMic=false the local
  // microphone stream stays alive, so switching rooms never re-prompts.
  // With keepScreen=true (sair da voz assistindo a uma tela), a tela
  // remota continua: nossa transmissão para (não dá para transmitir fora
  // da voz), mas a conexão com quem transmite e a sala SFU ficam vivas e
  // viramos espectadores daquela sala.
  const teardownRoom = useCallback(
    async (stopMic: boolean, keepScreen = false, leaveServer = true) => {
      // 1.0.7.1b: nova geração + fila limpa — sinais enfileirados antes
      // da saída não podem executar depois (recriariam um peer).
      roomGenerationRef.current += 1;
      signalQueueRef.current.clear();
      const roomId = roomRef.current;
      roomRef.current = null;
      setVoiceRoomId(null);
      setVoiceReadyRoomId(null);
      // Plateia de palco (1.0.16 — Pacote 9, P1-3): sair da voz limpa
      // o modo plateia (o próximo join decide de novo).
      setAudience(false);
      audienceRef.current = false;
      prevParticipantsRef.current = null;
      participantsRef.current = [];
      setParticipants([]);
      setVoiceStartedAt(null);
      speaking.set(new Set());
      if (keepScreen) {
        // Para a NOSSA tela (se estávamos transmitindo), mas mantém a
        // tela remota, a conexão P2P com quem transmite e a sala SFU.
        if (sharingRef.current) stopShareInternal();
        // A câmera é da chamada: saiu da voz, desliga. Antes ela seguia
        // ligada e enviando para quem ficou na sala.
        if (videoRef.current) stopVideoInternal();
        // 1.0.7.1b: mantém TODOS os peers com tela no ar, não só o da
        // tela efetiva — com 2+ transmissores as outras telas sumiam e
        // só voltavam até 4 s depois pela reconciliação.
        const keepers = new Set(remoteScreensRef.current.keys());
        for (const remoteId of Array.from(pcsRef.current.keys())) {
          if (!keepers.has(remoteId)) closePeer(remoteId);
        }
        spectateRoomRef.current = roomId;
        setSpectateRoomId(roomId);
        spectatingRef.current = true;
        setSpectating(true);
      } else {
        if (videoRef.current) stopVideoInternal();
        setSharing(false);
        sharingRef.current = false;
        shareOnSfuRef.current = false;
        if (screenStreamRef.current) {
          screenStreamRef.current.getTracks().forEach((t) => t.stop());
          screenStreamRef.current = null;
        }
        setLocalScreenStream(null);
        clearRemoteScreens();
        setShareQuality(null);
        if (lkRef.current) {
          const lk = lkRef.current;
          lkRef.current = null;
          lkRoomRef.current = null;
          void lk.disconnect();
        }
        shareTierRef.current = SHARE_START_TIER;
        shareGoodStreakRef.current = 0;
        shareStatsRef.current.clear();
        for (const remoteId of Array.from(pcsRef.current.keys())) closePeer(remoteId);
        spectatingRef.current = false;
        setSpectating(false);
        spectateRoomRef.current = null;
        setSpectateRoomId(null);
        // 1.0.7.1b: NÃO zera mais o lastSignalRef — voltar a 0 fazia o
        // primeiro poll do rejoin reprocessar até 100 sinais antigos
        // (ofertas/ICE obsoletos). O join avança o cursor (prime) e o
        // cursor sobrevive ao teardown.
      }
      if (stopMic && localStreamRef.current) {
        stopLocalMic();
        stopMicMeter();
      }
      // 1.0.7.1: quando a presença já sumiu no servidor (present:false
      // no heartbeat), não há leave para avisar — e chamar o voiceLeave
      // apagaria sinais pendentes (ex. o move que chegou junto).
      if (roomId && leaveServer) {
        // Se a rede falhar, a presença expira sozinha.
        const done = api.voiceLeave({ roomId, peerId, token: tokenRef.current ?? "" }).catch(() => undefined);
        leavingRef.current = { roomId, done };
        await done;
      }
    },
    [clearRemoteScreens, closePeer, peerId, stopLocalMic, stopShareInternal],
  );

  const leave = useCallback(async () => {
    nextJoinRef.current = null;
    // Sair da voz com uma tela remota no ar: vira espectador em vez de
    // matar a transmissão — o microfone e a presença acabam, a tela fica.
    // 1.0.7.1b: a lista crua (remoteScreensRef), não a tela efetiva —
    // transmitindo, a efetiva é null (o palco mostra a minha prévia) e
    // o leave fazia teardown total mesmo com outro transmitindo.
    if (remoteScreensRef.current.size > 0) {
      await teardownRoom(true, true);
      return;
    }
    await teardownRoom(true);
  }, [teardownRoom]);

  // Para de assistir (modo espectador): fecha a conexão com quem
  // transmitia e, se não estivermos na voz, sai da sala de tela do SFU.
  // Não toca no microfone nem na chamada de voz.
  const stopWatching = useCallback(() => {
    if (!spectatingRef.current) return;
    // 1.0.7.1b: nova geração + fila limpa (mesmo motivo do teardownRoom).
    roomGenerationRef.current += 1;
    signalQueueRef.current.clear();
    spectatingRef.current = false;
    setSpectating(false);
    spectateRoomRef.current = null;
    setSpectateRoomId(null);
    clearRemoteScreens();
    for (const remoteId of Array.from(pcsRef.current.keys())) closePeer(remoteId);
    if (!roomRef.current && lkRef.current) {
      const lk = lkRef.current;
      lkRef.current = null;
      lkRoomRef.current = null;
      void lk.disconnect();
    }
  }, [clearRemoteScreens, closePeer]);

  // Meta da transmissão remota (data channel do SFU): guarda viewers/
  // held/hidePreview por peer e impõe o teto de 50 espectadores para
  // QUEM ACABOU DE ENTRAR — se a meta chega com mais de 50 e comecei a
  // assistir há menos de 10 s, sou o 51º e saio com aviso. Quem já
  // assistia antes do teto estourar não é expulso. No P2P não há meta:
  // o teto só vale no SFU (limitação documentada).
  const handleScreenMeta = useCallback(
    (peerIdArg: string, meta: ScreenMeta) => {
      const next: RemoteStreamMeta = {
        viewers: meta.viewers,
        held: meta.held,
        hidePreview: meta.hidePreview,
        heldLocal: remoteStreamMetaRef.current[peerIdArg]?.heldLocal,
        // Layout da tela de voz (1.0.20): qualidade/fonte/áudio do
        // transmissor alimentam a linha ao vivo do topo.
        resolution: meta.resolution,
        fps: meta.fps,
        sourceKind: meta.sourceKind,
        audio: meta.audio,
      };
      remoteStreamMetaRef.current = { ...remoteStreamMetaRef.current, [peerIdArg]: next };
      setRemoteStreamMeta(remoteStreamMetaRef.current);
      if (
        meta.viewers > MAX_STREAM_VIEWERS &&
        spectatingRef.current &&
        remoteScreensRef.current.has(peerIdArg) &&
        Date.now() - spectateStartedAtRef.current < 10_000
      ) {
        notify("Esta transmissão já tem 50 espectadores — o limite do Go Live. Tente de novo mais tarde.");
        stopWatching();
      }
    },
    [notify, stopWatching],
  );
  useEffect(() => {
    handleScreenMetaRef.current = handleScreenMeta;
  }, [handleScreenMeta]);

  // Go Live — watchdog local do espectador: marca `heldLocal` na meta de
  // um peer sem tocar nos campos vindos do data channel (viewers/held/
  // hidePreview do transmissor). Usado pelo palco para mostrar a faixa
  // "Transmissão pausada" quando o vídeo remoto congela.
  const setRemoteStreamHeld = useCallback((peerIdArg: string, heldLocal: boolean) => {
    const cur = remoteStreamMetaRef.current[peerIdArg];
    if ((cur?.heldLocal ?? false) === heldLocal) return;
    const next: RemoteStreamMeta = {
      viewers: cur?.viewers ?? 0,
      held: cur?.held ?? false,
      hidePreview: cur?.hidePreview ?? false,
      heldLocal,
      resolution: cur?.resolution,
      fps: cur?.fps,
      sourceKind: cur?.sourceKind,
      audio: cur?.audio,
    };
    remoteStreamMetaRef.current = { ...remoteStreamMetaRef.current, [peerIdArg]: next };
    setRemoteStreamMeta(remoteStreamMetaRef.current);
  }, []);

  // Abre a conexão só-de-vídeo de espectador com UM transmissor (P2P):
  // oferta sem áudio, sem mandar microfone nem tela. Usada pelo
  // watchScreen e pela reconciliação de espectador (1.0.7) — antes o
  // espectador só conectava em quem já transmitia na hora do clique; um
  // segundo transmissor nunca aparecia para ele.
  const connectSpectatorTo = useCallback(
    async (roomId: string, sharerPeerId: string) => {
      try {
        const entry = createPeer(sharerPeerId, { recvOnly: true });
        if (entry.pc.signalingState !== "stable") return;
        // 1.0.7.1b: marca makingOffer ANTES do createOffer — sem isto
        // uma oferta remota no meio do createOffer/setLocalDescription
        // não era detectada como colisão e uma das duas operações
        // lançava, perdendo a oferta sem recuperação (o watchdog só
        // existe no heartbeat da voz).
        entry.makingOffer = true;
        entry.lastOfferAt = Date.now();
        try {
          const offer = await entry.pc.createOffer({ offerToReceiveVideo: true, offerToReceiveAudio: true });
          await entry.pc.setLocalDescription(offer);
          if (entry.pc.localDescription) {
            // Marcador de espectador: a oferta agora tem m=audio
            // (recvonly, para o áudio da tela) mas NENHUMA faixa de
            // microfone é anexada — quem transmite responde só com
            // vídeo + áudio da fonte compartilhada.
            await sendSignal(roomId, { toPeer: sharerPeerId, kind: "offer", payload: JSON.stringify({ ...entry.pc.localDescription, finfoSpectator: true }) });
          }
        } finally {
          entry.makingOffer = false;
        }
      } catch {
        /* sem transmissor no momento; o palco mostra o botão de novo */
      }
    },
    [createPeer, peerId],
  );

  // Assistir à tela de uma sala SEM entrar na voz (modo espectador).
  // LiveKit: entra na sala de tela só para assistir (o join do SFU nunca
  // publica nada por si só — a tela chega por TrackSubscribed). P2P: abre
  // uma conexão só de vídeo com CADA transmissor da sala (antes só o
  // primeiro) e passa a ouvir a sinalização da sala.
  const watchScreen = useCallback(async (roomId: string) => {
    if (roomRef.current) return; // na voz, o palco já mostra a tela
    if (spectatingRef.current && spectateRoomRef.current === roomId) return;
    if (spectatingRef.current) stopWatching();
    spectateRoomRef.current = roomId;
    setSpectateRoomId(roomId);
    spectatingRef.current = true;
    spectateStartedAtRef.current = Date.now();
    setSpectating(true);
    if (lkConfigRef.current.configured) {
      try {
        // Teto de 50 espectadores (SFU): a meta de cada transmissor
        // chega pelo data channel e o handleScreenMeta barra quem entrou
        // por último quando passa de 50.
        if (await ensureLkRoom(roomId)) return;
      } catch {
        /* cai para o P2P */
      }
    }
    try {
      const res = await api.voiceParticipants({ roomId, token: tokenRef.current ?? "" });
      const sharers = res.participants.filter((p) => p.sharing && p.peerId !== peerId);
      for (const sharer of sharers) {
        // Teto de 50 (P2P, quando a meta já é conhecida): não conecta
        // num transmissor que já tem 50 espectadores.
        if ((remoteStreamMetaRef.current[sharer.peerId]?.viewers ?? 0) >= MAX_STREAM_VIEWERS) {
          notify(`A transmissão de ${sharer.displayName} já tem 50 espectadores — o limite do Go Live.`);
          continue;
        }
        await connectSpectatorTo(roomId, sharer.peerId);
      }
    } catch {
      /* ninguém transmitindo no momento; o palco mostra o botão de novo */
    }
  }, [connectSpectatorTo, ensureLkRoom, notify, peerId, stopWatching]);

  // Requests the microphone as a sweep of strategies, not a single attempt.
  // The old code only retried on OverconstrainedError, so when Chrome
  // rejected the first (processed-audio) request with NotAllowedError —
  // which is what it does when the *default* capture device can't be opened
  // (Bluetooth headset off, virtual/disconnected default mic), even with the
  // site permission granted — the plain request and every other physical
  // microphone were never tried and the user got a permission lecture for a
  // device problem. Now: selected device first, then the default device
  // (processed, then plain), then EVERY other audio input by exact
  // deviceId. Only when all of them fail do we show an error, and that
  // error is written from Chrome's real permission state plus the raw
  // error name/message, so a granted-but-broken capture no longer reads as
  // "permission denied".
  const acquireMic = useCallback(async (): Promise<MediaStream | null> => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicError(
        "Este navegador não liberou o acesso ao microfone nesta janela. Abra o FinFo no Chrome ou no Edge no desktop (página segura, HTTPS) e tente de novo.",
      );
      setMicDetail(null);
      return null;
    }
    let permState: string | null = null;
    try {
      const status = await navigator.permissions.query({ name: "microphone" as PermissionName });
      permState = status.state;
    } catch {
      /* permissions API unavailable; error copy falls back to generic */
    }
    // Supressão por modo: só o "webrtc" liga o noiseSuppression do
    // Chromium. No "rnnoise" ele fica FALSE de propósito — quem
    // suprime é a rede neural na cadeia, e empilhar os dois corta a
    // voz. Eco e ganho continuam no WebRTC nos três modos.
    const processed: MediaTrackConstraints = {
      echoCancellation: true,
      noiseSuppression: noiseModeRef.current === "webrtc",
      autoGainControl: true,
      channelCount: 1,
    };
    const attempts: MediaStreamConstraints[] = [];
    const selected = selectedMicRef.current;
    if (selected) {
      attempts.push({ audio: { deviceId: { exact: selected }, ...processed } });
      attempts.push({ audio: { deviceId: { exact: selected } } });
    }
    attempts.push({ audio: processed });
    attempts.push({ audio: true });
    let lastError: unknown = null;
    let swept = false;
    for (let i = 0; ; i += 1) {
      // Só lista os outros microfones se os primeiros não abrirem: listar
      // antes atrasava toda entrada na voz.
      if (i >= attempts.length && !swept) {
        swept = true;
        for (const d of await refreshMicDevices()) {
          if (!d.deviceId || d.deviceId === "default" || d.deviceId === selected) continue;
          attempts.push({ audio: { deviceId: { exact: d.deviceId } } });
        }
      }
      const constraints = attempts[i];
      if (!constraints) break;
      try {
        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        if (stream.getAudioTracks().length === 0) {
          stream.getTracks().forEach((t) => t.stop());
          throw new DOMException("Nenhuma faixa de áudio foi entregue.", "NotFoundError");
        }
        // O caminho de fallback (audio: true / só deviceId) pode ter
        // aberto com o noiseSuppression padrão do navegador ligado —
        // reaplica o modo escolhido na faixa que realmente abriu.
        const openedTrack = stream.getAudioTracks()[0];
        if (openedTrack) {
          void openedTrack
            .applyConstraints({ noiseSuppression: noiseModeRef.current === "webrtc" })
            .catch(() => undefined);
        }
        setMicError(null);
        setMicDetail(null);
        // Remember which physical microphone actually opened, so the next
        // join goes straight to it and the selector shows the truth.
        const actualId = stream.getAudioTracks()[0]?.getSettings().deviceId;
        if (actualId && actualId !== selectedMicRef.current) {
          selectedMicRef.current = actualId;
          setSelectedMicId(actualId);
          try {
            localStorage.setItem("tracfe_mic_device", actualId);
          } catch {
            /* best-effort */
          }
        }
        void refreshMicDevices();
        return stream;
      } catch (e) {
        // Any failure just moves to the next strategy: a device that
        // refuses processed audio may accept plain audio, and a broken
        // default device says nothing about the other microphones.
        lastError = e;
      }
    }
    const err = lastError as { name?: string; message?: string } | null;
    setMicDetail(
      err?.name || err?.message
        ? `Detalhe técnico do Chrome: ${err?.name ?? "Erro"}${err?.message ? ` — ${err.message}` : ""}${permState ? ` · Permissão do site no Chrome: ${permState === "granted" ? "liberada" : permState}` : ""}`
        : null,
    );
    setMicError(describeMicError(lastError, permState));
    notify("O microfone não ativou. Veja o aviso na barra de voz para resolver.");
    return null;
  }, [notify, refreshMicDevices]);

  // setNoiseMode é definido mais abaixo (perto do toggle antigo); a
  // medição de CPU e o fallback do WASM falam com ele por esta ref.
  const setNoiseModeRef = useRef<((mode: NoiseMode, opts?: { auto?: boolean }) => void) | null>(null);

  // Estatísticas de CPU da cadeia RNNoise (§6 do desenho): o
  // processador mede o tempo dentro do RNNoise por frame de 10 ms e
  // reporta a média a cada 1 s. Auto-off quando a média da janela de
  // 5 relatórios (~5 s) passa de 7 ms/frame — máquina sobrecarregada,
  // a voz importa mais que a supressão. Carência de 5 s após a cadeia
  // subir (carga do WASM/worklet não conta como CPU alta).
  const handleNoiseCpuStats = useCallback(
    (stats: NoiseCpuStats) => {
      setNoiseCpuStats(stats);
      if (Date.now() - noiseChainStartedAtRef.current < 5000) return;
      const window_ = [...noiseCpuWindowRef.current, stats.avgMsPerFrame].slice(-5);
      noiseCpuWindowRef.current = window_;
      const avg = window_.reduce((a, b) => a + b, 0) / window_.length;
      if (window_.length >= 5 && avg > 7) {
        noiseCpuWindowRef.current = [];
        setNoiseAutoOff(true);
        notify(
          "A supressão de ruído RNNoise foi desligada sozinha porque a CPU estava alta — a redução padrão do navegador continua ligada. Você pode religar em Configurações → Voz e Vídeo.",
        );
        setNoiseModeRef.current?.("webrtc", { auto: true });
      }
    },
    [notify],
  );

  // Transforma o stream cru no stream PUBLICADO conforme o modo:
  // rnnoise monta a cadeia WASM; os outros modos publicam o cru.
  // Falha da cadeia (WASM/worklet/contexto) cai para "webrtc" com
  // aviso e o seletor marcando o fallback — nunca quebra a chamada.
  const publishMicStream = useCallback(
    async (raw: MediaStream): Promise<MediaStream> => {
      if (noiseModeRef.current !== "rnnoise") {
        rawMicStreamRef.current = raw;
        noiseChainRef.current = null;
        return raw;
      }
      try {
        const chain = await createRnnoiseChain(raw, { onCpuStats: handleNoiseCpuStats });
        rawMicStreamRef.current = raw;
        noiseChainRef.current = chain;
        noiseChainStartedAtRef.current = Date.now();
        noiseCpuWindowRef.current = [];
        return chain.stream;
      } catch {
        noiseModeRef.current = "webrtc";
        lastNoiseModeRef.current = "webrtc";
        setNoiseModeState("webrtc");
        try {
          localStorage.setItem("finfo_noise_suppression", "webrtc");
        } catch {
          /* best-effort */
        }
        raw.getAudioTracks().forEach((t) => {
          void t.applyConstraints({ noiseSuppression: true }).catch(() => undefined);
        });
        notify("Não consegui carregar o RNNoise — usando a redução de ruído padrão do navegador.");
        rawMicStreamRef.current = raw;
        noiseChainRef.current = null;
        return raw;
      }
    },
    [handleNoiseCpuStats, notify],
  );

  // Adquire o microfone já publicado (cru ou processado). Em falha de
  // captura devolve null e não toca nos refs atuais.
  const acquirePublishedMic = useCallback(async (): Promise<MediaStream | null> => {
    const raw = await acquireMic();
    if (!raw) return null;
    return publishMicStream(raw);
  }, [acquireMic, publishMicStream]);

  // Troca o microfone publicado no meio da chamada (troca de
  // dispositivo ou de modo de supressão): adquire o novo, substitui a
  // faixa em todas as conexões e só então desmonta o antigo. Se a
  // aquisição falhar, a chamada segue com o microfone atual.
  const replaceLocalMic = useCallback(async (): Promise<boolean> => {
    const oldPublished = localStreamRef.current;
    const oldRaw = rawMicStreamRef.current;
    const oldChain = noiseChainRef.current;
    const stream = await acquirePublishedMic();
    if (!stream) return false;
    localStreamRef.current = stream;
    const newTrack = stream.getAudioTracks()[0];
    if (newTrack) {
      for (const entry of pcsRef.current.values()) {
        if (entry.micSender) void entry.micSender.replaceTrack(newTrack).catch(() => undefined);
      }
      startMicMeter(stream);
    }
    applyMicEnabled();
    if (oldChain && oldChain !== noiseChainRef.current) oldChain.dispose();
    if (oldRaw && oldRaw !== rawMicStreamRef.current) oldRaw.getTracks().forEach((t) => t.stop());
    if (oldPublished && oldPublished !== oldRaw && oldPublished !== stream) {
      oldPublished.getTracks().forEach((t) => t.stop());
    }
    return true;
  }, [acquirePublishedMic, applyMicEnabled, startMicMeter, peerId]);

  const enterVoice = useCallback(
    async (roomId: string, opts?: { audience?: boolean }) => {
      setMicError(null);
      setMicDetail(null);
      // Assistindo à tela desta mesma sala? A tela continua: a conexão
      // P2P / sala SFU é reaproveitada pela chamada (sem flicker). De
      // outra sala, o espectador acaba antes de entrar na voz.
      const watchingSameRoom = spectatingRef.current && spectateRoomRef.current === roomId;
      if (spectatingRef.current && !watchingSameRoom) stopWatching();
      // Plateia de palco (1.0.16 — Pacote 9, P1-3): entra SEM microfone
      // — não adquire o mic (e para o stream antigo, se estava numa
      // sala comum antes); sem stream local, o attachMedia não anexa
      // faixa de áudio aos peers — a plateia só recebe áudio. O gesto
      // do clique ainda desbloqueia o áudio de saída (ensureAudioCtx).
      // O ICE (STUN + TURN) é buscado nos dois caminhos — o join
      // aguarda antes do syncPeers, quando os peers são criados.
      const icePromise = ensureIceServers();
      // Baixa o SDK das telas junto com o resto da entrada.
      if (lkConfigRef.current.configured) void loadLiveKit().catch(() => undefined);
      const asAudience = opts?.audience === true;
      setAudience(asAudience);
      audienceRef.current = asAudience;
      const enterRoom = async () => {
        if (leavingRef.current?.roomId === roomId) await leavingRef.current.done;
        return api.voiceJoin({ roomId, peerId, displayName: selfName, token: tokenRef.current ?? "" });
      };
      let entering: ReturnType<typeof enterRoom> | null = null;
      // O stream do microfone vive fora do if/else — o catch do join
      // para o stream quando a entrada falha (só existe no caminho
      // com microfone; plateia fica null).
      let stream: MediaStream | null = null;
      if (asAudience) {
        if (localStreamRef.current) stopLocalMic();
        ensureAudioCtx();
      } else {
      // 1) Microphone FIRST, straight from the click: the old flow awaited a
      // server round-trip (voiceLeave) before getUserMedia when switching
      // rooms, which can outlast the click's user activation and make the
      // browser silently refuse the permission request. Em paralelo, busca
      // os servidores ICE (STUN + TURN) — sem aguardar aqui, para não
      // atrasar o gesto; o join aguarda antes do syncPeers, quando os
      // peers são criados.
      stream = localStreamRef.current;
      const micLive = stream?.getAudioTracks().some((t) => t.readyState === "live") ?? false;
      if (!stream || !micLive) {
        if (stream) stopLocalMic();
        setJoining(true);
        // Com o microfone já liberado, avisa o servidor enquanto ele abre
        // (abrir leva algumas centenas de ms). Sem a permissão, espera: a
        // pessoa apareceria na sala com a pergunta ainda na tela.
        if (await micPermissionGranted()) {
          entering = enterRoom();
          entering.catch(() => undefined);
        }
        stream = await acquirePublishedMic();
        setJoining(false);
        if (!stream) {
          void entering?.then(() => api.voiceLeave({ roomId, peerId, token: tokenRef.current ?? "" })).catch(() => undefined);
          return;
        }
        localStreamRef.current = stream;
        startMicMeter(stream);
        // Desbloqueia o áudio no gesto de entrar (1.0.7): cria e retoma
        // o AudioContext compartilhado — sem ele, os sons de entrada/
        // saída de quem chega depois não tocariam (o contexto nasceria
        // suspenso e o `new Audio()` do timer era recusado em silêncio).
        ensureAudioCtx();
      }
      }
      // 2) Only then leave the previous room — keeping the mic stream alive.
      // 1.0.14: sem await — o teardown já limpou o estado local na parte
      // síncrona (fecha os peers, zera a sala) e só o POST voiceLeave da
      // sala antiga ficaria pendente; esperar por ele atrasava a entrada
      // na sala nova sem motivo (salas diferentes, sem dependência).
      if (roomRef.current && roomRef.current !== roomId) {
        void teardownRoom(false);
      }
      // Rejoin com uma conexão de espectador reaproveitada (sair da voz
      // com a tela de outro no ar mantém a conexão com quem transmite):
      // ela segura o remetente do microfone ANTIGO — parado na saída — e
      // o createPeer a devolveria intacta, sem nunca adicionar a faixa
      // nova; o outro lado ouviria silêncio. Fecha tudo para o syncPeers
      // recriar do zero com o microfone novo (a tela volta pela conexão
      // nova, com um piscar breve; no SFU a sala LiveKit não é tocada).
      for (const remoteId of Array.from(pcsRef.current.keys())) closePeer(remoteId);
      roomRef.current = roomId;
      setVoiceRoomId(roomId);
      try {
        const res = await (entering ?? enterRoom());
        // 1.0.14: os peers são criados com os ICE servers (STUN + TURN)
        // — aguarda a busca antes do syncPeers.
        await icePromise;
        // Saiu (ou foi para outra sala) enquanto a entrada ia e voltava.
        if (roomRef.current !== roomId) {
          return;
        }
        // 1.0.7.1b: nova geração da sala + avanço do cursor de sinais —
        // descarta sinais antigos endereçados a este peerId (o peerId
        // persiste em sessionStorage): sem isto o primeiro poll do
        // rejoin/reload reprocessava ofertas/ICE obsoletos.
        roomGenerationRef.current += 1;
        lastSignalRef.current = Math.max(lastSignalRef.current, res.signalCursor ?? 0);
        presenceSeqRef.current = 0;
        lkRetryAtRef.current = 0;
        applyPresence(res, "join");
        setVoiceReadyRoomId(roomId);
        refreshEffectiveRemoteScreen();
        if (watchingSameRoom) {
          // A tela que assistíamos agora vem pela chamada: sai do modo
          // espectador sem fechar a conexão nem a sala SFU.
          spectatingRef.current = false;
          setSpectating(false);
          spectateRoomRef.current = null;
          setSpectateRoomId(null);
        }
        notify("Conectado na voz da sala! 🎙️");
      } catch {
        roomRef.current = null;
        setVoiceRoomId(null);
        if (stream && localStreamRef.current === stream) stopLocalMic();
        else stream?.getTracks().forEach((t) => t.stop());
        notify("Não foi possível entrar na voz agora. Verifique sua conexão e tente de novo.");
      }
    },
    [acquirePublishedMic, startMicMeter, closePeer, ensureIceServers, handleParticipantChange, maybeJoinLkWatch, notify, peerId, refreshEffectiveRemoteScreen, selfName, stopLocalMic, stopWatching, syncPeers, teardownRoom],
  );

  // Uma entrada por vez. Clique em outro canal no meio de uma entrada não se
  // perde: vale o último canal pedido.
  const join = useCallback(
    async (roomId: string, opts?: { audience?: boolean }) => {
      if (joinInFlightRef.current) {
        nextJoinRef.current = { roomId, opts };
        return;
      }
      if (roomRef.current === roomId) return;
      joinInFlightRef.current = true;
      try {
        await enterVoice(roomId, opts);
      } finally {
        joinInFlightRef.current = false;
        const next = nextJoinRef.current;
        nextJoinRef.current = null;
        if (next && next.roomId !== roomRef.current) void joinRef.current?.(next.roomId, next.opts);
      }
    },
    [enterVoice],
  );

  // Sinais "move"/"disconnect" (1.0.6): o handleSignal fala com join/leave
  // por estas refs — sincronizadas aqui, depois das duas existirem.
  useEffect(() => {
    joinRef.current = join;
  }, [join]);
  useEffect(() => {
    leaveRef.current = leave;
  }, [leave]);

  // Troca o microfone no meio da chamada: adquire o novo dispositivo e
  // substitui a faixa em todas as conexões (replaceTrack), sem sair da
  // voz. Fora da voz, só grava a escolha para a próxima entrada. Se o
  // novo microfone falhar, a chamada segue com o microfone antigo e a
  // seleção volta para ele (o acquireMic já mostra o erro).
  const switchMic = useCallback(
    async (deviceId: string) => {
      const prev = selectedMicRef.current;
      selectMic(deviceId);
      if (!roomRef.current || !localStreamRef.current) return;
      const ok = await replaceLocalMic();
      if (!ok) {
        selectMic(prev);
        return;
      }
      notify("🎙️ Microfone trocado.");
    },
    [notify, replaceLocalMic, selectMic],
  );

  // Dispositivo desconectado no meio do uso: se o microfone escolhido
  // sumiu, volta para o padrão (re-adquire sem quebrar a chamada); se o
  // fone escolhido sumiu, volta para a saída padrão do sistema.
  useEffect(() => {
    if (!navigator.mediaDevices?.addEventListener) return;
    const onChange = () => {
      void (async () => {
        const mics = await refreshMicDevices();
        const outs = await refreshOutputDevices();
        const micId = selectedMicRef.current;
        if (micId && !mics.some((d) => d.deviceId === micId)) {
          if (roomRef.current && localStreamRef.current) void switchMic("");
          else selectMic("");
        }
        const outId = selectedOutputRef.current;
        if (outId && !outs.some((d) => d.deviceId === outId)) selectOutput("");
      })();
    };
    navigator.mediaDevices.addEventListener("devicechange", onChange);
    return () => navigator.mediaDevices.removeEventListener("devicechange", onChange);
  }, [refreshMicDevices, refreshOutputDevices, selectMic, selectOutput, switchMic]);

  // Mudança vinda pelo canal de estado: atualiza a lista e, se alguém
  // ligou tela ou câmera, já entra na sala SFU sem esperar o heartbeat.
  useEffect(() => {
    handleParticipantChangeRef.current = (list) => {
      handleParticipantChange(list);
      maybeJoinLkWatch(participantsRef.current);
    };
  }, [handleParticipantChange, maybeJoinLkWatch]);

  // A sala SFU caiu sozinha: o que era publicado nela acabou de verdade.
  // Sem isto o botão seguia em "transmitindo" com nada no ar.
  useEffect(() => {
    handleLkLostRef.current = () => {
      const wasSharing = sharingRef.current;
      const wasVideo = videoRef.current;
      clearRemoteScreens();
      if (wasSharing) stopShareInternal();
      if (wasVideo) stopVideoInternal();
      if (wasSharing || wasVideo) {
        notify(`A conexão de vídeo caiu e ${wasSharing ? "a transmissão parou" : "a câmera desligou"}. Ligue de novo para voltar.`);
      }
    };
  });

  // Heartbeat + signaling poll while connected
  useEffect(() => {
    if (!voiceRoomId) return;
    const roomId = voiceRoomId;
    const beat = async () => {
      if (roomRef.current !== roomId) return;
      try {
        const res = await api.voiceHeartbeat({ roomId, peerId, muted: mutedRef.current, sharing: sharingRef.current, video: videoRef.current, token: tokenRef.current ?? "" });
        if (roomRef.current === roomId) {
          // 1.0.7.1: a presença sumiu no servidor (expulso, chamada
          // encerrada, move) — sai da UI da voz em vez de virar zumbi
          // com o microfone aberto e ninguém ouvindo.
          if (res.present === false) {
            notify("Você saiu da sala de voz.");
            void teardownRoom(true, false, false);
            return;
          }
          applyPresence(res, "beat");
          // Watchdog de negociação travada (1.0.7, Bug 2): peer na sala
          // cuja conexão nunca saiu de "new" (oferta perdida no rejoin)
          // ou cuja oferta local espera resposta há mais de 8 s — sem
          // isto o peer ficava mudo para sempre até sair/entrar de novo.
          for (const p of res.participants) {
            if (p.peerId === peerId) continue;
            const entry = pcsRef.current.get(p.peerId);
            if (!entry) continue;
            if (Date.now() - entry.createdAt < 6000) continue;
            if (entry.pc.connectionState === "new" && entry.pc.signalingState === "stable" && !entry.makingOffer) {
              void renegotiatePeer(p.peerId);
            } else if (entry.pc.signalingState === "have-local-offer" && entry.lastOfferAt && Date.now() - entry.lastOfferAt > 8000) {
              void resendOffer(p.peerId);
            } else if (entry.pc.signalingState === "have-remote-offer" && Date.now() - entry.createdAt > 12000) {
              // Resposta que nunca saiu (o setLocalDescription da resposta
              // falhou e o catch engoliu): sem a oferta guardada não dá
              // para responder de novo — fecha e deixa o syncPeers recriar
              // do zero no próximo heartbeat, em vez de ficar mudo.
              closePeer(p.peerId);
            }
          }
        }
      } catch {
        // O servidor pode ter reiniciado: a próxima lista vale, seja qual
        // for a versão dela. O próximo heartbeat tenta de novo.
        presenceSeqRef.current = 0;
      }
    };
    beatNowRef.current = () => void beat();
    const hb = window.setInterval(beat, 4000);
    // Anel verde de quem fala: lê a cada 100 ms e segura 450 ms depois do
    // último som, para não piscar entre sílabas.
    const heardAt = new Map<string, number>();
    const lastRtp = new WeakMap<RTCRtpReceiver, number>();
    const speak = window.setInterval(() => {
      const now = performance.now();
      const next = new Set<string>();
      const mark = (key: string, level: number) => {
        if (level > SPEAKING_LEVEL) heardAt.set(key, now);
        if (now - (heardAt.get(key) ?? -Infinity) < 450) next.add(key);
      };
      mark(peerId, micMeterRef.current?.read() ?? 0);
      for (const [id, entry] of pcsRef.current) {
        let level = 0;
        for (const receiver of entry.pc.getReceivers()) {
          if (receiver.track.kind !== "audio" || !entry.remoteStream.getTrackById(receiver.track.id)) continue;
          // O navegador guarda o último nível por 10 s: sem pacote novo
          // (a pessoa silenciou), ele não vale.
          const source = receiver.getSynchronizationSources()[0];
          if (!source || lastRtp.get(receiver) === source.rtpTimestamp) continue;
          lastRtp.set(receiver, source.rtpTimestamp);
          level = Math.max(level, source.audioLevel ?? 0);
        }
        mark(id, level);
      }
      speaking.set(next);
    }, 100);
    return () => {
      beatNowRef.current = null;
      window.clearInterval(hb);
      window.clearInterval(speak);
    };
  }, [voiceRoomId, peerId, closePeer, handleParticipantChange, handleSignal, maybeJoinLkWatch, notify, renegotiatePeer, resendOffer, syncPeers, teardownRoom]);

  // Escuta da sala: ofertas, respostas, candidatos e mudanças de presença
  // chegam assim que o servidor as tem.
  const applyPresenceRef = useRef(applyPresence);
  applyPresenceRef.current = applyPresence;
  const handleSignalRef = useRef(handleSignal);
  handleSignalRef.current = handleSignal;
  useEffect(() => {
    if (!voiceReadyRoomId) return;
    const roomId = voiceReadyRoomId;
    return listenSignals({
      roomId,
      peerId,
      token: () => tokenRef.current ?? "",
      cursor: lastSignalRef,
      presenceSeq: presenceSeqRef,
      onPresence: (presence) => {
        if (roomRef.current !== roomId) return;
        // Saí da presença no servidor (expulso, movido, chamada encerrada):
        // o heartbeat confirma e fecha a chamada.
        if (presence.present) {
          applyPresenceRef.current(presence, "push");
          return;
        }
        // Anota a versão: sem isso a consulta voltaria na hora, em laço, até
        // o heartbeat responder.
        presenceSeqRef.current = Math.max(presenceSeqRef.current, presence.presenceSeq ?? 0);
        beatNowRef.current?.();
      },
      onSignal: (sig) => handleSignalRef.current(roomId, sig.fromPeer, sig.kind, sig.payload),
      onError: () => {
        presenceSeqRef.current = 0;
      },
    });
  }, [voiceReadyRoomId, peerId]);

  // Mudo, ensurdecer, tela ou câmera mudou: avisa os peers pelo canal
  // direto e o servidor por um heartbeat extra (quem está fora da chamada
  // vê pela lista de canais). O pequeno atraso junta cliques seguidos.
  useEffect(() => {
    if (!voiceRoomId) return;
    for (const remoteId of pcsRef.current.keys()) sendLiveStateTo(remoteId);
    const t = window.setTimeout(() => {
      // Só depois do voiceJoin confirmado: antes dele o servidor diria que
      // não estou na sala e a chamada cairia.
      if (prevParticipantsRef.current) beatNowRef.current?.();
    }, 150);
    return () => window.clearTimeout(t);
  }, [voiceRoomId, muted, deafened, sharing, videoOn, sendLiveStateTo]);

  // Poll de sinalização do modo espectador (sem voz): mantém a conexão
  // P2P com quem transmite viva e recebe as respostas/ICE daquela sala.
  // Só roda fora da voz — na voz, o poll da chamada já faz este papel.
  useEffect(() => {
    if (!spectating || voiceRoomId) return;
    const roomId = spectateRoomId;
    if (!roomId) return;
    return listenSignals({
      roomId,
      peerId,
      token: () => tokenRef.current ?? "",
      cursor: lastSignalRef,
      onSignal: (sig) => {
        if (spectateRoomRef.current === roomId) handleSignalRef.current(roomId, sig.fromPeer, sig.kind, sig.payload);
      },
    });
  }, [spectating, spectateRoomId, voiceRoomId, peerId]);

  // Espectador: descobre quem COMEÇOU a transmitir depois que entramos
  // (1.0.7) — antes o espectador só conectava em quem já transmitia na
  // hora do watchScreen; um segundo transmissor nunca aparecia para ele.
  // No SFU isto é redundante (o TrackSubscribed já entrega todos), mas
  // não atrapalha: o connectSpectatorTo só roda no caminho P2P.
  useEffect(() => {
    if (!spectating || voiceRoomId) return;
    const roomId = spectateRoomId;
    if (!roomId) return;
    const reconcile = async () => {
      if (spectateRoomRef.current !== roomId || lkRef.current?.connected) return;
      // O SFU caiu enquanto assistia: volta por ele antes do P2P.
      if (await ensureLkRoom(roomId)) return;
      if (spectateRoomRef.current !== roomId) return;
      try {
        const res = await api.voiceParticipants({ roomId, token: tokenRef.current ?? "" });
        const sharers = res.participants.filter((p) => p.sharing && p.peerId !== peerId);
        for (const sharer of sharers) {
          if (pcsRef.current.has(sharer.peerId)) continue;
          await connectSpectatorTo(roomId, sharer.peerId);
        }
        for (const remoteId of Array.from(pcsRef.current.keys())) {
          if (!sharers.some((p) => p.peerId === remoteId)) { closePeer(remoteId); continue; }
          // 1.0.7.1b: watchdog do espectador (mesmo do heartbeat da
          // voz) — sem ele um peer travado em "new"/"have-local-offer"
          // nunca se recuperava, pois o watchdog só roda na voz.
          const entry = pcsRef.current.get(remoteId);
          if (!entry) continue;
          if (Date.now() - entry.createdAt < 6000) continue;
          if (entry.pc.connectionState === "new" && entry.pc.signalingState === "stable" && !entry.makingOffer) {
            void renegotiatePeer(remoteId);
          } else if (entry.pc.signalingState === "have-local-offer" && entry.lastOfferAt && Date.now() - entry.lastOfferAt > 8000) {
            void resendOffer(remoteId);
          }
        }
      } catch {
        /* próximo ciclo tenta de novo */
      }
    };
    const iv = window.setInterval(reconcile, 4000);
    return () => window.clearInterval(iv);
  }, [spectating, spectateRoomId, voiceRoomId, peerId, closePeer, connectSpectatorTo, ensureLkRoom, renegotiatePeer, resendOffer]);

  // Leave cleanly when the page closes
  useEffect(() => {
    const onUnload = () => {
      if (roomRef.current) void api.voiceLeave({ roomId: roomRef.current, peerId, token: tokenRef.current ?? "" });
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [peerId]);

  const toggleMute = useCallback(() => {
    // Side effects live outside the state updater: updaters must be pure
    // (StrictMode may invoke them twice, which could flip the track twice).
    const next = !mutedRef.current;
    mutedRef.current = next;
    applyMicEnabled();
    setMuted(next);
  }, [applyMicEnabled]);

  const toggleDeafen = useCallback(() => {
    const next = !deafenedRef.current;
    deafenedRef.current = next;
    // Reaplica o volume de cada peer: acima de 100% o som sai do grafo
    // (stream -> GainNode), que não passa pelo elemento — só o muted do
    // elemento não o calaria; o applyPeerVolume zera o ganho/direto.
    pcsRef.current.forEach((entry) => {
      entry.audioEl.muted = next;
      if (entry.peerName) applyPeerVolume(entry, entry.peerName);
    });
    applyMicEnabled();
    setDeafened(next);
  }, [applyMicEnabled, applyPeerVolume]);

  // Troca o modo de supressão de ruído. Fora da voz, só grava a
  // escolha (vale na próxima entrada e no teste de microfone). Na voz,
  // re-adquire o microfone e substitui a faixa sem sair da chamada —
  // a cadeia RNNoise monta/desmonta nesse caminho. Se a re-aquisição
  // falhar, volta ao modo anterior (a chamada segue como estava).
  const setNoiseMode = useCallback(
    (mode: NoiseMode, opts?: { auto?: boolean }) => {
      const prev = noiseModeRef.current;
      if (mode === prev && !opts?.auto) return;
      noiseModeRef.current = mode;
      setNoiseModeState(mode);
      if (mode !== "off") lastNoiseModeRef.current = mode;
      if (!opts?.auto && mode === "rnnoise") setNoiseAutoOff(false);
      if (mode !== "rnnoise") setNoiseCpuStats(null);
      try {
        localStorage.setItem("finfo_noise_suppression", mode);
      } catch {
        /* best-effort */
      }
      if (roomRef.current && localStreamRef.current) {
        void replaceLocalMic().then((ok) => {
          if (!ok && noiseModeRef.current === mode) {
            noiseModeRef.current = prev;
            setNoiseModeState(prev);
            try {
              localStorage.setItem("finfo_noise_suppression", prev);
            } catch {
              /* best-effort */
            }
          }
        });
      }
    },
    [replaceLocalMic],
  );
  useEffect(() => {
    setNoiseModeRef.current = setNoiseMode;
  }, [setNoiseMode]);

  // Botão rápido do painel "Voz conectada" (paridade com o toggle do
  // Krisp no canal): alterna entre desligado e o último modo ligado.
  const toggleNoiseReduction = useCallback(() => {
    setNoiseMode(noiseModeRef.current === "off" ? lastNoiseModeRef.current : "off");
  }, [setNoiseMode]);

  // Encerra a sessão de compartilhamento sem voz (1.0.12): só o dono
  // pode encerrá-la (o servidor revalida) e o heartbeat morre junto.
  const endShareSessionLocal = useCallback(() => {
    const id = shareSessionIdRef.current;
    shareSessionIdRef.current = null;
    setShareSessionId(null);
    if (!id) return;
    void api.endShareSession({ sessionId: id, token: tokenRef.current ?? "" }).catch(() => undefined);
  }, []);

  // Desliga a câmera e, se a sessão sem voz era só de vídeo (e não há
  // tela no ar), encerra a sessão junto.
  const stopVideoInternal = useCallback(() => {
    if (lkRef.current) void lkRef.current.stopVideo();
    localVideoStreamRef.current?.getTracks().forEach((t) => t.stop());
    localVideoStreamRef.current = null;
    setLocalVideoStream(null);
    videoRef.current = false;
    setVideoOn(false);
    if (!roomRef.current && shareSessionKindRef.current === "video" && !sharingRef.current) endShareSessionLocal();
  }, [endShareSessionLocal]);

  // Começa a transmitir (só o "ligar" do toggleShare): usado pelo aceite
  // de um pedido de transmissão (1.0.6) e pelo botão de transmitir.
  const startShare = useCallback(async (roomId?: string) => {
    if (sharingRef.current) return;
    // 1.0.12: transmitir sem estar na voz — cria uma sessão de
    // compartilhamento explícita (startShareSession) na sala alvo: é
    // ELA que autoriza o token de publicação no servidor (dono =
    // user + peer, com heartbeat), nunca um canPublish genérico. Sem
    // voz e sem SFU configurado não há para onde transmitir: o P2P
    // precisa da malha da voz, então avisa em vez de fingir.
    const targetRoom = roomId ?? roomRef.current ?? null;
    if (!targetRoom) {
      notify("Escolha uma sala de voz para transmitir a tela.");
      return;
    }
    const shareOnly = !roomRef.current;
    if (shareOnly && !lkConfigRef.current.configured) {
      notify("Transmitir sem entrar na voz precisa do SFU LiveKit configurado no servidor — entre na voz para transmitir por conexão direta.");
      return;
    }
    if (shareOnly && !shareSessionIdRef.current) {
      try {
        const res = await api.startShareSession({ roomId: targetRoom, peerId, kind: "screen", displayName: selfName, token: tokenRef.current ?? "" });
        shareSessionIdRef.current = res.sessionId;
        setShareSessionId(res.sessionId);
        shareSessionKindRef.current = "screen";
      } catch (e) {
        // A mensagem do servidor já diz o motivo (ex.: falta da
        // permissão Vídeo no canal — "Você não tem permissão para
        // transmitir vídeo ou tela nesta sala."). Mostrar ela em vez
        // do aviso genérico.
        notify(e instanceof Error && e.message ? e.message : "Não foi possível iniciar a transmissão sem voz. Tente de novo.");
        return;
      }
    }
    // Go Live via SFU (LiveKit), quando configurado: abre o seletor nativo
    // de tela/janela/aba igual ao Discord e publica no SFU, que encaminha
    // para a sala. Se o SFU falhar, cai para o P2P de antes.
    // No desktop, o seletor próprio (modal) abre ANTES da chamada: a
    // escolha é gravada no main e o handler resolve o getDisplayMedia
    // interno do LiveKit com ela. No web, o picker é o do navegador.
    if (lkConfigRef.current.configured) {
      try {
        // 1.0.7.1: transmitir exige token COM publicação (o servidor só
        // minta canPublish para quem está na voz com aquele peerId — ou
        // tem sessão de compartilhamento fresca, 1.0.12).
        const ok = await ensureLkRoom(targetRoom, true);
        if (ok && lkRef.current) {
          const pick = await openCapturePicker("start");
          if (pick.kind === "cancelled") {
            if (shareOnly) endShareSessionLocal();
            return;
          }
          // Qualidade Go Live: a escolhida no seletor (desktop) ou a
          // última escolhida (web, que usa o seletor nativo do navegador
          // e troca a qualidade pela engrenagem do PiP).
          const q = pick.kind === "choice" ? pick.quality : shareQualityChoiceRef.current;
          shareQualityChoiceRef.current = q;
          setShareQualityChoice(q);
          hidePreviewRef.current = pick.kind === "choice" ? pick.hidePreview : false;
          const stream = await lkRef.current.startShare({
            quality: q,
            audio: pick.kind === "choice" ? pick.audio : true,
            hardware: hardwareAccelerationRef.current,
          });
          const vt = stream.getVideoTracks()[0];
          if (!vt) throw new Error("no video track");
          screenStreamRef.current = stream;
          setLocalScreenStream(stream);
          setShareSourceKindBoth(
            pick.kind === "choice"
              ? isScreenSourceId(pick.id)
                ? "screen"
                : "window"
              : (vt.getSettings().displaySurface === "monitor" ? "screen" : "window"),
          );
          vt.onended = () => stopShareInternal();
          shareOnSfuRef.current = true;
          sharingRef.current = true;
          setSharing(true);
          setShareQuality({ tier: `SFU · ${streamQualityLabel(q)}`, rttMs: null });
          publishMyMeta();
          // Transmitindo, o palco mostra a minha prévia — a tela remota
          // efetiva some até eu escolher assistir a outra (abas do palco).
          refreshEffectiveRemoteScreen();
          return;
        }
      } catch (e) {
        // 1.0.7.1b: cancelamento do seletor nativo (o usuário fechou sem
        // escolher) volta sem cair para o P2P — seria o mesmo seletor
        // de novo. Falha após publicação parcial: despublica antes do
        // fallback P2P, senão SFU e P2P transmitiriam ao mesmo tempo.
        if (e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "AbortError")) {
          if (shareOnly) endShareSessionLocal();
          return;
        }
        try { await lkRef.current?.stopShare(); } catch { /* ignore */ }
        if (shareOnly) {
          // Sem voz não há malha P2P para cair: encerra a sessão e avisa.
          endShareSessionLocal();
          notify("SFU indisponível — não foi possível transmitir sem estar na voz. Entre na voz para transmitir por conexão direta.");
          return;
        }
        console.warn("[transmissao] SFU falhou, usando P2P:", e);
        notify("SFU indisponível — transmitindo por conexão direta (P2P).");
      }
    }
    if (shareOnly) {
      // Chegou aqui sem SFU (configurado mas o join falhou): sem voz não
      // há malha P2P — encerra a sessão em vez de transmitir para ninguém.
      endShareSessionLocal();
      notify("Não foi possível conectar ao SFU para transmitir sem voz.");
      return;
    }
    try {
      // No desktop o seletor próprio abre antes do getDisplayMedia; no
      // web, o picker é o do navegador (comportamento de antes).
      const pick = await openCapturePicker("start");
      if (pick.kind === "cancelled") return;
      // Qualidade Go Live (mesma regra do SFU): a escolhida no seletor
      // ou a última escolhida. A captura já nasce limitada a ela.
      const q = pick.kind === "choice" ? pick.quality : shareQualityChoiceRef.current;
      shareQualityChoiceRef.current = q;
      setShareQualityChoice(q);
      hidePreviewRef.current = pick.kind === "choice" ? pick.hidePreview : false;
      const cap = STREAM_QUALITY_CAPS[q.resolution];
      const startTierIdx = qualityCapTierIdx(q);
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          width: { max: cap.width },
          height: { max: cap.height },
          frameRate: { max: q.fps },
        },
        // Áudio do sistema junto (o navegador pergunta junto com a
        // escolha da tela; no desktop o seletor próprio tem o checkbox).
        // Sem faixa de áudio, quem assiste não ouve nada da tela.
        // Qualidade (1.0.13 — estava abafado): igual ao SFU, o áudio da
        // tela nunca passa pelo pipeline de voz — sem AGC, sem supressão
        // de ruído e sem cancelamento de eco, em estéreo.
        // Respeita o checkbox "Compartilhar áudio" do seletor (antes o
        // P2P capturava o áudio do sistema mesmo desmarcado).
        audio: pick.kind === "choice" && !pick.audio ? false : SCREEN_AUDIO_CONSTRAINTS,
      });
      const vt = stream.getVideoTracks()[0];
      if (!vt) throw new Error("no video track");
      vt.contentHint = q.focus ?? "motion";
      screenStreamRef.current = stream;
      setLocalScreenStream(stream);
      setShareSourceKindBoth(
        pick.kind === "choice"
          ? isScreenSourceId(pick.id)
            ? "screen"
            : "window"
          : (vt.getSettings().displaySurface === "monitor" ? "screen" : "window"),
      );
      shareTierRef.current = startTierIdx;
      shareGoodStreakRef.current = 0;
      // 1.0.7.1: a tela só vai para peers da voz ou espectadores
      // conhecidos — nunca para uma conexão criada por oferta forjada.
      pcsRef.current.forEach((entry) => {
        if (!entry.micAttached && !entry.spectator) return;
        attachMedia(entry, { mic: false, screen: true });
      });
      vt.onended = () => stopShareInternal();
      sharingRef.current = true;
      setSharing(true);
      setShareQuality({ tier: streamQualityLabel(q), rttMs: null });
      refreshEffectiveRemoteScreen();
      void applyShareTier(startTierIdx);
    } catch {
      // 1.0.7.1b: falha DEPOIS da captura (ex.: um peer fechou no meio
      // do addTrack) — sem isto a captura ficava ligada (indicador do
      // sistema aceso) sem transmitir nada, e os senders parciais
      // ficavam com faixas mortas. O cancelamento do seletor não chega
      // aqui com stream (screenStreamRef ainda é null) — nada é parado.
      if (!sharingRef.current && screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach((t) => t.stop());
        screenStreamRef.current = null;
        setLocalScreenStream(null);
        for (const entry of pcsRef.current.values()) {
          if (entry.videoSender) {
            try { entry.pc.removeTrack(entry.videoSender); } catch { /* already closed */ }
            entry.videoSender = null;
          }
          if (entry.screenAudioSender) {
            try { entry.pc.removeTrack(entry.screenAudioSender); } catch { /* already closed */ }
            entry.screenAudioSender = null;
          }
          entry.screenAttached = false;
        }
      }
      notify("Compartilhamento de tela cancelado ou não suportado neste navegador.");
    }
  }, [applyShareTier, attachMedia, endShareSessionLocal, ensureLkRoom, notify, openCapturePicker, peerId, publishMyMeta, refreshEffectiveRemoteScreen, selfName, stopShareInternal]);

  const toggleShare = useCallback(async (roomId?: string) => {
    if (sharingRef.current) {
      stopShareInternal();
      // Parou a tela sem voz e sem vídeo: a sessão sem voz morre junto.
      if (!roomRef.current && !videoRef.current) endShareSessionLocal();
      return;
    }
    await startShare(roomId);
  }, [endShareSessionLocal, startShare, stopShareInternal]);

  // Câmera/vídeo (1.0.12): publica o vídeo local no SFU. Sem voz, usa a
  // mesma sessão explícita do startShare (kind "video" quando é só vídeo).
  const startVideo = useCallback(async (roomId?: string) => {
    if (videoRef.current) return;
    if (!lkConfigRef.current.configured) {
      // O health do SFU pode ainda não ter voltado no primeiro clique.
      lkConfigRef.current = await fetchLiveKitHealth();
    }
    if (!lkConfigRef.current.configured) {
      notify("A câmera precisa do SFU LiveKit configurado no servidor.");
      return;
    }
    const targetRoom = roomId ?? roomRef.current ?? null;
    if (!targetRoom) {
      notify("Escolha uma sala de voz para ligar a câmera.");
      return;
    }
    if (!roomRef.current && !shareSessionIdRef.current) {
      try {
        const res = await api.startShareSession({ roomId: targetRoom, peerId, kind: "video", displayName: selfName, token: tokenRef.current ?? "" });
        shareSessionIdRef.current = res.sessionId;
        setShareSessionId(res.sessionId);
        shareSessionKindRef.current = "video";
      } catch {
        notify("Não foi possível iniciar o vídeo sem voz. Tente de novo.");
        return;
      }
    }
    try {
      const ok = await ensureLkRoom(targetRoom, true);
      if (!ok || !lkRef.current) {
        notify("Não foi possível conectar ao SFU para o vídeo.");
        if (!roomRef.current) endShareSessionLocal();
        return;
      }
      const stream = await lkRef.current.startVideo({ hardware: hardwareAccelerationRef.current });
      const vt = stream.getVideoTracks()[0];
      if (!vt) throw new Error("no video track");
      vt.onended = () => stopVideoInternal();
      localVideoStreamRef.current = stream;
      setLocalVideoStream(stream);
      videoRef.current = true;
      setVideoOn(true);
    } catch (e) {
      if (e instanceof DOMException && e.name === "NotFoundError") {
        notify("Nenhuma câmera encontrada neste dispositivo.");
      } else if (e instanceof DOMException && e.name === "NotReadableError") {
        notify("A câmera está em uso por outro aplicativo — feche-o e tente de novo.");
      } else if (e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "AbortError")) {
        notify("Permissão da câmera negada — libere a câmera nas configurações do navegador/app.");
      } else {
        notify("Não foi possível ligar a câmera.");
      }
      if (!roomRef.current) endShareSessionLocal();
    }
  }, [endShareSessionLocal, ensureLkRoom, notify, peerId, selfName, stopVideoInternal]);

  const toggleVideo = useCallback(async (roomId?: string) => {
    if (videoRef.current) {
      stopVideoInternal();
      return;
    }
    await startVideo(roomId);
  }, [startVideo, stopVideoInternal]);

  // Heartbeat da sessão de compartilhamento sem voz (1.0.12): a sessão
  // expira no servidor sem ele (25 s). Se o servidor disser que ela
  // morreu, para a publicação local — sem sessão, não há direito de
  // publicar.
  useEffect(() => {
    if (!shareSessionId) return;
    const iv = window.setInterval(async () => {
      const id = shareSessionIdRef.current;
      if (!id) return;
      try {
        const res = await api.shareHeartbeat({ sessionId: id, token: tokenRef.current ?? "" });
        if (!res.active) {
          shareSessionIdRef.current = null;
          setShareSessionId(null);
          if (sharingRef.current) stopShareInternal();
          if (videoRef.current) stopVideoInternal();
          notify("A sessão de compartilhamento expirou.");
        }
      } catch {
        /* próximo ciclo tenta de novo */
      }
    }, 10_000);
    return () => window.clearInterval(iv);
  }, [shareSessionId, notify, stopShareInternal, stopVideoInternal]);

  // Go Live — keepalive no processo main (segundo plano, Fase 0): no
  // desktop, o main repete os POSTs de presença (voiceHeartbeat 4 s,
  // shareHeartbeat 10 s) mesmo com o renderer escondido/throttled
  // (janela minimizada ou na bandeja por muito tempo). O poll de
  // sinalização e os heartbeats do renderer continuam — o main é só uma
  // camada redundante de presença. No web, nada muda.
  useEffect(() => {
    if (!isDesktop) return;
    const token = tokenRef.current ?? "";
    if (!token) return;
    if (!voiceRoomId && !shareSessionId) {
      void keepaliveStop();
      return;
    }
    void keepaliveStart({
      token,
      roomId: voiceRoomId ?? undefined,
      peerId,
      muted: mutedRef.current,
      sharing: sharingRef.current,
      video: videoRef.current,
      shareSessionId: shareSessionId ?? undefined,
    });
    return () => {
      void keepaliveStop();
    };
  }, [isDesktop, voiceRoomId, shareSessionId, peerId]);
  // Mantém mudo/compartilhando/câmera frescos no registro do main (o
  // heartbeat do main reescreve esses flags na presença).
  useEffect(() => {
    if (!isDesktop || !voiceRoomId) return;
    void keepaliveUpdate({ muted, sharing, video: videoOn });
  }, [isDesktop, voiceRoomId, muted, sharing, videoOn]);
  // O main perdeu o keepalive (3 falhas ou sessão morta): avisa — o
  // heartbeat do renderer continua tentando e decide o fim da chamada.
  useEffect(() => {
    if (!isDesktop) return;
    return onKeepaliveLost((payload) => {
      if (payload.channel === "share" && payload.active === false) {
        notify("A sessão de compartilhamento expirou no servidor.");
      } else if (payload.channel === "voice" && payload.present === false) {
        notify("Você saiu da sala de voz.");
      } else {
        notify("A conexão com o servidor falhou — a voz/transmissão pode cair. Verifique a internet.");
      }
    });
  }, [isDesktop, notify]);

  // Troca a tela/janela transmitida no meio da transmissão, sem sair da
  // voz (desktop e web — no web, parar + recomeçar com novo
  // getDisplayMedia). Reabre o seletor, para a faixa atual e captura a
  // nova: no SFU despublica e republica; no P2P faz replaceTrack em
  // todas as conexões (mesmo padrão do selectMic). `tab` pré-seleciona a
  // aba do seletor. Se a nova captura falhar, no P2P a antiga segue no
  // ar; no SFU a transmissão é encerrada de forma limpa (a publicação
  // já tinha caído).
  const switchShareSource = useCallback(async (tab?: "apps" | "screens") => {
    if (!sharingRef.current || !screenStreamRef.current) return;
    const pick = await openCapturePicker("switch", tab);
    if (pick.kind === "cancelled") return;
    const q = pick.kind === "choice" ? pick.quality : shareQualityChoiceRef.current;
    shareQualityChoiceRef.current = q;
    setShareQualityChoice(q);
    hidePreviewRef.current = pick.kind === "choice" ? pick.hidePreview : false;
    const oldStream = screenStreamRef.current;
    if (shareOnSfuRef.current && lkRef.current) {
      try {
        await lkRef.current.stopShare();
        const stream = await lkRef.current.startShare({
          quality: q,
          audio: pick.kind === "choice" ? pick.audio : true,
          hardware: hardwareAccelerationRef.current,
        });
        const vt = stream.getVideoTracks()[0];
        if (!vt) throw new Error("no video track");
        screenStreamRef.current = stream;
        setLocalScreenStream(stream);
        setShareSourceKindBoth(
          pick.kind === "choice"
            ? isScreenSourceId(pick.id)
              ? "screen"
              : "window"
            : (vt.getSettings().displaySurface === "monitor" ? "screen" : "window"),
        );
        setShareQuality({ tier: `SFU · ${streamQualityLabel(q)}`, rttMs: null });
        vt.onended = () => stopShareInternal();
        oldStream.getTracks().forEach((t) => t.stop());
        publishMyMeta();
        notify("🖥️ Fonte da transmissão trocada.");
      } catch {
        stopShareInternal();
        notify("Não foi possível trocar a fonte — a transmissão foi encerrada. Clique em Transmitir tela para começar de novo.");
      }
      return;
    }
    try {
      const cap = STREAM_QUALITY_CAPS[q.resolution];
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          width: { max: cap.width },
          height: { max: cap.height },
          frameRate: { max: q.fps },
        },
        // Áudio da tela sem processamento de voz (1.0.13), igual ao
        // início da transmissão — sem isto a troca de fonte voltava a
        // capturar com os padrões do navegador (abafado).
        // Respeita o checkbox "Compartilhar áudio" do seletor (antes o
        // P2P capturava o áudio do sistema mesmo desmarcado).
        audio: pick.kind === "choice" && !pick.audio ? false : SCREEN_AUDIO_CONSTRAINTS,
      });
      const vt = stream.getVideoTracks()[0];
      if (!vt) throw new Error("no video track");
      vt.contentHint = q.focus ?? "motion";
      screenStreamRef.current = stream;
      setLocalScreenStream(stream);
      setShareSourceKindBoth(
        pick.kind === "choice"
          ? isScreenSourceId(pick.id)
            ? "screen"
            : "window"
          : (vt.getSettings().displaySurface === "monitor" ? "screen" : "window"),
      );
      shareTierRef.current = qualityCapTierIdx(q);
      setShareQuality({ tier: streamQualityLabel(q), rttMs: null });
      for (const entry of pcsRef.current.values()) {
        // 1.0.7.1: só peers da voz ou espectadores recebem a tela.
        if (!entry.micAttached && !entry.spectator) continue;
        if (entry.videoSender) void entry.videoSender.replaceTrack(vt).catch(() => undefined);
        else entry.videoSender = entry.pc.addTrack(vt, stream);
        entry.screenAttached = true;
        // Áudio do sistema da nova fonte: troca a faixa no sender que
        // já existe, ou adiciona; sem faixa nova, para o envio de áudio.
        const at = stream.getAudioTracks()[0] ?? null;
        if (entry.screenAudioSender) {
          void entry.screenAudioSender.replaceTrack(at).catch(() => undefined);
        } else if (at) {
          entry.screenAudioSender = entry.pc.addTrack(at, stream);
          // Bitrate alto para o áudio da tela (1.0.13), igual ao
          // attachMedia — sem isto a troca de fonte voltava ao Opus
          // padrão abafado.
          const audioSender = entry.screenAudioSender;
          queueMicrotask(() => {
            try {
              const params = audioSender.getParameters();
              params.encodings = [{ maxBitrate: 256000 }];
              void audioSender.setParameters(params);
            } catch {
              /* best-effort */
            }
          });
        }
      }
      vt.onended = () => stopShareInternal();
      oldStream.getTracks().forEach((t) => t.stop());
      notify("🖥️ Fonte da transmissão trocada.");
    } catch {
      // A faixa antiga nunca foi parada: a transmissão atual continua.
      notify("Troca de fonte cancelada — a transmissão atual continua.");
    }
  }, [notify, openCapturePicker, publishMyMeta, stopShareInternal]);

  // Troca a qualidade NO MEIO da transmissão (engrenagem do PiP ou do
  // palco): sem re-capturar — applyConstraints na faixa + teto no sender.
  // No SFU, o setShareQuality do LiveKit faz os dois; no P2P, o
  // applyShareTier do tier equivalente. A escolha vira o teto do
  // adaptativo (ele pode descer por congestionamento, nunca subir acima
  // da qualidade escolhida).
  const changeShareQuality = useCallback(async (q: StreamQuality) => {
    shareQualityChoiceRef.current = q;
    setShareQualityChoice(q);
    if (!sharingRef.current) return;
    if (shareOnSfuRef.current && lkRef.current) {
      try {
        await lkRef.current.setShareQuality(q);
      } catch {
        /* best-effort */
      }
      setShareQuality({ tier: `SFU · ${streamQualityLabel(q)}`, rttMs: null });
      // Layout da tela de voz (1.0.20): a linha ao vivo de quem assiste
      // precisa da qualidade nova — republica a meta.
      publishMyMeta();
      return;
    }
    const track = screenStreamRef.current?.getVideoTracks()[0];
    if (track) track.contentHint = q.focus ?? "motion";
    await applyShareTier(qualityCapTierIdx(q));
    setShareQuality({ tier: streamQualityLabel(q), rttMs: null });
    publishMyMeta();
  }, [applyShareTier, publishMyMeta]);

  // Watchdog do último quadro (Go Live, segundo plano, Fase 0): quando a
  // janela transmitida é minimizada, nenhum método gera quadros — o
  // capturer silencia a faixa (track.muted) ou entrega quadros pretos.
  // O vigia amostra a prévia local a cada 1 s (luminância + avanço de
  // currentTime); 3 s sem frames bons com fonte JANELA → segura o último
  // quadro bom: publica um track derivado de um canvas
  // (canvas.captureStream(30)) no lugar da faixa crua — quem assiste vê
  // a imagem congelada, nunca preto — e marca `shareHeld` (palco/PiP
  // avisam com os botões Trocar janela / Tela inteira). Quando os frames
  // voltam, troca de volta para a faixa original. Sem troca automática
  // (decisão do Allef 2026-12-11 10:43). Tela inteira nunca segura — o
  // monitor continua renderizando.
  useEffect(() => {
    if (!sharing) return;
    const stream = screenStreamRef.current;
    const track = stream?.getVideoTracks()[0];
    if (!track) return;
    if (shareSourceKind !== "window") return;
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    void video.play().catch(() => undefined);
    const sample = document.createElement("canvas");
    sample.width = 64;
    sample.height = 36;
    const sampleCtx = sample.getContext("2d", { willReadFrequently: true });
    const holdCanvas = document.createElement("canvas");
    const settings = track.getSettings();
    holdCanvas.width = Math.min(settings.width ?? 1280, 1280);
    holdCanvas.height = Math.min(settings.height ?? 720, 720);
    const holdCtx = holdCanvas.getContext("2d");
    let holdStream: MediaStream | null = null;
    let holdTrack: MediaStreamTrack | null = null;
    let badStreak = 0;
    let lastTime = -1;
    let stopped = false;
    const setHeld = (held: boolean) => {
      if (shareHeldRef.current === held) return;
      shareHeldRef.current = held;
      setShareHeld(held);
      publishMyMeta();
    };
    const replacePublishedTrack = (next: MediaStreamTrack) => {
      const lk = lkRef.current;
      if (lk?.connected) void lk.replaceScreenTrack(next);
      for (const entry of pcsRef.current.values()) {
        if (entry.videoSender) void entry.videoSender.replaceTrack(next).catch(() => undefined);
      }
    };
    const startHold = () => {
      if (holdTrack || stopped) return;
      holdStream = holdCanvas.captureStream(30);
      holdTrack = holdStream.getVideoTracks()[0] ?? null;
      if (!holdTrack) return;
      holdTrackRef.current = holdTrack;
      replacePublishedTrack(holdTrack);
      setHeld(true);
    };
    const endHold = () => {
      if (!holdTrack) return;
      const orig = screenStreamRef.current?.getVideoTracks()[0];
      if (orig && orig.readyState === "live") replacePublishedTrack(orig);
      holdTrackRef.current = null;
      holdTrack.stop();
      holdTrack = null;
      holdStream = null;
      setHeld(false);
    };
    const iv = window.setInterval(() => {
      if (stopped || track.readyState !== "live") return;
      const hasFrame = video.videoWidth > 0;
      let luminance = 255;
      try {
        if (sampleCtx && hasFrame) {
          sampleCtx.drawImage(video, 0, 0, 64, 36);
          const data = sampleCtx.getImageData(0, 0, 64, 36).data;
          let sum = 0;
          for (let i = 0; i < data.length; i += 4) sum += ((data[i] ?? 0) + (data[i + 1] ?? 0) + (data[i + 2] ?? 0)) / 3;
          luminance = sum / (data.length / 4);
        }
      } catch {
        luminance = 255;
      }
      const timeAdvanced = video.currentTime !== lastTime;
      lastTime = video.currentTime;
      const stalled = track.muted || (hasFrame && (luminance < 8 || !timeAdvanced));
      if (stalled) {
        badStreak += 1;
        if (badStreak >= 3) startHold();
      } else {
        badStreak = 0;
        // Quadro bom: guarda no canvas do hold — é o que será publicado
        // se a fonte congelar.
        try {
          if (holdCtx && hasFrame) holdCtx.drawImage(video, 0, 0, holdCanvas.width, holdCanvas.height);
        } catch {
          /* ignore */
        }
        if (holdTrack) endHold();
      }
    }, 1000);
    return () => {
      stopped = true;
      window.clearInterval(iv);
      if (holdTrack) {
        const orig = screenStreamRef.current?.getVideoTracks()[0];
        if (orig && orig.readyState === "live") replacePublishedTrack(orig);
        holdTrack.stop();
        holdTrackRef.current = null;
      }
      video.srcObject = null;
      if (shareHeldRef.current) {
        shareHeldRef.current = false;
        setShareHeld(false);
      }
    };
  }, [sharing, localScreenStream, shareSourceKind, publishMyMeta]);

  // Adaptive quality: every 3s read real connection stats from each peer
  // connection and walk the ladder down on congestion, up (slowly) when the
  // path is clean. CPU-bound encoders (qualityLimitationReason) also step down.
  useEffect(() => {
    if (!sharing) return;
    const timer = window.setInterval(async () => {
      if (!sharingRef.current) return;
      if (shareOnSfuRef.current) return; // SFU: o LiveKit adapta sozinho
      let worstRtt = 0;
      let worstLoss = 0;
      let cpuBound = false;
      let minBandwidth = Number.POSITIVE_INFINITY;
      for (const [remoteId, entry] of pcsRef.current.entries()) {
        if (!entry.videoSender) continue;
        try {
          const stats = await entry.pc.getStats();
          let sent = 0;
          let lost = 0;
          stats.forEach((report) => {
            const r = report as unknown as Record<string, unknown>;
            if (r.type === "candidate-pair" && (r.state === "succeeded" || r.nominated === true)) {
              if (typeof r.currentRoundTripTime === "number") worstRtt = Math.max(worstRtt, r.currentRoundTripTime);
              if (typeof r.availableOutgoingBitrate === "number") minBandwidth = Math.min(minBandwidth, r.availableOutgoingBitrate);
            }
            if (r.type === "remote-inbound-rtp" && r.kind === "video") {
              if (typeof r.packetsLost === "number") lost = Math.max(lost, r.packetsLost);
            }
            if (r.type === "outbound-rtp" && r.kind === "video") {
              if (typeof r.packetsSent === "number") sent = r.packetsSent;
              if (r.qualityLimitationReason === "cpu") cpuBound = true;
            }
          });
          const prev = shareStatsRef.current.get(remoteId);
          if (prev && sent >= prev.sent && prev.sent > 0) {
            const sentDelta = sent - prev.sent;
            const lostDelta = Math.max(0, lost - prev.lost);
            if (sentDelta > 0) worstLoss = Math.max(worstLoss, lostDelta / (sentDelta + lostDelta));
          }
          shareStatsRef.current.set(remoteId, { sent, lost });
        } catch {
          /* stats unavailable on this peer */
        }
      }
      const tier = SHARE_TIERS[shareTierRef.current] ?? SHARE_TIERS[SHARE_START_TIER];
      const congested =
        worstRtt > 0.35 ||
        worstLoss > 0.05 ||
        cpuBound ||
        // A estimativa de banda começa baixa e sobe aos poucos: logo após
        // uma troca de degrau ela ainda não diz nada sobre a conexão.
        (Date.now() - shareTierChangedAtRef.current > 9000 && Number.isFinite(minBandwidth) && minBandwidth < tier.bitrate * 0.6);
      const clean = worstRtt > 0 && worstRtt < 0.15 && worstLoss < 0.01 && !cpuBound;
      setShareQuality({ tier: tier.label, rttMs: worstRtt > 0 ? Math.round(worstRtt * 1000) : null });
      // Contagem de espectadores (P2P, aproximação local): quantos peers
      // estão recebendo a tela agora. No SFU a contagem vem do data
      // channel (onScreenViewers) — este trecho só roda fora do SFU.
      let viewers = 0;
      for (const entry of pcsRef.current.values()) if (entry.screenAttached) viewers += 1;
      setShareViewers(viewers);
      // O adaptativo nunca sobe acima da qualidade escolhida no seletor
      // (o teto é a escolha do usuário, não o topo da escada).
      const allowed = allowedShareTiers(shareQualityChoiceRef.current);
      const lower = allowed.find((i) => i > shareTierRef.current);
      const higher = allowed.filter((i) => i < shareTierRef.current).pop();
      if (congested && lower !== undefined) {
        shareGoodStreakRef.current = 0;
        void applyShareTier(lower);
      } else if (clean) {
        shareGoodStreakRef.current += 1;
        if (shareGoodStreakRef.current >= 3 && higher !== undefined) {
          shareGoodStreakRef.current = 0;
          void applyShareTier(higher);
        }
      } else {
        shareGoodStreakRef.current = 0;
      }
    }, 3000);
    return () => window.clearInterval(timer);
  }, [sharing, applyShareTier]);

  return {
    peerId,
    voiceRoomId,
    isIn,
    participants,
    voiceStartedAt,
    muted,
    deafened,
    sharing,
    speaking,
    peerConnStates,
    voicePing,
    localScreenStream,
    remoteScreen,
    remoteScreens,
    selectedScreenPeerId,
    selectRemoteScreen,
    shareQuality,
    shareQualityChoice,
    changeShareQuality,
    shareViewers,
    remoteStreamMeta,
    setRemoteStreamHeld,
    shareHeld,
    shareSourceKind,
    streamPreviewsEnabled,
    setStreamPreviewsEnabled,
    hardwareAcceleration,
    setHardwareAcceleration,
    micError,
    micDetail,
    micDevices,
    selectedMicId,
    // O selectMic exposto já troca no meio da chamada (replaceTrack);
    // fora da voz, só grava a escolha para a próxima entrada.
    selectMic: switchMic,
    refreshMicDevices,
    outputDevices,
    selectedOutputId,
    selectOutput,
    refreshOutputDevices,
    applyOutputSink,
    supportsOutputSelection:
      typeof (HTMLAudioElement.prototype as unknown as { setSinkId?: unknown }).setSinkId === "function",
    joining,
    clearMicError: () => {
      setMicError(null);
      setMicDetail(null);
    },
    // Plateia de palco (1.0.16 — Pacote 9, P1-3): se a chamada atual é
    // como plateia (sem microfone) e o interruptor de "sala de palco"
    // (sons de entrada/saída desligados no palco).
    audience,
    setStageRoom: (isStage: boolean) => {
      isStageRoomRef.current = isStage;
    },
    join,
    leave,
    spectating,
    spectateRoomId,
    watchScreen,
    stopWatching,
    toggleMute,
    toggleDeafen,
    noiseMode,
    setNoiseMode,
    toggleNoiseReduction,
    noiseAutoOff,
    dismissNoiseAutoOff: () => setNoiseAutoOff(false),
    noiseCpuStats,
    toggleShare,
    startShare,
    videoOn,
    localVideoStream,
    remoteCameras,
    toggleVideo,
    startVideo,
    stopVideo: stopVideoInternal,
    shareSessionId,
    isDesktop,
    capturePicker,
    confirmCaptureSource,
    cancelCapturePicker,
    switchShareSource,
    registerAudioHost: (el: HTMLDivElement | null) => {
      audioHostRef.current = el;
    },
    peerVolumes,
    peerMuted,
    setPeerVolume,
    togglePeerMute,
    mutedUserIds,
    isUserMuted: (userId: string) => mutedUserIdsRef.current.includes(userId),
    toggleUserMute,
    soundMutedUserIds,
    isSoundMuted: (userId: string) => soundMutedUserIdsRef.current.includes(userId),
    toggleSoundMute,
    hiddenVideoUserIds,
    isVideoHidden: (userId: string) => hiddenVideoUserIdsRef.current.includes(userId),
    toggleHiddenVideo,
    voiceSounds,
    toggleVoiceSounds,
    joinSound,
    leaveSound,
    setJoinSound,
    setLeaveSound,
    previewVoiceCue,
    audioBlocked,
    resumeRemoteAudio,
  };
}

// ---------------------------------------------------------------------------
// Amigos (Task 10): lista, pedidos e adicionar — centro estilo Discord.
// ---------------------------------------------------------------------------
type Friend = ApiResponse<typeof api, "listFriends">["friends"][number];
type FriendRequestIn = ApiResponse<typeof api, "listFriendRequests">["incoming"][number];
type FriendRequestOut = ApiResponse<typeof api, "listFriendRequests">["outgoing"][number];

function FriendsCenter({
  friends,
  incoming,
  outgoing,
  friendsTab,
  onTab,
  addFriendName,
  onAddFriendName,
  friendsError,
  onAddFriend,
  addPending,
  onRespond,
  onRemove,
  confirmingRemoveFriend,
  onConfirmRemove,
  onOpenPv,
  onNewGroupDm,
}: {
  friends: Friend[];
  incoming: FriendRequestIn[];
  outgoing: FriendRequestOut[];
  friendsTab: "all" | "online" | "pending" | "add";
  onTab: (tab: "all" | "online" | "pending" | "add") => void;
  addFriendName: string;
  onAddFriendName: (v: string) => void;
  friendsError: string;
  onAddFriend: () => void;
  addPending: boolean;
  onRespond: (fromUserId: string, accept: boolean) => void;
  onRemove: (friendUserId: string) => void;
  confirmingRemoveFriend: string | null;
  onConfirmRemove: (friendUserId: string | null) => void;
  onOpenPv: (f: Friend) => void;
  onNewGroupDm: () => void;
}) {
  const [centerSearch, setCenterSearch] = useState("");
  const [moreFor, setMoreFor] = useState<string | null>(null);
  const onlineCount = friends.filter((f) => f.online).length;
  const list = (friendsTab === "online" ? friends.filter((f) => f.online) : friends).filter(
    (f) => !centerSearch.trim() || f.displayName.toLowerCase().includes(centerSearch.trim().toLowerCase()) || f.username.toLowerCase().includes(centerSearch.trim().toLowerCase()),
  );
  return (
    <section className="bg-[var(--surface)] overflow-hidden flex flex-col min-h-0 flex-1 min-w-0" aria-label="Amigos">
      <header className="h-12 shrink-0 px-4 border-b border-[var(--line)] shadow-sm flex items-center gap-2">
        <IconFriends className="w-6 h-6 text-[var(--muted)]" />
        <h2 className="font-semibold text-base text-[var(--heading)]">Amigos</h2>
        <span className="w-px h-6 bg-[var(--border)] mx-2" aria-hidden="true" />
        <div className="flex items-center gap-2" role="tablist" aria-label="Listas de amigos">
          {(
            [
              ["online", "Disponível"],
              ["all", "Todos"],
              ["pending", "Pendente"],
            ] as const
          ).map(([tab, label]) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={friendsTab === tab}
              onClick={() => onTab(tab)}
              className={`h-6 min-h-0 px-2 rounded text-[15px] font-medium flex items-center gap-1.5 ${friendsTab === tab ? "bg-[var(--selected)] text-white" : "text-[var(--dim)] hover:bg-[var(--hover)] hover:text-[var(--text)]"}`}
            >
              {label}
              {tab === "pending" && incoming.length > 0 && <span className="min-w-4 h-4 px-1 rounded-full bg-[var(--danger)] text-white text-[11px] font-bold leading-4 text-center">{incoming.length}</span>}
            </button>
          ))}
          <button type="button" role="tab" aria-selected={friendsTab === "add"} onClick={() => onTab("add")} className={`h-6 min-h-0 px-2 rounded text-[15px] font-medium ${friendsTab === "add" ? "text-[var(--ok)]" : "bg-[#248046] hover:bg-[#1a6334] text-white"}`}>
            Adicionar amigo
          </button>
        </div>
        <button type="button" onClick={onNewGroupDm} title="Novo grupo privado" aria-label="Novo grupo privado" className="ml-auto w-8 h-8 min-h-0 flex items-center justify-center text-[var(--dim)] hover:text-[var(--text)]">
          <IconUserPlus />
        </button>
      </header>
      <div className="flex-1 overflow-y-auto custom-scroll px-6 py-4 min-h-0">
        {(friendsTab === "all" || friendsTab === "online") && (
          <>
            <div className="relative">
              <input value={centerSearch} onChange={(e) => setCenterSearch(e.target.value)} type="text" placeholder="Buscar" aria-label="Buscar amigos" className={`${inputCls} pr-9`} />
              <IconSearch className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--muted)]" />
            </div>
            <p className="text-xs font-semibold text-[var(--muted)] mt-5 mb-2">{friendsTab === "online" ? `Disponível (${onlineCount})` : `Todos os amigos (${friends.length})`}</p>
          </>
        )}
        {friendsTab === "add" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onAddFriend();
            }}
            className="space-y-2.5 max-w-2xl"
          >
            <label htmlFor="add-friend-username" className="block text-base font-semibold text-[var(--heading)]">
              Nome de usuário do amigo
            </label>
            <div className="flex gap-2">
              <input
                id="add-friend-username"
                value={addFriendName}
                onChange={(e) => onAddFriendName(e.target.value)}
                type="text"
                placeholder="ex.: seu_usuario"
                autoComplete="off"
                className={inputCls}
              />
              <button type="submit" className={btnPrimary} disabled={addPending || !addFriendName.trim()}>
                {addPending ? "Enviando…" : "Adicionar"}
              </button>
            </div>
            {friendsError && <p className="text-xs text-rose-300">{friendsError}</p>}
            <p className="text-[11px] text-[var(--dim)]">O pedido aparece na aba Pendentes da outra pessoa. Vocês só viram amigos quando ela aceitar.</p>
          </form>
        )}
        {friendsTab === "pending" && (
          <>
            <p className="text-xs font-semibold text-[var(--muted)] mb-2">Pedidos recebidos</p>
            {incoming.length === 0 ? (
              <p className="text-xs text-[var(--dim)]">Nenhum pedido recebido.</p>
            ) : (
              incoming.map((r) => (
                <div key={r.fromUserId} className="h-[62px] px-2.5 -mx-2.5 border-t border-[var(--border)] rounded-lg flex items-center gap-3 hover:bg-[var(--hover)]">
                  <span className="w-9 h-9 rounded-full bg-[var(--accent)] text-[var(--accent-ink)] flex items-center justify-center font-bold shrink-0">
                    {r.fromDisplayName.charAt(0).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold truncate">{r.fromDisplayName}</p>
                    <p className="text-[11px] text-[var(--dim)] truncate">@{r.fromUsername} quer ser seu amigo</p>
                  </div>
                  <button type="button" onClick={() => onRespond(r.fromUserId, true)} className="px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:opacity-90 text-[var(--accent-ink)] text-xs font-bold">
                    Aceitar
                  </button>
                  <button type="button" onClick={() => onRespond(r.fromUserId, false)} className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-[var(--border)] text-xs">
                    Recusar
                  </button>
                </div>
              ))
            )}
            <p className="text-xs font-semibold text-[var(--muted)] mt-6 mb-2">Pedidos enviados</p>
            {outgoing.length === 0 ? (
              <p className="text-xs text-[var(--dim)]">Nenhum pedido enviado.</p>
            ) : (
              outgoing.map((r) => (
                <div key={r.toUserId} className="h-[62px] px-2.5 -mx-2.5 border-t border-[var(--border)] rounded-lg flex items-center gap-3 hover:bg-[var(--hover)]">
                  <span className="w-9 h-9 rounded-full bg-[var(--surface-3)] flex items-center justify-center font-bold shrink-0">
                    {r.toDisplayName.charAt(0).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold truncate">{r.toDisplayName}</p>
                    <p className="text-[11px] text-[var(--dim)] truncate">@{r.toUsername}, aguardando resposta</p>
                  </div>
                </div>
              ))
            )}
          </>
        )}
        {(friendsTab === "all" || friendsTab === "online") && (
          <>
            {list.length === 0 ? (
              <p className="text-sm text-[var(--muted)]">
                {friendsTab === "online" ? "Nenhum amigo online agora." : "Você ainda não tem amigos. Adicione pelo nome de usuário na aba Adicionar amigo."}
              </p>
            ) : (
              list.map((f) => (
                <div key={f.userId} className="h-[62px] px-2.5 -mx-2.5 border-t border-[var(--border)] rounded-lg flex items-center gap-3 hover:bg-[var(--hover)]">
                  <span className="relative w-9 h-9 rounded-full shrink-0">
                    {(() => {
                      // Foto do amigo (1.0.15, listFriends.avatarUrl),
                      // senão o avatar padrão determinístico por id.
                      const fSrc = resolveAvatarUrl(f.avatarUrl) ?? defaultAvatarUrlForUser(f.userId);
                      return fSrc ? (
                        <img src={fSrc} alt="" className="w-9 h-9 rounded-full object-cover" />
                      ) : (
                        <span className="w-9 h-9 rounded-full bg-[var(--accent)] text-[var(--accent-ink)] flex items-center justify-center font-bold">
                          {f.displayName.charAt(0).toUpperCase()}
                        </span>
                      );
                    })()}
                    <span className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-[var(--surface-2)] ${f.online ? "bg-[var(--ok)]" : "bg-[#80848e]"}`} title={f.online ? "Online" : "Offline"} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold truncate">{f.displayName}</p>
                    <p className="text-[11px] text-[var(--dim)] truncate">
                      {f.inVoice ? "Em um canal de voz" : f.online ? "Disponível" : "Offline"}
                    </p>
                  </div>
                  <button type="button" onClick={() => onOpenPv(f)} title="Mandar mensagem" aria-label={`Mandar mensagem para ${f.displayName}`} className="w-9 h-9 rounded-full bg-[var(--surface-2)] text-[var(--dim)] hover:text-white flex items-center justify-center">
                    <IconChat />
                  </button>
                  <span className="relative">
                    <button
                      type="button"
                      onClick={() => setMoreFor(moreFor === f.userId ? null : f.userId)}
                      title="Mais opções"
                      aria-label={`Mais opções de ${f.displayName}`}
                      aria-expanded={moreFor === f.userId}
                      className="w-9 h-9 rounded-full bg-[var(--surface-2)] text-[var(--dim)] hover:text-white flex items-center justify-center"
                    >
                      <IconDots />
                    </button>
                    {moreFor === f.userId && (
                      <>
                        <button type="button" aria-label="Fechar mais opções" className="fixed inset-0 z-40 cursor-default" onClick={() => setMoreFor(null)} />
                        <div className="absolute right-0 top-full mt-1 z-50 w-44 rounded-xl bg-[var(--surface-2)] border border-[var(--border-strong)] shadow-2xl p-1.5">
                          {confirmingRemoveFriend === f.userId ? (
                            <span className="flex items-center gap-1 px-1 py-1">
                              <button type="button" onClick={() => { onRemove(f.userId); setMoreFor(null); }} className="px-2.5 py-1.5 rounded-lg bg-[var(--danger)] hover:bg-[var(--danger-hover)] text-white text-xs font-semibold">
                                Remover?
                              </button>
                              <button type="button" onClick={() => onConfirmRemove(null)} className="px-2 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs">
                                Não
                              </button>
                            </span>
                          ) : (
                            <button type="button" onClick={() => onConfirmRemove(f.userId)} className="w-full text-left px-2.5 py-2 rounded-lg text-xs text-rose-300 hover:bg-rose-500/15">
                              Remover amigo
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </span>
                </div>
              ))
            )}
          </>
        )}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// App (desktop-first)
// ---------------------------------------------------------------------------
export function Modal({ title, onClose, children, wide, xwide, clear }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean; xwide?: boolean; /** Sem escurecer o app atrás, para a prévia aparecer. */ clear?: boolean }) {
  return (
    <div className={`fixed inset-0 z-50 ${clear ? "" : "bg-black/75"} flex items-center justify-center p-6`} role="dialog" aria-modal="true">
      <div className={`bg-[var(--surface)] ${clear ? "border border-[var(--border)]" : ""} rounded-lg w-full ${xwide ? "max-w-4xl" : wide ? "max-w-2xl" : "max-w-md"} p-5 space-y-4 max-h-[90vh] overflow-y-auto custom-scroll shadow-2xl`}>
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-bold text-base text-[var(--text)]">{title}</h3>
          <button type="button" onClick={onClose} aria-label="Fechar" className="text-[var(--dim)] hover:text-white px-2">
            <IconClose />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export const inputCls =
  "w-full bg-[var(--field)] border border-[var(--field)] focus:border-[var(--link)] rounded-md px-3 py-2 text-sm text-[var(--text)] placeholder:text-[var(--muted)] outline-none";
export const btnPrimary =
  "bg-[var(--accent)] text-[var(--accent-ink)] font-medium rounded-md px-4 py-2 text-sm hover:bg-[var(--accent-hover)] transition-colors disabled:opacity-40";
export const btnGhost =
  "bg-[var(--surface-3)] text-[var(--text)] hover:bg-[var(--border-strong)] rounded-md px-3 py-2 text-sm font-medium transition-colors";

export async function copyText(text: string, notify: (m: string) => void): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    notify("Copiado!");
    return;
  } catch {
    /* sem permissão de clipboard: tenta o caminho antigo */
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    document.body.removeChild(ta);
    notify("Copiado!");
  } catch {
    notify("Não foi possível copiar — selecione e copie manualmente.");
  }
}

// Copiar honesto (fix 2026-12-11 — "não está copiando o link de
// convidar"): devolve se copiou DE VERDADE, para o chamador só avisar
// sucesso quando copiou. Ordem dos caminhos:
//   1. desktop: clipboard do Electron via IPC (window.finfo — o main
//      escreve sem depender da permissão do renderer);
//   2. web: navigator.clipboard.writeText (a permissão também foi
//      liberada no main, então funciona no app instalado como reserva);
//   3. caminho antigo (textarea + execCommand).
// O bug era: os botões de convite faziam
// `void navigator.clipboard?.writeText(x).catch(() => undefined)` e
// avisavam "copiado" sem esperar — no app instalado o writeText
// rejeita (NotAllowedError: o permission handler do main negava
// clipboard-sanitized-write) e o usuário colava nada/lixo velho.
export async function copyToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (window.finfo?.writeClipboard) {
      if ((await window.finfo.writeClipboard(text)) === true) return true;
    }
  } catch {
    /* cai para os próximos caminhos */
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    /* cai para o caminho antigo */
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

// Link curto na tela (decisão 2026-12-11): o link do convite é exibido
// SEM o esquema — `finfo.rtsystems.app/invite/FNF-...` — mas o copiar
// continua com a URL completa. Não é domínio curto novo, só a exibição
// (em teste o host é outro, ex. 127.0.0.1:3146 — a regra é a mesma).
function displayInviteLink(url: string): string {
  return url.replace(/^https?:\/\//, "");
}

// Diagnóstico da conexão P2P por usuário (1.0.14): texto e cor do ponto
// que aparece na lista de voz e na grade de participantes. Sem isto, um
// par mudo por falha de ICE (ex.: Allef ↔ Magri) era invisível.
function peerConnLabel(st: PeerConnState): string {
  if (st.connection === "connected") {
    if (st.viaRelay === true) return "Conectado via relay (TURN) — o áudio passa pelo servidor da VPS";
    if (st.viaRelay === false) return "Conectado direto (P2P)";
    return "Conectado";
  }
  if (st.connection === "failed") return "Conexão falhou — tentando reconectar (se persistir, o relay TURN não resolveu o NAT)";
  if (st.connection === "disconnected") return "Conexão caiu — tentando reconectar";
  if (st.connection === "connecting" || st.ice === "checking") return "Conectando…";
  return `Conexão: ${st.connection}`;
}

function peerConnDotClass(st: PeerConnState): string {
  if (st.connection === "connected") return "bg-emerald-400";
  if (st.connection === "failed" || st.connection === "disconnected") return "bg-rose-400";
  return "bg-amber-400";
}

// Medidor de ping da voz (estilo Discord): barrinhas de sinal + ms no
// painel "Voz conectada". Verde abaixo de 100 ms, amarelo 100–200,
// vermelho acima; sem peer conectado, cinza com "— ms" — nunca um
// número inventado. O tooltip detalha o pior peer, direto vs relay
// (TURN) e o buffer de jitter médio.
function VoicePingMeter({ ping }: { ping: VoicePing | null }) {
  const ms = ping?.ms ?? null;
  const band = ms === null ? "none" : ms < 100 ? "good" : ms <= 200 ? "ok" : "bad";
  const color = band === "good" ? "#23A55A" : band === "ok" ? "#F0B232" : band === "bad" ? "#F23F43" : "#80848E";
  const filled = ms === null ? 0 : ms < 60 ? 4 : ms < 100 ? 3 : ms <= 200 ? 2 : 1;
  const title = ping
    ? `Ping da voz: ${ping.ms} ms${ping.peers > 1 ? ` (pior de ${ping.peers} pessoas)` : ""}, ${ping.viaRelay === true ? "via relay (TURN)" : ping.viaRelay === false ? "direto (P2P)" : "caminho desconhecido"}${ping.jitterMs !== null ? `, buffer de jitter ~${ping.jitterMs} ms` : ""}`
    : "Ping da voz: sem peers conectados para medir";
  return (
    <div
      className="shrink-0"
      title={title}
      aria-label={ping ? `Ping da voz: ${ping.ms} milissegundos` : "Ping da voz: sem peers conectados"}
      data-voice-ping=""
      data-ping-state={ping ? "ok" : "none"}
      data-ping-ms={ping ? String(ping.ms) : ""}
      data-ping-band={band}
    >
      <span className="flex items-end gap-[2px] h-[14px]" aria-hidden="true">
        {[5, 8, 11, 14].map((h, i) => (
          <span
            key={h}
            className="w-[3px] rounded-[1px]"
            style={{ height: h, background: i < filled ? color : "color-mix(in srgb, var(--color-white) 18%, transparent)" }}
          />
        ))}
      </span>
    </div>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const [toasts, setToasts] = useState<{ id: number; msg: string }[]>([]);
  const notify = useCallback((msg: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, msg }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3600);
  }, []);
  const onErr = useCallback(
    (e: unknown) => notify(e instanceof Error ? e.message : "Algo deu errado. Tente de novo."),
    [notify],
  );

  // (stateQuery fica depois da sessão, mais abaixo: o estado precisa do
  // token para marcar isSelf com a conta de quem está vendo.)

  // --- Session (real account login) ---
  // O servidor redireciona para /?token=<sessão> depois do login no Google
  // (main.tsx também guarda o token antes do App montar — isto aqui é a
  // segunda camada, caso a ordem mude). A URL é limpa no efeito abaixo.
  const [sessionToken, setSessionToken] = useState<string | null>(() => {
    try {
      const fromUrl = new URLSearchParams(window.location.search).get("token");
      if (fromUrl) {
        localStorage.setItem(SESSION_KEY, fromUrl);
        return fromUrl;
      }
      return localStorage.getItem(SESSION_KEY);
    } catch {
      return null;
    }
  });

  // Convite por LINK pendente: da URL (caminho ou ?invite=) ou do
  // localStorage (sobreviveu ao redirect do login Google). Enquanto existir,
  // a tela de entrada do convite tem prioridade sobre a tela principal.
  const [pendingInvite, setPendingInvite] = useState<string | null>(
    () => readPendingInviteFromUrl() ?? readStoredPendingInvite(),
  );
  // Depois de abrir o link sem estar logado: mostra a tela de login.
  const [inviteLoginRequested, setInviteLoginRequested] = useState(false);
  // Página pública (landing estilo Discord): na raiz para quem não está
  // logado no navegador e em /download|/conhecer para qualquer visitante.
  // App de desktop e quem tem convite pendente nunca caem nela sem pedir.
  const [showLanding, setShowLanding] = useState<boolean>(() => {
    try {
      const path = window.location.pathname.replace(/\/+$/, "") || "/";
      if (path === "/download" || path === "/conhecer") return true;
      return path === "/" && !isDesktopApp() && !localStorage.getItem(SESSION_KEY) && !readPendingInviteFromUrl() && !readStoredPendingInvite();
    } catch { return false; }
  });
  const enterFromLanding = useCallback(() => {
    setShowLanding(false);
    try { if (/^\/(download|conhecer)\/?$/.test(window.location.pathname)) window.history.replaceState({}, "", "/"); } catch { /* ignore */ }
  }, []);
  const clearPendingInvite = useCallback(() => {
    setPendingInvite(null);
    setInviteLoginRequested(false);
    try {
      localStorage.removeItem(PENDING_INVITE_KEY);
    } catch {
      /* ignore */
    }
  }, []);
  useEffect(() => {
    if (!pendingInvite) return;
    try {
      localStorage.setItem(PENDING_INVITE_KEY, pendingInvite);
    } catch {
      /* ignore */
    }
    // Limpa o código da barra de endereço (já está guardado) para não
    // reabrir o convite a cada recarregamento.
    try {
      if (readPendingInviteFromUrl()) window.history.replaceState({}, "", "/");
    } catch {
      /* ignore */
    }
  }, [pendingInvite]);

  // Erro do login Google (?google=erro&motivo=...) — lido da URL antes de
  // limpá-la, para a tela de login mostrar o que aconteceu.
  const [googleError, setGoogleError] = useState<string | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get("google") !== "erro") return null;
      const motivo = params.get("motivo");
      if (motivo === "state") return "A sessão do login com o Google expirou. Tente entrar de novo.";
      if (motivo === "conta") return "O Google não confirmou o e-mail desta conta. Use outra conta ou usuário e senha.";
      return "O login com o Google falhou. Tente de novo ou entre com usuário e senha.";
    } catch {
      return null;
    }
  });

  // Limpa os parâmetros do OAuth da URL depois de lê-los (token/erro).
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (!params.has("token") && !params.has("google") && !params.has("motivo")) return;
      params.delete("token");
      params.delete("google");
      params.delete("motivo");
      const qs = params.toString();
      window.history.replaceState(null, "", window.location.pathname + (qs ? `?${qs}` : "") + window.location.hash);
    } catch {
      /* URL indisponível */
    }
  }, []);
  const sessionQuery = useQuery({
    queryKey: ["session", sessionToken],
    queryFn: () => api.getSession({ token: sessionToken ?? "" }),
    enabled: Boolean(sessionToken),
  });
  const account: AccountInfo | null = sessionQuery.data?.account ?? null;

  useEffect(() => {
    if (sessionToken && sessionQuery.data && !sessionQuery.data.account) {
      try {
        localStorage.removeItem(SESSION_KEY);
      } catch {
        /* storage unavailable */
      }
      setSessionToken(null);
    }
  }, [sessionToken, sessionQuery.data]);

  // Estado com o token da sessão: o servidor marca isSelf na linha de
  // membro DA CONTA logada (sem token, vale o isSelf gravado, como antes).
  const stateQuery = useQuery({ queryKey: ["state", sessionToken ?? null], queryFn: () => api.getState({ token: sessionToken ?? undefined }), refetchInterval: 30000 });
  const state = stateQuery.data;

  // Tempo real (gateway WebSocket estilo Discord): mensagens, DMs,
  // presença e membros chegam por evento e invalidam as queries —
  // o polling vira só fallback (intervalos maiores nas queries).
  useGateway(sessionToken, (ev) => {
    const inv = (key: string) => void queryClient.invalidateQueries({ queryKey: [key] });
    switch (ev.t) {
      case "MESSAGE_CREATE":
      case "MESSAGE_UPDATE":
      case "MESSAGE_DELETE":
        inv("messages");
        inv("thread-messages");
        inv("inbox");
        break;
      case "DM_CREATE":
        inv("pv");
        inv("pv-threads");
        break;
      case "GUILD_ROLE_CREATE":
      case "GUILD_ROLE_UPDATE":
      case "GUILD_ROLE_DELETE":
      case "GUILD_MEMBER_UPDATE":
      case "CHANNEL_UPDATE":
      case "CHANNEL_DELETE":
      case "PRESENCE_UPDATE":
      case "GROUP_MEMBER_ADD":
      case "GROUP_MEMBER_REMOVE":
      case "GROUP_DELETE":
        inv("state");
        inv("friends");
        break;
      case "TYPING_START":
        inv("typing");
        break;
      case "NOTIFICATION_CREATE":
        inv("notifications");
        break;
      case "CALL_UPDATE":
        if (!callState || callState.callId !== ev.d.call_id) break;
        if (ev.d.status === "declined" && callState.phase === "calling") {
          notify(`${callState.targetName} não pode atender agora.`);
          void endCall(callState.callId);
        } else if (ev.d.status === "ended") {
          notify("Chamada encerrada.");
          setCallState(null);
          void voiceRef.current?.leave();
        }
        break;
      case "FRIEND_UPDATE":
        inv("friends");
        inv("friend-requests");
        break;
      case "READY":
      case "RESUMED":
        inv("state");
        inv("notifications");
        inv("friend-requests");
        inv("messages");
        inv("pv-threads");
        break;
      default:
        break;
    }
  });

  // Prévia pública do convite por LINK (nome, ícone, nº de membros) — não
  // exige sessão e não revela nada além disso.
  const inviteQuery = useQuery({
    queryKey: ["invite", pendingInvite],
    queryFn: () => api.resolveInvite({ code: pendingInvite ?? "" }),
    enabled: Boolean(pendingInvite),
    retry: false,
  });

  // Formulário de solicitação de entrada (1.0.16 — Pacote 9, P1-11):
  // diz o modo de entrada do grupo e as perguntas, quando o grupo
  // exige solicitação. A tela do convite mostra o formulário no lugar
  // do botão de entrar.
  const joinFormQuery = useQuery({
    queryKey: ["join-form", pendingInvite],
    queryFn: () => api.getJoinForm({ code: pendingInvite ?? "" }),
    enabled: Boolean(pendingInvite),
    retry: false,
  });
  // Solicitação enviada (groupId): o formulário vira a confirmação.
  const [joinRequestSent, setJoinRequestSent] = useState<string | null>(null);
  const requestToJoinMut = useMutation({
    mutationFn: (args: { groupId: string; answers: string[] }) => api.requestToJoin({ ...args, token: sessionToken ?? "" }),
    onSuccess: (_res, args) => {
      setJoinRequestSent(args.groupId);
      // Correção (1.0.16 — Pacote 10): o convite pendente é limpo do
      // localStorage assim que a solicitação é enviada — sem isso, ao
      // trocar de conta o próximo login caía na tela do convite em vez
      // do app. A tela de confirmação continua (joinRequestSent); só
      // a chave some, então um reload já abre o app normal.
      try {
        localStorage.removeItem(PENDING_INVITE_KEY);
      } catch {
        /* storage unavailable */
      }
      notify("Solicitação enviada — aguarde a aprovação.");
    },
    onError: onErr,
  });

  const handleAuthed = useCallback(
    (token: string) => {
      try {
        localStorage.setItem(SESSION_KEY, token);
      } catch {
        /* storage unavailable */
      }
      setSessionToken(token);
      void queryClient.invalidateQueries({ queryKey: ["state"] });
    },
    [queryClient],
  );

  // Login Google no desktop (Electron): o token volta pelo deep link
  // finfo://auth depois que o usuário entra com o Google no navegador do
  // sistema — o Google bloqueia o login dentro da janela do Electron
  // (user agent com "Electron" → "This browser or app may not be
  // secure"). O listener vive no App (não na AuthScreen) para não perder
  // o token se a tela de login remontar; token repetido é ignorado.
  useEffect(() => {
    if (!isDesktopApp()) return;
    let lastToken: string | null = null;
    let unsubscribe: (() => void) | undefined;
    try {
      unsubscribe = window.finfo?.onAuthToken?.((payload) => {
        if (payload.token) {
          if (payload.token === lastToken) return;
          lastToken = payload.token;
          handleAuthed(payload.token);
          return;
        }
        if (payload.error) {
          if (payload.error === "state") {
            setGoogleError("A sessão do login com o Google expirou. Tente entrar de novo.");
          } else if (payload.error === "conta") {
            setGoogleError("O Google não confirmou o e-mail desta conta. Use outra conta ou usuário e senha.");
          } else {
            setGoogleError("O login com o Google falhou. Tente de novo ou entre com usuário e senha.");
          }
        }
      });
    } catch {
      /* ponte do desktop indisponível: o login web continua funcionando */
    }
    return () => {
      try {
        unsubscribe?.();
      } catch {
        /* ignore */
      }
    };
  }, [handleAuthed]);

  // Convite por deep link no desktop (Electron): com o app já aberto, o
  // main entrega finfo://invite/<code> pelo evento (sem recarregar a
  // página — recarregar derrubaria uma chamada de voz ativa). O código
  // vira o pendingInvite normal: a tela do convite abre e o fluxo de
  // entrada (ou login) continua igual ao do link web. O preload guarda
  // o convite até este listener existir, então nada se perde se o evento
  // chegar antes da montagem.
  useEffect(() => {
    if (!isDesktopApp()) return;
    let unsubscribe: (() => void) | undefined;
    try {
      unsubscribe = window.finfo?.onDeepLink?.((payload) => {
        const code = (payload.code ?? "").trim().toUpperCase();
        if (!code) return;
        setInviteLoginRequested(false);
        setPendingInvite(code);
      });
    } catch {
      /* ponte do desktop indisponível: o link web continua funcionando */
    }
    return () => {
      try {
        unsubscribe?.();
      } catch {
        /* ignore */
      }
    };
  }, []);

  const logoutMut = useMutation({
    mutationFn: async () => {
      if (sessionToken) await api.logout({ token: sessionToken });
    },
    onSettled: () => {
      try {
        localStorage.removeItem(SESSION_KEY);
      } catch {
        /* storage unavailable */
      }
      setSessionToken(null);
      setModal(null);
    },
  });

  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [view, setView] = useState<"arena" | "voice">("arena");
  const [modal, setModal] = useState<null | "createGroup" | "invite" | "inviteShare" | "room">(null);
  // Configurações do canal (1.0.16 — Pacote 6): modal "Configurações do
  // canal" com as abas Visão geral / Permissões / Convites / Integrações
  // / Excluir canal. Aberto pelo "Editar sala" do menu da sala.
  const [channelSettings, setChannelSettings] = useState<{ group: Group; room: Group["rooms"][number] } | null>(null);
  // Troca rápida — Ctrl+K (1.0.16 — Pacote 6, P0-12).
  const [quickSwitchOpen, setQuickSwitchOpen] = useState(false);
  // Ver servidor como um cargo (1.0.16 — Pacote 6, P0-11): só
  // visualização — a lista de canais é recalculada como se o usuário
  // só tivesse os cargos escolhidos; nada muda no servidor.
  const [preview, setPreview] = useState<null | { groupId: string; roleIds: string[]; roleNames: string[]; visibleRoomIds: Set<string> }>(null);
  // Canal anterior (para o Enter com a busca vazia da troca rápida).
  const lastChannelRef = useRef<{ groupId: string; roomId: string } | null>(null);
  const currentChannelRef = useRef<{ groupId: string; roomId: string } | null>(null);
  // Configurações do sistema (estilo Discord): janela com categorias na
  // lateral esquerda (Minha Conta, Voz e Vídeo, Aparência) e o conteúdo à
  // direita. Aberta pela engrenagem ⚙️ do trilho esquerdo (e pelo nome
  // da conta). A aba lembrada na sessão é a que reabre.
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [newRoomType, setNewRoomType] = useState<"text" | "voice">("text");
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("account");
  const openSettings = useCallback((tab: SettingsTab) => {
    setSettingsTab(tab);
    setSettingsOpen(true);
  }, []);
  // Atualizações do app (só no .exe): estado do updater (electron-updater).
  // O main verifica sozinho ~12s depois de abrir e avisa por evento; o
  // usuário também pode verificar/baixar/instalar em Configurações →
  // Atualizações. A assinatura vive aqui (não na janela de configurações)
  // para o evento da verificação automática não se perder quando a janela
  // está fechada. No web não há updater — a aba mostra só o aviso.
  const [appVersion, setAppVersion] = useState<string | null>(null);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>("idle");
  const [updateVersion, setUpdateVersion] = useState<string | null>(null);
  const [updateProgress, setUpdateProgress] = useState(0);
  const [updateError, setUpdateError] = useState<string | null>(null);
  useEffect(() => {
    if (!isDesktopApp()) return;
    let cancelled = false;
    void getAppVersion().then((v) => {
      if (!cancelled && v) setAppVersion(v);
    });
    const off = onUpdateEvent((ev: UpdateEvent) => {
      if (cancelled) return;
      switch (ev.type) {
        case "checking":
          setUpdateStatus("checking");
          setUpdateError(null);
          break;
        case "available":
          setUpdateStatus("available");
          setUpdateVersion(ev.version);
          setUpdateError(null);
          break;
        case "not-available":
          setUpdateStatus("not-available");
          setUpdateVersion(null);
          setUpdateError(null);
          break;
        case "progress":
          setUpdateStatus("downloading");
          setUpdateProgress(ev.percent);
          break;
        case "downloaded":
          setUpdateStatus("downloaded");
          setUpdateVersion(ev.version);
          setUpdateProgress(100);
          break;
        case "error":
          setUpdateStatus("error");
          setUpdateError(ev.message);
          break;
      }
    });
    return () => {
      cancelled = true;
      off();
    };
  }, []);
  const handleCheckUpdates = useCallback(async () => {
    setUpdateStatus("checking");
    setUpdateError(null);
    const res = await checkForUpdates();
    if (!res.ok && res.error === "dev") {
      setUpdateStatus("error");
      setUpdateError("A verificação de atualizações só funciona no app instalado — não no modo de desenvolvimento.");
    }
    // Nos demais casos o resultado chega pelo evento do updater.
  }, []);
  const handleDownloadUpdate = useCallback(async () => {
    const res = await downloadUpdate();
    if (!res.ok) {
      setUpdateStatus("error");
      setUpdateError(
        res.error === "no-update"
          ? "Nenhuma atualização disponível para baixar."
          : "Não foi possível baixar a atualização. Tente de novo.",
      );
    }
  }, []);
  const handleQuitAndInstall = useCallback(async () => {
    await quitAndInstall();
  }, []);
  // Iniciar com o Windows (só no .exe): o valor é lido do sistema
  // operacional TODA vez que as configurações abrem — nunca de um flag
  // guardado — então o toggle mostra o que o Windows vai fazer de
  // verdade, mesmo que o usuário tenha mudado fora do app.
  const [autoStart, setAutoStartState] = useState<boolean | null>(null);
  const [autoStartSaving, setAutoStartSaving] = useState(false);
  useEffect(() => {
    if (!settingsOpen || !isDesktopApp()) return;
    let cancelled = false;
    void getAutoStart().then((res) => {
      if (!cancelled) setAutoStartState(res.ok ? res.enabled : null);
    });
    return () => {
      cancelled = true;
    };
  }, [settingsOpen]);
  const handleToggleAutoStart = useCallback(
    async (next: boolean) => {
      setAutoStartSaving(true);
      const res = await setAutoStart(next);
      setAutoStartSaving(false);
      if (res.ok) {
        setAutoStartState(res.enabled);
      } else {
        notify("Não foi possível mudar essa configuração no Windows. Tente de novo.");
        // Releitura para mostrar o valor real do SO, não o pedido.
        void getAutoStart().then((r) => {
          if (r.ok) setAutoStartState(r.enabled);
        });
      }
    },
    [notify],
  );
  // Fechar minimiza para a bandeja (1.0.14, só no .exe): mesmo padrão do
  // auto-start — o valor é lido do main TODA vez que as configurações
  // abrem; padrão ligado.
  const [minimizeToTray, setMinimizeToTrayState] = useState<boolean | null>(null);
  const [minimizeToTraySaving, setMinimizeToTraySaving] = useState(false);
  useEffect(() => {
    if (!settingsOpen || !isDesktopApp()) return;
    let cancelled = false;
    void getMinimizeToTray().then((res) => {
      if (!cancelled) setMinimizeToTrayState(res.ok ? res.enabled : null);
    });
    return () => {
      cancelled = true;
    };
  }, [settingsOpen]);
  const handleToggleMinimizeToTray = useCallback(
    async (next: boolean) => {
      setMinimizeToTraySaving(true);
      const res = await setMinimizeToTray(next);
      setMinimizeToTraySaving(false);
      if (res.ok) {
        setMinimizeToTrayState(res.enabled);
      } else {
        notify("Não foi possível mudar essa configuração. Tente de novo.");
        void getMinimizeToTray().then((r) => {
          if (r.ok) setMinimizeToTrayState(r.enabled);
        });
      }
    },
    [notify],
  );
  const [devOpen, setDevOpen] = useState(false);
  const [groupMenuOpen, setGroupMenuOpen] = useState(false);
  const [serverMenuCopyOpen, setServerMenuCopyOpen] = useState(false);
  // (o menu de temas do cabeçalho foi movido para Configurações → Aparência)
  const [invitePrefill, setInvitePrefill] = useState("");
  const [editingRoomId, setEditingRoomId] = useState<string | null>(null);
  const [pvTarget, setPvTarget] = useState<Member | null>(null);
  const [pvProfileOpen, setPvProfileOpen] = useState(true);
  const [hiddenDmThreads, setHiddenDmThreads] = useState<string[]>(() => {
    try { const v: unknown = JSON.parse(localStorage.getItem("finfo_hidden_dms") ?? "[]"); return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []; } catch { return []; }
  });
  // Painel "Gerenciar perfil e status" (1.0.15, item 5): abre ao clicar
  // no avatar/nome no painel do usuário.
  const [manageOwnOpen, setManageOwnOpen] = useState(false);
  // Fora da tela da chamada, a transmissão vira um mini-player flutuante
  // (igual ao Discord; ver `stageMinimized`). Fechar o mini-player da MINHA
  // transmissão esconde só a prévia, até a próxima transmissão.
  const [voicePipClosed, setVoicePipClosed] = useState(false);
  // Pessoa ampliada na visualização focada; null = a transmissão no palco.
  const [focusPeerId, setFocusPeerId] = useState<string | null>(null);
  const [voiceMembersOpen, setVoiceMembersOpen] = useState(false);
  // Controles do palco: aparecem com o mouse e somem depois de 2,5 s parado.
  const [stageHot, setStageHot] = useState(false);
  const stageHotTimerRef = useRef<number | null>(null);
  const wakeStage = useCallback(() => {
    setStageHot(true);
    if (stageHotTimerRef.current) window.clearTimeout(stageHotTimerRef.current);
    stageHotTimerRef.current = window.setTimeout(() => setStageHot(false), 2500);
  }, []);
  // PiP flutuante (1.0.12, mockup Clean): ancorado no canto da janela por
  // padrão e arrastável pelo cabeçalho — nunca dockado sobre o texto.
  // null = canto inferior direito; ao arrastar, vira posição fixa.
  const [pipPos, setPipPos] = useState<{ x: number; y: number } | null>(null);
  const [stageFullscreen, setStageFullscreen] = useState(false);
  // Modo teatro: fallback quando o fullscreen de verdade não engaja
  // (o .exe antigo nega a permissão e a promessa fica pendente para
  // sempre). O palco/PiP preenche a janela com CSS; Esc ou ⛶ sai.
  const [theaterMode, setTheaterMode] = useState<"stage" | "pip" | null>(null);
  // 1.0.7.1b: play() do vídeo remoto/PiP recusado por autoplay (a tela
  // demora a chegar e o gesto expirou) — acende o aviso no palco e o
  // próximo gesto (ou o botão) tenta de novo. Ver resumeScreenVideo.
  const [screenBlocked, setScreenBlocked] = useState(false);
  // 1.0.7.1b: timer de fallback do fullscreen — sem ref ele não podia
  // ser cancelado e reabria o teatro depois de fechado.
  const fsFallbackTimerRef = useRef<number | null>(null);
  // Tela fechada só para mim (estilo Discord): { peerId de quem transmite,
  // roomId }. A transmissão continua para os outros; o palco/PiP somem
  // para mim até eu clicar em "Assistir transmissão" — ou até outra
  // pessoa começar a transmitir. Não é "Encerrar Tela" (essa é do
  // transmissor e acaba com a live para todos).
  const [closedScreen, setClosedScreen] = useState<{ peerId: string; roomId: string } | null>(null);
  // Volume do áudio da transmissão de tela (só para quem assiste):
  // 0–100%, lembrado; independente do volume da voz (por pessoa) e dos
  // sons de entrada/saída. O mudo é separado do 0% para o slider não
  // perder o volume escolhido.
  const [screenVolume, setScreenVolume] = useState(() => {
    try {
      // A chave antiga gravava 0 sozinha na primeira abertura
      // (Number(null) é 0) e a transmissão começava muda: um 0 vindo dela
      // não foi escolha de ninguém.
      const saved = localStorage.getItem("finfo_screen_volume_v2") ?? (localStorage.getItem("finfo_screen_volume") || null);
      const v = Number(saved);
      if (localStorage.getItem("finfo_screen_volume_v2") === null && v === 0) return 100;
      return Number.isFinite(v) ? Math.min(100, Math.max(0, Math.round(v))) : 100;
    } catch { return 100; }
  });
  const [screenMuted, setScreenMuted] = useState(() => {
    try { return localStorage.getItem("finfo_screen_muted") === "1"; } catch { return false; }
  });
  useEffect(() => { try { localStorage.setItem("finfo_screen_volume_v2", String(screenVolume)); } catch { /* ignore */ } }, [screenVolume]);
  useEffect(() => { try { localStorage.setItem("finfo_screen_muted", screenMuted ? "1" : "0"); } catch { /* ignore */ } }, [screenMuted]);
  // Go Live (1.0.20): modo de visualização da voz (grade/focada, lembrado),
  // menus de engrenagem do palco/PiP (qualidade no meio da transmissão),
  // menu de botão direito da transmissão (mudo/volume), ajuda do
  // espectador, e o auto-pause do PiP quando o jogo está em foco.
  const [voiceViewMode, setVoiceViewMode] = useState<"grid" | "focused">(() => {
    try {
      return localStorage.getItem("finfo_voice_view_mode") === "focused" ? "focused" : "grid";
    } catch {
      return "grid";
    }
  });
  useEffect(() => { try { localStorage.setItem("finfo_voice_view_mode", voiceViewMode); } catch { /* ignore */ } }, [voiceViewMode]);
  const [pipMenuOpen, setPipMenuOpen] = useState(false);
  // Go Live — âncoras do menu da engrenagem (portal): o menu mede o
  // botão para se posicionar fora do .pip-box/.stage-box.
  const pipGearBtnRef = useRef<HTMLButtonElement | null>(null);
  const stageGearBtnRef = useRef<HTMLButtonElement | null>(null);
  // A mesma engrenagem na barra da chamada (serve a grade também).
  const barGearBtnRef = useRef<HTMLButtonElement | null>(null);
  const [barMenuOpen, setBarMenuOpen] = useState(false);
  // Go Live — prévia do PiP pausada quando o jogo está em foco (só
  // transmitindo JANELA: o FinFo perde o foco para o jogo).
  const [pipPreviewPaused, setPipPreviewPaused] = useState(false);
  const [stageMenuOpen, setStageMenuOpen] = useState(false);
  const [screenCtxMenu, setScreenCtxMenu] = useState<{ x: number; y: number } | null>(null);
  const [screenHelpOpen, setScreenHelpOpen] = useState(false);
  // Timer do clique no nome do membro/participante: 1 clique abre o
  // perfil, duplo clique assiste à transmissão — o clique espera 220 ms
  // para o duplo não abrir o perfil junto.
  const memberClickTimerRef = useRef<number | null>(null);
  // Acessibilidade (1.0.16 — Pacote 7): tamanho do texto (reescala as
  // vars --text-* do Tailwind no container raiz), movimento reduzido e
  // alto contraste (classes no container raiz, ver theme.css). Tudo
  // pessoal, salvo neste navegador.
  type TextSizePref = "normal" | "grande" | "extra";
  const [textSize, setTextSize] = useState<TextSizePref>(() => {
    try {
      const v = localStorage.getItem("finfo_text_size");
      return v === "grande" || v === "extra" ? v : "normal";
    } catch { return "normal"; }
  });
  useEffect(() => { try { localStorage.setItem("finfo_text_size", textSize); } catch { /* ignore */ } }, [textSize]);
  const [reduceMotion, setReduceMotion] = useState(() => {
    try { return localStorage.getItem("finfo_reduce_motion") === "1"; } catch { return false; }
  });
  useEffect(() => { try { localStorage.setItem("finfo_reduce_motion", reduceMotion ? "1" : "0"); } catch { /* ignore */ } }, [reduceMotion]);
  const [highContrast, setHighContrast] = useState(() => {
    try { return localStorage.getItem("finfo_high_contrast") === "1"; } catch { return false; }
  });
  useEffect(() => { try { localStorage.setItem("finfo_high_contrast", highContrast ? "1" : "0"); } catch { /* ignore */ } }, [highContrast]);
  const stageBoxRef = useRef<HTMLDivElement | null>(null);
  const pipBoxRef = useRef<HTMLDivElement | null>(null);
  const pipVideoRef = useRef<HTMLVideoElement | null>(null);
  const [reactions, setReactions] = useState<{ id: number; emoji: string; left: number }[]>([]);
  const [chatDraft] = useState(() => new DraftStore());
  const setChatText = chatDraft.set;
  const [chatError, setChatError] = useState("");
  // Print anexado ao chat da sala (data URL já reduzida, pronta para enviar).
  const [chatImage, setChatImage] = useState<string | null>(null);
  const [chatImageName, setChatImageName] = useState("");
  const chatImageInputRef = useRef<HTMLInputElement | null>(null);
  // Print aberto em tamanho grande (lightbox) e edição/exclusão de mensagem.
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [editingMessageId, setEditingMessageId] = useState<number | null>(null);
  const [editText, setEditText] = useState("");
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<number | null>(null);
  // Perfil estilo xat (Parte 1): cartão do membro ao clicar no nome dele
  // (lista de membros, autor no chat, voz). null = fechado.
  const [profileMember, setProfileMember] = useState<Member | null>(null);
  // Cartão de hover da lista de membros (1.0.13, item 4): o membro sob o
  // mouse + a posição do popover, perto da linha. O atraso de abertura e
  // a folga de fechamento vivem nos refs abaixo.
  const [hoverMember, setHoverMember] = useState<{ member: Member; x: number; y: number } | null>(null);
  const hoverOpenTimerRef = useRef<number | null>(null);
  const hoverCloseTimerRef = useRef<number | null>(null);
  // Seletor de emojis Unicode estilo Discord.
  // Menu de contexto do chat (Parte 2): botão direito numa mensagem.
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; msgId: number } | null>(null);
  // Menus de botão direito estilo Discord (1.0.6).
  const [userMenu, setUserMenu] = useState<{ x: number; y: number; member: Member; groupId: string | null; voiceRoomId: string | null } | null>(null);
  const [groupMenu, setGroupMenu] = useState<{ x: number; y: number; group: Group } | null>(null);
  const [roomMenu, setRoomMenu] = useState<{ x: number; y: number; room: Group["rooms"][number]; group: Group } | null>(null);
  const [folderMenu, setFolderMenu] = useState<{ x: number; y: number; folderId: string; folderName: string } | null>(null);
  const [categoryMenu, setCategoryMenu] = useState<{ x: number; y: number; groupId: string; categoryId: string; categoryName: string } | null>(null);
  const [noteEditor, setNoteEditor] = useState<Member | null>(null);
  const [friendNickEditor, setFriendNickEditor] = useState<Member | null>(null);
  const [serverNickEditor, setServerNickEditor] = useState<{ member: Member; groupId: string } | null>(null);
  const [confirmUnfriend, setConfirmUnfriend] = useState<Member | null>(null);
  const [serverSettingsGroup, setServerSettingsGroup] = useState<Group | null>(null);
  const rolesGuardRef = useRef<(() => boolean) | null>(null);
  // Central do Servidor (1.0.16 — Pacote 10, P1-18): página do grupo.
  const [serverHubGroup, setServerHubGroup] = useState<Group | null>(null);
  // Regras do servidor (1.0.16 — P0-8): tela de aceite das regras.
  const [rulesModalOpen, setRulesModalOpen] = useState(false);
  // Onboarding (1.0.16 — Pacote 9, P1-1): id do grupo com o modal de
  // entrada aberto (perguntas obrigatórias de antes de entrar). Abre
  // sozinho ao entrar num grupo com perguntas pendentes; fechar sem
  // responder deixa a barra "Complete seu onboarding" no chat e a aba
  // "Canais e Cargos" nas Config. do servidor.
  const [onboardingGroupId, setOnboardingGroupId] = useState<string | null>(null);
  // Aba ativa das Config. do servidor (estilo Discord, 1.0.14): a sidebar
  // troca a seção; sempre recomeça em "Visão geral" ao abrir o modal.
  const [serverSettingsTab, setServerSettingsTab] = useState<ServerSettingsTab>("overview");
  const [serverProfileGroup, setServerProfileGroup] = useState<Group | null>(null);
  const [eventModalGroup, setEventModalGroup] = useState<Group | null>(null);
  const [reportGroup, setReportGroup] = useState<Group | null>(null);
  const [categoryModalGroup, setCategoryModalGroup] = useState<Group | null>(null);
  const [categoryRename, setCategoryRename] = useState<{ groupId: string; categoryId: string; name: string } | null>(null);
  const [confirmDeleteCategory, setConfirmDeleteCategory] = useState<{ groupId: string; categoryId: string; name: string } | null>(null);
  const [folderCreateFor, setFolderCreateFor] = useState<Group | null>(null);
  const [folderRename, setFolderRename] = useState<{ id: string; name: string } | null>(null);
  const [confirmDeleteFolder, setConfirmDeleteFolder] = useState<{ id: string; name: string } | null>(null);
  const [confirmLeaveGroup, setConfirmLeaveGroup] = useState<Group | null>(null);
  const [confirmDeleteRoom, setConfirmDeleteRoom] = useState<{ room: Group["rooms"][number]; group: Group } | null>(null);
  const [confirmDeleteServer, setConfirmDeleteServer] = useState(false);
  // Central de notificações + chamada 1:1 (1.0.6).
  const [incomingCall, setIncomingCall] = useState<{ callId: string; fromUserId: string; fromName: string; notificationId: string } | null>(null);
  const [callState, setCallState] = useState<{ callId: string; targetUserId: string; targetName: string; phase: "calling" | "active" } | null>(null);
  // Pastas no trilho e categorias na lista de salas: recolhíveis,
  // lembradas (pastas) ou abertas por padrão (categorias).
  const [foldersOpen, setFoldersOpen] = useState<Record<string, boolean>>(() => {
    try {
      return (JSON.parse(localStorage.getItem("finfo_folders_open") ?? "{}") ?? {}) as Record<string, boolean>;
    } catch {
      return {};
    }
  });
  const [categoriesOpen, setCategoriesOpen] = useState<Record<string, boolean>>({});
  // Arrastar grupo no trilho (1.0.16 — Pacote 10, P1-16): soltar sobre
  // uma pasta move o grupo para ela; soltar fora de qualquer pasta
  // remove o grupo da pasta.
  const [dragGroupId, setDragGroupId] = useState<string | null>(null);
  const [eventsOpen, setEventsOpen] = useState(false);
  // Mensagens de usuários ignorados reveladas (1.0.6).
  const [revealedIgnored, setRevealedIgnored] = useState<Set<number>>(new Set());
  // Campos dos modais dos menus (1.0.6): inicializados ao abrir o modal.
  const [serverSettingsName, setServerSettingsName] = useState("");
  const [serverSettingsIcon, setServerSettingsIcon] = useState("🛡️");
  const [serverSettingsIconUrl, setServerSettingsIconUrl] = useState("");
  const [serverSettingsIconError, setServerSettingsIconError] = useState("");
  // Perfil do servidor (1.0.16 — P0-13, Pacote 4): descrição (máx.
  // 1024), cor da faixa (hex ou "" = sem faixa) e características/tags
  // (máx. 20, 30 chars cada). Inicializados em openServerSettings.
  const [serverSettingsDescription, setServerSettingsDescription] = useState("");
  const [serverSettingsBannerColor, setServerSettingsBannerColor] = useState("");
  const [serverSettingsFeatures, setServerSettingsFeatures] = useState<string[]>([]);
  const [serverSettingsNewFeature, setServerSettingsNewFeature] = useState("");
  const [transferTargetId, setTransferTargetId] = useState("");
  // Moderação (1.0.16 — P0-3/P0-4): alvo + campos dos modais de
  // castigo/expulsar/banir, abertos pelo menu do membro ou pela aba
  // Membros das Config. do servidor.
  const [timeoutTarget, setTimeoutTarget] = useState<ModTarget | null>(null);
  const [timeoutDuration, setTimeoutDuration] = useState(600);
  const [timeoutReason, setTimeoutReason] = useState("");
  const [kickTarget, setKickTarget] = useState<ModTarget | null>(null);
  const [kickReason, setKickReason] = useState("");
  const [banTarget, setBanTarget] = useState<ModTarget | null>(null);
  const [banReason, setBanReason] = useState("");
  // Modo lento (1.0.16 — P0-10): até quando não posso enviar nesta sala
  // (definido ao enviar com slowmode ou ao receber o erro do servidor).
  const [slowmodeUntilMs, setSlowmodeUntilMs] = useState<number | null>(null);
  const [slowmodeNow, setSlowmodeNow] = useState(() => Date.now());
  useEffect(() => {
    if (slowmodeUntilMs === null) return;
    const t = window.setInterval(() => setSlowmodeNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [slowmodeUntilMs]);
  // Layout Discord (medidas fixas): servidores 72px, canais 240px,
  // chat flexível, membros 240px.
  const channelWidth = 240;
  const membersWidth = 240;
  // Barra superior (1.0.16 — Pacote 5): Caixa de Entrada, Ajuda e o
  // modal "Baixar apps" do trilho.
  const [inboxOpen, setInboxOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [downloadAppsOpen, setDownloadAppsOpen] = useState(false);
  const [serverProfileNick, setServerProfileNick] = useState("");
  const [serverProfileAvatar, setServerProfileAvatar] = useState("");
  const [serverProfileAvatarUrl, setServerProfileAvatarUrl] = useState("");
  const [eventName, setEventName] = useState("");
  const [eventDesc, setEventDesc] = useState("");
  const [eventRoomId, setEventRoomId] = useState("");
  const [eventWhen, setEventWhen] = useState("");
  const [reportReason, setReportReason] = useState("Spam");
  const [reportDetails, setReportDetails] = useState("");
  const [categoryName, setCategoryName] = useState("");
  const [folderName, setFolderName] = useState("");
  // Cor da pasta nova (1.0.16 — Pacote 10, P1-16): null = sem cor.
  const [folderColor, setFolderColor] = useState<string | null>(null);
  const [noteText, setNoteText] = useState("");
  const [friendNickText, setFriendNickText] = useState("");
  const [serverNickText, setServerNickText] = useState("");
  const [pvDraft] = useState(() => new DraftStore());
  const setPvText = pvDraft.set;
  const [pvError, setPvError] = useState("");
  // Task 7 — responder, reações, fixadas, busca, menções.
  const [replyTo, setReplyTo] = useState<{ id: number; senderName: string; text: string } | null>(null);
  const [reactPickerFor, setReactPickerFor] = useState<number | null>(null);
  const [pinnedOpen, setPinnedOpen] = useState(false);
  // Cabeçalho do chat (1.0.16 — Pacote 7, igual ao Discord): Tópicos,
  // sino de notificação do canal, fixadas, membros e busca, nesta ordem.
  // Só um painel do cabeçalho fica aberto por vez.
  const [topicsOpen, setTopicsOpen] = useState(false);
  const [channelNotifOpen, setChannelNotifOpen] = useState(false);
  // Cabeçalho enxuto (Task 3): busca e menu ficam atrás de botões — só o
  // nome da sala e o estado da voz aparecem de cara.
  const [chatSearchOpen, setChatSearchOpen] = useState(false);
  const [chatMenuOpen, setChatMenuOpen] = useState(false);
  // Lista de membros enxuta (Task 3): offline atrás de toggle. null = auto
  // (aberto quando ninguém está na voz). O estado lembrado vale quando o
  // usuário já escolheu.
  const [offlineOpen, setOfflineOpen] = useState<boolean | null>(() => {
    try { const v = localStorage.getItem("finfo_offline_open"); return v === null ? null : v === "1"; } catch { return null; }
  });
  useEffect(() => {
    if (offlineOpen === null) return;
    try { localStorage.setItem("finfo_offline_open", offlineOpen ? "1" : "0"); } catch { /* ignore */ }
  }, [offlineOpen]);
  // Toggle do painel de membros (1.0.12, mockup Clean): o botão 👥 no
  // cabeçalho do chat mostra/esconde a coluna da direita.
  const [membersOpen, setMembersOpen] = useState(true);
  // Janela estreita: a lista de membros dá lugar à conversa (o botão do topo
  // continua abrindo quando a pessoa quiser).
  useEffect(() => {
    const narrow = window.matchMedia("(max-width: 1100px)");
    const apply = () => setMembersOpen(!narrow.matches);
    if (narrow.matches) apply();
    narrow.addEventListener("change", apply);
    return () => narrow.removeEventListener("change", apply);
  }, []);
  const [chatSearch, setChatSearch] = useState("");
  const [searchResults, setSearchResults] = useState<{ id: number; roomId: string; roomName: string; senderName: string; text: string; image: string | null; time: string; createdAt: string }[] | null>(null);
  // 1.0.16 — PACOTE 8: filtros da busca (de:/em:/tem:/menciona:,
  // datas, tipo de autor), tópicos, Caixa de Entrada e eventos.
  type SearchFilters = { fromUserId: string; inRoomId: string; has: "" | "link" | "attachment" | "file"; mentionsUserId: string; before: string; after: string; authorType: "" | "user" | "bot" };
  const EMPTY_SEARCH_FILTERS: SearchFilters = { fromUserId: "", inRoomId: "", has: "", mentionsUserId: "", before: "", after: "", authorType: "" };
  const [searchFilters, setSearchFilters] = useState<SearchFilters>(EMPTY_SEARCH_FILTERS);
  const [searchFiltersOpen, setSearchFiltersOpen] = useState(false);
  type ThreadItem = ApiResponse<typeof api, "listThreads">["threads"][number];
  const [activeThread, setActiveThread] = useState<ThreadItem | null>(null);
  const [threadCreateOpen, setThreadCreateOpen] = useState(false);
  const [topicsSearch, setTopicsSearch] = useState("");
  const [threadName, setThreadName] = useState("");
  const [threadPrivate, setThreadPrivate] = useState(false);
  const [threadFirstMsg, setThreadFirstMsg] = useState("");
  const [threadText, setThreadText] = useState("");
  const [inboxTab, setInboxTab] = useState<"unread" | "mentions" | "favorites" | "reminders" | "scheduled">("unread");
  const [inboxSearch, setInboxSearch] = useState("");
  const [eventsModalOpen, setEventsModalOpen] = useState(false);
  const [eventStep, setEventStep] = useState(1);
  const [eventKind, setEventKind] = useState<"voice" | "external">("voice");
  const [eventLocation, setEventLocation] = useState("");
  const [eventCover, setEventCover] = useState("");
  const [dmCreateOpen, setDmCreateOpen] = useState(false);
  const [newGroupDmOpen, setNewGroupDmOpen] = useState(false);
  const [ctxSubmenu, setCtxSubmenu] = useState<"forward" | "reminder" | "apps" | null>(null);
  const [highlightId, setHighlightId] = useState<number | null>(null);
  const [mentionOpen, setMentionOpen] = useState(false);
  const [mentionCandidates, setMentionCandidates] = useState<string[]>([]);
  // Campo de mensagem: "+" anexa imagem; "Apps" abre o diretório de apps
  // do grupo e só aparece quando há comando de bot instalado.
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [appsDirectoryOpen, setAppsDirectoryOpen] = useState(false);
  // Config. de notificação do servidor (menu do servidor, Pacote 7):
  // modal com silenciar grupo + nível + ocultar silenciados.
  const [serverNotifGroup, setServerNotifGroup] = useState<Group | null>(null);
  // Slash commands (Fase 3): comandos dos bots instalados no grupo,
  // com seletor ao digitar "/" no chat. Cache por grupo (1 busca por
  // grupo; o cache morre com a sessão).
  type GroupCommandOption = { name: string; description: string; type: number; required: boolean };
  type GroupCommand = { id: string; appId: string; appName: string; name: string; description: string; options: GroupCommandOption[] };
  const [slashCommands, setSlashCommands] = useState<GroupCommand[]>([]);
  const [slashOpen, setSlashOpen] = useState(false);
  const slashCacheRef = useRef(new Map<string, GroupCommand[]>());
  // Activities (Fase 4): atividades dos bots instalados no grupo, com
  // menu de lançamento na barra de voz e painel com iframe. Cache por
  // grupo, igual ao dos slash commands.
  type GroupActivity = { id: string; appId: string; appName: string; name: string; description: string; url: string; createdAt: string };
  const [groupActivities, setGroupActivities] = useState<GroupActivity[]>([]);
  const [activityMenuOpen, setActivityMenuOpen] = useState(false);
  const [activeActivity, setActiveActivity] = useState<GroupActivity | null>(null);
  const activityCacheRef = useRef(new Map<string, GroupActivity[]>());
  const activityFrameRef = useRef<HTMLIFrameElement | null>(null);
  // Task 6 — PV com print/resposta/edição + lista de conversas.
  const [pvReplyTo, setPvReplyTo] = useState<{ id: number; senderName: string; text: string } | null>(null);
  const [pvImage, setPvImage] = useState<string | null>(null);
  const [pvImageName, setPvImageName] = useState("");
  const pvImageInputRef = useRef<HTMLInputElement | null>(null);
  const [pvEditingId, setPvEditingId] = useState<number | null>(null);
  const [pvEditText, setPvEditText] = useState("");
  const [pvConfirmingDeleteId, setPvConfirmingDeleteId] = useState<number | null>(null);
  const [pvReactPickerFor, setPvReactPickerFor] = useState<number | null>(null);
  const [roomsOpen, setRoomsOpen] = useState(() => {
    try { const v = localStorage.getItem("finfo_rooms_open"); return v === null ? true : v === "1"; } catch { return true; }
  });
  // Busca da sidebar (mockup Clean): filtra as salas de texto por nome.
  const [roomSearch, setRoomSearch] = useState("");
  // Canais de voz (modelo Discord): seção própria, recolhível como a de texto.
  const [voiceRoomsOpen, setVoiceRoomsOpen] = useState(() => {
    try { const v = localStorage.getItem("finfo_voice_rooms_open"); return v === null ? true : v === "1"; } catch { return true; }
  });
  useEffect(() => { try { localStorage.setItem("finfo_voice_rooms_open", voiceRoomsOpen ? "1" : "0"); } catch { /* ignore */ } }, [voiceRoomsOpen]);
  // Canal de voz selecionado (1.0.14): 1 clique seleciona, duplo clique
  // (ou Enter) entra/troca de sala — o Allef pediu 2 cliques para trocar.
  const [selectedVoiceRoomId, setSelectedVoiceRoomId] = useState<string | null>(null);
  const [friendsDmOpen, setFriendsDmOpen] = useState(() => {
    try { const v = localStorage.getItem("finfo_friends_dm_open"); return v === null ? true : v === "1"; } catch { return true; }
  });
  useEffect(() => { try { localStorage.setItem("finfo_rooms_open", roomsOpen ? "1" : "0"); } catch { /* ignore */ } }, [roomsOpen]);
  useEffect(() => { try { localStorage.setItem("finfo_friends_dm_open", friendsDmOpen ? "1" : "0"); } catch { /* ignore */ } }, [friendsDmOpen]);
  const [pvSeen, setPvSeen] = useState<Record<string, number>>(() => {
    try {
      return (JSON.parse(localStorage.getItem("finfo_pv_seen") ?? "{}") ?? {}) as Record<string, number>;
    } catch {
      return {};
    }
  });
  // Task 10 — navegação estilo Discord: Amigos x grupo.
  const [navMode, setNavMode] = useState<"group" | "friends">("group");
  const [friendsTab, setFriendsTab] = useState<"all" | "online" | "pending" | "add">("all");
  const [addFriendName, setAddFriendName] = useState("");
  const [friendsError, setFriendsError] = useState("");
  const [confirmingRemoveFriend, setConfirmingRemoveFriend] = useState<string | null>(null);
  const lastTypingSentRef = useRef(0);
  const chatInputRef = useRef<HTMLTextAreaElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const pvEndRef = useRef<HTMLDivElement | null>(null);
  const pvNearBottomRef = useRef(true);
  const [pvListRef, trackPvEnd] = useStickToEnd(pvNearBottomRef);
  const chatNearBottomRef = useRef(true);
  const [chatListRef, trackChatEnd] = useStickToEnd(chatNearBottomRef);
  const [chatHasNewBelow, setChatHasNewBelow] = useState(false);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const [rolePreview, setRolePreview] = useState<RolePreview | null>(null);
  const previewRoles = useCallback((p: RolePreview | null) => startTransition(() => setRolePreview(p)), []);
  const groups = useMemo(() => withRolePreview(state?.groups ?? [], rolePreview), [state?.groups, rolePreview]);
  const group: Group | undefined =
    groups.find((g) => g.id === activeGroupId && g.unlocked) ?? groups.find((g) => g.unlocked) ?? groups[0];
  // Colapso de categorias sincronizado (1.0.16 — Pacote 10, P1-17): ao
  // trocar de grupo, o colapso salvo no servidor (getState) vira o
  // estado local — outro cliente mostra o mesmo colapso. O ref guarda
  // para qual grupo já foi aplicado, para os refetches do estado não
  // desfazerem um toggle local. O toggle grava no servidor sem
  // invalidar o estado (o local já está certo; o servidor só guarda).
  const collapsedSyncedGroupRef = useRef<string | null>(null);
  const setCategoryCollapsedMut = useMutation({
    mutationFn: (args: { groupId: string; categoryId: string; collapsed: boolean }) =>
      api.setCategoryCollapsed({ ...args, token: sessionToken ?? "" }),
    onError: onErr,
  });
  useEffect(() => {
    if (!group?.id) return;
    if (collapsedSyncedGroupRef.current === group.id) return;
    collapsedSyncedGroupRef.current = group.id;
    const collapsed = new Set(group.collapsedCategoryIds ?? []);
    setCategoriesOpen((prev) => {
      const next = { ...prev };
      for (const c of group.categories ?? []) next[c.id] = !collapsed.has(c.id);
      return next;
    });
  }, [group?.id, group?.collapsedCategoryIds]);
  const room: Group["rooms"][number] | undefined =
    group?.rooms.find((r) => r.id === activeRoomId) ?? group?.rooms[0];
  // Modo lento (1.0.16 — P0-10): segundos restantes do cooldown nesta
  // sala (0 = pode enviar). Quem tem bypassSlowmode no canal ignora.
  const slowmodeRemaining =
    room && room.slowmodeSeconds > 0 && slowmodeUntilMs !== null && !room.myPermissions.includes("bypassSlowmode")
      ? Math.max(0, Math.ceil((slowmodeUntilMs - slowmodeNow) / 1000))
      : 0;
  const self: Member | undefined = group?.members.find((m) => m.isSelf) ?? group?.members[0];
  const profile = state?.profile;
  const allowed = Boolean(room && room.myPermissions.includes("viewChannel"));

  // Permissões no grupo (Partes 3 e 4): admin = quem tem a tag "Admin"
  // do grupo; editar tags = admin ou permissão concedida pelo admin.
  // Tudo calculado do estado — o servidor revalida em cada ação.
  // 1.0.13: o admin do app (state.isAppAdmin, FINFO_ADMIN_USER_ID) é
  // admin em TODOS os grupos — o bypass do servidor vale nas actions,
  // e a UI precisa mostrar os controles em vez de escondê-los.
  const selfMember = group?.members.find((m) => m.isSelf) ?? null;
  const amAdmin = Boolean(state?.isAppAdmin) || Boolean(group?.isAdmin);
  // Regras do servidor (1.0.16 — P0-8): estou pendente quando o grupo
  // tem regras e eu não aceitei nem fui verificado manualmente. Admin
  // do app e admin do grupo são isentos (o servidor decide de verdade;
  // aqui é só a UX da barra — o envio também é travado no servidor).
  const rulesPending =
    Boolean(group) &&
    (group?.rules.length ?? 0) > 0 &&
    selfMember !== null &&
    !selfMember.rulesAccepted &&
    !selfMember.verified &&
    !state?.isAppAdmin &&
    !group?.isAdmin;

  // Canal com spoiler (1.0.16 — Pacote 9, P1-7): sem o opt-in salvo,
  // a lista de mensagens some atrás da tela de aviso e o input trava.
  // O opt-in vive em user_room_settings (spoiler_opt_in) e vem em
  // room.spoilerOptIn pelo estado.
  const spoilerBlocked = Boolean(room?.isSpoiler && !room?.spoilerOptIn);

  // Fecha o menu de contexto do chat com Esc (o clique fora fecha pelo
  // backdrop do próprio menu).
  useEffect(() => {
    if (!contextMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setContextMenu(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [contextMenu]);

  // Troca rápida — Ctrl+K (1.0.16 — Pacote 6, P0-12): abre/fecha o
  // modal em qualquer lugar do app (inclusive com o foco no chat).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setQuickSwitchOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Canal anterior (troca rápida): guarda o canal de antes da última
  // troca, para o Enter com a busca vazia voltar para ele.
  useEffect(() => {
    if (!group || !room) return;
    const cur = { groupId: group.id, roomId: room.id };
    const prev = currentChannelRef.current;
    if (prev && (prev.groupId !== cur.groupId || prev.roomId !== cur.roomId)) {
      lastChannelRef.current = prev;
    }
    currentChannelRef.current = cur;
  }, [group, room]);

  const voiceRef = useRef<VoiceApi | null>(null);
  const callStateRef = useRef(callState);
  useEffect(() => {
    callStateRef.current = callState;
  }, [callState]);
  // Sinal "call-end" do outro lado (1.0.6): encerra a UI da chamada e sai
  // da sala call-* (o useVoice chama isto via onCallEnd).
  const handleCallEndSignal = useCallback(() => {
    const cur = callStateRef.current;
    if (!cur) return;
    if (voiceRef.current?.voiceRoomId !== `call-${cur.callId}`) return;
    notify("📞 Chamada encerrada.");
    setCallState(null);
    void voiceRef.current?.leave();
  }, [notify]);

  const voice = useVoice(self?.name ?? "Você", notify, sessionToken, handleCallEndSignal);
  // Entrar na voz de uma sala (1.0.16 — Pacote 9, P1-3): palco entra
  // como plateia (sem microfone) quando eu não sou orador — o estado
  // do palco diz quem fala; sem estado (erro de rede), entra como
  // plateia para não abrir o microfone à toa. Sala comum entra com
  // microfone, como antes.
  const joinVoiceRoom = (roomId: string) => {
    void (async () => {
      const target = state?.groups.flatMap((g) => g.rooms).find((x) => x.id === roomId);
      let audience = false;
      if (target?.type === "stage") {
        try {
          const st = await api.getStageState({ roomId, token: sessionToken ?? "" });
          audience = !st.amSpeaker;
        } catch {
          audience = true;
        }
      }
      void voice.join(roomId, audience ? { audience: true } : undefined);
    })();
  };
  // Sala de palco atual (1.0.16 — Pacote 9, P1-3): desliga os sons de
  // entrada/saída da voz enquanto a sala ativa for um palco.
  useEffect(() => {
    voice.setStageRoom(room?.type === "stage");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.type]);
  // Seleção do canal de voz segue a sala real (1.0.14): entrar por outro
  // caminho (barra de voz, etc.) também marca o canal como selecionado.
  useEffect(() => {
    if (voice.voiceRoomId) setSelectedVoiceRoomId(voice.voiceRoomId);
  }, [voice.voiceRoomId]);
  useEffect(() => {
    voiceRef.current = voice;
  });
  const inThisRoomVoice = Boolean(room) && voice.voiceRoomId === room?.id;
  // Sessões de compartilhamento sem voz da sala de voz atual (1.0.12):
  // Estes hooks ficam ANTES dos early returns abaixo (React #310: um
  // hook depois de um return condicional quebra a ordem dos hooks entre
  // o render de "Carregando" e o render com estado).
  // quem transmite sem entrar na voz aparece na grade da view de voz.
  // 1.0.13: a sala é a da voz, senão a assistida, senão a de texto —
  // trocar de sala de texto não muda de qual sala vêm as sessões.
  // Sem voz, vale o canal aberto na tela da chamada.
  const openVoiceRoomId = view === "voice" && group?.rooms.some((r) => r.id === selectedVoiceRoomId) ? selectedVoiceRoomId : null;
  const shareRoomId = voice.voiceRoomId ?? voice.spectateRoomId ?? openVoiceRoomId ?? room?.id ?? null;
  const [voiceActivityTick, setVoiceActivityTick] = useState(0);
  const [shareSessions, setShareSessions] = useState<{ sessionId: string; peerId: string; displayName: string; kind: string; userId: string }[]>([]);
  useEffect(() => {
    if (!shareRoomId || !sessionToken) return;
    let alive = true;
    const load = async () => {
      try {
        const res = await api.roomShareSessions({ roomId: shareRoomId, token: sessionToken });
        if (alive) setShareSessions(res.sessions);
      } catch {
        /* próximo ciclo tenta de novo */
      }
    };
    void load();
    let turn = 0;
    const iv = window.setInterval(() => {
      if (!voiceActivityLive() || ++turn % 4 === 0) void load();
    }, 5000);
    return () => {
      alive = false;
      window.clearInterval(iv);
    };
    // voiceActivityTick: alguém começou ou parou em algum canal de voz.
  }, [shareRoomId, sessionToken, voiceActivityTick]);

  // Activities (Fase 4): lançar abre o painel com o iframe e define a
  // presença ("Jogando <nome>"); fechar o painel limpa a presença.
  const launchActivity = (activity: GroupActivity) => {
    setActivityMenuOpen(false);
    setActiveActivity(activity);
    if (sessionToken && room) {
      void api
        .setMyPresence({ name: activity.name, details: `Na sala ${room.name}`, token: sessionToken })
        .then(() => void queryClient.invalidateQueries({ queryKey: ["state"] }))
        .catch(() => undefined);
    }
  };
  const closeActivity = () => {
    if (!activeActivity) return;
    setActiveActivity(null);
    if (sessionToken) {
      void api
        .setMyPresence({ token: sessionToken })
        .then(() => void queryClient.invalidateQueries({ queryKey: ["state"] }))
        .catch(() => undefined);
    }
  };

  // Ponte postMessage com a Activity aberta (Fase 4): só aceita
  // mensagens da origem da URL da atividade; responde getContext/ready
  // e aplica setActivity como presença do usuário. O SDK da atividade
  // está em client/src/activity-sdk.ts (protocolo em docs/finfo-api.md §4.3).
  useEffect(() => {
    if (!activeActivity) return;
    let activityOrigin: string;
    try {
      activityOrigin = new URL(activeActivity.url).origin;
    } catch {
      return;
    }
    const buildContext = () => ({
      user: { id: account?.id ?? "", username: account?.username ?? "", displayName: account?.displayName ?? "" },
      group: { id: group?.id ?? "", name: group?.name ?? "", icon: group?.icon ?? "" },
      room: { id: room?.id ?? "", name: room?.name ?? "" },
      voice: { inVoice: inThisRoomVoice },
      activity: { id: activeActivity.id, appId: activeActivity.appId, appName: activeActivity.appName, name: activeActivity.name, url: activeActivity.url },
    });
    const postToFrame = (msg: Record<string, unknown>) => {
      try {
        activityFrameRef.current?.contentWindow?.postMessage(msg, activityOrigin);
      } catch {
        // O iframe foi fechado no meio do envio.
      }
    };
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== activityOrigin) return;
      const data = event.data as Record<string, unknown> | null;
      if (!data || typeof data !== "object" || typeof data.type !== "string") return;
      if (data.type === "finfo:ready") {
        postToFrame({ type: "finfo:context", context: buildContext() });
      } else if (data.type === "finfo:get-context") {
        postToFrame({ type: "finfo:context", id: data.id, context: buildContext() });
      } else if (data.type === "finfo:set-activity") {
        const a = (data.activity ?? {}) as { name?: unknown; details?: unknown; state?: unknown };
        if (sessionToken) {
          void api
            .setMyPresence({
              name: typeof a.name === "string" ? a.name : undefined,
              details: typeof a.details === "string" ? a.details : undefined,
              state: typeof a.state === "string" ? a.state : undefined,
              token: sessionToken,
            })
            .then(() => void queryClient.invalidateQueries({ queryKey: ["state"] }))
            .catch(() => undefined);
        }
      } else if (data.type === "finfo:close") {
        closeActivity();
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
    // closeActivity é estável o bastante para o painel: recriar o
    // listener quando o contexto muda basta para o SDK (getContext lê
    // o contexto atual a cada pedido).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeActivity, group?.id, room?.id, inThisRoomVoice, account?.id, sessionToken]);

  // Abre com as mais recentes; rolar para cima pede mais (loadOlder).
  const [messageLimits, setMessageLimits] = useState<Record<string, number>>({});
  const messageLimit = messageLimits[room?.id ?? ""] ?? MESSAGES_PAGE;
  const messagesQuery = useQuery({
    queryKey: ["messages", room?.id],
    // `limit` volta junto: diz se a lista que está na tela veio cheia.
    queryFn: async () => ({ ...(await api.listMessages({ roomId: room?.id ?? "", limit: messageLimit, token: sessionToken ?? "" })), limit: messageLimit }),
    enabled: Boolean(room) && allowed,
    refetchInterval: 30000,
  });
  const messages = messagesQuery.data?.messages ?? NO_MESSAGES;
  const loadedLimit = messagesQuery.data?.limit ?? MESSAGES_PAGE;
  const hasOlderMessages = messages.length >= loadedLimit && loadedLimit < MESSAGES_MAX;
  const loadOlder = (limit = messageLimit + MESSAGES_PAGE * 2) => {
    const asked = messageLimit > loadedLimit && limit < MESSAGES_MAX;
    if (!room || !hasOlderMessages || asked) return;
    setMessageLimits((cur) => ({ ...cur, [room.id]: Math.min(limit, MESSAGES_MAX) }));
  };
  useEffect(() => {
    if (messageLimit > MESSAGES_PAGE) void queryClient.invalidateQueries({ queryKey: ["messages", room?.id] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messageLimit]);

  // Slash commands do grupo atual (Fase 3): busca 1x por grupo e guarda
  // no cache; sem bots no grupo, a lista fica vazia e o seletor não abre.
  useEffect(() => {
    if (!group || !sessionToken) {
      setSlashCommands([]);
      return;
    }
    const cached = slashCacheRef.current.get(group.id);
    if (cached) {
      setSlashCommands(cached);
      return;
    }
    let cancelled = false;
    void api
      .listGroupCommands({ groupId: group.id, token: sessionToken })
      .then((res) => {
        if (cancelled) return;
        slashCacheRef.current.set(group.id, res.commands);
        setSlashCommands(res.commands);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [group?.id, sessionToken]);

  // Activities do grupo atual (Fase 4): mesmo padrão dos slash commands
  // — 1 busca por grupo, cache na sessão; sem bot com atividade, vazio.
  useEffect(() => {
    if (!group || !sessionToken) {
      setGroupActivities([]);
      return;
    }
    const cached = activityCacheRef.current.get(group.id);
    if (cached) {
      setGroupActivities(cached);
      return;
    }
    let cancelled = false;
    void api
      .listGroupActivities({ groupId: group.id, token: sessionToken })
      .then((res) => {
        if (cancelled) return;
        activityCacheRef.current.set(group.id, res.activities);
        setGroupActivities(res.activities);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [group?.id, sessionToken]);

  // "Digitando..." na sala (Task 7): quem está digitando agora, sem mim.
  const typingQuery = useQuery({
    queryKey: ["typing", room?.id],
    queryFn: () => api.listTyping({ roomId: room?.id ?? "", token: sessionToken ?? "" }),
    enabled: Boolean(room) && allowed,
    // O gateway avisa quando alguém começa; o ciclo curto só existe para
    // ver quem parou.
    refetchInterval: (q) => (gatewayLive() && !q.state.data?.typing.length ? false : 3000),
  });
  // Mensagens fixadas da sala (Task 7).
  const pinnedQuery = useQuery({
    queryKey: ["pinned", room?.id],
    queryFn: () => api.listPinned({ roomId: room?.id ?? "", token: sessionToken ?? "" }),
    // Sem gate em pinnedOpen: o ponto azul do alfinete no cabeçalho
    // precisa do total ANTES do painel abrir — com o gate, o ponto
    // nunca aparecia (o dado só era buscado com o painel já aberto).
    enabled: Boolean(room),
  });
  // 1.0.16 — PACOTE 8: tópicos do canal, Caixa de Entrada (não lidas,
  // menções, favoritos, lembretes) e eventos do grupo.
  const threadsQuery = useQuery({
    queryKey: ["threads", room?.id],
    queryFn: () => api.listThreads({ roomId: room?.id ?? "", includeArchived: false, token: sessionToken ?? "" }),
    enabled: Boolean(room) && topicsOpen,
  });
  const threadMessagesQuery = useQuery({
    queryKey: ["thread-messages", activeThread?.id],
    queryFn: () => api.listThreadMessages({ threadId: activeThread?.id ?? "", limit: 200, token: sessionToken ?? "" }),
    enabled: Boolean(activeThread),
    refetchInterval: 30000,
  });
  const inboxQuery = useQuery({
    queryKey: ["inbox"],
    queryFn: () => api.listInbox({ token: sessionToken ?? "" }),
    enabled: inboxOpen,
  });
  const favoritesQuery = useQuery({
    queryKey: ["favorites"],
    queryFn: () => api.listFavorites({ token: sessionToken ?? "" }),
    enabled: inboxOpen && inboxTab === "favorites",
  });
  const remindersQuery = useQuery({
    queryKey: ["reminders"],
    queryFn: () => api.listReminders({ token: sessionToken ?? "" }),
    enabled: inboxOpen && inboxTab === "reminders",
  });
  const eventsQuery = useQuery({
    queryKey: ["events", group?.id],
    queryFn: () => api.listEvents({ groupId: group?.id ?? "", token: sessionToken ?? "" }),
    enabled: eventsModalOpen && Boolean(group),
  });
  // Conversas privadas recentes (Task 6) e amigos (Task 10).
  const pvThreadsQuery = useQuery({
    queryKey: ["pv-threads", sessionToken],
    queryFn: () => api.listPvThreads({ token: sessionToken ?? "" }),
    enabled: Boolean(sessionToken),
    refetchInterval: 30000,
  });
  const friendsQuery = useQuery({
    queryKey: ["friends", sessionToken],
    queryFn: () => api.listFriends({ token: sessionToken ?? "" }),
    enabled: Boolean(sessionToken),
    refetchInterval: 15000,
  });
  const friendRequestsQuery = useQuery({
    queryKey: ["friend-requests", sessionToken],
    queryFn: () => api.listFriendRequests({ token: sessionToken ?? "" }),
    enabled: Boolean(sessionToken),
    refetchInterval: () => (gatewayLive() ? 60_000 : 15_000),
  });
  // Central de notificações (1.0.6): chamadas e pedidos de transmissão
  // chegam aqui; poll a cada 5s quando logado.
  const notificationsQuery = useQuery({
    queryKey: ["notifications", sessionToken],
    queryFn: () => api.listNotifications({ token: sessionToken ?? "" }),
    enabled: Boolean(sessionToken),
    refetchInterval: () => (gatewayLive() ? 60_000 : 15_000),
  });
  const notifications = notificationsQuery.data?.notifications ?? [];
  const pendingNotifications = notifications.filter((n) => n.status === "pending");
  const shownCallIdsRef = useRef(new Set<string>());
  const callEstablishedRef = useRef(false);
  const callEndedTimerRef = useRef<number | null>(null);
  // Chamada recebida: abre o modal de destaque (uma vez por notificação;
  // fechar o modal sem responder deixa a notificação no sino).
  useEffect(() => {
    if (!sessionToken) return;
    for (const n of pendingNotifications) {
      const p = parseNotificationPayload(n.payload);
      if (n.kind === "call-invite" && p.callId && p.fromUserId && !shownCallIdsRef.current.has(n.id)) {
        shownCallIdsRef.current.add(n.id);
        setIncomingCall({ callId: p.callId, fromUserId: p.fromUserId, fromName: p.fromName ?? "Alguém", notificationId: n.id });
        break;
      }
    }
    // Quem ligou desistiu ou o tempo acabou: o convite some e o aviso fecha.
    if (incomingCall && notificationsQuery.data && !pendingNotifications.some((n) => n.id === incomingCall.notificationId)) setIncomingCall(null);
  }, [pendingNotifications, sessionToken, incomingCall, notificationsQuery.data]);
  // Toque enquanto a ligação espera resposta.
  const ringing = incomingCall !== null;
  useEffect(() => {
    if (!ringing) return;
    const bell = new Audio(sinoUrl);
    const ring = () => void bell.play().catch(() => undefined);
    ring();
    const iv = window.setInterval(ring, 2500);
    const giveUp = window.setTimeout(() => setIncomingCall(null), 60_000);
    return () => {
      window.clearInterval(iv);
      window.clearTimeout(giveUp);
      bell.pause();
    };
  }, [ringing]);
  // Ciclo de vida da chamada 1:1 (1.0.6): quem chama espera o outro entrar
  // (fase "calling" vira "active"); quando o outro sai, avisa e sai
  // da sala após ~3s.
  useEffect(() => {
    if (!callState) {
      callEstablishedRef.current = false;
      return;
    }
    const roomId = `call-${callState.callId}`;
    if (voice.voiceRoomId !== roomId) return;
    if (voice.participants.length >= 2) {
      callEstablishedRef.current = true;
      if (callState.phase === "calling") setCallState((cur) => (cur ? { ...cur, phase: "active" } : cur));
      return;
    }
    if (!callEstablishedRef.current || callEndedTimerRef.current !== null) return;
    notify("📞 Chamada encerrada.");
    callEndedTimerRef.current = window.setTimeout(() => {
      callEndedTimerRef.current = null;
      callEstablishedRef.current = false;
      setCallState(null);
      void voiceRef.current?.leave();
    }, 3000);
  }, [callState, voice.voiceRoomId, voice.participants, notify]);
  // Denúncias do grupo aberto nas Config. do servidor (só quando o modal
  // está aberto e eu sou admin do grupo).
  const reportsQuery = useQuery({
    queryKey: ["server-reports", serverSettingsGroup?.id],
    queryFn: () => api.listServerReports({ token: sessionToken ?? "", groupId: serverSettingsGroup?.id ?? "" }),
    enabled: Boolean(serverSettingsGroup) && Boolean(serverSettingsGroup?.isAdmin),
  });
  // Sala de contexto da voz (1.0.13): a voz ativa, senão a sala
  // assistida, senão a sala de texto atual. Texto e voz são
  // independentes (regra do Allef: "sala de texto e voz são
  // individuais, n são linkadas") — trocar de sala de texto NÃO muda
  // quem está na voz, quem transmite nem o palco: a presença, os
  // transmissores e a live fechada "só para mim" seguem a sala DA VOZ.
  const voiceContextRoomId = shareRoomId;
  const stageMinimized = view !== "voice" || (openVoiceRoomId !== null && openVoiceRoomId !== voiceContextRoomId);
  // Alguém entrou, saiu ou começou a transmitir em qualquer canal do grupo:
  // atualiza a lista de canais na hora, sem esperar o ciclo de 8 s.
  const watchedGroupId = group?.unlocked ? group.id : null;
  useEffect(() => {
    if (!sessionToken || !watchedGroupId) return;
    return listenVoiceActivity(watchedGroupId, sessionToken, () => {
      setVoiceActivityTick((n) => n + 1);
      void queryClient.invalidateQueries({ queryKey: ["state"] });
      void queryClient.invalidateQueries({ queryKey: ["voice-participants"] });
    });
  }, [sessionToken, watchedGroupId, queryClient]);
  const presenceQuery = useQuery({
    queryKey: ["voice-participants", voiceContextRoomId],
    queryFn: () => api.voiceParticipants({ roomId: voiceContextRoomId ?? "", token: sessionToken ?? "" }),
    enabled: Boolean(voiceContextRoomId) && !voice.voiceRoomId,
    refetchInterval: () => (voiceActivityLive() ? 20_000 : 3000),
  });
  const roomParticipants: Participant[] = voice.voiceRoomId ? voice.participants : (presenceQuery.data?.participants ?? []);
  // Quem transmite NESTA sala (todos, não só o primeiro — 1.0.7): a lista
  // alimenta as abas do palco e decide se a live fechada "só para mim"
  // era a única no ar. A transmissão de quem tem o vídeo desativado
  // para mim (menu de usuário 1.0.6) nunca aparece: nem no palco, nem
  // como "ao vivo".
  const remoteSharers = roomParticipants.filter((p) => p.sharing && p.peerId !== voice.peerId && !(p.userId && voice.isVideoHidden(p.userId)));
  const remoteSharer = remoteSharers[0] ?? null;
  // Nome de quem transmite, para o título do palco e as abas.
  const sharerName = (peerId: string) => roomParticipants.find((p) => p.peerId === peerId)?.displayName ?? "Um membro";
  // Telas remotas que posso ver agora: no ar, sem vídeo desativado para
  // mim (o filtro do ontrack/LiveKit cobre a voz; aqui cobre o modo
  // espectador, onde a presença vem do servidor) e sem a live que fechei
  // só para mim.
  const visibleRemoteScreens = voice.remoteScreens.filter(
    (s) =>
      !(closedScreen && voiceContextRoomId && closedScreen.roomId === voiceContextRoomId && closedScreen.peerId === s.peerId) &&
      !roomParticipants.some((p) => p.peerId === s.peerId && p.userId && voice.isVideoHidden(p.userId)),
  );
  // A tela exibida no palco/PiP: a selecionada nas abas, se ainda visível;
  // senão, quando NÃO transmito, a primeira visível; transmitindo sem
  // seleção, nenhuma (o palco mostra a minha prévia).
  const displayedRemoteScreen =
    visibleRemoteScreens.find((s) => s.peerId === voice.selectedScreenPeerId) ??
    (voice.sharing ? null : visibleRemoteScreens[0] ?? null);
  // Fechei a live só para mim: o palco some só quando NÃO há outra tela
  // visível (antes, fechar a live de um escondia a de todos).
  const screenClosedForMe = Boolean(
    !voice.sharing && closedScreen && voiceContextRoomId && closedScreen.roomId === voiceContextRoomId && voice.remoteScreens.length > 0 && visibleRemoteScreens.length === 0,
  );
  const stageActive = (voice.sharing || visibleRemoteScreens.length > 0 || voice.spectating) && !screenClosedForMe;

  // Fechar a live SÓ para mim (estilo Discord): não encerra a transmissão
  // de ninguém. Na voz, a conexão continua (a voz não cai) — só some o
  // palco/PiP e o áudio da tela; fora da voz, para de assistir de vez.
  const closeScreenForMe = useCallback(() => {
    if (voice.sharing || !room) return;
    const sharerId = displayedRemoteScreen?.peerId ?? remoteSharer?.peerId;
    if (!sharerId) return;
    // 1.0.13: a live fechada é registrada na sala DA VOZ/assistida, não
    // na de texto — trocar de sala de texto não a faz reaparecer.
    setClosedScreen({ peerId: sharerId, roomId: voiceContextRoomId ?? room.id });
    if (voice.spectating) voice.stopWatching();
  }, [voice.sharing, voice.spectating, voice.stopWatching, voiceContextRoomId, displayedRemoteScreen, remoteSharer, room]);

  // Voltar a assistir: na voz a tela já está fluindo pela conexão (o
  // palco só remonta e o vídeo/áudio voltam); fora da voz, abre a
  // conexão de espectador de novo — na sala assistida (ou na sala da
  // live fechada, se já parei de assistir), não na de texto.
  const watchScreenAgain = useCallback(() => {
    const targetRoomId = voice.voiceRoomId ?? voice.spectateRoomId ?? closedScreen?.roomId ?? voiceContextRoomId;
    if (!targetRoomId) return;
    setClosedScreen(null);
    if (!voice.voiceRoomId) void voice.watchScreen(targetRoomId);
  }, [voiceContextRoomId, voice.voiceRoomId, voice.spectateRoomId, voice.watchScreen, closedScreen]);

  // A live que eu fechei acabou: esquece o registro, para a próxima live
  // aparecer sozinha (como no Discord). Só quando o transmissor fechado
  // some de vez (não transmite mais e não tem tela no ar) — antes o
  // reset disparava a cada troca de tela selecionada, e a live fechada
  // voltava sozinha no meio da outra transmissão.
  useEffect(() => {
    if (!closedScreen) return;
    const stillThere =
      remoteSharers.some((p) => p.peerId === closedScreen.peerId) ||
      voice.remoteScreens.some((s) => s.peerId === closedScreen.peerId);
    if (!stillThere) setClosedScreen(null);
  }, [closedScreen, remoteSharers, voice.remoteScreens]);

  // Go Live — pré-visualizações (global + por transmissão): quando a
  // prévia está desligada (global em Voz e Vídeo, ou `hidePreview` da
  // transmissão), a tela nova NÃO abre sozinha no palco — marca como
  // fechada-para-mim e o botão "Assistir transmissão" aparece (mesmo
  // mecanismo do ✕). Só vale para telas que CHEGAM depois da mudança;
  // uma live já aberta não é fechada por trocar a preferência.
  const previewGatedRef = useRef(new Set<string>());
  useEffect(() => {
    for (const s of voice.remoteScreens) {
      if (previewGatedRef.current.has(s.peerId)) continue;
      previewGatedRef.current.add(s.peerId);
      const meta = voice.remoteStreamMeta[s.peerId];
      if (!voice.streamPreviewsEnabled || meta?.hidePreview) {
        setClosedScreen({ peerId: s.peerId, roomId: voiceContextRoomId ?? "" });
      }
    }
    // Telas que sumiram saem do registro para uma próxima live do mesmo
    // peer ser avaliada de novo.
    for (const pid of Array.from(previewGatedRef.current)) {
      if (!voice.remoteScreens.some((s) => s.peerId === pid)) previewGatedRef.current.delete(pid);
    }
  }, [voice.remoteScreens, voice.remoteStreamMeta, voice.streamPreviewsEnabled, voiceContextRoomId]);

  // Go Live — watchdog do espectador: se o vídeo remoto parar de entregar
  // quadros novos por 3 s (janela minimizada do outro lado segura o
  // último quadro), marca `heldLocal` na meta para o palco mostrar a
  // tag "último quadro segurado" mesmo antes da meta do transmissor
  // chegar pelo data channel.
  const remoteScreenPeerId = displayedRemoteScreen?.peerId ?? null;
  useEffect(() => {
    const video = remoteVideoRef.current;
    if (!video || !remoteScreenPeerId) return;
    let lastFrameAt = Date.now();
    let stopped = false;
    const rvc = (video as unknown as { requestVideoFrameCallback?: (cb: () => void) => void }).requestVideoFrameCallback;
    const onFrame = () => {
      if (stopped) return;
      lastFrameAt = Date.now();
      if (typeof rvc === "function") rvc.call(video, onFrame);
    };
    if (typeof rvc === "function") rvc.call(video, onFrame);
    const iv = window.setInterval(() => {
      if (stopped) return;
      const held = Date.now() - lastFrameAt > 3000;
      voice.setRemoteStreamHeld(remoteScreenPeerId, held);
    }, 1000);
    return () => {
      stopped = true;
      window.clearInterval(iv);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remoteScreenPeerId, displayedRemoteScreen?.stream]);

  // Go Live — congelar no espectador (segundo plano, Fase 0): quando a
  // fonte do transmissor congela (janela minimizada do outro lado), pausa
  // o <video> remoto no último quadro — o elemento parado não mostra os
  // quadros pretos que chegam — e a faixa "Transmissão pausada" explica.
  // Quando os frames voltam, retoma sozinho. Só pausa o vídeo exibido.
  const displayedMetaHeld = displayedRemoteScreen
    ? (voice.remoteStreamMeta[displayedRemoteScreen.peerId]?.held ||
        voice.remoteStreamMeta[displayedRemoteScreen.peerId]?.heldLocal)
    : false;
  useEffect(() => {
    const els = [remoteVideoRef.current, pipVideoRef.current].filter(
      (el): el is HTMLVideoElement => el !== null,
    );
    if (els.length === 0) return;
    if (displayedMetaHeld) {
      for (const el of els) void el.pause();
    } else {
      for (const el of els) void el.play().catch(() => undefined);
    }
  }, [displayedMetaHeld, displayedRemoteScreen]);

  // Go Live — PiP auto-pausa quando o jogo está em foco: transmitindo
  // uma JANELA, o FinFo perde o foco para o jogo — a prévia local do
  // PiP pausa (só a prévia; a transmissão continua) e volta quando o
  // FinFo volta ao foco. Transmitindo tela inteira, não há pausa.
  useEffect(() => {
    if (!voice.sharing || voice.shareSourceKind !== "window" || !stageMinimized) {
      setPipPreviewPaused(false);
      return;
    }
    const onBlur = () => setPipPreviewPaused(true);
    const onFocus = () => setPipPreviewPaused(false);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
    };
  }, [voice.sharing, voice.shareSourceKind, stageMinimized]);
  useEffect(() => {
    const v = pipVideoRef.current;
    if (!v || !voice.sharing || displayedRemoteScreen) return;
    if (pipPreviewPaused) void v.pause();
    else void v.play().catch(() => undefined);
  }, [pipPreviewPaused, voice.sharing, displayedRemoteScreen]);

  // Abrir o pop-out da transmissão (Go Live): janela separada
  // redimensionável com a tela de quem transmite (ou a minha prévia).
  const openScreenPopout = useCallback(() => {
    const roomId = voiceContextRoomId ?? "";
    const peerId = displayedRemoteScreen?.peerId ?? (voice.sharing ? voice.peerId : "");
    if (!roomId || !peerId) return;
    const title = displayedRemoteScreen ? sharerName(displayedRemoteScreen.peerId) : "Você";
    const url = `${window.location.pathname}?popout=screen&room=${encodeURIComponent(roomId)}&peer=${encodeURIComponent(peerId)}&title=${encodeURIComponent(title)}`;
    window.open(url, "_blank", "width=960,height=600");
  }, [voiceContextRoomId, displayedRemoteScreen, voice.sharing, voice.peerId, sharerName]);

  // Assistir à transmissão de um membro por duplo clique (lista de
  // membros ou participantes da voz): na voz, seleciona a tela dele e
  // volta o palco; fora da voz, abre a conexão de espectador.
  const watchMemberScreen = useCallback(
    (peerIdArg: string) => {
      setClosedScreen(null);
      setFocusPeerId(null);
      setVoiceViewMode("focused");
      if (voiceContextRoomId) setSelectedVoiceRoomId(voiceContextRoomId);
      setView("voice");
      if (!voice.voiceRoomId && voiceContextRoomId) void voice.watchScreen(voiceContextRoomId);
      voice.selectRemoteScreen(peerIdArg);
    },
    [voice, voiceContextRoomId],
  );

  // Sair para Amigos encerra o modo espectador: a tela assistida some
  // com a view de grupo. Mas a volta é automática: quem estava
  // assistindo e só trocou de aba volta a ver a transmissão sem precisar
  // clicar em "Assistir à tela" de novo. O retorno vale para a sala
  // ASSISTIDA (spectateRoomId) — e trocar de sala de TEXTO nunca para
  // de assistir (1.0.13): a transmissão pertence à sala de voz, não à
  // de texto. Fechar a live para si (closedScreen) ou entrar na voz
  // cancela o retorno.
  const spectateReturnRef = useRef<{ roomId: string } | null>(null);
  useEffect(() => {
    if (navMode !== "group") {
      if (voice.spectating && voice.spectateRoomId) spectateReturnRef.current = { roomId: voice.spectateRoomId };
      voice.stopWatching();
    }
  }, [navMode, voice.stopWatching, voice.spectating, voice.spectateRoomId]);

  // Voltou para o grupo onde assistia: retoma a transmissão sozinho.
  // remoteSharers é dependência porque a presença demora um pouco para
  // mostrar quem transmite depois do retorno — sem ele, o efeito não
  // reage quando o palco volta a existir.
  useEffect(() => {
    const target = spectateReturnRef.current;
    if (!target) return;
    if (navMode !== "group") return;
    if (voice.voiceRoomId || voice.spectating) {
      spectateReturnRef.current = null;
      return;
    }
    if (screenClosedForMe) {
      spectateReturnRef.current = null;
      return;
    }
    if (remoteSharers.length === 0) return;
    spectateReturnRef.current = null;
    void voice.watchScreen(target.roomId);
  }, [navMode, voice.voiceRoomId, voice.spectating, remoteSharers, screenClosedForMe, voice.watchScreen]);

  // Quem transmitia parou e não há mais tela: o espectador sai sozinho,
  // sem deixar o palco preso no "Aguardando transmissão…".
  // 1.0.7.1b: só auto-para quando a presença já carregou ao menos uma
  // vez — no primeiro carregamento remoteSharers é [] e o efeito
  // cancelava um "Assistir" recém-iniciado.
  useEffect(() => {
    if (voice.spectating && presenceQuery.data !== undefined && visibleRemoteScreens.length === 0 && remoteSharers.length === 0) voice.stopWatching();
  }, [voice.spectating, visibleRemoteScreens, voice.stopWatching, remoteSharers, presenceQuery.data]);

  // Tela cheia do palco/PiP: acompanha o estado real (Esc sai sozinho).
  // Entrou em fullscreen de verdade: o modo teatro não é mais preciso.
  useEffect(() => {
    const onChange = () => {
      const fs = Boolean(document.fullscreenElement);
      setStageFullscreen(fs);
      if (fs) {
        setTheaterMode(null);
        // 1.0.7.1b: fullscreen engatou — o fallback do teatro não precisa
        // mais disparar.
        if (fsFallbackTimerRef.current) {
          window.clearTimeout(fsFallbackTimerRef.current);
          fsFallbackTimerRef.current = null;
        }
      }
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  // O teatro morre junto com o palco/PiP (minimizou, fechou a live):
  // sem isso, o estado ficaria preso e o próximo ⛶ só desligaria o
  // teatro invisível em vez de abrir a tela cheia.
  useEffect(() => {
    if (stageMinimized || !stageActive) {
      setTheaterMode(null);
    }
  }, [stageMinimized, stageActive]);

  // Esc sai da tela cheia de verdade e do modo teatro. O navegador nem
  // sempre sai sozinho no .exe — o Esc chega à página, mas a saída
  // nativa do fullscreen do Electron pode não disparar; sair por aqui
  // garante. Se o navegador já saiu, fullscreenElement é null e vira
  // no-op (o .catch cobre a promessa).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => undefined);
      } else if (theaterMode) {
        setTheaterMode(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [theaterMode]);

  useLayoutEffect(() => chatDraft.select(room?.id ?? ""), [chatDraft, room?.id]);
  useLayoutEffect(() => pvDraft.select(pvTarget?.id ?? ""), [pvDraft, pvTarget?.id]);
  useEffect(() => {
    // Discord: mensagem nova só puxa o scroll se você já está no fim;
    // lendo histórico, aparece o botão "mensagens novas" em vez de
    // arrastar a tela. Trocar de sala sempre vai para o fim.
    chatNearBottomRef.current = true;
    setChatHasNewBelow(false);
    messagesEndRef.current?.scrollIntoView({ block: "end" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.id]);
  // Pela última mensagem, e não pela contagem: carregar as antigas também
  // muda a contagem, e a janela cheia não muda quando chega uma nova.
  const lastMessageId = messages[messages.length - 1]?.id ?? 0;
  useEffect(() => {
    if (chatNearBottomRef.current) {
      messagesEndRef.current?.scrollIntoView({ block: "end" });
    } else if (lastMessageId !== 0) {
      setChatHasNewBelow(true);
    }
  }, [lastMessageId]);

  useEffect(() => {
    if (localVideoRef.current && voice.localScreenStream) {
      localVideoRef.current.srcObject = voice.localScreenStream;
      // Não confia só no autoPlay: ao remontar o palco (troca de aba e
      // volta) o vídeo novo pode ficar pausado — play() explícito.
      void localVideoRef.current.play().catch(() => undefined);
    }
    // BUG 1.0.21 (2026-12-11): o palco desmonta e remonta sem trocar de
    // stream — grade→focada na view de voz (o palco só existe na
    // focada) e chat↔voz. Sem `view`/`voiceViewMode` nas dependências
    // o efeito não rodava na remontagem e o vídeo novo ficava sem
    // srcObject — preto ao "maximizar" a transmissão. O efeito é
    // idempotente (reaplica srcObject + play), então rodar a mais não
    // custa nada.
  }, [voice.localScreenStream, stageActive, stageMinimized, view, voiceViewMode, focusPeerId, selectedVoiceRoomId]);

  useEffect(() => {
    if (remoteVideoRef.current && displayedRemoteScreen) {
      remoteVideoRef.current.srcObject = displayedRemoteScreen.stream;
      // Não confia só no autoPlay: ao remontar o palco (troca de aba e
      // volta) o vídeo novo pode ficar pausado e preto — play() explícito.
      void remoteVideoRef.current.play().then(() => setScreenBlocked(false)).catch((e) => {
        // 1.0.7.1b: play() recusado por autoplay fora da janela do gesto
        // (a tela demora a chegar) — acende o aviso com retry no gesto.
        if ((e as { name?: string } | null)?.name === "NotAllowedError") setScreenBlocked(true);
      });
    } else {
      setScreenBlocked(false);
    }
    // BUG 1.0.21 (2026-12-11): mesmo motivo do vídeo local acima — o
    // palco do espectador também remonta sem trocar de stream
    // (grade→focada, chat↔voz) e ficava preto ao maximizar.
  }, [displayedRemoteScreen, stageActive, stageMinimized, view, voiceViewMode, focusPeerId, selectedVoiceRoomId]);

  // O PiP usa o próprio <video>: o mesmo MediaStream pode alimentar os
  // dois elementos — minimizado, o palco desmonta e o PiP assume.
  // Assistindo à tela de outro ENQUANTO transmito, o PiP mostra a dele
  // (com som); senão, a minha prévia (muda).
  useEffect(() => {
    const el = pipVideoRef.current;
    if (!el) return;
    const stream = displayedRemoteScreen?.stream ?? (voice.sharing ? voice.localScreenStream : null);
    if (el.srcObject !== stream) el.srcObject = stream;
    if (stream) void el.play().then(() => setScreenBlocked(false)).catch((e) => {
      if ((e as { name?: string } | null)?.name === "NotAllowedError") setScreenBlocked(true);
    });
  }, [voice.localScreenStream, displayedRemoteScreen, voice.sharing, stageMinimized, stageActive, voicePipClosed]);

  // Reabre o PiP da grade quando (re)começo a transmitir.
  useEffect(() => {
    if (voice.sharing) setVoicePipClosed(false);
  }, [voice.sharing]);

  // 1.0.7.1b: vídeo da tela bloqueado por autoplay — mesmo padrão do
  // áudio da voz (audioBlocked): o próximo gesto do usuário (ou o botão
  // do aviso no palco) tenta o play() de novo.
  const resumeScreenVideo = useCallback(() => {
    for (const el of [remoteVideoRef.current, pipVideoRef.current]) {
      if (!el || !el.srcObject) continue;
      void el.play().then(() => setScreenBlocked(false)).catch(() => undefined);
    }
  }, []);
  useEffect(() => {
    if (!screenBlocked) return;
    const onGesture = () => resumeScreenVideo();
    window.addEventListener("pointerdown", onGesture);
    window.addEventListener("keydown", onGesture);
    return () => {
      window.removeEventListener("pointerdown", onGesture);
      window.removeEventListener("keydown", onGesture);
    };
  }, [screenBlocked, resumeScreenVideo]);

  // Volume do áudio da transmissão (palco e PiP): o <video> remoto toca
  // o áudio do sistema de quem transmite; o volume/mudo daqui mexe SÓ
  // nele (a voz e os sons de entrada/saída têm os próprios controles).
  // O fone escolhido em Configurações também vale para ele.
  useEffect(() => {
    // 1.0.7.1b: ensurdecido cala a tela também (antes só a voz calava);
    // o muted é propriedade do elemento (o atributo JSX nem sempre
    // atualiza após a montagem — o PiP podia ficar mudo, ou com som,
    // após trocar de tela); e a troca de fone reaplica o setSinkId nos
    // vídeos (antes só nos áudios da voz e no AudioContext).
    const vol = voice.deafened || screenMuted ? 0 : screenVolume / 100;
    for (const el of [remoteVideoRef.current, pipVideoRef.current]) {
      if (!el) continue;
      el.volume = vol;
      el.muted = voice.sharing && !displayedRemoteScreen;
      voice.applyOutputSink(el);
    }
  }, [screenVolume, screenMuted, displayedRemoteScreen, voice.applyOutputSink, voice.deafened, voice.selectedOutputId, voice.sharing, stageMinimized, stageActive, voiceViewMode, focusPeerId, selectedVoiceRoomId, voicePipClosed]);

  // Tela cheia do palco ou do PiP (⛶): o container inteiro vai para
  // fullscreen — cabeçalho e botões continuam visíveis. Esc sai (o
  // efeito acima garante, mesmo no .exe). Se o navegador/.exe não
  // deixar entrar em fullscreen de verdade, cai para o modo teatro:
  // no .exe antigo a permissão é negada e a promessa de
  // requestFullscreen fica pendente para sempre, sem rejeitar — por
  // isso o timeout: sem ele o ⛶ não faria nada e sem toast. O teatro
  // preenche a janela com CSS e funciona em qualquer lugar.
  const toggleFullscreen = useCallback((el: HTMLElement | null, which: "stage" | "pip") => {
    if (!el) return;
    // 1.0.7.1b: cancela o fallback pendente — sem isto o timer podia
    // reabrir o teatro depois de fechado (duplo clique no ⛶, Esc).
    if (fsFallbackTimerRef.current) {
      window.clearTimeout(fsFallbackTimerRef.current);
      fsFallbackTimerRef.current = null;
    }
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
      return;
    }
    if (theaterMode) {
      setTheaterMode(null);
      return;
    }
    if (!el.requestFullscreen) {
      const legacy = el as unknown as { webkitRequestFullscreen?: () => void };
      if (legacy.webkitRequestFullscreen) {
        legacy.webkitRequestFullscreen();
      } else {
        setTheaterMode(which);
      }
      return;
    }
    let settled = false;
    const clearTimer = () => {
      if (fsFallbackTimerRef.current) {
        window.clearTimeout(fsFallbackTimerRef.current);
        fsFallbackTimerRef.current = null;
      }
    };
    const p = el.requestFullscreen() as unknown as Promise<void> | undefined;
    if (p && typeof p.then === "function") {
      void p.then(
        () => {
          settled = true;
          clearTimer();
        },
        () => {
          settled = true;
          clearTimer();
          // Recusado (ex.: permissão negada): teatro no lugar.
          setTheaterMode(which);
        },
      );
    }
    fsFallbackTimerRef.current = window.setTimeout(() => {
      fsFallbackTimerRef.current = null;
      if (!settled && !document.fullscreenElement) {
        // A promessa não resolveu nem rejeitou (o .exe antigo com a
        // permissão negada deixa pendente): teatro para o ⛶ fazer algo.
        setTheaterMode(which);
      }
    }, 1500);
  }, [theaterMode]);

  // Desktop keyboard: Esc closes dialogs, Ctrl+M mutes, Ctrl+Shift+S shares.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setModal(null);
        setPvTarget(null);
        setGroupMenuOpen(false);
        setSettingsOpen(false);
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "m" && voice.voiceRoomId) {
        e.preventDefault();
        voice.toggleMute();
      }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "s" && voice.voiceRoomId) {
        e.preventDefault();
        void voice.toggleShare();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [voice]);

  const applyState = useCallback(
    (next: State) => {
      // A chave da query de estado é ["state", sessionToken]: o
      // setQueryData faz lookup EXATO por hash — passar só ["state"]
      // cria outra entrada que ninguém lê, e a UI só atualiza no refetch
      // de 8 s (bug achado no smoke Electron 1.0.6: a categoria criada
      // existia na API mas não aparecia na lista).
      queryClient.setQueryData(["state", sessionToken ?? null], next);
    },
    [queryClient, sessionToken],
  );

  // Ações novas dos menus de botão direito (1.0.6): cada uma aplica o
  // state devolvido (atualização instantânea) ou invalida o state quando
  // só devolve {ok}. O token da sessão é injetado aqui, então quem chama
  // passa só os demais campos.
  const makeMut = <K extends keyof typeof api>(
    name: K,
    opts?: { toast?: string; onOk?: (res: ApiResponse<typeof api, K>, vars: Omit<ApiRequest<typeof api, K>, "token">) => void },
  ) =>
    useMutation({
      mutationFn: (args: Omit<ApiRequest<typeof api, K>, "token">) =>
        (api[name] as (a: ApiRequest<typeof api, K>) => Promise<ApiResponse<typeof api, K>>)({
          ...(args as object),
          token: sessionToken ?? "",
        } as ApiRequest<typeof api, K>),
      onSuccess: (res, vars) => {
        const withState = res as unknown as { state?: State };
        if (withState.state) applyState(withState.state);
        else void queryClient.invalidateQueries({ queryKey: ["state"] });
        opts?.onOk?.(res, vars);
        if (opts?.toast) notify(opts.toast);
      },
      onError: onErr,
    });

  // --- Menu de usuário (1.0.6) ---
  const setUserNoteMut = makeMut("setUserNote", {
    toast: "Nota salva. Só você vê essa nota.",
  });
  const setFriendNicknameMut = makeMut("setFriendNickname", {
    toast: "Apelido de amigo salvo.",
  });
  const blockUserMut = makeMut("blockUser", {
    onOk: (_res, v) => notify(v.kind === "block" ? "Usuário bloqueado." : "Usuário ignorado."),
  });
  const unblockUserMut = makeMut("unblockUser", {
    toast: "Usuário desbloqueado.",
  });
  const setServerNicknameMut = makeMut("setServerNickname", {
    toast: "Apelido no servidor salvo.",
  });
  const setMyServerProfileMut = makeMut("setMyServerProfile", {
    toast: "Perfil do servidor salvo.",
  });
  const requestStreamMut = makeMut("requestStream");
  const inviteUserToGroupMut = makeMut("inviteUserToGroup");
  const moveVoiceUserMut = makeMut("moveVoiceUser", {
    onOk: (_res, v) => notify(v.toRoomId === null ? "Usuário desconectado da voz." : "Usuário movido de sala de voz."),
  });

  // --- Menu do servidor (1.0.6) ---
  const updateGroupMut = makeMut("updateGroup", {
    toast: "Grupo atualizado.",
  });
  // Tag do servidor + Engajamento (1.0.16 — Pacote 7): as actions
  // devolvem o estado, então o makeMut já aplica o novo grupo.
  const setServerTagMut = makeMut("setServerTag", { toast: "Tag do servidor salva." });
  const setServerEngagementMut = makeMut("setServerEngagement", { toast: "Engajamento salvo." });
  // PACOTE 9 da 1.0.16 — Onboarding, webhooks, palco, spoiler,
  // solicitação de entrada, boas-vindas. As de leitura (listOnboarding,
  // listWebhooks, getStageState, listJoinRequests) são queries nos
  // componentes; aqui só as de escrita.
  const setOnboardingMut = makeMut("setOnboarding", { toast: "Onboarding salvo." });
  const submitOnboardingMut = makeMut("submitOnboarding", {
    onOk: () => setOnboardingGroupId(null),
  });
  const createWebhookMut = makeMut("createWebhook", {
    toast: "Webhook criado.",
    onOk: (_res, v) => void queryClient.invalidateQueries({ queryKey: ["webhooks", v.groupId] }),
  });
  const updateWebhookMut = makeMut("updateWebhook", {
    toast: "Webhook atualizado.",
    onOk: (_res, v) => void queryClient.invalidateQueries({ queryKey: ["webhooks", v.groupId] }),
  });
  const deleteWebhookMut = makeMut("deleteWebhook", {
    toast: "Webhook excluído.",
    onOk: (_res, v) => void queryClient.invalidateQueries({ queryKey: ["webhooks", v.groupId] }),
  });
  const setStageTopicMut = makeMut("setStageTopic", {
    onOk: (_res, v) => void queryClient.invalidateQueries({ queryKey: ["stage-state", v.roomId] }),
  });
  const setStageLiveMut = makeMut("setStageLive", {
    onOk: (_res, v) => void queryClient.invalidateQueries({ queryKey: ["stage-state", v.roomId] }),
  });
  const setStageRequestsMut = makeMut("setStageRequests", {
    onOk: (_res, v) => void queryClient.invalidateQueries({ queryKey: ["stage-state", v.roomId] }),
  });
  const raiseHandMut = makeMut("raiseHand", {
    onOk: (_res, v) => void queryClient.invalidateQueries({ queryKey: ["stage-state", v.roomId] }),
  });
  const lowerHandMut = makeMut("lowerHand", {
    onOk: (_res, v) => void queryClient.invalidateQueries({ queryKey: ["stage-state", v.roomId] }),
  });
  const inviteToSpeakMut = makeMut("inviteToSpeak", {
    toast: "Convidado(a) para falar no palco.",
    onOk: (_res, v) => void queryClient.invalidateQueries({ queryKey: ["stage-state", v.roomId] }),
  });
  const moveToAudienceMut = makeMut("moveToAudience", {
    onOk: (_res, v) => void queryClient.invalidateQueries({ queryKey: ["stage-state", v.roomId] }),
  });
  const setSpoilerOptInMut = makeMut("setSpoilerOptIn");
  const setJoinQuestionsMut = makeMut("setJoinQuestions", { toast: "Perguntas de entrada salvas." });
  const reviewJoinRequestMut = makeMut("reviewJoinRequest", {
    onOk: (_res, v) => void queryClient.invalidateQueries({ queryKey: ["join-requests", v.groupId] }),
  });
  const setWelcomeSettingsMut = makeMut("setWelcomeSettings", { toast: "Boas-vindas salvas." });
  const leaveGroupMut = makeMut("leaveGroup", {
    onOk: (_res, v) => {
      if (v.groupId === activeGroupId) {
        setActiveGroupId(null);
        setActiveRoomId(null);
      }
      notify("Você saiu do grupo.");
    },
  });
  const transferAdminMut = makeMut("transferAdmin", {
    toast: "Admin transferido.",
  });
  // --- Moderação (1.0.16 — P0-3/P0-4): expulsar, banir, castigar.
  // O servidor reforça permissão + hierarquia; o motivo é obrigatório.
  const acceptServerRulesMut = makeMut("acceptServerRules", {
    toast: "Regras aceitas. Bem-vindo(a) ao grupo!",
    onOk: () => setRulesModalOpen(false),
  });
  const kickMemberMut = makeMut("kickMember", {
    toast: "Membro expulso.",
    onOk: () => {
      setKickTarget(null);
      setKickReason("");
    },
  });
  const banMemberMut = makeMut("banMember", {
    toast: "Membro banido.",
    onOk: () => {
      setBanTarget(null);
      setBanReason("");
    },
  });
  const timeoutMemberMut = makeMut("timeoutMember", {
    toast: "Castigo aplicado.",
    onOk: () => {
      setTimeoutTarget(null);
      setTimeoutReason("");
    },
  });
  const removeTimeoutMut = makeMut("removeTimeout", {
    toast: "Castigo removido.",
  });
  const createCategoryMut = makeMut("createCategory", {
    toast: "Categoria criada.",
  });
  const renameCategoryMut = makeMut("renameCategory", {
    toast: "Categoria renomeada.",
  });
  const deleteCategoryMut = makeMut("deleteCategory", {
    toast: "Categoria excluída.",
  });
  const markGroupReadMut = makeMut("markGroupRead");
  const setGroupMuteMut = makeMut("setGroupMute", {
    onOk: (_res, v) => notify(v.mutedUntil === null ? "Som do servidor ativado." : "Servidor silenciado."),
  });
  const setGroupNotificationsMut = makeMut("setGroupNotifications");
  const setHideMutedChannelsMut = makeMut("setHideMutedChannels");
  const createEventMut = makeMut("createEvent", {
    toast: "Evento criado.",
  });
  const deleteEventMut = makeMut("deleteEvent", {
    toast: "Evento excluído.",
  });
  const rsvpEventMut = makeMut("rsvpEvent");
  const reportServerMut = makeMut("reportServer", {
    toast: "Denúncia enviada. A moderação do grupo vai analisar.",
  });
  const resolveServerReportMut = makeMut("resolveServerReport", {
    onOk: () => void queryClient.invalidateQueries({ queryKey: ["server-reports"] }),
  });
  const createGroupFolderMut = makeMut("createGroupFolder");
  const renameGroupFolderMut = makeMut("renameGroupFolder", {
    toast: "Pasta renomeada.",
  });
  const deleteGroupFolderMut = makeMut("deleteGroupFolder", {
    toast: "Pasta excluída.",
  });
  const moveGroupToFolderMut = makeMut("moveGroupToFolder");
  // Cor da pasta + marcar pasta como lida (1.0.16 — Pacote 10, P1-16).
  const setGroupFolderColorMut = makeMut("setGroupFolderColor", {
    toast: "Cor da pasta atualizada.",
  });
  const markFolderReadMut = makeMut("markFolderRead", {
    toast: "Pasta marcada como lida.",
  });
  const regenInviteForMut = makeMut("regenerateInvite", {
    onOk: (res) => {
      const url = `${window.location.origin}/invite/${res.inviteCode}`;
      void navigator.clipboard?.writeText(url).catch(() => undefined);
      notify(`Novo convite gerado e link copiado: ${res.inviteCode}`);
    },
  });
  const deleteGroupForMut = makeMut("deleteGroup", {
    onOk: (_res, v) => {
      if (v.groupId === activeGroupId) {
        setActiveGroupId(null);
        setActiveRoomId(null);
      }
      notify("Grupo excluído.");
    },
  });
  // Cargos com groupId explícito (1.0.13, item 8 — gestão de cargos em
  // Config. do servidor; as actions já existiam desde a 1.0.9).
  const createRoleForMut = makeMut("createRole");
  const updateRoleForMut = makeMut("updateRole");
  const deleteRoleForMut = makeMut("deleteRole", {
    toast: "Cargo apagado.",
  });
  const reorderRolesForMut = makeMut("reorderRoles");
  const setRolePermissionsForMut = makeMut("setRolePermissions");
  const setEveryonePermissionsForMut = makeMut("setEveryonePermissions");

  // --- Menu da sala (1.0.6) ---
  const setRoomCategoryMut = makeMut("setRoomCategory");
  const setRoomMutedMut = makeMut("setRoomMuted", {
    onOk: (_res, v) => notify(v.muted ? "Sala silenciada." : "Som da sala ativado."),
  });
  const markRoomReadMut = makeMut("markRoomRead");

  // --- Notificações / chamada 1:1 (1.0.6) ---
  const dismissNotificationMut = makeMut("dismissNotification", {
    onOk: () => void queryClient.invalidateQueries({ queryKey: ["notifications"] }),
  });

  // Slash commands (Fase 3): "/nome arg1 arg2" ou "/nome chave:valor".
  // Os argumentos vão em ordem de declaração; "chave:valor" preenche a
  // opção pelo nome. Limitação da v1: sem aspas nem valores com espaço.
  const coerceSlashValue = (raw: string, opt: GroupCommandOption): unknown => {
    if (opt.type === 4) {
      const n = Number(raw);
      return Number.isInteger(n) ? n : raw;
    }
    if (opt.type === 5) return raw === "true" || raw === "1" || raw.toLowerCase() === "sim";
    return raw;
  };
  const parseSlashArgs = (text: string, cmd: GroupCommand): Record<string, unknown> => {
    const rest = text.trim().slice(1).split(/\s+/).slice(1);
    const options: Record<string, unknown> = {};
    const positional: string[] = [];
    for (const token of rest) {
      const sep = token.indexOf(":");
      if (sep > 0) {
        const key = token.slice(0, sep);
        const opt = cmd.options.find((o) => o.name === key);
        if (opt) {
          options[key] = coerceSlashValue(token.slice(sep + 1), opt);
          continue;
        }
      }
      positional.push(token);
    }
    cmd.options.forEach((opt, i) => {
      if (options[opt.name] === undefined && positional[i] !== undefined) {
        options[opt.name] = coerceSlashValue(positional[i] as string, opt);
      }
    });
    return options;
  };
  const slashMatch = (text: string): GroupCommand | null => {
    if (!text.startsWith("/")) return null;
    const name = text.trim().slice(1).split(/\s+/)[0] ?? "";
    return slashCommands.find((c) => c.name === name) ?? null;
  };
  const runAppCommandMut = useMutation({
    mutationFn: async () => {
      if (!group || !room) throw new Error("Sala não selecionada.");
      const text = chatDraft.get();
      const cmd = slashMatch(text);
      if (!cmd) throw new Error("Comando não encontrado neste grupo.");
      return api.runAppCommand({
        token: sessionToken ?? "",
        groupId: group.id,
        roomId: room.id,
        commandName: cmd.name,
        options: parseSlashArgs(text, cmd),
      });
    },
    onSuccess: () => {
      setChatText("");
      setSlashOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["messages", room?.id] });
    },
    onError: onErr,
  });

  // A mensagem aparece na hora, mais clara, e vira definitiva quando o
  // servidor confirma. Se falhar, sai da lista e o texto volta para o campo.
  const editMessages = (roomId: string, edit: (list: ChatMessage[]) => ChatMessage[]) =>
    queryClient.setQueryData<{ messages: ChatMessage[] }>(["messages", roomId], (cur) => (cur ? { ...cur, messages: edit(cur.messages) } : cur));
  const sendMessageMut = useMutation({
    // Uma por vez, para chegarem na ordem em que foram escritas.
    scope: { id: "send-message" },
    mutationFn: async (m: OutgoingMessage) =>
      api.sendMessage({ groupId: m.groupId, roomId: m.roomId, text: m.text, image: m.image, replyTo: m.reply?.id, token: sessionToken ?? "" }),
    onSuccess: ({ message }, m) => {
      editMessages(m.roomId, (list) => {
        const rest = list.filter((x) => x.id !== m.tempId);
        return rest.some((x) => x.id === message.id) ? rest : [...rest, message];
      });
      // 1.0.16 (P0-10): com modo lento, o próximo envio só depois do
      // cooldown — o indicador no input mostra a contagem.
      if (m.slowmodeSeconds > 0) setSlowmodeUntilMs(Date.now() + m.slowmodeSeconds * 1000);
      if (!gatewayLive()) void queryClient.invalidateQueries({ queryKey: ["messages", m.roomId] });
    },
    onError: (e, m) => {
      editMessages(m.roomId, (list) => list.filter((x) => x.id !== m.tempId));
      chatDraft.set((cur) => cur || m.text, m.roomId);
      if (m.image && room?.id === m.roomId) setChatImage(m.image);
      // 1.0.16 (P0-10): o erro do servidor traz o tempo restante
      // ("espere Ns") — alimenta o contador do input.
      const msg = e instanceof Error ? e.message : "";
      const wait = /espere (\d+)s/.exec(msg);
      if (wait) setSlowmodeUntilMs(Date.now() + Number(wait[1]) * 1000);
      onErr(e);
    },
  });

  const submitMessage = () => {
    if (!group || !room || !account) return;
    const me = group.members.find((m) => m.isSelf);
    const tempId = -Date.now();
    const text = chatDraft.get().trim();
    const reply = replyTo ? { id: replyTo.id, senderName: replyTo.senderName, text: replyTo.text, image: null } : null;
    editMessages(room.id, (list) => [
      ...list,
      {
        id: tempId, roomId: room.id, senderId: me?.id ?? "", senderName: me?.name ?? account.displayName, text, image: chatImage,
        authorId: account.id, edited: false, replyTo: reply?.id ?? null, reply, pinned: false, reactions: [], time: "", createdAt: new Date().toISOString(),
      },
    ]);
    sendMessageMut.mutate({
      tempId, groupId: group.id, roomId: room.id, text, image: chatImage, reply,
      slowmodeSeconds: room.myPermissions.includes("bypassSlowmode") ? 0 : room.slowmodeSeconds,
    });
    chatNearBottomRef.current = true;
    setChatText("");
    setChatImage(null);
    setChatImageName("");
    setReplyTo(null);
    setMentionOpen(false);
  };

  // Apagar e editar valem só para as próprias mensagens (o servidor confere
  // o autor pela sessão; aqui o botão nem aparece para mensagem alheia).
  const deleteMessageMut = useMutation({
    mutationFn: async (messageId: number) => api.deleteMessage({ token: sessionToken ?? "", messageId }),
    onSuccess: () => {
      setConfirmingDeleteId(null);
      void queryClient.invalidateQueries({ queryKey: ["messages", room?.id] });
      notify("🗑️ Mensagem apagada.");
    },
    onError: onErr,
  });

  const editMessageMut = useMutation({
    mutationFn: async () => {
      if (editingMessageId === null) throw new Error("Nenhuma mensagem em edição.");
      return api.editMessage({ token: sessionToken ?? "", messageId: editingMessageId, text: editText });
    },
    onSuccess: () => {
      setEditingMessageId(null);
      setEditText("");
      void queryClient.invalidateQueries({ queryKey: ["messages", room?.id] });
    },
    onError: onErr,
  });

  const createGroupMut = useMutation({
    mutationFn: (args: { name: string; icon: string }) => api.createGroup({ ...args, token: sessionToken ?? "" }),
    onSuccess: (res) => {
      applyState(res.state);
      setActiveGroupId(res.groupId);
      const g = res.state.groups.find((x) => x.id === res.groupId);
      setActiveRoomId(g?.rooms[0]?.id ?? null);
      setModal(null);
      notify(`Grupo privado criado! Chave: ${res.inviteCode}`);
    },
    onError: onErr,
  });

  const joinInviteMut = useMutation({
    mutationFn: (code: string) => api.joinByInvite({ code, token: sessionToken ?? "" }),
    onSuccess: (res) => {
      applyState(res.state);
      setActiveGroupId(res.groupId);
      const g = res.state.groups.find((x) => x.id === res.groupId);
      setActiveRoomId(g?.rooms[0]?.id ?? null);
      setModal(null);
      notify(`Acesso liberado ao grupo "${res.groupName}"!`);
      // Onboarding (1.0.16 — Pacote 9, P1-1): perguntas obrigatórias
      // pendentes abrem o fluxo de entrada na hora.
      if (g?.myOnboardingPending) setOnboardingGroupId(res.groupId);
    },
    onError: (err, code) => {
      // Solicitação de entrada (1.0.16 — Pacote 9, P1-11): o convite
      // não entra direto — abre a tela do convite com o formulário
      // de solicitação em vez de só mostrar o erro.
      if (err instanceof Error && err.message.includes("solicitação de entrada")) {
        setModal(null);
        setPendingInvite(code);
        notify("Este grupo exige solicitação de entrada — responda as perguntas para pedir acesso.");
        return;
      }
      onErr(err);
    },
  });

  const regenInviteMut = useMutation({
    mutationFn: () => api.regenerateInvite({ groupId: group?.id ?? "", token: sessionToken ?? "" }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["state"] });
      notify(`Convite anterior revogado! Nova chave: ${res.inviteCode}`);
    },
    onError: onErr,
  });

  const saveRoomMut = useMutation({
    mutationFn: async (args: { name: string; isPrivate?: boolean; type?: "text" | "announcement" | "forum" | "voice" | "stage"; topic?: string; slowmodeSeconds?: number; isSpoiler?: boolean; isAgeRestricted?: boolean }) => {
      const { isPrivate, ...rest } = args;
      const res = await api.saveRoom({ groupId: group?.id ?? "", roomId: editingRoomId, ...rest, token: sessionToken ?? "" });
      // Canal privado (Discord): nasce negando Ver canal para
      // @everyone; quem entra é liberado em Editar canal > Permissões.
      if (isPrivate && !editingRoomId) {
        const ov = await api.setRoomOverrides({
          groupId: group?.id ?? "", roomId: res.roomId, token: sessionToken ?? "",
          overrides: [{ targetType: "role", targetId: "@everyone", allow: [], deny: ["viewChannel"] }],
        });
        return { ...res, state: ov.state };
      }
      return res;
    },
    onSuccess: (res) => {
      applyState(res.state);
      setActiveRoomId(res.roomId);
      setModal(null);
      notify("Sala salva!");
    },
    onError: onErr,
  });

  const deleteRoomMut = useMutation({
    mutationFn: () => api.deleteRoom({ groupId: group?.id ?? "", roomId: editingRoomId ?? "", token: sessionToken ?? "" }),
    onSuccess: (res) => {
      applyState(res.state);
      setActiveRoomId(null);
      setModal(null);
      notify("Sala removida.");
    },
    onError: onErr,
  });

  // Atribuir/remover cargo de um membro (1.0.13, item 7 — submenu
  // "Cargos" do menu de botão direito do usuário).
  const assignRoleMut = useMutation({
    mutationFn: (args: { groupId: string; memberId: string; roleId: string; assign: boolean }) =>
      api.assignRole({ ...args, token: sessionToken ?? "" }),
    onSuccess: (res) => applyState(res.state),
    onError: onErr,
  });

  // Banner de perfil grátis (imagem/URL do usuário) + status.
  const setBannerMut = useMutation({
    mutationFn: (bannerUrl: string) => api.setProfileBanner({ bannerUrl, token: sessionToken ?? undefined }),
    onSuccess: (res) => { applyState(res.state); notify("🖼️ Banner salvo!"); },
    onError: onErr,
  });
  const setNameStyleMut = useMutation({
    mutationFn: (nameStyle: string) => api.setNameStyle({ nameStyle, token: sessionToken ?? undefined }),
    onSuccess: (res) => { applyState(res.state); notify("✨ Nameglow salvo!"); },
    onError: onErr,
  });
  const setCustomStatusMut = useMutation({
    mutationFn: (statusText: string) => api.setCustomStatus({ statusText, token: sessionToken ?? "" }),
    onSuccess: (res) => { applyState(res.state); notify("💬 Status salvo!"); },
    onError: onErr,
  });
  const setMyStatusMut = useMutation({
    mutationFn: (status: "online" | "idle" | "dnd" | "invisible") => api.setMyStatus({ status, token: sessionToken ?? "" }),
    onSuccess: (res) => applyState(res.state),
    onError: onErr,
  });

  // Troca só o avatar (foto, GIF ou avatar padrão) sem mexer no nick.
  const setAvatarMut = useMutation({
    mutationFn: (avatarUrl: string) => api.setAvatar({ avatarUrl, token: sessionToken ?? undefined }),
    onSuccess: (res) => {
      applyState(res.state);
      notify("🖼️ Avatar salvo! Sua foto já aparece no chat, na lista de membros e no perfil.");
    },
    onError: onErr,
  });

  // "Sobre mim" do perfil (máx. 200 caracteres), salvo por usuário.
  const setAboutMut = useMutation({
    mutationFn: (about: string) => api.setProfileAbout({ about, token: sessionToken ?? undefined }),
    onSuccess: (res) => {
      applyState(res.state);
      notify("✏️ \"Sobre mim\" salvo! Ele já aparece no seu perfil.");
    },
    onError: onErr,
  });

  const [pvLimits, setPvLimits] = useState<Record<string, number>>({});
  const pvLimit = pvLimits[pvTarget?.id ?? ""] ?? MESSAGES_PAGE;
  const pvQuery = useQuery({
    queryKey: ["pv", pvTarget?.id],
    queryFn: async () => ({ ...(await api.listPv({ peerId: pvTarget?.userId ?? pvTarget?.id ?? "", limit: pvLimit, token: sessionToken ?? "" })), limit: pvLimit }),
    enabled: Boolean(pvTarget),
    refetchInterval: 30000,
  });
  // Depois do useQuery: antes dele, a nova busca sairia com o limite antigo.
  useEffect(() => {
    if (pvLimit > MESSAGES_PAGE) void queryClient.invalidateQueries({ queryKey: ["pv", pvTarget?.id] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pvLimit]);
  const pvLoadedLimit = pvQuery.data?.limit ?? MESSAGES_PAGE;
  const hasOlderPv = (pvQuery.data?.messages.length ?? 0) >= pvLoadedLimit && pvLoadedLimit < MESSAGES_MAX;
  const lastPvId = pvQuery.data?.messages.at(-1)?.id ?? 0;
  useEffect(() => {
    pvNearBottomRef.current = true;
  }, [pvTarget?.id]);
  useEffect(() => {
    if (pvNearBottomRef.current) pvEndRef.current?.scrollIntoView({ block: "end" });
  }, [lastPvId, pvTarget?.id]);

  const editPv = (peerKey: string, edit: (list: PvMessage[]) => PvMessage[]) =>
    queryClient.setQueryData<{ messages: PvMessage[] }>(["pv", peerKey], (cur) => (cur ? { ...cur, messages: edit(cur.messages) } : cur));
  const sendPvMut = useMutation({
    scope: { id: "send-pv" },
    mutationFn: async (m: OutgoingPv) =>
      api.sendPv({ peerId: m.peerId, text: m.text, image: m.image, replyTo: m.reply?.id, token: sessionToken ?? "" }),
    onSettled: (_res, _err, m) => {
      void queryClient.invalidateQueries({ queryKey: ["pv", m.peerKey] });
      void queryClient.invalidateQueries({ queryKey: ["pv-threads"] });
    },
    onError: (e, m) => {
      editPv(m.peerKey, (list) => list.filter((x) => x.id !== m.tempId));
      pvDraft.set((cur) => cur || m.text, m.peerKey);
      if (m.image && pvTarget?.id === m.peerKey) setPvImage(m.image);
      onErr(e);
    },
  });
  const submitPv = () => {
    if (!pvTarget || !account) return;
    const tempId = -Date.now();
    const text = pvDraft.get().trim();
    const reply = pvReplyTo ? { id: pvReplyTo.id, senderName: pvReplyTo.senderName, text: pvReplyTo.text, image: null } : null;
    editPv(pvTarget.id, (list) => [
      ...list,
      {
        id: tempId, fromSelf: true, text, image: pvImage, authorId: account.id, edited: false, replyTo: reply?.id ?? null, reply,
        reactions: [], time: "", createdAt: new Date().toISOString(),
      },
    ]);
    pvNearBottomRef.current = true;
    sendPvMut.mutate({ tempId, peerKey: pvTarget.id, peerId: pvTarget.userId ?? pvTarget.id, text, image: pvImage, reply });
    setPvText("");
    setPvImage(null);
    setPvImageName("");
    setPvReplyTo(null);
  };

  // Apagar/editar PV (Task 6): mesma regra do chat da sala, só o autor.
  const deletePvMut = useMutation({
    mutationFn: async (messageId: number) => api.deletePvMessage({ token: sessionToken ?? "", messageId }),
    onSuccess: () => {
      setPvConfirmingDeleteId(null);
      void queryClient.invalidateQueries({ queryKey: ["pv", pvTarget?.id] });
      void queryClient.invalidateQueries({ queryKey: ["pv-threads"] });
      notify("🗑️ Mensagem privada apagada.");
    },
    onError: onErr,
  });

  const editPvMut = useMutation({
    mutationFn: async () => {
      if (pvEditingId === null) throw new Error("Nenhuma mensagem em edição.");
      return api.editPvMessage({ token: sessionToken ?? "", messageId: pvEditingId, text: pvEditText });
    },
    onSuccess: () => {
      setPvEditingId(null);
      setPvEditText("");
      void queryClient.invalidateQueries({ queryKey: ["pv", pvTarget?.id] });
    },
    onError: onErr,
  });

  // Reações e fixadas (Task 7).
  const toggleReactionMut = useMutation({
    mutationFn: (args: { kind: "room" | "pv"; messageId: number; emoji: string }) =>
      api.toggleReaction({ token: sessionToken ?? "", ...args }),
    onSuccess: (_res, v) => {
      void queryClient.invalidateQueries({ queryKey: v.kind === "room" ? ["messages", room?.id] : ["pv", pvTarget?.id] });
    },
    onError: onErr,
  });

  const togglePinMut = useMutation({
    mutationFn: (messageId: number) => api.togglePin({ token: sessionToken ?? "", messageId }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["messages", room?.id] });
      void queryClient.invalidateQueries({ queryKey: ["pinned", room?.id] });
      notify(res.pinned ? "📌 Mensagem fixada." : "📌 Mensagem desafixada.");
    },
    onError: onErr,
  });
  // 1.0.16 — PACOTE 8: tópicos, favoritos, lembretes, encaminhar e
  // marcar como não lido.
  const createThreadMut = useMutation({
    mutationFn: (args: { name: string; private: boolean; firstMessage: string }) =>
      api.createThread({ groupId: group?.id ?? "", roomId: room?.id ?? "", name: args.name, private: args.private, token: sessionToken ?? "" }),
    onSuccess: async (res, vars) => {
      if (vars.firstMessage.trim()) {
        try {
          await api.sendMessage({ groupId: group?.id ?? "", roomId: room?.id ?? "", threadId: res.thread.id, text: vars.firstMessage.trim(), token: sessionToken ?? "" });
        } catch (e) { onErr(e); }
      }
      setThreadCreateOpen(false);
      setThreadName("");
      setThreadFirstMsg("");
      setActiveThread(res.thread);
      void queryClient.invalidateQueries({ queryKey: ["threads", room?.id] });
      notify("Tópico criado.");
    },
    onError: onErr,
  });
  const archiveThreadMut = useMutation({
    mutationFn: (args: { threadId: string; archived: boolean }) => api.archiveThread({ ...args, token: sessionToken ?? "" }),
    onSuccess: (res, vars) => {
      notify(res.archived ? "Tópico arquivado." : "Tópico reaberto.");
      if (res.archived && activeThread?.id === vars.threadId) setActiveThread(null);
      void queryClient.invalidateQueries({ queryKey: ["threads", room?.id] });
    },
    onError: onErr,
  });
  const toggleFavoriteMut = useMutation({
    mutationFn: (args: { kind: "room" | "pv"; messageId: number }) => api.toggleFavorite({ ...args, token: sessionToken ?? "" }),
    onSuccess: (res) => {
      notify(res.favorited ? "Mensagem favoritada." : "Favorito removido.");
      void queryClient.invalidateQueries({ queryKey: ["favorites"] });
    },
    onError: onErr,
  });
  const createReminderMut = useMutation({
    mutationFn: (args: { kind: "room" | "pv"; messageId: number; remindAt: number }) => api.createReminder({ ...args, token: sessionToken ?? "" }),
    onSuccess: () => {
      notify("Lembrete criado — ele aparece na aba Lembretes da Caixa de Entrada.");
      void queryClient.invalidateQueries({ queryKey: ["reminders"] });
    },
    onError: onErr,
  });
  const deleteReminderMut = useMutation({
    mutationFn: (reminderId: string) => api.deleteReminder({ reminderId, token: sessionToken ?? "" }),
    onSuccess: () => {
      notify("Lembrete apagado.");
      void queryClient.invalidateQueries({ queryKey: ["reminders"] });
    },
    onError: onErr,
  });
  const forwardMessageMut = useMutation({
    mutationFn: (args: { kind: "room" | "pv"; messageId: number; targetType: "room" | "pv"; targetId: string }) => api.forwardMessage({ ...args, token: sessionToken ?? "" }),
    onSuccess: () => notify("Mensagem encaminhada."),
    onError: onErr,
  });
  const markUnreadMut = useMutation({
    mutationFn: (args: { roomId: string; messageId: number }) => api.markMessageUnread({ ...args, token: sessionToken ?? "" }),
    onSuccess: () => {
      notify("Marcada como não lida.");
      void queryClient.invalidateQueries({ queryKey: ["state"] });
      void queryClient.invalidateQueries({ queryKey: ["inbox"] });
    },
    onError: onErr,
  });
  const updateEventMut = makeMut("updateEvent", { toast: "Evento atualizado." });

  // Alterar o nome de exibição (Task 3): invalida sessão, grupos e chat.
  const updateDisplayNameMut = useMutation({
    mutationFn: (displayName: string) => api.updateDisplayName({ token: sessionToken ?? "", displayName }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["session"] });
      void queryClient.invalidateQueries({ queryKey: ["state"] });
      void queryClient.invalidateQueries({ queryKey: ["messages", room?.id] });
      notify("✅ Nome de exibição alterado!");
    },
    onError: onErr,
  });

  // Amigos (Task 10).
  const sendFriendRequestMut = useMutation({
    mutationFn: (username: string) => api.sendFriendRequest({ token: sessionToken ?? "", username }),
    onSuccess: (res) => {
      setAddFriendName("");
      setFriendsError("");
      void queryClient.invalidateQueries({ queryKey: ["friend-requests"] });
      notify(`👥 Pedido de amizade enviado para ${res.toDisplayName}!`);
    },
    onError: (e) => setFriendsError(e instanceof Error ? e.message : "Algo deu errado. Tente de novo."),
  });

  // Adicionar amigo pelo perfil/lista (por id da conta): mesma regra do
  // envio por nome de usuário, sem precisar digitar nada.
  const sendFriendRequestByIdMut = useMutation({
    mutationFn: (userId: string) => api.sendFriendRequestByUserId({ token: sessionToken ?? "", userId }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["friend-requests"] });
      void queryClient.invalidateQueries({ queryKey: ["friends"] });
      notify(`👥 Pedido de amizade enviado para ${res.toDisplayName}!`);
    },
    onError: onErr,
  });

  // Estado da amizade com uma conta (para o botão no perfil e na lista):
  // eu / já amigos / pedido enviado / pedido recebido / nada ainda.
  // Sem userId (bot ou linha legada), "unknown" — sem botão.
  const friendStateFor = useCallback(
    (userId: string | null | undefined): "self" | "friends" | "outgoing" | "incoming" | "none" | "unknown" => {
      if (!userId) return "unknown";
      if (account?.id && userId === account.id) return "self";
      const friends = friendsQuery.data?.friends ?? [];
      if (friends.some((f) => f.userId === userId)) return "friends";
      const outgoing = friendRequestsQuery.data?.outgoing ?? [];
      if (outgoing.some((r) => r.toUserId === userId)) return "outgoing";
      const incoming = friendRequestsQuery.data?.incoming ?? [];
      if (incoming.some((r) => r.fromUserId === userId)) return "incoming";
      return "none";
    },
    [account?.id, friendsQuery.data?.friends, friendRequestsQuery.data?.outgoing, friendRequestsQuery.data?.incoming],
  );

  const respondFriendMut = useMutation({
    mutationFn: (args: { fromUserId: string; accept: boolean }) =>
      api.respondFriendRequest({ token: sessionToken ?? "", ...args }),
    onSuccess: (_res, v) => {
      void queryClient.invalidateQueries({ queryKey: ["friends"] });
      void queryClient.invalidateQueries({ queryKey: ["friend-requests"] });
      notify(v.accept ? "👥 Amizade aceita!" : "Pedido de amizade recusado.");
    },
    onError: onErr,
  });

  const removeFriendMut = useMutation({
    mutationFn: (friendUserId: string) => api.removeFriend({ token: sessionToken ?? "", friendUserId }),
    onSuccess: () => {
      setConfirmingRemoveFriend(null);
      void queryClient.invalidateQueries({ queryKey: ["friends"] });
      notify("Amigo removido.");
    },
    onError: onErr,
  });

  // Heartbeat de "digitando..." (Task 7): no máximo 1 a cada 2,5 s.
  const sendTypingHeartbeat = useCallback(() => {
    if (!room || !sessionToken) return;
    const now = Date.now();
    if (now - lastTypingSentRef.current < 2500) return;
    lastTypingSentRef.current = now;
    void api.setTyping({ token: sessionToken, roomId: room.id }).catch(() => undefined);
  }, [room, sessionToken]);

  // Pular até uma mensagem (resposta, fixada ou resultado da busca).
  // Se ela for antiga demais para o trecho carregado, carrega e tenta de novo.
  const loadOlderRef = useRef(loadOlder);
  loadOlderRef.current = loadOlder;
  const jumpToMessage = useCallback((id: number) => {
    const show = (triesLeft: number) => {
      const el = document.getElementById(`msg-${id}`);
      if (!el) {
        if (triesLeft === 0) return notify("Não achei essa mensagem neste canal.");
        loadOlderRef.current(MESSAGES_MAX);
        window.setTimeout(() => show(triesLeft - 1), 250);
        return;
      }
      chatNearBottomRef.current = false;
      setHighlightId(id);
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      window.setTimeout(() => setHighlightId((cur) => (cur === id ? null : cur)), 2500);
    };
    show(12);
  }, [notify]);

  // PV lido: marca a conversa como vista para o indicador de mensagem nova.
  const markPvSeen = useCallback((peerId: string, lastId: number) => {
    setPvSeen((prev) => {
      if ((prev[peerId] ?? 0) >= lastId) return prev;
      const next = { ...prev, [peerId]: lastId };
      try {
        localStorage.setItem("finfo_pv_seen", JSON.stringify(next));
      } catch {
        /* best-effort */
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const msgs = pvQuery.data?.messages ?? [];
    const last = msgs[msgs.length - 1];
    if (!pvTarget || !last) return;
    markPvSeen(pvTarget.id, last.id);
    // A lista de conversas usa o id da conta; quem abre pela lista de
    // membros traz o id do membro.
    if (pvTarget.userId) markPvSeen(pvTarget.userId, last.id);
  }, [pvTarget, pvQuery.data, markPvSeen]);

  // Abre o PV com um membro do grupo ou com um amigo (conta). Para amigos,
  // o peerId é o id da conta; o painel do PV aceita os dois.
  const openPv = useCallback((target: Member) => {
    // Igual ao Discord: DM abre na view própria (home Amigos/DMs),
    // nunca sobreposta ao canal do servidor.
    setNavMode("friends");
    setView("arena");
    setHiddenDmThreads((cur) => {
      const next = cur.filter((id) => id !== (target.userId ?? target.id));
      try { localStorage.setItem("finfo_hidden_dms", JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
    setPvTarget(target);
    setPvReplyTo(null);
    setPvEditingId(null);
    setPvConfirmingDeleteId(null);
    setPvReactPickerFor(null);
  }, []);

  const memberForPeer = useCallback(
    (peerId: string, peerName: string): Member => {
      const fromGroup = group?.members.find((m) => m.id === peerId);
      if (fromGroup) return fromGroup;
      return { id: peerId, name: peerName, isSelf: false, roleIds: [], highestRoleColor: null, temporary: false, userId: null, timeoutUntil: null, bannerUrl: null, nameStyle: null, avatarUrl: null, presence: null, verificationCode: null, note: null, friendNickname: null, baseName: peerName, status: "offline" as const, statusText: null, about: null, rulesAccepted: false, verified: false };
    },
    [group],
  );

  // Rotas estilo Discord (hash, mesma shell): #/@me (amigos),
  // #/@me/{userId} (DM), #/{groupId}/{roomId} (canal). A URL acompanha
  // a navegação e um link colado abre direto na conversa.
  const routeParsedRef = useRef(false);
  useEffect(() => {
    if (routeParsedRef.current || !state || !account) return;
    routeParsedRef.current = true;
    const parts = window.location.hash.replace(/^#\//, "").split("/").filter(Boolean).map(decodeURIComponent);
    if (parts[0] === "@me" && parts[1]) {
      const peerId = parts[1];
      const member = groups.flatMap((g) => g.members).find((m) => m.userId === peerId);
      openPv(member ?? memberForPeer(peerId, peerId));
    } else if (parts[0] === "@me") {
      setNavMode("friends");
    } else if (parts[0]) {
      const g = groups.find((x) => x.id === parts[0]);
      if (g) {
        setNavMode("group");
        setActiveGroupId(g.id);
        if (parts[1] && g.rooms.some((r) => r.id === parts[1])) setActiveRoomId(parts[1]);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, account]);
  useEffect(() => {
    if (!routeParsedRef.current || !account) return;
    const route = navMode === "friends"
      ? (pvTarget ? `#/@me/${encodeURIComponent(pvTarget.userId ?? pvTarget.id)}` : "#/@me")
      : group && room ? `#/${encodeURIComponent(group.id)}/${encodeURIComponent(room.id)}` : "#/@me";
    if (window.location.hash !== route) window.history.replaceState(null, "", route);
  }, [account, navMode, pvTarget, group?.id, room?.id]);

  // Banner do outro no PV (1.0.15, Nameplate): o do alvo, senão o da
  // linha de membro do grupo com o mesmo userId — o alvo vindo da lista
  // de amigos chega com bannerUrl null.
  const pvBannerOf = useCallback(
    (target: Member): string | null => {
      if (target.bannerUrl) return target.bannerUrl;
      for (const g of groups) {
        const m = g.members.find((x) => x.userId === target.userId);
        if (m?.bannerUrl) return m.bannerUrl;
      }
      return null;
    },
    [groups],
  );

  // Cartão do próprio perfil (1.0.15, item 5, igual ao do Discord):
  // clicar no avatar ou no nome no painel do usuário abre o painel
  // "Gerenciar perfil e status" (não o cartão completo — ele abre pelo
  // botão "Ver Perfil Completo" dentro do painel).
  const openOwnProfile = useCallback(() => {
    setManageOwnOpen(true);
  }, []);

  // --- Helpers dos menus de botão direito (1.0.6) ---
  const blockedIds = new Set(state?.blockedUserIds ?? []);
  const ignoredIds = new Set(state?.ignoredUserIds ?? []);
  // 1.0.13: o admin do app é admin em todos os grupos (ver amAdmin).
  const isAdminOf = useCallback((g: Group | undefined): boolean => Boolean(state?.isAppAdmin) || Boolean(g?.isAdmin), [state?.isAppAdmin]);
  const canManageChannelsOf = useCallback((g: Group | undefined): boolean => {
    if (!g) return Boolean(state?.isAppAdmin);
    if (state?.isAppAdmin || g.isAdmin) return true;
    const me = g.members.find((m) => m.isSelf);
    if (!me) return false;
    return g.roles.some((r) => me.roleIds.includes(r.id) && (r.permissions["manageChannels"] === true || r.permissions["administrator"] === true));
  }, [state?.isAppAdmin]);
  // Gerenciar cargos (1.0.13, item 7): admin do app ou do grupo passa
  // sempre; senão, precisa da permissão manageRoles em algum cargo meu.
  // 1.0.14: a permissão Administrador também concede gerenciar cargos
  // (ela concede todas). O servidor reforça (requirePermission +
  // requireAdminForTag).
  const canManageRolesOf = useCallback((g: Group | undefined): boolean => {
    if (!g) return Boolean(state?.isAppAdmin);
    if (state?.isAppAdmin || g.isAdmin) return true;
    const me = g.members.find((m) => m.isSelf);
    if (!me) return false;
    return g.roles.some((r) => me.roleIds.includes(r.id) && (r.permissions["manageRoles"] === true || r.permissions["administrator"] === true));
  }, [state?.isAppAdmin]);
  // Permissões de servidor que EU tenho no grupo (união dos meus cargos;
  // admin do grupo/app tem todas). O cliente usa para MOSTRAR/ESCONDER
  // ações — o servidor reforça tudo (nunca confie só no cliente).
  const myServerPerms = useCallback((g: Group | undefined): Set<string> => {
    const out = new Set<string>();
    if (!g) return out;
    if (state?.isAppAdmin || g.isAdmin) {
      for (const p of ROLE_PERMISSION_LABELS) out.add(p.key);
      return out;
    }
    for (const perm of g.everyonePermissions ?? []) out.add(perm);
    const me = g.members.find((m) => m.isSelf);
    if (!me) return out;
    for (const r of g.roles) {
      if (!me.roleIds.includes(r.id)) continue;
      if (r.name === "Admin" || r.permissions["administrator"] === true) {
        for (const p of ROLE_PERMISSION_LABELS) out.add(p.key);
        continue;
      }
      for (const [k, v] of Object.entries(r.permissions ?? {})) if (v) out.add(k);
    }
    return out;
  }, [state?.isAppAdmin]);
  // Posição do cargo mais alto de um membro (menor = mais alto; null sem
  // cargo com permissões — o VIP não conta, igual ao servidor).
  const highestRolePositionOf = useCallback((g: Group | undefined, m: Member | undefined): number | null => {
    if (!g || !m) return null;
    const mine = g.roles.filter(
      (r) => m.roleIds.includes(r.id) && (r.name === "Admin" || Object.keys(r.permissions ?? {}).length > 0),
    );
    return mine.length > 0 ? Math.min(...mine.map((r) => r.position)) : null;
  }, []);
  // Moderação de UM membro (1.0.16 — P0-3/P0-4): quais ações eu posso
  // executar sobre ele — permissão no cargo + hierarquia (só abaixo do
  // meu cargo mais alto), nunca a mim mesmo, nunca o dono do grupo.
  const moderationFor = useCallback((g: Group | undefined, target: Member | undefined): { canKick: boolean; canBan: boolean; canTimeout: boolean } => {
    const none = { canKick: false, canBan: false, canTimeout: false };
    if (!g || !target || target.isSelf || !target.userId) return none;
    if (g.createdBy && target.userId === g.createdBy) return none;
    if (state?.isAppAdmin || g.isAdmin) return { canKick: true, canBan: true, canTimeout: true };
    const me = g.members.find((m) => m.isSelf);
    if (!me) return none;
    const myHighest = highestRolePositionOf(g, me);
    if (myHighest === null) return none;
    const targetHighest = highestRolePositionOf(g, target);
    if (targetHighest !== null && targetHighest <= myHighest) return none;
    const perms = myServerPerms(g);
    return {
      canKick: perms.has("kick"),
      canBan: perms.has("ban"),
      canTimeout: perms.has("timeout"),
    };
  }, [state?.isAppAdmin, highestRolePositionOf, myServerPerms]);
  const groupHasUnread = useCallback((g: Group): boolean => g.rooms.some((r) => r.unread && !r.muted), []);
  const isGroupMuted = useCallback((g: Group): boolean => {
    const until = g.mySettings?.mutedUntil ?? null;
    return until !== null && until > Date.now();
  }, []);
  const folderOfGroup = useCallback(
    (groupId: string): { id: string; name: string } | null => {
      for (const f of state?.folders ?? []) if (f.groupIds.includes(groupId)) return f;
      return null;
    },
    [state?.folders],
  );
  const memberForParticipant = useCallback(
    (p: Participant): Member | null => {
      if (p.userId) {
        for (const g of groups) {
          const m = g.members.find((x) => x.userId === p.userId);
          if (m) return m;
        }
      }
      return group?.members.find((m) => baseMemberName(m.name) === p.displayName || m.name === p.displayName) ?? null;
    },
    [groups, group],
  );
  const voiceRoomOfMember = useCallback(
    (m: Member): string | null => {
      const inCurrent = roomParticipants.some((p) => (m.userId && p.userId === m.userId) || p.displayName === m.name);
      if (inCurrent) return voice.voiceRoomId ?? voice.spectateRoomId ?? room?.id ?? null;
      for (const r of group?.rooms ?? []) {
        if (r.voice.some((o) => (m.userId && o.userId === m.userId) || o.displayName === m.name)) return r.id;
      }
      return null;
    },
    [roomParticipants, voice.voiceRoomId, voice.spectateRoomId, room?.id, group],
  );
  const openUserMenu = useCallback(
    (member: Member, x: number, y: number, groupId: string | null) => {
      setUserMenu({ x, y, member, groupId, voiceRoomId: voiceRoomOfMember(member) });
    },
    [voiceRoomOfMember],
  );
  // Cartão de hover da lista de membros (1.0.13, item 4): abre com
  // pequeno atraso (450 ms) para não piscar a cada passada do mouse, e
  // fecha com folga (200 ms) para dar tempo de atravessar da linha até
  // o cartão. Entrar no cartão cancela o fechamento; sair dele fecha.
  const clearHoverTimers = useCallback(() => {
    if (hoverOpenTimerRef.current) {
      window.clearTimeout(hoverOpenTimerRef.current);
      hoverOpenTimerRef.current = null;
    }
    if (hoverCloseTimerRef.current) {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
  }, []);
  const clearHoverCard = useCallback(() => {
    clearHoverTimers();
    setHoverMember(null);
  }, [clearHoverTimers]);
  const scheduleHoverCard = useCallback(
    (m: Member, anchor: HTMLElement) => {
      if (hoverCloseTimerRef.current) {
        window.clearTimeout(hoverCloseTimerRef.current);
        hoverCloseTimerRef.current = null;
      }
      if (hoverMember?.member.id === m.id) return;
      if (hoverOpenTimerRef.current) window.clearTimeout(hoverOpenTimerRef.current);
      hoverOpenTimerRef.current = window.setTimeout(() => {
        hoverOpenTimerRef.current = null;
        const r = anchor.getBoundingClientRect();
        const w = 320;
        // A lista de membros fica à direita: o cartão abre à esquerda
        // da linha; sem espaço, abre à direita.
        let x = r.left - w - 8;
        if (x < 8) x = Math.min(r.right + 8, window.innerWidth - w - 8);
        const y = Math.max(8, Math.min(r.top, window.innerHeight - 440));
        setHoverMember({ member: m, x, y });
      }, 450);
    },
    [hoverMember],
  );
  const scheduleHoverClose = useCallback(() => {
    if (hoverOpenTimerRef.current) {
      window.clearTimeout(hoverOpenTimerRef.current);
      hoverOpenTimerRef.current = null;
    }
    if (hoverCloseTimerRef.current) return;
    hoverCloseTimerRef.current = window.setTimeout(() => {
      hoverCloseTimerRef.current = null;
      setHoverMember(null);
    }, 200);
  }, []);
  const cancelHoverClose = useCallback(() => {
    if (hoverCloseTimerRef.current) {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
  }, []);
  const openServerSettings = useCallback((g: Group) => {
    void loadScreens().catch(() => undefined); // as outras abas já abrem prontas
    setServerSettingsGroup(g);
    setServerSettingsTab("overview");
    setServerSettingsName(g.name);
    setServerSettingsIcon(g.icon);
    setServerSettingsIconUrl(isImageIcon(g.icon) ? g.icon : "");
    setServerSettingsIconError("");
    // Perfil do servidor (1.0.16 — P0-13): descrição, faixa e tags.
    setServerSettingsDescription(g.description ?? "");
    setServerSettingsBannerColor(g.bannerColor ?? "");
    setServerSettingsFeatures([...(g.features ?? [])]);
    setServerSettingsNewFeature("");
    setTransferTargetId("");
  }, []);
  // Ícone do grupo com GIF (1.0.9): foto/GIF enviado vira data URL (GIF
  // vai inteiro, sem downscale, para não perder a animação); outras
  // imagens passam pelo downscale, igual ao avatar.
  const handleGroupIconFile = useCallback(async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setServerSettingsIconError("Escolha um arquivo de imagem (foto ou GIF).");
      return;
    }
    if (file.size > MAX_USER_PHOTO_BYTES) {
      setServerSettingsIconError(userPhotoTooBigError(file, "uma foto ou GIF"));
      return;
    }
    try {
      const data = file.type === "image/gif" ? await readFileAsDataURL(file) : await downscalePhoto(file);
      if (!data) throw new Error("read");
      setServerSettingsIcon(data);
      setServerSettingsIconUrl(data);
      setServerSettingsIconError("");
    } catch {
      setServerSettingsIconError("Não consegui ler essa imagem.");
    }
  }, []);
  const openServerProfile = useCallback(
    (g: Group) => {
      setServerProfileGroup(g);
      setServerProfileNick(g.myServerProfile?.nickname ?? "");
      setServerProfileAvatar(g.myServerProfile?.avatarUrl ?? profile?.avatarUrl ?? "");
      setServerProfileAvatarUrl("");
    },
    [profile?.avatarUrl],
  );
  const openEventModal = useCallback((g: Group) => {
    setEventModalGroup(g);
    setEventName("");
    setEventDesc("");
    setEventRoomId(g.rooms.find((r) => r.type === "voice" || r.type === "stage")?.id ?? "");
    setEventWhen("");
    setEventStep(1);
    setEventKind("voice");
    setEventLocation("");
    setEventCover("");
  }, [room?.id]);

  // --- Chamada 1:1 e pedidos de transmissão (1.0.6) ---
  const endCall = useCallback(
    async (callId: string) => {
      if (callEndedTimerRef.current !== null) {
        window.clearTimeout(callEndedTimerRef.current);
        callEndedTimerRef.current = null;
      }
      callEstablishedRef.current = false;
      const roomId = `call-${callId}`;
      // 1.0.7.1: o sinal "call-end" agora é inserido pelo servidor
      // (api.endCall, fromPeer "server") — o envio direto por signalSend
      // foi removido: o servidor rejeita kinds de controle do cliente.
      try {
        await api.endCall({ token: sessionToken ?? "", callId });
      } catch {
        /* segue o encerramento local */
      }
      setCallState(null);
      setIncomingCall(null);
      await voiceRef.current?.leave();
    },
    [sessionToken],
  );
  const startCallFlow = useCallback(
    async (target: Member) => {
      if (!target.userId || !sessionToken) return;
      try {
        const res = await api.startCall({ token: sessionToken, targetUserId: target.userId });
        const roomId = `call-${res.callId}`;
        setCallState({ callId: res.callId, targetUserId: target.userId, targetName: displayNameOf(target), phase: "calling" });
        await voiceRef.current?.join(roomId);
        if (!voiceRef.current?.isIn(roomId)) {
          // Não entrou na sala de chamada: desfaz a chamada em silêncio
          // (o join já avisou o motivo).
          try {
            await api.endCall({ token: sessionToken, callId: res.callId });
          } catch {
            /* ignore */
          }
          setCallState(null);
        }
      } catch (e) {
        onErr(e);
      }
    },
    [sessionToken, onErr],
  );
  const acceptCall = useCallback(
    async (callId: string, fromUserId: string, fromName: string, notificationId: string) => {
      try {
        await api.respondCall({ token: sessionToken ?? "", callId, accept: true });
        setIncomingCall(null);
        setCallState({ callId, targetUserId: fromUserId, targetName: fromName, phase: "active" });
        await api.dismissNotification({ token: sessionToken ?? "", notificationId }).catch(() => undefined);
        void queryClient.invalidateQueries({ queryKey: ["notifications"] });
        await voiceRef.current?.join(`call-${callId}`);
      } catch (e) {
        onErr(e);
      }
    },
    [sessionToken, onErr, queryClient],
  );
  const declineCall = useCallback(
    async (callId: string, notificationId: string) => {
      try {
        await api.respondCall({ token: sessionToken ?? "", callId, accept: false });
      } catch {
        /* segue a dispensa */
      }
      setIncomingCall(null);
      dismissNotificationMut.mutate({ notificationId });
    },
    [sessionToken, dismissNotificationMut],
  );
  const acceptStreamRequest = useCallback(
    async (notificationId: string) => {
      try {
        const res = await api.respondStreamRequest({ token: sessionToken ?? "", notificationId, accept: true });
        const p = res.payload;
        await api.dismissNotification({ token: sessionToken ?? "", notificationId }).catch(() => undefined);
        void queryClient.invalidateQueries({ queryKey: ["notifications"] });
        if (p.roomId) {
          await voiceRef.current?.join(p.roomId);
          if (voiceRef.current?.isIn(p.roomId)) await voiceRef.current?.startShare();
          else await voiceRef.current?.startShare(p.roomId);
        } else if (voiceRef.current?.voiceRoomId) {
          await voiceRef.current?.startShare();
        } else {
          notify("Escolha uma sala de voz para transmitir a tela.");
        }
      } catch (e) {
        onErr(e);
      }
    },
    [sessionToken, onErr, queryClient, notify],
  );
  const declineStreamRequest = useCallback(
    async (notificationId: string) => {
      try {
        await api.respondStreamRequest({ token: sessionToken ?? "", notificationId, accept: false });
      } catch {
        /* segue a dispensa */
      }
      dismissNotificationMut.mutate({ notificationId });
    },
    [sessionToken, dismissNotificationMut],
  );
  const requestStreamFor = useCallback(
    async (target: Member, groupId: string | null, roomId: string | null) => {
      if (!target.userId) return;
      try {
        await requestStreamMut.mutateAsync({ targetUserId: target.userId, groupId: groupId ?? undefined, roomId: roomId ?? undefined });
        notify(`Pedido enviado para ${displayNameOf(target)}.`);
      } catch (e) {
        onErr(e);
      }
    },
    [requestStreamMut, notify, onErr],
  );
  const inviteToGroupFor = useCallback(
    async (target: Member, groupId: string) => {
      if (!target.userId) return;
      try {
        await inviteUserToGroupMut.mutateAsync({ groupId, targetUserId: target.userId });
        const g = groups.find((x) => x.id === groupId);
        notify(`Convite enviado para ${displayNameOf(target)}${g ? ` entrar no grupo ${g.name}` : ""}.`);
      } catch (e) {
        onErr(e);
      }
    },
    [inviteUserToGroupMut, groups, notify, onErr],
  );


  const selectGroup = (g: Group) => {
    setGroupMenuOpen(false);
    if (!g.unlocked) {
      setInvitePrefill(g.inviteCode);
      setModal("invite");
      notify(`O grupo "${g.name}" é privado. Valide o convite para entrar.`);
      return;
    }
    setActiveGroupId(g.id);
    setActiveRoomId((g.rooms.find((r) => r.type !== "voice") ?? g.rooms[0])?.id ?? null);
  };

  // Ver servidor como um cargo (1.0.16 — Pacote 6, P0-11): busca as
  // sobrescritas de cada sala (getRoomOverrides, que já existe) e
  // recalcula a lista de canais no cliente com simulateVisibleRoomIds
  // (mesma ordem do Discord, sem a linha de membro — a simulação é "um
  // membro com só estes cargos"). Nada vai ao servidor.
  const startPreview = useCallback(
    async (g: Group, roleIds: string[]) => {
      const token = sessionToken ?? "";
      const byRoom: Record<string, ChannelOverrideDraft[]> = {};
      await Promise.all(
        g.rooms.map(async (r) => {
          try {
            const res = await api.getRoomOverrides({ groupId: g.id, roomId: r.id, token });
            byRoom[r.id] = res.overrides.map((o) => ({
              targetType: o.targetType as "role" | "member",
              targetId: o.targetId,
              allow: [...o.allow],
              deny: [...o.deny],
            }));
          } catch {
            byRoom[r.id] = [];
          }
        }),
      );
      const visibleRoomIds = simulateVisibleRoomIds(g, roleIds, byRoom);
      const roleNames = g.roles.filter((r) => roleIds.includes(r.id)).map((r) => r.name);
      setPreview({ groupId: g.id, roleIds, roleNames, visibleRoomIds });
      notify(
        roleIds.length > 0
          ? `Vendo o servidor como: ${roleNames.join(", ")}`
          : "Vendo o servidor como @everyone (sem cargos).",
      );
    },
    [sessionToken, notify],
  );

  // Sai da visualização ao trocar de grupo; se a sala atual some da
  // lista simulada, vai para a primeira sala visível.
  useEffect(() => {
    if (!preview) return;
    if (!group || preview.groupId !== group.id) {
      setPreview(null);
      return;
    }
    if (room && !preview.visibleRoomIds.has(room.id)) {
      const first = group.rooms.find((r) => preview.visibleRoomIds.has(r.id));
      setActiveRoomId(first?.id ?? null);
    }
  }, [preview, group, room]);

  // Troca rápida — Ctrl+K (1.0.16 — Pacote 6, P0-12): navegação a
  // partir do item escolhido. Canal de voz só seleciona (não entra —
  // a convenção do FinFo é duplo clique para entrar na voz, 1.0.14).
  const quickSwitchPick = useCallback(
    (item: QuickSwitchItem) => {
      if (item.kind === "group") {
        const g = groups.find((x) => x.id === item.groupId);
        if (g) {
          selectGroup(g);
          setNavMode("group");
          setView("arena");
        }
      } else if (item.kind === "dm") {
        if (item.peerId && item.peerName) {
          setNavMode("friends");
          openPv(memberForPeer(item.peerId, item.peerName));
        }
      } else if (item.roomId && item.groupId) {
        const g = groups.find((x) => x.id === item.groupId);
        if (!g) return;
        if (g.id !== group?.id) selectGroup(g);
        setNavMode("group");
        if (item.kind === "voice") {
          setSelectedVoiceRoomId(item.roomId);
          setView("voice");
        } else {
          setActiveRoomId(item.roomId);
          setView("arena");
        }
      }
    },
    [groups, group?.id, selectGroup, openPv, memberForPeer],
  );
  const quickSwitchPickPrevious = useCallback(() => {
    const prev = lastChannelRef.current;
    if (!prev) return;
    const g = groups.find((x) => x.id === prev.groupId);
    if (!g) return;
    if (g.id !== group?.id) selectGroup(g);
    setNavMode("group");
    setActiveRoomId(prev.roomId);
    setView("arena");
  }, [groups, group?.id, selectGroup]);

  const copyInvite = async () => {
    if (!group) return;
    const ok = await copyToClipboard(group.inviteCode);
    notify(ok ? `Convite copiado: ${group.inviteCode}` : "Não consegui copiar — selecione o código e copie manualmente.");
  };

  // Link de convite (estilo Discord): a origem é a do próprio app, sem
  // domínio fixo — funciona no site hospedado e no app de desktop.
  const copyInviteLink = async () => {
    if (!group) return;
    const url = `${window.location.origin}/invite/${group.inviteCode}`;
    const ok = await copyToClipboard(url);
    notify(ok ? "Link de convite copiado" : "Não consegui copiar — selecione o link e copie manualmente.");
  };

  const openVoiceView = (roomId: string) => {
    const owner = groups.find((g) => g.rooms.some((r) => r.id === roomId));
    if (owner && owner.id !== group?.id) selectGroup(owner);
    setNavMode("group");
    setSelectedVoiceRoomId(roomId);
    setView("voice");
  };

  const triggerReaction = (emoji: string) => {
    const id = Date.now() + Math.random();
    setReactions((r) => [...r, { id, emoji, left: 20 + Math.random() * 60 }]);
    window.setTimeout(() => setReactions((r) => r.filter((x) => x.id !== id)), 1500);
  };

  const insertEmoji = (emoji: string) => setChatText((t) => `${t}${emoji}`);

  // Hooks SEMPRE antes dos early returns abaixo: o React exige a mesma
  // ordem de hooks em todo render. Estes três useCallbacks ficavam depois
  // dos returns (tela de login / "Verificando..." / sem grupos) e quebravam
  // o app com o erro #310 ("Rendered more hooks than during the previous
  // render") assim que o usuário logado chegava à tela principal.
  const doChatSearch = useCallback(async () => {
    if (!room) return;
    const hasFilter = Object.values(searchFilters).some((v) => v !== "");
    if (!chatSearch.trim() && !hasFilter) return;
    try {
      const res = await api.searchMessages({
        roomId: room.id,
        query: chatSearch.trim() || undefined,
        fromUserId: searchFilters.fromUserId || undefined,
        inRoomId: searchFilters.inRoomId || undefined,
        has: searchFilters.has || undefined,
        mentionsUserId: searchFilters.mentionsUserId || undefined,
        before: searchFilters.before ? new Date(searchFilters.before).getTime() : undefined,
        after: searchFilters.after ? new Date(searchFilters.after).getTime() : undefined,
        authorType: searchFilters.authorType || undefined,
        token: sessionToken ?? "",
      });
      setSearchResults(res.messages);
    } catch (e) {
      onErr(e);
    }
  }, [room, chatSearch, searchFilters]);

  // Cabeçalho do chat (1.0.16 — Pacote 7): só um painel do cabeçalho
  // (tópicos, sino, fixadas, busca) fica aberto por vez, como no Discord.
  const closeHeaderPanels = useCallback(() => {
    setTopicsOpen(false);
    setPinnedOpen(false);
    setChannelNotifOpen(false);
    setChatSearchOpen(false);
  }, []);

  // Menções @ (Task 7): insere "@Nome " no lugar do "@..." digitado.
  const insertMention = useCallback((name: string) => {
    const pos = chatInputRef.current?.selectionStart ?? chatDraft.get().length;
    const before = chatDraft.get().slice(0, pos);
    const after = chatDraft.get().slice(pos);
    setChatText(before.replace(/@[^@]{0,40}$/, `@${name} `) + after);
    setMentionOpen(false);
    chatInputRef.current?.focus();
  }, [chatDraft, setChatText]);

  // Anexar print (Task 1): arquivo ou Ctrl+V, com redução antes de enviar.
  const handlePvImageFile = async (file: File) => {
    try {
      setPvImage(await processChatImage(file));
      setPvImageName(file.name || "print");
    } catch (err) {
      setPvError(err instanceof Error ? err.message : "Não consegui anexar essa imagem.");
    }
  };
  const handleChatImageFile = useCallback(async (file: File) => {
    try {
      const dataUrl = await processChatImage(file);
      setChatImage(dataUrl);
      setChatImageName(file.name || "print");
    } catch (err) {
      setChatError(err instanceof Error ? err.message : "Não consegui anexar essa imagem.");
    }
  }, []);

  // Convite por LINK: aceitar (joinByInvite) e, ao concluir, limpar o
  // convite pendente para a tela principal assumir. Se o usuário já é
  // membro, joinByInvite é idempotente e a navegação abre o grupo.
  const acceptPendingInvite = () => {
    if (!pendingInvite) return;
    void joinInviteMut
      .mutateAsync(pendingInvite)
      .then(() => clearPendingInvite())
      .catch(() => undefined);
  };
  const openPendingInviteGroup = () => {
    const g = state?.groups.find((x) => groupMatchesInviteCode(x, pendingInvite ?? ""));
    if (!g) return;
    setActiveGroupId(g.id);
    setActiveRoomId(g.rooms[0]?.id ?? null);
    clearPendingInvite();
  };

  if (showLanding && !pendingInvite) {
    return <LandingPage onEnter={enterFromLanding} loggedIn={Boolean(sessionToken)} />;
  }

  if (!sessionToken) {
    // Convite por LINK sem estar logado: mostra a prévia do grupo e pede
    // o login — o código fica guardado e a entrada continua depois dele.
    if (pendingInvite && !inviteLoginRequested) {
      const invited = inviteQuery.data?.group ?? null;
      return (
        <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] flex items-center justify-center p-6 overflow-y-auto">
          <div className="text-center max-w-md w-full">
            <div className="text-4xl mb-2 finfo-logo-icon-glow" aria-hidden="true">🎮</div>
            <h1 className="text-3xl finfo-logo-glow">FinFo</h1>
            {inviteQuery.isPending ? (
              <p className="text-sm text-[var(--dim)] mt-4">Verificando convite…</p>
            ) : inviteQuery.isError || !invited ? (
              <>
                <p className="text-sm text-rose-300 mt-4 font-semibold">Convite inválido ou expirado.</p>
                <p className="text-xs text-[var(--dim)] mt-1">O link pode ter sido revogado pelo administrador do grupo.</p>
                <button type="button" onClick={clearPendingInvite} className={`${btnPrimary} mt-5`}>
                  Voltar ao FinFo
                </button>
              </>
            ) : (
              <div className="mt-5 bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-6 space-y-3 shadow-2xl">
                <div className="text-5xl flex justify-center" aria-hidden="true"><GroupIcon icon={invited.icon} className="text-5xl" imgClassName="w-20 h-20 rounded-2xl object-cover" /></div>
                <h2 className="text-xl font-bold">{invited.name}</h2>
                <p className="text-sm text-[var(--dim)]">
                  Você foi convidado para entrar no grupo <strong className="text-[var(--text)]">{invited.name}</strong>.
                </p>
                <p className="text-xs text-[var(--dim)]">
                  {invited.memberCount} {invited.memberCount === 1 ? "membro" : "membros"}
                </p>
                {!isDesktopApp() && (
                  <>
                    <p className="text-xs font-semibold uppercase tracking-wider text-[var(--dim)] pt-1">Como você quer entrar?</p>
                    <a href={`finfo://invite/${pendingInvite}`} className={`${btnPrimary} w-full block text-center`}>
                      📲 Abrir no aplicativo FinFo
                    </a>
                    <p className="text-[11px] text-[var(--dim)]">Abre o app instalado no seu computador. Se nada abrir, faça login no navegador abaixo.</p>
                  </>
                )}
                <button type="button" onClick={() => setInviteLoginRequested(true)} className={`${btnPrimary} w-full`}>
                  Fazer login para entrar
                </button>
                <button type="button" onClick={clearPendingInvite} className="w-full text-xs text-[var(--dim)] hover:text-white transition py-1">
                  Agora não
                </button>
              </div>
            )}
          </div>
        </div>
      );
    }
    return (
      <AuthScreen
        onAuthed={handleAuthed}
        googleError={googleError}
        notice={
          pendingInvite && inviteQuery.data?.group
            ? `Depois do login você entra no grupo ${inviteQuery.data.group.name}.`
            : null
        }
      />
    );
  }

  if (sessionQuery.isPending || !account) {
    // Erro ao validar a sessão (servidor fora do ar, sem internet,
    // reinício do servidor): o token NÃO é apagado e a tela de login NÃO
    // aparece — a sessão continua guardada e o usuário tenta de novo
    // quando o servidor voltar. Só a resposta definitiva do servidor
    // ({ account: null }) apaga o token (efeito acima); erro de rede
    // nunca desloga.
    if (sessionQuery.isError) {
      return (
        <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] flex items-center justify-center p-6">
          <div className="text-center max-w-sm w-full">
            <p className="text-base font-semibold">Não foi possível conectar ao FinFo</p>
            <p className="text-sm text-[var(--dim)] mt-2">
              Sua sessão continua guardada neste app — não precisa logar de novo. Verifique a internet e tente outra vez.
            </p>
            <button type="button" onClick={() => void sessionQuery.refetch()} className={`${btnPrimary} mt-5`}>
              🔄 Tentar de novo
            </button>
          </div>
        </div>
      );
    }
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] flex items-center justify-center">
        <p className="text-sm text-[var(--dim)]">Verificando sua sessão…</p>
      </div>
    );
  }

  // LGPD: conta logada sem data de nascimento/consentimento (primeiro
  // login via Google ou conta legada) — bloqueia a entrada no app até
  // confirmar idade + aceite. A conta nunca é apagada por isso; depois
  // de confirmar, o estado é invalidado e o app abre normalmente.
  if (state?.needsLgpdConsent && sessionToken) {
    return (
      <LgpdGateScreen
        token={sessionToken}
        onConfirmed={() => {
          void queryClient.invalidateQueries({ queryKey: ["state"] });
        }}
        onLogout={() => logoutMut.mutate()}
      />
    );
  }

  // Convite por LINK com sessão: a prévia do grupo e o botão de entrar.
  // Quem já é membro vê "Abrir grupo" em vez de entrar de novo. O link
  // sozinho não dá acesso: sem aceitar, o grupo não aparece na lista.
  if (pendingInvite) {
    const invited = inviteQuery.data?.group ?? null;
    const alreadyMember = state?.groups.find((g) => groupMatchesInviteCode(g, pendingInvite));
    return (
      <div data-theme={profile?.theme ?? "dark"} className="h-screen min-w-[880px] bg-[var(--bg)] text-[var(--text)] flex items-center justify-center p-6 overflow-y-auto">
        <div className="text-center max-w-md w-full">
          <div className="text-4xl mb-2 finfo-logo-icon-glow" aria-hidden="true">🎮</div>
          <h1 className="text-3xl finfo-logo-glow">FinFo</h1>
          {inviteQuery.isPending ? (
            <p className="text-sm text-[var(--dim)] mt-4">Verificando convite…</p>
          ) : inviteQuery.isError || !invited ? (
            <>
              <p className="text-sm text-rose-300 mt-4 font-semibold">Convite inválido ou expirado.</p>
              <p className="text-xs text-[var(--dim)] mt-1">O link pode ter sido revogado pelo administrador do grupo.</p>
              <button type="button" onClick={clearPendingInvite} className={`${btnPrimary} mt-5`}>
                Voltar ao FinFo
              </button>
            </>
          ) : (
            <div className="mt-5 bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-6 space-y-3 shadow-2xl">
              <div className="text-5xl flex justify-center" aria-hidden="true"><GroupIcon icon={invited.icon} className="text-5xl" imgClassName="w-20 h-20 rounded-2xl object-cover" /></div>
              <h2 className="text-xl font-bold">{invited.name}</h2>
              <p className="text-sm text-[var(--dim)]">
                Você foi convidado para entrar no grupo <strong className="text-[var(--text)]">{invited.name}</strong>.
              </p>
              <p className="text-xs text-[var(--dim)]">
                {invited.memberCount} {invited.memberCount === 1 ? "membro" : "membros"}
              </p>
              {!isDesktopApp() && (
                <>
                  <p className="text-xs font-semibold uppercase tracking-wider text-[var(--dim)] pt-1">Como você quer entrar?</p>
                  <a href={`finfo://invite/${pendingInvite}`} className={`${btnPrimary} w-full block text-center`}>
                    📲 Abrir no aplicativo FinFo
                  </a>
                  <p className="text-[11px] text-[var(--dim)]">Abre o app instalado no seu computador. Se nada abrir, continue no navegador abaixo.</p>
                </>
              )}
              {alreadyMember ? (
                <button type="button" onClick={openPendingInviteGroup} className={`${btnPrimary} w-full`}>
                  Abrir grupo
                </button>
              ) : joinFormQuery.data?.joinMode === "request" ? (
                // Solicitação de entrada (1.0.16 — Pacote 9, P1-11): o
                // grupo exige solicitação — o formulário substitui o
                // botão de entrar (sem loop: enviar não chama join).
                <div className="text-left">
                  <JoinRequestForm
                    groupName={joinFormQuery.data.groupName}
                    questions={joinFormQuery.data.questions}
                    onSubmit={(answers) => requestToJoinMut.mutate({ groupId: joinFormQuery.data!.groupId, answers })}
                    submitting={requestToJoinMut.isPending}
                    submitted={joinRequestSent === joinFormQuery.data.groupId}
                  />
                </div>
              ) : (
                <button type="button" onClick={acceptPendingInvite} disabled={joinInviteMut.isPending} className={`${btnPrimary} w-full disabled:opacity-50`}>
                  {joinInviteMut.isPending ? "Entrando…" : "Continuar no navegador"}
                </button>
              )}
              <button type="button" onClick={clearPendingInvite} className="w-full text-xs text-[var(--dim)] hover:text-white transition py-1">
                Agora não
              </button>
            </div>
          )}
        </div>
        <div className="fixed top-3 right-3 z-50 flex flex-col gap-2">
          {toasts.map((t) => (
            <div key={t.id} role="status" className="rounded-xl bg-black/85 border border-white/20 px-3 py-2 text-xs text-white shadow-xl">
              {t.msg}
            </div>
          ))}
        </div>
      </div>
    );
  }



  // STANDALONE: banco limpo = zero grupos no primeiro acesso. Sem este
  // retorno, o App ficaria preso em "Carregando a Cidadela FinFo…".
  if (!stateQuery.isPending && state && state.groups.length === 0 && profile) {
    return (
      <div data-theme={profile.theme} className="h-screen min-w-[880px] bg-[var(--bg)] text-[var(--text)] flex items-center justify-center p-6 overflow-y-auto">
        <div className="text-center max-w-md">
          <div className="text-4xl mb-2 finfo-logo-icon-glow" aria-hidden="true">🎮</div>
          <h1 className="text-3xl finfo-logo-glow">FinFo</h1>
          <p className="text-sm text-[var(--dim)] mt-3">
            Você ainda não tem nenhum grupo. Crie o seu primeiro grupo privado ou entre com um convite FNF.
          </p>
          <div className="flex gap-2 justify-center mt-5">
            <button type="button" onClick={() => setModal("createGroup")} className={btnPrimary}>
              + Criar Grupo
            </button>
            <button
              type="button"
              onClick={() => {
                setInvitePrefill("");
                setModal("invite");
              }}
              className={btnGhost}
            >
              🔑 Usar Convite
            </button>
          </div>
        </div>
        {modal === "createGroup" && (
          <Modal title="Criar Novo Grupo Privado" onClose={() => setModal(null)}>
            <CreateGroupForm onCancel={() => setModal(null)} onSubmit={(args) => createGroupMut.mutate(args)} />
          </Modal>
        )}
        {modal === "invite" && (
          <Modal title="🔑 Entrar em Grupo Privado" onClose={() => setModal(null)}>
            <InviteForm
              key={invitePrefill}
              prefill={invitePrefill}
              onCancel={() => setModal(null)}
              onSubmit={(code) => joinInviteMut.mutate(code)}
            />
          </Modal>
        )}
        <div className="fixed bottom-4 left-4 z-50 space-y-2 pointer-events-none" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className="px-3.5 py-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border-strong)] text-xs shadow-xl max-w-sm">
              {t.msg}
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (stateQuery.isPending || !state || !group || !room || !profile) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] flex items-center justify-center">
        <p className="text-sm text-[var(--dim)]">Carregando a Cidadela FinFo…</p>
      </div>
    );
  }

  // (o nome do tema vivia no menu de temas do cabeçalho, movido para
  // Configurações do sistema → Aparência)
  const otherRoomName = groups.flatMap((g) => g.rooms).find((r) => r.id === voice.voiceRoomId)?.name;
  // Painel "Voz conectada" (1.0.15, Discord): sala e grupo onde estou na
  // voz — o painel do rodapé da sidebar mostra "Sala / Grupo".
  const voicePanelRoom = voice.voiceRoomId
    ? (groups.flatMap((g) => g.rooms.map((r) => ({ roomName: r.name, groupName: g.name, roomId: r.id }))).find((x) => x.roomId === voice.voiceRoomId) ?? null)
    : null;
  // Avatares do cartão "Em voz" (1.0.15, item 5): quem está na sala de
  // voz comigo, no máximo 5, com foto ou avatar padrão por id.
  const voicePanelAvatars = voice.voiceRoomId
    ? voice.participants.slice(0, 5).map((p) => {
        const pm = memberForParticipant(p);
        return { key: p.peerId, src: voiceAvatarSrc(pm?.avatarUrl ?? null, pm?.userId ?? p.userId ?? p.peerId) };
      })
    : [];
  // Nome da sala de voz ativa (1.0.12, item 11): o palco mostra a sala
  // DA VOZ/transmissão, não a de texto selecionada. Sem voz, a sala de
  // texto atual; assistindo, a sala assistida.
  const spectateRoomName = groups.flatMap((g) => g.rooms).find((r) => r.id === voice.spectateRoomId)?.name;
  const stageRoomName = otherRoomName ?? spectateRoomName ?? room?.name ?? "";

  // Sala da view "Voz & Tela" (1.0.12): a voz ativa, senão a sala
  // assistida, senão a sala de texto atual; participantes = voz ao vivo
  // ou retrato do servidor. 1.0.13: assistindo sem voz, a view é da sala
  // assistida — trocar a sala de texto não muda a view.
  const voiceViewRoomId = openVoiceRoomId ?? voiceContextRoomId ?? "";
  const voiceViewRoom = groups.flatMap((g) => g.rooms).find((r) => r.id === voiceViewRoomId) ?? null;
  const voiceViewAllowed = voiceViewRoom ? voiceViewRoom.myPermissions.includes("connect") : false;
  // Conectado ao canal que está na tela (na voz, assistindo, ou só
  // transmitindo). Fora isso, a tela mostra quem está lá e o botão de entrar.
  const voiceViewLive = voice.voiceRoomId
    ? voice.voiceRoomId === voiceViewRoomId
    : voice.spectating
      ? voice.spectateRoomId === voiceViewRoomId
      : voice.sharing || voice.videoOn;
  const voiceGridParticipants: Participant[] = voiceViewRoomId === voiceContextRoomId ? roomParticipants : (voiceViewRoom?.voice ?? []);
  const gridShareOnly = (voiceViewRoomId === voiceContextRoomId ? shareSessions : []).filter((ss) => !voiceGridParticipants.some((pp) => pp.peerId === ss.peerId));
  // Quem está transmitindo agora (mockup Clean: "Tela do Magri ao vivo"
  // no cabeçalho da view de voz) — na voz ou só compartilhando.
  const liveSharer = voiceGridParticipants.find((pp) => pp.sharing) ?? null;
  const liveShareOnly = gridShareOnly.find((ss) => ss.kind === "screen") ?? null;

  // Layout da tela de voz (1.0.20, imagem de referência do Allef):
  // linha ao vivo do topo — "{nome} está ao vivo · Janela do aplicativo
  // · 720p/30fps · com áudio". Para mim, os dados são locais (qualidade
  // escolhida, fonte, faixa de áudio da captura). Para os outros, vêm da
  // meta do transmissor (data channel do SFU); no P2P não há meta e a
  // linha cai para "{nome} está ao vivo" — sem inventar dados.
  const liveStatusText = (): string | null => {
    const sharer = liveSharer ?? remoteSharer ?? null;
    const shareOnly = !sharer ? liveShareOnly : null;
    if (!sharer && !shareOnly) return null;
    const peerId = sharer?.peerId ?? shareOnly?.peerId ?? "";
    const isMe = peerId === voice.peerId;
    const meta = !isMe ? voice.remoteStreamMeta[peerId] : undefined;
    const sourceKind = isMe ? voice.shareSourceKind : (meta?.sourceKind ?? null);
    const audio = isMe
      ? (voice.localScreenStream ? voice.localScreenStream.getAudioTracks().length > 0 : undefined)
      : meta?.audio;
    const parts: string[] = [];
    if (sourceKind) parts.push(liveSourceLabel(sourceKind));
    if (audio !== undefined) parts.push(audio ? "com áudio" : "sem áudio");
    return parts.join(", ") || null;
  };
  const liveLine = liveStatusText();
  // Transmissões no ar agora, uma por bloco da grade: a minha (prévia) e a
  // de cada pessoa. `displayedSharerPeerId` é a que está no palco/mini-player
  // e a única que toca o áudio.
  const screenTiles: { peerId: string; stream: MediaStream | null; mine: boolean; name: string }[] = [
    ...(voice.sharing ? [{ peerId: voice.peerId, stream: voice.localScreenStream, mine: true, name: account.displayName }] : []),
    ...visibleRemoteScreens.map((s) => ({ peerId: s.peerId, stream: s.stream, mine: false, name: sharerName(s.peerId) })),
  ];
  const displayedSharerPeerId = displayedRemoteScreen?.peerId ?? (voice.sharing ? voice.peerId : null);
  const streamQualityOf = (peerId: string): string | null => {
    if (peerId === voice.peerId) return liveQualityShort(voice.shareQualityChoice.resolution, voice.shareQualityChoice.fps);
    const meta = voice.remoteStreamMeta[peerId];
    return meta?.resolution ? liveQualityShort(meta.resolution, meta.fps ?? 30) : null;
  };
  const streamViewersOf = (peerId: string): number => (peerId === voice.peerId ? voice.shareViewers : (voice.remoteStreamMeta[peerId]?.viewers ?? 0));
  const streamHeldOf = (peerId: string): boolean =>
    peerId === voice.peerId ? voice.shareHeld : Boolean(voice.remoteStreamMeta[peerId]?.held || voice.remoteStreamMeta[peerId]?.heldLocal);

  const today = new Date().toDateString(); // "Hoje" vira "Ontem" à meia-noite
  const memberBaseNames = group.members.map((m) => baseMemberName(m.name));
  const selfBase = baseMemberName(account.displayName);

  // Linha de conversa privada (Task 6): usada na coluna de Amigos e na
  // coluna do grupo — última mensagem + indicador de mensagem nova.
  const dmThreads = pvThreadsQuery.data?.threads ?? [];

  // Caixa de Entrada da barra superior (1.0.16 — Pacote 5): salas com
  // algo não lido em todos os grupos (sem as silenciadas).
  const unreadInboxItems = (state?.groups ?? []).flatMap((g) =>
    g.rooms.filter((r) => r.unread && !r.muted).map((r) => ({ group: g, room: r })),
  );

  // Lista de membros agrupada (1.0.16 — Pacote 5, igual ao Discord):
  // "Atividade" no topo (quem tem Rich Presence — jogo/música, dado
  // real, nunca inventado), depois os grupos de cargo com hoist na
  // ordem da hierarquia com contagens ao vivo, depois "Disponível" e
  // "Offline" no fim. Quem está na voz aparece no seu grupo de cargo
  // (ou em Disponível), com o ponto verde da linha — como no Discord.
  const memberInVoice = (m: (typeof group.members)[number]) =>
    roomParticipants.some((p) => p.displayName === m.name) || (m.isSelf && inThisRoomVoice);
  const byName = (a: (typeof group.members)[number], b: (typeof group.members)[number]) => a.name.localeCompare(b.name);
  const activityMembers = [...group.members].sort(byName).filter((m) => Boolean(m.presence));
  // 1.0.12 (12b): o próprio usuário está sempre online enquanto usa o
  // app — ele nunca aparece como Offline na própria lista.
  const memberOnline = (m: (typeof group.members)[number]) => m.isSelf || memberInVoice(m) || m.status !== "offline";
  const onlineMembers = [...group.members].sort(byName).filter((m) => !m.presence && memberOnline(m));
  const offlineMembers = [...group.members].sort(byName).filter((m) => !m.presence && !memberOnline(m));
  // Agrupamento por cargo com hoist (1.0.9, estilo Discord): cargo mais
  // alto = primeiro cargo do membro na ordem de group.roles (position
  // menor = mais alto, já ordenado pelo servidor). Cargos com hoist
  // ganham seção própria; sem hoist, o membro cai na seção geral. Sem
  // cargos no estado (compat), agrupa pela primeira tag, como antes.
  type MemberSection = { key: string; title: string; colorHex: string | null; members: (typeof group.members)[number][] };
  const groupMembersByRole = (list: (typeof group.members)[number][]): MemberSection[] => {
    type Section = MemberSection;
    const roles = group.roles ?? [];
    const useRoles = roles.length > 0;
    const sections: Section[] = [];
    const byKey = new Map<string, Section>();
    const push = (key: string, title: string, colorHex: string | null, m: (typeof group.members)[number]) => {
      let sec = byKey.get(key);
      if (!sec) {
        sec = { key, title, colorHex, members: [] };
        byKey.set(key, sec);
        sections.push(sec);
      }
      sec.members.push(m);
    };
    let generalHasRole = false;
    for (const m of list) {
      if (useRoles) {
        // Cargo da seção: o cargo com hoist MAIS ALTO do membro (menor
        // position, pois `roles` já vem ordenado). O VIP universal
        // (position 1, sem hoist) não pode vencer o find — senão todo
        // mundo com cargo personalizado cai em "Geral" e a seção do
        // cargo nunca aparece (o VIP é de todo mundo e fica acima dos
        // cargos criados depois). A cor do nome já ignorava o VIP
        // (highestRoleColor/highestRoleColor); o agrupamento
        // precisa da mesma regra.
        const role = roles.find((r) => r.hoist && m.roleIds.includes(r.id)) ?? null;
        if (role) {
          push(`role:${role.id}`, role.name, role.color, m);
        } else {
          if (roles.some((r) => m.roleIds.includes(r.id))) generalHasRole = true;
          push("general", "Geral", null, m);
        }
      } else {
        push("general", "Sem cargo", null, m);
      }
    }
    // Seções de cargo na ordem dos cargos/tags; a seção geral por último.
    const orderSource = roles;
    const order = new Map<string, number>(orderSource.map((t, i) => [`role:${t.id}`, i] as [string, number]));
    sections.sort((a, b) => (a.key === "general" ? 1 : b.key === "general" ? -1 : (order.get(a.key) ?? 0) - (order.get(b.key) ?? 0)));
    // O título da seção geral depende do conteúdo (só "Sem cargo" quando
    // ninguém nela tem cargo).
    const general = sections.find((s) => s.key === "general");
    if (general) general.title = generalHasRole ? "Geral" : "Sem cargo";
    return sections;
  };
  const onlineGroups = groupMembersByRole(onlineMembers);
  const onlineRoleSections = onlineGroups.filter((s) => s.key !== "general");
  // "Disponível": online sem cargo com hoist (a seção geral do
  // agrupamento). Quem tem presença está na seção Atividade, não aqui.
  const availableMembers = onlineGroups.find((s) => s.key === "general")?.members ?? [];
  const offlineGroups = groupMembersByRole(offlineMembers);
  const offlineShown = offlineOpen ?? (activityMembers.length + onlineMembers.length === 0);
  // Cartão de atividade (1.0.16 — Pacote 5, igual ao Discord): fundo de
  // cartão escuro arredondado, avatar + nome + atividade (Rich Presence
  // real). A arte como miniatura à direita só aparece quando há dado —
  // a Rich Presence v1 não tem arte, então não há miniatura (nunca
  // inventar imagem).
  const renderActivityCard = (m: (typeof group.members)[number]) => {
    const mDisplay = displayNameOf(m);
    // Botão aninhado não vale: o Responder fica fora do botão do cartão,
    // como irmão dentro do mesmo wrapper.
    return (
      <div key={m.id} className="mb-1">
        <button
          type="button"
          onClick={() => {
            clearHoverCard();
            setProfileMember(m);
          }}
          title={`Ver perfil de ${mDisplay}`}
          className="w-full text-left rounded-xl bg-black/30 border border-[var(--border)] p-2.5 hover:bg-black/40 transition"
        >
          <div className="flex items-center gap-2">
            <span className="relative shrink-0">
              <AvatarBadge avatarUrl={m.avatarUrl} userId={m.userId} round status={m.status} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-bold truncate" style={m.highestRoleColor ? { color: nameInk(m.highestRoleColor) } : undefined}>
                {mDisplay}
              </span>
              {/* Presença rica (1.0.16 — Pacote 10, P1-19): jogo e música em
                  campo livre, que o usuário escolhe compartilhar. O `name`
                  legado (atividade de app/bot) continua como "Jogando X". */}
              {m.presence && (
                <>
                  <span className="block text-[11px] text-[var(--accent-soft)]/90 truncate" title={m.presence.game ? `Jogando ${m.presence.game}` : m.presence.music ? `Ouvindo ${m.presence.music}` : `Jogando ${m.presence.name}`}>
                    {m.presence.game
                      ? `🎮 Jogando ${m.presence.game}`
                      : m.presence.music
                        ? `🎵 Ouvindo ${m.presence.music}`
                        : `🎮 Jogando ${m.presence.name}`}
                  </span>
                  {!m.presence.game && !m.presence.music && m.presence.details && <span className="block text-[11px] text-[var(--dim)] truncate">{m.presence.details}</span>}
                  {!m.presence.game && !m.presence.music && m.presence.state && <span className="block text-[11px] text-[var(--dim)] truncate">{m.presence.state}</span>}
                </>
              )}
            </span>
          </div>
        </button>
        {/* Responder à atividade (1.0.16 — Pacote 10, P1-19): abre a
            DM com o membro, como no Discord. */}
        {m.presence && (m.presence.game || m.presence.music) && !m.isSelf && (
          <button type="button" onClick={() => openPv(m)} className="text-[11px] text-[var(--link)] hover:underline px-2.5 pt-0.5" title={`Responder a ${baseMemberName(m.name)} na DM`}>
            💬 Responder
          </button>
        )}
      </div>
    );
  };
  // Linha de membro enxuta: peão + nome + tags pequenas; ações (editar,
  // tags, PV) aparecem no hover/foco, não o tempo todo.
  const renderMemberRow = (m: (typeof group.members)[number], inVoice: boolean) => {
    const mDisplay = displayNameOf(m);
    const online = memberOnline(m) || Boolean(m.presence);
    // Banner equipado do usuário: o próprio usa profile.bannerUrl (URL
    // direta ou "banner:<id>"); os outros trazem bannerUrl no loadState
    // (1.0.9, users.banner_url da conta dona da linha).
    // Go Live — o membro está transmitindo no contexto de voz atual?
    // Casa por userId ou por nome de exibição (mesmo padrão do
    // memberInVoice); o contador vem da meta (SFU) ou do meu contador.
    const sharingParticipant = roomParticipants.find(
      (p) => p.sharing && ((m.userId && p.userId === m.userId) || p.displayName === m.name),
    );
    const sharingViewers = sharingParticipant
      ? sharingParticipant.peerId === voice.peerId
        ? voice.shareViewers
        : (voice.remoteStreamMeta[sharingParticipant.peerId]?.viewers ?? 0)
      : 0;
    // Layout da tela de voz (1.0.20, imagem de referência): a fonte da
    // transmissão do membro — "Janela do aplicativo" ou "Tela inteira"
    // (minha fonte é local; a dos outros vem da meta do SFU). Sem
    // presença (jogo), a linha "transmitindo" mostra a fonte; com
    // presença, o jogo já aparece na linha de presença abaixo.
    const sharingSourceKind = sharingParticipant
      ? sharingParticipant.peerId === voice.peerId
        ? voice.shareSourceKind
        : (voice.remoteStreamMeta[sharingParticipant.peerId]?.sourceKind ?? null)
      : null;
    return (
      <div
        key={m.id}
        className="group relative px-2 min-h-[42px] py-1 flex flex-col justify-center rounded hover:bg-[var(--hover)] overflow-hidden"
        onMouseEnter={(e) => scheduleHoverCard(m, e.currentTarget)}
        onMouseLeave={() => scheduleHoverClose()}
        onContextMenu={(e) => {
          e.preventDefault();
          openUserMenu(m, e.clientX, e.clientY, group.id);
        }}
      >
        {/* 1.0.17 (2ª tentativa, vídeo de referência do Allef): o banner
            equipado É o fundo da linha inteira — sempre visível (não só
            no hover), atrás do nome E do status, como o nameplate do
            Discord. O nome fica direto sobre a arte, sem barra de
            nameplate atrás dele (bannerUrl: null no MemberName abaixo).
            Sem banner equipado, nada é renderizado e a linha é normal.
            O GIF fica parado por padrão e só anima no hover (PausedGif).
            Membro offline: o fundo apaga junto com o resto da linha. */}
        {m.bannerUrl && (
          <ProfileBanner bannerId={m.bannerUrl} className="absolute inset-0 w-full h-full object-cover opacity-45 pointer-events-none" />
        )}
        <div className="relative flex items-center gap-3">
        {/* Avatar redondo (1.0.15, igual ao Discord) com a bolinha de
            status sobreposta no canto inferior direito. Validado no
            Discord ao vivo: offline NÃO tem ponto; online/na voz tem
            ponto verde. Membro offline fica com o nome apagado e o
            avatar dessaturado. */}
        <span className={`relative shrink-0 ${!online ? "grayscale" : ""}`}>
          <AvatarBadge avatarUrl={m.avatarUrl} userId={m.userId} round status={m.status} />
        </span>
        <div className={`min-w-0 flex-1 ${!online ? "opacity-40" : ""}`}>
          {/* flex-wrap: com Admin + VIP + AO VIVO + 👁 + microfone, o
              nome (flex-1, basis 0) era espremido até sumir — no PNG de
              prova a linha da Ana mostrava só os selos, sem "Ana Live".
              Agora os selos que não cabem descem para a linha de baixo
              e o nome nunca some. */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <button type="button" onClick={() => {
              // Go Live — duplo clique em quem transmite ASSISTE à
              // transmissão; clique simples abre o perfil (atraso de
              // 220 ms para o duplo não abrir o perfil).
              if (sharingParticipant) {
                if (memberClickTimerRef.current) {
                  window.clearTimeout(memberClickTimerRef.current);
                  memberClickTimerRef.current = null;
                  watchMemberScreen(sharingParticipant.peerId);
                  return;
                }
                memberClickTimerRef.current = window.setTimeout(() => {
                  memberClickTimerRef.current = null;
                  clearHoverCard();
                  setProfileMember(m);
                }, 220);
                return;
              }
              clearHoverCard();
              setProfileMember(m);
            }} title={sharingParticipant ? `Ver perfil de ${mDisplay} (duplo clique assiste à transmissão)` : `Ver perfil de ${mDisplay}`} className="min-w-[80px] flex-1 overflow-hidden hover:underline underline-offset-2 text-left">
              {/* Nome com tema (1.0.9): glow/cor/gradiente do nick, senão
                  classe do power equipado, senão cor do cargo mais alto. */}
              <MemberName
                user={{
                  name: mDisplay,
                  highestRoleColor: m.highestRoleColor,
                  nameStyle: m.nameStyle,
                  tagColor: highestRoleColor(m, group.roles),
                  // 1.0.17 (2ª tentativa): null de propósito — na lista de
                  // membros o banner é o fundo da linha (acima), não uma
                  // barra atrás do nome. NameplateFrame sem banner renderiza
                  // só o nome, sem wrapper.
                }}
                className="block text-[15px] font-medium leading-5 truncate"
              />
            </button>
            {/* Tag do servidor (1.0.16 — Pacote 7): ao lado do nome, como
                no Discord. Grátis no FinFo — sem boosts. */}
            {group.tag && (
              <span
                className="text-[9px] px-1.5 py-px rounded-full border shrink-0 font-bold"
                style={{ color: nameInk(group.tag.color), borderColor: group.tag.color }}
                title={`Tag do servidor ${group.name}`}
              >
                {group.tag.badge} {group.tag.name}
              </span>
            )}
            {/* Selos inline (1.0.15, igual ao Discord): Admin/VIP ao lado
                do nome, não numa linha separada embaixo. */}
            {m.roleIds.length > 0 && (
              <span className="flex gap-1 shrink-0 overflow-hidden">
                {group.roles.filter((r) => m.roleIds.includes(r.id)).map((r) => (
                  <span key={r.id} className="text-[9px] px-1 py-px rounded border shrink-0" style={{ color: nameInk(r.color), borderColor: `${r.color}55`, backgroundColor: `${r.color}1a` }}>
                    {r.name}
                  </span>
                ))}
              </span>
            )}
            {/* Castigo (1.0.16 — P0-4): selo visível só para mods (admin
                ou quem tem kick/ban/timeout/manageRoles) — o membro
                comum não vê o ⏱️ dos outros. */}
            {m.timeoutUntil && m.timeoutUntil > Date.now() &&
              (isAdminOf(group) || ["kick", "ban", "timeout", "manageRoles"].some((p) => myServerPerms(group).has(p))) && (
              <span
                className="shrink-0 text-[11px]"
                title={`Em castigo até ${new Date(m.timeoutUntil).toLocaleString("pt-BR")}`}
              >
                ⏱️
              </span>
            )}
            {/* Layout da tela de voz (1.0.20, imagem de referência):
                selo AO VIVO vermelho + 👁 no membro que transmite, como
                no Discord. */}
            {sharingParticipant && (
              <span className="shrink-0 flex items-center gap-1">
                <span className="px-1 py-px rounded bg-[var(--danger)] text-white text-[9px] font-bold leading-none" title={sharingViewers > 0 ? `${sharingViewers} espectador${sharingViewers === 1 ? "" : "es"} assistindo (limite: 50) — duplo clique para assistir` : "Transmitindo agora — duplo clique para assistir"}>
                  AO VIVO
                </span>
                {sharingViewers > 0 && (
                  <span className="text-[10px] text-[var(--dim)]" title={`${sharingViewers} espectador${sharingViewers === 1 ? "" : "es"} assistindo (limite: 50)`}>
                    <span className="inline-flex items-center gap-0.5"><IconEye className="w-3 h-3" />{sharingViewers}</span>
                  </span>
                )}
              </span>
            )}
            {inVoice && (
              <span className="shrink-0 inline-flex items-center justify-center text-[var(--ok)]" title="Na voz">
                <IconSpeaker className="w-3.5 h-3.5" />
              </span>
            )}
          </div>
          {/* Layout da tela de voz (1.0.20, imagem de referência): quem
              transmite mostra "transmitindo" + fonte no lugar do
              "Na voz — {sala}"; quem só está na voz mantém o texto. */}
          {inVoice && sharingParticipant && (
            <p className="text-[11px] text-[var(--danger-soft)] font-semibold truncate" title="Transmitindo agora">
              Transmitindo{!m.presence && sharingSourceKind ? `: ${liveSourceLabel(sharingSourceKind).toLowerCase()}` : ""}
            </p>
          )}
          {inVoice && !sharingParticipant && (
            <p className="text-xs text-[var(--dim)] truncate" title={voiceContextRoomId?.startsWith("call-") ? "Em chamada privada" : `Na voz em ${stageRoomName}`}>
              {voiceContextRoomId?.startsWith("call-") ? "Em chamada privada" : `Em ${stageRoomName}`}
            </p>
          )}
          {!inVoice && !m.statusText && (m.status === "idle" || m.status === "dnd") && (
            <p className="text-xs text-[var(--dim)] truncate">{m.status === "idle" ? "Ausente" : "Não perturbe"}</p>
          )}
          {m.statusText && <p className="text-xs text-[var(--dim)] truncate" title={m.statusText}><StyledStatus raw={m.statusText} /></p>}
          {/* Presença rica (1.0.16 — Pacote 10, P1-19): jogo e música em
              campo livre, que o usuário escolhe compartilhar. O `name`
              legado (atividade de app/bot) continua como "Jogando X". */}
          {m.presence && (
            <p className="text-xs text-[var(--dim)] truncate" title={m.presence.game ? `Jogando ${m.presence.game}` : m.presence.music ? `Ouvindo ${m.presence.music}` : `Jogando ${m.presence.name}`}>
              {m.presence.game
                ? `🎮 Jogando ${m.presence.game}`
                : m.presence.music
                  ? `🎵 Ouvindo ${m.presence.music}`
                  : `🎮 Jogando ${m.presence.name}`}
              {!m.presence.game && !m.presence.music && m.presence.details ? ` — ${m.presence.details}` : ""}
              {!m.presence.game && !m.presence.music && m.presence.state ? ` (${m.presence.state})` : ""}
            </p>
          )}
          {/* Responder à atividade (1.0.16 — Pacote 10, P1-19): abre a
              DM com o membro, como no Discord. */}
          {m.presence && (m.presence.game || m.presence.music) && !m.isSelf && (
            <button type="button" onClick={() => openPv(m)} className="text-[11px] text-[var(--link)] hover:underline" title={`Responder a ${baseMemberName(m.name)} na DM`}>
              💬 Responder
            </button>
          )}
        </div>
        {/* Ações no hover (1.0.16, correção do print): ABSOLUTAS, fora
            do fluxo — antes ocupavam ~70 px da linha mesmo invisíveis
            (opacity-0) e, somadas aos selos Admin+VIP, espremiam o
            botão do nome até ~25 px: o nameplate colapsava numa tirinha
            de banner e o nome sumia. Agora o nome tem a linha inteira
            (menos avatar e selos) e os botões flutuam por cima no hover,
            como no Discord. */}
        <div className="absolute right-1 top-1/2 -translate-y-1/2 z-20 flex items-center gap-0.5 shrink-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
          {m.isSelf && (
            <button type="button" onClick={() => openSettings("account")} title="Alterar nome de exibição" aria-label="Alterar seu nome de exibição" className="w-7 h-7 min-h-0 rounded flex items-center justify-center bg-[var(--surface-3)] text-[var(--dim)] hover:text-white disabled:opacity-50">
              <IconPencil className="w-4 h-4" />
            </button>
          )}
          {!m.isSelf && (
            <>
              {friendStateFor(m.userId) === "none" && (
                <button
                  type="button"
                  onClick={() => {
                    if (m.userId) sendFriendRequestByIdMut.mutate(m.userId);
                  }}
                  disabled={sendFriendRequestByIdMut.isPending}
                  title={`Adicionar ${baseMemberName(m.name)} como amigo`}
                  aria-label={`Adicionar ${baseMemberName(m.name)} como amigo`}
                  className="w-7 h-7 min-h-0 rounded flex items-center justify-center bg-[var(--surface-3)] text-[var(--dim)] hover:text-white disabled:opacity-50"
                >
                  <IconUserPlus className="w-4 h-4" />
                </button>
              )}
              <button type="button" onClick={() => openPv(m)} title="Chat Privado (PV)" aria-label={`Chat privado com ${baseMemberName(m.name)}`} className="w-7 h-7 min-h-0 rounded flex items-center justify-center bg-[var(--surface-3)] text-[var(--dim)] hover:text-white disabled:opacity-50">
                <IconChat className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
        </div>
      </div>
    );
  };
  // Nome e foto de uma conversa: apelido de amigo quando existe, senão o
  // nome da conta; sem foto, o avatar padrão da pessoa.
  const dmThreadInfo = (t: (typeof dmThreads)[number]) => {
    const member = groups.flatMap((g) => g.members).find((m) => m.id === t.peerId || m.userId === t.peerId) ?? null;
    const friend = friendsQuery.data?.friends.find((f) => f.userId === t.peerId || (member?.userId && f.userId === member.userId)) ?? null;
    return {
      name: member ? displayNameOf(member) : (friend?.displayName ?? t.peerName),
      src: resolveAvatarUrl(member?.avatarUrl ?? friend?.avatarUrl ?? null) ?? defaultAvatarUrlForUser(member?.userId ?? t.peerId) ?? "",
      status: friend ? (friend.online ? (friend.status ?? "online") : "offline") : (member?.status ?? "offline"),
      nameStyle: member?.nameStyle ?? friend?.nameStyle ?? null,
    };
  };
  const pvAvatar = (mine: boolean) =>
    (mine
      ? (resolveAvatarUrl(profile.avatarUrl) ?? defaultAvatarUrlForUser(account.id))
      : (resolveAvatarUrl(pvTarget?.avatarUrl ?? null) ?? defaultAvatarUrlForUser(pvTarget?.userId ?? pvTarget?.id ?? "0"))) ?? "";
  const shownDmThreads = dmThreads.filter((t) => !hiddenDmThreads.includes(t.peerId));
  const unreadDms = dmThreads.filter((t) => t.lastId > (pvSeen[t.peerId] ?? 0) && pvTarget?.id !== t.peerId && pvTarget?.userId !== t.peerId);
  const renderDmThread = (t: (typeof dmThreads)[number]) => {
    const unread = unreadDms.includes(t);
    const info = dmThreadInfo(t);
    const open = Boolean(pvTarget) && (pvTarget?.id === t.peerId || pvTarget?.userId === t.peerId);
    return (
      <div key={t.peerId} className="group/dm relative">
      <button
        type="button"
        onClick={() => {
          setView("arena");
          openPv(memberForPeer(t.peerId, t.peerName));
        }}
        title={`${info.name}, ${formatMessageTime(t.lastAt, "")}`}
        className={`w-full h-11 min-h-0 px-2 rounded flex items-center gap-3 text-left ${open ? "bg-[var(--selected)] text-white" : unread ? "text-white hover:bg-[var(--hover)]" : "text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--text)]"}`}
      >
        <span className="relative shrink-0">
          <img src={info.src} alt="" className="w-8 h-8 rounded-full object-cover" />
          {info.status !== "offline" && <StatusDot status={info.status} className="absolute -right-0.5 -bottom-0.5" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-medium leading-5 truncate" style={nameStyleCss(parseNameStyle(info.nameStyle))}>{info.name}</span>
          <span className="block text-xs leading-4 truncate opacity-80">{t.lastText}</span>
        </span>
        {unread && <span className="w-2 h-2 rounded-full bg-[var(--heading)] shrink-0 group-hover/dm:invisible" title="Mensagem nova" />}
      </button>
      <button
        type="button"
        aria-label={`Fechar conversa com ${info.name}`}
        title="Fechar conversa"
        onClick={() => {
          setHiddenDmThreads((cur) => {
            const next = [...new Set([...cur, t.peerId])];
            try { localStorage.setItem("finfo_hidden_dms", JSON.stringify(next)); } catch { /* ignore */ }
            return next;
          });
          if (open) setPvTarget(null);
        }}
        className="absolute right-1 top-1/2 -translate-y-1/2 w-6 h-6 min-h-0 flex items-center justify-center text-[var(--muted)] hover:text-white opacity-0 group-hover/dm:opacity-100 focus-visible:opacity-100"
      >
        <IconClose className="w-4 h-4" />
      </button>
      </div>
    );
  };

  // Item do trilho de servidores: quadrado que arredonda menos quando
  // selecionado, com a marca branca na esquerda (aberto, mouse em cima ou
  // não lido), como no Discord.
  const railItem = (o: { key?: string; active?: boolean; unread?: boolean; badge?: number; children: ReactNode }) => (
    <div key={o.key} className="group/rail relative w-full flex justify-center">
      <span
        aria-hidden="true"
        className={`absolute left-0 top-1/2 -translate-y-1/2 w-1 rounded-r-full bg-[var(--heading)] transition-[height,opacity] duration-150 ${
          o.active ? "h-10" : o.unread ? "h-2 group-hover/rail:h-5" : "h-0 opacity-0 group-hover/rail:h-5 group-hover/rail:opacity-100"
        }`}
      />
      {o.children}
      {(o.badge ?? 0) > 0 && (
        <span className="absolute right-2 -bottom-0.5 min-w-4 h-4 px-1 rounded-full bg-[var(--danger)] text-white text-[11px] font-bold leading-4 text-center ring-4 ring-[var(--rail)] pointer-events-none">{o.badge}</span>
      )}
    </div>
  );
  const railBtn = (active: boolean, tone: "accent" | "ok" = "accent") =>
    `w-12 h-12 flex items-center justify-center overflow-hidden transition-[border-radius,background-color,color] duration-150 ${
      active
        ? "rounded-2xl bg-[var(--accent)] text-white"
        : `rounded-3xl bg-[var(--surface)] hover:rounded-2xl hover:text-white ${tone === "ok" ? "text-[var(--ok)] hover:bg-[var(--ok)]" : "text-[var(--text)] hover:bg-[var(--accent)]"}`
    }`;

  // Botão de grupo no trilho: não lido, silenciado e botão direito para o
  // menu do servidor.
  const renderRailGroupButton = (g: Group) => {
    const unread = groupHasUnread(g);
    const active = navMode === "group" && g.id === group.id;
    const calling = g.rooms.some((r) => r.id === voice.voiceRoomId);
    return railItem({
      key: g.id,
      active,
      unread,
      children: (
        <span className="relative">
          <button
            type="button"
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData("text/plain", g.id);
              e.dataTransfer.effectAllowed = "move";
              setDragGroupId(g.id);
            }}
            onDragEnd={() => setDragGroupId(null)}
            onClick={() => {
              setNavMode("group");
              if (g.id !== group.id) selectGroup(g);
              setView("arena");
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              setGroupMenu({ x: e.clientX, y: e.clientY, group: g });
            }}
            title={g.name}
            aria-label={`Abrir grupo ${g.name}${unread ? " (não lido)" : ""}`}
            aria-current={active ? "true" : undefined}
            className={`${railBtn(active)} text-xl font-semibold`}
          >
            <GroupIcon icon={g.icon} imgClassName="w-12 h-12 object-cover" />
          </button>
          {calling && (
            <span className="absolute -right-1 -top-1 w-5 h-5 rounded-full bg-[var(--ok)] text-white flex items-center justify-center ring-4 ring-[var(--rail)] pointer-events-none" title="Você está na voz aqui">
              <IconSpeaker className="w-3 h-3" />
            </span>
          )}
          {isGroupMuted(g) && !calling && (
            <span className="absolute -right-1 -bottom-1 w-5 h-5 rounded-full bg-[var(--rail)] text-[var(--muted)] flex items-center justify-center pointer-events-none" title="Servidor silenciado">
              <IconBellOff className="w-3.5 h-3.5" />
            </span>
          )}
        </span>
      ),
    });
  };

  // ---------------------------------------------------------------------
  // Lista de canais. Canal de voz tem lista própria; as salas de texto só
  // aparecem também como voz quando o servidor não tem nenhum canal de voz
  // dedicado (grupos antigos) ou quando alguém está conectado nelas.
  // ---------------------------------------------------------------------
  const upcomingEvents = (group.events ?? []).filter((e) => e.startsAt >= Date.now() - 60_000);
  const isVoiceRoom = (r: Group["rooms"][number]) => r.type === "voice" || r.type === "stage";
  const hasVoiceRooms = group.rooms.some(isVoiceRoom);
  const roomVisible = (r: Group["rooms"][number]) =>
    (!preview || preview.groupId !== group.id || preview.visibleRoomIds.has(r.id)) &&
    !((group.mySettings?.hideMutedChannels ?? false) && r.muted) &&
    (roomSearch.trim() === "" || r.name.toLowerCase().includes(roomSearch.trim().toLowerCase()));
  const visibleRooms = group.rooms.filter(roomVisible);
  const categoryIds = new Set((group.categories ?? []).map((c) => c.id));
  const uncategorized = (r: Group["rooms"][number]) => !r.categoryId || !categoryIds.has(r.categoryId);
  const looseText = visibleRooms.filter((r) => !isVoiceRoom(r) && uncategorized(r));
  const looseVoice = visibleRooms.filter((r) => (isVoiceRoom(r) ? uncategorized(r) : !hasVoiceRooms || r.voice.length > 0 || voice.voiceRoomId === r.id));
  const canCreateRoom = (isAdminOf(group) || myServerPerms(group).has("manageChannels")) && (!preview || preview.groupId !== group.id);

  const channelRow = "group/ch w-full min-h-0 h-8 px-2 rounded flex items-center gap-1.5 text-left text-[15px] font-medium transition-colors";
  const channelIcon = "w-5 h-5 text-[var(--muted)]";

  const openRoomMenu = (e: ReactMouseEvent, r: Group["rooms"][number]) => {
    e.preventDefault();
    // Na visualização "ver como cargo" não há gestão de sala.
    if (preview) return;
    setRoomMenu({ x: e.clientX, y: e.clientY, room: r, group });
  };

  const renderChannelHeader = (o: { label: string; voice?: boolean; open: boolean; onToggle: () => void; onMenu?: (e: ReactMouseEvent) => void }) => (
    <div className="group/cat flex items-center h-7 mt-4 first:mt-1 pr-1" onContextMenu={o.onMenu}>
      <button type="button" onClick={o.onToggle} aria-expanded={o.open} className="min-h-0 h-full flex-1 min-w-0 px-0.5 flex items-center gap-0.5 text-left text-xs font-semibold text-[var(--muted)] hover:text-[var(--text)]">
        {o.open ? <IconChevronDown className="w-3 h-3" /> : <IconChevronRight className="w-3 h-3" />}
        <span className="truncate">{o.label}</span>
      </button>
      {canCreateRoom && (
        <button type="button" onClick={() => { setNewRoomType(o.voice ? "voice" : "text"); setEditingRoomId(null); setModal("room"); }} title="Criar canal" aria-label={`Criar canal em ${o.label}`} className="min-h-0 w-6 h-6 flex items-center justify-center text-[var(--muted)] hover:text-[var(--text)]">
          <IconPlus className="w-4 h-4" />
        </button>
      )}
    </div>
  );

  const renderTextRoomButton = (r: Group["rooms"][number]) => {
    const isCurrent = view === "arena" && r.id === room.id;
    const unread = Boolean(r.unread && !r.muted) && !isCurrent;
    return (
      <div key={r.id} className="relative">
        {unread && <span className="absolute -left-2 top-1/2 -translate-y-1/2 w-1 h-2 rounded-r-full bg-[var(--heading)]" title="Mensagens não lidas" />}
        <button
          type="button"
          onClick={() => {
            setActiveRoomId(r.id);
            setView("arena");
            if (r.unread) markRoomReadMut.mutate({ roomId: r.id });
          }}
          onContextMenu={(e) => openRoomMenu(e, r)}
          aria-current={isCurrent ? "true" : undefined}
          className={`${channelRow} ${isCurrent ? "bg-[var(--selected)] text-white" : unread ? "text-[var(--heading)] hover:bg-[var(--hover)]" : r.muted ? "text-[var(--border-strong)] hover:bg-[var(--hover)]" : "text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--text)]"}`}
        >
          {r.isPrivate ? <span title="Canal privado"><IconLock className={channelIcon} /></span> : <IconHash className={channelIcon} />}
          <span className="truncate flex-1">{r.name}</span>
          {r.muted && <span title="Canal silenciado"><IconBellOff className="w-3.5 h-3.5" /></span>}
        </button>
      </div>
    );
  };

  const renderVoiceRoomButton = (r: Group["rooms"][number]) => {
    const rAllowed = r.myPermissions.includes("connect");
    const isCurrentVoice = voice.voiceRoomId === r.id;
    const occupants: Participant[] = isCurrentVoice || (!voice.voiceRoomId && voiceContextRoomId === r.id) ? roomParticipants : r.voice;
    const isOpen = view === "voice" && voiceViewRoomId === r.id;
    // Cronômetro da chamada: só com o início real vindo do servidor.
    const callStartedAt = isCurrentVoice ? voice.voiceStartedAt : (r.voiceStartedAt ?? null);
    return (
      <div key={r.id}>
        <div className="group/vc relative">
          <button
            type="button"
            disabled={!rAllowed}
            onClick={() => {
              // Palco tem o painel de oradores no chat da sala.
              if (r.type === "stage" && !isCurrentVoice) {
                setSelectedVoiceRoomId(r.id);
                setActiveRoomId(r.id);
                setView("arena");
                return;
              }
              // Um clique entra na voz e abre a tela da chamada. Quem já
              // está no canal só abre a tela.
              openVoiceView(r.id);
              if (!isCurrentVoice) joinVoiceRoom(r.id);
            }}
            onContextMenu={(e) => openRoomMenu(e, r)}
            title={rAllowed ? (isCurrentVoice ? "Você está neste canal" : "Clique para entrar") : "Sem permissão para conectar neste canal"}
            aria-label={`Canal de voz ${r.name}${occupants.length > 0 ? `, ${occupants.length} na voz` : ""}`}
            className={`${channelRow} disabled:opacity-50 ${isOpen ? "bg-[var(--selected)] text-white" : isCurrentVoice ? "text-white hover:bg-[var(--hover)]" : "text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--text)]"}`}
          >
            {r.isPrivate && occupants.length === 0 ? <IconLock className={channelIcon} /> : r.type === "stage" ? <IconStage className={occupants.length > 0 ? "w-5 h-5 text-[var(--ok)]" : channelIcon} /> : <IconSpeaker className={occupants.length > 0 ? "w-5 h-5 text-[var(--ok)]" : channelIcon} />}
            <span className="truncate flex-1">{r.name}</span>
            {callStartedAt !== null && occupants.length > 0 && <span className="group-hover/vc:invisible"><VoiceCallTimer startedAt={callStartedAt} /></span>}
          </button>
          {rAllowed && (
            <button
              type="button"
              onClick={() => { setActiveRoomId(r.id); setView("arena"); }}
              title="Abrir o chat do canal"
              aria-label={`Abrir o chat de ${r.name}`}
              className="absolute right-1 top-1 w-6 h-6 min-h-0 flex items-center justify-center text-[var(--muted)] hover:text-white opacity-0 group-hover/vc:opacity-100 focus-visible:opacity-100"
            >
              <IconChat className="w-4 h-4" />
            </button>
          )}
        </div>
        {occupants.length > 0 && (
          <div className="ml-7 pb-1.5" role="list" aria-label={`Na voz em ${r.name}`}>
            {occupants.map((p) => {
              const isMe = isCurrentVoice && p.peerId === voice.peerId;
              const muted = isMe ? voice.muted : p.muted;
              const deafened = isMe ? voice.deafened : Boolean(p.deafened);
              const member = memberForParticipant(p);
              const name = member ? displayNameOf(member) : p.displayName;
              const src = voiceAvatarSrc(isMe ? profile.avatarUrl : (member?.avatarUrl ?? null), member?.userId ?? p.userId ?? p.peerId);
              const conn = isCurrentVoice && !isMe ? voice.peerConnStates[p.peerId] : undefined;
              return (
                <WhileSpeaking key={p.peerId} store={voice.speaking} id={isCurrentVoice && !muted ? p.peerId : null}>{(speakingNow) => (
                <div
                  role="listitem"
                  data-voice-user={name}
                  data-speaking={speakingNow ? "1" : "0"}
                  className={`h-8 px-2 rounded flex items-center gap-2 text-sm hover:bg-[var(--hover)] ${speakingNow ? "text-white" : "text-[var(--muted)] hover:text-[var(--text)]"} [--icon-cut:var(--surface-2)]`}
                  onDoubleClick={isCurrentVoice && p.sharing ? () => watchMemberScreen(p.peerId) : undefined}
                  title={p.sharing ? "Ao vivo: dois cliques para assistir" : conn ? peerConnLabel(conn) : undefined}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    if (member) openUserMenu(member, e.clientX, e.clientY, group.id);
                  }}
                >
                  {src ? (
                    <img src={src} alt="" className={`w-6 h-6 rounded-full object-cover shrink-0 ${speakingNow ? "speaking-ring-sm" : ""}`} />
                  ) : (
                    <span className={`w-6 h-6 rounded-full bg-[var(--surface-3)] flex items-center justify-center text-xs shrink-0 ${speakingNow ? "speaking-ring-sm" : ""}`}>{p.displayName.charAt(0).toUpperCase()}</span>
                  )}
                  <span className="truncate flex-1">{name}</span>
                  {conn && conn.connection !== "connected" && <span className={`w-2 h-2 rounded-full shrink-0 ${peerConnDotClass(conn)}`} />}
                  {p.video && <span title="Câmera ligada"><IconVideo className="w-4 h-4" /></span>}
                  {muted && <span title="Microfone silenciado"><IconMicOff className="w-4 h-4" /></span>}
                  {deafened && <span title="Áudio desativado"><IconHeadphonesOff className="w-4 h-4" /></span>}
                  {p.sharing && <span className="px-1.5 h-4 rounded-full bg-[var(--danger)] text-white text-[10px] font-bold leading-4 shrink-0">AO VIVO</span>}
                </div>
                )}</WhileSpeaking>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const renderChannelList = () => (
    <section className="px-2 pb-4 flex flex-col min-h-0 flex-1 overflow-y-auto custom-scroll" aria-label="Canais do grupo">
      <div className="py-2 border-b border-[var(--border)] space-y-0.5">
        <button type="button" onClick={() => setEventsOpen((v) => !v)} aria-expanded={eventsOpen} className={`${channelRow} text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--text)]`}>
          <IconCalendar className={channelIcon} />
          <span className="flex-1">Eventos</span>
          {upcomingEvents.length > 0 && <span className="min-w-4 h-4 px-1 rounded-full bg-[var(--danger)] text-white text-[11px] font-bold leading-4 text-center">{upcomingEvents.length}</span>}
        </button>
        {eventsOpen && renderEventsSection()}
      </div>
      {(group.rooms.length > 12 || roomSearch !== "") && (
        <div className="relative mt-2 shrink-0">
          <IconSearch className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--muted)]" />
          <input type="text" value={roomSearch} onChange={(e) => setRoomSearch(e.target.value)} placeholder="Buscar canal" aria-label="Buscar canal" className="w-full min-h-0 h-7 bg-[var(--field)] rounded pl-7 pr-2 text-sm placeholder:text-[var(--muted)] outline-none" />
        </div>
      )}
      {(looseText.length > 0 || canCreateRoom) && renderChannelHeader({ label: "Canais de texto", open: roomsOpen, onToggle: () => setRoomsOpen((v) => !v) })}
      {roomsOpen ? <div className="space-y-0.5">{looseText.map(renderTextRoomButton)}</div> : looseText.filter((r) => r.id === room.id).map(renderTextRoomButton)}
      {looseVoice.length > 0 && renderChannelHeader({ label: "Canais de voz", voice: true, open: voiceRoomsOpen, onToggle: () => setVoiceRoomsOpen((v) => !v) })}
      <div className="space-y-0.5">{(voiceRoomsOpen ? looseVoice : looseVoice.filter((r) => r.voice.length > 0 || r.id === voice.voiceRoomId)).map(renderVoiceRoomButton)}</div>
      {(group.categories ?? []).map((c) => {
        const open = categoriesOpen[c.id] ?? true;
        // Canal de voz dedicado fica na categoria dele; categoria vazia
        // também aparece, senão parece que a criação falhou.
        const inside = visibleRooms.filter((r) => r.categoryId === c.id);
        const text = inside.filter((r) => !isVoiceRoom(r));
        const voices = inside.filter(isVoiceRoom);
        return (
          <div key={c.id}>
            {renderChannelHeader({
              label: c.name,
              open,
              onToggle: () => {
                setCategoriesOpen((prev) => ({ ...prev, [c.id]: !open }));
                // Colapso sincronizado: os outros aparelhos veem o mesmo.
                setCategoryCollapsedMut.mutate({ groupId: group.id, categoryId: c.id, collapsed: open });
              },
              onMenu: (e) => {
                e.preventDefault();
                if (canManageChannelsOf(group)) setCategoryMenu({ x: e.clientX, y: e.clientY, groupId: group.id, categoryId: c.id, categoryName: c.name });
              },
            })}
            <div className="space-y-0.5">
              {(open ? text : text.filter((r) => r.unread && !r.muted)).map(renderTextRoomButton)}
              {(open ? voices : voices.filter((r) => r.voice.length > 0 || r.id === voice.voiceRoomId)).map(renderVoiceRoomButton)}
            </div>
          </div>
        );
      })}
    </section>
  );

  const serverMenuItem = "w-full min-h-0 h-8 px-2 rounded-sm flex items-center justify-between gap-2 text-left text-sm font-medium text-[var(--dim)] hover:bg-[var(--accent)] hover:text-white";

  // Painel do rodapé: voz conectada e a barra do usuário.
  const footBtn = (o: { label: string; title?: string; onClick: () => void; icon: ReactNode; red?: boolean }) => (
    <button
      type="button"
      onClick={o.onClick}
      title={o.title ?? o.label}
      aria-label={o.label}
      className={`w-8 h-8 min-h-0 rounded flex items-center justify-center hover:bg-[var(--hover)] ${o.red ? "text-[var(--danger)]" : "text-[var(--dim)] hover:text-[var(--text)]"}`}
    >
      {o.icon}
    </button>
  );
  const renderVoicePanel = () => {
    if (!voice.voiceRoomId) return null;
    const inPrivateCall = !voicePanelRoom;
    const place = voicePanelRoom ? `${voicePanelRoom.roomName} / ${voicePanelRoom.groupName}` : "Chamada privada";
    const quick = "flex-1 h-8 min-h-0 rounded flex items-center justify-center transition-colors";
    const ms = voice.voicePing?.ms ?? null;
    return (
      <div className="bg-[var(--panel)] border-b border-[var(--border)] p-2 space-y-2 [--icon-cut:var(--panel)]" aria-label="Voz conectada">
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => { if (!inPrivateCall && voice.voiceRoomId) openVoiceView(voice.voiceRoomId); }} title={place} className="min-w-0 flex-1 min-h-0 text-left px-1 group/vp">
            <span className="flex items-center gap-1.5 text-sm font-semibold text-[var(--ok)] leading-5 whitespace-nowrap">
              <VoicePingMeter ping={voice.voicePing} />
              Voz conectada
            </span>
            <span className="block text-xs text-[var(--dim)] truncate group-hover/vp:underline">{place}{ms !== null ? `, ${ms} ms` : ""}</span>
          </button>
          {footBtn({
            label: voice.noiseMode === "off" ? "Ligar supressão de ruído" : "Desligar supressão de ruído",
            title: voice.noiseMode === "rnnoise" ? "Supressão de ruído ligada (RNNoise)" : voice.noiseMode === "webrtc" ? "Supressão de ruído ligada (padrão do navegador)" : "Supressão de ruído desligada",
            onClick: voice.toggleNoiseReduction,
            icon: voice.noiseMode === "off" ? <IconNoiseOff /> : <IconNoise />,
          })}
          {footBtn({ label: "Desconectar da voz", title: "Desconectar", onClick: () => void voice.leave(), icon: <IconHangup /> })}
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void voice.toggleVideo()}
            title={voice.videoOn ? "Desligar a câmera" : "Ligar a câmera"}
            aria-label={voice.videoOn ? "Desligar câmera no painel" : "Ligar câmera no painel"}
            aria-pressed={voice.videoOn}
            className={`${quick} ${voice.videoOn ? "bg-[var(--ok)] text-white" : "bg-[var(--surface-3)] hover:bg-[var(--border-strong)] [--icon-cut:var(--surface-3)]"}`}
          >
            {voice.videoOn ? <IconVideo /> : <IconVideoOff />}
          </button>
          <button
            type="button"
            onClick={() => void voice.toggleShare()}
            title={voice.sharing ? "Parar de transmitir" : "Compartilhar sua tela (Ctrl+Shift+S)"}
            aria-label={voice.sharing ? "Encerrar transmissão no painel" : "Transmitir tela no painel"}
            aria-pressed={voice.sharing}
            className={`${quick} ${voice.sharing ? "bg-[var(--ok)] text-white" : "bg-[var(--surface-3)] hover:bg-[var(--border-strong)]"}`}
          >
            {voice.sharing ? <IconScreenStop /> : <IconScreen />}
          </button>
        </div>
      </div>
    );
  };
  const renderUserPanel = () => {
    const src = resolveAvatarUrl(profile.avatarUrl) ?? defaultAvatarUrlForUser(account.id);
    return (
      <div className="h-[52px] bg-[var(--panel)] px-2 flex items-center gap-1 [--icon-cut:var(--panel)]">
        <button type="button" onClick={openOwnProfile} title="Seu perfil e status" aria-label="Ver seu perfil" className="min-w-0 flex-1 h-10 min-h-0 px-0.5 rounded flex items-center gap-2 text-left hover:bg-[var(--hover)]">
          <span className="relative shrink-0">
            {src ? (
              <WhileSpeaking store={voice.speaking} id={voice.voiceRoomId && !voice.muted ? voice.peerId : null}>
                {(on) => <img src={src} alt="" className={`w-8 h-8 rounded-full object-cover ${on ? "speaking-ring-sm" : ""}`} />}
              </WhileSpeaking>
            ) : (
              <span className="w-8 h-8 rounded-full bg-[var(--accent)] text-white flex items-center justify-center text-sm font-semibold">{account.displayName.charAt(0).toUpperCase()}</span>
            )}
            <span className="absolute -right-0.5 -bottom-0.5 [--surface-2:var(--panel)] leading-none"><StatusDot status={profile.status} /></span>
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-[var(--heading)] leading-[18px] truncate" style={nameStyleCss(parseNameStyle(profile.nameStyle))}>{account.displayName}</span>
            <span className="block text-xs text-[var(--dim)] leading-4 truncate" title={profile.statusText ?? undefined}>{voice.voiceRoomId ? "Em voz" : profile.statusText || (profile.status === "idle" ? "Ausente" : profile.status === "dnd" ? "Não perturbe" : profile.status === "invisible" ? "Invisível" : "Online")}</span>
          </span>
        </button>
        {footBtn({ label: voice.muted ? "Ativar microfone no painel" : "Silenciar microfone no painel", title: voice.muted ? "Ativar microfone (Ctrl+M)" : "Silenciar (Ctrl+M)", onClick: voice.toggleMute, icon: voice.muted ? <IconMicOff /> : <IconMic />, red: voice.muted })}
        {footBtn({ label: voice.deafened ? "Voltar a ouvir no painel" : "Ensurdecer no painel", title: voice.deafened ? "Ativar áudio" : "Desativar áudio", onClick: voice.toggleDeafen, icon: voice.deafened ? <IconHeadphonesOff /> : <IconHeadphones />, red: voice.deafened })}
        {footBtn({ label: "Configurações do sistema", title: "Configurações de usuário", onClick: () => openSettings(isDesktopApp() ? "general" : "account"), icon: <IconGear /> })}
      </div>
    );
  };

  // ---------------------------------------------------------------------
  // Tela da chamada: palco (transmissão ampliada), blocos da grade e a barra
  // de controles. Tudo em cima de fundo preto, como no Discord.
  // ---------------------------------------------------------------------
  const watchTile = (peerId: string) => {
    voice.selectRemoteScreen(peerId === voice.peerId ? null : peerId);
    setFocusPeerId(null);
    setVoiceViewMode("focused");
  };
  const screenOut = voice.deafened || screenMuted ? 0 : screenVolume / 100;
  const callBadge = "h-6 px-1.5 rounded flex items-center gap-1 text-xs font-semibold leading-none shrink-0";
  const renderLiveBadges = (peerId: string) => {
    const viewers = streamViewersOf(peerId);
    const quality = streamQualityOf(peerId);
    return (
      <span className="flex items-center gap-1">
        {quality && <span className={`${callBadge} bg-black/60 text-white`}>{quality}</span>}
        {viewers > 0 && (
          <span className={`${callBadge} bg-black/60 text-white tabular-nums`} title={`${viewers} ${viewers === 1 ? "pessoa assistindo" : "pessoas assistindo"} (limite: 50)`}>
            <IconEye className="w-3.5 h-3.5" /> {viewers}
          </span>
        )}
        <span className={`${callBadge} bg-[var(--danger)] text-white`}>AO VIVO</span>
      </span>
    );
  };

  // Bloco de uma transmissão. Só a que está selecionada toca o áudio.
  const renderScreenTile = (s: (typeof screenTiles)[number], size: string) => {
    const main = s.peerId === displayedSharerPeerId;
    const first = s.name.split(" ")[0] || s.name;
    return (
      <button
        key={`screen-${s.peerId}`}
        type="button"
        onClick={() => watchTile(s.peerId)}
        onContextMenu={(e) => {
          if (s.mine || !main) return;
          e.preventDefault();
          setScreenCtxMenu({ x: e.clientX, y: e.clientY });
        }}
        title="Ampliar a transmissão"
        aria-label={s.mine ? "Ampliar a sua transmissão" : `Ampliar a transmissão de ${first}`}
        data-call-tile="screen"
        className={`relative aspect-video rounded-lg overflow-hidden bg-[#1e1f22] text-left ${size}`}
      >
        <StreamVideo
          stream={s.stream}
          muted={s.mine || !main}
          volume={screenOut}
          paused={!s.mine && streamHeldOf(s.peerId)}
          applySink={voice.applyOutputSink}
          className="w-full h-full object-contain"
          label={s.mine ? "Sua transmissão de tela" : `Transmissão de ${first}`}
        />
        <span className="absolute right-2 top-2">{renderLiveBadges(s.peerId)}</span>
        <span className="absolute left-2 bottom-2 max-w-[calc(100%-16px)] h-7 px-2 rounded bg-black/60 text-white text-sm font-medium flex items-center gap-1.5">
          <IconScreen className="w-4 h-4" />
          <span className="truncate">{s.mine ? "Sua tela" : first}</span>
        </span>
        {streamHeldOf(s.peerId) && (
          <span className="absolute inset-x-0 top-0 px-2 py-1.5 bg-black/70 text-xs text-amber-200">
            {s.mine ? "Janela minimizada: quem assiste vê o último quadro" : "Transmissão pausada, a janela foi minimizada"}
          </span>
        )}
      </button>
    );
  };

  // Bloco de uma pessoa: câmera ou avatar, anel verde quando fala, nome
  // embaixo com microfone e fone.
  const renderPersonTile = (pp: Participant, size: string, big = false) => {
    const isMe = pp.peerId === voice.peerId;
    const live = voiceViewLive && Boolean(voice.voiceRoomId);
    const muted = isMe ? voice.muted : pp.muted;
    const deafened = isMe ? voice.deafened : Boolean(pp.deafened);
    const cam = isMe ? (voice.videoOn ? voice.localVideoStream : null) : (voice.remoteCameras.find((c) => c.peerId === pp.peerId)?.stream ?? null);
    const pm = memberForParticipant(pp);
    const pName = isMe ? account.displayName : pm ? displayNameOf(pm) : pp.displayName;
    const src = voiceAvatarSrc(isMe ? profile.avatarUrl : (pm?.avatarUrl ?? null), isMe ? account.id : (pm?.userId ?? pp.userId ?? pp.peerId));
    const conn = isMe || !live ? undefined : voice.peerConnStates[pp.peerId];
    const hiddenScreen = pp.sharing && !isMe && !screenTiles.some((s) => s.peerId === pp.peerId);
    return (
      <WhileSpeaking key={`person-${pp.peerId}`} store={voice.speaking} id={live && !muted ? pp.peerId : null}>{(speakingNow) => (
      <div
        data-call-tile="person"
        data-speaking={speakingNow ? "1" : "0"}
        className={`relative aspect-video rounded-lg overflow-hidden flex items-center justify-center ${size}`}
        style={{ backgroundColor: callTileColor(pm?.userId ?? pp.userId ?? pp.displayName) }}
        onClick={() => {
          setFocusPeerId(pp.peerId);
          setVoiceViewMode(voiceViewMode === "focused" && focusPeerId === pp.peerId ? "grid" : "focused");
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          if (pm) openUserMenu(pm, e.clientX, e.clientY, group.id);
        }}
        title={conn ? peerConnLabel(conn) : undefined}
      >
        {cam ? (
          <StreamVideo stream={cam} muted className={`w-full h-full ${big ? "object-contain bg-black" : "object-cover"} ${isMe ? "-scale-x-100" : ""}`} label={isMe ? "Sua câmera" : `Câmera de ${pName}`} />
        ) : src ? (
          <img src={src} alt="" className={`rounded-full object-cover ${big ? "w-32 h-32" : "w-[22%] min-w-10 max-w-20"} aspect-square`} />
        ) : (
          <span className={`rounded-full bg-black/25 flex items-center justify-center ${big ? "w-32 h-32 text-6xl" : "w-[22%] min-w-10 max-w-20 aspect-square text-3xl"}`}>{pp.displayName.charAt(0).toUpperCase()}</span>
        )}
        {speakingNow && <span className="absolute inset-0 rounded-lg pointer-events-none shadow-[inset_0_0_0_3px_var(--ok),inset_0_0_0_5px_#000]" aria-hidden="true" />}
        {hiddenScreen && (
          <span className="absolute inset-0 bg-black/60 flex flex-col items-center justify-center gap-2 p-2">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                watchScreenAgain();
                watchTile(pp.peerId);
              }}
              aria-label={`Assistir à transmissão de ${pName}`}
              className="px-4 rounded-full bg-white/15 hover:bg-white/25 text-white text-sm font-semibold"
            >
              Assistir transmissão
            </button>
          </span>
        )}
        {hiddenScreen && <span className="absolute right-2 top-2">{renderLiveBadges(pp.peerId)}</span>}
        {conn && conn.connection !== "connected" && (
          <span className="absolute left-2 top-2 h-6 px-2 rounded bg-black/60 text-xs text-amber-200 flex items-center">
            {conn.connection === "failed" ? "Sem conexão, tentando de novo" : "Conectando"}
          </span>
        )}
        <span className="absolute left-2 bottom-2 max-w-[calc(100%-16px)] h-7 px-2 rounded bg-black/60 text-white text-sm font-medium flex items-center gap-1.5 [--icon-cut:#111]">
          {deafened ? (
            <span title="Áudio desativado"><IconHeadphonesOff className="w-4 h-4 text-[var(--danger-soft)]" /></span>
          ) : muted ? (
            <span title="Microfone silenciado"><IconMicOff className="w-4 h-4 text-[var(--danger-soft)]" /></span>
          ) : null}
          <span className="truncate">{pName}</span>
        </span>
      </div>
      )}</WhileSpeaking>
    );
  };

  // Quem só transmite ou só liga a câmera, sem entrar na voz.
  const renderShareOnlyTile = (ss: (typeof gridShareOnly)[number], size: string) => {
    const isMe = ss.peerId === voice.peerId;
    const cam = ss.kind !== "video" ? null : isMe ? voice.localVideoStream : (voice.remoteCameras.find((c) => c.peerId === ss.peerId)?.stream ?? null);
    return (
      <div key={ss.sessionId} data-call-tile="share" className={`relative aspect-video rounded-lg overflow-hidden flex items-center justify-center ${size}`} style={{ backgroundColor: callTileColor(ss.userId) }}>
        {cam ? (
          <StreamVideo stream={cam} muted className="w-full h-full object-cover" label={isMe ? "Sua câmera" : `Câmera de ${ss.displayName}`} />
        ) : (
          <IconScreen className="w-10 h-10 text-white/70" />
        )}
        <span className="absolute left-2 bottom-2 max-w-[calc(100%-16px)] h-7 px-2 rounded bg-black/60 text-white text-sm font-medium flex items-center">
          <span className="truncate">{ss.displayName} (sem voz)</span>
        </span>
      </div>
    );
  };

  const pipBtn = "w-7 h-7 min-h-0 rounded flex items-center justify-center text-white/80 hover:text-white hover:bg-white/20";
  const stageBtn = "w-9 h-9 min-h-0 rounded-md flex items-center justify-center text-white/80 hover:text-white hover:bg-white/15";
  // Palco: a transmissão ampliada. O nome, o volume e os botões ficam por
  // cima do vídeo e somem quando o mouse para.
  const renderStage = () => {
    const show = stageHot || stageMenuOpen || screenHelpOpen;
    const fade = `transition-opacity duration-150 ${show ? "opacity-100" : "opacity-0 focus-within:opacity-100"}`;
    const full = stageFullscreen || theaterMode === "stage";
    return (
      <div
        ref={stageBoxRef}
        onMouseMove={wakeStage}
        onFocus={wakeStage}
        className={`stage-box relative w-full h-full rounded-lg overflow-hidden bg-[#111214] ${!show && full ? "cursor-none" : ""}${theaterMode === "stage" ? " stage-theater" : ""}`}
        data-stage=""
      >
        <div
          className="stage-video-wrap absolute inset-0 flex items-center justify-center"
          onContextMenu={(e) => {
            if (!displayedRemoteScreen) return;
            e.preventDefault();
            setScreenCtxMenu({ x: e.clientX, y: e.clientY });
          }}
        >
          {displayedRemoteScreen ? (
            <video ref={remoteVideoRef} autoPlay playsInline onDoubleClick={() => toggleFullscreen(stageBoxRef.current, "stage")} className="w-full h-full object-contain" aria-label="Transmissão de tela da sala" />
          ) : voice.sharing ? (
            <video ref={localVideoRef} autoPlay playsInline muted onDoubleClick={() => toggleFullscreen(stageBoxRef.current, "stage")} className="w-full h-full object-contain" aria-label="Sua transmissão de tela" />
          ) : (
            <div className="flex flex-col items-center gap-3 p-6 text-center">
              <IconScreen className="w-12 h-12 text-[var(--muted)]" />
              <p className="text-base font-semibold text-white">{voice.spectating ? "Conectando à transmissão" : `${remoteSharer?.displayName ?? "Alguém"} está ao vivo`}</p>
              {voice.spectating && (
                <button type="button" onClick={() => voice.stopWatching()} className={btnGhost}>
                  Parar de assistir
                </button>
              )}
            </div>
          )}
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            {reactions.map((r) => (
              <span key={r.id} className="reaction-float absolute bottom-16 text-3xl" style={{ left: `${r.left}%` }}>
                {r.emoji}
              </span>
            ))}
          </div>
        </div>

        <div className={`absolute inset-x-0 top-0 z-10 p-3 flex items-start justify-between gap-3 bg-gradient-to-b from-black/70 to-transparent ${fade}`}>
          <div className="min-w-0 text-white">
            <p className="text-sm font-semibold truncate">{displayedRemoteScreen ? sharerName(displayedRemoteScreen.peerId) : voice.sharing ? "Sua transmissão" : (remoteSharer?.displayName ?? "Transmissão")}</p>
            {liveLine && <p className="text-xs text-white/70 truncate" title={liveLine}>{liveLine}</p>}
          </div>
          {displayedSharerPeerId && renderLiveBadges(displayedSharerPeerId)}
        </div>

        {/* Avisos do palco: ficam visíveis mesmo com os controles escondidos. */}
        <div className="absolute inset-x-0 top-14 z-10 flex flex-col items-center gap-2 px-4 pointer-events-none [&>*]:pointer-events-auto">
          {screenBlocked && displayedRemoteScreen && (
            <div role="alert" className="rounded-md bg-black/80 px-3 py-2 text-sm text-white flex items-center gap-3">
              O navegador bloqueou o vídeo da transmissão.
              <button type="button" onClick={resumeScreenVideo} className={btnPrimary}>Ativar vídeo</button>
            </div>
          )}
          {voice.sharing && voice.shareHeld && !displayedRemoteScreen && (
            <div role="status" className="rounded-md bg-black/80 px-3 py-2 text-sm text-white flex items-center gap-3 flex-wrap">
              A janela transmitida foi minimizada. Quem assiste vê o último quadro.
              <button type="button" onClick={() => void voice.switchShareSource("apps")} className={btnGhost}>Trocar janela</button>
              <button type="button" onClick={() => void voice.switchShareSource("screens")} className={btnGhost}>Mudar para tela inteira</button>
            </div>
          )}
          {displayedRemoteScreen && streamHeldOf(displayedRemoteScreen.peerId) && (
            <p role="status" className="rounded-md bg-black/80 px-3 py-2 text-sm text-white">Transmissão pausada, esperando a janela voltar.</p>
          )}
          {screenHelpOpen && displayedRemoteScreen && (
            <div className="max-w-lg rounded-md bg-[#111214] px-4 py-3 text-sm text-[var(--dim)] space-y-1.5 shadow-xl">
              <p className="font-semibold text-white">Problemas para assistir?</p>
              <p><b className="text-white">Sem áudio:</b> confira o volume da transmissão aqui embaixo e o fone em Configurações, Voz e Vídeo.</p>
              <p><b className="text-white">Travando:</b> peça a quem transmite para baixar a qualidade na engrenagem do palco. Internet por cabo ajuda.</p>
              <p><b className="text-white">Tela preta:</b> no Windows, quem transmite precisa permitir a gravação de tela em Configurações, Privacidade, Gravação de tela.</p>
            </div>
          )}
        </div>

        <div className={`absolute inset-x-0 bottom-0 z-10 p-2 flex items-center justify-between gap-2 bg-gradient-to-t from-black/70 to-transparent ${fade}`}>
          <div className="flex items-center gap-0.5">
            {(["🔥", "💎", "👏"] as const).map((emoji) => (
              <button key={emoji} type="button" onClick={() => triggerReaction(emoji)} className={`${stageBtn} text-lg`} title={`Reagir com ${emoji}`} aria-label={`Reagir com ${emoji}`}>
                {emoji}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-0.5">
            {displayedRemoteScreen && (
              <span className="flex items-center gap-1 pr-2">
                <button
                  type="button"
                  onClick={() => setScreenMuted((m) => !m)}
                  className={stageBtn}
                  title={screenMuted ? "Ativar o som da transmissão" : "Silenciar a transmissão"}
                  aria-label={screenMuted ? "Ativar o som da transmissão" : "Silenciar a transmissão"}
                >
                  {screenMuted || screenVolume === 0 ? <IconSpeakerOff /> : <IconSpeaker />}
                </button>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={screenMuted ? 0 : screenVolume}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setScreenVolume(v);
                    if (v > 0) setScreenMuted(false);
                  }}
                  aria-label="Volume do áudio da transmissão"
                  title={`Volume da transmissão: ${screenMuted ? "mudo" : `${screenVolume}%`}`}
                  className="w-24 min-h-0 accent-white"
                />
              </span>
            )}
            {displayedRemoteScreen && (
              <button type="button" onClick={() => setScreenHelpOpen((v) => !v)} aria-expanded={screenHelpOpen} className={stageBtn} title="Problemas para assistir?" aria-label="Problemas para assistir?">
                <IconHelp />
              </button>
            )}
            {voice.sharing && (
              <>
                <button type="button" onClick={() => void voice.switchShareSource()} className={stageBtn} title="Trocar a tela ou janela transmitida" aria-label="Trocar a tela ou janela transmitida">
                  <IconSwap />
                </button>
                <button ref={stageGearBtnRef} type="button" onClick={() => { setStageMenuOpen((v) => !v); setScreenHelpOpen(false); }} aria-expanded={stageMenuOpen} className={stageBtn} title="Qualidade da transmissão" aria-label="Opções da transmissão">
                  <IconGear />
                </button>
                {stageMenuOpen && (
                  <ShareGearMenuPortal
                    anchorRef={stageGearBtnRef}
                    quality={voice.shareQualityChoice}
                    onChangeQuality={(q) => void voice.changeShareQuality(q)}
                    onSwitchSource={() => void voice.switchShareSource("apps")}
                    onEnd={() => void voice.toggleShare()}
                    onClose={() => setStageMenuOpen(false)}
                  />
                )}
              </>
            )}
            {!voice.sharing && displayedRemoteScreen && (
              <button type="button" onClick={() => { setVoiceViewMode("grid"); closeScreenForMe(); }} className={stageBtn} title="Parar de assistir (a transmissão continua para os outros)" aria-label="Fechar transmissão só para mim">
                <IconClose />
              </button>
            )}
            {(displayedRemoteScreen || voice.sharing) && (
              <button type="button" onClick={openScreenPopout} className={stageBtn} title="Abrir em outra janela" aria-label="Abrir transmissão em janela separada">
                <IconPopout />
              </button>
            )}
            <button type="button" onClick={() => toggleFullscreen(stageBoxRef.current, "stage")} className={stageBtn} title={full ? "Sair da tela cheia (Esc)" : "Tela cheia"} aria-label={full ? "Sair da tela cheia" : "Tela cheia"}>
              <IconExpand />
            </button>
          </div>
        </div>
      </div>
    );
  };

  // Botão da barra de controles da chamada.
  const callBtn = (o: { label: string; title?: string; onClick: () => void; icon: ReactNode; tone?: "on" | "off" | "danger"; disabled?: boolean; expanded?: boolean }) => (
    <button
      type="button"
      onClick={o.onClick}
      disabled={o.disabled}
      title={o.title ?? o.label}
      aria-label={o.label}
      aria-expanded={o.expanded}
      className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors disabled:opacity-50 ${
        o.tone === "on"
          ? "bg-white text-[#111214] hover:bg-white/90 [--icon-cut:#fff]"
          : o.tone === "off"
            ? "bg-[#4a2327] text-[var(--danger-soft)] hover:bg-[#5b2a2f] [--icon-cut:#4a2327]"
            : "bg-[#2b2d31] text-white hover:bg-[#3a3c42] [--icon-cut:#2b2d31]"
      }`}
    >
      {o.icon}
    </button>
  );

  const renderCallView = () => {
    const vRoom = voiceViewRoom;
    const connecting = voice.joining;
    const inCall = voiceViewLive && Boolean(voice.voiceRoomId);
    const people = voiceGridParticipants;
    const focusPerson = people.find((pp) => pp.peerId === focusPeerId) ?? null;
    const focused = voiceViewMode === "focused" && voiceViewLive && (focusPerson !== null || stageActive);
    const stageShown = focused && !focusPerson;
    const alone = inCall && people.length === 1 && screenTiles.length === 0;
    const gridCount = screenTiles.length + people.length + gridShareOnly.filter((ss) => !screenTiles.some((s) => s.peerId === ss.peerId)).length + (alone ? 1 : 0);
    const shareOnly = gridShareOnly.filter((ss) => !screenTiles.some((s) => s.peerId === ss.peerId));
    const sharersHere = people.filter((pp) => pp.sharing);
    const names = people.map((pp) => {
      const pm = memberForParticipant(pp);
      return (pm ? displayNameOf(pm) : pp.displayName).split(" ")[0] ?? "";
    });
    return (
      <div className="flex-1 min-h-0 flex flex-col bg-black text-white" data-call-view="" data-tema="escuro">
        <header className="h-12 shrink-0 px-4 flex items-center gap-2">
          {vRoom?.type === "stage" ? <IconStage className="w-6 h-6 text-[var(--muted)]" /> : <IconSpeaker className="w-6 h-6 text-[var(--muted)]" />}
          <h2 className="font-semibold text-base truncate min-w-0">{vRoom?.name ?? stageRoomName}</h2>
          <div className="ml-auto flex items-center gap-1">
            {vRoom && group.rooms.some((r) => r.id === vRoom.id) && (
              <button type="button" onClick={() => { setActiveRoomId(vRoom.id); setView("arena"); }} title="Abrir o chat deste canal" aria-label="Abrir o chat deste canal" className={stageBtn}>
                <IconChat />
              </button>
            )}
            <button type="button" onClick={() => setVoiceMembersOpen((v) => !v)} aria-expanded={voiceMembersOpen} title={voiceMembersOpen ? "Esconder membros" : "Mostrar membros"} aria-label={voiceMembersOpen ? "Esconder painel de membros" : "Mostrar painel de membros"} className={`${stageBtn} ${voiceMembersOpen ? "text-white" : ""}`}>
              <IconFriends />
            </button>
          </div>
        </header>

        {!voiceViewAllowed ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-2 p-8 text-center">
            <IconLock className="w-12 h-12 text-[var(--muted)]" />
            <h3 className="text-xl font-semibold">Canal restrito</h3>
            <p className="text-sm text-white/60 max-w-md">Você não tem permissão para entrar neste canal.</p>
          </div>
        ) : !voiceViewLive ? (
          <div className="flex-1 min-h-0 overflow-y-auto custom-scroll flex flex-col items-center justify-center gap-6 p-8 text-center" aria-label="Entrar no canal de voz">
            {people.length > 0 && (
              <div className="flex flex-wrap justify-center gap-3 max-w-xl">
                {people.slice(0, 12).map((pp) => {
                  const pm = memberForParticipant(pp);
                  const src = voiceAvatarSrc(pm?.avatarUrl ?? null, pm?.userId ?? pp.userId ?? pp.peerId);
                  return src ? (
                    <img key={pp.peerId} src={src} alt="" className="w-16 h-16 rounded-full object-cover" />
                  ) : (
                    <span key={pp.peerId} className="w-16 h-16 rounded-full bg-[#2b2d31] flex items-center justify-center text-3xl">{pp.displayName.charAt(0).toUpperCase()}</span>
                  );
                })}
              </div>
            )}
            <div className="space-y-1.5">
              <h3 className="text-2xl font-bold">{vRoom?.name ?? stageRoomName}</h3>
              <p className="text-sm text-white/60">
                {people.length === 0 ? "Ninguém na voz agora." : people.length === 1 ? `${names[0]} está na voz.` : people.length <= 3 ? `${names.slice(0, -1).join(", ")} e ${names.at(-1)} estão na voz.` : `${names.slice(0, 2).join(", ")} e mais ${people.length - 2} estão na voz.`}
              </p>
            </div>
            {voice.micError && (
              <p role="alert" className="max-w-md text-sm text-[var(--danger-soft)]">{voice.micError}</p>
            )}
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => joinVoiceRoom(voiceViewRoomId)}
                disabled={connecting}
                className="h-11 px-6 rounded-full bg-[var(--ok)] hover:bg-[#1f924f] text-white text-sm font-semibold disabled:opacity-60"
              >
                {connecting ? "Entrando" : "Entrar na voz"}
              </button>
              {sharersHere.length > 0 && !voice.voiceRoomId && (
                <button
                  type="button"
                  onClick={() => {
                    setClosedScreen(null);
                    setFocusPeerId(null);
                    setVoiceViewMode("focused");
                    void voice.watchScreen(voiceViewRoomId);
                  }}
                  className="h-11 px-6 rounded-full bg-[#2b2d31] hover:bg-[#3a3c42] text-sm font-semibold"
                >
                  Só assistir à transmissão
                </button>
              )}
              {!voice.voiceRoomId && (
                <button type="button" onClick={() => void voice.toggleShare(voiceViewRoomId)} disabled={connecting} title="Transmitir a tela sem entrar na voz" className="h-11 px-6 rounded-full bg-[#2b2d31] hover:bg-[#3a3c42] text-sm font-semibold disabled:opacity-60">
                  Só transmitir a tela
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="flex-1 min-h-0 px-3">
              {focused ? (
                <div className="h-full flex flex-col gap-2">
                  <div className="flex-1 min-h-0 flex items-center justify-center">
                    {stageShown ? renderStage() : focusPerson && renderPersonTile(focusPerson, "h-full max-w-full", true)}
                  </div>
                  <div className="shrink-0 h-[104px] flex gap-2 overflow-x-auto no-scrollbar [&>*:first-child]:ml-auto [&>*:last-child]:mr-auto" aria-label="Outros participantes">
                    {screenTiles.filter((s) => !(stageShown && s.peerId === displayedSharerPeerId)).map((s) => renderScreenTile(s, "h-full shrink-0"))}
                    {people.filter((pp) => pp !== focusPerson).map((pp) => renderPersonTile(pp, "h-full shrink-0"))}
                    {shareOnly.map((ss) => renderShareOnlyTile(ss, "h-full shrink-0"))}
                  </div>
                </div>
              ) : (
                <CallGrid count={gridCount}>
                  {screenTiles.map((s) => renderScreenTile(s, "w-[var(--tile-w)]"))}
                  {people.map((pp) => renderPersonTile(pp, "w-[var(--tile-w)]"))}
                  {shareOnly.map((ss) => renderShareOnlyTile(ss, "w-[var(--tile-w)]"))}
                  {alone && (
                    <div data-call-tile="invite" className="w-[var(--tile-w)] aspect-video rounded-lg bg-[#1e1f22] flex flex-col items-center justify-center gap-3 p-4 text-center">
                      <p className="text-sm text-white/70">Só você por aqui. Chame a galera.</p>
                      <button type="button" onClick={() => setModal("inviteShare")} className={btnPrimary}>Convidar para a voz</button>
                    </div>
                  )}
                </CallGrid>
              )}
            </div>
            <div className="shrink-0 relative h-20 flex items-center justify-center gap-3 px-4" aria-label="Controles da voz">
              {inCall && callBtn({
                label: voice.videoOn ? "Desligar câmera" : "Ligar câmera",
                onClick: () => void voice.toggleVideo(),
                icon: voice.videoOn ? <IconVideo className="w-6 h-6" /> : <IconVideoOff className="w-6 h-6" />,
                tone: voice.videoOn ? "on" : undefined,
              })}
              {(inCall || voice.sharing) && callBtn({
                label: voice.sharing ? "Encerrar transmissão de tela" : "Transmitir tela ao vivo",
                title: voice.sharing ? "Parar de transmitir" : "Compartilhar sua tela (Ctrl+Shift+S)",
                onClick: () => void voice.toggleShare(),
                icon: voice.sharing ? <IconScreenStop className="w-6 h-6" /> : <IconScreen className="w-6 h-6" />,
                tone: voice.sharing ? "on" : undefined,
              })}
              {voice.sharing && (
                <>
                  <button
                    ref={barGearBtnRef}
                    type="button"
                    onClick={() => setBarMenuOpen((v) => !v)}
                    aria-expanded={barMenuOpen}
                    title="Qualidade da transmissão"
                    aria-label="Qualidade da transmissão"
                    className="-ml-1 w-9 h-9 rounded-full flex items-center justify-center bg-[#2b2d31] text-white hover:bg-[#3a3c42]"
                  >
                    <IconGear />
                  </button>
                  {barMenuOpen && (
                    <ShareGearMenuPortal
                      anchorRef={barGearBtnRef}
                      quality={voice.shareQualityChoice}
                      onChangeQuality={(q) => void voice.changeShareQuality(q)}
                      onSwitchSource={() => void voice.switchShareSource("apps")}
                      onEnd={() => void voice.toggleShare()}
                      onClose={() => setBarMenuOpen(false)}
                    />
                  )}
                </>
              )}
              {inCall && (
                <div className="relative">
                  {callBtn({ label: "Atividades", title: "Começar uma atividade", onClick: () => setActivityMenuOpen((v) => !v), icon: <IconActivity className="w-6 h-6" />, expanded: activityMenuOpen })}
                  {activityMenuOpen && (
                    <>
                      <button type="button" aria-label="Fechar atividades" className="fixed inset-0 z-30 cursor-default" onClick={() => setActivityMenuOpen(false)} />
                      <div className="absolute left-1/2 -translate-x-1/2 bottom-full mb-3 z-40 w-72 rounded-lg bg-[#111214] shadow-2xl p-2 text-left">
                        <p className="px-2 py-1 text-xs font-semibold text-[var(--muted)]">Atividades</p>
                        {groupActivities.length === 0 ? (
                          <p className="px-2 py-1.5 text-sm text-[var(--dim)]">Nenhuma atividade neste servidor. Elas aparecem aqui quando um app com atividade é instalado pelo Portal do Desenvolvedor.</p>
                        ) : (
                          groupActivities.map((a) => (
                            <button key={a.id} type="button" onClick={() => launchActivity(a)} className="w-full text-left px-2 py-1.5 rounded hover:bg-[var(--accent)]">
                              <span className="block text-sm font-medium">{a.name}</span>
                              <span className="block text-xs text-white/60">{a.description || a.appName}</span>
                            </button>
                          ))
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}
              {inCall && callBtn({
                label: voice.muted ? "Ativar microfone" : "Silenciar microfone",
                title: voice.muted ? "Ativar microfone (Ctrl+M)" : "Silenciar (Ctrl+M)",
                onClick: voice.toggleMute,
                icon: voice.muted ? <IconMicOff className="w-6 h-6" /> : <IconMic className="w-6 h-6" />,
                tone: voice.muted ? "off" : undefined,
              })}
              {inCall && callBtn({
                label: voice.deafened ? "Voltar a ouvir" : "Ensurdecer",
                title: voice.deafened ? "Ativar áudio" : "Desativar áudio",
                onClick: voice.toggleDeafen,
                icon: voice.deafened ? <IconHeadphonesOff className="w-6 h-6" /> : <IconHeadphones className="w-6 h-6" />,
                tone: voice.deafened ? "off" : undefined,
              })}
              {!inCall && (
                <button type="button" onClick={() => joinVoiceRoom(voiceViewRoomId)} disabled={connecting} className="h-12 px-6 rounded-full bg-[var(--ok)] hover:bg-[#1f924f] text-sm font-semibold disabled:opacity-60">
                  {connecting ? "Entrando" : "Entrar na voz"}
                </button>
              )}
              {(inCall || voice.spectating) && (
                <button
                  type="button"
                  onClick={() => (inCall ? void voice.leave() : voice.stopWatching())}
                  title={inCall ? "Desconectar" : "Parar de assistir"}
                  aria-label={inCall ? "Sair da voz" : "Parar de assistir"}
                  className="w-[72px] h-12 rounded-full bg-[var(--danger)] hover:bg-[var(--danger-hover)] text-white flex items-center justify-center"
                >
                  {inCall ? <IconHangup className="w-7 h-7" /> : <IconClose className="w-6 h-6" />}
                </button>
              )}
              {people.length + screenTiles.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    setFocusPeerId(focused || stageActive ? null : (people.find((pp) => pp.peerId !== voice.peerId)?.peerId ?? null));
                    setVoiceViewMode(focused ? "grid" : "focused");
                  }}
                  title={focused ? "Ver em grade" : "Ver em foco"}
                  aria-label={focused ? "Visualização em grade" : "Visualização focada"}
                  className={`${stageBtn} absolute right-4`}
                >
                  {focused ? <IconGrid className="w-6 h-6" /> : <IconFocus className="w-6 h-6" />}
                </button>
              )}
            </div>
          </>
        )}
        {/* Botão direito na transmissão: volume. */}
        {screenCtxMenu && displayedRemoteScreen && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setScreenCtxMenu(null)} onContextMenu={(e) => { e.preventDefault(); setScreenCtxMenu(null); }} />
            <div
              className="fixed z-50 w-56 rounded-md bg-[#111214] shadow-2xl p-2 text-sm"
              style={{ left: Math.max(8, Math.min(screenCtxMenu.x, window.innerWidth - 232)), top: Math.max(8, Math.min(screenCtxMenu.y, window.innerHeight - 130)) }}
            >
              <label className="block px-2 pt-1 text-[var(--dim)]">
                Volume da transmissão
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={screenMuted ? 0 : screenVolume}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setScreenVolume(v);
                    if (v > 0) setScreenMuted(false);
                  }}
                  className="w-full accent-[var(--accent)]"
                />
              </label>
              <button type="button" onClick={() => { setScreenMuted((m) => !m); setScreenCtxMenu(null); }} className="w-full px-2 rounded text-left hover:bg-[var(--accent)]">
                {screenMuted ? "Ativar som" : "Silenciar"}
              </button>
            </div>
          </>
        )}
      </div>
    );
  };

  // Eventos do grupo: abrem embaixo do botão "Eventos", no topo da lista
  // de canais.
  const renderEventsSection = () => {
    return (
      <div className="pl-2 py-1" aria-label="Eventos do grupo">
                <div className="space-y-1.5">
                  {(group.events ?? []).filter((e) => e.startsAt >= Date.now() - 60_000).sort((a, b) => a.startsAt - b.startsAt).length === 0 && (
                    <p className="text-[11px] text-[var(--muted)] px-2 py-1">Nenhum evento próximo.</p>
                  )}
                  {(group.events ?? [])
                    .filter((e) => e.startsAt >= Date.now() - 60_000)
                    .sort((a, b) => a.startsAt - b.startsAt)
                    .map((ev) => {
                      const evRoom = group.rooms.find((r) => r.id === ev.roomId);
                      const canDelete = ev.createdBy === account.id || isAdminOf(group);
                      return (
                        <div key={ev.id} className="px-2.5 py-2 rounded-lg bg-[var(--surface-2)] border border-[var(--border)]">
                          <p className="text-xs font-bold truncate">{ev.name}</p>
                          <p className="text-[11px] text-[var(--dim)] mt-0.5">
                            📅 {formatEventTime(ev.startsAt)}
                            {evRoom ? ` · #${evRoom.name}` : ""}
                            {ev.location ? ` · 📍 ${ev.location}` : ""}
                            {ev.createdByName ? ` · por ${ev.createdByName}` : ""}
                          </p>
                          {ev.startsAt <= Date.now() && ev.myRsvp !== "none" && (
                            <p className="text-[11px] font-bold text-rose-300 mt-0.5">🔴 Começou agora — o evento que te interessa está no ar!</p>
                          )}
                          {ev.description && <p className="text-[11px] text-[var(--dim)] mt-0.5 break-words">{ev.description}</p>}
                          <p className="text-[11px] text-[var(--dim)] mt-1">👥 {ev.rsvpCount} {ev.rsvpCount === 1 ? "confirmou" : "confirmaram"}</p>
                          <div className="flex gap-1 mt-1.5 flex-wrap">
                            <button
                              type="button"
                              onClick={() => rsvpEventMut.mutate({ eventId: ev.id, status: "interested" })}
                              className={`px-2 py-1 rounded-lg text-[11px] font-semibold ${ev.myRsvp === "interested" ? "bg-[var(--accent)]/15 text-[var(--accent-soft)] border border-[var(--accent)]/40" : "bg-white/5 hover:bg-white/10"}`}
                            >
                              Tenho interesse
                            </button>
                            <button
                              type="button"
                              onClick={() => rsvpEventMut.mutate({ eventId: ev.id, status: "going" })}
                              className={`px-2 py-1 rounded-lg text-[11px] font-semibold ${ev.myRsvp === "going" ? "bg-[var(--accent)]/20 text-[var(--accent-soft)] border border-[var(--accent)]/40" : "bg-white/5 hover:bg-white/10"}`}
                            >
                              Vou
                            </button>
                            {ev.myRsvp !== "none" && (
                              <button
                                type="button"
                                onClick={() => rsvpEventMut.mutate({ eventId: ev.id, status: "none" })}
                                className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-[11px]"
                              >
                                Remover RSVP
                              </button>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => deleteEventMut.mutate({ groupId: group.id, eventId: ev.id })}
                                className="px-2 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-[11px]"
                              >
                                Excluir
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  <button
                    type="button"
                    onClick={() => openEventModal(group)}
                    className="w-full px-3 py-2 rounded-lg text-xs text-[var(--dim)] hover:text-white hover:bg-white/5 border border-dashed border-[var(--border)]"
                  >
                    ＋ Criar evento
                  </button>
                  <button
                    type="button"
                    onClick={() => setEventsModalOpen(true)}
                    className="w-full px-3 py-1.5 rounded-lg text-[11px] text-[var(--dim)] hover:text-white hover:bg-white/5"
                  >
                    Ver todos os eventos
                  </button>
                </div>
      </div>
    );
  };

  // Go Live — pop-out da transmissão (?popout=screen): em vez do app
  // inteiro, só a janela da transmissão (join watch-only no LiveKit).
  // Fica ANTES do return principal e DEPOIS de todos os hooks do App.
  if (new URLSearchParams(window.location.search).get("popout") === "screen") {
    return <ScreenPopout />;
  }

  return (
    <>
    <div data-theme={profile.theme} className={`h-screen min-w-[880px] flex bg-[var(--bg)] text-[var(--text)] overflow-x-auto overflow-y-hidden${textSize === "grande" ? " a11y-text-lg" : textSize === "extra" ? " a11y-text-xl" : ""}${reduceMotion ? " reduce-motion" : ""}${highContrast ? " high-contrast" : ""}`}>
      <div ref={voice.registerAudioHost} className="hidden" aria-hidden="true" />

      {/* ===== Coluna de servidores (estilo Discord) ===== */}
      <nav
        className="w-[72px] shrink-0 bg-[var(--rail)] flex flex-col items-center gap-2 py-3 overflow-y-auto no-scrollbar"
        aria-label="Servidores (grupos)"
        onDragOver={(e) => {
          // Soltar fora de qualquer pasta remove o grupo da pasta.
          if (dragGroupId) e.preventDefault();
        }}
        onDrop={(e) => {
          e.preventDefault();
          const id = e.dataTransfer.getData("text/plain") || dragGroupId;
          setDragGroupId(null);
          if (!id) return;
          moveGroupToFolderMut.mutate({ groupId: id, folderId: null });
        }}
      >
        {railItem({
          active: navMode === "friends",
          badge: (friendRequestsQuery.data?.incoming.length ?? 0) + unreadDms.length,
          children: (
            <button
              type="button"
              onClick={() => {
                setNavMode("friends");
                setView("arena");
              }}
              title="Amigos e mensagens diretas"
              aria-label="Amigos"
              className={`${railBtn(navMode === "friends")} text-2xl font-extrabold`}
            >
              F
            </button>
          ),
        })}
        {/* Conversas com mensagem nova sobem para o trilho. */}
        {unreadDms.map((t) =>
          railItem({
            key: `dm-${t.peerId}`,
            unread: true,
            badge: 1,
            children: (
              <button
                type="button"
                onClick={() => {
                  setNavMode("friends");
                  setView("arena");
                  openPv(memberForPeer(t.peerId, t.peerName));
                }}
                title={`${dmThreadInfo(t).name}: mensagem nova`}
                aria-label={`Mensagem nova de ${dmThreadInfo(t).name}`}
                className="w-12 h-12 rounded-full overflow-hidden bg-[var(--surface)]"
              >
                <img src={dmThreadInfo(t).src} alt="" className="w-full h-full object-cover" />
              </button>
            ),
          }),
        )}
        <div className="w-8 h-0.5 rounded-full bg-[var(--border-strong)]" aria-hidden="true" />
        {/* Pastas de grupos (1.0.6): blocos recolhíveis com os ícones
            dentro; grupos sem pasta ficam fora dos blocos. Cor da pasta,
            selo de não lidos e arrastar para fora (1.0.16 — Pacote 10,
            P1-16): soltar um grupo sobre a pasta move para ela; soltar
            fora remove da pasta. */}
        {(state?.folders ?? []).map((folder) => {
          const folderGroups = groups.filter((g) => folder.groupIds.includes(g.id));
          if (folderGroups.length === 0) return null;
          const open = foldersOpen[folder.id] ?? true;
          const folderUnread = folderGroups.some((g) => groupHasUnread(g));
          return (
            <div
              key={folder.id}
              className="flex flex-col items-center gap-1 w-full"
              onDragOver={(e) => {
                if (dragGroupId) {
                  e.preventDefault();
                  e.stopPropagation();
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                const id = e.dataTransfer.getData("text/plain") || dragGroupId;
                setDragGroupId(null);
                if (!id) return;
                moveGroupToFolderMut.mutate({ groupId: id, folderId: folder.id });
              }}
            >
              <button
                type="button"
                onClick={() => {
                  const next = !(foldersOpen[folder.id] ?? true);
                  setFoldersOpen((prev) => {
                    const n = { ...prev, [folder.id]: next };
                    try {
                      localStorage.setItem("finfo_folders_open", JSON.stringify(n));
                    } catch {
                      /* ignore */
                    }
                    return n;
                  });
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setFolderMenu({ x: e.clientX, y: e.clientY, folderId: folder.id, folderName: folder.name });
                }}
                title={`${folder.name} — ${open ? "recolher" : "expandir"} (botão direito: renomear, cor, marcar como lida, excluir)`}
                aria-label={`Pasta ${folder.name}`}
                aria-expanded={open}
                style={folder.color ? { backgroundColor: folder.color } : undefined}
                className={`relative w-12 h-12 rounded-2xl flex items-center justify-center transition-colors ${
                  folder.color ? "text-white" : "bg-[var(--surface)] text-[var(--accent-soft)] hover:bg-[var(--hover)]"
                }`}
              >
                <IconFolder className="w-6 h-6" />
                {folderUnread && !open && <span className="absolute -left-3 top-1/2 -translate-y-1/2 w-1 h-2 rounded-r-full bg-[var(--heading)]" title="Mensagens não lidas na pasta" />}
              </button>
              <span className="text-[9px] text-[var(--dim)] max-w-[60px] truncate leading-none">{folder.name}</span>
              {open && folderGroups.map((g) => renderRailGroupButton(g))}
            </div>
          );
        })}
        {groups.filter((g) => !folderOfGroup(g.id)).map((g) => renderRailGroupButton(g))}
        {railItem({
          children: (
            <button type="button" onClick={() => setModal("createGroup")} title="Criar um servidor" aria-label="Criar novo grupo" className={railBtn(false, "ok")}>
              <IconPlus />
            </button>
          ),
        })}
        {/* Não há diretório público: os grupos são privados e a bússola
            abre a entrada por convite. */}
        {railItem({
          children: (
            <button
              type="button"
              onClick={() => {
                setInvitePrefill("");
                setModal("invite");
              }}
              title="Entrar com convite"
              aria-label="Entrar com código de convite"
              className={railBtn(false, "ok")}
            >
              <IconCompass className="w-6 h-6" />
            </button>
          ),
        })}
        {railItem({
          children: (
            <button type="button" onClick={() => setDownloadAppsOpen(true)} title="Baixar o aplicativo" aria-label="Baixar apps" className={railBtn(false, "ok")}>
              <IconDownload />
            </button>
          ),
        })}
      </nav>

      <div className="flex-1 flex flex-col min-w-0 min-h-0">

      {/* ===== Barra superior fina (1.0.16 — Pacote 5, layout Discord,
          ~40 px): nome do servidor centralizado (com ícone) e, à direita,
          "Caixa de Entrada" e "Ajuda". ===== */}
      <header className="h-9 shrink-0 bg-[var(--rail)] flex items-center px-2 relative z-30" aria-label="Barra superior">
        <div className="flex-1 min-w-0" aria-hidden="true" />
        <div className="absolute left-1/2 -translate-x-1/2 flex items-center gap-2 min-w-0 max-w-[55%]">
          {navMode === "friends" ? (
            <IconFriends className="w-4 h-4 text-[var(--muted)]" />
          ) : (
            <GroupIcon icon={group.icon} className="text-sm shrink-0" imgClassName="w-4 h-4 rounded object-cover" />
          )}
          <h1 className="font-semibold text-[13px] text-[var(--dim)] truncate">{navMode === "friends" ? "Mensagens diretas" : group.name}</h1>
        </div>
        <div className="flex-1 flex items-center justify-end gap-1 min-w-0">
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setInboxOpen((v) => !v);
                setHelpOpen(false);
              }}
              aria-expanded={inboxOpen}
              aria-label="Caixa de Entrada"
              title="Caixa de Entrada"
              className={`relative w-8 h-8 min-h-0 rounded flex items-center justify-center hover:text-[var(--text)] ${inboxOpen ? "text-white" : "text-[var(--dim)]"}`}
            >
              <IconInbox />
              {unreadInboxItems.length > 0 && (
                <span className="absolute -right-0.5 -bottom-0.5 min-w-4 h-4 px-1 rounded-full bg-[var(--danger)] text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-[var(--rail)]">
                  {unreadInboxItems.length}
                </span>
              )}
            </button>
            {inboxOpen && (
              <>
                <button type="button" aria-label="Fechar caixa de entrada" className="fixed inset-0 z-40 cursor-default" onClick={() => setInboxOpen(false)} />
                <div className="absolute right-0 top-full mt-2 z-50 w-[480px] rounded-lg bg-[var(--surface-2)] border border-[var(--line)] shadow-2xl p-2">
                  <div className="flex items-center gap-2 px-1 py-1">
                    <input
                      value={inboxSearch}
                      onChange={(e) => setInboxSearch(e.target.value)}
                      type="text"
                      placeholder="Buscar"
                      aria-label="Buscar na Caixa de Entrada"
                      className={`${inputCls} flex-1`}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        for (const gid of [...new Set((inboxQuery.data?.unread ?? []).map((i) => i.groupId))]) markGroupReadMut.mutate({ groupId: gid });
                        void queryClient.invalidateQueries({ queryKey: ["inbox"] });
                      }}
                      className="text-[11px] text-[var(--link)] hover:underline shrink-0"
                    >
                      Marcar tudo como lido
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setInboxOpen(false);
                        setNavMode("friends");
                        setView("arena");
                        setFriendsTab("pending");
                      }}
                      className="text-[11px] text-[var(--link)] hover:underline shrink-0"
                    >
                      Ver pedidos de amizade, {friendRequestsQuery.data?.incoming.length ?? 0}
                    </button>
                  </div>
                  <div className="flex gap-1 px-1 py-1 border-b border-[var(--border)] overflow-x-auto custom-scroll" role="tablist" aria-label="Abas da Caixa de Entrada">
                    {([
                      ["unread", "Não lidas"],
                      ["mentions", "Menções"],
                      ["favorites", "Favoritos"],
                      ["reminders", "Lembretes"],
                      ["scheduled", "Agendado"],
                    ] as const).map(([tab, label]) => (
                      <button
                        key={tab}
                        type="button"
                        role="tab"
                        aria-selected={inboxTab === tab}
                        onClick={() => setInboxTab(tab)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap ${inboxTab === tab ? "bg-[var(--accent)]/20 text-[var(--accent-soft)]" : "text-[var(--dim)] hover:text-white hover:bg-white/5"}`}
                      >
                        {label}
                        {tab === "unread" && (inboxQuery.data?.unread.length ?? 0) > 0 && ` (${inboxQuery.data?.unread.length})`}
                        {tab === "mentions" && (inboxQuery.data?.mentions.length ?? 0) > 0 && ` (${inboxQuery.data?.mentions.length})`}
                        {tab === "reminders" && (remindersQuery.data?.reminders.filter((r) => r.due).length ?? 0) > 0 && ` (${remindersQuery.data?.reminders.filter((r) => r.due).length})`}
                      </button>
                    ))}
                  </div>
                  <div className="space-y-1 max-h-80 overflow-y-auto custom-scroll pt-1">
                    {inboxTab === "unread" && (
                      <>
                        {(inboxQuery.data?.unread ?? []).length === 0 ? (
                          <p className="px-2 py-2 text-xs text-[var(--dim)]">Nada não lido. Quando chegar mensagem nova numa sala, ela aparece aqui.</p>
                        ) : (
                          (inboxQuery.data?.unread ?? [])
                            .filter((i) => !inboxSearch.trim() || i.roomName.toLowerCase().includes(inboxSearch.trim().toLowerCase()) || i.groupName.toLowerCase().includes(inboxSearch.trim().toLowerCase()))
                            .map((i) => (
                              <button
                                key={`${i.groupId}:${i.roomId}`}
                                type="button"
                                onClick={() => {
                                  setInboxOpen(false);
                                  const g = groups.find((x) => x.id === i.groupId);
                                  if (g && g.id !== group.id) selectGroup(g);
                                  setNavMode("group");
                                  setView("arena");
                                  setActiveRoomId(i.roomId);
                                  markRoomReadMut.mutate({ roomId: i.roomId });
                                }}
                                className="w-full text-left px-2 py-2 rounded-lg bg-white/5 border border-[var(--border)] hover:bg-white/10"
                              >
                                <span className="flex items-center gap-1.5 text-xs font-semibold truncate"># {i.roomName} <span className="px-1.5 py-0.5 rounded-full bg-[var(--accent)] text-[var(--accent-ink)] text-[10px] font-bold">{i.unreadCount}</span></span>
                                <span className="block text-[11px] text-[var(--dim)] truncate">{i.groupName} · {formatMessageTime(i.lastAt, "")}</span>
                              </button>
                            ))
                        )}
                      </>
                    )}
                    {inboxTab === "mentions" && (
                      <>
                        {(inboxQuery.data?.mentions ?? []).length === 0 ? (
                          <p className="px-2 py-2 text-xs text-[var(--dim)]">Ninguém te mencionou por aqui ainda.</p>
                        ) : (
                          (inboxQuery.data?.mentions ?? [])
                            .filter((m) => !inboxSearch.trim() || m.text.toLowerCase().includes(inboxSearch.trim().toLowerCase()) || m.senderName.toLowerCase().includes(inboxSearch.trim().toLowerCase()))
                            .map((m) => (
                              <button
                                key={m.messageId}
                                type="button"
                                onClick={() => {
                                  setInboxOpen(false);
                                  const g = groups.find((x) => x.id === m.groupId);
                                  if (g && g.id !== group.id) selectGroup(g);
                                  setNavMode("group");
                                  setView("arena");
                                  setActiveRoomId(m.roomId);
                                  jumpToMessage(m.messageId);
                                }}
                                className="w-full text-left px-2 py-2 rounded-lg bg-white/5 border border-[var(--border)] hover:bg-white/10"
                              >
                                <span className="block text-xs font-semibold truncate">{baseMemberName(m.senderName)} <span className="font-normal text-[var(--dim)]">em #{m.roomName} · {m.groupName}</span></span>
                                <span className="block text-[11px] text-zinc-300 truncate">{m.text}</span>
                              </button>
                            ))
                        )}
                      </>
                    )}
                    {inboxTab === "favorites" && (
                      <>
                        {(favoritesQuery.data?.favorites ?? []).length === 0 ? (
                          <p className="px-2 py-2 text-xs text-[var(--dim)]">Nenhuma mensagem favoritada. Use “Favoritar mensagem” no menu de botão direito de uma mensagem.</p>
                        ) : (
                          (favoritesQuery.data?.favorites ?? [])
                            .filter((f) => !inboxSearch.trim() || f.text.toLowerCase().includes(inboxSearch.trim().toLowerCase()))
                            .map((f) => (
                              <div key={`${f.kind}:${f.messageId}`} className="px-2 py-2 rounded-lg bg-white/5 border border-[var(--border)]">
                                <p className="text-xs font-semibold truncate">{f.senderName ? baseMemberName(f.senderName) : "Conversa privada"}{f.roomName ? ` · #${f.roomName}` : ""}</p>
                                <p className="text-[11px] text-zinc-300 truncate">{f.text || "📷 Print"}</p>
                                <p className="text-[10px] text-[var(--dim)] mt-0.5">{formatMessageTime(f.createdAt, "")}</p>
                              </div>
                            ))
                        )}
                      </>
                    )}
                    {inboxTab === "reminders" && (
                      <>
                        {(remindersQuery.data?.reminders ?? []).length === 0 ? (
                          <p className="px-2 py-2 text-xs text-[var(--dim)]">Nenhum lembrete. Use “Criar lembrete” no menu de botão direito de uma mensagem.</p>
                        ) : (
                          (remindersQuery.data?.reminders ?? [])
                            .filter((r) => !inboxSearch.trim() || r.text.toLowerCase().includes(inboxSearch.trim().toLowerCase()))
                            .map((r) => (
                              <div key={r.id} className="px-2 py-2 rounded-lg bg-white/5 border border-[var(--border)] flex items-start gap-2">
                                <span className="text-sm" aria-hidden="true">{r.due ? "⏰" : "🔔"}</span>
                                <div className="min-w-0 flex-1">
                                  <p className="text-[11px] text-zinc-300 truncate">{r.text || "📷 Print"}</p>
                                  <p className={`text-[10px] mt-0.5 ${r.due ? "text-amber-300 font-semibold" : "text-[var(--dim)]"}`}>
                                    {r.due ? "Venceu — hora de rever esta mensagem" : `Lembrar em ${formatMessageTime(new Date(r.remindAt).toISOString(), "")}`}
                                  </p>
                                </div>
                                <button type="button" onClick={() => deleteReminderMut.mutate(r.id)} aria-label="Apagar lembrete" className="text-[var(--dim)] hover:text-white text-xs px-1 shrink-0">✕</button>
                              </div>
                            ))
                        )}
                      </>
                    )}
                    {inboxTab === "scheduled" && (
                      <p className="px-2 py-2 text-xs text-[var(--dim)]">Nenhuma mensagem agendada. O FinFo ainda não tem mensagens agendadas — esta aba fica vazia até o recurso existir.</p>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setHelpOpen((v) => !v);
                setInboxOpen(false);
              }}
              aria-expanded={helpOpen}
              aria-label="Ajuda"
              title="Ajuda"
              className={`w-8 h-8 min-h-0 rounded flex items-center justify-center hover:text-[var(--text)] ${helpOpen ? "text-white" : "text-[var(--dim)]"}`}
            >
              <IconHelp />
            </button>
            {helpOpen && (
              <>
                <button type="button" aria-label="Fechar ajuda" className="fixed inset-0 z-40 cursor-default" onClick={() => setHelpOpen(false)} />
                <div className="absolute right-0 top-full mt-2 z-50 w-80 rounded-xl bg-[var(--surface-2)] border border-[var(--border-strong)] shadow-2xl p-3 space-y-2">
                  <p className="text-sm font-semibold text-[var(--heading)]">Ajuda rápida</p>
                  <ul className="text-sm text-[var(--dim)] space-y-1.5 list-disc pl-4">
                    <li>Um clique no canal de voz mostra quem está lá. Dois cliques entram.</li>
                    <li>Clique num vídeo da chamada para ampliar. Clique de novo para voltar à grade.</li>
                    <li>Botão direito numa pessoa muda o volume só dela.</li>
                    <li>Ctrl+M silencia o microfone e Ctrl+Shift+S compartilha a tela.</li>
                    <li>Ctrl+K troca de servidor, conversa ou canal.</li>
                  </ul>
                  <button
                    type="button"
                    onClick={() => {
                      setHelpOpen(false);
                      openSettings(isDesktopApp() ? "general" : "account");
                    }}
                    className={btnPrimary}
                  >
                    Abrir configurações
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Barra "Vendo como" (1.0.16 — Pacote 6, P0-11): só visualização —
          a lista de canais já foi recalculada; "Desativar" volta ao normal. */}
      {preview && group && preview.groupId === group.id && (
        <div className="shrink-0 bg-[var(--accent)] text-white px-3 py-1.5 flex items-center gap-2 text-xs" role="status" aria-label="Visualização como cargo ativa">
          <span aria-hidden="true">👁</span>
          <span className="truncate">
            Vendo como: <strong>{preview.roleNames.length > 0 ? preview.roleNames.join(", ") : "@everyone (sem cargos)"}</strong>
            {preview.visibleRoomIds.size === 0 && " — nenhum canal visível com estes cargos"}
          </span>
          <span className="flex-1" />
          <button type="button" onClick={() => setPreview(null)} className="shrink-0 px-2.5 py-1 rounded-lg bg-white/20 hover:bg-white/30 font-semibold">
            Desativar
          </button>
        </div>
      )}

      {/* ===== Main (1.0.16 — Pacote 5, layout Discord): barra de canais
          (240 px), conversa flexível e lista de membros (240 px). ===== */}
        <main className="flex-1 flex min-h-0">
          {/* --- Left rail: rooms + group --- */}
          <div className="flex flex-col min-h-0 bg-[var(--surface-2)] rounded-tl-lg overflow-visible shrink-0" style={{ width: channelWidth }} aria-label="Barra de canais">
            {navMode === "friends" ? (
              <div className="h-12 px-2.5 border-b border-[var(--line)] flex items-center shrink-0">
                <button type="button" onClick={() => setQuickSwitchOpen(true)} className="w-full min-h-0 h-7 px-2 rounded bg-[var(--field)] text-left text-sm text-[var(--muted)] truncate">
                  Buscar conversa ou canal
                </button>
              </div>
            ) : (
              <div className="border-b border-[var(--line)] shadow-sm shrink-0">
              <div className="relative">
                <div className="h-12 flex items-center">
                  <button
                    type="button"
                    onClick={() => {
                      setGroupMenuOpen((o) => !o);
                    }}
                    aria-label={`Menu do servidor ${group.name}`}
                    aria-expanded={groupMenuOpen}
                    className="h-full min-w-0 flex-1 pl-4 pr-2 flex items-center gap-1.5 text-left font-semibold text-base text-[var(--heading)] hover:bg-[var(--hover)]"
                  >
                    <span className="truncate">{group.name}</span>
                    {groupMenuOpen ? <IconClose className="w-4 h-4 text-[var(--dim)]" /> : <IconChevronDown className="w-4 h-4 text-[var(--dim)]" />}
                  </button>
                  {(isAdminOf(group) || myServerPerms(group).has("createInvite")) && (
                    <button type="button" onClick={() => setModal("inviteShare")} title="Convidar para o servidor" aria-label="Convidar para o servidor" className="w-9 h-9 mr-1.5 rounded flex items-center justify-center text-[var(--dim)] hover:text-[var(--text)] hover:bg-[var(--hover)]">
                      <IconUserPlus />
                    </button>
                  )}
                </div>
                {groupMenuOpen && (
                  <>
                    <button type="button" aria-label="Fechar menu de grupos" className="fixed inset-0 z-10 cursor-default" onClick={() => setGroupMenuOpen(false)} />
                    <div className="absolute left-2 right-2 min-w-[220px] mt-1 rounded-md bg-[var(--float)] shadow-2xl p-2 z-20 max-h-[calc(100vh-120px)] overflow-y-auto custom-scroll">
                      {/* Perfil do servidor (1.0.16 — P0-13, Pacote 4):
                          cartão do grupo ao clicar no nome dele — faixa,
                          descrição e tags. Só aparece quando o grupo tem
                          pelo menos um dos três preenchidos. */}
                      {(group.description || group.bannerColor || (group.features ?? []).length > 0) && (
                        <div className="rounded-xl overflow-hidden border border-[var(--border)] mb-2">
                          {group.bannerColor && <div className="h-2" style={{ backgroundColor: group.bannerColor }} />}
                          <div className="p-2.5 bg-black/25 space-y-1">
                            <p className="text-sm font-bold flex items-center gap-1.5">
                              <GroupIcon icon={group.icon} className="text-base" imgClassName="w-6 h-6 rounded-md object-cover" /> {group.name}
                            </p>
                            {group.description && <p className="text-xs text-[var(--dim)] whitespace-pre-wrap break-words">{group.description}</p>}
                            {(group.features ?? []).length > 0 && (
                              <div className="flex flex-wrap gap-1">
                                {group.features.map((f) => (
                                  <span key={f} className="px-2 py-0.5 rounded-full bg-white/5 border border-[var(--border)] text-[11px]">{f}</span>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                      {/* Menu do servidor (1.0.16 — Pacote 7, igual ao
                          Discord, seções 4–5 da inspeção): itens nesta
                          ordem exata. SEM "Impulso de servidor" — fora do
                          escopo por decisão do Allef (não há boosts no
                          FinFo). A troca de grupo continua no trilho
                          (85 px); "Criar grupo" e "Usar convite" continuam
                          no "+" e no "Descubra" do trilho. */}
                      <div className="space-y-0.5" role="menu" aria-label={`Menu do servidor ${group.name}`}>
                        {(isAdminOf(group) || myServerPerms(group).has("createInvite")) && (
                          <button type="button" role="menuitem" onClick={() => { setGroupMenuOpen(false); setModal("inviteShare"); }} className={serverMenuItem}>
                            Convidar para o servidor <IconUserPlus className="w-[18px] h-[18px]" />
                          </button>
                        )}
                        {(isAdminOf(group) || canManageChannelsOf(group)) && (
                          <button type="button" role="menuitem" onClick={() => { setGroupMenuOpen(false); openServerSettings(group); }} className={serverMenuItem}>
                            Config. do servidor <IconGear className="w-[18px] h-[18px]" />
                          </button>
                        )}
                        <button type="button" role="menuitem" onClick={() => { setGroupMenuOpen(false); setServerSettingsGroup(group); setServerSettingsTab("roles"); }} className={serverMenuItem}>
                            Cargos <IconTag className="w-[18px] h-[18px]" />
                          </button>
                        {(isAdminOf(group) || myServerPerms(group).has("manageChannels")) && (
                          <button type="button" role="menuitem" onClick={() => { setGroupMenuOpen(false); setNewRoomType("text"); setEditingRoomId(null); setModal("room"); }} className={serverMenuItem}>
                            Criar canal <IconPlusCircle className="w-[18px] h-[18px]" />
                          </button>
                        )}
                        {(isAdminOf(group) || myServerPerms(group).has("manageChannels")) && (
                          <button type="button" role="menuitem" onClick={() => { setGroupMenuOpen(false); setCategoryModalGroup(group); setCategoryName(""); }} className={serverMenuItem}>
                            Criar categoria <IconFolder className="w-[18px] h-[18px]" />
                          </button>
                        )}
                        <button type="button" role="menuitem" onClick={() => { setGroupMenuOpen(false); openEventModal(group); }} className={serverMenuItem}>
                            Criar evento <IconCalendar className="w-[18px] h-[18px]" />
                          </button>
                        <button type="button" role="menuitem" onClick={() => { setGroupMenuOpen(false); setServerHubGroup(group); }} className={serverMenuItem}>
                            Central do servidor <IconHome className="w-[18px] h-[18px]" />
                          </button>
                        <button type="button" role="menuitem" onClick={() => { setGroupMenuOpen(false); setAppsDirectoryOpen(true); }} className={serverMenuItem}>
                            Diretório de apps <IconApps className="w-[18px] h-[18px]" />
                          </button>
                        <button type="button" role="menuitem" onClick={() => { setGroupMenuOpen(false); setDevOpen(true); }} className={serverMenuItem}>
                            Portal do desenvolvedor <IconCode className="w-[18px] h-[18px]" />
                          </button>
                        <div className="h-px bg-[var(--border)] my-1" aria-hidden="true" />
                        <button type="button" role="menuitem" onClick={() => { setGroupMenuOpen(false); setServerNotifGroup(group); }} className={serverMenuItem}>
                            Config. de notificação <IconBell className="w-[18px] h-[18px]" />
                          </button>
                        <button type="button" role="menuitem" onClick={() => { setGroupMenuOpen(false); openSettings("privacy"); }} className={serverMenuItem}>
                            Config. de privacidade <IconShield className="w-[18px] h-[18px]" />
                          </button>
                        <button type="button" role="menuitem" onClick={() => { setGroupMenuOpen(false); openServerProfile(group); }} className={serverMenuItem}>
                            Editar perfil por servidor <IconPencil className="w-[18px] h-[18px]" />
                          </button>
                        <button
                          type="button"
                          role="menuitemcheckbox"
                          aria-checked={group.mySettings?.hideMutedChannels ?? false}
                          onClick={() => setHideMutedChannelsMut.mutate({ groupId: group.id, hide: !(group.mySettings?.hideMutedChannels ?? false) })}
                          className={serverMenuItem}
                        >
                          Ocultar silenciados
                          <span className={`w-[18px] h-[18px] rounded border flex items-center justify-center shrink-0 ${(group.mySettings?.hideMutedChannels ?? false) ? "bg-[var(--accent)] border-[var(--accent)] text-white" : "border-[var(--dim)]"}`}>
                            {(group.mySettings?.hideMutedChannels ?? false) && <IconCheck className="w-3.5 h-3.5" />}
                          </span>
                        </button>
                        <div>
                          <button
                            type="button"
                            aria-expanded={serverMenuCopyOpen}
                            onClick={() => setServerMenuCopyOpen((v) => !v)}
                            className={serverMenuItem}
                          >
                            Copiar informações <IconCopy className="w-[18px] h-[18px]" />
                          </button>
                          {serverMenuCopyOpen && (
                            <div className="ml-4 space-y-0.5">
                              <button
                                type="button"
                                onClick={() => {
                                  void navigator.clipboard?.writeText(group.id).catch(() => undefined);
                                  notify("ID do servidor copiado.");
                                  setGroupMenuOpen(false);
                                }}
                                className={serverMenuItem}
                              >
                                Copiar ID do servidor
                              </button>
                              {isImageIcon(group.icon) ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    void navigator.clipboard?.writeText(group.icon).catch(() => undefined);
                                    notify("Link da imagem do ícone copiado.");
                                    setGroupMenuOpen(false);
                                  }}
                                  className={serverMenuItem}
                                >
                                  Copiar link da imagem do ícone do servidor
                                </button>
                              ) : (
                                <p className="px-2.5 py-2 text-[11px] text-[var(--dim)] leading-relaxed">
                                  O ícone deste grupo é um emoji — não há link de imagem para copiar.
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>
              </div>
            )}
            {navMode === "group" && renderChannelList()}

            {navMode === "friends" && (
              <section className="p-2 flex flex-col min-h-0 flex-1" aria-label="Canais privados">
                <button
                  type="button"
                  onClick={() => { setView("arena"); setPvTarget(null); setFriendsTab(friendsTab === "add" ? "all" : friendsTab); }}
                  className={`w-full h-11 min-h-0 px-3 rounded flex items-center gap-3 text-left text-[15px] font-medium shrink-0 ${!pvTarget ? "bg-[var(--selected)] text-white" : "text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--text)]"}`}
                >
                  <IconFriends className="w-6 h-6" />
                  <span className="flex-1">Amigos</span>
                  {(friendRequestsQuery.data?.incoming.length ?? 0) > 0 && (
                    <span className="min-w-4 h-4 px-1 rounded-full bg-[var(--danger)] text-white text-[11px] font-bold leading-4 text-center">{friendRequestsQuery.data?.incoming.length}</span>
                  )}
                </button>
                <div className="flex items-center h-7 mt-4 mb-1 pr-1 shrink-0">
                  <button type="button" onClick={() => setFriendsDmOpen((v) => !v)} aria-expanded={friendsDmOpen} className="min-h-0 h-full flex-1 px-0.5 flex items-center gap-0.5 text-left text-xs font-semibold text-[var(--muted)] hover:text-[var(--text)]">
                    {friendsDmOpen ? <IconChevronDown className="w-3 h-3" /> : <IconChevronRight className="w-3 h-3" />}
                    Mensagens diretas
                  </button>
                  <button type="button" onClick={() => setNewGroupDmOpen(true)} title="Novo grupo privado" aria-label="Novo grupo privado" className="min-h-0 w-6 h-6 flex items-center justify-center text-[var(--muted)] hover:text-[var(--text)]">
                    <IconUserPlus className="w-4 h-4" />
                  </button>
                  <button type="button" onClick={() => setDmCreateOpen((v) => !v)} title="Criar mensagem direta" aria-label="Criar mensagem" aria-expanded={dmCreateOpen} className="min-h-0 w-6 h-6 flex items-center justify-center text-[var(--muted)] hover:text-[var(--text)]">
                    <IconPlus className="w-4 h-4" />
                  </button>
                </div>
                {dmCreateOpen && (
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-2 space-y-1 mb-1" aria-label="Criar mensagem">
                    <p className="text-[11px] font-semibold text-[var(--dim)] px-1">Escolha um amigo para conversar:</p>
                    {(friendsQuery.data?.friends ?? []).length === 0 && (
                      <p className="text-[11px] text-[var(--dim)] px-1 py-1">Você ainda não tem amigos. Adicione um amigo primeiro.</p>
                    )}
                    {(friendsQuery.data?.friends ?? []).map((f) => (
                      <button
                        key={f.userId}
                        type="button"
                        onClick={() => {
                          setDmCreateOpen(false);
                          openPv({ id: f.userId, name: f.displayName, isSelf: false, roleIds: [], highestRoleColor: null, temporary: false, userId: f.userId, timeoutUntil: null, bannerUrl: f.bannerUrl ?? null, nameStyle: f.nameStyle ?? null, avatarUrl: f.avatarUrl ?? null, presence: null, verificationCode: null, note: null, friendNickname: null, baseName: f.displayName, status: (f.status ?? "offline") as Member["status"], statusText: f.statusText ?? null, about: null, rulesAccepted: false, verified: false });
                        }}
                        className="w-full text-left px-2 py-1.5 rounded-lg text-xs hover:bg-white/10 truncate"
                      >
                        {f.displayName}
                      </button>
                    ))}
                  </div>
                )}
                {friendsDmOpen && (
                <div className="space-y-0.5 overflow-y-auto custom-scroll flex-1">
                  {shownDmThreads.length === 0 && (
                    <p className="text-sm text-[var(--muted)] px-2 py-1">Nenhuma conversa ainda. Adicione um amigo e mande a primeira mensagem.</p>
                  )}
                  {shownDmThreads.map(renderDmThread)}
                </div>
                )}
              </section>
            )}

            <div className="mt-auto shrink-0 relative">
            {manageOwnOpen && (
              <ManageOwnProfilePanel
                displayName={account.displayName}
                username={account.username}
                userId={account.id}
                bannerUrl={profile.bannerUrl}
                avatarUrl={profile.avatarUrl}
                status={profile.status}
                statusText={profile.statusText}
                isFounder={group?.createdBy === account.id}
                onSetStatus={(st) => setMyStatusMut.mutate(st)}
                onSetCustomStatus={(txt) => setCustomStatusMut.mutate(txt)}
                voiceRoomLabel={voice.voiceRoomId && voicePanelRoom ? `${voicePanelRoom.roomName} / ${voicePanelRoom.groupName}` : null}
                voiceAvatars={voicePanelAvatars}
                onOpenVoice={() => {
                  setManageOwnOpen(false);
                  if (voice.voiceRoomId) openVoiceView(voice.voiceRoomId);
                }}
                onViewFullProfile={() => {
                  setManageOwnOpen(false);
                  const selfMember = group?.members.find((m) => m.isSelf) ?? null;
                  if (selfMember) setProfileMember(selfMember);
                  else openSettings("account");
                }}
                onEditProfile={() => {
                  setManageOwnOpen(false);
                  openSettings("account");
                }}
                onClose={() => setManageOwnOpen(false)}
              />
            )}
            {renderVoicePanel()}
            {renderUserPanel()}
            </div>
          </div>

          {/* --- Center: Amigos ou sala ativa --- */}
          {navMode === "friends" && pvTarget ? (
        <div className="flex flex-1 min-w-0 min-h-0">
        <section className="bg-[var(--surface)] overflow-hidden flex flex-col min-h-0 relative flex-1 min-w-0" aria-label={`Conversa privada com ${baseMemberName(pvTarget.name)}`}>
          <div className="h-12 px-4 shrink-0 border-b border-[var(--line)] shadow-sm flex items-center gap-2">
            <img src={pvAvatar(false)} alt="" className="w-6 h-6 rounded-full object-cover" />
            <span className="min-w-0 flex-1 truncate font-semibold text-base text-[var(--heading)]" style={nameStyleCss(parseNameStyle(pvTarget.nameStyle))}>{baseMemberName(pvTarget.name)}</span>
            {pvTarget.userId && (
              <button type="button" onClick={() => void startCallFlow(pvTarget)} title="Ligar" aria-label={`Ligar para ${baseMemberName(pvTarget.name)}`} className="w-8 h-8 min-h-0 rounded flex items-center justify-center text-[var(--dim)] hover:text-[var(--text)]">
                <IconHeadphones />
              </button>
            )}
            <button type="button" onClick={() => setPvProfileOpen((v) => !v)} aria-label="Mostrar perfil" aria-expanded={pvProfileOpen} title="Mostrar perfil" className={`w-8 h-8 min-h-0 rounded flex items-center justify-center ${pvProfileOpen ? "text-white" : "text-[var(--dim)] hover:text-[var(--text)]"}`}>
              <IconFriends />
            </button>
            <button type="button" onClick={() => setPvTarget(null)} aria-label="Fechar chat privado" title="Fechar" className="w-8 h-8 min-h-0 rounded flex items-center justify-center text-[var(--dim)] hover:text-[var(--text)]">
              <IconClose />
            </button>
          </div>
          <div
            className="flex-1 min-h-0 py-4 overflow-y-auto custom-scroll flex flex-col text-[15px] [&>*:first-child]:mt-auto"
            ref={pvListRef}
            aria-label="Mensagens da conversa"
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes("Files")) e.preventDefault();
            }}
            onDrop={(e) => {
              const file = Array.from(e.dataTransfer.files).find((f) => f.type.startsWith("image/"));
              if (!file) return;
              e.preventDefault();
              void handlePvImageFile(file);
            }}
            onScroll={(e) => {
              const el = e.currentTarget;
              trackPvEnd(el);
              if (hasOlderPv && el.scrollTop < 1) el.scrollTop = 1;
              if (el.scrollTop < 400 && hasOlderPv && pvLimit === pvLoadedLimit) {
                setPvLimits((cur) => ({ ...cur, [pvTarget.id]: Math.min(pvLimit + MESSAGES_PAGE * 2, MESSAGES_MAX) }));
              }
            }}
          >
            {pvQuery.data && !hasOlderPv && <div className="px-4 pb-4 space-y-2">
              <img src={pvAvatar(false)} alt="" className="w-20 h-20 rounded-full object-cover" />
              <h3 className="text-3xl font-bold text-[var(--heading)]">{baseMemberName(pvTarget.name)}</h3>
              <p className="text-[15px] text-[var(--dim)]">Este é o começo da conversa de vocês.</p>
            </div>}
            {/* Bloqueados (1.0.6): as mensagens deles não renderizam no PV. */}
            {(pvQuery.data?.messages ?? [])
              .filter((m) => !(m.authorId && blockedIds.has(m.authorId)))
              .map((m, idx, arr) => {
              const prev = arr[idx - 1];
              const dayChanged = !prev || !sameDayIso(prev.createdAt, m.createdAt);
              const grouped = !dayChanged && !!prev && prev.fromSelf === m.fromSelf && !m.reply &&
                new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() < 5 * 60 * 1000;
              const isOwn = m.authorId !== null && m.authorId === account.id;
              const reply = m.reply;
              // Ignorados (1.0.6): a mensagem aparece recolhida.
              if (!m.fromSelf && m.authorId && ignoredIds.has(m.authorId) && !revealedIgnored.has(m.id)) {
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setRevealedIgnored((prevSet) => new Set(prevSet).add(m.id))}
                    className="text-left min-h-0 px-4 py-1 text-sm text-[var(--muted)] hover:bg-black/10"
                  >
                    Mensagem de alguém que você ignorou. Clique para mostrar.
                  </button>
                );
              }
              return (
                <div key={m.id} className={grouped ? "" : "mt-[17px]"}>
                  {dayChanged && (
                    <div className="flex items-center gap-3 px-4 pb-3" aria-label={`Mensagens de ${dayLabel(m.createdAt)}`}>
                      <div className="flex-1 border-t border-[var(--border)]" />
                      <span className="text-[11px] font-semibold text-[var(--dim)]">{dayLabel(m.createdAt)}</span>
                      <div className="flex-1 border-t border-[var(--border)]" />
                    </div>
                  )}
                <div className="group relative flex items-start gap-4 px-4 py-0.5 hover:bg-black/10">
                  {!grouped ? (
                    <img src={pvAvatar(m.fromSelf)} alt="" className="w-10 h-10 mt-0.5 rounded-full object-cover shrink-0" />
                  ) : (
                    <div className="w-10 shrink-0" aria-hidden="true" />
                  )}
                  <div className="min-w-0 flex-1">
                  <div className={`flex items-baseline gap-2 ${grouped ? "h-0" : ""}`}>
                    {!grouped && (m.fromSelf ? (
                      <StyledName name={account.displayName} fallbackClass="text-[var(--heading)]" className="text-base font-medium leading-[22px]" nameStyle={profile.nameStyle} />
                    ) : (
                      <StyledName name={baseMemberName(pvTarget.name)} fallbackClass="text-[var(--heading)]" className="text-base font-medium leading-[22px] truncate min-w-0" nameStyle={pvTarget.nameStyle} />
                    ))}
                    {!grouped && <span className="text-xs text-[var(--muted)] shrink-0">{formatMessageTime(m.createdAt, m.time)}</span>}
                    <span className="absolute right-4 -top-4 flex shrink-0 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 bg-[var(--surface)] border border-[var(--border)] rounded p-0.5 shadow z-10">
                      <button type="button" title="Responder" aria-label="Responder mensagem privada" onClick={() => setPvReplyTo({ id: m.id, senderName: m.fromSelf ? "Você" : baseMemberName(pvTarget?.name ?? "PV"), text: m.text })} className="w-7 h-7 min-h-0 rounded flex items-center justify-center text-[var(--dim)] hover:text-white hover:bg-white/10">
                        <IconReply className="w-4 h-4" />
                      </button>
                      <button type="button" title="Reagir com emoji" aria-label="Reagir com emoji" onClick={() => setPvReactPickerFor(pvReactPickerFor === m.id ? null : m.id)} className="w-7 h-7 min-h-0 rounded flex items-center justify-center text-[var(--dim)] hover:text-white hover:bg-white/10">
                        <IconSmile className="w-4 h-4" />
                      </button>
                      {isOwn && (
                        <>
                          <button
                            type="button"
                            title="Editar mensagem"
                            aria-label="Editar mensagem privada"
                            onClick={() => {
                              setPvEditingId(m.id);
                              setPvEditText(m.text);
                            }}
                            className="w-7 h-7 min-h-0 rounded flex items-center justify-center text-[var(--dim)] hover:text-white hover:bg-white/10"
                          >
                            <IconPencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            title="Apagar mensagem"
                            aria-label="Apagar mensagem privada"
                            onClick={() => setPvConfirmingDeleteId(pvConfirmingDeleteId === m.id ? null : m.id)}
                            className="w-7 h-7 min-h-0 rounded flex items-center justify-center text-[var(--dim)] hover:text-white hover:bg-white/10"
                          >
                            <IconTrash className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </span>
                  </div>
                  {reply && (
                    <p className="text-[11px] text-[var(--dim)] border-l-2 border-[var(--border-strong)] pl-2 mt-0.5 truncate">
                      {baseMemberName(reply.senderName)}: {reply.text || "Print"}
                    </p>
                  )}
                  {pvEditingId === m.id ? (
                    <form
                      onSubmit={(e: FormEvent) => {
                        e.preventDefault();
                        if (pvEditText.trim()) editPvMut.mutate();
                      }}
                      className="flex gap-1 mt-1"
                    >
                      <input
                        value={pvEditText}
                        onChange={(e) => setPvEditText(e.target.value)}
                        className="flex-1 min-w-0 bg-[var(--surface-3)] rounded-lg px-3 py-2 text-[15px] outline-none"
                        aria-label="Editar mensagem privada"
                        autoFocus
                      />
                      <button type="submit" className={`${btnPrimary} text-[11px] px-2 py-1`} disabled={editPvMut.isPending}>
                        Salvar
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPvEditingId(null);
                          setPvEditText("");
                        }}
                        className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-[11px]"
                      >
                        <IconClose className="w-4 h-4" />
                      </button>
                    </form>
                  ) : (
                    <>
                      {m.text && (
                        <span className="text-[var(--text)]">
                          <MessageText text={m.text} memberNames={[selfBase, baseMemberName(pvTarget?.name ?? "")]} selfBaseName={selfBase} />
                        </span>
                      )}
                      {m.image && (
                        <button type="button" onClick={() => setLightboxImage(m.image)} className="block mt-1" aria-label="Abrir print em tamanho grande">
                          <img src={m.image} alt="Print enviado no PV" className="max-h-40 rounded-lg border border-[var(--border)] object-contain" />
                        </button>
                      )}
                      {m.text && <LinkPreviewCard url={extractFirstLink(m.text)} />}
                      {m.edited && <span className="text-[10px] text-[var(--muted)] italic"> (editada)</span>}
                      {m.reactions.length > 0 && (
                        <span className="flex flex-wrap gap-1 mt-1">
                          {m.reactions.map((r) => (
                            <button
                              key={r.emoji}
                              type="button"
                              title={r.users.join(", ")}
                              onClick={() => toggleReactionMut.mutate({ kind: "pv", messageId: m.id, emoji: r.emoji })}
                              className={`h-6 min-h-0 px-1.5 rounded-lg border text-sm ${r.reactedByMe ? "bg-[var(--accent)]/20 border-[var(--accent)] text-[var(--accent-soft)]" : "bg-[var(--surface-2)] border-transparent hover:border-[var(--border-strong)]"}`}
                            >
                              {r.emoji} {r.count}
                            </button>
                          ))}
                        </span>
                      )}
                    </>
                  )}
                  {pvConfirmingDeleteId === m.id && (
                    <span className="flex items-center gap-1.5 mt-1 text-[11px]">
                      Apagar?
                      <button type="button" onClick={() => deletePvMut.mutate(m.id)} className="px-2 py-0.5 rounded bg-[var(--danger)] hover:bg-[var(--danger-hover)] text-white font-semibold">
                        Apagar
                      </button>
                      <button type="button" onClick={() => setPvConfirmingDeleteId(null)} className="px-2 py-0.5 rounded bg-white/5 hover:bg-white/10">
                        Cancelar
                      </button>
                    </span>
                  )}
                  {pvReactPickerFor === m.id && (
                    <span className="flex gap-1 mt-1">
                      {REACTION_EMOJIS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          aria-label={`Reagir com ${emoji}`}
                          onClick={() => {
                            toggleReactionMut.mutate({ kind: "pv", messageId: m.id, emoji });
                            setPvReactPickerFor(null);
                          }}
                          className="px-1 py-0.5 rounded bg-white/5 hover:bg-white/10 text-sm"
                        >
                          {emoji}
                        </button>
                      ))}
                    </span>
                  )}
                  </div>
                </div>
                </div>
              );
            })}
            <div ref={pvEndRef} />
          </div>
          {pvReplyTo && (
            <div className="px-3 pt-2 flex items-center gap-2 text-[11px] text-[var(--dim)] bg-[var(--surface)]">
              <span className="truncate">
                Respondendo a <strong className="text-[var(--heading)]">{baseMemberName(pvReplyTo.senderName)}</strong>: {pvReplyTo.text || "Print"}
              </span>
              <button type="button" onClick={() => setPvReplyTo(null)} aria-label="Cancelar resposta" className="shrink-0 px-1 py-0.5 rounded bg-white/5 hover:bg-white/10">
                <IconClose className="w-4 h-4" />
              </button>
            </div>
          )}
          {pvImage && (
            <div className="px-3 pt-2 flex items-center gap-2 bg-[var(--surface)]">
              <img src={pvImage} alt="Print anexado no PV" className="h-12 rounded border border-[var(--border)] object-contain" />
              <span className="text-[11px] text-[var(--dim)] truncate flex-1">{pvImageName}</span>
              <button
                type="button"
                onClick={() => {
                  setPvImage(null);
                  setPvImageName("");
                }}
                className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/10 text-[11px]"
              >
                <IconClose className="w-4 h-4" />
              </button>
            </div>
          )}
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              if (!pvDraft.get().trim() && !pvImage) {
                setPvError("Escreva uma mensagem privada ou anexe um print.");
                return;
              }
              setPvError("");
              submitPv();
            }}
            className="mx-4 mb-4 mt-1 shrink-0 min-h-11 px-2 rounded-lg bg-[var(--surface-3)] flex items-center gap-1.5"
          >
            <input
              ref={pvImageInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              aria-label="Anexar print no PV"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                void handlePvImageFile(f);
              }}
            />
            <button type="button" onClick={() => pvImageInputRef.current?.click()} title="Anexar imagem (ou cole com Ctrl+V, ou arraste para cá)" aria-label="Anexar print no PV" className="w-9 h-9 min-h-0 flex items-center justify-center text-[var(--dim)] hover:text-[var(--text)]">
              <IconPlusCircle className="w-6 h-6" />
            </button>
            <WithDraft draft={pvDraft}>
            {(pvText) => (
            <textarea
              name="text"
              maxLength={2000}
              rows={1}
              value={pvText}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
              onChange={(e) => {
                setPvText(e.target.value);
                if (pvError) setPvError("");
              }}
              onPaste={(e) => {
                const file = Array.from(e.clipboardData.files).find((f) => f.type.startsWith("image/"));
                if (!file) return;
                e.preventDefault();
                void handlePvImageFile(file);
              }}
              placeholder={`Conversar com ${baseMemberName(pvTarget.name)}`}
              aria-label="Mensagem privada"
              className="flex-1 min-w-0 bg-transparent px-1 py-2.5 text-base leading-[22px] placeholder:text-[var(--muted)] outline-none resize-none max-h-32 [field-sizing:content]"
            />
            )}
            </WithDraft>
            <button type="submit" title="Enviar" aria-label="Enviar mensagem privada" className="w-9 h-9 min-h-0 flex items-center justify-center text-[var(--dim)] hover:text-[var(--accent-soft)]">
              <IconSend />
            </button>
          </form>
          {pvError && <p className="text-xs text-rose-300 px-4 pb-3">{pvError}</p>}
        </section>
        {pvProfileOpen && (
          <aside className="w-[310px] shrink-0 bg-[var(--panel)] overflow-y-auto custom-scroll hidden lg:block" aria-label={`Perfil de ${baseMemberName(pvTarget.name)}`}>
            {pvTarget.bannerUrl ? <ProfileBanner bannerId={pvTarget.bannerUrl} className="w-full h-28 object-cover" /> : <div className="w-full h-28 bg-[var(--accent)]" aria-hidden="true" />}
            <div className="p-4">
              <span className="relative inline-flex -mt-12 rounded-full ring-[6px] ring-[var(--panel)] bg-[var(--panel)] [--surface-2:var(--panel)]">
                <AvatarBadge avatarUrl={pvTarget.avatarUrl} userId={pvTarget.userId ?? pvTarget.id} big round status={pvTarget.status} />
              </span>
              <h3 className="text-xl font-bold mt-2 text-[var(--heading)]" style={nameStyleCss(parseNameStyle(pvTarget.nameStyle))}>{baseMemberName(pvTarget.name)}</h3>
              {pvTarget.statusText && <p className="text-sm text-[var(--dim)] mt-0.5">{pvTarget.statusText}</p>}
              <div className="mt-4 p-3 rounded-lg bg-[var(--field)] space-y-3">
                {pvTarget.about && (
                  <div>
                    <p className="text-xs font-bold text-[var(--heading)]">Sobre mim</p>
                    <p className="text-sm mt-1 break-words">{pvTarget.about}</p>
                  </div>
                )}
                <div>
                  <p className="text-xs font-bold text-[var(--heading)]">Status</p>
                  <p className="text-sm mt-1">{pvTarget.status === "online" ? "Online" : pvTarget.status === "idle" ? "Ausente" : pvTarget.status === "dnd" ? "Não perturbe" : "Offline"}</p>
                </div>
              </div>
            </div>
          </aside>
        )}
        </div>
          ) : navMode === "friends" ? (
            <div className="flex flex-1 min-w-0">
            <FriendsCenter
              friends={friendsQuery.data?.friends ?? []}
              incoming={friendRequestsQuery.data?.incoming ?? []}
              outgoing={friendRequestsQuery.data?.outgoing ?? []}
              friendsTab={friendsTab}
              onTab={setFriendsTab}
              addFriendName={addFriendName}
              onAddFriendName={setAddFriendName}
              friendsError={friendsError}
              onAddFriend={() => {
                if (addFriendName.trim()) sendFriendRequestMut.mutate(addFriendName.trim());
              }}
              addPending={sendFriendRequestMut.isPending}
              onRespond={(fromUserId, accept) => respondFriendMut.mutate({ fromUserId, accept })}
              onRemove={(friendUserId) => removeFriendMut.mutate(friendUserId)}
              confirmingRemoveFriend={confirmingRemoveFriend}
              onConfirmRemove={setConfirmingRemoveFriend}
              onOpenPv={(f) => openPv({ id: f.userId, name: f.displayName, isSelf: false, roleIds: [], highestRoleColor: null, temporary: false, userId: f.userId, timeoutUntil: null, bannerUrl: f.bannerUrl ?? null, nameStyle: f.nameStyle ?? null, avatarUrl: f.avatarUrl ?? null, presence: null, verificationCode: null, note: null, friendNickname: null, baseName: f.displayName, status: (f.status ?? "offline") as Member["status"], statusText: f.statusText ?? null, about: null, rulesAccepted: false, verified: false })}
              onNewGroupDm={() => setNewGroupDmOpen(true)}
            />
            {/* Painel direito "Ativo agora" (1.0.16 — PACOTE 8, igual ao
                do Discord): cartões de quem está em voz, com avatares —
                dados reais da presença de voz dos grupos. */}
            <aside className="w-[340px] shrink-0 bg-[var(--surface)] border-l border-[var(--border)] overflow-hidden flex flex-col min-h-0" aria-label="Ativo agora">
              <div className="px-4 pt-4 pb-2 shrink-0">
                <h2 className="font-bold text-xl text-[var(--heading)]">Ativo agora</h2>
              </div>
              <div className="flex-1 overflow-y-auto custom-scroll p-3 space-y-2 min-h-0">
                {(() => {
                  const inVoiceFriends = (friendsQuery.data?.friends ?? []).filter((f) => f.inVoice);
                  if (inVoiceFriends.length === 0) {
                    return <p className="text-sm text-[var(--dim)] text-center pt-4">Nenhum amigo em voz agora. Quando alguém entrar num canal, aparece aqui.</p>;
                  }
                  return inVoiceFriends.map((f) => {
                    let where: string | null = null;
                    for (const g of state?.groups ?? []) {
                      for (const r of g.rooms) {
                        if (r.voice.some((v) => v.displayName === f.displayName)) {
                          where = `${g.name}, ${r.name}`;
                          break;
                        }
                      }
                      if (where) break;
                    }
                    const fSrc = resolveAvatarUrl(f.avatarUrl) ?? defaultAvatarUrlForUser(f.userId);
                    return (
                      <div key={f.userId} className="p-3 rounded-lg bg-[var(--surface-2)]">
                        <div className="flex items-center gap-2">
                          <span className="relative w-9 h-9 rounded-full shrink-0">
                            {fSrc ? (
                              <img src={fSrc} alt="" className="w-9 h-9 rounded-full object-cover" />
                            ) : (
                              <span className="w-9 h-9 rounded-full bg-[var(--accent)] text-[var(--accent-ink)] flex items-center justify-center font-bold">
                                {f.displayName.charAt(0).toUpperCase()}
                              </span>
                            )}
                            <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-[var(--surface-2)] bg-[var(--ok)]" title="Online" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-bold truncate">{f.displayName}</p>
                            <p className="text-[11px] text-[var(--dim)] truncate">Em um canal de voz</p>
                          </div>
                        </div>
                        {where && <p className="text-[11px] text-[var(--dim)] mt-1.5 truncate">{where}</p>}
                        <button type="button" onClick={() => openPv({ id: f.userId, name: f.displayName, isSelf: false, roleIds: [], highestRoleColor: null, temporary: false, userId: f.userId, timeoutUntil: null, bannerUrl: f.bannerUrl ?? null, nameStyle: f.nameStyle ?? null, avatarUrl: f.avatarUrl ?? null, presence: null, verificationCode: null, note: null, friendNickname: null, baseName: f.displayName, status: (f.status ?? "offline") as Member["status"], statusText: f.statusText ?? null, about: null, rulesAccepted: false, verified: false })} className={`${btnPrimary} text-xs px-3 py-1.5 mt-2 w-full`}>
                          Mandar mensagem
                        </button>
                      </div>
                    );
                  });
                })()}
              </div>
            </aside>
            </div>
          ) : (
          <section className="bg-[var(--surface)] overflow-hidden flex flex-col min-h-0 relative flex-1 min-w-0" aria-label="Sala ativa">
            {view === "voice" ? (
              renderCallView()
            ) : (
              <>
            {/* Cabeçalho do canal: nome, tópico e os painéis (tópicos,
                notificações, fixadas, membros, busca). */}
            <div className="px-4 border-b border-[var(--line)] shadow-sm shrink-0 relative [&>*:not(:first-child)]:mb-2.5">
              <div className="h-12 flex items-center gap-2">
                {room.type === "stage" ? <IconStage className="w-6 h-6 text-[var(--muted)]" /> : room.type === "voice" ? <IconSpeaker className="w-6 h-6 text-[var(--muted)]" /> : <IconHash className="w-6 h-6 text-[var(--muted)]" />}
                <h2 className="font-semibold text-base text-[var(--heading)] truncate min-w-0 shrink-0 max-w-[45%]">{room.name}</h2>
                {room.topic && (
                  <>
                    <span className="w-px h-6 bg-[var(--border)] mx-1 shrink-0" aria-hidden="true" />
                    <p className="text-sm text-[var(--dim)] truncate min-w-0" title={room.topic}>{room.topic}</p>
                  </>
                )}
                <div className="ml-auto flex items-center gap-1 shrink-0">
                  {/* Tópicos (1.0.16 — Pacote 7, igual ao Discord): abre o
                      painel de tópicos — o CONTEÚDO é o Pacote 8; aqui o
                      botão abre o painel com o estado honesto atual. */}
                  <button
                    type="button"
                    onClick={() => { const next = !topicsOpen; closeHeaderPanels(); setTopicsOpen(next); }}
                    aria-expanded={topicsOpen}
                    title="Tópicos"
                    aria-label="Tópicos"
                    className={`relative w-8 h-8 min-h-0 rounded flex items-center justify-center ${topicsOpen ? "text-white" : "text-[var(--dim)] hover:text-[var(--text)]"}`}
                  >
                    <IconThread />
                  </button>
                  {/* Config. de notificação do canal (Pacote 7): silenciar
                      o canal + nível do grupo; embaixo, a central de
                      notificações pendentes (1.0.6 — chamadas e pedidos
                      de transmissão), que morava neste mesmo sino. */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => { const next = !channelNotifOpen; closeHeaderPanels(); setChannelNotifOpen(next); }}
                      aria-expanded={channelNotifOpen}
                      aria-label="Config. de notificação"
                      title="Config. de notificação"
                      className={`relative w-8 h-8 min-h-0 rounded flex items-center justify-center ${channelNotifOpen ? "text-white" : "text-[var(--dim)] hover:text-[var(--text)]"}`}
                    >
                      {room.muted ? <IconBellOff /> : <IconBell />}
                      {pendingNotifications.length > 0 && (
                        <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-[var(--danger)] text-white text-[10px] font-bold flex items-center justify-center">
                          {pendingNotifications.length}
                        </span>
                      )}
                    </button>
                    {channelNotifOpen && (
                      <>
                        <button type="button" aria-label="Fechar notificações" className="fixed inset-0 z-40 cursor-default" onClick={() => setChannelNotifOpen(false)} />
                        <div className="absolute right-0 top-full mt-2 z-50 w-80 rounded-xl bg-[var(--surface-2)] border border-[var(--border-strong)] shadow-2xl p-2">
                          <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Notificações de #{room.name}</p>
                          <button
                            type="button"
                            onClick={() => setRoomMutedMut.mutate({ roomId: room.id, muted: !(room.muted ?? false) })}
                            disabled={setRoomMutedMut.isPending}
                            className="w-full text-left px-2.5 py-2 rounded-lg text-xs hover:bg-white/5 disabled:opacity-50"
                          >
                            {room.muted ? "Ativar notificações deste canal" : "Silenciar este canal"}
                          </button>
                          <p className="px-2 pt-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Nível do grupo ({group.name})</p>
                          <div role="group" aria-label="Nível de notificação do grupo" className="px-1 py-1 space-y-0.5">
                            {([
                              ["all", "Todas as mensagens"],
                              ["mentions", "Somente menções"],
                              ["none", "Nada"],
                            ] as const).map(([level, label]) => (
                              <button
                                key={level}
                                type="button"
                                onClick={() => setGroupNotificationsMut.mutate({ groupId: group.id, level })}
                                className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs hover:bg-white/5"
                              >
                                {label}
                                {(group.mySettings?.notifications ?? "all") === level ? " ✓" : ""}
                              </button>
                            ))}
                          </div>
                          <p className="px-2 py-1 text-[11px] text-[var(--dim)]">O FinFo ainda não tem nível por canal — o nível acima vale para o grupo todo.</p>
                          <div className="border-t border-[var(--border)] my-1" />
                          <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Pendentes</p>
{pendingNotifications.length === 0 ? (
                              <p className="px-2 py-2 text-xs text-[var(--dim)]">Nenhuma notificação pendente.</p>
                            ) : (
                              <div className="space-y-1 max-h-80 overflow-y-auto custom-scroll">
                                {pendingNotifications.map((n) => {
                                  const p = parseNotificationPayload(n.payload);
                                  const label =
                                    n.kind === "call-invite"
                                      ? `📞 Chamada de ${p.fromName ?? "alguém"}`
                                      : n.kind === "stream-request"
                                        ? `🖥️ ${p.fromName ?? "Alguém"} pediu para você transmitir`
                                        : `🔔 ${n.kind}`;
                                  return (
                                    <div key={n.id} className="px-2 py-2 rounded-lg bg-white/5 border border-[var(--border)]">
                                      <p className="text-xs font-semibold">{label}</p>
                                      <p className="text-[11px] text-[var(--dim)] mt-0.5">{formatMessageTime(typeof n.createdAt === "number" ? new Date(n.createdAt).toISOString() : (n.createdAt as string | null | undefined), "")}</p>
                                      <div className="flex gap-1.5 mt-2 flex-wrap">
                                        {n.kind === "call-invite" && p.callId && p.fromUserId ? (
                                          <>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setChannelNotifOpen(false);
                                                void acceptCall(p.callId as string, p.fromUserId as string, p.fromName ?? "Alguém", n.id);
                                              }}
                                              className="px-2.5 py-1 rounded-lg bg-[var(--accent)] hover:opacity-90 text-[var(--accent-ink)] text-xs font-bold"
                                            >
                                              Aceitar
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setChannelNotifOpen(false);
                                                void declineCall(p.callId as string, n.id);
                                              }}
                                              className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-xs"
                                            >
                                              Recusar
                                            </button>
                                          </>
                                        ) : n.kind === "stream-request" ? (
                                          <>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setChannelNotifOpen(false);
                                                void acceptStreamRequest(n.id);
                                              }}
                                              className="px-2.5 py-1 rounded-lg bg-[var(--accent)] hover:opacity-90 text-[var(--accent-ink)] text-xs font-bold"
                                            >
                                              Aceitar e transmitir
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setChannelNotifOpen(false);
                                                void declineStreamRequest(n.id);
                                              }}
                                              className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-xs"
                                            >
                                              Recusar
                                            </button>
                                          </>
                                        ) : (
                                          <button
                                            type="button"
                                            onClick={() => dismissNotificationMut.mutate({ notificationId: n.id })}
                                            className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-xs"
                                          >
                                            Dispensar
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                        </div>
                      </>
                    )}
                  </div>
                  {/* Mensagens fixadas (Pacote 7): ponto azul de novidade
                      quando há fixadas; abre o painel (listPinned). */}
                  <button
                    type="button"
                    onClick={() => { const next = !pinnedOpen; closeHeaderPanels(); setPinnedOpen(next); }}
                    aria-expanded={pinnedOpen}
                    title="Ver mensagens fixadas da sala"
                    aria-label="Ver mensagens fixadas da sala"
                    className={`relative w-8 h-8 min-h-0 rounded flex items-center justify-center ${pinnedOpen ? "text-white" : "text-[var(--dim)] hover:text-[var(--text)]"}`}
                  >
                    <IconPin />
                    {(pinnedQuery.data?.messages.length ?? 0) > 0 && (
                      <span className="absolute top-0.5 right-0.5 w-2 h-2 rounded-full bg-[var(--danger)] ring-2 ring-[var(--surface)]" title="Há mensagens fixadas" />
                    )}
                  </button>
                  {/* Ocultar lista de membros (Pacote 7). */}
                  <button
                    type="button"
                    onClick={() => setMembersOpen((v) => !v)}
                    aria-expanded={membersOpen}
                    title={membersOpen ? "Esconder membros" : "Mostrar membros"}
                    aria-label={membersOpen ? "Esconder painel de membros" : "Mostrar painel de membros"}
                    className={`relative w-8 h-8 min-h-0 rounded flex items-center justify-center ${membersOpen ? "text-white" : "text-[var(--dim)] hover:text-[var(--text)]"}`}
                  >
                    <IconFriends />
                  </button>
                  {/* Buscar <servidor> (Pacote 7): caixa no cabeçalho, como
                      no Discord. Os FILTROS são o Pacote 8 — aqui a busca
                      é textual (searchMessages). */}
                  <div className="relative">
                    <IconSearch className="absolute right-2 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--muted)] pointer-events-none" />
                    <input
                      value={chatSearch}
                      onChange={(e) => { setChatSearch(e.target.value); setSearchResults(null); setChatSearchOpen(true); setTopicsOpen(false); setPinnedOpen(false); setChannelNotifOpen(false); }}
                      onKeyDown={(e) => { if (e.key === "Enter") void doChatSearch(); }}
                      placeholder={`Buscar ${group.name}`}
                      aria-label={`Buscar em ${group.name}`}
                      className="w-36 focus:w-56 transition-[width] h-7 min-h-0 bg-[var(--field)] rounded pl-2 pr-7 text-sm outline-none placeholder:text-[var(--muted)]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setChatMenuOpen((v) => !v)}
                    aria-expanded={chatMenuOpen}
                    title="Opções da sala"
                    aria-label="Opções da sala"
                    className={`relative w-8 h-8 min-h-0 rounded flex items-center justify-center ${chatMenuOpen ? "text-white" : "text-[var(--dim)] hover:text-[var(--text)]"}`}
                  >
                    <IconDots />
                  </button>
                </div>
              </div>
              {chatMenuOpen && (
                <>
                  <button type="button" aria-label="Fechar menu da sala" onClick={() => setChatMenuOpen(false)} className="fixed inset-0 z-40 cursor-default" tabIndex={-1} />
                  <div className="absolute right-3 top-11 z-50 w-64 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-2)] shadow-2xl p-1.5">
                    <button
                      type="button"
                      onClick={() => { setChatMenuOpen(false); setEditingRoomId(room.id); setModal("room"); }}
                      className="w-full text-left px-2.5 py-2 rounded-lg text-xs hover:bg-white/5"
                    >
                      Editar sala
                    </button>
                    <button
                      type="button"
                      onClick={() => { setChatMenuOpen(false); setChatSearchOpen(true); }}
                      className="w-full text-left px-2.5 py-2 rounded-lg text-xs hover:bg-white/5"
                    >
                      Buscar no chat
                    </button>
                    <div className="border-t border-[var(--border)] my-1" />
                    <p className="px-2.5 py-1.5 text-[11px] text-[var(--dim)] leading-relaxed">
                      {room.isPrivate ? "Canal privado: o acesso vem dos cargos e membros nas permissões do canal" : "Acesso livre no grupo"}
                    </p>
                  </div>
                </>
              )}
              {chatSearchOpen && (
                <div className="rounded-lg border border-[var(--border)] bg-black/40 px-3 py-2" aria-label="Busca no chat">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-[var(--dim)] truncate">
                      {chatSearch.trim()
                        ? <>Buscando por “{chatSearch}” em #{room.name}…</>
                        : "Digite na caixa “Buscar” do cabeçalho para procurar mensagens neste grupo."}
                    </p>
                    <span className="flex gap-1.5 shrink-0">
                      {chatSearch.trim() && (
                        <button type="button" onClick={() => void doChatSearch()} className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-[var(--border)] text-xs">
                          Buscar
                        </button>
                      )}
                      <button type="button" onClick={() => { setSearchResults(null); setChatSearch(""); setChatSearchOpen(false); }} aria-label="Fechar busca" className="px-2 py-1 rounded-lg text-xs text-[var(--dim)] hover:text-white">
                        ✕
                      </button>
                    </span>
                  </div>
                  <div className="mt-2">
                    <button
                      type="button"
                      onClick={() => setSearchFiltersOpen((v) => !v)}
                      aria-expanded={searchFiltersOpen}
                      className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-[var(--border)] text-xs font-semibold"
                    >
                      {searchFiltersOpen ? "▾ Filtros" : "▸ Filtros"}
                    </button>
                    {searchFiltersOpen && (
                      <div className="mt-2 grid grid-cols-2 gap-2 text-xs" aria-label="Filtros da busca">
                        <label className="block">
                          <span className="block text-[11px] text-[var(--dim)] mb-0.5">De um usuário específico — de:</span>
                          <select value={searchFilters.fromUserId} onChange={(e) => setSearchFilters((f) => ({ ...f, fromUserId: e.target.value }))} className={inputCls} aria-label="Filtrar por autor">
                            <option value="">Qualquer autor</option>
                            {group.members.map((m) => (
                              <option key={m.userId ?? m.id} value={m.userId ?? ""}>{baseMemberName(m.name)}</option>
                            ))}
                          </select>
                        </label>
                        <label className="block">
                          <span className="block text-[11px] text-[var(--dim)] mb-0.5">Enviado em um canal específico — em:</span>
                          <select value={searchFilters.inRoomId} onChange={(e) => setSearchFilters((f) => ({ ...f, inRoomId: e.target.value }))} className={inputCls} aria-label="Filtrar por canal">
                            <option value="">Este canal</option>
                            {group.rooms.filter((r) => r.type !== "voice").map((r) => (
                              <option key={r.id} value={r.id}>#{r.name}</option>
                            ))}
                          </select>
                        </label>
                        <label className="block">
                          <span className="block text-[11px] text-[var(--dim)] mb-0.5">Inclui um tipo específico de dados — tem:</span>
                          <select value={searchFilters.has} onChange={(e) => setSearchFilters((f) => ({ ...f, has: e.target.value as SearchFilters["has"] }))} className={inputCls} aria-label="Filtrar por tipo de conteúdo">
                            <option value="">Qualquer conteúdo</option>
                            <option value="link">Link</option>
                            <option value="attachment">Anexo</option>
                            <option value="file">Arquivo</option>
                          </select>
                        </label>
                        <label className="block">
                          <span className="block text-[11px] text-[var(--dim)] mb-0.5">Menciona um usuário específico — menciona:</span>
                          <select value={searchFilters.mentionsUserId} onChange={(e) => setSearchFilters((f) => ({ ...f, mentionsUserId: e.target.value }))} className={inputCls} aria-label="Filtrar por menção">
                            <option value="">Ninguém em especial</option>
                            {group.members.map((m) => (
                              <option key={m.userId ?? m.id} value={m.userId ?? ""}>{baseMemberName(m.name)}</option>
                            ))}
                          </select>
                        </label>
                        <label className="block">
                          <span className="block text-[11px] text-[var(--dim)] mb-0.5">Depois de (data):</span>
                          <input type="date" value={searchFilters.after} onChange={(e) => setSearchFilters((f) => ({ ...f, after: e.target.value }))} className={inputCls} aria-label="Mensagens depois de" />
                        </label>
                        <label className="block">
                          <span className="block text-[11px] text-[var(--dim)] mb-0.5">Antes de (data):</span>
                          <input type="date" value={searchFilters.before} onChange={(e) => setSearchFilters((f) => ({ ...f, before: e.target.value }))} className={inputCls} aria-label="Mensagens antes de" />
                        </label>
                        <label className="block">
                          <span className="block text-[11px] text-[var(--dim)] mb-0.5">Tipo de autor:</span>
                          <select value={searchFilters.authorType} onChange={(e) => setSearchFilters((f) => ({ ...f, authorType: e.target.value as SearchFilters["authorType"] }))} className={inputCls} aria-label="Filtrar por tipo de autor">
                            <option value="">Todos</option>
                            <option value="user">Usuário</option>
                            <option value="bot">Bot / sistema</option>
                          </select>
                        </label>
                        <div className="flex items-end gap-1.5">
                          <button type="button" onClick={() => { setSearchFilters(EMPTY_SEARCH_FILTERS); }} className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-[var(--border)] text-xs">
                            Limpar filtros
                          </button>
                          <button type="button" onClick={() => void doChatSearch()} className={btnPrimary}>Buscar</button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
              {searchResults && (
                <div className="rounded-lg border border-[var(--border)] bg-black/40 max-h-48 overflow-y-auto custom-scroll" aria-label="Resultados da busca">
                  {searchResults.length === 0 ? (
                    <p className="text-xs text-[var(--dim)] px-3 py-2">Nada encontrado para “{chatSearch}”.</p>
                  ) : (
                    searchResults.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => {
                          setSearchResults(null);
                          jumpToMessage(r.id);
                        }}
                        className="w-full text-left px-3 py-2 text-xs hover:bg-white/5 border-b border-[var(--border)] last:border-0"
                      >
                        <span className="font-semibold">{baseMemberName(r.senderName)}</span>
                        <span className="text-[var(--dim)]"> · {r.roomName ? `#${r.roomName} · ` : ""}{formatMessageTime(r.createdAt, r.time)}</span>
                        <span className="block text-zinc-300 truncate">{r.text || "📷 Print"}</span>
                      </button>
                    ))
                  )}
                </div>
              )}

              {/* Painel da Activity aberta (Fase 4): a página da atividade
                  num iframe; a ponte postMessage com ela está no efeito
                  "Ponte postMessage" acima. Fechar limpa a presença. */}
              {activeActivity && allowed && (
                <div className="rounded-xl border border-[var(--border)] bg-black/40 overflow-hidden shrink-0">
                  <div className="px-3 py-2 flex items-center justify-between gap-2 bg-[var(--surface-2)]/80 border-b border-[var(--border)]">
                    <span className="text-xs font-bold truncate">
                      🎮 {activeActivity.name} <span className="text-[var(--dim)] font-normal">— {activeActivity.appName}</span>
                    </span>
                    <button type="button" onClick={closeActivity} className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-xs shrink-0" aria-label="Fechar atividade">
                      ✕ Fechar
                    </button>
                  </div>
                  <iframe
                    ref={activityFrameRef}
                    src={activeActivity.url}
                    title={activeActivity.name}
                    sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
                    className="w-full h-[420px] bg-zinc-950 block"
                  />
                </div>
              )}

              {allowed && voice.micError && !inThisRoomVoice && (
                <div role="alert" className="rounded-lg px-3 py-2.5 bg-rose-500/10 border border-rose-500/40 text-xs text-rose-100 flex items-start justify-between gap-3">
                  <div className="leading-relaxed min-w-0">
                    <p>
                      <strong>🎙️ O microfone não ativou.</strong> {voice.micError}
                    </p>
                    {voice.micDetail && <p className="mono text-[11px] text-rose-300/80 mt-1.5 break-words">{voice.micDetail}</p>}
                    {voice.micDevices.length > 1 && (
                      <div className="flex items-center gap-2 mt-2 flex-wrap">
                        <button
                          type="button"
                          onClick={() => openSettings("voice")}
                          className="px-2.5 py-1.5 rounded bg-white/5 hover:bg-white/10 border border-rose-500/30 text-xs font-semibold text-rose-100"
                        >
                          ⚙️ Trocar microfone em Configurações → Voz e Vídeo
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => joinVoiceRoom(room.id)}
                      disabled={voice.joining}
                      className="px-2.5 py-1.5 rounded bg-[var(--danger)] hover:bg-[var(--danger-hover)] text-white font-semibold disabled:opacity-50"
                    >
                      Tentar de novo
                    </button>
                    <button
                      type="button"
                      onClick={voice.clearMicError}
                      aria-label="Fechar aviso do microfone"
                      className="px-2 py-1.5 rounded bg-white/5 hover:bg-white/10 text-rose-200"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              )}

              {allowed && voice.audioBlocked && inThisRoomVoice && (
                <div role="alert" className="rounded-lg px-3 py-2.5 bg-amber-500/10 border border-amber-500/40 text-xs text-amber-100 flex items-start justify-between gap-3">
                  <p className="leading-relaxed">
                    <strong>🔇 O navegador bloqueou o áudio da voz.</strong> Você pode estar sem ouvir os outros. Clique em liberar o som (ou clique em qualquer lugar da tela).
                  </p>
                  <button
                    type="button"
                    onClick={() => voice.resumeRemoteAudio()}
                    className="px-2.5 py-1.5 rounded bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold shrink-0"
                  >
                    🔊 Liberar som
                  </button>
                </div>
              )}

            </div>

            {/* Banner de segurança (art. 30 — Pacote 3): atividade
                incomum ou pausa ativa, só para quem pode moderar. */}
            <SecurityBanner
              group={group}
              token={sessionToken ?? ""}
              onOpenSecurity={() => {
                setServerSettingsGroup(group);
                setServerSettingsTab("security");
              }}
            />

            {/* Canal privado sem Ver canal (não deveria aparecer na
                lista — o servidor filtra; tela de segurança). */}
            {!allowed ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                <div className="w-14 h-14 rounded-2xl bg-white/5 border border-[var(--border)] flex items-center justify-center text-2xl mb-3">🔒</div>
                <h3 className="text-lg font-bold">Canal privado</h3>
                <p className="text-sm text-[var(--dim)] max-w-md mt-1.5">
                  Você não tem permissão para ver este canal. Peça a um administrador para liberar seu cargo ou você em Editar canal &gt; Permissões.
                </p>
              </div>
            ) : (
              <>
                {topicsOpen && (
                  <div className="shrink-0 border-b border-[var(--border)] bg-black/25 px-4 py-2 max-h-80 overflow-y-auto custom-scroll" aria-label="Tópicos">
                    <div className="flex items-center gap-2">
                      <p className="text-xs font-bold flex-1">📑 Tópicos</p>
                      <button
                        type="button"
                        onClick={() => setThreadCreateOpen((v) => !v)}
                        aria-expanded={threadCreateOpen}
                        className="px-2.5 py-1 rounded-lg bg-[var(--accent)] hover:opacity-90 text-[var(--accent-ink)] text-xs font-bold"
                      >
                        Criar
                      </button>
                      <button type="button" onClick={() => setTopicsOpen(false)} aria-label="Fechar tópicos" className="text-[var(--dim)] hover:text-white text-xs px-1">
                        ✕
                      </button>
                    </div>
                    {threadCreateOpen ? (
                      <div className="mt-2 space-y-2 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-2.5" aria-label="Novo tópico">
                        <p className="text-xs font-bold">Novo tópico</p>
                        <input
                          value={threadName}
                          onChange={(e) => setThreadName(e.target.value)}
                          type="text"
                          placeholder="Nome do tópico"
                          aria-label="Nome do tópico"
                          maxLength={100}
                          autoFocus
                          className={inputCls}
                        />
                        <label className="flex items-start gap-2 text-xs text-[var(--dim)]">
                          <input type="checkbox" checked={threadPrivate} onChange={(e) => setThreadPrivate(e.target.checked)} className="mt-0.5" />
                          <span><strong className="text-white">Tópico particular</strong> — apenas moderadores e usuários convidados podem ver.</span>
                        </label>
                        <textarea
                          value={threadFirstMsg}
                          onChange={(e) => setThreadFirstMsg(e.target.value)}
                          rows={2}
                          placeholder="Digite uma mensagem para começar a conversa!"
                          aria-label="Mensagem para começar a conversa"
                          className={inputCls}
                        />
                        <div className="flex items-center gap-1">
                          <span className="text-[11px] text-[var(--dim)] mr-1">Adicionar emoji:</span>
                          {["😀", "🎉", "❤️", "🔥", "👀"].map((em) => (
                            <button key={em} type="button" aria-label={`Adicionar emoji ${em}`} onClick={() => setThreadFirstMsg((v) => `${v}${em}`)} className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/10 text-sm">
                              {em}
                            </button>
                          ))}
                        </div>
                        <div className="flex gap-2 justify-end">
                          <button type="button" onClick={() => setThreadCreateOpen(false)} className={btnGhost}>Cancelar</button>
                          <button
                            type="button"
                            disabled={createThreadMut.isPending || !threadName.trim()}
                            onClick={() => createThreadMut.mutate({ name: threadName.trim(), private: threadPrivate, firstMessage: threadFirstMsg })}
                            className={btnPrimary}
                          >
                            Criar tópico
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <input
                          value={topicsSearch}
                          onChange={(e) => setTopicsSearch(e.target.value)}
                          type="text"
                          placeholder="Procurar nome do tópico"
                          aria-label="Procurar nome do tópico"
                          className={`${inputCls} mt-2`}
                        />
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)] mt-2 mb-1">Tópicos antigos</p>
                        {threadsQuery.isPending && <p className="text-xs text-[var(--dim)] py-1.5">Carregando tópicos…</p>}
                        {threadsQuery.data && threadsQuery.data.threads.filter((t) => !topicsSearch.trim() || t.name.toLowerCase().includes(topicsSearch.trim().toLowerCase())).length === 0 && (
                          <p className="text-xs text-[var(--dim)] py-1.5">Nenhum tópico neste canal ainda. Toque em “Criar” para abrir o primeiro.</p>
                        )}
                        {(threadsQuery.data?.threads ?? [])
                          .filter((t) => !topicsSearch.trim() || t.name.toLowerCase().includes(topicsSearch.trim().toLowerCase()))
                          .map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => { setActiveThread(t); setTopicsOpen(false); }}
                              className="w-full text-left px-2.5 py-2 rounded-lg bg-white/5 border border-[var(--border)] hover:bg-white/10 mt-1"
                            >
                              <span className="flex items-center gap-1.5 text-xs font-bold truncate">
                                {t.private ? "🔒 " : "🧵 "}{t.name}
                              </span>
                              <span className="block text-[11px] text-[var(--dim)] mt-0.5">Iniciada por {baseMemberName(t.createdByName)}</span>
                              <span className="block text-[11px] text-[var(--dim)]">Ativo pela última vez em {formatMessageTime(new Date(t.lastActivityAt).toISOString(), "")}</span>
                              <span className="flex items-center gap-1 mt-1">
                                {t.participantNames.slice(0, 5).map((n) => (
                                  <span key={n} title={n} className="w-5 h-5 rounded-full bg-[var(--accent)]/25 border border-[var(--border)] flex items-center justify-center text-[9px] font-bold">
                                    {n.charAt(0).toUpperCase()}
                                  </span>
                                ))}
                                {t.participantCount > 5 && <span className="text-[10px] text-[var(--dim)]">+{t.participantCount - 5}</span>}
                                {t.participantCount === 0 && <span className="text-[10px] text-[var(--dim)]">Sem participantes</span>}
                              </span>
                            </button>
                          ))}
                      </>
                    )}
                  </div>
                )}
                {pinnedOpen && (
                  <div className="shrink-0 border-b border-[var(--border)] bg-black/25 px-4 py-2 max-h-56 overflow-y-auto custom-scroll" aria-label="Mensagens fixadas">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-bold">📌 Mensagens fixadas ({pinnedQuery.data?.messages.length ?? 0})</p>
                      <button type="button" onClick={() => setPinnedOpen(false)} aria-label="Fechar fixadas" className="text-[var(--dim)] hover:text-white text-xs px-1">
                        ✕
                      </button>
                    </div>
                    {(pinnedQuery.data?.messages ?? []).length === 0 && (
                      <p className="text-xs text-[var(--dim)] py-1.5">Este canal não tem mensagens fixadas... por enquanto. Só quem tem a permissão “Fixar mensagens” fixa pelo menu de botão direito da mensagem.</p>
                    )}
                    {(pinnedQuery.data?.messages ?? []).map((pm) => (
                      <button
                        key={pm.id}
                        type="button"
                        onClick={() => {
                          setPinnedOpen(false);
                          jumpToMessage(pm.id);
                        }}
                        className="w-full text-left px-2 py-1.5 text-xs hover:bg-white/5 rounded-lg"
                      >
                        <span className="font-semibold">{baseMemberName(pm.senderName)}</span>
                        <span className="text-[var(--dim)]"> · {formatMessageTime(pm.createdAt, pm.time)}</span>
                        <span className="block text-zinc-300 truncate">{pm.text || "📷 Print"}</span>
                      </button>
                    ))}
                  </div>
                )}
                {/* Tópico aberto (1.0.16 — PACOTE 8): painel sobre a
                    direita do chat, como o do Discord — mensagens do
                    tópico + envio dentro dele. */}
                {activeThread && (
                  <div className="absolute inset-y-0 right-0 z-30 w-[420px] max-w-full bg-[var(--surface)] border-l border-[var(--border-strong)] shadow-2xl flex flex-col" aria-label={`Tópico ${activeThread.name}`}>
                    <div className="px-3 py-2.5 border-b border-[var(--border)] flex items-center gap-2 shrink-0">
                      <button type="button" onClick={() => setActiveThread(null)} aria-label="Voltar ao chat" className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-xs">← Voltar</button>
                      <span className="text-base" aria-hidden="true">🧵</span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold truncate">{activeThread.name}</p>
                        <p className="text-[11px] text-[var(--dim)] truncate">Iniciada por {baseMemberName(activeThread.createdByName)}{activeThread.private ? " · 🔒 Tópico particular" : ""}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => archiveThreadMut.mutate({ threadId: activeThread.id, archived: !activeThread.archived })}
                        disabled={archiveThreadMut.isPending}
                        className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-xs shrink-0"
                      >
                        {activeThread.archived ? "Reabrir" : "📥 Arquivar"}
                      </button>
                      <button type="button" onClick={() => setActiveThread(null)} aria-label="Fechar tópico" className="text-[var(--dim)] hover:text-white text-xs px-1 shrink-0">✕</button>
                    </div>
                    <div className="flex-1 overflow-y-auto custom-scroll px-3 py-2 space-y-3 min-h-0">
                      {threadMessagesQuery.isPending && <p className="text-xs text-[var(--dim)] py-2">Carregando mensagens do tópico…</p>}
                      {(threadMessagesQuery.data?.messages ?? []).length === 0 && !threadMessagesQuery.isPending && (
                        <p className="text-xs text-[var(--dim)] py-2">Nenhuma mensagem neste tópico ainda. Seja a primeira pessoa a falar!</p>
                      )}
                      {(threadMessagesQuery.data?.messages ?? []).map((tm) => (
                        <div key={tm.id} className="flex items-start gap-2">
                          <span className="w-7 h-7 rounded-full bg-[var(--surface-3)] flex items-center justify-center text-xs font-bold shrink-0">{baseMemberName(tm.senderName).charAt(0).toUpperCase()}</span>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs">
                              <span className="font-bold">{baseMemberName(tm.senderName)}</span>
                              <span className="text-[var(--muted)] ml-1.5">{formatMessageTime(tm.createdAt, tm.time)}</span>
                            </p>
                            {tm.text && <p className="text-[13px] leading-snug text-zinc-200 break-words mt-0.5">{tm.text}</p>}
                            {tm.image && (
                              <button type="button" onClick={() => setLightboxImage(tm.image)} className="block mt-1" aria-label="Abrir print em tamanho grande">
                                <img src={tm.image} alt="Print enviado no tópico" className="max-h-48 rounded-lg border border-[var(--border)] object-contain" />
                              </button>
                            )}
                            {tm.reactions.length > 0 && (
                              <div className="flex flex-wrap gap-1 mt-1">
                                {tm.reactions.map((r) => (
                                  <button
                                    key={r.emoji}
                                    type="button"
                                    title={`${r.users.join(", ")} — clique para ${r.reactedByMe ? "remover sua reação" : "reagir também"}`}
                                    onClick={() => toggleReactionMut.mutate({ kind: "room", messageId: tm.id, emoji: r.emoji })}
                                    className={`px-1.5 py-0.5 rounded-full border text-[11px] ${r.reactedByMe ? "bg-[var(--accent)]/20 border-[var(--accent)]/50 text-[var(--accent-soft)]" : "bg-white/5 border-[var(--border)] hover:bg-white/10"}`}
                                  >
                                    {r.emoji} {r.count}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                    {activeThread.archived ? (
                      <p className="px-3 py-3 text-xs text-[var(--dim)] border-t border-[var(--border)] shrink-0">📥 Este tópico está arquivado — desarquive para continuar a conversa.</p>
                    ) : (
                      <form
                        className="px-3 py-2.5 border-t border-[var(--border)] flex gap-2 shrink-0"
                        onSubmit={async (e) => {
                          e.preventDefault();
                          const text = threadText.trim();
                          if (!text || !room) return;
                          setThreadText("");
                          try {
                            await api.sendMessage({ groupId: group.id, roomId: room.id, threadId: activeThread.id, text, token: sessionToken ?? "" });
                            void queryClient.invalidateQueries({ queryKey: ["thread-messages", activeThread.id] });
                            void queryClient.invalidateQueries({ queryKey: ["threads", room.id] });
                          } catch (err) { onErr(err); }
                        }}
                      >
                        <input
                          value={threadText}
                          onChange={(e) => setThreadText(e.target.value)}
                          type="text"
                          placeholder={`Enviar mensagem em #${activeThread.name}`}
                          aria-label={`Enviar mensagem no tópico ${activeThread.name}`}
                          className={inputCls}
                        />
                        <button type="submit" disabled={!threadText.trim()} className={btnPrimary}>Enviar</button>
                      </form>
                    )}
                  </div>
                )}
                {/* Faixa de mensagens não lidas (1.0.16 — Pacote 5, igual
                    ao Discord): "N mensagens novas desde HH:MM" + botão
                    "Marcar como lida" (liga no markRoomRead existente).
                    Aparece quando chegam mensagens enquanto estou na
                    sala — entrar na sala já marca como lida. */}
                {allowed && (room.unreadCount ?? 0) > 0 && (
                  <div className="shrink-0 px-4 py-2 bg-[var(--accent)]/10 border-b border-[var(--accent)]/30 flex items-center justify-between gap-3" role="status" aria-label="Mensagens não lidas">
                    <p className="text-xs font-semibold text-[var(--accent-soft)] truncate">
                      {(room.unreadCount ?? 0) >= 101 ? "99+" : room.unreadCount} {(room.unreadCount ?? 0) === 1 ? "mensagem nova" : "mensagens novas"}
                      {room.lastReadAt ? ` desde ${formatMessageTime(new Date(room.lastReadAt).toISOString(), "")}` : ""}
                    </p>
                    <button
                      type="button"
                      onClick={() => markRoomReadMut.mutate({ roomId: room.id })}
                      disabled={markRoomReadMut.isPending}
                      className="px-2.5 py-1 rounded-lg bg-[var(--accent)]/20 hover:bg-[var(--accent)]/30 text-[var(--accent-soft)] text-xs font-bold shrink-0 disabled:opacity-50"
                    >
                      Marcar como lida
                    </button>
                  </div>
                )}
                {/* Onboarding pendente (1.0.16 — Pacote 9, P1-1): barra
                    no topo do chat quando ainda faltam perguntas
                    obrigatórias de antes de entrar. O botão abre o
                    modal de entrada; fechar o modal não bloqueia o
                    chat — a barra fica até completar. */}
                {group?.myOnboardingPending && (
                  <div className="shrink-0 px-4 py-2 bg-[var(--accent)]/10 border-b border-[var(--accent)]/30 flex items-center justify-between gap-3" role="status" aria-label="Onboarding pendente">
                    <p className="text-xs font-semibold text-[var(--accent-soft)] truncate">
                      🎯 Complete seu onboarding — escolha seus canais e cargos em {group.name}.
                    </p>
                    <button
                      type="button"
                      onClick={() => setOnboardingGroupId(group.id)}
                      className="px-2.5 py-1 rounded-lg bg-[var(--accent)]/20 hover:bg-[var(--accent)]/30 text-[var(--accent-soft)] text-xs font-bold shrink-0"
                    >
                      Responder
                    </button>
                  </div>
                )}
                {/* Palco (1.0.16 — Pacote 9, P1-3): painel no topo do
                    chat da sala de palco — tópico, oradores, plateia,
                    "Levantar a mão" e controles do moderador. */}
                {room?.type === "stage" && group && (
                  <StagePanel group={group} room={room} token={sessionToken ?? ""} notify={notify} voice={voice} />
                )}
                {/* Canal com spoiler (1.0.16 — Pacote 9, P1-7): sem o
                    opt-in, a tela de aviso cobre a lista de mensagens
                    (o conteúdo fica borrado/oculto até entrar). */}
                {spoilerBlocked ? (
                  <div className="flex-1 px-5 pt-5 pb-2 overflow-y-auto custom-scroll min-h-0 flex flex-col items-center justify-center text-center space-y-3" aria-label="Canal com spoilers">
                    <p className="text-3xl" aria-hidden>⚠️</p>
                    <p className="text-base font-bold">Este canal pode conter spoilers</p>
                    <p className="text-xs text-[var(--dim)] max-w-sm leading-relaxed">
                      O conteúdo de #{room?.name} pode revelar a história, o final ou detalhes que você ainda não viu. Só entre se quiser ver — depois de entrar, o aviso não aparece mais.
                    </p>
                    <button
                      type="button"
                      onClick={() => room && setSpoilerOptInMut.mutate({ roomId: room.id, optIn: true })}
                      disabled={setSpoilerOptInMut.isPending}
                      className={btnPrimary}
                    >
                      {setSpoilerOptInMut.isPending ? "Entrando…" : "Entrar no canal"}
                    </button>
                    <p className="text-[11px] text-[var(--dim)]">Diferente de restrição de idade: não há verificação de idade — só este aviso.</p>
                  </div>
                ) : (
                <div
                  className="flex-1 overflow-y-auto custom-scroll min-h-0 relative"
                  ref={chatListRef}
                  aria-label="Mensagens da sala"
                  onDragOver={(e) => {
                    if (e.dataTransfer.types.includes("Files")) e.preventDefault();
                  }}
                  onDrop={(e) => {
                    const file = Array.from(e.dataTransfer.files).find((f) => f.type.startsWith("image/"));
                    if (!file) return;
                    e.preventDefault();
                    void handleChatImageFile(file);
                    chatInputRef.current?.focus();
                  }}
                  onScroll={(e) => {
                    const el = e.currentTarget;
                    trackChatEnd(el);
                    if (chatNearBottomRef.current) setChatHasNewBelow(false);
                    if (el.scrollTop < 400) loadOlder();
                    // No zero exato o navegador não segura a posição quando as
                    // antigas entram por cima, e a lista grudava no topo.
                    if (hasOlderMessages && el.scrollTop < 1) el.scrollTop = 1;
                  }}
                >
                  <div className="min-h-full flex flex-col justify-end pt-4 pb-5">
                  {messages.length === 0 && (
                    <div className="px-4 pb-4 space-y-2">
                      <span className="w-16 h-16 rounded-full bg-[var(--surface-3)] flex items-center justify-center text-white"><IconHash className="w-10 h-10" /></span>
                      <p className="text-3xl font-bold text-[var(--heading)]">Este é o canal {room.name}</p>
                      <p className="text-[15px] text-[var(--dim)]">Ninguém falou nada aqui ainda. Manda a primeira.</p>
                    </div>
                  )}
                  {hasOlderMessages && <p className="[overflow-anchor:none] py-3 text-center text-xs text-[var(--muted)]">Carregando mensagens antigas</p>}
                  {/* Bloqueados (1.0.6): as mensagens deles não renderizam. */}
                  {messages
                    .filter((m) => !(m.authorId && blockedIds.has(m.authorId)))
                    .map((msg, idx, arr) => {
                    const prev = arr[idx - 1];
                    const dayChanged = !prev || !sameDayIso(prev.createdAt, msg.createdAt);
                    const grouped =
                      !dayChanged &&
                      !msg.reply &&
                      !!prev &&
                      prev.senderId === msg.senderId &&
                      prev.senderName === msg.senderName &&
                      new Date(msg.createdAt).getTime() - new Date(prev.createdAt).getTime() < 5 * 60 * 1000;
                    const isOwn = msg.authorId !== null && msg.authorId === account.id;
                    const mentionsMe = msg.text.toLowerCase().includes(`@${selfBase.toLowerCase()}`);
                    const reply = msg.reply;
                    const authorMember = group.members.find((m) => m.id === msg.senderId) ?? null;
                    // Ignorados (1.0.6): a mensagem aparece recolhida e só
                    // mostra com o clique.
                    if (msg.authorId && ignoredIds.has(msg.authorId) && !revealedIgnored.has(msg.id)) {
                      return (
                        <div key={msg.id} className={grouped ? "" : "mt-[17px] first:mt-0"}>
                          {dayChanged && (
                            <div className="flex items-center gap-1 mx-4 my-3" aria-label={`Mensagens de ${dayLabel(msg.createdAt)}`}>
                              <div className="flex-1 border-t border-[var(--border)]" />
                              <span className="text-xs font-semibold text-[var(--muted)] px-1">{dayLabel(msg.createdAt)}</span>
                              <div className="flex-1 border-t border-[var(--border)]" />
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => setRevealedIgnored((prevSet) => new Set(prevSet).add(msg.id))}
                            className="w-full text-left px-3 py-2 rounded-lg bg-white/[0.03] text-xs text-[var(--dim)] hover:bg-white/[0.06]"
                          >
                            🙈 Mensagem de usuário ignorado — clique para mostrar
                          </button>
                        </div>
                      );
                    }
                    const editing = editingMessageId === msg.id;
                    return (
                      <Frozen
                        key={msg.id}
                        deps={[
                          msg, grouped, dayChanged, today, group, account, profile.avatarUrl,
                          highlightId === msg.id, editing && editText, editing && editMessageMut.isPending,
                          confirmingDeleteId === msg.id, reactPickerFor === msg.id,
                          openUserMenu, clearHoverCard, scheduleHoverCard, scheduleHoverClose, jumpToMessage,
                        ]}
                        render={() => (
                      <div className={grouped ? "" : "mt-[17px] first:mt-0"}>
                        {dayChanged && (
                          <div className="flex items-center gap-1 mx-4 my-3" aria-label={`Mensagens de ${dayLabel(msg.createdAt)}`}>
                            <div className="flex-1 border-t border-[var(--border)]" />
                            <span className="text-xs font-semibold text-[var(--muted)] px-1">{dayLabel(msg.createdAt)}</span>
                            <div className="flex-1 border-t border-[var(--border)]" />
                          </div>
                        )}
                        <div
                          id={`msg-${msg.id}`}
                          className={`${msg.id < 0 ? "pointer-events-none opacity-60" : "group"} relative flex items-start gap-4 px-4 py-0.5 hover:bg-[var(--row-hover)] ${highlightId === msg.id ? "bg-[var(--accent)]/15 ring-1 ring-[var(--accent)]/40" : ""} ${mentionsMe ? "bg-[#f0b232]/10 hover:bg-[#f0b232]/[0.08] shadow-[inset_2px_0_0_#f0b232]" : ""}`}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            setContextMenu({ x: e.clientX, y: e.clientY, msgId: msg.id });
                          }}
                        >
                          {!grouped ? (
                            isOwn ? (
                              <AvatarBadge avatarUrl={profile.avatarUrl} userId={account.id} chat />
                            ) : (
                              <div
                                className="mt-0.5 shrink-0"
                                onContextMenu={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  if (authorMember) openUserMenu(authorMember, e.clientX, e.clientY, group.id);
                                }}
                              >
                                <AvatarBadge avatarUrl={authorMember?.avatarUrl ?? null} userId={authorMember?.userId ?? msg.authorId ?? null} chat />
                              </div>
                            )
                          ) : (
                            <span className="w-10 shrink-0 text-right text-[11px] leading-[22px] text-[var(--muted)] opacity-0 group-hover:opacity-100 whitespace-nowrap overflow-visible">{new Date(msg.createdAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span>
                          )}
                          <div className="min-w-0 flex-1">
                            {reply && (
                              <button type="button" onClick={() => jumpToMessage(reply.id)} className="min-h-0 h-5 mb-0.5 flex items-center gap-1 max-w-full text-left text-sm text-[var(--dim)] hover:text-white">
                                <IconReply className="w-3.5 h-3.5 -scale-x-100" />
                                <span className="font-medium shrink-0">{baseMemberName(reply.senderName)}</span>
                                <span className="truncate">{reply.text || "Imagem"}</span>
                              </button>
                            )}
                            {!grouped && (
                              <div className="flex items-center gap-2 flex-wrap">
                                {(() => {
                                  const author = group.members.find((m) => m.id === msg.senderId);
                                  // 1.0.16 (correção do print do Allef): o
                                  // nome do autor NO CHAT sai LIMPO — sem
                                  // nameplate (a barra vive na lista de
                                  // membros) e sem o sufixo "(Fundador)":
                                  // mensagens legadas ainda o guardam no
                                  // banco. O clique/hover card continuam.
                                  const authorName = baseMemberName(msg.senderName);
                                  // Nome na cor do cargo mais alto do autor.
                                  const nameEl = (
                                    <StyledName name={authorName} color={authorMember?.highestRoleColor ?? null} nameStyle={authorMember?.nameStyle ?? null} fallbackClass="text-[var(--heading)]" className="text-base font-medium leading-[22px]" />
                                  );
                                  return author ? (
                                    <button
                                      type="button"
                                      onClick={() => { clearHoverCard(); setProfileMember(author); }}
                                      onMouseEnter={(e) => scheduleHoverCard(author, e.currentTarget)}
                                      onMouseLeave={() => scheduleHoverClose()}
                                      onContextMenu={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        openUserMenu(author, e.clientX, e.clientY, group.id);
                                      }}
                                      title={`Ver perfil de ${authorName}`}
                                      className="min-h-0 hover:underline underline-offset-2"
                                    >
                                      {nameEl}
                                    </button>
                                  ) : (
                                    nameEl
                                  );
                                })()}
                                <span className="text-xs text-[var(--muted)]">{formatMessageTime(msg.createdAt, msg.time)}</span>
                                {msg.pinned && (
                                  <span className="text-[var(--muted)]" title="Mensagem fixada">
                                    <IconPin className="w-3.5 h-3.5" />
                                  </span>
                                )}
                              </div>
                            )}
                            {editingMessageId === msg.id ? (
                              <form
                                onSubmit={(e: FormEvent) => {
                                  e.preventDefault();
                                  if (editText.trim()) editMessageMut.mutate();
                                }}
                                className="flex items-center gap-1.5 mt-0.5"
                              >
                                <input
                                  value={editText}
                                  onChange={(e) => setEditText(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key !== "Escape") return;
                                    setEditingMessageId(null);
                                    chatInputRef.current?.focus();
                                  }}
                                  className="flex-1 bg-black/50 border border-[var(--border)] rounded-lg px-2.5 py-1.5 text-sm outline-none"
                                  aria-label="Editar mensagem"
                                  autoFocus
                                />
                                <button type="submit" className={`${btnPrimary} text-xs px-3 py-1.5`} disabled={editMessageMut.isPending}>
                                  Salvar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingMessageId(null);
                                    setEditText("");
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs"
                                >
                                  Cancelar
                                </button>
                              </form>
                            ) : (
                              <>
                                {msg.text && (
                                  <p className="text-base leading-[22px] text-[var(--text)] break-words">
                                    <MessageText
                                      text={msg.text}
                                      memberNames={[...memberBaseNames, ...(group.roles ?? []).map((r) => r.name), "everyone", "here"]}
                                      selfBaseName={selfBase}
                                    />
                                  </p>
                                )}
                                {msg.image && (
                                  <button type="button" onClick={() => setLightboxImage(msg.image)} className="block mt-1" aria-label="Abrir print em tamanho grande">
                                    <img src={msg.image} alt="Print enviado no chat" className="max-h-64 rounded-lg border border-[var(--border)] object-contain" />
                                  </button>
                                )}
                                {msg.text && <LinkPreviewCard url={extractFirstLink(msg.text)} />}
                                {msg.edited && <span className="text-[10px] text-[var(--muted)] italic">(editada)</span>}
                                {msg.reactions.length > 0 && (
                                  <div className="flex flex-wrap gap-1 mt-1">
                                    {msg.reactions.map((r) => (
                                      <button
                                        key={r.emoji}
                                        type="button"
                                        title={`${r.users.join(", ")} — clique para ${r.reactedByMe ? "remover sua reação" : "reagir também"}`}
                                        onClick={() => toggleReactionMut.mutate({ kind: "room", messageId: msg.id, emoji: r.emoji })}
                                        className={`h-6 min-h-0 px-1.5 rounded-lg border text-sm ${r.reactedByMe ? "bg-[var(--accent)]/20 border-[var(--accent)] text-[var(--accent-soft)]" : "bg-[var(--surface-2)] border-transparent hover:border-[var(--border-strong)]"}`}
                                      >
                                        {r.emoji} {r.count}
                                      </button>
                                    ))}
                                    <button
                                      type="button"
                                      title="Adicionar reação"
                                      aria-label="Adicionar reação"
                                      onClick={() => setReactPickerFor(reactPickerFor === msg.id ? null : msg.id)}
                                      className="h-6 min-h-0 px-1.5 rounded-lg bg-[var(--surface-2)] text-[var(--dim)] hover:text-white"
                                    >
                                      <IconSmile className="w-4 h-4" />
                                    </button>
                                  </div>
                                )}
                              </>
                            )}
                            {confirmingDeleteId === msg.id && (
                              <div className="mt-1 flex items-center gap-2 text-xs">
                                <span className="text-[var(--dim)]">Apagar esta mensagem para todo mundo?</span>
                                <button type="button" onClick={() => deleteMessageMut.mutate(msg.id)} className="px-2.5 py-1 rounded-lg bg-[var(--danger)] hover:bg-[var(--danger-hover)] text-white font-semibold">
                                  Apagar
                                </button>
                                <button type="button" onClick={() => setConfirmingDeleteId(null)} className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10">
                                  Cancelar
                                </button>
                              </div>
                            )}
                          </div>
                          <div className="absolute right-4 -top-4 z-10 h-8 px-0.5 flex items-center rounded-md bg-[var(--surface)] border border-[var(--line)] shadow-md opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:pointer-events-auto" aria-label="Ações rápidas da mensagem">
                            {(["✅", "❤️", "🚀"] as const).map((emoji) => (
                              <button
                                key={emoji}
                                type="button"
                                title={`Reagir com ${emoji}`}
                                aria-label={`Reagir com ${emoji}`}
                                onClick={() => toggleReactionMut.mutate({ kind: "room", messageId: msg.id, emoji })}
                                className="w-7 h-7 min-h-0 rounded flex items-center justify-center text-[var(--dim)] hover:text-white hover:bg-[var(--selected)]"
                              >
                                {emoji}
                              </button>
                            ))}
                            <button
                              type="button"
                              title="Adicionar reação"
                              aria-label="Adicionar reação"
                              onClick={() => setReactPickerFor(reactPickerFor === msg.id ? null : msg.id)}
                              className="w-7 h-7 min-h-0 rounded flex items-center justify-center text-[var(--dim)] hover:text-white hover:bg-[var(--selected)]"
                            >
                              <IconSmile className="w-[18px] h-[18px]" />
                            </button>
                            {isOwn ? (
                              <button
                                type="button"
                                title="Editar mensagem"
                                aria-label="Editar mensagem"
                                onClick={() => {
                                  setEditingMessageId(msg.id);
                                  setEditText(msg.text);
                                }}
                                className="w-7 h-7 min-h-0 rounded flex items-center justify-center text-[var(--dim)] hover:text-white hover:bg-[var(--selected)]"
                              >
                                <IconPencil className="w-[18px] h-[18px]" />
                              </button>
                            ) : (
                              <button
                                type="button"
                                title="Responder"
                                aria-label="Responder mensagem"
                                onClick={() => {
                                  setReplyTo({ id: msg.id, senderName: baseMemberName(msg.senderName), text: msg.text });
                                  chatInputRef.current?.focus();
                                }}
                                className="w-7 h-7 min-h-0 rounded flex items-center justify-center text-[var(--dim)] hover:text-white hover:bg-[var(--selected)]"
                              >
                                <IconReply className="w-[18px] h-[18px]" />
                              </button>
                            )}
                            <button
                              type="button"
                              title="Encaminhar"
                              aria-label="Encaminhar mensagem"
                              onClick={(e) => {
                                const r = e.currentTarget.getBoundingClientRect();
                                setCtxSubmenu("forward");
                                setContextMenu({ x: r.left, y: r.bottom + 4, msgId: msg.id });
                              }}
                              className="w-7 h-7 min-h-0 rounded flex items-center justify-center text-[var(--dim)] hover:text-white hover:bg-[var(--selected)]"
                            >
                              <IconForward className="w-[18px] h-[18px]" />
                            </button>
                            <button
                              type="button"
                              title="Mais ações"
                              aria-label="Mais ações da mensagem"
                              onClick={(e) => {
                                const r = e.currentTarget.getBoundingClientRect();
                                setCtxSubmenu(null);
                                setContextMenu({ x: r.left, y: r.bottom + 4, msgId: msg.id });
                              }}
                              className="w-7 h-7 min-h-0 rounded flex items-center justify-center text-[var(--dim)] hover:text-white hover:bg-[var(--selected)]"
                            >
                              <IconDots className="w-[18px] h-[18px]" />
                            </button>
                          </div>
                        </div>
                        {reactPickerFor === msg.id && (
                          <div className="flex gap-1 mt-1 ml-[72px]" aria-label="Escolher reação">
                            {REACTION_EMOJIS.map((emoji) => (
                              <button
                                key={emoji}
                                type="button"
                                aria-label={`Reagir com ${emoji}`}
                                onClick={() => {
                                  toggleReactionMut.mutate({ kind: "room", messageId: msg.id, emoji });
                                  setReactPickerFor(null);
                                }}
                                className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/10 text-base"
                              >
                                {emoji}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                        )}
                      />
                    );
                  })}
                  <div ref={messagesEndRef} />
                  </div>
                  {chatHasNewBelow && (
                    <button
                      type="button"
                      className="sticky bottom-2 left-1/2 -translate-x-1/2 z-10 px-3 min-h-0 h-8 rounded-full bg-[var(--accent)] text-white text-sm font-medium shadow-lg hover:bg-[var(--accent-hover)]"
                      onClick={() => {
                        chatNearBottomRef.current = true;
                        setChatHasNewBelow(false);
                        messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
                      }}
                    >
                      Ver mensagens novas
                    </button>
                  )}
                </div>
                )}
                {(typingQuery.data?.typing.length ?? 0) > 0 && (
                  <div className="px-4 pb-1 -mt-4 text-sm text-[var(--text)] shrink-0" aria-live="polite">
                    {typingQuery.data?.typing.map((t) => t.displayName).join(", ")} está digitando…
                  </div>
                )}

                <div className="px-4 pb-6 shrink-0">
                  {emojiPickerOpen && (
                    <button type="button" aria-label="Fechar seletor de emojis" className="fixed inset-0 z-40 cursor-default" onClick={() => setEmojiPickerOpen(false)} />
                  )}
                  {emojiPickerOpen && (
                    <div className="relative z-50 mb-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] shadow-2xl p-2.5" aria-label="Emojis">
                      <div className="flex flex-wrap gap-1">
                        {EMOJI_PICKER.map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            aria-label={`Inserir emoji ${emoji}`}
                            onClick={() => { insertEmoji(emoji); chatInputRef.current?.focus(); }}
                            className="w-9 h-9 rounded-lg hover:bg-white/10 text-xl"
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {replyTo && (
                    <div className="flex items-center gap-2 mb-2 px-1 text-xs text-[var(--dim)]">
                      <span className="truncate">
                        Respondendo a <strong className="text-zinc-200">{baseMemberName(replyTo.senderName)}</strong>: {replyTo.text || "📷 Print"}
                      </span>
                      <button
                        type="button"
                        onClick={() => setReplyTo(null)}
                        aria-label="Cancelar resposta"
                        className="shrink-0 px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/10"
                      >
                        ✕
                      </button>
                    </div>
                  )}
                  {slashOpen && (
                    <div className="mb-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] shadow-xl max-h-44 overflow-y-auto custom-scroll" aria-label="Comandos do bot">
                      <p className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Comandos</p>
                      <WithDraft draft={chatDraft}>
                      {(chatText) => slashCommands
                        .filter((c) => c.name.startsWith(chatText.slice(1).toLowerCase()))
                        .map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => {
                              setChatText(`/${c.name} `);
                              setSlashOpen(false);
                              chatInputRef.current?.focus();
                            }}
                            className="w-full text-left px-3 py-1.5 text-sm hover:bg-white/5"
                          >
                            <span className="font-semibold">/{c.name}</span>
                            <span className="text-[var(--dim)]"> — {c.description}</span>
                            <span className="block text-xs text-[var(--dim)]">{c.appName}</span>
                          </button>
                        ))}
                      </WithDraft>
                    </div>
                  )}
                  {mentionOpen && (
                    <div className="mb-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] shadow-xl max-h-44 overflow-y-auto custom-scroll" aria-label="Mencionar membro">
                      <p className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Mencionar</p>
                      {mentionCandidates.map((name) => (
                        <button
                          key={name}
                          type="button"
                          onClick={() => insertMention(name)}
                          className="w-full text-left px-3 py-1.5 text-sm hover:bg-white/5"
                        >
                          @{name}
                        </button>
                      ))}
                    </div>
                  )}
                  {chatImage && (
                    <div className="flex items-center gap-2 mb-2">
                      <img src={chatImage} alt={`Print anexado (${chatImageName})`} className="h-16 rounded-lg border border-[var(--border)] object-contain" />
                      <span className="text-xs text-[var(--dim)] truncate flex-1">{chatImageName}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setChatImage(null);
                          setChatImageName("");
                        }}
                        className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-xs"
                      >
                        ✕ Remover
                      </button>
                    </div>
                  )}
                  {/* Regras do servidor (1.0.16 — P0-8): barra inferior
                      para quem ainda não aceitou as regras do grupo —
                      "conclua mais algumas etapas antes de poder falar".
                      O botão abre a tela de aceite; o servidor também
                      trava o envio, a reação e o PV até o aceite. */}
                  {rulesPending && (
                    <div className="rounded-lg px-3 py-2.5 mb-1.5 bg-amber-500/10 border border-amber-500/40 text-xs text-amber-100 flex items-center justify-between gap-3">
                      <span>📜 Conclua mais algumas etapas antes de poder falar neste grupo — leia e aceite as regras.</span>
                      <button
                        type="button"
                        onClick={() => setRulesModalOpen(true)}
                        className="px-2.5 py-1 rounded bg-amber-400 text-zinc-950 font-semibold hover:bg-amber-300 shrink-0"
                      >
                        Ver regras
                      </button>
                    </div>
                  )}
                  {/* Modo lento (1.0.16 — P0-10): indicador no input com o
                      tempo restante. Quem tem bypassSlowmode não vê o
                      bloqueio; o servidor impõe de qualquer jeito. */}
                  {room && room.slowmodeSeconds > 0 && !room.myPermissions.includes("bypassSlowmode") && (
                    <p className="text-xs text-amber-200/90 mb-1.5">
                      🐢 Modo lento ativo — {slowmodeRemaining > 0 ? `espere ${slowmodeRemaining}s para enviar outra mensagem.` : `1 mensagem a cada ${room.slowmodeSeconds}s.`}
                    </p>
                  )}
                  <form
                    onSubmit={(e: FormEvent) => {
                      e.preventDefault();
                      if (spoilerBlocked) {
                        setChatError("Entre no canal para poder falar — ele pode conter spoilers.");
                        return;
                      }
                      if (rulesPending) {
                        setChatError("Aceite as regras do servidor antes de enviar mensagens.");
                        return;
                      }
                      const text = chatDraft.get();
                      if (!text.trim() && !chatImage) {
                        setChatError("Escreva uma mensagem ou anexe um print.");
                        return;
                      }
                      setChatError("");
                      // Slash command registrado: vai para o bot em vez de
                      // virar mensagem de chat (com print anexado, é chat).
                      if (!chatImage && slashMatch(text)) {
                        runAppCommandMut.mutate();
                        return;
                      }
                      submitMessage();
                    }}
                    className="flex items-center gap-1 rounded-lg bg-[var(--surface-3)] min-h-11 px-2"
                  >
                    <input
                      ref={chatImageInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      aria-label="Anexar print"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = "";
                        if (f) void handleChatImageFile(f);
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => chatImageInputRef.current?.click()}
                      title="Anexar imagem (ou cole com Ctrl+V, ou arraste para cá)"
                      aria-label="Anexar imagem"
                      className="w-9 h-9 min-h-0 rounded flex items-center justify-center shrink-0 text-[var(--dim)] hover:text-[var(--text)]"
                    >
                      <IconPlusCircle className="w-6 h-6" />
                    </button>
                    <WithDraft draft={chatDraft}>
                    {(chatText) => (
                    <textarea
                      ref={chatInputRef}
                      {...FIELDS.sendMessage.text}
                      rows={1}
                      value={chatText}
                      onChange={(e) => {
                        const value = e.target.value;
                        setChatText(value);
                        // Seletor de slash commands (Fase 3): "/..." sem
                        // espaço ainda filtra os comandos dos bots do grupo.
                        if (value.startsWith("/") && !value.includes(" ")) {
                          setSlashOpen(slashCommands.some((c) => c.name.startsWith(value.slice(1).toLowerCase())));
                        } else {
                          setSlashOpen(false);
                        }
                        if (chatError) setChatError("");
                        sendTypingHeartbeat();
                        const pos = e.target.selectionStart ?? value.length;
                        const before = value.slice(0, pos);
                        const at = /@([^@]{0,40})$/.exec(before);
                        if (at) {
                          const atPos = before.length - at[0].length;
                          const prevChar = atPos > 0 ? before[atPos - 1] : " ";
                          if (prevChar === " " || prevChar === "(" || atPos === 0) {
                            const query = (at[1] ?? "").trim().toLowerCase();
                            // Discord: @usuário, @cargo mencionável,
                            // @everyone e @here no mesmo autocomplete.
                            const roleNames = (group.roles ?? []).filter((r) => r.mentionable).map((r) => r.name);
                            const cands = [...memberBaseNames, ...roleNames, "everyone", "here"].filter((n) =>
                              n.toLowerCase().startsWith(query),
                            );
                            setMentionCandidates(cands);
                            setMentionOpen(cands.length > 0);
                          } else {
                            setMentionOpen(false);
                          }
                        } else {
                          setMentionOpen(false);
                        }
                      }}
                      onPaste={(e) => {
                        const file = Array.from(e.clipboardData.files).find((f) => f.type.startsWith("image/"));
                        if (!file) return;
                        e.preventDefault();
                        void handleChatImageFile(file);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey && !mentionOpen && !slashOpen) {
                          e.preventDefault();
                          e.currentTarget.form?.requestSubmit();
                        }
                        if (e.key === "Escape") {
                          setMentionOpen(false);
                          setSlashOpen(false);
                          setEmojiPickerOpen(false);
                          setReplyTo(null);
                        }
                        // Seta para cima no campo vazio edita a última mensagem.
                        if (e.key === "ArrowUp" && !e.currentTarget.value) {
                          const mine = [...messages].reverse().find((m) => m.id > 0 && m.authorId === account.id);
                          if (!mine) return;
                          e.preventDefault();
                          setEditingMessageId(mine.id);
                          setEditText(mine.text);
                        }
                      }}
                      autoComplete="off"
                      placeholder={spoilerBlocked ? "Entre no canal para poder falar…" : rulesPending ? "Aceite as regras do servidor para poder falar…" : !room.myPermissions.includes("sendMessages") ? "Você não tem permissão para enviar mensagens neste canal." : `Conversar em #${room.name}`}
                      disabled={spoilerBlocked || !room.myPermissions.includes("sendMessages")}
                      aria-label="Mensagem da sala"
                      className="flex-1 bg-transparent border-0 px-2 py-2 text-base placeholder:text-[var(--muted)] outline-none min-w-0 resize-none max-h-32 [field-sizing:content]"
                    />
                    )}
                    </WithDraft>
                    <button
                      type="button"
                      onClick={() => { setEmojiPickerOpen((v) => !v); }}
                      title="Emojis"
                      aria-label="Abrir seletor de emojis"
                      aria-expanded={emojiPickerOpen}
                      className={`w-9 h-9 min-h-0 rounded flex items-center justify-center shrink-0 ${emojiPickerOpen ? "text-white" : "text-[var(--dim)] hover:text-[var(--text)]"}`}
                    >
                      <IconSmile className="w-6 h-6" />
                    </button>
                    {/* Apps: só em servidor com bot instalado. */}
                    {slashCommands.length > 0 && <button
                      type="button"
                      onClick={() => setAppsDirectoryOpen(true)}
                      title="Apps"
                      aria-label="Apps"
                      className="w-9 h-9 min-h-0 rounded flex items-center justify-center shrink-0 text-[var(--dim)] hover:text-[var(--text)]"
                    >
                      <IconApps className="w-6 h-6" />
                    </button>}
                    <WithDraft draft={chatDraft}>
                    {(chatText) => (chatText.trim() || chatImage) && (
                      <button type="submit" title="Enviar" className="w-9 h-9 min-h-0 rounded flex items-center justify-center shrink-0 text-[var(--accent-soft)] hover:text-white disabled:opacity-40" aria-label="Enviar mensagem" disabled={sendMessageMut.isPending || runAppCommandMut.isPending || slowmodeRemaining > 0 || rulesPending || spoilerBlocked}>
                        <IconSend className="w-6 h-6" />
                      </button>
                    )}
                    </WithDraft>
                  </form>
                  {chatError && <p className="text-xs text-rose-300 mt-1.5">{chatError}</p>}
                </div>
              </>
            )}
              </>
            )}
          </section>
          )}


          {/* --- Right rail: members (1.0.16 — Pacote 5, igual ao Discord:
              Atividade no topo, grupos de cargo com contagens ao vivo,
              Disponível e Offline no fim; offline com nome apagado e
              avatar dessaturado, como na 1.0.15) --- */}
          {navMode === "group" && (view === "voice" ? voiceMembersOpen : membersOpen) && (
            <aside className="bg-[var(--surface-2)] flex flex-col min-h-0 shrink-0" style={{ width: membersWidth }} aria-label={`Membros do grupo (${group.members.length})`}>
              <div className="space-y-0.5 overflow-y-auto custom-scroll px-2 pb-4 min-h-0">
                {activityMembers.length > 0 && (
                  <>
                    <p className="px-2 pt-5 pb-1 text-xs font-semibold text-[var(--muted)]">Atividade ({activityMembers.length})</p>
                    <div className="px-1 pt-1">{activityMembers.map((m) => renderActivityCard(m))}</div>
                  </>
                )}
                {onlineRoleSections.map((sec) => (
                  <div key={sec.key}>
                    <p
                      className="px-2 pt-5 pb-1 text-xs font-semibold text-[var(--muted)]"
                      style={sec.colorHex ? { color: nameInk(sec.colorHex) } : undefined}
                    >
                      {sec.title} ({sec.members.length})
                    </p>
                    {sec.members.map((m) => renderMemberRow(m, memberInVoice(m)))}
                  </div>
                ))}
                {availableMembers.length > 0 && (
                  <>
                    <p className="px-2 pt-5 pb-1 text-xs font-semibold text-[var(--muted)]">Disponível ({availableMembers.length})</p>
                    {availableMembers.map((m) => renderMemberRow(m, memberInVoice(m)))}
                  </>
                )}
                {offlineMembers.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setOfflineOpen((v) => !(v ?? activityMembers.length + onlineMembers.length === 0))}
                      aria-expanded={offlineShown}
                      className="w-full flex items-center justify-between px-2 pt-5 pb-1 text-xs font-semibold text-[var(--muted)] hover:text-white"
                    >
                      <span>Offline ({offlineMembers.length})</span>
                      {offlineShown ? <IconChevronDown className="w-3 h-3" /> : <IconChevronRight className="w-3 h-3" />}
                    </button>
                    {offlineShown &&
                      offlineGroups.map((sec) => (
                        <div key={sec.key}>
                          <p
                            className="px-2 pt-5 pb-1 text-xs font-semibold text-[var(--muted)]"
                            style={sec.colorHex ? { color: nameInk(sec.colorHex) } : undefined}
                          >
                            {sec.title} ({sec.members.length})
                          </p>
                          {sec.members.map((m) => renderMemberRow(m, false))}
                        </div>
                      ))}
                  </>
                )}
              </div>
            </aside>
          )}
        </main>

      </div>

      {/* Lightbox do print (Task 1): clique na imagem abre em tamanho grande */}
      {lightboxImage && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-6" onClick={() => setLightboxImage(null)} role="dialog" aria-label="Print em tamanho grande">
          <img src={lightboxImage} alt="Print em tamanho grande" className="max-h-full max-w-full rounded-lg shadow-2xl" />
          <button type="button" onClick={() => setLightboxImage(null)} aria-label="Fechar print" className="absolute top-4 right-4 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-sm">
            ✕ Fechar
          </button>
        </div>
      )}

      {/* ===== Modals ===== */}
      {modal === "createGroup" && (
        <Modal title="Criar Novo Grupo Privado" onClose={() => setModal(null)}>
          <CreateGroupForm
            onCancel={() => setModal(null)}
            onSubmit={(args) => createGroupMut.mutate(args)}
          />
        </Modal>
      )}

      {modal === "invite" && (
        <Modal title="🔑 Entrar em Grupo Privado" onClose={() => setModal(null)}>
          <InviteForm
            key={invitePrefill}
            prefill={invitePrefill}
            onCancel={() => setModal(null)}
            onSubmit={(code) => joinInviteMut.mutate(code)}
          />
        </Modal>
      )}

      {/* Compartilhar convite (fix 2026-12-11): os botões "Convidar"
          abriam o formulário de ENTRAR com código, e não havia como
          copiar/compartilhar o link — copyInvite/copyInviteLink eram
          código morto. Esta tela mostra o código e o link do grupo com
          os botões de copiar. O formulário de entrar continua no
          modal "invite" (trilho 🔑, 🧭 e grupo bloqueado). */}
      {modal === "inviteShare" && (
        <Modal title={`👤➕ Convidar para ${group.name}`} onClose={() => setModal(null)}>
          <div className="space-y-3">
            <p className="text-xs text-[var(--dim)]">Envie o código ou o link para quem você quer chamar — quem entrar com ele vira membro do grupo.</p>
            <div>
              <label className="block text-xs text-[var(--dim)] mb-1">Código de convite</label>
              <div className="flex gap-2">
                <code className="mono text-sm font-bold flex-1 bg-black/30 rounded-lg px-3 py-2 break-all">{group.inviteCode}</code>
                <button type="button" onClick={copyInvite} className={`${btnPrimary} shrink-0`}>Copiar código</button>
              </div>
            </div>
            <div>
              <label className="block text-xs text-[var(--dim)] mb-1">Link de convite</label>
              <div className="flex gap-2">
                <code className="mono text-xs flex-1 bg-black/30 rounded-lg px-3 py-2 break-all">{displayInviteLink(`${window.location.origin}/invite/${group.inviteCode}`)}</code>
                <button type="button" onClick={copyInviteLink} className={`${btnPrimary} shrink-0`}>Copiar link</button>
              </div>
            </div>
            <p className="text-[11px] text-[var(--dim)]">Para convites com expiração ou limite de usos, use Configurações do canal → Convites.</p>
            <div className="flex justify-end">
              <button type="button" onClick={() => setModal(null)} className={btnGhost}>Fechar</button>
            </div>
          </div>
        </Modal>
      )}

      {/* Baixar apps (1.0.16 — Pacote 5, trilho do Discord): o app de
          desktop (Windows) e a versão web — sem inventar loja de apps. */}
      {downloadAppsOpen && (
        <Modal title="⬇️ Baixar o FinFo" onClose={() => setDownloadAppsOpen(false)}>
          <div className="space-y-3 text-sm">
            <p className="text-[var(--dim)] leading-relaxed">
              Use o FinFo no navegador ou baixe o aplicativo para Windows (com voz e captura de tela nativas).
            </p>
            <a href="https://finfo.rtsystems.app" target="_blank" rel="noreferrer" className={`${btnPrimary} block text-center`}>
              🌐 Abrir o FinFo na web
            </a>
            <a
              href="https://github.com/AllefOliveiraLuby/finfo/releases"
              target="_blank"
              rel="noreferrer"
              className={`${btnGhost} block text-center`}
            >
              💻 Baixar o instalador para Windows (.exe)
            </a>
            <p className="text-[11px] text-[var(--dim)] leading-relaxed">
              O instalador ainda não é assinado — o Windows (SmartScreen) pode avisar na primeira instalação.
            </p>
          </div>
        </Modal>
      )}

      {channelSettings && (
        <ChannelSettingsModal
          group={channelSettings.group}
          room={channelSettings.room}
          token={sessionToken ?? ""}
          notify={notify}
          onClose={() => setChannelSettings(null)}
          onSaveOverview={(args) => {
            saveRoomMut.mutate({
              name: args.name,
              type: channelSettings.room.type,
              topic: args.topic,
              slowmodeSeconds: args.slowmodeSeconds,
              isSpoiler: args.isSpoiler,
              isAgeRestricted: args.isAgeRestricted,
            });
            setChannelSettings(null);
          }}
          onDelete={() => {
            deleteRoomMut.mutate();
            setChannelSettings(null);
          }}
        />
      )}

      {quickSwitchOpen && (
        <QuickSwitchModal
          groups={groups}
          dmThreads={(pvThreadsQuery.data?.threads ?? []).map((t) => ({ peerId: t.peerId, peerName: t.peerName }))}
          onClose={() => setQuickSwitchOpen(false)}
          onPick={quickSwitchPick}
          onPickPrevious={quickSwitchPickPrevious}
        />
      )}

      {modal === "room" && (
        <Modal title={editingRoomId ? "Editar canal" : "Criar canal"} onClose={() => setModal(null)}>
          <RoomForm
            key={editingRoomId ?? "new"}
            group={group}
            initialType={newRoomType}
            room={editingRoomId ? group.rooms.find((r) => r.id === editingRoomId) ?? null : null}
            canDelete={group.rooms.length > 1}
            onCancel={() => setModal(null)}
            onSave={(args) => saveRoomMut.mutate(args)}
            onDelete={() => deleteRoomMut.mutate()}
          />
        </Modal>
      )}

      {/* Mini-player da transmissão: aparece em qualquer tela que não seja a
          da chamada. Arrastável; os botões aparecem com o mouse. */}
      {stageActive && stageMinimized && !(voicePipClosed && voice.sharing && !displayedRemoteScreen) && (
        <div
          ref={pipBoxRef}
          data-pip=""
          data-tema="escuro"
          className={`pip-box group/pip fixed z-40 w-[360px] max-w-[calc(100vw-32px)] rounded-lg overflow-hidden bg-black shadow-2xl${theaterMode === "pip" ? " pip-theater" : ""}`}
          style={pipPos ? { left: pipPos.x, top: pipPos.y } : { right: navMode === "group" && membersOpen ? membersWidth + 16 : 16, top: 100 }}
        >
          <div
            className="absolute inset-x-0 top-0 z-10 flex items-center gap-0.5 px-2 py-1.5 text-white bg-gradient-to-b from-black/80 to-transparent cursor-grab active:cursor-grabbing touch-none select-none"
            title="Arraste para mover"
            onPointerDown={(e) => {
              if ((e.target as HTMLElement).closest("button")) return;
              const box = pipBoxRef.current;
              if (!box) return;
              const rect = box.getBoundingClientRect();
              const dx = e.clientX - rect.left;
              const dy = e.clientY - rect.top;
              const move = (ev: PointerEvent) => {
                setPipPos({
                  x: Math.max(0, Math.min(window.innerWidth - 120, ev.clientX - dx)),
                  y: Math.max(0, Math.min(window.innerHeight - 60, ev.clientY - dy)),
                });
              };
              const up = () => {
                window.removeEventListener("pointermove", move);
                window.removeEventListener("pointerup", up);
              };
              window.addEventListener("pointermove", move);
              window.addEventListener("pointerup", up);
            }}
          >
            <span className="text-sm font-semibold truncate flex-1 min-w-0">
              {displayedRemoteScreen ? sharerName(displayedRemoteScreen.peerId) : voice.sharing ? "Sua transmissão" : (remoteSharer?.displayName ?? "Transmissão")}
            </span>
            <span className="flex items-center gap-0.5 opacity-0 group-hover/pip:opacity-100 group-focus-within/pip:opacity-100 transition-opacity">
              {voice.sharing && (
                <>
                  <button ref={pipGearBtnRef} type="button" onClick={() => setPipMenuOpen((v) => !v)} className={pipBtn} title="Qualidade da transmissão" aria-label="Opções da transmissão">
                    <IconGear className="w-4 h-4" />
                  </button>
                  {pipMenuOpen && (
                    <ShareGearMenuPortal
                      anchorRef={pipGearBtnRef}
                      quality={voice.shareQualityChoice}
                      onChangeQuality={(q) => void voice.changeShareQuality(q)}
                      onSwitchSource={() => void voice.switchShareSource("apps")}
                      onEnd={() => void voice.toggleShare()}
                      onClose={() => setPipMenuOpen(false)}
                    />
                  )}
                </>
              )}
              {displayedRemoteScreen && (
                <button type="button" onClick={() => setScreenMuted((m) => !m)} className={pipBtn} title={screenMuted ? "Ativar o som da transmissão" : "Silenciar a transmissão"} aria-label={screenMuted ? "Ativar o som da transmissão" : "Silenciar a transmissão"}>
                  {screenMuted || screenVolume === 0 ? <IconSpeakerOff className="w-4 h-4" /> : <IconSpeaker className="w-4 h-4" />}
                </button>
              )}
              <button type="button" onClick={openScreenPopout} className={pipBtn} title="Abrir em outra janela" aria-label="Abrir transmissão em janela separada">
                <IconPopout className="w-4 h-4" />
              </button>
              <button type="button" onClick={() => toggleFullscreen(pipBoxRef.current, "pip")} className={pipBtn} title={stageFullscreen || theaterMode ? "Sair da tela cheia (Esc)" : "Tela cheia"} aria-label="Tela cheia">
                <IconExpand className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setFocusPeerId(null);
                  setVoiceViewMode("focused");
                  if (voiceContextRoomId) openVoiceView(voiceContextRoomId);
                }}
                className={pipBtn}
                title="Voltar para a chamada"
                aria-label="Voltar para a chamada"
              >
                <IconReply className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  // A minha transmissão continua no ar: some só a prévia.
                  if (voice.sharing) setVoicePipClosed(true);
                  else closeScreenForMe();
                }}
                className={pipBtn}
                title={voice.sharing ? "Esconder a prévia (a transmissão continua)" : "Parar de assistir (a transmissão continua para os outros)"}
                aria-label={voice.sharing ? "Esconder a prévia" : "Fechar transmissão só para mim"}
              >
                <IconClose className="w-4 h-4" />
              </button>
            </span>
            {displayedSharerPeerId && <span className="ml-1 group-hover/pip:hidden">{renderLiveBadges(displayedSharerPeerId)}</span>}
          </div>
          {/* Go Live — quadro segurado no PiP (mesmo aviso do palco). */}
          {voice.sharing && voice.shareHeld && (
            <div className="px-2.5 pt-9 pb-1.5 bg-amber-500/15  text-[11px] text-amber-200 flex items-center justify-center gap-2 flex-wrap">
              <span>Janela minimizada: quem assiste vê o último quadro</span>
              <button type="button" onClick={() => void voice.switchShareSource("apps")} className="px-1.5 py-0.5 rounded bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold">
                Trocar janela
              </button>
              <button type="button" onClick={() => void voice.switchShareSource("screens")} className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 border border-white/20 font-bold">
                Tela inteira
              </button>
            </div>
          )}
          {displayedRemoteScreen &&
            (voice.remoteStreamMeta[displayedRemoteScreen.peerId]?.held ||
              voice.remoteStreamMeta[displayedRemoteScreen.peerId]?.heldLocal) && (
              <div className="px-2.5 pt-9 pb-1.5 bg-amber-500/15  text-[11px] text-amber-200 text-center">
                Transmissão pausada, esperando a janela voltar
              </div>
            )}
          {voice.sharing || displayedRemoteScreen ? (
            <div className="relative">
              <video
                ref={pipVideoRef}
                autoPlay
                playsInline
                muted={voice.sharing && !displayedRemoteScreen}
                onDoubleClick={() => toggleFullscreen(pipBoxRef.current, "pip")}
                className="pip-video w-full aspect-video bg-black object-contain"
                aria-label="Transmissão de tela minimizada"
              />
              {pipPreviewPaused && voice.sharing && !displayedRemoteScreen && (
                <div className="absolute inset-x-0 bottom-0 bg-black/70 text-center text-[11px] py-1 text-amber-200">Prévia pausada, o jogo está em foco</div>
              )}
            </div>
          ) : (
            <div className="aspect-video bg-black flex flex-col items-center justify-center p-3 text-center">
              <p className="text-xs font-semibold">{voice.spectating ? "Conectando à transmissão" : "Aguardando transmissão…"}</p>
              {voice.spectating && (
                <button type="button" onClick={() => voice.stopWatching()} className="mt-2 px-2.5 py-1 rounded bg-white/5 hover:bg-white/10 border border-[var(--border)] text-[11px]">
                  Parar de assistir
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {profileMember && (
        <MemberProfileCard
          member={profileMember}
          group={group}
          isSelf={profileMember.isSelf}
          statusText={profileMember.statusText ?? null}
          avatarUrl={profile?.avatarUrl ?? null}
          friendState={friendStateFor(profileMember.userId)}
          addFriendPending={sendFriendRequestByIdMut.isPending}
          onAddFriend={() => {
            if (profileMember.userId) sendFriendRequestByIdMut.mutate(profileMember.userId);
          }}
          onClose={() => setProfileMember(null)}
          onOpenPv={(m) => {
            setProfileMember(null);
            openPv(m);
          }}
          onStartCall={() => {
            const target = profileMember;
            setProfileMember(null);
            void startCallFlow(target);
          }}
          onEditAvatar={() => {
            setProfileMember(null);
            openSettings("account");
          }}
          bannerUrl={profile?.bannerUrl ?? null}
          about={profile?.about ?? null}
          voiceRoomLabel={voice.voiceRoomId && voicePanelRoom ? `${voicePanelRoom.roomName} / ${voicePanelRoom.groupName}` : null}
          onOpenVoice={() => {
            setProfileMember(null);
            if (voice.voiceRoomId) openVoiceView(voice.voiceRoomId);
          }}
        />
      )}

      {/* Cartão de hover da lista de membros (1.0.13, item 4): aparece
          perto da linha, com atraso; fica aberto enquanto o mouse
          estiver sobre ele; o clique abre o perfil completo. */}
      {hoverMember && (
        <MemberHoverCard
          member={hoverMember.member}
          group={group}
          isSelf={hoverMember.member.isSelf}
          statusText={hoverMember.member.statusText ?? null}
          avatarUrl={profile?.avatarUrl ?? null}
          onOpenPv={(m) => {
            clearHoverCard();
            openPv(m);
          }}
          onStartCall={() => {
            const target = hoverMember.member;
            clearHoverCard();
            void startCallFlow(target);
          }}
          onEditAvatar={() => {
            clearHoverCard();
            openSettings("account");
          }}
          bannerUrl={profile?.bannerUrl ?? null}
          about={profile?.about ?? null}
          x={hoverMember.x}
          y={hoverMember.y}
          onMouseEnter={cancelHoverClose}
          onMouseLeave={() => setHoverMember(null)}
          onProfile={() => {
            const target = hoverMember.member;
            clearHoverCard();
            setProfileMember(target);
          }}
        />
      )}

      {settingsOpen && (
        <SystemSettings
          tab={settingsTab}
          onTab={setSettingsTab}
          onClose={() => setSettingsOpen(false)}
          account={account}
          token={sessionToken}
          onLogout={() => logoutMut.mutate()}
          notify={notify}
          onSaveName={(name) => updateDisplayNameMut.mutate(name)}
          savingName={updateDisplayNameMut.isPending}
          voice={voice}
          isDesktop={isDesktopApp()}
          appVersion={appVersion}
          updateStatus={updateStatus}
          updateVersion={updateVersion}
          updateProgress={updateProgress}
          updateError={updateError}
          onCheckUpdates={handleCheckUpdates}
          onDownloadUpdate={handleDownloadUpdate}
          onQuitAndInstall={handleQuitAndInstall}
          autoStart={autoStart}
          autoStartSaving={autoStartSaving}
          onToggleAutoStart={handleToggleAutoStart}
          minimizeToTray={minimizeToTray}
          minimizeToTraySaving={minimizeToTraySaving}
          onToggleMinimizeToTray={handleToggleMinimizeToTray}
          avatarUrl={profile?.avatarUrl ?? null}
          onSaveAvatar={(url) => setAvatarMut.mutate(url)}
          savingAvatar={setAvatarMut.isPending}
          about={profile?.about ?? null}
          onSaveAbout={(text) => setAboutMut.mutate(text)}
          savingAbout={setAboutMut.isPending}
          bannerUrl={profile?.bannerUrl ?? null}
          onSaveBanner={(url) => setBannerMut.mutate(url)}
          savingBanner={setBannerMut.isPending}
          nameStyle={profile?.nameStyle ?? null}
          onSaveNameStyle={(s) => setNameStyleMut.mutate(s)}
          savingNameStyle={setNameStyleMut.isPending}
          statusText={profile?.statusText ?? null}
          onSaveStatusText={(txt) => setCustomStatusMut.mutate(txt)}
          savingStatusText={setCustomStatusMut.isPending}
          lgpd={state?.lgpd ?? null}
          textSize={textSize}
          onTextSize={setTextSize}
          reduceMotion={reduceMotion}
          onToggleReduceMotion={() => setReduceMotion((v) => !v)}
          highContrast={highContrast}
          onToggleHighContrast={() => setHighContrast((v) => !v)}
          onOpenDevPortal={() => setDevOpen(true)}
        />
      )}

      {/* Seletor próprio de fonte de captura (só no app de desktop). */}
      {voice.capturePicker && (
        <CaptureSourceModal
          key={voice.capturePicker.nonce}
          picker={voice.capturePicker}
          onConfirm={voice.confirmCaptureSource}
          onCancel={voice.cancelCapturePicker}
        />
      )}

      {devOpen && sessionToken && (
        <DeveloperPortal
          sessionToken={sessionToken}
          groups={(state?.groups ?? []).map((g) => ({ id: g.id, name: g.name, icon: g.icon }))}
          onClose={() => setDevOpen(false)}
          notify={notify}
        />
      )}

      {/* Config. de notificação do servidor (1.0.16 — Pacote 7, menu
          do servidor): silenciar o grupo, nível de notificação e
          ocultar canais silenciados — as mesmas actions do menu de
          botão direito, numa tela própria como no Discord. */}
      {serverNotifGroup && (
        <ServerNotificationModal
          group={serverNotifGroup}
          onClose={() => setServerNotifGroup(null)}
          onSetMute={(until) => setGroupMuteMut.mutate({ groupId: serverNotifGroup.id, mutedUntil: until })}
          onSetNotifications={(level) => setGroupNotificationsMut.mutate({ groupId: serverNotifGroup.id, level })}
          onToggleHideMuted={() => setHideMutedChannelsMut.mutate({ groupId: serverNotifGroup.id, hide: !(serverNotifGroup.mySettings?.hideMutedChannels ?? false) })}
          onToggleSuppressRoleMentions={() =>
            setGroupNotificationsMut.mutate({
              groupId: serverNotifGroup.id,
              level: serverNotifGroup.mySettings?.notifications ?? "all",
              suppressRoleMentions: !(serverNotifGroup.mySettings?.suppressRoleMentions ?? false),
            })
          }
        />
      )}

      {/* Onboarding de entrada (1.0.16 — Pacote 9, P1-1): modal com as
          perguntas "antes de entrar" — abre ao entrar num grupo com
          perguntas obrigatórias pendentes ou pela barra no chat. */}
      {onboardingGroupId && state?.groups.find((g) => g.id === onboardingGroupId) && (
        <OnboardingModal
          group={state.groups.find((g) => g.id === onboardingGroupId)!}
          token={sessionToken ?? ""}
          notify={notify}
          onClose={() => setOnboardingGroupId(null)}
        />
      )}

      {/* Diretório de Apps (1.0.16 — Pacote 7): os apps instalados no
          grupo e os comandos deles; "Usar" insere "/comando" no chat. */}
      {appsDirectoryOpen && group && (
        <AppsDirectoryModal
          groupId={group.id}
          groupName={group.name}
          token={sessionToken ?? ""}
          notify={notify}
          onClose={() => setAppsDirectoryOpen(false)}
          onUseCommand={(name) => {
            setAppsDirectoryOpen(false);
            setChatText(`/${name} `);
            chatInputRef.current?.focus();
          }}
          onOpenDevPortal={() => {
            setAppsDirectoryOpen(false);
            setDevOpen(true);
          }}
        />
      )}

      {/* ===== Menus de botão direito estilo Discord (1.0.6) ===== */}
      {userMenu &&
        (() => {
          const m = userMenu.member;
          const menuGroup = groups.find((g) => g.id === userMenu.groupId) ?? group;
          // Hierarquia (1.0.14): posição do meu cargo mais alto no grupo
          // do menu — o submenu de cargos trava o que estiver no nível
          // ou acima dele. null = sem linha de membro (admin do app).
          // Cargos sem permissão nenhuma (o VIP) não contam.
          const myHighestRolePosition = (() => {
            const me = menuGroup?.members.find((mm) => mm.isSelf);
            if (!me) return null;
            const mine = (menuGroup?.roles ?? []).filter(
              (r) => me.roleIds.includes(r.id) && (r.name === "Admin" || Object.keys(r.permissions ?? {}).length > 0),
            );
            return mine.length > 0 ? Math.min(...mine.map((r) => r.position)) : null;
          })();
          const isSelfMenu = m.isSelf;
          const friendState = friendStateFor(m.userId);
          const targetInVoice = userMenu.voiceRoomId !== null;
          // Moderação (1.0.16 — P0-3/P0-4): ações permitidas sobre este
          // membro (permissão + hierarquia; nunca eu mesmo, nunca o dono).
          const mod = moderationFor(menuGroup, m);
          const myGroups: MenuGroupRef[] = groups.map((g) => ({ id: g.id, name: g.name, icon: g.icon }));
          const acts: MenuActivity[] = groupActivities.map((a) => ({ id: a.id, name: a.name, appName: a.appName, description: a.description }));
          const close = () => setUserMenu(null);
          return (
            <UserContextMenu
              x={userMenu.x}
              y={userMenu.y}
              member={m}
              isSelf={isSelfMenu}
              isFriend={friendState === "friends"}
              isAdmin={isAdminOf(menuGroup)}
              canMoveVoice={(isAdminOf(menuGroup) || myServerPerms(menuGroup).has("moveMembers")) && targetInVoice && !isSelfMenu}
              inVoiceRoomId={userMenu.voiceRoomId}
              voiceRooms={(menuGroup?.rooms ?? []).map((r) => ({ id: r.id, name: r.name }))}
              activities={acts}
              myGroups={myGroups}
              volume={voice.peerVolumes[m.name] ?? 100}
              userMuted={m.userId ? voice.isUserMuted(m.userId) : false}
              soundMuted={m.userId ? voice.isSoundMuted(m.userId) : false}
              videoHidden={m.userId ? voice.isVideoHidden(m.userId) : false}
              isBlocked={m.userId ? blockedIds.has(m.userId) : false}
              isIgnored={m.userId ? ignoredIds.has(m.userId) : false}
              roles={(menuGroup?.roles ?? []).map((r) => ({ id: r.id, name: r.name, color: r.color, position: r.position }))}
              memberRoleIds={m.roleIds}
              myHighestRolePosition={myHighestRolePosition}
              canManageRoles={canManageRolesOf(menuGroup)}
              canKick={mod.canKick}
              canBan={mod.canBan}
              canTimeout={mod.canTimeout}
              isTimedOut={Boolean(m.timeoutUntil && m.timeoutUntil > Date.now())}
              onKick={() => {
                setKickTarget({ member: m, groupId: menuGroup?.id ?? "" });
                setKickReason("");
                close();
              }}
              onBan={() => {
                setBanTarget({ member: m, groupId: menuGroup?.id ?? "" });
                setBanReason("");
                close();
              }}
              onTimeout={() => {
                setTimeoutTarget({ member: m, groupId: menuGroup?.id ?? "" });
                setTimeoutDuration(600);
                setTimeoutReason("");
                close();
              }}
              onRemoveTimeout={() => {
                if (m.userId && menuGroup) removeTimeoutMut.mutate({ groupId: menuGroup.id, targetUserId: m.userId });
                close();
              }}
              onToggleRole={(roleId) => {
                assignRoleMut.mutate({
                  groupId: menuGroup?.id ?? "",
                  memberId: m.id,
                  roleId,
                  assign: !m.roleIds.includes(roleId),
                });
              }}
              onClose={close}
              onRequestStream={() => {
                void requestStreamFor(m, userMenu.groupId, userMenu.voiceRoomId);
                close();
              }}
              onProfile={() => {
                setProfileMember(m);
                close();
              }}
              onMention={() => {
                const name = baseMemberName(displayNameOf(m));
                setChatText((t) => (t ? `${t}@${name} ` : `@${name} `));
                chatInputRef.current?.focus();
                close();
              }}
              onMessage={() => {
                openPv(m);
                close();
              }}
              onStartCall={() => {
                void startCallFlow(m);
                close();
              }}
              onEditNote={() => {
                setNoteEditor(m);
                setNoteText(m.note ?? "");
                close();
              }}
              onEditFriendNickname={() => {
                setFriendNickEditor(m);
                setFriendNickText(m.friendNickname ?? "");
                close();
              }}
              onVolumeChange={(v) => voice.setPeerVolume(m.name, v)}
              onToggleUserMute={() => {
                if (m.userId) voice.toggleUserMute(m.userId);
              }}
              onToggleSoundMute={() => {
                if (m.userId) voice.toggleSoundMute(m.userId);
              }}
              onToggleVideoHidden={() => {
                if (m.userId) voice.toggleHiddenVideo(m.userId);
              }}
              onEditServerNickname={() => {
                setServerNickEditor({ member: m, groupId: menuGroup?.id ?? "" });
                setServerNickText(m.name !== m.baseName ? m.name : "");
                close();
              }}
              onLaunchActivity={(a) => {
                const act = groupActivities.find((x) => x.id === a.id);
                if (act) launchActivity(act);
                close();
              }}
              onOpenDevPortal={() => {
                setDevOpen(true);
                close();
              }}
              onOpenActivities={() => {
                setActivityMenuOpen(true);
                close();
              }}
              onInviteToGroup={(groupId) => {
                void inviteToGroupFor(m, groupId);
                close();
              }}
              onUnfriend={() => {
                setConfirmUnfriend(m);
                close();
              }}
              onToggleIgnore={() => {
                if (!m.userId) return;
                if (ignoredIds.has(m.userId)) unblockUserMut.mutate({ targetUserId: m.userId });
                else blockUserMut.mutate({ targetUserId: m.userId, kind: "ignore" });
                close();
              }}
              onToggleBlock={() => {
                if (!m.userId) return;
                if (blockedIds.has(m.userId)) unblockUserMut.mutate({ targetUserId: m.userId });
                else blockUserMut.mutate({ targetUserId: m.userId, kind: "block" });
                close();
              }}
              onMoveVoice={(roomId) => {
                if (!m.userId || !menuGroup) return;
                moveVoiceUserMut.mutate({ groupId: menuGroup.id, targetUserId: m.userId, toRoomId: roomId });
                close();
              }}
              onEditServerProfile={() => {
                if (menuGroup) openServerProfile(menuGroup);
                close();
              }}
              onCopyId={
                m.userId
                  ? () => {
                      void navigator.clipboard?.writeText(m.userId as string).catch(() => undefined);
                      notify("ID do usuário copiado.");
                      close();
                    }
                  : undefined
              }
            />
          );
        })()}

      {groupMenu &&
        (() => {
          const g = groupMenu.group;
          const close = () => setGroupMenu(null);
          const info: GroupMenuInfo = {
            id: g.id,
            name: g.name,
            icon: g.icon,
            inviteCode: g.inviteCode,
            mutedUntil: g.mySettings?.mutedUntil ?? null,
            notifications: g.mySettings?.notifications ?? "all",
            hideMutedChannels: g.mySettings?.hideMutedChannels ?? false,
            memberCount: g.members.length,
          };
          return (
            <GroupContextMenu
              x={groupMenu.x}
              y={groupMenu.y}
              group={info}
              canOpenServerSettings={isAdminOf(g) || myServerPerms(g).has("manageGroup") || myServerPerms(g).has("manageRoles")}
              folders={(state?.folders ?? []).map((f) => ({ id: f.id, name: f.name }))}
              currentFolderId={folderOfGroup(g.id)?.id ?? null}
              onClose={close}
              onMarkRead={() => {
                markGroupReadMut.mutate({ groupId: g.id });
                notify("Grupo marcado como lido.");
                close();
              }}
              onOpenHub={() => {
                setServerHubGroup(g);
                close();
              }}
              onCopyInvite={async () => {
                const url = `${window.location.origin}/invite/${g.inviteCode}`;
                const ok = await copyToClipboard(url);
                notify(ok ? "Link de convite copiado" : "Não consegui copiar — selecione o link e copie manualmente.");
                close();
              }}
              onSetMute={(until) => {
                setGroupMuteMut.mutate({ groupId: g.id, mutedUntil: until });
                close();
              }}
              onSetNotifications={(level) => {
                setGroupNotificationsMut.mutate({ groupId: g.id, level });
                close();
              }}
              onToggleHideMuted={() => {
                setHideMutedChannelsMut.mutate({ groupId: g.id, hide: !(g.mySettings?.hideMutedChannels ?? false) });
              }}
              onServerSettings={() => {
                openServerSettings(g);
                close();
              }}
              onPrivacySettings={() => {
                openSettings("privacy");
                close();
              }}
              onEditServerProfile={() => {
                openServerProfile(g);
                close();
              }}
              onCreateChannel={() => {
                setEditingRoomId(null);
                setModal("room");
                close();
              }}
              onCreateCategory={() => {
                setCategoryModalGroup(g);
                setCategoryName("");
                close();
              }}
              onCreateEvent={() => {
                openEventModal(g);
                close();
              }}
              onMoveToFolder={(folderId) => {
                moveGroupToFolderMut.mutate({ groupId: g.id, folderId });
                close();
              }}
              onCreateFolder={() => {
                setFolderCreateFor(g);
                setFolderName("");
                close();
              }}
              onReport={() => {
                setReportGroup(g);
                setReportReason("Spam");
                setReportDetails("");
                close();
              }}
              onLeave={() => {
                setConfirmLeaveGroup(g);
                close();
              }}
              onCopyInfo={(what) => {
                const text =
                  what === "id" ? g.id : what === "name" ? g.name : what === "invite" ? `${window.location.origin}/invite/${g.inviteCode}` : String(g.members.length);
                void navigator.clipboard?.writeText(text).catch(() => undefined);
                notify(what === "members" ? `Número de membros copiado: ${text}` : "Copiado!");
                close();
              }}
            />
          );
        })()}

      {roomMenu &&
        (() => {
          const rm = roomMenu;
          const close = () => setRoomMenu(null);
          const info: RoomMenuInfo = {
            id: rm.room.id,
            name: rm.room.name,
            muted: rm.room.muted ?? false,
            categoryId: rm.room.categoryId ?? null,
          };
          return (
            <RoomContextMenu
              x={rm.x}
              y={rm.y}
              room={info}
              canManage={canManageChannelsOf(rm.group)}
              categories={(rm.group.categories ?? []).map((c) => ({ id: c.id, name: c.name }))}
              onClose={close}
              onEdit={() => {
                setEditingRoomId(rm.room.id);
                // 1.0.16 (Pacote 6): "Editar sala" abre o modal de
                // Configurações do canal (o RoomForm continua só para
                // criar sala nova).
                setChannelSettings({ group: rm.group, room: rm.room });
                close();
              }}
              onDelete={() => {
                setEditingRoomId(rm.room.id);
                setConfirmDeleteRoom({ room: rm.room, group: rm.group });
                close();
              }}
              onToggleMute={() => {
                setRoomMutedMut.mutate({ roomId: rm.room.id, muted: !(rm.room.muted ?? false) });
                close();
              }}
              onMarkRead={() => {
                markRoomReadMut.mutate({ roomId: rm.room.id });
                close();
              }}
              onSetCategory={(categoryId) => {
                setRoomCategoryMut.mutate({ groupId: rm.group.id, roomId: rm.room.id, categoryId });
                close();
              }}
              onCopyId={() => {
                void navigator.clipboard?.writeText(rm.room.id).catch(() => undefined);
                notify("ID da sala copiado.");
                close();
              }}
            />
          );
        })()}

      {folderMenu && (
        <FolderContextMenu
          x={folderMenu.x}
          y={folderMenu.y}
          folderName={folderMenu.folderName}
          color={state?.folders.find((f) => f.id === folderMenu.folderId)?.color ?? null}
          onClose={() => setFolderMenu(null)}
          onRename={() => {
            setFolderRename({ id: folderMenu.folderId, name: folderMenu.folderName });
            setFolderName(folderMenu.folderName);
            setFolderMenu(null);
          }}
          onSetColor={(color) => {
            setGroupFolderColorMut.mutate({ folderId: folderMenu.folderId, color });
            setFolderMenu(null);
          }}
          onMarkRead={() => {
            markFolderReadMut.mutate({ folderId: folderMenu.folderId });
            setFolderMenu(null);
          }}
          onDelete={() => {
            setConfirmDeleteFolder({ id: folderMenu.folderId, name: folderMenu.folderName });
            setFolderMenu(null);
          }}
        />
      )}

      {categoryMenu && (
        <CategoryContextMenu
          x={categoryMenu.x}
          y={categoryMenu.y}
          categoryName={categoryMenu.categoryName}
          onClose={() => setCategoryMenu(null)}
          onRename={() => {
            setCategoryRename({ groupId: categoryMenu.groupId, categoryId: categoryMenu.categoryId, name: categoryMenu.categoryName });
            setCategoryName(categoryMenu.categoryName);
            setCategoryMenu(null);
          }}
          onDelete={() => {
            setConfirmDeleteCategory({ groupId: categoryMenu.groupId, categoryId: categoryMenu.categoryId, name: categoryMenu.categoryName });
            setCategoryMenu(null);
          }}
        />
      )}

      {/* Barra da chamada 1:1 (1.0.6): fixa embaixo, em qualquer tela. */}
      {callState && callState.phase === "active" && voice.voiceRoomId === `call-${callState.callId}` && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-[var(--surface-2)] border border-[var(--border-strong)] shadow-2xl">
          <span className="w-2 h-2 rounded-full bg-[var(--accent)] animate-pulse shrink-0" />
          <span className="text-xs font-bold">📞 Chamada com {callState.targetName}</span>
          <span className="text-[11px] text-[var(--dim)]">{voice.participants.length} na chamada</span>
          <button type="button" onClick={() => void endCall(callState.callId)} className="px-3 py-1.5 rounded-lg bg-[var(--danger)] hover:bg-[var(--danger-hover)] text-white text-xs font-semibold">
            Encerrar chamada
          </button>
        </div>
      )}

      {callState?.phase === "calling" && (
        <Modal title={`📞 Chamando ${callState.targetName}…`} onClose={() => void endCall(callState.callId)}>
          <p className="text-sm text-[var(--dim)]">Aguardando {callState.targetName} atender a chamada…</p>
          <div className="flex justify-end">
            <button type="button" onClick={() => void endCall(callState.callId)} className="px-4 py-2 rounded-xl bg-[var(--danger)] hover:bg-[var(--danger-hover)] text-white text-sm font-semibold">
              Cancelar chamada
            </button>
          </div>
        </Modal>
      )}

      {incomingCall && (
        <Modal title={`📞 Chamada de ${incomingCall.fromName}`} onClose={() => setIncomingCall(null)}>
          <p className="text-sm text-[var(--dim)]">{incomingCall.fromName} está te ligando.</p>
          <div className="flex gap-2 justify-end">
            <button type="button" onClick={() => void declineCall(incomingCall.callId, incomingCall.notificationId)} className={btnGhost}>
              Recusar
            </button>
            <button
              type="button"
              onClick={() => void acceptCall(incomingCall.callId, incomingCall.fromUserId, incomingCall.fromName, incomingCall.notificationId)}
              className={btnPrimary}
            >
              Aceitar
            </button>
          </div>
        </Modal>
      )}

      {/* ===== Modais dos menus de botão direito (1.0.6) ===== */}
      {noteEditor && (
        <Modal title={`📝 Nota sobre ${displayNameOf(noteEditor)}`} onClose={() => setNoteEditor(null)}>
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              if (!noteEditor.userId) return;
              setUserNoteMut.mutate({ targetUserId: noteEditor.userId, note: noteText.trim() });
              setNoteEditor(null);
            }}
            className="space-y-3"
          >
            <textarea
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              rows={4}
              placeholder="Escreva uma nota sobre esta pessoa…"
              aria-label="Nota sobre esta pessoa"
              className={inputCls}
              autoFocus
            />
            <p className="text-[11px] text-[var(--dim)]">Visível apenas para você. Deixe em branco para apagar a nota.</p>
            <div className="flex gap-2 justify-end">
              <button type="button" onClick={() => setNoteEditor(null)} className={btnGhost}>
                Cancelar
              </button>
              <button type="submit" className={btnPrimary} disabled={setUserNoteMut.isPending || !noteEditor.userId}>
                Salvar nota
              </button>
            </div>
          </form>
        </Modal>
      )}

      {friendNickEditor && (
        <Modal title={`🏷️ Apelido de amigo — ${displayNameOf(friendNickEditor)}`} onClose={() => setFriendNickEditor(null)}>
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              if (!friendNickEditor.userId) return;
              setFriendNicknameMut.mutate({ friendUserId: friendNickEditor.userId, nickname: friendNickText.trim() });
              setFriendNickEditor(null);
            }}
            className="space-y-3"
          >
            <input
              value={friendNickText}
              onChange={(e) => setFriendNickText(e.target.value)}
              type="text"
              placeholder="Apelido que só você vê"
              aria-label="Apelido de amigo"
              className={inputCls}
              autoFocus
            />
            <p className="text-[11px] text-[var(--dim)]">Deixe em branco para apagar o apelido.</p>
            <div className="flex gap-2 justify-end">
              <button type="button" onClick={() => setFriendNickEditor(null)} className={btnGhost}>
                Cancelar
              </button>
              <button type="submit" className={btnPrimary} disabled={setFriendNicknameMut.isPending || !friendNickEditor.userId}>
                Salvar apelido
              </button>
            </div>
          </form>
        </Modal>
      )}

      {serverNickEditor && (
        <Modal title={`✏️ Alterar apelido — ${displayNameOf(serverNickEditor.member)}`} onClose={() => setServerNickEditor(null)}>
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              if (!serverNickEditor.member.userId) return;
              setServerNicknameMut.mutate({ groupId: serverNickEditor.groupId, targetUserId: serverNickEditor.member.userId, nickname: serverNickText.trim() });
              setServerNickEditor(null);
            }}
            className="space-y-3"
          >
            <input
              value={serverNickText}
              onChange={(e) => setServerNickText(e.target.value)}
              type="text"
              placeholder="Apelido neste servidor"
              aria-label="Apelido no servidor"
              className={inputCls}
              autoFocus
            />
            <p className="text-[11px] text-[var(--dim)]">Só o admin do grupo pode alterar. Deixe em branco para limpar o apelido.</p>
            <div className="flex gap-2 justify-end">
              <button type="button" onClick={() => setServerNickEditor(null)} className={btnGhost}>
                Cancelar
              </button>
              <button type="submit" className={btnPrimary} disabled={setServerNicknameMut.isPending || !serverNickEditor.member.userId}>
                Salvar apelido
              </button>
            </div>
          </form>
        </Modal>
      )}

      {confirmUnfriend && (
        <Modal title="💔 Desfazer amizade" onClose={() => setConfirmUnfriend(null)}>
          <p className="text-sm">Desfazer amizade com {displayNameOf(confirmUnfriend)}?</p>
          <div className="flex gap-2 justify-end">
            <button type="button" onClick={() => setConfirmUnfriend(null)} className={btnGhost}>
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => {
                if (confirmUnfriend.userId) removeFriendMut.mutate(confirmUnfriend.userId);
                setConfirmUnfriend(null);
              }}
              className="px-4 py-2 rounded-xl bg-[var(--danger)] hover:bg-[var(--danger-hover)] text-white text-sm font-semibold"
            >
              Desfazer amizade
            </button>
          </div>
        </Modal>
      )}

      {/* Tela de aceite das regras (1.0.16 — P0-8): aberta pela barra
          "conclua mais algumas etapas" no chat. Lista as regras do
          grupo em ordem e, quando houver, aponta o canal de regras. */}
      {rulesModalOpen && group && (
        <Modal title={`📜 Regras do servidor — ${group.name}`} onClose={() => setRulesModalOpen(false)}>
          <div className="space-y-3">
            {group.rulesChannelId &&
              (() => {
                const ch = group.rooms.find((r) => r.id === group.rulesChannelId);
                return ch ? (
                  <p className="text-xs text-[var(--dim)]">As regras também estão no canal #{ch.name} deste grupo.</p>
                ) : null;
              })()}
            {group.rules.length === 0 ? (
              <p className="text-sm text-[var(--dim)]">Este grupo não tem regras configuradas.</p>
            ) : (
              <ol className="space-y-2 list-decimal list-inside">
                {group.rules.map((r) => (
                  <li key={r.id} className="text-sm break-words">
                    {r.text}
                  </li>
                ))}
              </ol>
            )}
            {selfMember && !selfMember.rulesAccepted && !selfMember.verified ? (
              <button
                type="button"
                onClick={() => acceptServerRulesMut.mutate({ groupId: group.id })}
                disabled={acceptServerRulesMut.isPending}
                className={btnPrimary + " disabled:opacity-40"}
              >
                ✅ Eu li e aceito as regras
              </button>
            ) : (
              <p className="text-xs text-[var(--dim)]">Você já aceitou as regras ou foi verificado manualmente.</p>
            )}
          </div>
        </Modal>
      )}

      {serverSettingsGroup &&
        (() => {
          // 1.0.16 (Pacote 6): o grupo vem do estado VIVO, não do
          // snapshot da abertura — senão um cargo criado na aba Cargos
          // (ou qualquer mudança) só apareceria ao reabrir o modal.
          // Direto do estado: `groups` traz a prévia dos cargos por cima.
          const g = state?.groups.find((x) => x.id === serverSettingsGroup.id) ?? serverSettingsGroup;
          const admin = isAdminOf(g);
          // Com cargos por salvar, a barra avisa e a janela fica.
          const canLeave = () => rolesGuardRef.current?.() ?? true;
          return (
            <Modal title={`Configurações de ${g.name}`} onClose={() => { if (canLeave()) setServerSettingsGroup(null); }} xwide clear={serverSettingsTab === "roles"}>
              {/* Layout estilo Discord (1.0.14): sidebar esquerda com as
                  seções e o conteúdo à direita. Nenhuma função foi
                  removida — só reorganizada por aba. */}
              <div className="flex gap-5 items-start">
                <aside className="w-44 shrink-0 sticky top-0 space-y-1 max-h-[75vh] overflow-y-auto custom-scroll pr-1" aria-label="Seções das configurações do servidor">
                  {(() => {
                    // Shell completo das Config. do servidor (1.0.16 —
                    // Pacote 7): TODAS as seções da inspeção (seção 11),
                    // nesta ordem, com os grupos do Discord. "Diretório
                    // de Apps" NÃO é aba — abre a página de apps (a
                    // inspeção diz que não é página de configurações).
                    const perms = myServerPerms(g);
                    const canManage = admin || perms.has("manageGroup");
                    type NavItem =
                      | { kind: "tab"; id: ServerSettingsTab; label: string }
                      | { kind: "header"; label: string }
                      | { kind: "action"; id: "apps-directory"; label: string };
                    const items: NavItem[] = [
                      { kind: "tab", id: "overview", label: "📋 Perfil do servidor" },
                      ...(canManage
                        ? [
                            { kind: "tab", id: "tag", label: "🏷️ Tag do servidor" } as NavItem,
                            { kind: "tab", id: "engagement", label: "📈 Engajamento" } as NavItem,
                          ]
                        : []),
                      { kind: "tab", id: "boosts", label: "💎 Vantagens de Impulso" },
                      { kind: "header", label: "Expressões" },
                      { kind: "tab", id: "emoji", label: "😀 Emoji" },
                      { kind: "header", label: "Pessoas" },
                      ...(admin || ["manageGroup", "manageRoles", "kick", "ban", "timeout"].some((x) => perms.has(x))
                        ? [{ kind: "tab", id: "members", label: "👥 Membros" } as NavItem]
                        : []),
                      { kind: "tab", id: "roles", label: "👑 Cargos" },
                      { kind: "tab", id: "invites", label: "🔗 Convites" },
                      { kind: "tab", id: "access", label: "🚪 Acesso" },
                      { kind: "tab", id: "onboarding", label: "🎯 Canais e Cargos" },
                      { kind: "header", label: "Apps" },
                      { kind: "tab", id: "integrations", label: "🔌 Integrações" },
                      { kind: "action", id: "apps-directory", label: "▦ Diretório de Apps" },
                      ...(admin || perms.has("manageRoles")
                        ? [{ kind: "tab", id: "commands", label: "🤖 Comandos" } as NavItem]
                        : []),
                      { kind: "header", label: "Moderação" },
                      ...(admin || ["manageGroup", "kick", "ban"].some((x) => perms.has(x))
                        ? [{ kind: "tab", id: "security", label: "🚨 Configurações de Segurança" } as NavItem]
                        : []),
                      ...(admin || perms.has("viewAuditLog")
                        ? [{ kind: "tab", id: "audit", label: "📜 Registro de Auditoria" } as NavItem]
                        : []),
                      ...(admin || perms.has("ban")
                        ? [{ kind: "tab", id: "bans", label: "🔨 Banimentos" } as NavItem]
                        : []),
                      ...(canManage
                        ? [{ kind: "tab", id: "automod", label: "🛡️ AutoMod" } as NavItem]
                        : []),
                      ...(admin || perms.has("viewAnalytics") || perms.has("manageGroup")
                        ? [{ kind: "tab", id: "analytics", label: "📊 Análises" } as NavItem]
                        : []),
                      { kind: "tab", id: "community", label: "🌐 Habilitar comunidade" },
                      { kind: "tab", id: "template", label: "📄 Modelo do servidor" },
                      ...(admin
                        ? [
                            { kind: "tab", id: "transfer", label: "🔄 Transferir admin" } as NavItem,
                            { kind: "tab", id: "reports", label: "🚩 Denúncias" } as NavItem,
                            { kind: "tab", id: "delete", label: "🗑️ Excluir grupo" } as NavItem,
                          ]
                        : []),
                    ];
                    return items.map((item, i) => {
                      if (item.kind === "header") {
                        return (
                          <p key={`h-${i}`} className="px-3 pt-3 pb-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--dim)]">
                            {item.label}
                          </p>
                        );
                      }
                      if (item.kind === "action") {
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              if (!canLeave()) return;
                              setServerSettingsGroup(null);
                              setAppsDirectoryOpen(true);
                            }}
                            className="w-full text-left px-3 py-2 rounded-lg text-sm font-medium transition text-[var(--dim)] hover:bg-white/5 hover:text-white"
                          >
                            {item.label}
                          </button>
                        );
                      }
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => { if (item.id !== serverSettingsTab && canLeave()) setServerSettingsTab(item.id); }}
                          aria-current={serverSettingsTab === item.id ? "true" : undefined}
                          className={`w-full text-left px-3 py-2 rounded-lg text-sm font-medium transition ${
                            serverSettingsTab === item.id
                              ? "bg-white/10 text-white"
                              : item.id === "delete"
                                ? "text-rose-300 hover:bg-rose-500/10"
                                : "text-[var(--dim)] hover:bg-white/5 hover:text-white"
                          }`}
                        >
                          {item.label}
                        </button>
                      );
                    });
                  })()}
                </aside>
                <div className="flex-1 min-w-0">
                {serverSettingsTab === "overview" && (
                <section className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Nome e ícone</p>
                  <div className="flex gap-2 flex-wrap">
                    <input value={serverSettingsName} onChange={(e) => setServerSettingsName(e.target.value)} type="text" aria-label="Nome do grupo" className={`${inputCls} flex-1 min-w-[200px]`} />
                    <select
                      value={isImageIcon(serverSettingsIcon) ? "" : serverSettingsIcon}
                      onChange={(e) => {
                        setServerSettingsIcon(e.target.value);
                        setServerSettingsIconUrl("");
                      }}
                      className={inputCls + " w-32"}
                      aria-label="Ícone do grupo"
                    >
                      <option value="">Ícone…</option>
                      <option value="🛡️">🛡️ Escudo</option>
                      <option value="⚔️">⚔️ Espadas</option>
                      <option value="👑">👑 Coroa</option>
                      <option value="🔮">🔮 Orbe</option>
                      <option value="🌑">🌑 Eclipse</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        const args: { groupId: string; name?: string; icon?: string; description?: string | null; bannerColor?: string | null; features?: string[] } = { groupId: g.id };
                        if (serverSettingsName.trim() && serverSettingsName.trim() !== g.name) args.name = serverSettingsName.trim();
                        const iconToSave = serverSettingsIconUrl.trim() ? serverSettingsIconUrl.trim() : serverSettingsIcon;
                        if (iconToSave !== g.icon) args.icon = iconToSave;
                        // Perfil do servidor (1.0.16 — P0-13): só envia
                        // o que mudou; descrição vazia limpa, faixa
                        // vazia limpa, tags comparadas por conteúdo.
                        if (serverSettingsDescription.trim() !== (g.description ?? "")) args.description = serverSettingsDescription.trim();
                        if (serverSettingsBannerColor !== (g.bannerColor ?? "")) args.bannerColor = serverSettingsBannerColor ? serverSettingsBannerColor : null;
                        if (JSON.stringify(serverSettingsFeatures) !== JSON.stringify(g.features ?? [])) args.features = serverSettingsFeatures;
                        if (args.name || args.icon || args.description !== undefined || args.bannerColor !== undefined || args.features) updateGroupMut.mutate(args);
                      }}
                      disabled={updateGroupMut.isPending}
                      className={btnPrimary}
                    >
                      Salvar
                    </button>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <label className="px-3 py-2 rounded-xl bg-white/5 border border-[var(--border)] text-xs font-semibold cursor-pointer hover:bg-white/10">
                      🖼️ Enviar foto ou GIF
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        aria-label="Enviar foto ou GIF de ícone do grupo"
                        onChange={(e) => {
                          void handleGroupIconFile(e.target.files?.[0]);
                          e.target.value = "";
                        }}
                      />
                    </label>
                    <input
                      value={serverSettingsIconUrl}
                      onChange={(e) => setServerSettingsIconUrl(e.target.value)}
                      type="url"
                      placeholder="…ou cole o link da imagem/GIF"
                      aria-label="Link da foto ou GIF de ícone do grupo"
                      className={`${inputCls} flex-1 min-w-[180px]`}
                    />
                    {isImageIcon(serverSettingsIcon) && (
                      <button
                        type="button"
                        onClick={() => {
                          setServerSettingsIcon("🛡️");
                          setServerSettingsIconUrl("");
                        }}
                        className="px-2 py-1 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs"
                      >
                        Remover imagem
                      </button>
                    )}
                  </div>
                  {isImageIcon(serverSettingsIcon) && (
                    <div className="flex items-center gap-2">
                      <GroupIcon icon={serverSettingsIcon} imgClassName="w-10 h-10 rounded-xl object-cover" />
                      <p className="text-[11px] text-[var(--dim)]">Prévia do ícone — o GIF anima sozinho. Clique em Salvar para aplicar.</p>
                    </div>
                  )}
                  {serverSettingsIconError && <p className="text-[11px] text-rose-300">{serverSettingsIconError}</p>}
                  {/* Perfil do servidor (1.0.16 — P0-13, Pacote 4):
                      descrição, faixa e características/tags. "Jogos
                      jogados" fica para P1 (o FinFo não detecta jogos)
                      e "Perfil privado" não se aplica (grupos do FinFo
                      já são privados). Salva junto com nome/ícone no
                      botão Salvar acima. */}
                  <div className="pt-3 mt-1 border-t border-[var(--border)] space-y-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Perfil do servidor</p>
                    <label className="block text-xs text-[var(--dim)] space-y-1">
                      Descrição
                      <textarea
                        value={serverSettingsDescription}
                        onChange={(e) => setServerSettingsDescription(e.target.value)}
                        maxLength={1024}
                        rows={3}
                        placeholder="Descreva o grupo para quem entrar por convite…"
                        aria-label="Descrição do grupo"
                        className={inputCls + " w-full resize-y"}
                      />
                    </label>
                    <div className="space-y-1">
                      <p className="text-xs text-[var(--dim)]">Faixa (cor do cartão do grupo)</p>
                      <div className="flex items-center gap-2 flex-wrap">
                        <input
                          type="color"
                          value={serverSettingsBannerColor || "#5865f2"}
                          onChange={(e) => setServerSettingsBannerColor(e.target.value)}
                          aria-label="Cor da faixa do grupo"
                          className="w-9 h-9 rounded-lg bg-transparent cursor-pointer"
                        />
                        <input
                          value={serverSettingsBannerColor}
                          onChange={(e) => setServerSettingsBannerColor(e.target.value)}
                          type="text"
                          placeholder="#5865f2 (vazio = sem faixa)"
                          aria-label="Cor da faixa em hex"
                          className={inputCls + " w-44"}
                        />
                        {serverSettingsBannerColor && (
                          <button type="button" onClick={() => setServerSettingsBannerColor("")} className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-xs">
                            Sem faixa
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs text-[var(--dim)]">Características / tags (máx. 20)</p>
                      <div className="flex flex-wrap gap-1.5">
                        {serverSettingsFeatures.map((f) => (
                          <span key={f} className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-white/5 border border-[var(--border)] text-xs">
                            {f}
                            <button type="button" onClick={() => setServerSettingsFeatures((v) => v.filter((x) => x !== f))} aria-label={`Remover tag ${f}`} className="text-[var(--dim)] hover:text-white">
                              ✕
                            </button>
                          </span>
                        ))}
                      </div>
                      <div className="flex gap-2">
                        <input
                          value={serverSettingsNewFeature}
                          onChange={(e) => setServerSettingsNewFeature(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key !== "Enter") return;
                            e.preventDefault();
                            const v = serverSettingsNewFeature.trim().slice(0, 30);
                            if (v && serverSettingsFeatures.length < 20 && !serverSettingsFeatures.includes(v)) {
                              setServerSettingsFeatures((old) => [...old, v]);
                              setServerSettingsNewFeature("");
                            }
                          }}
                          type="text"
                          maxLength={30}
                          placeholder="Nova tag… (Enter para adicionar)"
                          aria-label="Nova característica do grupo"
                          className={inputCls + " flex-1 min-w-[140px]"}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const v = serverSettingsNewFeature.trim().slice(0, 30);
                            if (v && serverSettingsFeatures.length < 20 && !serverSettingsFeatures.includes(v)) {
                              setServerSettingsFeatures((old) => [...old, v]);
                              setServerSettingsNewFeature("");
                            }
                          }}
                          className={btnGhost + " text-xs"}
                        >
                          + Adicionar
                        </button>
                      </div>
                    </div>
                    {(g.description || g.bannerColor || (g.features ?? []).length > 0) && (
                      <div className="rounded-xl overflow-hidden border border-[var(--border)]">
                        {g.bannerColor && <div className="h-2" style={{ backgroundColor: g.bannerColor }} />}
                        <div className="p-2.5 bg-black/25 space-y-1">
                          <p className="text-xs font-bold flex items-center gap-1.5">
                            <GroupIcon icon={g.icon} className="text-sm" imgClassName="w-5 h-5 rounded object-cover" /> {g.name}
                          </p>
                          {g.description && <p className="text-xs text-[var(--dim)] whitespace-pre-wrap break-words">{g.description}</p>}
                          {(g.features ?? []).length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {g.features.map((f) => (
                                <span key={f} className="px-2 py-0.5 rounded-full bg-white/5 border border-[var(--border)] text-[11px]">{f}</span>
                              ))}
                            </div>
                          )}
                          <p className="text-[11px] text-[var(--muted)]">Prévia do cartão — salva para aplicar as mudanças.</p>
                        </div>
                      </div>
                    )}
                  </div>
                </section>
                )}
                {serverSettingsTab === "invites" && (
                <>
                <section className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Convite</p>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="mono text-xs font-bold break-all">{g.inviteCode}</span>
                    <button
                      type="button"
                      onClick={async () => {
                        const url = `${window.location.origin}/invite/${g.inviteCode}`;
                        const ok = await copyToClipboard(url);
                        notify(ok ? "Link de convite copiado" : "Não consegui copiar — selecione o link e copie manualmente.");
                      }}
                      className={btnGhost + " text-xs"}
                    >
                      🔗 Copiar link
                    </button>
                    <button
                      type="button"
                      onClick={() => regenInviteForMut.mutate({ groupId: g.id })}
                      disabled={regenInviteForMut.isPending}
                      className={btnGhost + " text-xs"}
                    >
                      ↻ Regenerar convite
                    </button>
                  </div>
                  <p className="text-[11px] text-[var(--dim)]">Regenerar revoga o convite anterior e copia o link novo.</p>
                </section>
                {/* Convite personalizado (1.0.16 — Pacote 10, P1-14): só
                    o admin define o código FNF próprio do grupo. */}
                {admin && <VanityCodeSection group={g} token={sessionToken ?? ""} notify={notify} />}
                {/* Convites com expiração/uso (1.0.9): gerenciar os convites
                    ativos do grupo; o código principal continua acima. */}
                <GroupInvitesSection groupId={g.id} token={sessionToken ?? ""} notify={notify} />
                </>
                )}
                {serverSettingsTab === "roles" && (
                  <RoleManager
                    key={g.id}
                    group={g}
                    canManage={canManageRolesOf(g)}
                    leaveGuard={rolesGuardRef}
                    onPreview={previewRoles}
                    actions={{
                      create: (args) => createRoleForMut.mutateAsync({ groupId: g.id, ...args }),
                      update: (args) => updateRoleForMut.mutateAsync({ groupId: g.id, ...args }),
                      remove: (args) => deleteRoleForMut.mutateAsync({ groupId: g.id, ...args }),
                      reorder: (args) => reorderRolesForMut.mutateAsync({ groupId: g.id, ...args }),
                      setPermissions: (args) => setRolePermissionsForMut.mutateAsync({ groupId: g.id, ...args }),
                      setEveryone: (args) => setEveryonePermissionsForMut.mutateAsync({ groupId: g.id, ...args }),
                      assign: (args) => assignRoleMut.mutateAsync({ groupId: g.id, ...args }),
                    }}
                    onViewAsRoles={(roleIds) => {
                      setServerSettingsGroup(null);
                      void startPreview(g, roleIds);
                    }}
                  />
                )}
                {serverSettingsTab === "transfer" && admin && (
                  <section className="space-y-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Transferir admin</p>
                    <div className="flex gap-2 flex-wrap">
                      <select value={transferTargetId} onChange={(e) => setTransferTargetId(e.target.value)} className={inputCls + " flex-1 min-w-[200px]"} aria-label="Novo admin do grupo">
                        <option value="">Escolha um membro…</option>
                        {g.members
                          .filter((m) => !m.isSelf)
                          .map((m) => (
                            <option key={m.id} value={m.id}>
                              {baseMemberName(m.name)}
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          const target = g.members.find((m) => m.id === transferTargetId);
                          if (target?.userId) transferAdminMut.mutate({ groupId: g.id, targetUserId: target.userId });
                        }}
                        disabled={transferAdminMut.isPending || !transferTargetId}
                        className={btnPrimary}
                      >
                        Transferir
                      </button>
                    </div>
                    <p className="text-[11px] text-[var(--dim)]">Você deixa de ser admin e o membro escolhido vira o admin do grupo.</p>
                  </section>
                )}
                {serverSettingsTab === "reports" && admin && (
                  <section className="space-y-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Denúncias do servidor</p>
                    {(reportsQuery.data?.reports ?? []).length === 0 ? (
                      <p className="text-xs text-[var(--dim)]">Nenhuma denúncia neste grupo.</p>
                    ) : (
                      <div className="space-y-1.5">
                        {(reportsQuery.data?.reports ?? []).map((r) => (
                          <div key={r.id} className="p-2.5 rounded-lg bg-black/30 border border-[var(--border)]">
                            <p className="text-xs font-bold">
                              {r.reason} <span className="font-normal text-[var(--dim)]">— por {r.reporterName}</span>
                            </p>
                            {r.details && <p className="text-xs text-[var(--dim)] mt-0.5 break-words">{r.details}</p>}
                            <p className="text-[11px] text-[var(--muted)] mt-1">
                              {formatMessageTime(typeof r.createdAt === "number" ? new Date(r.createdAt).toISOString() : (r.createdAt as string | null | undefined), "")} · {r.status === "pending" ? "pendente" : r.status === "resolved" ? "resolvida" : "descartada"}
                            </p>
                            {r.status === "pending" && (
                              <div className="flex gap-1.5 mt-2">
                                <button
                                  type="button"
                                  onClick={() => resolveServerReportMut.mutate({ groupId: g.id, reportId: r.id, status: "resolved" })}
                                  className="px-2 py-1 rounded-lg bg-[var(--accent)]/15 hover:bg-[var(--accent)]/25 text-[var(--accent-soft)] text-[11px] font-semibold"
                                >
                                  Resolver
                                </button>
                                <button
                                  type="button"
                                  onClick={() => resolveServerReportMut.mutate({ groupId: g.id, reportId: r.id, status: "dismissed" })}
                                  className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-[11px]"
                                >
                                  Descartar
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                )}
                {serverSettingsTab === "members" && (
                  <MembersAdminTab
                    group={g}
                    token={sessionToken ?? ""}
                    notify={notify}
                    onTimeout={(m) => {
                      setTimeoutTarget({ member: m, groupId: g.id });
                      setTimeoutDuration(600);
                      setTimeoutReason("");
                    }}
                    onKick={(m) => {
                      setKickTarget({ member: m, groupId: g.id });
                      setKickReason("");
                    }}
                    onBan={(m) => {
                      setBanTarget({ member: m, groupId: g.id });
                      setBanReason("");
                    }}
                  />
                )}
                {serverSettingsTab === "audit" && <AuditLogTab group={g} token={sessionToken ?? ""} />}
                {serverSettingsTab === "bans" && <BansTab group={g} token={sessionToken ?? ""} notify={notify} />}
                {serverSettingsTab === "automod" && <AutomodTab group={g} token={sessionToken ?? ""} notify={notify} />}
                {serverSettingsTab === "security" && (
                  <SecurityTab
                    group={g}
                    token={sessionToken ?? ""}
                    notify={notify}
                    canEditRules={admin || myServerPerms(g).has("manageGroup")}
                    onOpenAutomod={() => setServerSettingsTab("automod")}
                  />
                )}
                {serverSettingsTab === "commands" && <CommandOverridesTab group={g} token={sessionToken ?? ""} notify={notify} />}
                {/* Pacote 7 (1.0.16): shell completo das Config. do servidor. */}
                {serverSettingsTab === "tag" && (
                  <ServerTagTab
                    group={g}
                    canEdit={admin || myServerPerms(g).has("manageGroup")}
                    saving={setServerTagMut.isPending}
                    onSave={(args) => setServerTagMut.mutate({ groupId: g.id, ...args })}
                  />
                )}
                {serverSettingsTab === "engagement" && (
                  <EngagementTab
                    group={g}
                    canEdit={admin || myServerPerms(g).has("manageGroup")}
                    saving={setServerEngagementMut.isPending}
                    onSave={(args) => setServerEngagementMut.mutate({ groupId: g.id, ...args })}
                    welcomeSaving={setWelcomeSettingsMut.isPending}
                    onSaveWelcome={(args) => setWelcomeSettingsMut.mutate({ groupId: g.id, ...args })}
                  />
                )}
                {serverSettingsTab === "boosts" && <BoostPerksTab />}
                {serverSettingsTab === "emoji" && (
                  <EmojiTab group={g} token={sessionToken ?? ""} notify={notify} canManage={admin || myServerPerms(g).has("manageExpressions") || myServerPerms(g).has("manageGroup")} />
                )}
                {serverSettingsTab === "access" && (
                  <AccessTab
                    group={g}
                    token={sessionToken ?? ""}
                    notify={notify}
                    onOpenSecurity={() => setServerSettingsTab("security")}
                    onOpenOnboarding={() => setServerSettingsTab("onboarding")}
                    canManageJoin={admin || myServerPerms(g).has("manageGroup")}
                    canReview={admin || myServerPerms(g).has("kick") || myServerPerms(g).has("manageGroup")}
                  />
                )}
                {serverSettingsTab === "onboarding" && (
                  <OnboardingTab
                    group={g}
                    token={sessionToken ?? ""}
                    notify={notify}
                    canManage={admin || (myServerPerms(g).has("manageGroup") && myServerPerms(g).has("manageRoles"))}
                  />
                )}
                {serverSettingsTab === "integrations" && <IntegrationsTab group={g} token={sessionToken ?? ""} notify={notify} />}
                {serverSettingsTab === "community" && (
                  <CommunityTab onOpenSecurity={() => setServerSettingsTab("security")} onOpenEngagement={() => setServerSettingsTab("engagement")} />
                )}
                {serverSettingsTab === "template" && <TemplateTab group={g} token={sessionToken ?? ""} notify={notify} />}
                {serverSettingsTab === "analytics" && <AnalyticsTab group={g} token={sessionToken ?? ""} />}
                {serverSettingsTab === "delete" && admin && (
                  <section className="space-y-2 border-t border-[var(--border)] pt-4">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-rose-300">Zona de perigo</p>
                    {confirmDeleteServer ? (
                      <div className="space-y-1.5">
                        <p className="text-xs text-rose-300 font-semibold">Excluir “{g.name}” para todo mundo? Não dá para desfazer.</p>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              deleteGroupForMut.mutate({ groupId: g.id });
                              setConfirmDeleteServer(false);
                              setServerSettingsGroup(null);
                            }}
                            disabled={deleteGroupForMut.isPending}
                            className="px-3 py-2 rounded-lg bg-[var(--danger)] hover:bg-[var(--danger-hover)] text-white text-sm font-semibold disabled:opacity-50"
                          >
                            {deleteGroupForMut.isPending ? "Excluindo…" : "Sim, excluir"}
                          </button>
                          <button type="button" onClick={() => setConfirmDeleteServer(false)} className={btnGhost}>
                            Cancelar
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button type="button" onClick={() => setConfirmDeleteServer(true)} className="w-full text-left px-2.5 py-2 rounded-lg text-sm text-rose-300 hover:bg-rose-500/15">
                        🗑️ Excluir grupo
                      </button>
                    )}
                  </section>
                )}
                </div>
              </div>
            </Modal>
          );
        })()}

      {/* Central do Servidor (1.0.16 — Pacote 10, P1-18): página do grupo
          com descrição, membros em destaque e jogos que a galera joga. */}
      {serverHubGroup && <ServerHubModal group={serverHubGroup} token={sessionToken ?? ""} onClose={() => setServerHubGroup(null)} />}

      {/* ===== Moderação (1.0.16 — P0-3/P0-4): castigar, expulsar, banir.
          Motivo obrigatório; o servidor registra tudo no audit log. */}
      {timeoutTarget && (
        <Modal title={`⏱️ Castigar ${displayNameOf(timeoutTarget.member)}`} onClose={() => setTimeoutTarget(null)}>
          <div className="space-y-3">
            <p className="text-xs text-[var(--dim)]">
              Em castigo, a pessoa continua lendo tudo, mas não pode enviar mensagens, reagir, entrar na voz nem transmitir tela/vídeo. O castigo expira sozinho.
            </p>
            <div>
              <label htmlFor="timeout-duration" className="block text-xs text-[var(--dim)] mb-1">Duração</label>
              <select
                id="timeout-duration"
                value={timeoutDuration}
                onChange={(e) => setTimeoutDuration(Number(e.target.value))}
                className={inputCls}
              >
                <option value={60}>60 segundos</option>
                <option value={300}>5 minutos</option>
                <option value={600}>10 minutos</option>
                <option value={3600}>1 hora</option>
                <option value={86400}>1 dia</option>
                <option value={604800}>1 semana</option>
              </select>
            </div>
            <div>
              <label htmlFor="timeout-reason" className="block text-xs text-[var(--dim)] mb-1">Motivo (obrigatório — vai para o registro de auditoria)</label>
              <input
                id="timeout-reason"
                value={timeoutReason}
                onChange={(e) => setTimeoutReason(e.target.value)}
                type="text"
                placeholder="Ex.: spam no chat"
                maxLength={500}
                className={inputCls}
              />
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={!timeoutReason.trim() || timeoutMemberMut.isPending}
                onClick={() => {
                  if (!timeoutTarget.member.userId) return;
                  timeoutMemberMut.mutate({
                    groupId: timeoutTarget.groupId,
                    targetUserId: timeoutTarget.member.userId,
                    durationSeconds: timeoutDuration,
                    reason: timeoutReason.trim(),
                  });
                }}
                className="px-3 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-semibold disabled:opacity-50"
              >
                {timeoutMemberMut.isPending ? "Aplicando…" : "Castigar"}
              </button>
              <button type="button" onClick={() => setTimeoutTarget(null)} className={btnGhost}>Cancelar</button>
            </div>
          </div>
        </Modal>
      )}
      {kickTarget && (
        <Modal title={`🚪 Expulsar ${displayNameOf(kickTarget.member)}`} onClose={() => setKickTarget(null)}>
          <div className="space-y-3">
            <p className="text-xs text-[var(--dim)]">
              A pessoa sai do grupo, mas pode voltar com um novo convite. Para bloquear o retorno, use Banir.
            </p>
            <div>
              <label htmlFor="kick-reason" className="block text-xs text-[var(--dim)] mb-1">Motivo (obrigatório — vai para o registro de auditoria)</label>
              <input
                id="kick-reason"
                value={kickReason}
                onChange={(e) => setKickReason(e.target.value)}
                type="text"
                placeholder="Ex.: comportamento inadequado"
                maxLength={500}
                className={inputCls}
              />
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={!kickReason.trim() || kickMemberMut.isPending}
                onClick={() => {
                  if (!kickTarget.member.userId) return;
                  kickMemberMut.mutate({ groupId: kickTarget.groupId, targetUserId: kickTarget.member.userId, reason: kickReason.trim() });
                }}
                className="px-3 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-semibold disabled:opacity-50"
              >
                {kickMemberMut.isPending ? "Expulsando…" : "Expulsar"}
              </button>
              <button type="button" onClick={() => setKickTarget(null)} className={btnGhost}>Cancelar</button>
            </div>
          </div>
        </Modal>
      )}
      {banTarget && (
        <Modal title={`🔨 Banir ${displayNameOf(banTarget.member)}`} onClose={() => setBanTarget(null)}>
          <div className="space-y-3">
            <p className="text-xs text-[var(--dim)]">
              A pessoa sai do grupo e NÃO consegue voltar por convite até ser desbanida na aba Banimentos.
            </p>
            <div>
              <label htmlFor="ban-reason" className="block text-xs text-[var(--dim)] mb-1">Motivo (obrigatório — vai para o registro de auditoria)</label>
              <input
                id="ban-reason"
                value={banReason}
                onChange={(e) => setBanReason(e.target.value)}
                type="text"
                placeholder="Ex.: assédio repetido"
                maxLength={500}
                className={inputCls}
              />
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={!banReason.trim() || banMemberMut.isPending}
                onClick={() => {
                  if (!banTarget.member.userId) return;
                  banMemberMut.mutate({ groupId: banTarget.groupId, targetUserId: banTarget.member.userId, reason: banReason.trim() });
                }}
                className="px-3 py-2 rounded-lg bg-[var(--danger)] hover:bg-[var(--danger-hover)] text-white text-sm font-semibold disabled:opacity-50"
              >
                {banMemberMut.isPending ? "Banindo…" : "Banir"}
              </button>
              <button type="button" onClick={() => setBanTarget(null)} className={btnGhost}>Cancelar</button>
            </div>
          </div>
        </Modal>
      )}

      {serverProfileGroup && (
        <Modal title={`✏️ Editar perfil por servidor — ${serverProfileGroup.name}`} onClose={() => setServerProfileGroup(null)}>
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              const avatar = serverProfileAvatarUrl.trim() || serverProfileAvatar || null;
              setMyServerProfileMut.mutate({
                groupId: serverProfileGroup.id,
                nickname: serverProfileNick.trim() || null,
                avatarUrl: avatar,
              });
              setServerProfileGroup(null);
            }}
            className="space-y-3"
          >
            <div>
              <label htmlFor="server-profile-nick" className="block text-xs text-[var(--dim)] mb-1">Apelido neste servidor</label>
              <input
                id="server-profile-nick"
                value={serverProfileNick}
                onChange={(e) => setServerProfileNick(e.target.value)}
                type="text"
                placeholder={account.displayName}
                aria-label="Apelido neste servidor"
                className={inputCls}
              />
              <p className="text-[11px] text-[var(--dim)] mt-1">Seu nome neste grupo passa a ser este apelido. Em branco, volta o nome da conta.</p>
            </div>
            <div>
              <p className="text-xs text-[var(--dim)] mb-1">Avatar neste servidor</p>
              <div className="grid grid-cols-5 gap-2">
                {DEFAULT_AVATARS.map((a) => {
                  const value = `default:${a.id}`;
                  const selected = serverProfileAvatar === value;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => {
                        setServerProfileAvatar(value);
                        setServerProfileAvatarUrl("");
                      }}
                      title={a.label}
                      aria-label={`Avatar ${a.label}`}
                      aria-pressed={selected}
                      className={`aspect-square rounded-xl border flex items-center justify-center text-2xl transition ${selected ? "border-[var(--accent)] ring-2 ring-[var(--accent)]/50 bg-white/10" : "border-[var(--border)] bg-white/5 hover:bg-white/10"}`}
                    >
                      {a.icon}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => {
                    setServerProfileAvatar(profile?.avatarUrl ?? "");
                    setServerProfileAvatarUrl("");
                  }}
                  title="Usar meu avatar global"
                  aria-label="Usar meu avatar global"
                  className={`aspect-square rounded-xl border flex items-center justify-center text-[11px] font-semibold transition ${serverProfileAvatar === (profile?.avatarUrl ?? "") && !serverProfileAvatarUrl ? "border-[var(--accent)] ring-2 ring-[var(--accent)]/50 bg-white/10" : "border-[var(--border)] bg-white/5 hover:bg-white/10"}`}
                >
                  Global
                </button>
              </div>
              <input
                value={serverProfileAvatarUrl}
                onChange={(e) => setServerProfileAvatarUrl(e.target.value)}
                type="text"
                placeholder="ou cole a URL de uma imagem"
                aria-label="URL de avatar personalizada"
                className={`${inputCls} mt-2`}
              />
            </div>
            <div className="flex gap-2 justify-end">
              <button type="button" onClick={() => setServerProfileGroup(null)} className={btnGhost}>
                Cancelar
              </button>
              <button type="submit" className={btnPrimary} disabled={setMyServerProfileMut.isPending}>
                Salvar perfil
              </button>
            </div>
          </form>
        </Modal>
      )}

      {eventModalGroup && (
        <Modal title={`📅 Criar evento — ${eventModalGroup.name}`} onClose={() => setEventModalGroup(null)}>
          <div className="space-y-3">
            <p className="text-xs font-semibold text-[var(--dim)]">Passo {eventStep} de 3: {eventStep === 1 ? "Localização" : eventStep === 2 ? "Informações do evento" : "Revisar"}</p>
            {eventStep === 1 && (
              <div className="space-y-2">
                <p className="text-sm font-semibold">Onde é seu evento?</p>
                <button
                  type="button"
                  onClick={() => setEventKind("voice")}
                  aria-pressed={eventKind === "voice"}
                  className={`w-full text-left px-3 py-2.5 rounded-xl border ${eventKind === "voice" ? "border-[var(--accent)] bg-[var(--accent)]/10" : "border-[var(--border)] bg-white/5 hover:bg-white/10"}`}
                >
                  <span className="block text-sm font-bold">🔊 Canal de voz</span>
                  <span className="block text-xs text-[var(--dim)]">O evento acontece numa sala de voz do grupo.</span>
                </button>
                {eventKind === "voice" && (
                  <select value={eventRoomId} onChange={(e) => setEventRoomId(e.target.value)} className={inputCls} aria-label="Canal de voz do evento">
                    <option value="">Escolha o canal de voz</option>
                    {eventModalGroup.rooms.filter((r) => r.type === "voice" || r.type === "stage").map((r) => (
                      <option key={r.id} value={r.id}>{r.name}{r.type === "stage" ? " (palco)" : ""}</option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={() => setEventKind("external")}
                  aria-pressed={eventKind === "external"}
                  className={`w-full text-left px-3 py-2.5 rounded-xl border ${eventKind === "external" ? "border-[var(--accent)] bg-[var(--accent)]/10" : "border-[var(--border)] bg-white/5 hover:bg-white/10"}`}
                >
                  <span className="block text-sm font-bold">📍 Em outro lugar</span>
                  <span className="block text-xs text-[var(--dim)]">O evento acontece fora do FinFo — informe o local.</span>
                </button>
                {eventKind === "external" && (
                  <input value={eventLocation} onChange={(e) => setEventLocation(e.target.value)} type="text" placeholder="Ex.: Praça Central" aria-label="Local do evento" className={inputCls} />
                )}
              </div>
            )}
            {eventStep === 2 && (
              <div className="space-y-3">
                <div>
                  <label htmlFor="event-name" className="block text-xs text-[var(--dim)] mb-1">Nome do evento</label>
                  <input id="event-name" value={eventName} onChange={(e) => setEventName(e.target.value)} type="text" placeholder="Ex: Noite de jogos" className={inputCls} autoFocus />
                </div>
                <div>
                  <label htmlFor="event-desc" className="block text-xs text-[var(--dim)] mb-1">Descrição (opcional)</label>
                  <textarea id="event-desc" value={eventDesc} onChange={(e) => setEventDesc(e.target.value)} rows={3} placeholder="Detalhes do evento…" className={inputCls} />
                </div>
                <div>
                  <label htmlFor="event-when" className="block text-xs text-[var(--dim)] mb-1">Data e hora</label>
                  <input id="event-when" value={eventWhen} onChange={(e) => setEventWhen(e.target.value)} type="datetime-local" className={inputCls} />
                </div>
                <div>
                  <label htmlFor="event-cover" className="block text-xs text-[var(--dim)] mb-1">Capa (opcional — URL de imagem)</label>
                  <input id="event-cover" value={eventCover} onChange={(e) => setEventCover(e.target.value)} type="text" placeholder="https://…" className={inputCls} />
                </div>
              </div>
            )}
            {eventStep === 3 && (
              <div className="space-y-2 text-sm">
                {eventCover && <img src={eventCover} alt="Capa do evento" className="w-full max-h-40 object-cover rounded-xl border border-[var(--border)]" />}
                <p><strong>Nome:</strong> {eventName.trim() || "—"}</p>
                <p><strong>Local:</strong> {eventKind === "voice" ? `Canal de voz — ${eventModalGroup.rooms.find((r) => r.id === eventRoomId)?.name ?? "sem sala"}` : `Em outro lugar — ${eventLocation.trim() || "—"}`}</p>
                <p><strong>Quando:</strong> {eventWhen ? formatEventTime(new Date(eventWhen).getTime()) : "—"}</p>
                {eventDesc.trim() && <p><strong>Descrição:</strong> {eventDesc.trim()}</p>}
                <p className="text-xs text-[var(--dim)]">Os interessados serão avisados quando o evento começar (o aviso aparece na lista de eventos do grupo).</p>
              </div>
            )}
            <div className="flex gap-2 justify-between pt-1">
              <button type="button" onClick={() => setEventModalGroup(null)} className={btnGhost}>
                Cancelar
              </button>
              <span className="flex gap-2">
                {eventStep > 1 && (
                  <button type="button" onClick={() => setEventStep(eventStep - 1)} className={btnGhost}>
                    Voltar
                  </button>
                )}
                {eventStep < 3 ? (
                  <button
                    type="button"
                    disabled={eventStep === 1 && ((eventKind === "voice" && !eventRoomId) || (eventKind === "external" && !eventLocation.trim()))}
                    onClick={() => setEventStep(eventStep + 1)}
                    className={btnPrimary}
                  >
                    Próximo
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={createEventMut.isPending || !eventName.trim() || !eventWhen}
                    onClick={() => {
                      const startsAt = new Date(eventWhen).getTime();
                      if (Number.isNaN(startsAt)) return;
                      createEventMut.mutate({
                        groupId: eventModalGroup.id,
                        roomId: eventKind === "voice" ? eventRoomId || null : null,
                        name: eventName.trim(),
                        description: eventDesc.trim() || undefined,
                        startsAt,
                        kind: eventKind === "external" ? "external" : (eventModalGroup.rooms.find((r) => r.id === eventRoomId)?.type === "stage" ? "stage" : "voice"),
                        location: eventKind === "external" ? eventLocation.trim() : undefined,
                        coverImage: eventCover.trim() || undefined,
                      });
                      setEventModalGroup(null);
                    }}
                    className={btnPrimary}
                  >
                    Criar evento
                  </button>
                )}
              </span>
            </div>
          </div>
        </Modal>
      )}

      {eventsModalOpen && group && (
        <Modal title={`📅 Eventos — ${group.name}`} onClose={() => setEventsModalOpen(false)}>
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => { setEventsModalOpen(false); openEventModal(group); }}
              className={btnPrimary}
            >
              ＋ Criar evento
            </button>
            {eventsQuery.isPending && <p className="text-xs text-[var(--dim)]">Carregando eventos…</p>}
            {(eventsQuery.data?.events ?? []).filter((e) => e.startsAt >= Date.now() - 60_000).length === 0 && !eventsQuery.isPending && (
              <div>
                <p className="text-sm font-semibold">Não há eventos futuros.</p>
                <p className="text-xs text-[var(--dim)] mt-1">Agende um evento para qualquer atividade planejada no seu servidor.</p>
              </div>
            )}
            {(eventsQuery.data?.events ?? [])
              .filter((e) => e.startsAt >= Date.now() - 60_000)
              .sort((a, b) => a.startsAt - b.startsAt)
              .map((ev) => {
                const evRoom = group.rooms.find((r) => r.id === ev.roomId);
                return (
                  <div key={ev.id} className="px-3 py-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]">
                    {ev.coverImage && <img src={ev.coverImage} alt="" className="w-full max-h-32 object-cover rounded-lg border border-[var(--border)] mb-2" />}
                    <p className="text-sm font-bold">{ev.name}</p>
                    <p className="text-[11px] text-[var(--dim)] mt-0.5">
                      📅 {formatEventTime(ev.startsAt)}
                      {ev.kind === "external" ? ` · 📍 ${ev.location ?? ""}` : evRoom ? ` · #${evRoom.name}` : ""}
                      {ev.kind === "stage" ? " · 🎭 Palco" : ""}
                      {` · por ${ev.createdByName}`}
                    </p>
                    {ev.description && <p className="text-[11px] text-[var(--dim)] mt-0.5 break-words">{ev.description}</p>}
                    {ev.started && <p className="text-[11px] font-bold text-rose-300 mt-1">🔴 Começou agora!</p>}
                    {ev.interestedNames.length > 0 && (
                      <p className="text-[11px] text-[var(--dim)] mt-1">👥 Interessados: {ev.interestedNames.join(", ")}</p>
                    )}
                    <div className="flex gap-1 mt-2">
                      <button type="button" onClick={() => rsvpEventMut.mutate({ eventId: ev.id, status: "interested" })} className={`px-2 py-1 rounded-lg text-[11px] font-semibold ${ev.myRsvp === "interested" ? "bg-[var(--accent)]/15 text-[var(--accent-soft)] border border-[var(--accent)]/40" : "bg-white/5 hover:bg-white/10"}`}>
                        Tenho interesse
                      </button>
                      <button type="button" onClick={() => rsvpEventMut.mutate({ eventId: ev.id, status: "going" })} className={`px-2 py-1 rounded-lg text-[11px] font-semibold ${ev.myRsvp === "going" ? "bg-[var(--accent)]/20 text-[var(--accent-soft)] border border-[var(--accent)]/40" : "bg-white/5 hover:bg-white/10"}`}>
                        Vou
                      </button>
                      {ev.myRsvp !== "none" && (
                        <button type="button" onClick={() => rsvpEventMut.mutate({ eventId: ev.id, status: "none" })} className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-[11px]">
                          Remover RSVP
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
          </div>
        </Modal>
      )}

      {newGroupDmOpen && (
        <Modal title="👥 Novo grupo privado" onClose={() => setNewGroupDmOpen(false)}>
          <div className="space-y-3">
            <p className="text-sm">O FinFo ainda não tem conversas privadas em grupo — as DMs aqui são só 1:1. O grupo privado (várias pessoas numa mesma conversa) chega numa versão futura.</p>
            <p className="text-xs text-[var(--dim)]">Enquanto isso, você pode criar um grupo (servidor privado) e convidar seus amigos por convite.</p>
            <div className="flex gap-2 justify-end">
              <button type="button" onClick={() => setNewGroupDmOpen(false)} className={btnGhost}>
                Fechar
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewGroupDmOpen(false);
                  setModal("createGroup");
                }}
                className={btnPrimary}
              >
                Criar um grupo
              </button>
            </div>
          </div>
        </Modal>
      )}

      {reportGroup && (
        <Modal title={`🚩 Denunciar servidor ${reportGroup.name}`} onClose={() => setReportGroup(null)}>
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              reportServerMut.mutate({ groupId: reportGroup.id, reason: reportReason, details: reportDetails.trim() || undefined });
              setReportGroup(null);
            }}
            className="space-y-3"
          >
            <div>
              <label htmlFor="report-reason" className="block text-xs text-[var(--dim)] mb-1">Motivo</label>
              <select id="report-reason" value={reportReason} onChange={(e) => setReportReason(e.target.value)} className={inputCls} aria-label="Motivo da denúncia">
                <option value="Spam">Spam</option>
                <option value="Conteúdo impróprio">Conteúdo impróprio</option>
                <option value="Assédio">Assédio</option>
                <option value="Comportamento abusivo">Comportamento abusivo</option>
                <option value="Outro">Outro</option>
              </select>
            </div>
            <div>
              <label htmlFor="report-details" className="block text-xs text-[var(--dim)] mb-1">Detalhes (opcional)</label>
              <textarea id="report-details" value={reportDetails} onChange={(e) => setReportDetails(e.target.value)} rows={3} placeholder="Descreva o problema…" className={inputCls} />
            </div>
            <div className="flex gap-2 justify-end">
              <button type="button" onClick={() => setReportGroup(null)} className={btnGhost}>
                Cancelar
              </button>
              <button type="submit" className={btnPrimary} disabled={reportServerMut.isPending}>
                Enviar denúncia
              </button>
            </div>
          </form>
        </Modal>
      )}

      {categoryModalGroup && (
        <Modal title="📁 Criar categoria" onClose={() => setCategoryModalGroup(null)}>
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              if (!categoryName.trim()) return;
              createCategoryMut.mutate({ groupId: categoryModalGroup.id, name: categoryName.trim() });
              setCategoryModalGroup(null);
            }}
            className="space-y-3"
          >
            <input value={categoryName} onChange={(e) => setCategoryName(e.target.value)} type="text" placeholder="Nome da categoria" aria-label="Nome da categoria" className={inputCls} autoFocus />
            <div className="flex gap-2 justify-end">
              <button type="button" onClick={() => setCategoryModalGroup(null)} className={btnGhost}>
                Cancelar
              </button>
              <button type="submit" className={btnPrimary} disabled={createCategoryMut.isPending || !categoryName.trim()}>
                Criar categoria
              </button>
            </div>
          </form>
        </Modal>
      )}

      {categoryRename && (
        <Modal title="✏️ Renomear categoria" onClose={() => setCategoryRename(null)}>
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              if (!categoryName.trim()) return;
              renameCategoryMut.mutate({ groupId: categoryRename.groupId, categoryId: categoryRename.categoryId, name: categoryName.trim() });
              setCategoryRename(null);
            }}
            className="space-y-3"
          >
            <input value={categoryName} onChange={(e) => setCategoryName(e.target.value)} type="text" placeholder="Nome da categoria" aria-label="Nome da categoria" className={inputCls} autoFocus />
            <div className="flex gap-2 justify-end">
              <button type="button" onClick={() => setCategoryRename(null)} className={btnGhost}>
                Cancelar
              </button>
              <button type="submit" className={btnPrimary} disabled={renameCategoryMut.isPending || !categoryName.trim()}>
                Renomear
              </button>
            </div>
          </form>
        </Modal>
      )}

      {confirmDeleteCategory && (
        <Modal title={`🗑️ Excluir categoria ${confirmDeleteCategory.name}?`} onClose={() => setConfirmDeleteCategory(null)}>
          <p className="text-sm">As salas da categoria voltam para “Sem categoria”. A categoria some para todo mundo.</p>
          <div className="flex gap-2 justify-end">
            <button type="button" onClick={() => setConfirmDeleteCategory(null)} className={btnGhost}>
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => {
                deleteCategoryMut.mutate({ groupId: confirmDeleteCategory.groupId, categoryId: confirmDeleteCategory.categoryId });
                setConfirmDeleteCategory(null);
              }}
              className="px-4 py-2 rounded-xl bg-[var(--danger)] hover:bg-[var(--danger-hover)] text-white text-sm font-semibold"
            >
              Excluir categoria
            </button>
          </div>
        </Modal>
      )}

      {folderCreateFor && (
        <Modal title="📁 Criar pasta" onClose={() => setFolderCreateFor(null)}>
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              if (!folderName.trim()) return;
              const target = folderCreateFor;
              createGroupFolderMut.mutate(
                { name: folderName.trim(), color: folderColor ?? undefined },
                {
                  onSuccess: (res) => {
                    moveGroupToFolderMut.mutate({ groupId: target.id, folderId: res.folderId });
                    notify(`Pasta criada e grupo ${target.name} movido para ela.`);
                    setFolderCreateFor(null);
                    setFolderColor(null);
                  },
                },
              );
            }}
            className="space-y-3"
          >
            <input value={folderName} onChange={(e) => setFolderName(e.target.value)} type="text" placeholder="Nome da pasta" aria-label="Nome da pasta" className={inputCls} autoFocus />
            <p className="text-[11px] text-[var(--dim)]">O grupo {folderCreateFor.name} vai para a pasta nova.</p>
            <div className="flex gap-1.5 flex-wrap items-center">
              <span className="text-[11px] text-[var(--dim)]">Cor:</span>
              {["#f43f5e", "#f59e0b", "#22c55e", "#38bdf8", "#a78bfa", "#ec4899"].map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setFolderColor(folderColor === c ? null : c)}
                  title={`Cor ${c}`}
                  aria-label={`Cor da pasta ${c}`}
                  className={`w-6 h-6 rounded-full border-2 ${folderColor === c ? "border-white" : "border-transparent"}`}
                  style={{ backgroundColor: c }}
                />
              ))}
              <span className="text-[11px] text-[var(--dim)]">{folderColor ? "Clique de novo para tirar" : "Sem cor"}</span>
            </div>
            <div className="flex gap-2 justify-end">
              <button type="button" onClick={() => setFolderCreateFor(null)} className={btnGhost}>
                Cancelar
              </button>
              <button type="submit" className={btnPrimary} disabled={createGroupFolderMut.isPending || !folderName.trim()}>
                Criar pasta
              </button>
            </div>
          </form>
        </Modal>
      )}

      {folderRename && (
        <Modal title="✏️ Renomear pasta" onClose={() => setFolderRename(null)}>
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              if (!folderName.trim()) return;
              renameGroupFolderMut.mutate({ folderId: folderRename.id, name: folderName.trim() });
              setFolderRename(null);
            }}
            className="space-y-3"
          >
            <input value={folderName} onChange={(e) => setFolderName(e.target.value)} type="text" placeholder="Nome da pasta" aria-label="Nome da pasta" className={inputCls} autoFocus />
            <div className="flex gap-2 justify-end">
              <button type="button" onClick={() => setFolderRename(null)} className={btnGhost}>
                Cancelar
              </button>
              <button type="submit" className={btnPrimary} disabled={renameGroupFolderMut.isPending || !folderName.trim()}>
                Renomear
              </button>
            </div>
          </form>
        </Modal>
      )}

      {confirmDeleteFolder && (
        <Modal title={`🗑️ Excluir pasta ${confirmDeleteFolder.name}?`} onClose={() => setConfirmDeleteFolder(null)}>
          <p className="text-sm">Os grupos da pasta voltam para fora dela. A pasta some.</p>
          <div className="flex gap-2 justify-end">
            <button type="button" onClick={() => setConfirmDeleteFolder(null)} className={btnGhost}>
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => {
                deleteGroupFolderMut.mutate({ folderId: confirmDeleteFolder.id });
                setConfirmDeleteFolder(null);
              }}
              className="px-4 py-2 rounded-xl bg-[var(--danger)] hover:bg-[var(--danger-hover)] text-white text-sm font-semibold"
            >
              Excluir pasta
            </button>
          </div>
        </Modal>
      )}

      {confirmLeaveGroup && (
        <Modal title={`🚪 Sair de ${confirmLeaveGroup.name}?`} onClose={() => setConfirmLeaveGroup(null)}>
          <p className="text-sm">Você vai sair do grupo e só volta com um novo convite.</p>
          <div className="flex gap-2 justify-end">
            <button type="button" onClick={() => setConfirmLeaveGroup(null)} className={btnGhost}>
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => {
                leaveGroupMut.mutate({ groupId: confirmLeaveGroup.id });
                setConfirmLeaveGroup(null);
              }}
              className="px-4 py-2 rounded-xl bg-[var(--danger)] hover:bg-[var(--danger-hover)] text-white text-sm font-semibold"
            >
              Sair do servidor
            </button>
          </div>
        </Modal>
      )}

      {confirmDeleteRoom && (
        <Modal title={`🗑️ Excluir sala #${confirmDeleteRoom.room.name}?`} onClose={() => setConfirmDeleteRoom(null)}>
          <p className="text-sm">A sala e o histórico dela somem para todo mundo. Não dá para desfazer.</p>
          <div className="flex gap-2 justify-end">
            <button type="button" onClick={() => setConfirmDeleteRoom(null)} className={btnGhost}>
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => {
                deleteRoomMut.mutate();
                setConfirmDeleteRoom(null);
              }}
              className="px-4 py-2 rounded-xl bg-[var(--danger)] hover:bg-[var(--danger-hover)] text-white text-sm font-semibold"
            >
              Excluir sala
            </button>
          </div>
        </Modal>
      )}

      {/* Menu de contexto do chat (Parte 2): botão direito numa mensagem. */}
      {contextMenu &&
        (() => {
          const ctxMsg = messages.find((m) => m.id === contextMenu.msgId);
          if (!ctxMsg) return null;
          const ctxIsOwn = ctxMsg.authorId !== null && ctxMsg.authorId === account.id;
          const ctxCanManage = isAdminOf(group) || (room?.myPermissions ?? []).includes("manageMessages");
          const close = () => { setCtxSubmenu(null); setContextMenu(null); };
          return (
            <>
              <button type="button" aria-label="Fechar menu da mensagem" className="fixed inset-0 z-40 cursor-default" onClick={close} />
              <div
                className="fixed z-50 w-64 max-h-[80vh] overflow-y-auto custom-scroll rounded-xl bg-[var(--surface-2)] border border-[var(--border-strong)] shadow-2xl p-1.5 space-y-0.5"
                style={{ left: Math.max(8, Math.min(contextMenu.x, window.innerWidth - 272)), top: Math.max(8, Math.min(contextMenu.y, window.innerHeight - 560)) }}
                role="menu"
                aria-label="Opções da mensagem"
              >
                {/* Linha de 4 reações rápidas (Discord). */}
                <div className="flex gap-1 px-1 py-1" role="group" aria-label="Reações rápidas">
                  {(["✅", "❤️", "🚀", "💙"] as const).map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      aria-label={`Reagir com ${emoji}`}
                      onClick={() => {
                        toggleReactionMut.mutate({ kind: "room", messageId: ctxMsg.id, emoji });
                        close();
                      }}
                      className="flex-1 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-base"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setReactPickerFor(ctxMsg.id);
                    close();
                  }}
                  className="w-full text-left px-3 py-2 rounded-lg text-sm hover:bg-white/10 flex items-center justify-between"
                >
                  <span>😀 Adicionar reação</span><span aria-hidden="true">›</span>
                </button>
                {ctxIsOwn && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setEditingMessageId(ctxMsg.id);
                      setEditText(ctxMsg.text);
                      close();
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg text-sm hover:bg-white/10"
                  >
                    ✏️ Editar mensagem
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setReplyTo({ id: ctxMsg.id, senderName: baseMemberName(ctxMsg.senderName), text: ctxMsg.text });
                    chatInputRef.current?.focus();
                    close();
                  }}
                  className="w-full text-left px-3 py-2 rounded-lg text-sm hover:bg-white/10"
                >
                  ↩️ Responder
                </button>
                <button
                  type="button"
                  role="menuitem"
                  aria-expanded={ctxSubmenu === "forward"}
                  onClick={() => setCtxSubmenu(ctxSubmenu === "forward" ? null : "forward")}
                  className="w-full text-left px-3 py-2 rounded-lg text-sm hover:bg-white/10 flex items-center justify-between"
                >
                  <span>➡️ Encaminhar</span><span aria-hidden="true">›</span>
                </button>
                {ctxSubmenu === "forward" && (
                  <div className="ml-3 pl-2 border-l border-[var(--border)] space-y-0.5" role="menu" aria-label="Encaminhar para">
                    {group.rooms.filter((r) => r.type !== "voice").map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          forwardMessageMut.mutate({ kind: "room", messageId: ctxMsg.id, targetType: "room", targetId: r.id });
                          close();
                        }}
                        className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs hover:bg-white/10 truncate"
                      >
                        #{r.name}
                      </button>
                    ))}
                    {dmThreads.length > 0 && <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--dim)] px-2.5 pt-1">Conversas privadas</p>}
                    {dmThreads.map((t) => (
                      <button
                        key={t.peerId}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          forwardMessageMut.mutate({ kind: "room", messageId: ctxMsg.id, targetType: "pv", targetId: t.peerId });
                          close();
                        }}
                        className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs hover:bg-white/10 truncate"
                      >
                        💬 {t.peerName}
                      </button>
                    ))}
                  </div>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setTopicsOpen(true);
                    setThreadCreateOpen(true);
                    setThreadName(ctxMsg.text ? ctxMsg.text.slice(0, 50) : `Tópico de ${baseMemberName(ctxMsg.senderName)}`);
                    close();
                  }}
                  className="w-full text-left px-3 py-2 rounded-lg text-sm hover:bg-white/10"
                >
                  🧵 Criar tópico
                </button>
                {ctxMsg.text && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      void navigator.clipboard?.writeText(ctxMsg.text).catch(() => undefined);
                      notify("Texto copiado.");
                      close();
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg text-sm hover:bg-white/10"
                  >
                    📋 Copiar texto
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    togglePinMut.mutate(ctxMsg.id);
                    close();
                  }}
                  className="w-full text-left px-3 py-2 rounded-lg text-sm hover:bg-white/10"
                >
                  📌 {ctxMsg.pinned ? "Desafixar mensagem" : "Fixar mensagem"}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    toggleFavoriteMut.mutate({ kind: "room", messageId: ctxMsg.id });
                    close();
                  }}
                  className="w-full text-left px-3 py-2 rounded-lg text-sm hover:bg-white/10"
                >
                  ⭐ Favoritar mensagem
                </button>
                <button
                  type="button"
                  role="menuitem"
                  aria-expanded={ctxSubmenu === "reminder"}
                  onClick={() => setCtxSubmenu(ctxSubmenu === "reminder" ? null : "reminder")}
                  className="w-full text-left px-3 py-2 rounded-lg text-sm hover:bg-white/10 flex items-center justify-between"
                >
                  <span>🔔 Criar lembrete</span><span aria-hidden="true">›</span>
                </button>
                {ctxSubmenu === "reminder" && (
                  <div className="ml-3 pl-2 border-l border-[var(--border)] space-y-0.5" role="menu" aria-label="Quando lembrar">
                    {([
                      ["Em 1 hora", 60 * 60 * 1000],
                      ["Amanhã", 24 * 60 * 60 * 1000],
                      ["Na próxima semana", 7 * 24 * 60 * 60 * 1000],
                    ] as const).map(([label, ms]) => (
                      <button
                        key={label}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          createReminderMut.mutate({ kind: "room", messageId: ctxMsg.id, remindAt: Date.now() + ms });
                          close();
                        }}
                        className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs hover:bg-white/10"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
                <button
                  type="button"
                  role="menuitem"
                  aria-expanded={ctxSubmenu === "apps"}
                  onClick={() => setCtxSubmenu(ctxSubmenu === "apps" ? null : "apps")}
                  className="w-full text-left px-3 py-2 rounded-lg text-sm hover:bg-white/10 flex items-center justify-between"
                >
                  <span>▦ Apps</span><span aria-hidden="true">›</span>
                </button>
                {ctxSubmenu === "apps" && (
                  <div className="ml-3 pl-2 border-l border-[var(--border)] space-y-0.5" role="menu" aria-label="Comandos de app">
                    {slashCommands.length === 0 && (
                      <p className="text-[11px] text-[var(--dim)] px-2.5 py-1.5">Nenhum app instalado neste grupo.</p>
                    )}
                    {slashCommands.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setChatText(`/${c.name} `);
                          chatInputRef.current?.focus();
                          close();
                        }}
                        className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs hover:bg-white/10"
                      >
                        /{c.name} <span className="text-[var(--dim)]">— {c.description || c.appName}</span>
                      </button>
                    ))}
                  </div>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    if (room) markUnreadMut.mutate({ roomId: room.id, messageId: ctxMsg.id });
                    close();
                  }}
                  className="w-full text-left px-3 py-2 rounded-lg text-sm hover:bg-white/10"
                >
                  ✉️ Marcar como não lido
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    void navigator.clipboard?.writeText(`${window.location.origin}/#msg-${ctxMsg.id}`).catch(() => undefined);
                    notify("Link da mensagem copiado.");
                    close();
                  }}
                  className="w-full text-left px-3 py-2 rounded-lg text-sm hover:bg-white/10"
                >
                  🔗 Copiar link da mensagem
                </button>
                {ctxMsg.text && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      try {
                        window.speechSynthesis?.cancel();
                        window.speechSynthesis?.speak(new SpeechSynthesisUtterance(ctxMsg.text));
                        notify("Lendo a mensagem em voz alta.");
                      } catch {
                        notify("Não foi possível ler a mensagem neste navegador.");
                      }
                      close();
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg text-sm hover:bg-white/10"
                  >
                    🔊 Falar mensagem
                  </button>
                )}
                {(ctxIsOwn || ctxCanManage) && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setConfirmingDeleteId(ctxMsg.id);
                      close();
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg text-sm text-rose-300 hover:bg-rose-500/15"
                  >
                    🗑️ Excluir mensagem
                  </button>
                )}
                {/* ID estável da mensagem (1.0.13, item 5): camuflado no
                    menu, estilo Discord ("Copiar ID"). */}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    void navigator.clipboard?.writeText(String(ctxMsg.id)).catch(() => undefined);
                    notify("ID da mensagem copiado.");
                    close();
                  }}
                  className="w-full text-left px-3 py-2 rounded-lg text-sm hover:bg-white/10"
                >
                  🆔 Copiar ID da mensagem
                </button>
                {!ctxIsOwn && ctxMsg.authorId && friendStateFor(ctxMsg.authorId) === "none" && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      sendFriendRequestByIdMut.mutate(ctxMsg.authorId as string);
                      close();
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg text-sm hover:bg-white/10"
                  >
                    ➕ Adicionar {baseMemberName(ctxMsg.senderName).split(" ")[0]} como amigo
                  </button>
                )}
              </div>
            </>
          );
        })()}

      {/* ===== Toasts ===== */}
      <div className="fixed bottom-4 left-4 z-50 space-y-2 pointer-events-none" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="px-3.5 py-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border-strong)] text-xs shadow-xl max-w-sm">
            {t.msg}
          </div>
        ))}
      </div>
    </div>
    </>
  );
}

function CreateGroupForm({
  onCancel,
  onSubmit,
}: {
  onCancel: () => void;
  onSubmit: (args: { name: string; icon: string }) => void;
}) {
  const [name, setName] = useState("");
  const [icon, setIcon] = useState("🛡️");
  const [error, setError] = useState("");
  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (!name.trim()) {
          setError("Digite um nome para o grupo.");
          return;
        }
        onSubmit({ name, icon });
      }}
      className="space-y-3"
    >
      <p className="text-xs text-[var(--dim)]">Todo grupo no FinFo é privado e gera automaticamente uma chave de convite exclusiva.</p>
      <div>
        <label htmlFor="new-group-name" className="block text-xs text-[var(--dim)] mb-1">Nome do Grupo</label>
        <input id="new-group-name" {...FIELDS.createGroup.name} value={name} onChange={(e) => setName(e.target.value)} type="text" placeholder="Ex: Ordem Noturna" className={inputCls} />
        {error && <p className="text-xs text-rose-300 mt-1">{error}</p>}
      </div>
      <div>
        <label htmlFor="new-group-icon" className="block text-xs text-[var(--dim)] mb-1">Ícone do Grupo</label>
        <select id="new-group-icon" value={icon} onChange={(e) => setIcon(e.target.value)} className={inputCls} aria-label="Ícone do grupo">
          <option value="🛡️">🛡️ Escudo</option>
          <option value="⚔️">⚔️ Espadas</option>
          <option value="👑">👑 Coroa</option>
          <option value="🔮">🔮 Orbe</option>
          <option value="🌑">🌑 Eclipse</option>
        </select>
      </div>
      <div className="flex justify-end gap-2 pt-2">
        <button type="button" onClick={onCancel} className={btnGhost}>Cancelar</button>
        <button type="submit" className={btnPrimary}>Criar Grupo Privado</button>
      </div>
    </form>
  );
}

function InviteForm({ prefill, onCancel, onSubmit }: { prefill: string; onCancel: () => void; onSubmit: (code: string) => void }) {
  const [code, setCode] = useState(prefill);
  const [error, setError] = useState("");
  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (!code.trim()) {
          setError("Digite um código de convite.");
          return;
        }
        onSubmit(code);
      }}
      className="space-y-3"
    >
      <p className="text-xs text-[var(--dim)]">Insira o código de convite recebido do administrador do grupo.</p>
      <div>
        <label htmlFor="invite-code" className="block text-xs text-[var(--dim)] mb-1">Código de convite</label>
        <input id="invite-code" {...FIELDS.joinByInvite.code} value={code} onChange={(e) => setCode(e.target.value)} type="text" placeholder="Ex: FNF-AMIGO-77" className={`${inputCls} mono uppercase`} />
        {error && <p className="text-xs text-rose-300 mt-1">{error}</p>}
      </div>
      <div className="space-y-1.5">
        <div className="text-[11px] text-[var(--dim)]">Convites dos grupos da Cidadela:</div>
        <div className="flex flex-wrap gap-1.5">
          {["FNF-AMIGO-77", "FNF-JOGO-42"].map((c) => (
            <button key={c} type="button" onClick={() => setCode(c)} className="mono text-[11px] px-2.5 py-1 rounded bg-white/5 hover:bg-white/10 border border-[var(--border)]">
              {c}
            </button>
          ))}
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className={btnGhost}>Fechar</button>
        <button type="submit" className={btnPrimary}>Validar Convite</button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Gestão de cargos (1.0.13, item 8): criar, listar, editar, excluir e
// reordenar os cargos do servidor, com permissões do modelo 1.0.9.
// As actions já existiam no servidor (createRole/updateRole/deleteRole/
// reorderRoles/setRolePermissions); aqui só faltava a interface.
// ---------------------------------------------------------------------------
export const ROLE_PERMISSION_LABELS: { key: string; label: string }[] = [
  { key: "administrator", label: "Administrador — todas as permissões" },
  { key: "createInvite", label: "Criar convites" },
  { key: "manageRoles", label: "Gerenciar cargos" },
  { key: "manageChannels", label: "Gerenciar salas e categorias" },
  { key: "kick", label: "Expulsar membros" },
  { key: "moveMembers", label: "Mover membros na voz" },
  { key: "manageGroup", label: "Gerenciar o grupo" },
  // 1.0.16 (P0-1): o modelo de canal do Discord. As de moderação e
  // recurso ganham action própria em pacotes posteriores — aqui só
  // aparecem no modelo, para já poderem ir para um cargo.
  { key: "ban", label: "Banir membros" },
  { key: "timeout", label: "Castigar membros" },
  { key: "manageEvents", label: "Gerenciar eventos" },
  { key: "createPolls", label: "Criar enquetes" },
  { key: "bypassSlowmode", label: "Ignorar o modo lento" },
  { key: "mentionRoles", label: "Mencionar cargos" },
  { key: "viewAnalytics", label: "Ver análises do servidor" },
  { key: "viewAuditLog", label: "Ver registro de auditoria" },
  { key: "manageWebhooks", label: "Gerenciar webhooks" },
  { key: "manageExpressions", label: "Gerenciar emojis e adesivos" },
  { key: "viewChannel", label: "Ver canal" },
  { key: "sendMessages", label: "Enviar mensagens" },
  { key: "sendMessagesInThreads", label: "Enviar mensagens em tópicos" },
  { key: "createPublicThreads", label: "Criar tópicos públicos" },
  { key: "createPrivateThreads", label: "Criar tópicos privados" },
  { key: "manageThreads", label: "Gerenciar tópicos" },
  { key: "embedLinks", label: "Inserir links" },
  { key: "attachFiles", label: "Anexar arquivos" },
  { key: "addReactions", label: "Adicionar reações" },
  { key: "useExternalEmojis", label: "Usar emojis externos" },
  { key: "useExternalStickers", label: "Usar adesivos externos" },
  { key: "mentionEveryone", label: "Mencionar @everyone, @here e cargos" },
  { key: "manageMessages", label: "Gerenciar mensagens" },
  { key: "pinMessages", label: "Fixar mensagens" },
  { key: "readMessageHistory", label: "Ver histórico de mensagens" },
  { key: "sendTTSMessages", label: "Enviar mensagens de texto-para-voz" },
  { key: "sendVoiceMessages", label: "Enviar mensagens de voz" },
  { key: "useApplicationCommands", label: "Usar comandos de aplicativo" },
  { key: "connect", label: "Conectar (voz)" },
  { key: "speak", label: "Falar (voz)" },
  { key: "video", label: "Vídeo" },
  { key: "useSoundboard", label: "Usar soundboard" },
  { key: "useVoiceActivity", label: "Usar atividade de voz" },
  { key: "prioritySpeaker", label: "Prioridade de fala" },
  { key: "muteMembers", label: "Silenciar membros" },
  { key: "deafenMembers", label: "Ensurdecer membros" },
];
export const ROLE_PERMISSION_LABEL_BY_KEY: Record<string, string> = Object.fromEntries(
  ROLE_PERMISSION_LABELS.map((p) => [p.key, p.label]),
);

// Permissões base de canal de um membro comum (1.0.16 — P0-1): cópia
// do DEFAULT_CHANNEL_PERMISSIONS do servidor. Usada só pela simulação
// "Ver servidor como um cargo" (P0-11) — o servidor continua sendo a
// autoridade para o acesso real.
const CLIENT_DEFAULT_CHANNEL_PERMISSIONS: readonly string[] = [
  "viewChannel", "sendMessages", "sendMessagesInThreads", "createPublicThreads", "createPrivateThreads",
  "embedLinks", "attachFiles", "addReactions", "useExternalEmojis", "useExternalStickers",
  "mentionEveryone", "readMessageHistory", "sendTTSMessages", "sendVoiceMessages", "createPolls",
  "useApplicationCommands", "connect", "speak", "video", "useSoundboard", "useVoiceActivity",
];

export type ChannelOverrideDraft = { targetType: "role" | "member"; targetId: string; allow: string[]; deny: string[] };

// Aplica UMA lista de sobrescritas na ordem exata do Discord (igual a
// applyChannelOverrides do servidor), SEM a linha de membro: a
// simulação é "um membro com só estes cargos", sem sobrescrita pessoal.
function applyClientOverrides(perms: Set<string>, rows: ChannelOverrideDraft[], roleIds: string[]): void {
  const clean = (list: string[]) => list.filter((k) => ROLE_PERMISSION_LABEL_BY_KEY[k]);
  const everyone = rows.find((r) => r.targetType === "role" && r.targetId === "@everyone");
  if (everyone) {
    for (const p of clean(everyone.deny)) perms.delete(p);
    for (const p of clean(everyone.allow)) perms.add(p);
  }
  const roleRows = rows.filter((r) => r.targetType === "role" && roleIds.includes(r.targetId));
  for (const r of roleRows) for (const p of clean(r.deny)) perms.delete(p);
  for (const r of roleRows) for (const p of clean(r.allow)) perms.add(p);
}

// Simulação "Ver servidor como um cargo" (P0-11): quais salas um
// membro com SÓ os cargos escolhidos veria. Admin (cargo "Admin" ou
// administrator) vê tudo. Devolve os ids das salas visíveis.
function simulateVisibleRoomIds(
  group: Group,
  roleIds: string[],
  overridesByRoom: Record<string, ChannelOverrideDraft[]>,
): Set<string> {
  const chosen = group.roles.filter((r) => roleIds.includes(r.id));
  if (chosen.some((r) => r.name === "Admin" || r.permissions["administrator"] === true)) {
    return new Set(group.rooms.map((r) => r.id));
  }
  const serverPerms = new Set<string>();
  for (const r of chosen) for (const [k, v] of Object.entries(r.permissions ?? {})) if (v) serverPerms.add(k);
  const out = new Set<string>();
  for (const room of group.rooms) {
    const perms = new Set<string>([...serverPerms, ...(group.everyonePermissions ?? CLIENT_DEFAULT_CHANNEL_PERMISSIONS)]);
    applyClientOverrides(perms, overridesByRoom[room.id] ?? [], roleIds);
    if (perms.has("viewChannel")) out.add(room.id);
  }
  return out;
}

// Troca rápida — Ctrl+K (1.0.16 — Pacote 6, P0-12; inspecao §14 e
// plano art. 27): pular para qualquer grupo (*), DM (@), canal de
// texto (#) ou canal de voz (!). Enter com a busca vazia volta ao
// canal anterior. Navegação por teclado (↑↓ + Enter + Esc).
type QuickSwitchItem = {
  kind: "group" | "dm" | "text" | "voice";
  key: string;
  label: string;
  sub: string;
  groupId: string | null;
  roomId: string | null;
  peerId: string | null;
  peerName: string | null;
};
const QUICK_SWITCH_PREFIX: Record<QuickSwitchItem["kind"], string> = { group: "*", dm: "@", text: "#", voice: "!" };

function QuickSwitchModal({
  groups,
  dmThreads,
  onClose,
  onPick,
  onPickPrevious,
}: {
  groups: Group[];
  dmThreads: { peerId: string; peerName: string }[];
  onClose: () => void;
  onPick: (item: QuickSwitchItem) => void;
  onPickPrevious: () => void;
}) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    inputRef.current?.focus();
  }, []);
  const items: QuickSwitchItem[] = [];
  for (const g of groups) items.push({ kind: "group", key: `g:${g.id}`, label: g.name, sub: "Servidor", groupId: g.id, roomId: null, peerId: null, peerName: null });
  for (const t of dmThreads) items.push({ kind: "dm", key: `dm:${t.peerId}`, label: t.peerName, sub: "Mensagem direta", groupId: null, roomId: null, peerId: t.peerId, peerName: t.peerName });
  for (const g of groups) {
    for (const r of g.rooms) {
      const isVoice = r.type === "voice" || r.type === "stage";
      items.push({ kind: isVoice ? "voice" : "text", key: `r:${r.id}`, label: r.name, sub: g.name, groupId: g.id, roomId: r.id, peerId: null, peerName: null });
    }
  }
  const q = query.trim();
  const prefix = q.startsWith("*") || q.startsWith("@") || q.startsWith("#") || q.startsWith("!") ? q[0] : null;
  const needle = (prefix ? q.slice(1) : q).toLowerCase();
  const filtered = items.filter((it) => {
    if (prefix && QUICK_SWITCH_PREFIX[it.kind] !== prefix) return false;
    if (!needle) return true;
    return it.label.toLowerCase().includes(needle) || it.sub.toLowerCase().includes(needle);
  });
  const clamped = Math.max(0, Math.min(selected, Math.max(0, filtered.length - 1)));
  const pick = (it: QuickSwitchItem) => {
    onPick(it);
    onClose();
  };
  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-start justify-center pt-24 p-6" role="dialog" aria-modal="true" aria-label="Troca rápida">
      <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden">
        <div className="flex items-center gap-2 px-3 py-2.5 border-b border-[var(--border)]">
          <span className="text-[var(--dim)]">🔍</span>
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelected(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSelected((v) => Math.min(filtered.length - 1, v + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSelected((v) => Math.max(0, v - 1));
              } else if (e.key === "Enter") {
                e.preventDefault();
                if (query.trim() === "") {
                  onPickPrevious();
                  onClose();
                } else if (filtered[clamped]) {
                  pick(filtered[clamped]!);
                }
              } else if (e.key === "Escape") {
                e.preventDefault();
                onClose();
              }
            }}
            type="text"
            placeholder="Para onde você quer ir? (* grupo · @ DM · # texto · ! voz)"
            aria-label="Buscar grupo, DM ou canal"
            className="flex-1 bg-transparent outline-none text-sm placeholder-zinc-500"
          />
          <kbd className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 border border-[var(--border)]">ESC</kbd>
        </div>
        <div className="max-h-80 overflow-y-auto custom-scroll p-1.5">
          {filtered.length === 0 ? (
            <p className="text-xs text-[var(--dim)] px-2 py-3">Nada encontrado para "{query}".</p>
          ) : (
            filtered.map((it, idx) => (
              <button
                key={it.key}
                type="button"
                onMouseEnter={() => setSelected(idx)}
                onClick={() => pick(it)}
                className={`w-full text-left px-2.5 py-2 rounded-lg flex items-center gap-2.5 ${idx === clamped ? "bg-white/10" : ""}`}
              >
                <span className="w-5 text-center text-[var(--dim)] font-bold">{QUICK_SWITCH_PREFIX[it.kind]}</span>
                <span className="flex-1 min-w-0">
                  <span className="block text-sm truncate">{it.label}</span>
                  <span className="block text-[11px] text-[var(--dim)] truncate">{it.sub}</span>
                </span>
                <span className="text-[10px] text-[var(--muted)]">{it.kind === "group" ? "Servidor" : it.kind === "dm" ? "DM" : it.kind === "text" ? "Texto" : "Voz"}</span>
              </button>
            ))
          )}
        </div>
        <p className="px-3 py-2 border-t border-[var(--border)] text-[11px] text-[var(--muted)]">↑↓ navegar · Enter abrir · Enter com a busca vazia volta ao canal anterior · Esc fechar</p>
      </div>
    </div>
  );
}

// Perfil estilo xat (Parte 1): cartão ao clicar no nome de uma pessoa —
// avatar, nome com os efeitos do nick, status, tags e a lista de powers
// que ela tem (ícone + nome). Os powers do FinFo são da conta (a loja é
// global), então a lista é a coleção disponível — o power equipado da
// pessoa aparece em destaque no topo.
// Ícone do grupo (1.0.9): emoji curto ou imagem (data URL/link, GIF
// incluso — o servidor aceita desde a migração 0021). Imagem renderiza
// <img> (o GIF anima sozinho); emoji renderiza o texto, herdando o
// tamanho do pai.
export function isImageIcon(icon: string | null | undefined): boolean {
  if (!icon) return false;
  return /^(data:image\/|https?:\/\/|blob:|\/media\/)/i.test(icon.trim());
}
export function GroupIcon({ icon, className, imgClassName }: { icon: string; className?: string; imgClassName?: string }) {
  if (isImageIcon(icon)) {
    return <img src={icon} alt="" aria-hidden="true" className={imgClassName ?? "w-8 h-8 rounded-lg object-cover"} />;
  }
  return <span className={className}>{icon}</span>;
}

// ID estável camuflado (1.0.13, item 5): texto pequeno e apagado, com
// "✓ copiado" discreto ao clicar. O ID existe e pode ser copiado, mas
// não grita na interface — estilo Discord ("Copiar ID"). `prefix` vazio
// mostra só o id (para linhas que já têm o rótulo).
export function CopyId({ id, prefix }: { id: string; prefix?: string }) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    },
    [],
  );
  return (
    <button
      type="button"
      onClick={async (e) => {
        e.stopPropagation();
        try {
          await navigator.clipboard?.writeText(id);
        } catch {
          /* sem clipboard: nada a fazer */
        }
        setCopied(true);
        if (timerRef.current) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => setCopied(false), 1500);
      }}
      title="Copiar ID"
      className="text-[10px] leading-tight text-zinc-500 hover:text-zinc-300 truncate text-left"
    >
      {prefix === "" ? id : `${prefix ?? "ID"}: ${id}`}
      {copied ? " ✓ copiado" : ""}
    </button>
  );
}

// Painel "Gerenciar perfil e status" (1.0.15, item 5 — igual ao do
// Discord, validado ao vivo em 2026-12-08): abre ao clicar no avatar ou
// no nome no painel do usuário. Ordem exata: barra superior ("Gerenciar
// perfil e status" + "Ver Perfil Completo" + X); banner do próprio
// perfil (parado/hover da 1.0.14) com avatar grande redondo sobreposto
// + ponto de status; nome + @usuário com copiar; cartão "Em voz" SÓ
// quando estiver numa sala (avatares de quem está na voz + sala/grupo +
// botão de largura total para a view "Voz & Tela"); menu com "Editar
// perfil" (Minha Conta), "Insígnias" (selos existentes) e "Copiar ID do
// usuário". NÃO tem: balão "+ O que você tem jogado?" (o FinFo não tem
// como o usuário definir a atividade manualmente — a presença vem só de
// Activities/bots) nem seletor de status (o FinFo não tem estados
// Online/Não perturbar) — ver TEST-REPORT 1.0.15.
function ManageOwnProfilePanel({
  displayName,
  username,
  userId,
  bannerUrl,
  avatarUrl,
  status,
  statusText,
  isFounder,
  onSetStatus,
  onSetCustomStatus,
  voiceRoomLabel,
  voiceAvatars,
  onOpenVoice,
  onViewFullProfile,
  onEditProfile,
  onClose,
}: {
  displayName: string;
  username: string;
  userId: string;
  bannerUrl: string | null;
  avatarUrl: string | null;
  status: "online" | "idle" | "dnd" | "invisible";
  statusText: string | null;
  isFounder: boolean;
  onSetStatus: (status: "online" | "idle" | "dnd" | "invisible") => void;
  onSetCustomStatus: (statusText: string) => void;
  voiceRoomLabel: string | null;
  voiceAvatars: { key: string; src: string | null }[];
  onOpenVoice: () => void;
  onViewFullProfile: () => void;
  onEditProfile: () => void;
  onClose: () => void;
}) {
  const [copiedUser, setCopiedUser] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const copyText = async (text: string, which: "user" | "id") => {
    try {
      await navigator.clipboard?.writeText(text);
    } catch {
      /* sem clipboard: nada a fazer */
    }
    if (which === "user") {
      setCopiedUser(true);
      window.setTimeout(() => setCopiedUser(false), 1500);
    } else {
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1500);
    }
  };
  const seals: { label: string; title: string }[] = [];
  const [customStatus, setCustomStatus] = useState(statusText ?? "");
  if (isFounder) seals.push({ label: "👑 Fundador", title: "Criou este grupo" });
  return (
    <>
      <button type="button" aria-label="Fechar" className="fixed inset-0 z-40 cursor-default" onClick={onClose} />
      <div
        className="absolute bottom-full left-2 mb-2 w-[320px] max-w-[calc(100vw-16px)] z-50 rounded-2xl bg-[var(--surface-2)] border border-[var(--border-strong)] shadow-2xl overflow-hidden"
        role="dialog"
        aria-label="Gerenciar perfil e status"
      >
        <div className="flex items-center gap-2 px-3 py-2 border-b border-[var(--border)]">
          <p className="text-xs font-bold flex-1 truncate">Gerenciar perfil e status</p>
          <button
            type="button"
            onClick={onViewFullProfile}
            className="text-[11px] font-semibold px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-[var(--border)] shrink-0"
          >
            Ver Perfil Completo
          </button>
          <button type="button" onClick={onClose} aria-label="Fechar" className="w-6 h-6 rounded-full hover:bg-white/10 text-xs shrink-0">
            ✕
          </button>
        </div>
        <div className="relative h-20 shrink-0">
          {bannerUrl ? (
            <ProfileBanner bannerId={bannerUrl} className="absolute inset-0 w-full h-full object-cover" />
          ) : (
            <div className="absolute inset-0" style={{ backgroundImage: "linear-gradient(90deg,#5865f2,#eb459e)" }} aria-hidden="true" />
          )}
        </div>
        <div className="px-4 pb-4 space-y-3">
          <div className="flex items-end -mt-8 relative">
            <span className="relative shrink-0">
              <AvatarBadge avatarUrl={avatarUrl} userId={userId} big round status={status} />
            </span>
          </div>
          <div className="min-w-0">
            <p className="text-lg font-bold truncate text-white">{displayName}</p>
            <p className="text-xs text-[var(--dim)] truncate flex items-center gap-1">
              <span className="truncate">@{username}</span>
              <button
                type="button"
                onClick={() => void copyText(username, "user")}
                title="Copiar nome de usuário"
                aria-label="Copiar nome de usuário"
                className="shrink-0 px-1 rounded hover:bg-white/10 text-[var(--dim)] hover:text-white"
              >
                {copiedUser ? "✓" : "📋"}
              </button>
            </p>
          </div>
          <div className="rounded-xl bg-black/30 border border-[var(--border)] p-2 space-y-1" aria-label="Status">
            {([
              { id: "online", label: "Online" },
              { id: "idle", label: "Ausente" },
              { id: "dnd", label: "Não perturbe" },
              { id: "invisible", label: "Invisível" },
            ] as const).map((o) => (
              <button key={o.id} type="button" onClick={() => onSetStatus(o.id)} aria-pressed={status === o.id} className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-sm text-left hover:bg-white/5 ${status === o.id ? "bg-white/10 font-semibold" : ""}`}>
                <StatusDot status={o.id} /> {o.label}{status === o.id ? " ✓" : ""}
              </button>
            ))}
            <form onSubmit={(e) => { e.preventDefault(); onSetCustomStatus(customStatus.trim()); }} className="flex gap-1.5 pt-1">
              <input value={customStatus} onChange={(e) => setCustomStatus(e.target.value.slice(0, 110))} placeholder="Status personalizado…" aria-label="Status personalizado" className="flex-1 min-w-0 bg-[var(--surface-3)] border border-[var(--border)] rounded-lg px-2 py-1.5 text-xs outline-none" />
              <button type="submit" className="px-2.5 py-1.5 rounded-lg bg-[var(--accent)] text-white text-xs font-semibold shrink-0">Salvar</button>
            </form>
          </div>
          {voiceRoomLabel && (
            <div className="p-3 rounded-xl bg-black/30 border border-[var(--border)]">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Em voz</p>
              <div className="flex items-center gap-2 mt-1.5">
                <span className="flex -space-x-1.5 shrink-0">
                  {voiceAvatars.map((a) =>
                    a.src ? (
                      <img key={a.key} src={a.src} alt="" className="w-6 h-6 rounded-full object-cover border-2 border-[var(--surface-2)]" />
                    ) : (
                      <span key={a.key} className="w-6 h-6 rounded-full bg-[var(--surface-3)] border-2 border-[var(--surface-2)] flex items-center justify-center text-[10px]">
                        👤
                      </span>
                    ),
                  )}
                </span>
                <p className="text-xs truncate min-w-0" title={voiceRoomLabel}>
                  🔊 {voiceRoomLabel}
                </p>
              </div>
              <button type="button" onClick={onOpenVoice} className={`${btnPrimary} w-full mt-2`}>
                Entrar na chamada de voz
              </button>
            </div>
          )}
          <div className="rounded-xl bg-black/30 border border-[var(--border)] divide-y divide-[var(--border)]">
            <button type="button" onClick={onEditProfile} className="w-full text-left px-3 py-2.5 text-sm hover:bg-white/5 rounded-t-xl">
              🖼️ Trocar banner / ✨ nameglow
            </button>
            <button type="button" onClick={onEditProfile} className="w-full text-left px-3 py-2.5 text-sm hover:bg-white/5">
              ✏️ Editar perfil
            </button>
            <div className="px-3 py-2.5">
              <p className="text-xs font-semibold text-[var(--dim)]">🏅 Insígnias</p>
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {seals.length > 0 ? (
                  seals.map((s) => (
                    <span key={s.label} title={s.title} className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-white/5 border border-[var(--border)]">
                      {s.label}
                    </span>
                  ))
                ) : (
                  <p className="text-xs text-[var(--muted)]">Sem insígnias por enquanto.</p>
                )}
              </div>
            </div>
            <button type="button" onClick={() => void copyText(userId, "id")} className="w-full text-left px-3 py-2.5 text-sm hover:bg-white/5 rounded-b-xl">
              📋 Copiar ID do usuário{copiedId ? " ✓ copiado" : ""}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

function MemberProfileCard({
  member,
  group,
  isSelf,
  statusText,
  avatarUrl,
  friendState,
  addFriendPending,
  onAddFriend,
  onClose,
  onOpenPv,
  onStartCall,
  onEditAvatar,
  bannerUrl,
  about,
  voiceRoomLabel,
  onOpenVoice,
}: {
  member: Member;
  group: Group;
  isSelf: boolean;
  statusText: string | null;
  avatarUrl: string | null;
  /** Estado da amizade com esta pessoa ("unknown" = sem conta: bot/legado). */
  friendState: "self" | "friends" | "outgoing" | "incoming" | "none" | "unknown";
  addFriendPending: boolean;
  onAddFriend: () => void;
  onClose: () => void;
  onOpenPv: (m: Member) => void;
  /** Liga para a pessoa (chamada 1:1, startCallFlow do App). */
  onStartCall: () => void;
  /** Só para o próprio perfil: abre Minha Conta no seletor de avatar. */
  onEditAvatar: () => void;
  /** Banner e "sobre mim" do próprio perfil (profile.bannerUrl/about). */
  bannerUrl: string | null;
  about: string | null;
  /** Sala de voz onde estou ("Sala / Grupo", 1.0.15, item 5): só o
      próprio cartão recebe — mostra a seção "Em voz". */
  voiceRoomLabel?: string | null;
  /** Abre a view "Voz & Tela" (1.0.15, item 5). */
  onOpenVoice?: () => void;
}) {
  // Nome exibido (1.0.6): apelido de amigo tem prioridade sobre o nome
  // (que já vem com o apelido por servidor). Sem o sufixo "(Fundador)"
  // (1.0.14): o selo de fundador fica discreto junto ao ID, abaixo.
  const displayName = member.friendNickname ?? baseMemberName(member.name);
  // Campos que o servidor ainda não manda por membro no loadState (1.0.9):
  // banner equipado, "sobre mim" e selo Turbo. O próprio perfil usa os
  // dados de profile (bannerUrl/about); quando o servidor mandar por
  // membro, o card passa a mostrá-los sem outra mudança.
  const memberBannerId = isSelf
    ? bannerUrl
    : ((member as { bannerId?: string | null }).bannerId ?? (member as { bannerUrl?: string | null }).bannerUrl ?? null);
  const memberAbout = isSelf ? about : member.about;
  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-6" role="dialog" aria-modal="true" aria-label={`Perfil de ${displayName}`}>
      <button type="button" aria-label="Fechar perfil" className="absolute inset-0 cursor-default" onClick={onClose} />
      <div className="relative bg-[var(--surface-2)] border border-[var(--border)] rounded-2xl w-full max-w-sm max-h-[90vh] overflow-y-auto custom-scroll shadow-2xl">
        {/* Banner animado no topo (1.0.9, estilo Discord): o banner
            equipado do usuário; sem banner, um gradiente neutro. */}
        <div className="relative h-28 shrink-0">
          {memberBannerId ? (
            <ProfileBanner bannerId={memberBannerId} className="absolute inset-0 w-full h-full object-cover" />
          ) : (
            <div className="absolute inset-0" style={{ backgroundImage: "linear-gradient(90deg,#5865f2,#eb459e)" }} aria-hidden="true" />
          )}
          <button type="button" onClick={onClose} aria-label="Fechar perfil" className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/60 text-white text-sm flex items-center justify-center hover:bg-black/80">
            ✕
          </button>
        </div>
        <div className="p-5 pt-0 space-y-4">
        <div className="flex items-end justify-between gap-3 -mt-8 relative">
          <div className="relative shrink-0">
            <AvatarBadge avatarUrl={isSelf ? avatarUrl : member.avatarUrl} userId={member.userId} big round status={member.status} />
          </div>
          <div className="flex items-center gap-1.5 pb-1 flex-wrap justify-end">
          </div>
        </div>
        <div className="min-w-0">
          <div className="text-lg font-bold truncate">
            <MemberName
              user={{
                name: displayName,
                highestRoleColor: member.highestRoleColor,
                nameStyle: member.nameStyle,
                tagColor: highestRoleColor(member, group.roles),
              }}
            />
          </div>
          <p className="text-xs text-[var(--dim)] truncate">
            @{baseMemberName(member.baseName)}
            {member.friendNickname && member.friendNickname !== member.name && ` · Nome no servidor: ${baseMemberName(member.name)}`}
          </p>
          {/* ID estável da conta (1.0.13, item 5): camuflado, clicável
              para copiar — é o valor que o FINFO_ADMIN_USER_ID casa. */}
          {member.userId && (
            <div className="mt-0.5">
              <CopyId id={member.userId} />
            </div>
          )}
          {/* Selo de fundador (1.0.14): discreto, mesmo estilo
              camuflado do ID — 10px cinza, sem destaque. O "(Fundador)"
              saiu do nome e vive só aqui, dentro do perfil. */}
          {member.userId && group.createdBy === member.userId && (
            <p className="text-[10px] text-zinc-500 mt-0.5" title="Criou este grupo">
              👑 Fundador
            </p>
          )}
          {statusText ? (
            <p className="text-xs text-[var(--dim)] italic truncate mt-0.5">
              <StyledStatus raw={statusText} />
            </p>
          ) : member.presence ? (
            <p className="text-xs text-[var(--accent-soft)]/90 truncate mt-0.5">
              🎮 Jogando {member.presence.name}
              {member.presence.details ? ` — ${member.presence.details}` : ""}
            </p>
          ) : (
            <p className="text-xs text-[var(--dim)] mt-0.5">{group.name}</p>
          )}
        </div>

        {/* "Sobre mim": o texto do usuário quando o servidor mandar
            (member.about); por enquanto, o status (próprio) ou a
            atividade (jogando) já aparece acima do nome. */}
        {memberAbout && (
          <div className="p-3 rounded-xl bg-black/30 border border-[var(--border)]">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Sobre mim</p>
            <p className="text-sm mt-1 break-words">{memberAbout}</p>
          </div>
        )}

        {/* "Em voz" (1.0.15, item 5, igual ao do Discord): só o próprio
            cartão recebe a sala — com o botão para abrir a Voz & Tela. */}
        {voiceRoomLabel && (
          <div className="p-3 rounded-xl bg-black/30 border border-[var(--border)]">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Em voz</p>
            <p className="text-sm mt-1 truncate" title={voiceRoomLabel}>🔊 {voiceRoomLabel}</p>
            {onOpenVoice && (
              <button type="button" onClick={onOpenVoice} className={`${btnPrimary} w-full mt-2`}>
                Abrir tela de voz
              </button>
            )}
          </div>
        )}

        {member.presence && (
          <div className="p-3 rounded-xl bg-black/30 border border-[var(--border)]">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Atividade</p>
            <p className="text-sm mt-1">
              🎮 Jogando {member.presence.name}
              {member.presence.details ? ` — ${member.presence.details}` : ""}
              {member.presence.state ? ` (${member.presence.state})` : ""}
            </p>
          </div>
        )}

        {/* Selo dos 100 primeiros: só aparece quando ESTA pessoa tem o
            grant (users.powers_free) — todos os powers liberados, de
            graça. Sem o grant, nada extra aparece no card. */}

        {member.roleIds.length > 0 && (
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)] mb-1.5">Cargos</p>
            <div className="flex flex-wrap gap-1.5">
              {member.roleIds.map((tid) => {
                const t = group.roles.find((x) => x.id === tid);
                if (!t) return null;
                const hex = roleColorHex(t.color);
                return (
                  <span
                    key={tid}
                    className="inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-full border font-semibold"
                    style={hex ? { color: nameInk(hex), borderColor: `${hex}55`, backgroundColor: `${hex}1a` } : undefined}
                  >
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: hex ?? "#38bdf8" }} aria-hidden="true" />
                    {t.name}
                  </span>
                );
              })}
            </div>
          </div>
        )}

        {/* Minha nota sobre esta pessoa (1.0.6): visível apenas para mim. */}
        {!isSelf && member.note && (
          <div className="p-3 rounded-xl bg-black/30 border border-[var(--border)]">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">📝 Sua nota</p>
            <p className="text-sm mt-1 break-words">{member.note}</p>
            <p className="text-[11px] text-[var(--muted)] mt-1">Visível apenas para você.</p>
          </div>
        )}

        {/* Adicionar amigo: não aparece para si mesmo nem para bot/linha
            sem conta; pedido enviado/recebido e amizade mostram o estado
            em vez de mandar duplicado. */}
        {!isSelf && friendState !== "unknown" && (
          <div>
            {friendState === "none" ? (
              <button
                type="button"
                onClick={onAddFriend}
                disabled={addFriendPending}
                title={`Enviar pedido de amizade para ${displayName}`}
                aria-label={`Adicionar ${displayName} como amigo`}
                className={`${btnPrimary} w-full disabled:opacity-50`}
              >
                {addFriendPending ? "Enviando…" : "➕ Adicionar amigo"}
              </button>
            ) : friendState === "friends" ? (
              <p className="text-xs text-center text-[var(--accent-soft)] font-semibold py-2 rounded-lg bg-[var(--accent)]/10 border border-[var(--accent)]/30">✓ Vocês já são amigos</p>
            ) : friendState === "outgoing" ? (
              <p className="text-xs text-center text-[var(--dim)] py-2 rounded-lg bg-white/5 border border-[var(--border)]">✓ Pedido de amizade enviado — aguardando resposta</p>
            ) : (
              <p className="text-xs text-center text-[var(--dim)] py-2 rounded-lg bg-white/5 border border-[var(--border)]">📩 {displayName.split(" ")[0]} te enviou um pedido — responda em Amigos → Pedidos</p>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          {!isSelf && (
            <button type="button" onClick={() => onOpenPv(member)} className={btnPrimary}>
              💬 Mensagem
            </button>
          )}
          {!isSelf && (
            <button type="button" onClick={onStartCall} className={btnGhost} title={`Ligar para ${displayName}`}>
              📞 Ligar
            </button>
          )}
          {isSelf && (
            <button type="button" onClick={onEditAvatar} className={btnGhost} title="Editar nome, avatar e tema em Minha Conta">
              ✏️ Editar perfil
            </button>
          )}
          {isSelf && (
            <button type="button" onClick={onEditAvatar} className={btnGhost}>
              🖼️ Trocar avatar
            </button>
          )}
          {isSelf && (
            <button type="button" onClick={onEditAvatar} className={btnGhost} title="Trocar o banner do perfil (grátis)">
              🎞️ Trocar banner
            </button>
          )}
        </div>
        </div>
      </div>
    </div>
  );
}

// Cartão de hover da lista de membros (1.0.13, item 4 — estilo
// Discord): aparece ao passar o mouse sobre um usuário, perto da linha,
// com pequeno atraso; permanece aberto enquanto o mouse estiver sobre o
// cartão; clicar no cartão abre o perfil completo. Compacto: banner
// animado, avatar, selos, "sobre mim", cargos e os botões de ação.
function MemberHoverCard({
  member,
  group,
  isSelf,
  statusText,
  avatarUrl,
  onOpenPv,
  onStartCall,
  onEditAvatar,
  bannerUrl,
  about,
  x,
  y,
  onMouseEnter,
  onMouseLeave,
  onProfile,
}: {
  member: Member;
  group: Group;
  isSelf: boolean;
  statusText: string | null;
  avatarUrl: string | null;
  onOpenPv: (m: Member) => void;
  onStartCall: () => void;
  onEditAvatar: () => void;
  bannerUrl: string | null;
  about: string | null;
  x: number;
  y: number;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onProfile: () => void;
}) {
  const displayName = member.friendNickname ?? baseMemberName(member.name);
  const memberBannerId = isSelf
    ? bannerUrl
    : ((member as { bannerId?: string | null }).bannerId ?? (member as { bannerUrl?: string | null }).bannerUrl ?? null);
  const memberAbout = isSelf ? about : member.about;
  const stop = (e: ReactMouseEvent) => e.stopPropagation();
  return (
    <div
      className="fixed z-50 w-[320px] rounded-2xl bg-[var(--surface-2)] border border-[var(--border-strong)] shadow-2xl overflow-hidden cursor-pointer"
      style={{ left: x, top: y }}
      role="dialog"
      aria-label={`Perfil de ${displayName}`}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onClick={onProfile}
    >
      <div className="relative h-20 shrink-0">
        {memberBannerId ? (
          <ProfileBanner bannerId={memberBannerId} className="absolute inset-0 w-full h-full object-cover" />
        ) : (
          <div className="absolute inset-0" style={{ backgroundImage: "linear-gradient(90deg,#5865f2,#eb459e)" }} aria-hidden="true" />
        )}
      </div>
      <div className="p-4 pt-0 space-y-3">
        <div className="flex items-end justify-between gap-2 -mt-6 relative">
          <div className="relative shrink-0">
            <AvatarBadge avatarUrl={isSelf ? avatarUrl : member.avatarUrl} userId={member.userId} big round status={member.status} />
          </div>
          <div className="flex items-center gap-1.5 pb-0.5 flex-wrap justify-end">
          </div>
        </div>
        <div className="min-w-0">
          <div className="text-base font-bold truncate">
            <MemberName
              user={{
                name: displayName,
                highestRoleColor: member.highestRoleColor,
                nameStyle: member.nameStyle,
                tagColor: highestRoleColor(member, group.roles),
              }}
            />
          </div>
          <p className="text-[11px] text-[var(--dim)] truncate">
            @{member.baseName}
            {member.friendNickname && member.friendNickname !== member.name && ` · Nome no servidor: ${baseMemberName(member.name)}`}
          </p>
          {member.userId && (
            <div className="mt-0.5">
              <CopyId id={member.userId} />
            </div>
          )}
          {statusText ? (
            <p className="text-[11px] text-[var(--dim)] italic truncate mt-0.5">
              <StyledStatus raw={statusText} />
            </p>
          ) : member.presence ? (
            <p className="text-[11px] text-[var(--accent-soft)]/90 truncate mt-0.5">🎮 Jogando {member.presence.name}</p>
          ) : null}
        </div>
        {memberAbout && (
          <div className="p-2.5 rounded-xl bg-black/30 border border-[var(--border)]">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--dim)]">Sobre mim</p>
            <p className="text-[13px] mt-0.5 break-words line-clamp-3">{memberAbout}</p>
          </div>
        )}
        {member.roleIds.length > 0 && (
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--dim)] mb-1">Cargos</p>
            <div className="flex flex-wrap gap-1.5">
              {member.roleIds.map((tid) => {
                const t = group.roles.find((x) => x.id === tid);
                if (!t) return null;
                const hex = roleColorHex(t.color);
                return (
                  <span
                    key={tid}
                    className="inline-flex items-center gap-1.5 text-[10px] px-2 py-0.5 rounded-full border font-semibold"
                    style={hex ? { color: nameInk(hex), borderColor: `${hex}55`, backgroundColor: `${hex}1a` } : undefined}
                  >
                    <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: hex ?? "#38bdf8" }} aria-hidden="true" />
                    {t.name}
                  </span>
                );
              })}
            </div>
          </div>
        )}
        <div className="grid grid-cols-2 gap-2" onClick={stop}>
          {!isSelf && (
            <button type="button" onClick={() => onOpenPv(member)} className={btnPrimary}>
              💬 Mensagem
            </button>
          )}
          {!isSelf && (
            <button type="button" onClick={onStartCall} className={btnGhost} title={`Ligar para ${displayName}`}>
              📞 Ligar
            </button>
          )}
          {isSelf && (
            <button type="button" onClick={onEditAvatar} className={btnGhost}>
              🖼️ Trocar avatar
            </button>
          )}
          {isSelf && (
            <button type="button" onClick={onEditAvatar} className={btnGhost} title="Trocar o banner do perfil (grátis)">
              🎞️ Trocar banner
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Auth: tela de acesso (Google ou usuário e senha) e área da conta
// ---------------------------------------------------------------------------
function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true" className="shrink-0">
      <path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.7-.4-3.9z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.3-2.3 4.3-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.7-.4-3.9z" />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// LGPD — idade mínima 18 anos + aceite da Política de Privacidade e dos
// Termos de Uso. A validação de 18+ no cliente é só espelho: o servidor
// recalcula a idade a partir da data de nascimento e rejeita menor de 18
// (server/src/lgpd.ts) — nunca confie no que o cliente diz.
// ---------------------------------------------------------------------------
const LGPD_MIN_AGE = 18;

/** Idade em anos completos para um input type=date ("AAAA-MM-DD"). null quando a data é inválida ou futura. */
function ageFromBirthDateInput(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const birth = new Date(`${value}T00:00:00`);
  if (Number.isNaN(birth.getTime()) || birth.getTime() > Date.now()) return null;
  const now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  const m = now.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < birth.getDate())) age -= 1;
  return age;
}

/** Campos de idade + aceite usados no cadastro e na tela de aceite (gate). */
function LgpdConsentFields({
  idPrefix,
  dob,
  onDob,
  acceptedPrivacy,
  onAcceptedPrivacy,
  acceptedTerms,
  onAcceptedTerms,
}: {
  idPrefix: string;
  dob: string;
  onDob: (v: string) => void;
  acceptedPrivacy: boolean;
  onAcceptedPrivacy: (v: boolean) => void;
  acceptedTerms: boolean;
  onAcceptedTerms: (v: boolean) => void;
}) {
  return (
    <>
      <div>
        <label htmlFor={`${idPrefix}-dob`} className="block text-xs text-[var(--dim)] mb-1">
          Data de nascimento
        </label>
        <input
          id={`${idPrefix}-dob`}
          {...FIELDS.confirmLgpdConsent.dateOfBirth}
          value={dob}
          onChange={(e) => onDob(e.target.value)}
          type="date"
          className={inputCls}
          autoComplete="bday"
        />
        <p className="text-[11px] text-[var(--dim)] mt-1">Você precisa ter 18 anos ou mais para usar o FinFo.</p>
      </div>
      <label className="flex items-start gap-2 text-xs cursor-pointer rounded-xl px-3 py-2 bg-black/30 border border-[var(--border)]">
        <input
          type="checkbox"
          checked={acceptedPrivacy}
          onChange={(e) => onAcceptedPrivacy(e.target.checked)}
          className="mt-0.5 accent-[var(--accent)]"
        />
        <span>
          Li e aceito a{" "}
          <a href="/privacidade" target="_blank" rel="noreferrer" className="text-[var(--link)] font-semibold hover:underline">
            Política de Privacidade
          </a>
        </span>
      </label>
      <label className="flex items-start gap-2 text-xs cursor-pointer rounded-xl px-3 py-2 bg-black/30 border border-[var(--border)]">
        <input
          type="checkbox"
          checked={acceptedTerms}
          onChange={(e) => onAcceptedTerms(e.target.checked)}
          className="mt-0.5 accent-[var(--accent)]"
        />
        <span>
          Li e aceito os{" "}
          <a href="/termos" target="_blank" rel="noreferrer" className="text-[var(--link)] font-semibold hover:underline">
            Termos de Uso
          </a>
        </span>
      </label>
    </>
  );
}

// Tela de aceite LGPD (gate): quando o servidor responde
// needsLgpdConsent, o app mostra esta tela em vez da tela principal —
// primeiro login via Google (o Google não fornece data de nascimento) e
// contas legadas (sem consentimento registrado). A conta nunca é apagada
// por estar sem consentimento: basta confirmar aqui para entrar.
function LgpdGateScreen({
  token,
  onConfirmed,
  onLogout,
}: {
  token: string;
  onConfirmed: () => void;
  onLogout: () => void;
}) {
  const [dob, setDob] = useState("");
  const [acceptedPrivacy, setAcceptedPrivacy] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [error, setError] = useState("");

  const errText = (e: unknown) => (e instanceof Error ? e.message : "Algo deu errado. Tente de novo.");
  const confirmMut = useMutation({
    mutationFn: async () =>
      api.confirmLgpdConsent({
        token,
        dateOfBirth: dob ? new Date(`${dob}T00:00:00`).getTime() : undefined,
        acceptedPrivacy,
        acceptedTerms,
      }),
    onSuccess: () => onConfirmed(),
    onError: (e) => setError(errText(e)),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError("");
    const age = ageFromBirthDateInput(dob);
    if (age === null) {
      setError("Informe sua data de nascimento.");
      return;
    }
    if (age < LGPD_MIN_AGE) {
      setError("Você precisa ter 18 anos ou mais para criar uma conta no FinFo.");
      return;
    }
    if (!acceptedPrivacy || !acceptedTerms) {
      setError("Você precisa aceitar a Política de Privacidade e os Termos de Uso para criar a conta.");
      return;
    }
    confirmMut.mutate();
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-md py-8">
        <div className="text-center mb-6">
          <div className="text-4xl mb-2 finfo-logo-icon-glow" aria-hidden="true">🎮</div>
          <h1 className="text-3xl finfo-logo-glow">FinFo</h1>
          <p className="text-sm text-[var(--dim)] mt-1">Só falta confirmar sua idade e o aceite para entrar.</p>
        </div>
        <form onSubmit={submit} className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-6 space-y-4 shadow-2xl">
          <p className="text-sm text-[var(--dim)]">
            O FinFo é para maiores de 18 anos. O login com o Google não informa sua data de nascimento — e contas
            criadas antes desta regra ainda não registraram o aceite. Confirme os dados abaixo para continuar;
            sua conta e seus grupos continuam exatamente como estavam.
          </p>
          <LgpdConsentFields
            idPrefix="gate"
            dob={dob}
            onDob={setDob}
            acceptedPrivacy={acceptedPrivacy}
            onAcceptedPrivacy={setAcceptedPrivacy}
            acceptedTerms={acceptedTerms}
            onAcceptedTerms={setAcceptedTerms}
          />
          {error && <p className="text-xs text-rose-300">{error}</p>}
          <button type="submit" className={`${btnPrimary} w-full`} disabled={confirmMut.isPending || !acceptedPrivacy || !acceptedTerms}>
            {confirmMut.isPending ? "Confirmando…" : "Confirmar e entrar"}
          </button>
          <button type="button" onClick={onLogout} className="w-full text-xs text-[var(--dim)] hover:text-white transition py-1">
            Sair desta conta
          </button>
        </form>
      </div>
    </div>
  );
}

function AuthScreen({ onAuthed, googleError, notice }: { onAuthed: (token: string) => void; googleError?: string | null; notice?: string | null }) {
  const [tab, setTab] = useState<"login" | "register">("login");
  const [googleOpen, setGoogleOpen] = useState(false);
  const [googleErrorVisible, setGoogleErrorVisible] = useState(Boolean(googleError));
  // O erro pode chegar DEPOIS da montagem (no desktop, o erro do login
  // Google volta por deep link finfo://auth e o App atualiza a prop): sem
  // este efeito, o banner ficaria escondido porque o estado inicial foi
  // calculado quando googleError ainda era null.
  useEffect(() => {
    if (googleError) setGoogleErrorVisible(true);
  }, [googleError]);
  // Desktop (Electron): o login Google abre no navegador do sistema; se o
  // navegador não abrir, mostra o erro aqui em vez de navegar para lugar nenhum.
  const [googleDesktopFailed, setGoogleDesktopFailed] = useState(false);
  const [googleDesktopBusy, setGoogleDesktopBusy] = useState(false);

  const [identifier, setIdentifier] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginError, setLoginError] = useState("");

  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [registerError, setRegisterError] = useState("");
  // LGPD: data de nascimento (18+) + os dois aceites obrigatórios.
  const [dob, setDob] = useState("");
  const [acceptedPrivacy, setAcceptedPrivacy] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);


  const errText = (e: unknown) => (e instanceof Error ? e.message : "Algo deu errado. Tente de novo.");

  const loginMut = useMutation({
    mutationFn: async () => api.loginAccount({ identifier, password: loginPassword }),
    onSuccess: (res) => onAuthed(res.token),
    onError: (e) => setLoginError(errText(e)),
  });
  const registerMut = useMutation({
    mutationFn: async () =>
      api.registerAccount({
        displayName,
        username,
        email,
        password,
        dateOfBirth: dob ? new Date(`${dob}T00:00:00`).getTime() : undefined,
        acceptedPrivacy,
        acceptedTerms,
      }),
    onSuccess: (res) => onAuthed(res.token),
    onError: (e) => setRegisterError(errText(e)),
  });

  const submitLogin = (e: FormEvent) => {
    e.preventDefault();
    setLoginError("");
    if (!identifier.trim()) {
      setLoginError("Digite seu usuário ou e-mail.");
      return;
    }
    if (!loginPassword) {
      setLoginError("Digite sua senha.");
      return;
    }
    loginMut.mutate();
  };

  const submitRegister = (e: FormEvent) => {
    e.preventDefault();
    setRegisterError("");
    if (!displayName.trim()) {
      setRegisterError("Digite seu nome de exibição.");
      return;
    }
    if (!username.trim()) {
      setRegisterError("Escolha um nome de usuário.");
      return;
    }
    if (!email.trim()) {
      setRegisterError("Digite seu e-mail (pode ser o Gmail).");
      return;
    }
    if (password.length < 6) {
      setRegisterError("A senha precisa de pelo menos 6 caracteres.");
      return;
    }
    if (password !== confirm) {
      setRegisterError("As senhas não coincidem.");
      return;
    }
    const age = ageFromBirthDateInput(dob);
    if (age === null) {
      setRegisterError("Informe sua data de nascimento.");
      return;
    }
    if (age < LGPD_MIN_AGE) {
      setRegisterError("Você precisa ter 18 anos ou mais para criar uma conta no FinFo.");
      return;
    }
    if (!acceptedPrivacy || !acceptedTerms) {
      setRegisterError("Você precisa aceitar a Política de Privacidade e os Termos de Uso para criar a conta.");
      return;
    }
    registerMut.mutate();
  };


  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-md py-8">
        <div className="text-center mb-6">
          <div className="text-4xl mb-2 finfo-logo-icon-glow" aria-hidden="true">🎮</div>
          <h1 className="text-3xl finfo-logo-glow">FinFo</h1>
          <p className="text-sm text-[var(--dim)] mt-1">Comunidades privadas com salas de texto e voz vinculadas.</p>
        </div>

        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-6 space-y-5 shadow-2xl">
          {googleErrorVisible && googleError ? (
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-500/50 bg-red-500/10 px-3 py-2 text-sm text-red-200">
              <span className="flex-1">{googleError}</span>
              <button
                type="button"
                onClick={() => setGoogleErrorVisible(false)}
                aria-label="Fechar aviso"
                className="text-red-300 hover:text-white leading-none px-1"
              >
                ✕
              </button>
            </div>
          ) : null}
          {notice ? (
            <div role="status" className="flex items-start gap-2 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-2 text-sm text-[var(--accent-soft)]">
              <span className="flex-1">{notice}</span>
            </div>
          ) : null}
          {googleOpen ? (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                // No desktop (Electron), o Google bloqueia o login dentro da
                // janela do app ("This browser or app may not be secure"):
                // abre a autenticação no navegador do sistema e o token
                // volta por deep link finfo://auth (ver o listener no App).
                // No navegador web, o fluxo atual continua igual.
                if (isDesktopApp()) {
                  setGoogleDesktopFailed(false);
                  setGoogleDesktopBusy(true);
                  try {
                    const opened = await openGoogleAuth();
                    if (!opened) setGoogleDesktopFailed(true);
                  } catch {
                    setGoogleDesktopFailed(true);
                  } finally {
                    setGoogleDesktopBusy(false);
                  }
                  return;
                }
                window.location.href = "/auth/google";
              }}
              className="space-y-3"
            >
              <div className="flex items-center gap-2">
                <GoogleMark />
                <h2 className="font-bold text-base">Entrar com o Google</h2>
              </div>
              <p className="text-xs text-[var(--dim)]">
                {isDesktopApp()
                  ? "Vamos abrir o navegador do seu computador para você escolher sua conta — o FinFo nunca vê a sua senha do Google. Depois do login, você volta para o aplicativo automaticamente."
                  : "Você vai para a tela do Google para escolher sua conta — o FinFo nunca vê a sua senha do Google."}
                Se o login Google ainda não estiver configurado no servidor, você verá um aviso e poderá voltar
                para usuário e senha.
              </p>
              {googleDesktopFailed ? (
                <div role="alert" className="rounded-xl border border-red-500/50 bg-red-500/10 px-3 py-2 text-sm text-red-200">
                  Não consegui abrir o navegador para o login com o Google. Tente de novo ou entre com usuário e senha.
                </div>
              ) : null}
              <button type="submit" disabled={googleDesktopBusy} className={`${btnPrimary} w-full disabled:opacity-60`}>
                {googleDesktopBusy ? "Abrindo o navegador…" : "Continuar com o Google"}
              </button>
              <button
                type="button"
                onClick={() => setGoogleOpen(false)}
                className="w-full text-xs text-[var(--dim)] hover:text-white transition py-1"
              >
                ← Voltar para usuário e senha
              </button>
            </form>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setGoogleOpen(true)}
                className="w-full flex items-center justify-center gap-3 bg-white border border-[var(--border)] text-zinc-900 font-semibold rounded-xl px-4 py-2.5 text-sm hover:bg-zinc-100 active:scale-[0.99] transition"
              >
                <GoogleMark />
                Continuar com o Google
              </button>

              <div className="flex items-center gap-3" aria-hidden="true">
                <span className="flex-1 border-t border-[var(--border)]" />
                <span className="text-[11px] text-[var(--dim)]">ou com usuário e senha</span>
                <span className="flex-1 border-t border-[var(--border)]" />
              </div>

              <div className="grid grid-cols-2 gap-1 bg-black/30 p-1 rounded-xl border border-[var(--border)]" role="tablist" aria-label="Entrar ou criar conta">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "login"}
                  onClick={() => setTab("login")}
                  className={`px-4 py-1.5 rounded-lg text-sm transition ${tab === "login" ? "bg-[var(--border)] text-white font-semibold" : "text-[var(--dim)] hover:text-white font-medium"}`}
                >
                  Entrar
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "register"}
                  onClick={() => setTab("register")}
                  className={`px-4 py-1.5 rounded-lg text-sm transition ${tab === "register" ? "bg-[var(--border)] text-white font-semibold" : "text-[var(--dim)] hover:text-white font-medium"}`}
                >
                  Criar conta
                </button>
              </div>

              {tab === "login" ? (
                <form onSubmit={submitLogin} className="space-y-3">
                  <div>
                    <label htmlFor="login-identifier" className="block text-xs text-[var(--dim)] mb-1">Usuário ou e-mail</label>
                    <input id="login-identifier" {...FIELDS.loginAccount.identifier} value={identifier} onChange={(e) => setIdentifier(e.target.value)} type="text" placeholder="Seu usuário ou voce@gmail.com" className={inputCls} autoComplete="username" />
                  </div>
                  <div>
                    <label htmlFor="login-password" className="block text-xs text-[var(--dim)] mb-1">Senha</label>
                    <input id="login-password" {...FIELDS.loginAccount.password} value={loginPassword} onChange={(e) => setLoginPassword(e.target.value)} type="password" placeholder="Sua senha" className={inputCls} autoComplete="current-password" />
                  </div>
                  {loginError && <p className="text-xs text-rose-300">{loginError}</p>}
                  <button type="submit" className={`${btnPrimary} w-full`} disabled={loginMut.isPending}>
                    {loginMut.isPending ? "Entrando…" : "Entrar no FinFo"}
                  </button>
                  <p className="text-[11px] text-[var(--dim)] text-center">
                    Ainda não tem conta?{" "}
                    <button type="button" onClick={() => setTab("register")} className="text-[var(--link)] font-semibold hover:underline">
                      Criar conta grátis
                    </button>
                  </p>
                </form>
              ) : (
                <form onSubmit={submitRegister} className="space-y-3">
                  <div>
                    <label htmlFor="reg-name" className="block text-xs text-[var(--dim)] mb-1">Nome de exibição</label>
                    <input id="reg-name" {...FIELDS.registerAccount.displayName} value={displayName} onChange={(e) => setDisplayName(e.target.value)} type="text" placeholder="Como você aparece nas salas" className={inputCls} autoComplete="name" />
                  </div>
                  <div>
                    <label htmlFor="reg-username" className="block text-xs text-[var(--dim)] mb-1">Usuário</label>
                    <input id="reg-username" {...FIELDS.registerAccount.username} value={username} onChange={(e) => setUsername(e.target.value)} type="text" placeholder="Ex: seu_usuario" className={inputCls} autoComplete="username" />
                  </div>
                  <div>
                    <label htmlFor="reg-email" className="block text-xs text-[var(--dim)] mb-1">E-mail (pode ser o Gmail)</label>
                    <input id="reg-email" {...FIELDS.registerAccount.email} value={email} onChange={(e) => setEmail(e.target.value)} type="email" placeholder="voce@gmail.com" className={inputCls} autoComplete="email" />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="reg-password" className="block text-xs text-[var(--dim)] mb-1">Senha</label>
                      <input id="reg-password" {...FIELDS.registerAccount.password} value={password} onChange={(e) => setPassword(e.target.value)} type="password" placeholder="Mínimo 6 caracteres" className={inputCls} autoComplete="new-password" />
                    </div>
                    <div>
                      <label htmlFor="reg-confirm" className="block text-xs text-[var(--dim)] mb-1">Confirmar senha</label>
                      <input id="reg-confirm" value={confirm} onChange={(e) => setConfirm(e.target.value)} type="password" placeholder="Repita a senha" className={inputCls} autoComplete="new-password" />
                    </div>
                  </div>
                  <LgpdConsentFields
                    idPrefix="reg"
                    dob={dob}
                    onDob={setDob}
                    acceptedPrivacy={acceptedPrivacy}
                    onAcceptedPrivacy={setAcceptedPrivacy}
                    acceptedTerms={acceptedTerms}
                    onAcceptedTerms={setAcceptedTerms}
                  />
                  {registerError && <p className="text-xs text-rose-300">{registerError}</p>}
                  <button type="submit" className={`${btnPrimary} w-full`} disabled={registerMut.isPending || !acceptedPrivacy || !acceptedTerms}>
                    {registerMut.isPending ? "Criando conta…" : "Criar minha conta"}
                  </button>
                  <p className="text-[11px] text-[var(--dim)] text-center">
                    Prefere o Google? Use o botão "Continuar com o Google" acima — sem senha nova para decorar.
                  </p>
                </form>
              )}
            </>
          )}
        </div>

        <p className="text-center text-[11px] text-[var(--dim)] mt-4">
          Servidores, canais, mensagens e amigos ficam salvos na sua conta, no servidor.
        </p>
        <p className="text-center text-[11px] text-[var(--dim)] mt-2">
          Seus dados ficam no FinFo — sem venda de dados e sem rastreamento de terceiros. Leia a{" "}
          <a href="/privacidade" target="_blank" rel="noreferrer" className="text-[var(--link)] font-semibold hover:underline">
            Política de Privacidade
          </a>
          .
        </p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Configurações do sistema (estilo Discord): janela com categorias na
// lateral esquerda e o conteúdo à direita. Aberta pela engrenagem ⚙️ do
// trilho esquerdo. Categorias: Minha Conta (o antigo modal de conta),
// Voz e Vídeo (microfone, fone, redução de ruído, sons de entrada/saída),
// Aparência (tema) e Atualizações (só no app de desktop: verificação,
// download e instalação de versões novas — no web a aba mostra só o
// aviso de que a web atualiza sozinha). Tudo que era opção espalhada
// (seletor de microfone da barra de voz, toggles 🎧/🔔, menu de temas do
// cabeçalho) vive aqui.
// ---------------------------------------------------------------------------
export type SettingsTab =
  | "general"
  | "account"
  | "voice"
  | "appearance"
  | "privacy"
  | "updates"
  // Pacote 7 (1.0.16): todas as seções da inspeção (seção 13),
  // adaptadas ao que o FinFo tem (sem Nitro, sem cobrança, sem as 22
  // plataformas de conexão).
  | "notifications"
  | "messages"
  | "accessibility"
  | "system"
  | "language"
  | "activity"
  | "connections";

/** Alvo de uma ação de moderação (menu do membro ou aba Membros): só
    precisa do id da conta e do nome — o modal completa o resto. */
type ModTarget = { member: { userId: string | null; name: string }; groupId: string };

// Formulário de solicitação de entrada (1.0.16 — Pacote 9, P1-11):
// perguntas do grupo + enviar. Usado na tela do convite (logado e
// sem login, depois de entrar) e no modal de convite.
function JoinRequestForm({
  groupName,
  questions,
  onSubmit,
  submitting,
  submitted,
}: {
  groupName: string;
  questions: string[];
  onSubmit: (answers: string[]) => void;
  submitting: boolean;
  submitted: boolean;
}) {
  const [answers, setAnswers] = useState<string[]>(() => questions.map(() => ""));
  if (submitted) {
    return (
      <div className="space-y-2 text-center py-4">
        <p className="text-2xl">📬</p>
        <p className="text-sm font-semibold">Solicitação enviada!</p>
        <p className="text-xs text-[var(--dim)] leading-relaxed">
          Seu pedido para entrar em “{groupName}” foi enviado. Um administrador ou alguém com Expulsar vai revisar — você recebe uma notificação quando for aprovado(a) ou recusado(a).
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <p className="text-xs text-[var(--dim)] leading-relaxed">
        “{groupName}” exige solicitação de entrada. Responda as perguntas abaixo — um administrador revisa seu pedido.
      </p>
      {questions.length === 0 && (
        <p className="text-xs text-[var(--dim)]">Este grupo não tem perguntas — seu pedido vai direto para aprovação.</p>
      )}
      {questions.map((q, i) => (
        <label key={i} className="block space-y-1">
          <span className="block text-xs font-semibold">{q}</span>
          <textarea
            value={answers[i] ?? ""}
            onChange={(e) => {
              const next = [...answers];
              next[i] = e.target.value;
              setAnswers(next);
            }}
            rows={2}
            maxLength={500}
            placeholder="Sua resposta…"
            className={inputCls}
          />
        </label>
      ))}
      <button
        type="button"
        onClick={() => onSubmit(answers.map((a) => a.trim()))}
        disabled={submitting}
        className={btnPrimary}
      >
        {submitting ? "Enviando…" : "Enviar solicitação"}
      </button>
    </div>
  );
}

// Modal de entrada do onboarding (1.0.16 — Pacote 9, P1-1): abre
// sozinho ao entrar num grupo com perguntas obrigatórias pendentes.
// Só as perguntas "antes de entrar" aparecem aqui; o resto fica na
// aba "Canais e Cargos". Fechar sem responder não bloqueia o chat —
// a barra no topo do chat lembra de completar depois.
function OnboardingModal({
  group,
  token,
  notify,
  onClose,
}: {
  group: Group;
  token: string;
  notify: (msg: string) => void;
  onClose: () => void;
}) {
  const onboardingQuery = useQuery({
    queryKey: ["onboarding", group.id],
    queryFn: () => api.listOnboarding({ groupId: group.id, token }),
  });
  const questions = onboardingQuery.data?.questions ?? [];
  const beforeJoin = questions.filter((q) => q.askBeforeJoin);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-2xl bg-[var(--panel)] border border-[var(--border)] p-5 space-y-3 max-h-[85vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-bold">🎯 Bem-vindo(a) a {group.name}!</h2>
            <p className="text-xs text-[var(--dim)] mt-0.5">Responda para liberar seus canais e cargos.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar" className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-sm">
            ✕
          </button>
        </div>
        {onboardingQuery.isPending && <p className="text-xs text-[var(--dim)]">Carregando perguntas…</p>}
        {!onboardingQuery.isPending && beforeJoin.length === 0 && (
          <p className="text-xs text-[var(--dim)]">Este grupo não tem perguntas de entrada — você já pode explorar os canais.</p>
        )}
        {beforeJoin.length > 0 && (
          <OnboardingAnswersForm
            group={group}
            token={token}
            notify={notify}
            questions={questions}
            submitLabel="Concluir"
            onlyBeforeJoin
            onDone={onClose}
          />
        )}
        <button type="button" onClick={onClose} className={btnGhost}>
          Responder depois
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Configurações → Convites: código personalizado (1.0.16 — Pacote 10,
// P1-14). Só o admin define; o link vira FNF-<código> (web e deep link).
// Sem boosts — no Discord isto exigiria impulso N3.
// ---------------------------------------------------------------------------
function VanityCodeSection({ group, token, notify }: { group: Group; token: string; notify: (msg: string) => void }) {
  const queryClient = useQueryClient();
  const [code, setCode] = useState(group.vanityCode ?? "");
  const [error, setError] = useState("");
  const saveMut = useMutation({
    mutationFn: () => api.setVanityCode({ token, groupId: group.id, code: code.trim() ? code.trim().toLowerCase() : null }),
    onSuccess: (res) => {
      setError("");
      setCode(res.vanityCode ?? "");
      notify(res.vanityCode ? `Código personalizado definido: FNF-${res.vanityCode}` : "Código personalizado removido.");
      void queryClient.invalidateQueries({ queryKey: ["state"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Não foi possível salvar o código."),
  });
  const vanity = group.vanityCode ?? "";
  return (
    <section className="space-y-2">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Convite personalizado</p>
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-xs font-bold">FNF-</span>
        <input
          value={code}
          onChange={(e) => setCode(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 25))}
          placeholder="nego"
          aria-label="Código personalizado do convite"
          className={inputCls + " flex-1 min-w-[140px]"}
        />
        <button type="button" onClick={() => saveMut.mutate()} disabled={saveMut.isPending} className={btnPrimary + " text-xs"}>
          {saveMut.isPending ? "Salvando…" : "Salvar código"}
        </button>
      </div>
      {error && <p className="text-xs text-rose-300">{error}</p>}
      <p className="text-[11px] text-[var(--dim)]">3–25 caracteres: só minúsculas, números e hífen, sem hífen no início ou no fim. Vazio remove o código. Único no mundo inteiro.</p>
      {vanity && (
        <div className="flex items-center gap-2 flex-wrap">
          <span className="mono text-xs font-bold break-all">FNF-{vanity}</span>
          <button
            type="button"
            onClick={async () => {
              const url = `${window.location.origin}/invite/FNF-${vanity}`;
              const ok = await copyToClipboard(url);
              notify(ok ? "Link personalizado copiado" : "Não consegui copiar — selecione o link e copie manualmente.");
            }}
            className={btnGhost + " text-xs"}
          >
            🔗 Copiar link personalizado
          </button>
          <button
            type="button"
            onClick={async () => {
              const ok = await copyToClipboard(`finfo://invite/FNF-${vanity}`);
              notify(ok ? "Deep link copiado" : "Não consegui copiar — selecione o link e copie manualmente.");
            }}
            className={btnGhost + " text-xs"}
          >
            📲 Copiar finfo://
          </button>
        </div>
      )}
    </section>
  );
}

/** Banner de segurança no topo do app (art. 30 — Pacote 3): atividade
    incomum ou pausa ativa, só para quem pode moderar (admin, Expulsar,
    Banir ou Gerenciar Servidor). */
function SecurityBanner({ group, token, onOpenSecurity }: { group: Group; token: string; onOpenSecurity: () => void }) {
  const queryClient = useQueryClient();
  const statusQuery = useQuery({
    queryKey: ["security-status", group.id],
    queryFn: () => api.getSecurityStatus({ token, groupId: group.id }),
    refetchInterval: 60_000,
  });
  const status = statusQuery.data;
  const pauseInvitesMut = useMutation({
    mutationFn: () => api.pauseInvites({ token, groupId: group.id, durationMinutes: 60, reason: "Alerta de atividade" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["security-status", group.id] });
      void queryClient.invalidateQueries({ queryKey: ["security-actions", group.id] });
    },
  });
  const pauseDMsMut = useMutation({
    mutationFn: () => api.pauseDMs({ token, groupId: group.id, durationMinutes: 60, reason: "Alerta de atividade" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["security-status", group.id] });
      void queryClient.invalidateQueries({ queryKey: ["security-actions", group.id] });
    },
  });
  if (!status?.canView || (status.alerts.length === 0 && status.actions.length === 0)) return null;
  const invitesPaused = status.actions.some((a) => a.type === "pause_invites");
  const dmsPaused = status.actions.some((a) => a.type === "pause_dms");
  return (
    <div role="alert" className="mx-3 mt-2 rounded-lg px-3 py-2.5 bg-amber-500/10 border border-amber-500/40 text-xs text-amber-100 flex items-start justify-between gap-3 shrink-0">
      <div className="leading-relaxed min-w-0">
        {status.alerts.map((a) => (
          <p key={a.kind}>
            <strong>⚠️ Atividade incomum:</strong>{" "}
            {a.kind === "join_burst"
              ? `${a.count} entradas no grupo nos últimos ${a.windowMinutes} min.`
              : `${a.count} DMs entre membros que não são amigos nos últimos ${a.windowMinutes} min.`}
          </p>
        ))}
        {status.actions.map((a) => (
          <p key={a.id}>
            <strong>⏸️ {a.type === "pause_invites" ? "Convites pausados" : "DMs pausadas"}</strong> até{" "}
            {new Date(a.until).toLocaleString("pt-BR")}
            {a.reason ? ` — ${a.reason}` : ""}
          </p>
        ))}
      </div>
      <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
        {!invitesPaused && status.alerts.some((a) => a.kind === "join_burst") && (
          <button type="button" disabled={pauseInvitesMut.isPending} onClick={() => pauseInvitesMut.mutate()} className="px-2 py-1.5 rounded bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold disabled:opacity-50">
            Pausar convites 1h
          </button>
        )}
        {!dmsPaused && status.alerts.some((a) => a.kind === "dm_burst") && (
          <button type="button" disabled={pauseDMsMut.isPending} onClick={() => pauseDMsMut.mutate()} className="px-2 py-1.5 rounded bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold disabled:opacity-50">
            Pausar DMs 1h
          </button>
        )}
        <button type="button" onClick={onOpenSecurity} className="px-2 py-1.5 rounded bg-white/5 hover:bg-white/10 border border-amber-500/30 font-semibold">
          Ver segurança
        </button>
      </div>
    </div>
  );
}

type ServerSettingsTab =
  | "overview"
  | "invites"
  | "roles"
  | "transfer"
  | "reports"
  | "delete"
  | "members"
  | "audit"
  | "bans"
  | "automod"
  | "security"
  | "commands"
  // Pacote 7 (1.0.16): shell completo das Config. do servidor, na ordem
  // da inspeção (seção 11) — Tag, Engajamento, Vantagens de Impulso,
  // Emoji, Figurinhas, Efeitos sonoros, Acesso, Integrações, Habilitar
  // comunidade e Modelo do servidor.
  | "tag"
  | "engagement"
  | "boosts"
  | "emoji"
  | "access"
  | "integrations"
  | "community"
  | "template"
  // Pacote 9 (1.0.16 — P1-1): Onboarding — "Canais e Cargos" (aba
  // para trocar as respostas depois) + configuração das perguntas.
  | "onboarding"
  // Pacote 10 (1.0.16 — P1-12): Análises do Servidor (básicas, sem o
  // limite de 500 membros do Discord e sem localização).
  | "analytics";
export type UpdateStatus = "idle" | "checking" | "available" | "not-available" | "downloading" | "downloaded" | "error";
