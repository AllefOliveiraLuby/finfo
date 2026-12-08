import { createContext, useCallback, useContext, useEffect, useRef, useState, type CSSProperties, type FormEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FIELDS } from "./fields";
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
import type { LiveKitHealth, ScreenShareSession } from "./livekit";
// Ponte do app de desktop (Electron): detecção, fontes de captura de tela
// e áudio nativo. No web, window.finfo não existe e tudo degrada sem
// mudar o comportamento do navegador.
import {
  checkForUpdates,
  downloadUpdate,
  getAppVersion,
  getAutoStart,
  getMinimizeToTray,
  isDesktopApp,
  isScreenSourceId,
  listCaptureSources,
  onUpdateEvent,
  openGoogleAuth,
  quitAndInstall,
  setAutoStart,
  setCaptureSource,
  setMinimizeToTray,
  type CaptureSource,
  type UpdateEvent,
} from "./desktop";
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
import { DEFAULT_AVATARS, defaultAvatarLabel, defaultAvatarUrlForUser, resolveAvatarUrl } from "./avatars";
import { nickCss, parseNickCode, resolveXatColor } from "./nick-style";
// Temas de nome na lista de membros / cartão de perfil (1.0.9) e banner
// animado de perfil (Loja de Banners, em banner-shop.tsx).
import { MemberName, highestNonVipRoleColor, highestRoleOf, memberRoleColorHex, roleColorHex } from "./name-themes";
import { BannerShop, bannerIdFromValue, NameplateFrame, ProfileBanner } from "./banner-shop";

// Sons de entrada/saída da voz que o usuário pode escolher em
// Configurações do sistema → Voz e Vídeo. "none" = sem som.
const VOICE_CUE_SOUNDS: { id: string; label: string; url: string | null }[] = [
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
function loadLiveKit() {
  if (!lkModulePromise) lkModulePromise = import("./livekit");
  return lkModulePromise;
}


type State = ApiResponse<typeof api, "getState">;
type Group = State["groups"][number];
type Member = Group["members"][number];
type Participant = ApiResponse<typeof api, "voiceParticipants">["participants"][number];
type AccountInfo = NonNullable<ApiResponse<typeof api, "getSession">["account"]>;

const SESSION_KEY = "tracfe_session_token";

// Coins pausados: as Coins serão um recurso pago futuramente; por
// enquanto NENHUM gasto com Coins pode acontecer (loja, Grupo Supremo).
// O bloqueio de verdade é no servidor (COINS_PAUSED
// em server/src/actions.ts); aqui os botões ficam desabilitados com
// "Em breve". Para liberar, virar os dois para false juntos.
const COINS_PAUSED = true;
const COINS_PAUSED_LABEL = "Coins em breve";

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

// ---------------------------------------------------------------------------
// Reference data (mirrors the server catalog in server/src/actions.ts)
// ---------------------------------------------------------------------------
const MAGICS = [
  { id: "neon", name: "Magia Nick Neon", price: 450, icon: "🌈", desc: "Deixa seu nome com gradiente animado no chat e na lista de membros.", previewClass: "magic-neon" },
  { id: "gold", name: "Magia Aura Dourada", price: 700, icon: "👑", desc: "Brilho dourado exclusivo no nome e destaque nas salas privadas.", previewClass: "magic-gold" },
  { id: "crimson", name: "Magia Rubi Carmesim", price: 500, icon: "🔥", desc: "Texto e nick com brilho rubi intenso.", previewClass: "magic-crimson" },
  { id: "emerald", name: "Magia Esmeralda", price: 500, icon: "💎", desc: "Aura esmeralda cristalina em todas as mensagens.", previewClass: "magic-emerald" },
  { id: "voicehd", name: "Magia Voz & Tela HD", price: 850, icon: "🎙️", desc: "Prioridade de transmissão de tela e destaque visual na chamada de voz.", previewClass: "magic-neon" },
  { id: "dragon", name: "Magia Peão Dragão", price: 1100, icon: "🐉", desc: "Substitui seu peão padrão por um emblema lendário de dragão.", previewClass: "magic-gold" },
];

const TAG_STYLES: Record<string, string> = {
  emerald: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  sky: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  amber: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  rose: "bg-rose-500/15 text-rose-300 border-rose-500/30",
  purple: "bg-purple-500/15 text-purple-300 border-purple-500/30",
};

const SMILIES: Record<string, string> = {
  "(smile)": "😄",
  "(fire)": "🔥",
  "(gem)": "💎",
  "(crown)": "👑",
  "(magic)": "✨",
  "(trade)": "🤝",
  "(d)": "😁",
  "(yum)": "😋",
  "(angel)": "😇",
  "(six)": "😈",
  "(wink)": "😉",
  "(cool)": "😎",
  "(cry)": "😢",
  "(inlove)": "😍",
  "(sleepy)": "😴",
  "(flower)": "🌸",
};

// ---------------------------------------------------------------------------
// Power codes in chat messages: (power), (smile#r), (hat#...), #allpowers.
// The server authorizes the codes per message (message.usedPowers holds the
// requirement ids the sender was entitled to); anything not authorized stays
// as plain text, exactly like the xat rule "só usa quem tem o power".
// ---------------------------------------------------------------------------
type PowerCatalogItem = { id: string; name: string; icon: string };

const MODIFIER_POWERS: Record<string, string> = {
  r: "red",
  g: "green",
  b: "blue",
  s: "square",
  h: "heart",
  m: "mirror",
  i: "invert",
  f: "fade",
  d: "diamond",
  o: "octogram",
  y: "cycle",
  x: "hexagon",
  c: "clear",
};

// ---------------------------------------------------------------------------
// Combinações de smilies estilo xat (camadas com #):
// o PRIMEIRO código é o rosto/base e cada # seguinte é UMA camada aplicada
// na ordem, igual às combinações da comunidade no xatools:
//   (six#hat)                                  → diabinho Six com o chapéu NA CABEÇA
//   (six#flame#pulsefxback)                    → chama e FX ATRÁS do Six
//   (angel#c#six#flip#left#heartburst#dhat#ff0000) → Six sobre o Angel, fundo
//        heartburst, chapéu dhat na cabeça pintado de vermelho pelo #ff0000
//   (yum#c#dhat#9932cc#da70d6)                 → Yum com dhat colorido na cabeça
//   (smile#flower)                             → fundo (back) atrás do rosto
// Regras das camadas:
//  - CHAPÉU (HEAD_LAYERS): desenhado no TOPO da cabeça do smilie base.
//  - FUNDO (back): qualquer outro smilie/power depois do # vai ATRÁS do rosto.
//  - COR: um hex (#ff0000) ou #r/#g/#b logo depois de uma camada pinta
//    AQUELA camada (o #ff0000 depois do dhat pinta o chapéu, não o rosto).
//    Cor mirando o ROSTO pinta o boneco em si (filtro de matiz sobre o
//    glifo) — nunca vira um fundo colorido atrás do emotion.
//  - EFEITO DE ROSTO: #six troca o rosto pelo diabinho; #flip espelha.
//  - #c, #left e #right são separadores/posições das combinações do xat e
//    não exigem power.
// ---------------------------------------------------------------------------
const HEAD_LAYERS: Record<string, string> = {
  hat: "🎩",
  dhat: "🧢",
  magichat: "🎩",
  crown: "👑",
  bunnyears: "🐰",
  partyhat: "🎉",
  jester: "🃏",
  grad: "🎓",
  pirate: "🏴‍☠️",
  cowboy: "🤠",
};
// "halo" é camada de cabeça desenhada como um anel dourado sobre o smilie.
const BACK_LAYERS: Record<string, string> = {
  flame: "🔥",
  fire: "🔥",
  heartburst: "💖",
  capefx: "✨",
  angel: "🪽",
  wings: "🪽",
  valentine: "💘",
  halloween: "🎃",
  farm: "🌾",
  snow: "❄️",
};
// Animação de cada power/efeito (estilo xat): no xat os powers são ANIMADOS
// — a chama tremula, o coração pulsa, o glitter brilha, a espiral gira, o
// slime quica, a energia crepita. Cada id mapeia para a classe de movimento
// (theme.css, bloco pw-anim-*) usada na camada de fundo, no rosto-power, no
// peão FX e no ícone da loja. Powers sem entrada usam o "respirar" suave.
const POWER_ANIMS: Record<string, string> = {
  flame: "pw-anim-fire", fire: "pw-anim-fire", firefx: "pw-anim-fire", lavafx: "pw-anim-fire",
  heartburst: "pw-anim-heart", heartfx: "pw-anim-heart", valentine: "pw-anim-heart", love: "pw-anim-heart", heart: "pw-anim-heart",
  pulsefx: "pw-anim-pulse", nuclear: "pw-anim-pulse", blastban: "pw-anim-pulse", blastkick: "pw-anim-pulse",
  glitterfx: "pw-anim-twinkle", starfx: "pw-anim-twinkle", magicfx: "pw-anim-twinkle", capefx: "pw-anim-twinkle", fairy: "pw-anim-twinkle",
  spiralfx: "pw-anim-spin-slow", vortexfx: "pw-anim-spin-slow", whirlfx: "pw-anim-spin-slow", clockfx: "pw-anim-spin-slow", portalfx: "pw-anim-spin-slow",
  slimefx: "pw-anim-squish",
  energyfx: "pw-anim-zap", gamefx: "pw-anim-zap", gamefx2: "pw-anim-zap",
  cycle: "pw-anim-hue", namegrad: "pw-anim-hue", namewave: "pw-anim-hue",
  phasefx: "pw-anim-ghost", horror: "pw-anim-ghost", fade: "pw-anim-ghost", invisible: "pw-anim-ghost",
  angel: "pw-anim-floaty", wings: "pw-anim-floaty", snow: "pw-anim-floaty", winter: "pw-anim-floaty",
  flower: "pw-anim-sway", halloween: "pw-anim-bob", ballfx: "pw-anim-bob", circlefx: "pw-anim-spin-slow", illusionfx: "pw-anim-ghost", bitefx: "pw-anim-wiggle",
  burningheart: "pw-anim-heart", ruby: "pw-anim-twinkle", nameflag: "pw-anim-sway", stick: "pw-anim-bob",
  hands: "pw-anim-wiggle", hairm: "pw-anim-sway", hairf: "pw-anim-sway", hair2f: "pw-anim-sway", costumes: "pw-anim-bob",
};
const FACE_ANIMS: Record<string, string> = {
  six: "pw-anim-wiggle", angel: "pw-anim-floaty", inlove: "pw-anim-heart", sleepy: "pw-anim-floaty", cool: "pw-anim-bob",
};

const FREE_FACE_BASES = new Set(["smile", "d", "yum", "angel", "six", "wink", "cool", "cry", "inlove", "sleepy", "stick", "hehe", "look", "beat", "confused", "moon", "star", "l"]);
// Bases livres extras do xat usadas nas combinações reais da comunidade.
Object.assign(SMILIES, { "(stick)": "🕴️", "(hehe)": "😆", "(look)": "👀", "(beat)": "💓", "(confused)": "😕", "(moon)": "🌙", "(star)": "⭐", "(l)": "😀" });

function layerPowerId(seg: string, powerIds: Set<string>): string | null {
  if (powerIds.has(seg)) return seg;
  // (six#flame#pulsefxback): o nome do fundo FX termina em "back" no xat.
  if (seg.endsWith("fxback")) {
    const stripped = seg.slice(0, -4);
    if (powerIds.has(stripped)) return stripped;
  }
  return null;
}

function tokenRequirements(inner: string, powerIds: Set<string>): string[] {
  const parts = inner.split("#");
  const base = (parts[0] ?? "").trim().toLowerCase();
  const reqs = new Set<string>();
  if (base === "hat") {
    reqs.add("hat");
    for (const seg of parts.slice(1)) {
      const s = seg.trim().toLowerCase();
      if (powerIds.has(s)) reqs.add(s);
      else if (s === "e") reqs.add("allpowers");
      else if (s.length === 3 && s.startsWith("e")) reqs.add("everypower");
    }
    return [...reqs];
  }
  if (base === "superfx") reqs.add("superfx");
  else if (base === "powers") reqs.add("powers");
  else if (powerIds.has(base)) reqs.add(base);
  for (const seg of parts.slice(1)) {
    const s = seg.trim().toLowerCase();
    const mod = MODIFIER_POWERS[s];
    if (mod) reqs.add(mod);
    else if (/^-+$/.test(s) || /^\++$/.test(s)) reqs.add("light");
    else if (s === "allpowers" || s === "w1") reqs.add("allpowers");
    else {
      const pid = layerPowerId(s, powerIds);
      if (pid) reqs.add(pid); // camada de chapéu/fundo/FX: (six#hat), (smile#flower)
    }
  }
  return [...reqs];
}

const LAYER_COLORS: Record<string, string> = { r: "#ef4444", g: "#22c55e", b: "#3b82f6" };

// Pinta o glifo do rosto com a cor pedida (fonte de cor do xat): o filtro
// CSS tingue o próprio boneco — sepia fixa a base amarelada do emoji,
// saturate intensifica e hue-rotate gira até a matiz alvo, com o brilho
// ajustado pela luminosidade da cor. A cor NUNCA vira fundo atrás do rosto.
function faceTintFilter(hex: string): string {
  let h = hex.replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const num = parseInt(h, 16);
  const r = ((num >> 16) & 255) / 255;
  const g = ((num >> 8) & 255) / 255;
  const b = (num & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const light = (max + min) / 2;
  let hue = 0;
  if (max !== min) {
    const d = max - min;
    if (max === r) hue = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) hue = ((b - r) / d + 2) * 60;
    else hue = ((r - g) / d + 4) * 60;
  }
  // sepia(1) deixa o glifo numa matiz base de ~45° (o amarelo dos smilies);
  // giramos só a diferença até a matiz pedida.
  const rotate = Math.round(hue - 45);
  const bright = (0.72 + light * 0.65).toFixed(2);
  return `sepia(1) saturate(4) hue-rotate(${rotate}deg) brightness(${bright})`;
}

function renderPowerToken(inner: string, used: Set<string>, powers: PowerCatalogItem[], key: number, rawOverride?: string): ReactNode {
  const raw = rawOverride ?? `(${inner})`;
  const parts = inner.split("#").map((s) => s.trim().toLowerCase());
  const base = parts[0] ?? "";
  const segs = parts.slice(1);
  const powerIds = new Set(powers.map((p) => p.id));
  const reqs = tokenRequirements(inner, powerIds);
  if (!reqs.every((r) => used.has(r))) return <span key={key}>{raw}</span>;

  if (base === "hat") {
    // Peão com chapéu: (hat#h#slimefx), (hat#e), (hat#Ekr)…
    const pawnSeg = segs.find((s) => powerIds.has(s));
    const pawnPower = pawnSeg ? powers.find((p) => p.id === pawnSeg) : undefined;
    const isEgg = segs.includes("e");
    const everySeg = segs.find((s) => s.length === 3 && s.startsWith("e"));
  return (
      <span key={key} className="relative inline-flex items-center justify-center align-middle mx-0.5 w-9 h-9" title={raw}>
        <span className={`text-2xl leading-none ${pawnSeg ? (POWER_ANIMS[pawnSeg] ?? "pw-anim-bob") : "pw-anim-bob"}`}>{pawnPower ? pawnPower.icon : isEgg ? "🥚" : "👤"}</span>
        <span className={`absolute left-1/2 -translate-x-1/2 -top-1 text-[13px] leading-none -rotate-6 ${everySeg ? "pw-anim-twinkle" : "pw-anim-sway"}`}>{everySeg ? "💎" : "🎩"}</span>
      </span>
    );
  }
  if (base === "powers") {
    return (
      <span key={key} className="inline-flex items-center justify-center align-middle mx-0.5 w-9 h-9 text-2xl leading-none" title={raw}>
        <span className="pw-anim-twinkle">⭐</span>
      </span>
    );
  }

  // Rosto base: smilie livre, power ou — se a base é um chapéu solto como
  // (dhat)/(halo) — um rosto com aquele chapéu já na cabeça.
  let face: string | null = SMILIES[`(${base})`] ?? null;
  let label = raw;
  if (!face) {
    const pw = powers.find((p) => p.id === base);
    if (pw) {
      face = pw.icon;
      label = `${pw.name} ${raw}`;
    }
  }
  let hatSeg: string | null = null;
  if (!face && (HEAD_LAYERS[base] || base === "halo")) {
    face = "😄";
    hatSeg = base;
  }
  if (!face) return <span key={key}>{raw}</span>;

  let back: { emoji: string; color: string | null; anim: string } | null = null;
  let hat: { seg: string; color: string | null } | null = hatSeg ? { seg: hatSeg, color: null } : null;
  let top: { emoji: string; anim: string } | null = null;
  let numText: string | null = null;
  let numPending = false;
  let cycleFace = false;
  let faceColor: string | null = null;
  let faceBase = base;
  let transform = "";
  let filter = "";
  let badge: { emoji: string; anim: string } | null = null;
  let square = false;
  let spinFace = false;
  let spinBack = false;
  let lastLayer: "face" | "back" | "hat" = "face";
  const paint = (color: string) => {
    if (lastLayer === "hat" && hat) hat.color = color;
    else if (lastLayer === "back" && back) back.color = color;
    else faceColor = color;
  };
  for (const m of segs) {
    if (!m || m === "c" || m === "left" || m === "right") continue; // separadores do xat
    if (m === base) continue; // nome repetido = cor da MÃO na camada de topo: (hehe#r#hehe#b)
    if (m === "flip") { transform += " scaleX(-1)"; continue; }
    if (/^[0-9a-f]{6}$/.test(m) || /^[0-9a-f]{3}$/.test(m)) { paint(`#${m}`); continue; }
    if (HEAD_LAYERS[m] || m === "halo") { hat = { seg: m, color: null }; lastLayer = "hat"; continue; }
    if (m === "six" && base !== "six") { face = "😈"; faceBase = "six"; lastLayer = "face"; continue; }
    if (m === "r" || m === "g" || m === "b") {
      // #r/#g/#b pintam a camada atual — no rosto, pintam o boneco em si.
      paint(LAYER_COLORS[m] ?? "#ffffff");
      continue;
    }
    if (m === "s") { square = true; continue; }
    if (m === "h") { if (!back) back = { emoji: "❤️", color: null, anim: "pw-anim-heart" }; continue; }
    if (m === "m") { transform += " scaleX(-1)"; continue; }
    if (m === "i") { transform += " rotate(180deg)"; continue; }
    if (m === "f") { filter = "opacity(0.55)"; continue; }
    if (m === "d") { badge = { emoji: "💠", anim: "pw-anim-twinkle" }; continue; }
    if (m === "o") { badge = { emoji: "✳️", anim: "pw-anim-spin-slow" }; continue; }
    if (/^-+$/.test(m)) { filter = "brightness(1.6)"; continue; }
    if (/^\++$/.test(m)) { filter = "brightness(0.5)"; continue; }
    if (m === "allpowers") { badge = { emoji: "🚀", anim: "pw-anim-rocket" }; continue; }
    if (m === "w1") { badge = { emoji: "💍", anim: "pw-anim-ring" }; continue; }
    if (m === "spin") { spinFace = true; continue; }
    if (m === "topspin") { spinBack = true; continue; }
    if (m === "y") { cycleFace = true; continue; } // Cycle: o rosto gira as cores do arco-íris
    if (m === "x") { badge = { emoji: "⬡", anim: "pw-anim-pulse" }; continue; } // Hexagon
    if (m === "num") { numPending = true; continue; }
    if (numPending && /^num[mis]$/.test(m)) { continue; }
    if (numPending) { numText = m.slice(0, 3).toUpperCase(); numPending = false; continue; }
    // Camada de TOPO (por cima do rosto): anjo, mãos, cabelos, fantasias —
    // no xat essas camadas vão SOBRE o smilie, não atrás dele.
    if (m === "angel") { top = { emoji: "🪽", anim: "pw-anim-floaty" }; continue; }
    if (m === "both" || m === "left" || m === "right" || m === "wrist" || m === "thumbsup" || m === "rockon" || m === "loser") { top = { emoji: m === "thumbsup" ? "👍" : m === "loser" ? "🤟" : "🙌", anim: "pw-anim-wiggle" }; continue; }
    if (m === "hairm" || m === "hairf" || m === "hair2f" || m.startsWith("hair2f") || m.startsWith("hairf") || m === "emo") { top = { emoji: "💇", anim: "pw-anim-sway" }; continue; }
    if (m === "jester") { hat = { seg: "jester", color: null }; lastLayer = "hat"; continue; }
    // Fundo (back): FX, power ou smilie atrás do rosto.
    const pid = layerPowerId(m, powerIds);
    const backPower = pid ? powers.find((p) => p.id === pid) : undefined;
    const backEmoji = backPower ? backPower.icon : (BACK_LAYERS[m] ?? SMILIES[`(${m})`] ?? null);
    if (backEmoji) {
      back = { emoji: backEmoji, color: null, anim: POWER_ANIMS[pid ?? m] ?? "pw-anim-bob" };
      lastLayer = "back";
    }
  }
  const hatEmoji = hat ? (HEAD_LAYERS[hat.seg] ?? "🎩") : null;
  // A cor do rosto entra como filtro SOBRE o glifo (o boneco fica pintado),
  // combinada com os efeitos de rosto (#f, #---, #+++). Sem fundo colorido.
  const faceFilter = [faceColor ? faceTintFilter(faceColor) : "", filter].filter(Boolean).join(" ");
  // Animação do rosto: cada rosto/power tem seu movimento (Six balança, Angel
  // flutua, coração pulsa…). Se o rosto já gira (Spin) ou está espelhado/
  // invertido por transform, a animação de transform não entra para não
  // brigar com o efeito pedido.
  const faceAnim = cycleFace ? "pw-anim-hue" : spinFace || transform.trim() ? "" : (FACE_ANIMS[faceBase] ?? POWER_ANIMS[faceBase] ?? "pw-anim-breathe");
  return (
    <span
      key={key}
      className={`relative inline-flex items-center justify-center align-middle mx-0.5 mt-1 w-9 h-9 ${square ? "rounded-md" : "rounded-full"}`}
      title={label}
    >
      {back && (
        <span
          className={`absolute inset-0 flex items-center justify-center text-[32px] leading-none opacity-75 ${spinBack ? "animate-spin" : back.anim}`}
          style={{ ...(back.color ? { filter: `drop-shadow(0 0 4px ${back.color}) saturate(1.6)` } : {}), ...(spinBack ? { animationDuration: "3.5s" } : {}) }}
          aria-hidden="true"
        >
          {back.emoji}
        </span>
      )}
      <span className={`relative text-[22px] leading-none ${spinFace ? "animate-spin" : faceAnim}`} style={{ transform: transform.trim() || undefined, filter: faceFilter || undefined, ...(spinFace ? { animationDuration: "2.5s" } : {}) }}>
        {face}
      </span>
      {top && (
        <span className={`absolute -top-[7px] -right-[7px] text-[13px] leading-none pointer-events-none ${top.anim}`} aria-hidden="true">
          {top.emoji}
        </span>
      )}
      {numText && (
        <span className="absolute inset-0 flex items-center justify-center text-[9px] font-black text-zinc-900 pointer-events-none" style={{ textShadow: "0 0 3px #fff, 0 0 3px #fff" }} aria-hidden="true">
          {numText}
        </span>
      )}
      {hat &&
        (hat.seg === "halo" ? (
          <span
            className="pw-anim-halo absolute left-1/2 -translate-x-1/2 -top-[5px] w-5 h-[7px] rounded-full border-[3px] border-yellow-300 pointer-events-none"
            style={{ boxShadow: "0 0 6px rgba(253,224,71,.8)", borderColor: hat.color ?? undefined }}
            aria-hidden="true"
          />
        ) : (
          <span
            className="pw-anim-sway absolute left-1/2 -translate-x-1/2 -top-[7px] text-[15px] leading-none -rotate-6 pointer-events-none"
            style={hat.color ? { filter: `drop-shadow(0 0 3px ${hat.color}) saturate(1.8)` } : undefined}
            aria-hidden="true"
          >
            {hatEmoji}
            {hat.seg === "magichat" && <span className="pw-anim-twinkle absolute -right-2 -top-1 text-[8px]">✨</span>}
          </span>
        ))}
      {badge && <span className={`absolute -bottom-1 -right-1.5 text-[10px] leading-none ${badge.anim}`}>{badge.emoji}</span>}
    </span>
  );
}

// Exemplos REAIS de combinações da comunidade do xat (xatools), adaptados
// só onde o FinFo não tem o power do fundo original.
const SMILEY_COMBOS: { code: string; desc: string }[] = [
  { code: "(six#hat)", desc: "O seu exemplo: o diabinho Six com o chapéu do Hat NA CABEÇA dele." },
  { code: "(smile#hat)", desc: "Qualquer rosto pode vestir o chapéu: a camada #hat vai sempre no topo da cabeça." },
  { code: "(six#flame#pulsefxback)", desc: "Exemplo real do xatools: chama e efeito FX como FUNDO, atrás do Six." },
  { code: "(angel#c#six#flip#left#heartburst#dhat#ff0000)", desc: "Exemplo real do xatools: Angel vira Six, fundo heartburst e dhat VERMELHO (#ff0000 pinta o chapéu)." },
  { code: "(yum#c#dhat#9932cc)", desc: "Exemplo real do xatools: Yum com o dhat na cabeça, pintado pela cor seguinte." },
  { code: "(smile#flower)", desc: "O clássico fundo (back): a flor fica ATRÁS do rosto, não na frente." },
  { code: "(d#six)", desc: "Efeito de rosto: o #six transforma o rosto no diabinho." },
  { code: "(yum#halo#ffffff)", desc: "Halo branco sobre a cabeça: a camada de cabeça aceita a cor logo depois dela." },
  { code: "(six#ff0000)", desc: "Fonte de cor no rosto: a cor logo depois da base PINTA o boneco (o Six fica vermelho) — não é um fundo atrás dele." },
  { code: "(smile#00c853)", desc: "O mesmo vale para qualquer rosto e qualquer cor: (smile#00c853) deixa o smilie verde, sem fundo colorido." },
  { code: "(smile#glitterfx#hat)", desc: "Powers ANIMADOS: o fundo glitterfx cintila sem parar atrás do rosto e o chapéu balança na cabeça." },
  { code: "(six#firefx)", desc: "Fundo de fogo ANIMADO: a chama do Firefx tremula atrás do Six, igual ao xat." },
  { code: "(d#burningheart)", desc: "Exemplo do guia oficial de testes do xat: a chama do Burningheart vai ATRÁS do smilie (camada behind)." },
  { code: "(hehe#r#hehe#b)", desc: "Regra das MÃOS do guia oficial: repetir o nome do smilie pinta a MÃO de outra cor — rosto vermelho, mão azul." },
  { code: "(smile#angel)", desc: "Camada de TOPO (guia oficial de testes): anjo, mãos, cabelos e fantasias vão POR CIMA do rosto — como os óculos gmshades do exemplo (smile#gmshades) no xat." },
  { code: "(stick#magicfx#ffffff)", desc: "Combinação cruzada real: Stick (base) + Magicfx brilhando atrás — quase todo power combina com outro power diferente." },
  { code: "(stick#num#numM#ffffff)", desc: "Num escreve DENTRO do smilie: #numM põe o texto no meio do Stick." },
  { code: "(butterfly#angel)", desc: "Fairy × Angel: a camada de anjo vai por cima. (butterfly é do power Fairy; aqui a prévia usa o Angel sobre o rosto.)" },
  { code: "(smile#y)", desc: "Cycle (#y): o rosto gira as cores do arco-íris sem parar, animado." },
  { code: "(six#c#f#halo)", desc: "Inspirado no combo clássico do Six (xatools): Clear + Fade + halo na cabeça — várias camadas de powers diferentes no mesmo smilie." },
];

// Prévia de uma combinação mostrando o efeito completo (como fica para quem
// tem todos os powers da combinação) — usada na paleta e no Laboratório.
function SmileyPreview({ code, powers }: { code: string; powers: PowerCatalogItem[] }) {
  const inner = code.replace(/^\(|\)$/g, "");
  const powerIds = new Set(powers.map((p) => p.id));
  const used = new Set(tokenRequirements(inner, powerIds));
  return <>{renderPowerToken(inner, used, powers, 0)}</>;
}

function bareComboInner(word: string, powerIds: Set<string>): string | null {
  const m = /^([a-zA-Z][a-zA-Z0-9]*)#([a-zA-Z0-9#+.-]+)$/.exec(word);
  if (!m) return null;
  const base = (m[1] ?? "").toLowerCase();
  if (!FREE_FACE_BASES.has(base) && !powerIds.has(base)) return null;
  return word.toLowerCase();
}

function PowerText({ text, usedPowers, powers, memberNames, selfBaseName }: { text: string; usedPowers: string[]; powers: PowerCatalogItem[]; memberNames?: string[]; selfBaseName?: string }) {
  const used = new Set(usedPowers);
  const powerIds = new Set(powers.map((p) => p.id));
  const chunks = text.split(/(\([^()]*\))/g);
  return (
    <>
      {chunks.map((chunk, i) => {
        const m = /^\(([^()]*)\)$/.exec(chunk);
        if (m && (m[1] ?? "").trim()) return renderPowerToken(m[1] ?? "", used, powers, i);
        if (!chunk) return null;
        // Combinação solta, sem parênteses — como o usuário escreve: Six#hat
        const words = chunk.split(/(\s+)/g);
        if (!words.some((w) => bareComboInner(w.replace(/[.,!?;:]+$/, ""), powerIds))) {
          return (
            <span key={i}>
              {renderPlainChat(chunk, memberNames, selfBaseName)}
            </span>
          );
        }
        return (
          <span key={i}>
            {words.map((w, j) => {
              const trail = /[.,!?;:]+$/.exec(w)?.[0] ?? "";
              const core = trail ? w.slice(0, -trail.length) : w;
              const inner = bareComboInner(core, powerIds);
              if (!inner) return <span key={j}>{renderPlainChat(w, memberNames, selfBaseName)}</span>;
              return (
                <span key={j}>
                  {renderPowerToken(inner, used, powers, j, core)}
                  {trail}
                </span>
              );
            })}
          </span>
        );
      })}
    </>
  );
}

const HAT_EMOJI: Record<string, string> = {
  e: "🥚", C: "👑", S: "🕶️", P: "🏴‍☠️", W: "👒", H: "🌾", O: "🤠", G: "🎓", F: "🍬", J: "🃏",
  c: "👑", r: "🎩", t: "🎩", w: "🎩", x: "🎩", a: "🧢", b: "🧢", f: "🎩", g: "🎩", p: "🎩", u: "🎩", h: "🎩",
};
const EVERY_GEM_COLORS: Record<string, string> = { h: "#22c55e", k: "#ec4899", b: "#3b82f6", p: "#a855f7", g: "#f59e0b", r: "#ef4444", v: "#38bdf8" };

const PAWN_FX_STYLES: Record<string, { bg: string; border: string; shadow: string; badge: string; label: string; aura: string; badgeAnim: string }> = {
  purple: { bg: "bg-purple-500/35", border: "#a855f7", shadow: "0 0 12px rgba(168,85,247,.55)", badge: "🟣", label: "Purple", aura: "rgba(168,85,247,.55)", badgeAnim: "pw-anim-pulse" },
  pink: { bg: "bg-pink-500/30", border: "#ec4899", shadow: "0 0 12px rgba(236,72,153,.5)", badge: "🌸", label: "Pink", aura: "rgba(236,72,153,.5)", badgeAnim: "pw-anim-heart" },
  blueman: { bg: "bg-blue-600/35", border: "#2563eb", shadow: "0 0 12px rgba(37,99,235,.55)", badge: "🔵", label: "Blueman", aura: "rgba(37,99,235,.55)", badgeAnim: "pw-anim-bob" },
  gold: { bg: "bg-amber-400/30", border: "#f59e0b", shadow: "0 0 14px rgba(245,158,11,.6)", badge: "🥇", label: "Gold", aura: "rgba(245,158,11,.6)", badgeAnim: "pw-anim-twinkle" },
  allpowers: { bg: "bg-orange-500/25", border: "#fb923c", shadow: "0 0 14px rgba(251,146,60,.55)", badge: "🚀", label: "AllPowers", aura: "rgba(251,146,60,.55)", badgeAnim: "pw-anim-rocket" },
  everypower: { bg: "bg-emerald-500/25", border: "#10b981", shadow: "0 0 14px rgba(16,185,129,.6)", badge: "💚", label: "EveryPower", aura: "rgba(16,185,129,.6)", badgeAnim: "pw-anim-heart" },
};

// Power Zoom (xat): quem tem o power amplia o avatar/peão de qualquer
// usuário ao passar o mouse (ou tocar) sobre ele. O App publica no contexto
// se o Zoom está ativo para o usuário atual (power próprio ou Grupo Supremo);
// o PawnBadge mostra a versão ampliada num cartão flutuante.
const ZoomContext = createContext(false);

// Ícone de microfone em SVG (1.0.7): o emoji 🎙️ solto numa linha flex
// renderiza deslocado para cima no Windows/Electron — a métrica do glifo
// de emoji deixa ele encostando no topo do nome, como no print da lista
// de membros. O SVG tem tamanho fixo e alinha de verdade com o texto.
// O mesmo vale para o mudo (🔇) na lista de participantes da voz e na
// barra de voz: os dois viram SVG aqui.
function MicIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
      <line x1="12" y1="19" x2="12" y2="23" />
      <line x1="8" y1="23" x2="16" y2="23" />
    </svg>
  );
}

function MicOffIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <line x1="1" y1="1" x2="23" y2="23" />
      <path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6" />
      <path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2a7 7 0 0 1-.11 1.23" />
      <line x1="12" y1="19" x2="12" y2="23" />
      <line x1="8" y1="23" x2="16" y2="23" />
    </svg>
  );
}

function PawnBadge({ pawn, nickCode, pawnFx, avatarUrl, userId, big, round }: { pawn: string; nickCode?: string | null; pawnFx?: string | null; avatarUrl?: string | null; userId?: string | null; big?: boolean; round?: boolean }) {
  const zoom = useContext(ZoomContext);
  const st = parseNickCode(nickCode);
  const size = big ? "w-14 h-14 text-3xl" : "w-8 h-8 text-base";
  // "default:<id>" vira o SVG empacotado; data URL e link passam direto.
  // Sem foto e com o peão genérico 👤, mostra o avatar padrão
  // determinístico do usuário (1.0.15); peões de powers e o 👑 do
  // fundador nunca são substituídos.
  const src = resolveAvatarUrl(avatarUrl) ?? ((!pawn || pawn === "👤") && userId ? defaultAvatarUrlForUser(userId) : null);
  // Redondo (1.0.15): a lista de membros usa avatar redondo, igual ao
  // Discord; o resto do app mantém o quadrado arredondado.
  const rounding = round ? "rounded-full" : "rounded-xl";
  const imgRounding = round ? "rounded-full" : "rounded-[10px]";
  const hatEmoji = st.hatBase ? (HAT_EMOJI[st.hatBase] ?? "🎩") : null;
  const gemColor = st.everyPrefix ? (EVERY_GEM_COLORS[st.everyPrefix.charAt(1).toLowerCase()] ?? "#22c55e") : null;
  const fx = pawnFx ? PAWN_FX_STYLES[pawnFx] : undefined;
  const zoomable = zoom && !big;
  return (
    <span
      className={`relative inline-flex items-center justify-center ${size} ${rounding} ${fx ? `${fx.bg} pawn-aura-anim` : "bg-[var(--surface-2)]"} border shrink-0 overflow-visible ${zoomable ? "group cursor-zoom-in" : ""}`}
      style={{ borderColor: fx ? fx.border : gemColor ?? undefined, boxShadow: fx ? fx.shadow : gemColor ? `0 0 10px ${gemColor}66` : undefined, ...(fx ? ({ "--pawn-aura": fx.aura } as CSSProperties) : {}) }}
      title={fx ? `Peão ${fx.label}` : zoomable ? "Zoom: avatar ampliado ao passar o mouse" : undefined}
      tabIndex={zoomable ? 0 : undefined}
    >
      {src ? (
        <img src={src} alt="" className={`w-full h-full object-cover ${imgRounding}`} />
      ) : (
        <span className={`leading-none ${fx || hatEmoji || gemColor ? "pw-anim-bob" : ""}`}>{pawn}</span>
      )}
      {st.hatPawn && <span className={`pw-anim-twinkle absolute inset-0 flex items-center justify-center ${big ? "text-4xl" : "text-xl"} opacity-45 leading-none pointer-events-none`} aria-hidden="true">✨</span>}
      {hatEmoji && <span className={`pw-anim-sway absolute -top-1.5 -right-1.5 ${big ? "text-lg" : "text-[11px]"} leading-none`} style={st.hatColor ? { filter: `drop-shadow(0 0 3px ${st.hatColor})` } : undefined} aria-hidden="true">{hatEmoji}</span>}
      {gemColor && <span className={`pw-anim-twinkle absolute -bottom-1 -left-1 ${big ? "text-sm" : "text-[9px]"} leading-none`} aria-hidden="true">💎</span>}
      {fx && <span className={`absolute -bottom-1.5 -right-1.5 ${big ? "text-base" : "text-[10px]"} leading-none ${fx.badgeAnim}`} aria-hidden="true">{fx.badge}</span>}
      {zoomable && (
        <span
          className="absolute left-1/2 -translate-x-1/2 bottom-full mb-2 z-50 w-28 h-28 rounded-2xl bg-[var(--surface-3)] border border-[var(--border-strong)] shadow-2xl flex items-center justify-center overflow-hidden opacity-0 scale-90 pointer-events-none transition duration-150 group-hover:opacity-100 group-hover:scale-100 group-focus:opacity-100 group-focus:scale-100"
          aria-hidden="true"
        >
          {src ? (
            <img src={src} alt="" className="w-full h-full object-cover" />
          ) : (
            <span className="pw-anim-bob text-6xl leading-none">{pawn}</span>
          )}
          {hatEmoji && <span className="pw-anim-sway absolute top-1 right-1 text-2xl leading-none">{hatEmoji}</span>}
          <span className="absolute bottom-1 right-1.5 text-[10px] leading-none">🔍</span>
        </span>
      )}
    </span>
  );
}

// Avatar de voz (1.0.15): foto do membro/próprio, senão avatar padrão
// por id quando o peão é o fallback genérico 👤, senão null (o chamador
// mantém o emoji do peão — ex.: 👑 do fundador, peões de powers).
function voiceAvatarSrc(avatarUrl: string | null | undefined, userId: string | null | undefined, pawn: string | null | undefined): string | null {
  const direct = resolveAvatarUrl(avatarUrl);
  if (direct) return direct;
  if ((!pawn || pawn === "👤") && userId) return defaultAvatarUrlForUser(userId);
  return null;
}

function readFileAsDataURL(file: File | Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(typeof r.result === "string" ? r.result : "");
    r.onerror = () => reject(new Error("read"));
    r.readAsDataURL(file);
  });
}

// Foto parada: reduz para no máximo 512px (JPEG 0,85; PNG mantém a
// transparência) para o avatar não pesar no banco. GIF NÃO passa por
// aqui — é lido direto para continuar animado. Se algo falhar, volta a
// data URL original.
async function downscalePhoto(file: File): Promise<string> {
  const src = await readFileAsDataURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error("img"));
      im.src = src;
    });
    const max = 512;
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    if (scale >= 1) return src;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return src;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const outType = file.type === "image/png" ? "image/png" : "image/jpeg";
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, outType, 0.85));
    if (!blob) return src;
    return await readFileAsDataURL(blob);
  } catch {
    return src;
  }
}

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
    if (file.size > 350 * 1024) {
      setError("Imagem muito grande: use uma foto ou GIF de até 350 KB.");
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
            Aparece no lugar do peão no chat, na lista de membros e no seu perfil. Foto ou GIF animado — os dois são gratuitos.
          </p>
          {chosenDefault && <p className="text-[11px] text-[#BFE97A] mt-0.5">Avatar padrão escolhido: {chosenDefault}.</p>}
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
          value={draft.startsWith("data:") || draft.startsWith("default:") ? "" : draft}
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

function StyledName({ name, nickCode, fallbackClass, className }: { name: string; nickCode?: string | null; fallbackClass?: string; className?: string }) {
  const st = parseNickCode(nickCode);
  const hasFx = !!(st.glow || st.textColor || st.grad || st.flag || st.jewel);
  if (!hasFx) return <span className={`${fallbackClass ?? ""} ${className ?? ""}`}>{name}</span>;
  const { style, className: waveCls } = nickCss(st);
  return (
    <span className={`${waveCls} ${className ?? ""}`} style={style}>
      {name}
    </span>
  );
}

// Status estilo xat: o texto salvo pode carregar a sintaxe
// "TEXTO#GLOW#COR" (Statusglow + Statuscolor) e "#fx:efeito" (Statusfx).
// parseStatus separa as partes; StyledStatus renderiza com brilho, cor e
// a animação do efeito escolhido.
function parseStatus(raw: string | null | undefined): { text: string; glow: string | null; color: string | null; fx: string } {
  if (!raw) return { text: "", glow: null, color: null, fx: "" };
  let fx = "";
  const fxMatch = /#fx:([a-z-]+)/i.exec(raw);
  if (fxMatch) fx = (fxMatch[1] ?? "").toLowerCase();
  const clean = raw.replace(/#fx:[a-z-]+/i, "");
  const parts = clean.split("#");
  const text = (parts[0] ?? "").trim();
  const glow = parts[1] ? resolveXatColor(parts[1]) : null;
  const color = parts[2] ? resolveXatColor(parts[2]) : null;
  return { text, glow, color, fx };
}

const STATUS_FX_CLASSES: Record<string, string> = {
  "scroll-left": "sfx-scroll-left",
  bounce: "sfx-bounce",
  shake: "sfx-shake",
  "fade-out": "sfx-fade-out",
  wave: "sfx-wave",
  typing: "sfx-typing",
};

function StyledStatus({ raw, className }: { raw: string | null | undefined; className?: string }) {
  const st = parseStatus(raw);
  if (!st.text) return null;
  const style: CSSProperties = {};
  if (st.color) style.color = st.color;
  if (st.glow) style.textShadow = `0 0 6px ${st.glow}, 0 0 14px ${st.glow}`;
  return (
    <span className={`${STATUS_FX_CLASSES[st.fx] ?? ""} ${className ?? ""}`} style={style}>
      {st.text}
    </span>
  );
}

const NAME_CLASSES: Record<string, string> = {
  nameglow: "magic-neon",
  namecolor: "magic-gold",
  namegrad: "magic-neon",
  namewave: "magic-neon",
  statusglow: "magic-gold",
  red: "magic-crimson",
  green: "magic-emerald",
  heart: "magic-crimson",
  goldpawn: "magic-gold",
  blastban: "magic-crimson",
  blastpro: "magic-gold",
};

function magicNameClass(magicId: string | null, isSupreme: boolean, lifetimeActive: boolean): string {
  if (!magicId) return isSupreme ? "magic-gold" : "";
  if (!lifetimeActive && !isSupreme) return "";
  return NAME_CLASSES[magicId] ?? MAGICS.find((m) => m.id === magicId)?.previewClass ?? "";
}

function canAccessRoom(group: Group, room: Group["rooms"][number]): boolean {
  if (!room.restricted || room.allowedTagIds.length === 0) return true;
  const self = group.members.find((m) => m.isSelf) ?? group.members[0];
  if (!self) return false;
  return room.allowedTagIds.some((t) => self.tagIds.includes(t));
}

// Hora da mensagem no horário do computador de quem está vendo (Task 4):
// o servidor manda createdAt em ISO (UTC); o cliente formata no fuso
// local. O `time` do servidor só vale como fallback se createdAt faltar.
function formatMessageTime(createdAt: string | undefined | null, fallback: string): string {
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
function baseMemberName(name: string): string {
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
            <a key={i} href={part} target="_blank" rel="noreferrer" className="text-[#A8D94A] underline break-all">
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
            <span key={k++} className={isSelf ? "bg-[var(--accent)]/30 text-[#BFE97A] rounded px-0.5 font-semibold" : "bg-white/10 text-zinc-100 rounded px-0.5 font-semibold"}>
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

// Pré-visualizar link: busca título/imagem no servidor (com cache por URL);
// quando não dá para ler a página, o cartão mostra só domínio + URL.
const linkPreviewCache = new Map<string, { domain: string; title: string | null; image: string | null } | null>();
function LinkPreviewCard({ url }: { url: string | null }) {
  const [preview, setPreview] = useState<{ domain: string; title: string | null; image: string | null } | null>(() => linkPreviewCache.get(url ?? "") ?? null);
  useEffect(() => {
    if (!url) return;
    if (linkPreviewCache.has(url)) {
      setPreview(linkPreviewCache.get(url) ?? null);
      return;
    }
    let alive = true;
    void api
      .linkPreview({ url })
      .then((res) => {
        linkPreviewCache.set(url, res);
        if (alive) setPreview(res);
      })
      .catch(() => {
        linkPreviewCache.set(url, null);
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
// ---------------------------------------------------------------------------
// Screen share quality ladder: adaptive, lightweight, low-latency.
// Capture starts light (720p30) and steps up/down from real connection stats
// (RTT, packet loss, available bandwidth, encoder quality limitation).
// ---------------------------------------------------------------------------
const SHARE_TIERS = [
  { label: "1080p30", width: 1920, height: 1080, fps: 30, bitrate: 2_500_000 },
  { label: "720p30", width: 1280, height: 720, fps: 30, bitrate: 1_200_000 },
  { label: "720p15", width: 1280, height: 720, fps: 15, bitrate: 700_000 },
  { label: "480p15", width: 854, height: 480, fps: 15, bitrate: 400_000 },
  { label: "360p10", width: 640, height: 360, fps: 10, bitrate: 220_000 },
] as const;
const SHARE_START_TIER = 1; // 720p30: leve por padrão

type PeerConn = {
  pc: RTCPeerConnection;
  audioEl: HTMLAudioElement;
  makingOffer: boolean;
  polite: boolean;
  videoSender: RTCRtpSender | null;
  // Áudio do sistema da tela (quando quem transmite inclui): enviado
  // junto com o vídeo e tocado no <video> da tela, não no áudio da voz.
  screenAudioSender: RTCRtpSender | null;
  // Stream só da tela (vídeo + áudio do sistema): o <video> remoto toca
  // o áudio daqui; o áudio do microfone fica no remoteStream (voz).
  screenStream: MediaStream;
  analyser: AnalyserNode | null;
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

type VoiceApi = {
  peerId: string;
  voiceRoomId: string | null;
  participants: Participant[];
  muted: boolean;
  deafened: boolean;
  sharing: boolean;
  speaking: Set<string>;
  // Estado da conexão P2P por peerId (1.0.14): "connected"/"failed"/…,
  // estado ICE e se o áudio vem via relay (TURN) ou direto.
  peerConnStates: Record<string, PeerConnState>;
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
  // e as ações de confirmar/cancelar a escolha do usuário.
  capturePicker: CapturePickerState | null;
  confirmCaptureSource: (id: string, audio: boolean) => void;
  cancelCapturePicker: () => void;
  // Troca a tela/janela transmitida no meio da transmissão, sem sair da
  // voz (só no desktop; no web o botão nem aparece).
  switchShareSource: () => Promise<void>;
  joining: boolean;
  clearMicError: () => void;
  join: (roomId: string) => Promise<void>;
  leave: () => Promise<void>;
  // Assistir à tela sem entrar na voz (modo espectador, estilo Discord):
  // entra só no stream da tela — LiveKit subscribe-only ou P2P só-vídeo.
  spectating: boolean;
  spectateRoomId: string | null;
  watchScreen: (roomId: string) => Promise<void>;
  stopWatching: () => void;
  toggleMute: () => void;
  toggleDeafen: () => void;
  noiseReduction: boolean;
  toggleNoiseReduction: () => void;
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
// reiniciar a seleção local.
type CapturePickerState = {
  mode: "start" | "switch";
  sources: CaptureSource[];
  nonce: number;
};

// Resultado da escolha de fonte no desktop:
// - "direct": não é desktop, ou o seletor falhou — chama getDisplayMedia
//   direto (no desktop o handler do main resolve com a primeira tela).
// - "choice": fonte escolhida e já gravada no main.
// - "cancelled": o usuário fechou o modal — não chama getDisplayMedia.
type CapturePick =
  | { kind: "direct" }
  | { kind: "choice"; id: string; audio: boolean }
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
  selfPawn: string,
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
  const joinRef = useRef<((roomId: string) => Promise<void>) | null>(null);
  const leaveRef = useRef<(() => Promise<void>) | null>(null);
  const onCallEndRef = useRef(onCallEnd);
  useEffect(() => {
    onCallEndRef.current = onCallEnd;
  }, [onCallEnd]);
  const [voiceRoomId, setVoiceRoomId] = useState<string | null>(null);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [muted, setMuted] = useState(false);
  const [deafened, setDeafened] = useState(false);
  // Redução de ruído do microfone (noiseSuppression do navegador): ligada
  // por padrão e lembrada entre sessões. Desligar ajuda quando a voz fica
  // cortada ou robótica em microfones fracos.
  const [noiseReduction, setNoiseReduction] = useState(() => {
    try {
      return localStorage.getItem("tracfe_noise_reduction") !== "0";
    } catch {
      return true;
    }
  });
  const noiseReductionRef = useRef(noiseReduction);
  const [sharing, setSharing] = useState(false);
  const [speaking, setSpeaking] = useState<Set<string>>(new Set());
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

  // Abre o seletor próprio de fonte (desktop) e aguarda a escolha.
  // No web, ou se a lista de fontes falhar, devolve "direct" — quem chama
  // segue com getDisplayMedia como hoje (no desktop o handler do main
  // resolve com a primeira tela). Cancelar devolve "cancelled".
  const openCapturePicker = useCallback(
    async (mode: "start" | "switch"): Promise<CapturePick> => {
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
      setCapturePicker({ mode, sources, nonce: captureNonceRef.current });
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

  const confirmCaptureSource = useCallback((id: string, audio: boolean) => {
    capturePickRef.current?.({ kind: "choice", id, audio });
  }, []);

  const cancelCapturePicker = useCallback(() => {
    capturePickRef.current?.({ kind: "cancelled" });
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
  // Última lista de participantes vista: o diff dela dispara os sons de
  // entrada/saída. null = ainda não entramos (não toca som de quem já
  // estava na sala quando chegamos).
  const prevParticipantsRef = useRef<Participant[] | null>(null);

  const roomRef = useRef<string | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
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
  const deafenedRef = useRef(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  // Sons de entrada/saída decodificados (1.0.7): o buffer fica em cache
  // para o som tocar na hora, sem buscar o arquivo a cada entrada/saída.
  const cueBuffersRef = useRef<Map<string, AudioBuffer>>(new Map());
  const shareTierRef = useRef(SHARE_START_TIER);
  const shareGoodStreakRef = useRef(0);
  const shareStatsRef = useRef<Map<string, { sent: number; lost: number }>>(new Map());
  // Go Live via SFU (LiveKit): uma sala de tela por sala de voz. Sem LiveKit
  // configurado no servidor, estes refs ficam vazios e tudo segue no P2P.
  const lkRef = useRef<ScreenShareSession | null>(null);
  const lkConfigRef = useRef<LiveKitHealth>({ configured: false, url: null });
  const lkWatchJoiningRef = useRef(false);
  // Sala de tela do SFU que a sessão LiveKit atual cobre (voz ou espectador).
  const lkRoomRef = useRef<string | null>(null);
  const analysersRef = useRef<Map<string, { source: MediaStreamAudioSourceNode; analyser: AnalyserNode }>>(new Map());
  const audioHostRef = useRef<HTMLDivElement | null>(null);
  const selectedMicRef = useRef(selectedMicId);
  const joinInFlightRef = useRef(false);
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
        iceExpiresAtRef.current = res.expiresAt ?? 0;
      }
    } catch {
      /* sem TURN: segue só com STUN, como antes */
    }
  }, []);
  // Espelho do syncPeers para o handler de falha do peer (1.0.14): o
  // createPeer não pode depender do syncPeers (dependência circular) —
  // a reconexão imediata passa por este ref.
  const syncPeersRef = useRef<((list: Participant[]) => void) | null>(null);

  // Busca os servidores ICE (com TURN) ao logar, para a primeira entrada
  // na voz já ter o relay — o join também aguarda antes do syncPeers.
  useEffect(() => {
    if (!sessionToken) return;
    void ensureIceServers();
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
            entry.volSource.connect(entry.gain);
            entry.gain.connect(ctx.destination);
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
    (next: Participant[]) => {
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

  const attachAnalyser = useCallback((key: string, stream: MediaStream) => {
    const ctx = ensureAudioCtx();
    if (!ctx || stream.getAudioTracks().length === 0) return;
    try {
      // 1.0.7.1b: desconecta o par anterior antes de trocar — o
      // MediaStreamSource antigo ficava conectado no AudioContext para
      // sempre (vazamento cumulativo a cada rejoin/troca de microfone).
      const prev = analysersRef.current.get(key);
      if (prev) {
        try { prev.source.disconnect(); } catch { /* já desconectado */ }
        try { prev.analyser.disconnect(); } catch { /* já desconectado */ }
      }
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      analysersRef.current.set(key, { source: src, analyser });
    } catch {
      /* analyser is cosmetic */
    }
  }, []);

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
    void loadLiveKit()
      .then((m) => m.fetchLiveKitHealth())
      .then((h) => {
        lkConfigRef.current = h;
      })
      .catch(() => {
        /* sem SFU: a tela segue no P2P */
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
        params.degradationPreference = "maintain-framerate";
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
    if (lkWatchJoiningRef.current) return false;
    let sessionToken = "";
    try {
      sessionToken = localStorage.getItem(SESSION_KEY) ?? "";
    } catch {
      sessionToken = "";
    }
    if (!sessionToken) return false;
    lkWatchJoiningRef.current = true;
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
      });
      await session.join(target, sessionToken, peerId, publish);
      lkRef.current = session;
      lkRoomRef.current = target;
      return true;
    } catch {
      return false;
    } finally {
      lkWatchJoiningRef.current = false;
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
      if (lkRef.current?.connected) return;
      if (!list.some((pt) => pt.peerId !== peerId && pt.sharing)) return;
      void ensureLkRoom();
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
    // 1.0.7.1b: desconecta o par source/analyser do peer (ver attachAnalyser).
    const pair = analysersRef.current.get(remoteId);
    if (pair) {
      try { pair.source.disconnect(); } catch { /* já desconectado */ }
      try { pair.analyser.disconnect(); } catch { /* já desconectado */ }
    }
    analysersRef.current.delete(remoteId);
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
        videoSender: null,
        screenAudioSender: null,
        screenStream: new MediaStream(),
        analyser: null,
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

      // Conexão morta (o outro lado fechou ou o ICE falhou de vez): limpa
      // a entrada para o próximo sync recriar do zero, em vez de segurar
      // uma conexão zumbi. "disconnected" no meio da sessão (troca de
      // rede/Wi-Fi, NAT) não é transitório para sempre: espera 5s e, se
      // não voltar sozinho, fecha também — o syncPeers (heartbeat) recria
      // a conexão e o áudio volta sem precisar sair e entrar na sala.
      pc.onconnectionstatechange = () => {
        refreshPeerConnState(remoteId);
        if (pc.connectionState === "connected") {
          if (entry.iceRestartTimer) {
            window.clearTimeout(entry.iceRestartTimer);
            entry.iceRestartTimer = null;
          }
          void refreshViaRelay(remoteId);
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
          void api.signalSend({
            roomId: sig,
            fromPeer: peerId,
            toPeer: remoteId,
            kind: "ice",
            payload: JSON.stringify(ev.candidate.toJSON()),
            token: tokenRef.current ?? "",
          });
        }
      };
      pc.ontrack = (ev) => {
        const track = ev.track;
        // Low latency on the receiving side: don't buffer for smoothness.
        try {
          const receiver = ev.receiver as RTCRtpReceiver & { playoutDelayHint?: number; jitterBufferTarget?: number };
          receiver.playoutDelayHint = 0;
          receiver.jitterBufferTarget = 0;
        } catch {
          /* hint unsupported */
        }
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
            entry.screenStream.addTrack(track);
            track.onended = () => {
              try { entry.screenStream.removeTrack(track); } catch { /* ignore */ }
            };
          } else {
            entry.remoteStream.addTrack(track);
            entry.remoteAudioOrigins.set(track.id, originStreamId);
            audioEl.srcObject = entry.remoteStream;
            attachAnalyser(remoteId, entry.remoteStream);
            // Não basta confiar no autoplay (ver playRemote): dá o play de
            // verdade quando a faixa remota chega.
            playRemote(entry);
            // A faixa chegou: reaplica o volume desta pessoa — acima de
            // 100% o grafo de amplificação só pode ser criado agora, com
            // a faixa no stream (o syncPeers roda antes do ontrack).
            if (entry.peerName) applyPeerVolume(entry, entry.peerName);
          }
        } else if (track.kind === "video") {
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
          await pc.setLocalDescription();
          if (pc.localDescription) {
            entry.lastOfferAt = Date.now();
            await api.signalSend({
              roomId: sig,
              fromPeer: peerId,
              toPeer: remoteId,
              kind: "offer",
              payload: JSON.stringify(pc.localDescription),
              token: tokenRef.current ?? "",
            });
          }
        } catch {
          /* retried on next negotiation */
        } finally {
          entry.makingOffer = false;
        }
      };
      return entry;
    },
    [addRemoteScreen, applyOutputSink, applyPeerVolume, attachAnalyser, closePeer, peerId, playRemote, refreshPeerConnState, refreshViaRelay, removeRemoteScreen],
  );

  // 1.0.7.1 — anexa microfone/tela a uma conexão EXISTENTE, só para peers
  // autenticados: antes, o createPeer anexava o microfone a QUALQUER
  // conexão criada por uma oferta recebida, então um membro do grupo
  // podia forjar uma oferta e ouvir o microfone de outro sem ele saber
  // (o syncPeers fechava a conexão em até 4 s, mas bastava re-ofertar).
  // O espectador recebe só vídeo + áudio da tela, nunca o microfone.
  const attachMedia = useCallback((entry: PeerConn, opts: { mic: boolean; screen: boolean }) => {
    if (opts.mic && !entry.micAttached) {
      const local = localStreamRef.current;
      if (local) {
        for (const track of local.getAudioTracks()) entry.pc.addTrack(track, local);
        entry.micAttached = true;
      }
    }
    if (opts.screen && !entry.screenAttached) {
      const stream = screenStreamRef.current;
      if (stream) {
        const vt = stream.getVideoTracks()[0];
        if (vt) {
          entry.videoSender = entry.pc.addTrack(vt, stream);
          const sender = entry.videoSender;
          const tier = SHARE_TIERS[shareTierRef.current] ?? SHARE_TIERS[SHARE_START_TIER];
          queueMicrotask(() => {
            try {
              const params = sender.getParameters();
              params.degradationPreference = "maintain-framerate";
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
          // música e efeitos limpos. Estéreo total no P2P exigiria
          // stereo=1 no SDP (não feito aqui); o SFU já entrega estéreo.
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
          else if (to !== roomRef.current) void joinRef.current?.(to);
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
            const isSpectatorOffer = !(desc.sdp ?? "").includes("m=audio");
            if (isSpectatorOffer) entry.spectator = true;
            // 1.0.7.1: a mídia só vai para quem está na presença da voz
            // (ou é espectador, que recebe só a tela). Antes, qualquer
            // oferta forjada criava uma conexão COM o nosso microfone.
            const inVoice = participantsRef.current.some((p) => p.peerId === fromPeer);
            if (inVoice) {
              attachMedia(entry, { mic: true, screen: sharingRef.current });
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
                  attachMedia(entry, { mic: true, screen: sharingRef.current });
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
            await pc.setLocalDescription();
            if (pc.localDescription) {
              await api.signalSend({ roomId, fromPeer: peerId, toPeer: fromPeer, kind: "answer", payload: JSON.stringify(pc.localDescription), token: tokenRef.current ?? "" });
            }
          } else {
            if (pc.signalingState === "have-local-offer") {
              await pc.setRemoteDescription(desc);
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
    [attachMedia, createPeer, peerId],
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
    (list: Participant[]) => {
      const others = list.filter((p) => p.peerId !== peerId);
      for (const p of others) {
        const entry = createPeer(p.peerId);
        // 1.0.7.1: a mídia vai para quem está na presença da voz — aqui
        // o peer é conhecido (está na lista), então anexa na hora.
        attachMedia(entry, { mic: true, screen: sharingRef.current });
        applyPeerVolume(entry, p.displayName);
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
    [applyPeerVolume, attachMedia, closePeer, createPeer, peerId],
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
          const offer = await pc.createOffer({ iceRestart: true });
          await pc.setLocalDescription(offer);
          entry.hadFailure = false;
        } else {
          await pc.setLocalDescription();
        }
        if (pc.localDescription) {
          await api.signalSend({
            roomId: sig,
            fromPeer: peerId,
            toPeer: remoteId,
            kind: "offer",
            payload: JSON.stringify(pc.localDescription),
            token: tokenRef.current ?? "",
          });
        }
      } catch {
        /* próximo ciclo tenta de novo */
      } finally {
        entry.makingOffer = false;
      }
    },
    [peerId],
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
        await api.signalSend({
          roomId: sig,
          fromPeer: peerId,
          toPeer: remoteId,
          kind: "offer",
          payload: JSON.stringify(entry.pc.localDescription),
          token: tokenRef.current ?? "",
        });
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
    setSharing(false);
    setShareQuality(null);
    shareTierRef.current = SHARE_START_TIER;
    shareGoodStreakRef.current = 0;
    shareStatsRef.current.clear();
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
      prevParticipantsRef.current = null;
      participantsRef.current = [];
      setParticipants([]);
      setSpeaking(new Set());
      if (keepScreen) {
        // Para a NOSSA tela (se estávamos transmitindo), mas mantém a
        // tela remota, a conexão P2P com quem transmite e a sala SFU.
        if (sharingRef.current) stopShareInternal();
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
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
        // 1.0.7.1b: desconecta todos os pares source/analyser antes de
        // limpar (ver attachAnalyser).
        analysersRef.current.forEach((pair) => {
          try { pair.source.disconnect(); } catch { /* já desconectado */ }
          try { pair.analyser.disconnect(); } catch { /* já desconectado */ }
        });
        analysersRef.current.clear();
      }
      // 1.0.7.1: quando a presença já sumiu no servidor (present:false
      // no heartbeat), não há leave para avisar — e chamar o voiceLeave
      // apagaria sinais pendentes (ex. o move que chegou junto).
      if (roomId && leaveServer) {
        try {
          await api.voiceLeave({ roomId, peerId, token: tokenRef.current ?? "" });
        } catch {
          /* presence expires on its own */
        }
      }
    },
    [clearRemoteScreens, closePeer, peerId, stopShareInternal],
  );

  const leave = useCallback(async () => {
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
          const offer = await entry.pc.createOffer({ offerToReceiveVideo: true, offerToReceiveAudio: false });
          await entry.pc.setLocalDescription(offer);
          if (entry.pc.localDescription) {
            await api.signalSend({
              roomId,
              fromPeer: peerId,
              toPeer: sharerPeerId,
              kind: "offer",
              payload: JSON.stringify(entry.pc.localDescription),
              token: tokenRef.current ?? "",
            });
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
    setSpectating(true);
    if (lkConfigRef.current.configured) {
      try {
        if (await ensureLkRoom(roomId)) return;
      } catch {
        /* cai para o P2P */
      }
    }
    try {
      const res = await api.voiceParticipants({ roomId, token: tokenRef.current ?? "" });
      const sharers = res.participants.filter((p) => p.sharing && p.peerId !== peerId);
      for (const sharer of sharers) {
        await connectSpectatorTo(roomId, sharer.peerId);
      }
    } catch {
      /* ninguém transmitindo no momento; o palco mostra o botão de novo */
    }
  }, [connectSpectatorTo, ensureLkRoom, peerId, stopWatching]);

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
    const processed: MediaTrackConstraints = {
      echoCancellation: true,
      noiseSuppression: noiseReductionRef.current,
      autoGainControl: true,
    };
    const attempts: MediaStreamConstraints[] = [];
    const selected = selectedMicRef.current;
    if (selected) {
      attempts.push({ audio: { deviceId: { exact: selected }, ...processed } });
      attempts.push({ audio: { deviceId: { exact: selected } } });
    }
    attempts.push({ audio: processed });
    attempts.push({ audio: true });
    const devices = await refreshMicDevices();
    for (const d of devices) {
      if (!d.deviceId || d.deviceId === "default" || d.deviceId === selected) continue;
      attempts.push({ audio: { deviceId: { exact: d.deviceId } } });
    }
    let lastError: unknown = null;
    for (const constraints of attempts) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        if (stream.getAudioTracks().length === 0) {
          stream.getTracks().forEach((t) => t.stop());
          throw new DOMException("Nenhuma faixa de áudio foi entregue.", "NotFoundError");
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

  const join = useCallback(
    async (roomId: string) => {
      if (roomRef.current === roomId || joinInFlightRef.current) return;
      joinInFlightRef.current = true;
      setMicError(null);
      setMicDetail(null);
      // Assistindo à tela desta mesma sala? A tela continua: a conexão
      // P2P / sala SFU é reaproveitada pela chamada (sem flicker). De
      // outra sala, o espectador acaba antes de entrar na voz.
      const watchingSameRoom = spectatingRef.current && spectateRoomRef.current === roomId;
      if (spectatingRef.current && !watchingSameRoom) stopWatching();
      // 1) Microphone FIRST, straight from the click: the old flow awaited a
      // server round-trip (voiceLeave) before getUserMedia when switching
      // rooms, which can outlast the click's user activation and make the
      // browser silently refuse the permission request. Em paralelo, busca
      // os servidores ICE (STUN + TURN) — sem aguardar aqui, para não
      // atrasar o gesto; o join aguarda antes do syncPeers, quando os
      // peers são criados.
      const icePromise = ensureIceServers();
      let stream = localStreamRef.current;
      const micLive = stream?.getAudioTracks().some((t) => t.readyState === "live") ?? false;
      if (!stream || !micLive) {
        if (stream) {
          stream.getTracks().forEach((t) => t.stop());
          localStreamRef.current = null;
        }
        setJoining(true);
        stream = await acquireMic();
        setJoining(false);
        if (!stream) {
          joinInFlightRef.current = false;
          return;
        }
        localStreamRef.current = stream;
        attachAnalyser(peerId, stream);
        // Desbloqueia o áudio no gesto de entrar (1.0.7): cria e retoma
        // o AudioContext compartilhado — sem ele, os sons de entrada/
        // saída de quem chega depois não tocariam (o contexto nasceria
        // suspenso e o `new Audio()` do timer era recusado em silêncio).
        ensureAudioCtx();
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
        const res = await api.voiceJoin({ roomId, peerId, displayName: selfName, pawn: selfPawn, token: tokenRef.current ?? "" });
        // 1.0.7.1b: nova geração da sala + avanço do cursor de sinais —
        // descarta sinais antigos endereçados a este peerId (o peerId
        // persiste em sessionStorage): sem isto o primeiro poll do
        // rejoin/reload reprocessava ofertas/ICE obsoletos.
        roomGenerationRef.current += 1;
        try {
          const primed = await api.signalPoll({ roomId, peerId, sinceId: lastSignalRef.current, token: tokenRef.current ?? "" });
          for (const s of primed.signals) lastSignalRef.current = Math.max(lastSignalRef.current, s.id);
        } catch {
          /* o poll normal do heartbeat cobre */
        }
        handleParticipantChange(res.participants);
        // 1.0.14: os peers são criados com os ICE servers (STUN + TURN)
        // — aguarda a busca antes do syncPeers.
        await icePromise;
        syncPeers(res.participants);
        maybeJoinLkWatch(res.participants);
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
        stream.getTracks().forEach((t) => t.stop());
        if (localStreamRef.current === stream) localStreamRef.current = null;
        notify("Não foi possível entrar na voz agora. Verifique sua conexão e tente de novo.");
      }
      joinInFlightRef.current = false;
    },
    [acquireMic, attachAnalyser, closePeer, ensureIceServers, handleParticipantChange, maybeJoinLkWatch, notify, peerId, refreshEffectiveRemoteScreen, selfName, selfPawn, stopWatching, syncPeers, teardownRoom],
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
      const stream = await acquireMic();
      if (!stream) {
        selectMic(prev);
        return;
      }
      const old = localStreamRef.current;
      const newTrack = stream.getAudioTracks()[0];
      localStreamRef.current = stream;
      if (newTrack) {
        for (const entry of pcsRef.current.values()) {
          const sender = entry.pc.getSenders().find((s) => s.track?.kind === "audio");
          if (sender) void sender.replaceTrack(newTrack).catch(() => undefined);
        }
        attachAnalyser(peerId, stream);
      }
      old.getTracks().forEach((t) => t.stop());
      notify("🎙️ Microfone trocado.");
    },
    [acquireMic, attachAnalyser, notify, peerId, selectMic],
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

  // Heartbeat + signaling poll while connected
  useEffect(() => {
    if (!voiceRoomId) return;
    const roomId = voiceRoomId;
    const hb = window.setInterval(async () => {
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
          handleParticipantChange(res.participants);
          syncPeers(res.participants);
          maybeJoinLkWatch(res.participants);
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
        /* next heartbeat retries */
      }
    }, 4000);
    const sp = window.setInterval(async () => {
      if (roomRef.current !== roomId) return;
      try {
        // 1.0.14: poll de 600 ms (era 1200 ms) — a troca de oferta/
        // resposta/ICE passa por aqui nos dois sentidos, então cada
        // 600 ms a menos por perna corta ~1,2 s da entrada na voz e da
        // troca de sala. O poll é um POST pequeno; o custo é aceitável.
        const res = await api.signalPoll({ roomId, peerId, sinceId: lastSignalRef.current, token: tokenRef.current ?? "" });
        for (const sig of res.signals) {
          lastSignalRef.current = Math.max(lastSignalRef.current, sig.id);
          void handleSignal(roomId, sig.fromPeer, sig.kind, sig.payload);
        }
      } catch {
        /* next poll retries */
      }
    }, 600);
    const speak = window.setInterval(() => {
      const next = new Set<string>();
      const data = new Uint8Array(32);
      analysersRef.current.forEach(({ analyser }, key) => {
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((a, b) => a + b, 0) / data.length;
        if (avg > 18) next.add(key);
      });
      setSpeaking((prev) => {
        if (prev.size === next.size && Array.from(next).every((k) => prev.has(k))) return prev;
        return next;
      });
    }, 350);
    return () => {
      window.clearInterval(hb);
      window.clearInterval(sp);
      window.clearInterval(speak);
    };
  }, [voiceRoomId, peerId, closePeer, handleParticipantChange, handleSignal, maybeJoinLkWatch, notify, renegotiatePeer, resendOffer, syncPeers, teardownRoom]);

  // Poll de sinalização do modo espectador (sem voz): mantém a conexão
  // P2P com quem transmite viva e recebe as respostas/ICE daquela sala.
  // Só roda fora da voz — na voz, o poll da chamada já faz este papel.
  useEffect(() => {
    if (!spectating || voiceRoomId) return;
    const roomId = spectateRoomId;
    if (!roomId) return;
    const iv = window.setInterval(async () => {
      if (spectateRoomRef.current !== roomId) return;
      try {
        const res = await api.signalPoll({ roomId, peerId, sinceId: lastSignalRef.current, token: tokenRef.current ?? "" });
        for (const sig of res.signals) {
          lastSignalRef.current = Math.max(lastSignalRef.current, sig.id);
          void handleSignal(roomId, sig.fromPeer, sig.kind, sig.payload);
        }
      } catch {
        /* próximo poll tenta de novo */
      }
    }, 1200);
    return () => window.clearInterval(iv);
  }, [spectating, spectateRoomId, voiceRoomId, peerId, handleSignal]);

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
  }, [spectating, spectateRoomId, voiceRoomId, peerId, closePeer, connectSpectatorTo, renegotiatePeer, resendOffer]);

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
    localStreamRef.current?.getAudioTracks().forEach((t) => (t.enabled = !next && !deafenedRef.current));
    setMuted(next);
  }, []);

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
    localStreamRef.current?.getAudioTracks().forEach((t) => (t.enabled = !next && !mutedRef.current));
    setDeafened(next);
  }, [applyPeerVolume]);

  const toggleNoiseReduction = useCallback(() => {
    const next = !noiseReductionRef.current;
    noiseReductionRef.current = next;
    setNoiseReduction(next);
    try {
      localStorage.setItem("tracfe_noise_reduction", next ? "1" : "0");
    } catch {
      /* best-effort */
    }
    // Aplica na captura que já está no ar, sem precisar sair e entrar
    // na voz de novo. Alguns navegadores não aceitam trocar em tempo
    // real — nesse caso vale na próxima entrada na voz.
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      void t.applyConstraints({ noiseSuppression: next }).catch(() => {
        /* navegador não aceitou a troca ao vivo */
      });
    });
  }, []);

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
      } catch {
        notify("Não foi possível iniciar a transmissão sem voz. Tente de novo.");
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
          const stream = await lkRef.current.startShare();
          const vt = stream.getVideoTracks()[0];
          if (!vt) throw new Error("no video track");
          vt.contentHint = "motion";
          screenStreamRef.current = stream;
          setLocalScreenStream(stream);
          vt.onended = () => stopShareInternal();
          sharingRef.current = true;
          setSharing(true);
          setShareQuality({ tier: "SFU · 1080p30 adaptativo", rttMs: null });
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
      const startTier = SHARE_TIERS[SHARE_START_TIER];
      // Capture already capped at the starting tier: the browser never
      // captures (or encodes) more pixels/frames than we intend to send.
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          width: { max: startTier.width },
          height: { max: startTier.height },
          frameRate: { max: startTier.fps },
        },
        // Áudio do sistema junto (o navegador pergunta junto com a
        // escolha da tela; no desktop o seletor próprio tem o checkbox).
        // Sem faixa de áudio, quem assiste não ouve nada da tela.
        // Qualidade (1.0.13 — estava abafado): igual ao SFU, o áudio da
        // tela nunca passa pelo pipeline de voz — sem AGC, sem supressão
        // de ruído e sem cancelamento de eco, em estéreo.
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 2,
        },
      });
      const vt = stream.getVideoTracks()[0];
      if (!vt) throw new Error("no video track");
      // Smooth motion over razor detail: cheaper to encode, lower latency.
      vt.contentHint = "motion";
      screenStreamRef.current = stream;
      setLocalScreenStream(stream);
      shareTierRef.current = SHARE_START_TIER;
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
      setShareQuality({ tier: startTier.label, rttMs: null });
      refreshEffectiveRemoteScreen();
      void applyShareTier(SHARE_START_TIER);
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
  }, [applyShareTier, attachMedia, endShareSessionLocal, ensureLkRoom, notify, openCapturePicker, peerId, refreshEffectiveRemoteScreen, selfName, stopShareInternal]);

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
      const stream = await lkRef.current.startVideo();
      const vt = stream.getVideoTracks()[0];
      if (!vt) throw new Error("no video track");
      vt.onended = () => stopVideoInternal();
      localVideoStreamRef.current = stream;
      setLocalVideoStream(stream);
      videoRef.current = true;
      setVideoOn(true);
    } catch (e) {
      if (e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "AbortError")) {
        if (!roomRef.current) endShareSessionLocal();
        return;
      }
      notify("Não foi possível ligar a câmera.");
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

  // Troca a tela/janela transmitida no meio da transmissão, sem sair da
  // voz (só no desktop — o botão só aparece lá). Reabre o seletor, para a
  // faixa atual e captura a nova: no SFU despublica e republica; no P2P
  // faz replaceTrack em todas as conexões (mesmo padrão do selectMic).
  // Se a nova captura falhar, no P2P a antiga segue no ar; no SFU a
  // transmissão é encerrada de forma limpa (a publicação já tinha caído).
  const switchShareSource = useCallback(async () => {
    if (!isDesktop || !sharingRef.current || !screenStreamRef.current) return;
    const pick = await openCapturePicker("switch");
    if (pick.kind === "cancelled") return;
    const oldStream = screenStreamRef.current;
    if (lkRef.current?.connected) {
      try {
        await lkRef.current.stopShare();
        const stream = await lkRef.current.startShare();
        const vt = stream.getVideoTracks()[0];
        if (!vt) throw new Error("no video track");
        vt.contentHint = "motion";
        screenStreamRef.current = stream;
        setLocalScreenStream(stream);
        vt.onended = () => stopShareInternal();
        oldStream.getTracks().forEach((t) => t.stop());
        notify("🖥️ Fonte da transmissão trocada.");
      } catch {
        stopShareInternal();
        notify("Não foi possível trocar a fonte — a transmissão foi encerrada. Clique em Transmitir tela para começar de novo.");
      }
      return;
    }
    try {
      const tier = SHARE_TIERS[shareTierRef.current] ?? SHARE_TIERS[SHARE_START_TIER];
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          width: { max: tier.width },
          height: { max: tier.height },
          frameRate: { max: tier.fps },
        },
        // Áudio da tela sem processamento de voz (1.0.13), igual ao
        // início da transmissão — sem isto a troca de fonte voltava a
        // capturar com os padrões do navegador (abafado).
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 2,
        },
      });
      const vt = stream.getVideoTracks()[0];
      if (!vt) throw new Error("no video track");
      vt.contentHint = "motion";
      screenStreamRef.current = stream;
      setLocalScreenStream(stream);
      for (const entry of pcsRef.current.values()) {
        // 1.0.7.1: só peers da voz ou espectadores recebem a tela.
        if (!entry.micAttached && !entry.spectator) continue;
        const sender = entry.pc.getSenders().find((s) => s.track?.kind === "video");
        if (sender) void sender.replaceTrack(vt).catch(() => undefined);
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
  }, [isDesktop, notify, openCapturePicker, stopShareInternal]);

  // Adaptive quality: every 3s read real connection stats from each peer
  // connection and walk the ladder down on congestion, up (slowly) when the
  // path is clean. CPU-bound encoders (qualityLimitationReason) also step down.
  useEffect(() => {
    if (!sharing) return;
    const timer = window.setInterval(async () => {
      if (!sharingRef.current) return;
      if (lkRef.current?.connected) return; // SFU: o LiveKit adapta sozinho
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
        worstRtt > 0.35 || worstLoss > 0.05 || cpuBound || (Number.isFinite(minBandwidth) && minBandwidth < tier.bitrate * 0.9);
      const clean = worstRtt > 0 && worstRtt < 0.15 && worstLoss < 0.01 && !cpuBound;
      setShareQuality({ tier: tier.label, rttMs: worstRtt > 0 ? Math.round(worstRtt * 1000) : null });
      if (congested && shareTierRef.current < SHARE_TIERS.length - 1) {
        shareGoodStreakRef.current = 0;
        void applyShareTier(shareTierRef.current + 1);
      } else if (clean) {
        shareGoodStreakRef.current += 1;
        if (shareGoodStreakRef.current >= 3 && shareTierRef.current > 0) {
          shareGoodStreakRef.current = 0;
          void applyShareTier(shareTierRef.current - 1);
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
    participants,
    muted,
    deafened,
    sharing,
    speaking,
    peerConnStates,
    localScreenStream,
    remoteScreen,
    remoteScreens,
    selectedScreenPeerId,
    selectRemoteScreen,
    shareQuality,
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
    join,
    leave,
    spectating,
    spectateRoomId,
    watchScreen,
    stopWatching,
    toggleMute,
    toggleDeafen,
    noiseReduction,
    toggleNoiseReduction,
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
}) {
  const list = friendsTab === "online" ? friends.filter((f) => f.online) : friends;
  return (
    <section className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden flex flex-col min-h-0" aria-label="Amigos">
      <div className="p-3.5 border-b border-[var(--border)] bg-white/[0.02] shrink-0">
        <h2 className="font-bold text-base">👥 Amigos</h2>
        <p className="text-xs text-[var(--dim)]">Adicione amigos pelo nome de usuário e converse no privado com um clique.</p>
        <div className="flex gap-1.5 mt-2.5 flex-wrap" role="tablist" aria-label="Listas de amigos">
          {(
            [
              ["all", "Todos"],
              ["online", "Online"],
              ["pending", `Pendentes${incoming.length > 0 ? ` (${incoming.length})` : ""}`],
              ["add", "Adicionar amigo"],
            ] as const
          ).map(([tab, label]) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={friendsTab === tab}
              onClick={() => onTab(tab)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                friendsTab === tab ? "bg-[var(--border)] text-white border-[var(--border)]" : "bg-white/5 border-[var(--border)] text-[var(--dim)] hover:text-white"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="flex-1 overflow-y-auto custom-scroll p-4 space-y-2 min-h-0">
        {friendsTab === "add" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onAddFriend();
            }}
            className="rounded-xl border border-[var(--border)] bg-black/30 p-3.5 space-y-2.5 max-w-md"
          >
            <label htmlFor="add-friend-username" className="block text-xs font-semibold">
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
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Pedidos recebidos</p>
            {incoming.length === 0 ? (
              <p className="text-xs text-[var(--dim)]">Nenhum pedido recebido.</p>
            ) : (
              incoming.map((r) => (
                <div key={r.fromUserId} className="p-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] flex items-center gap-2.5">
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
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--dim)] pt-2">Pedidos enviados</p>
            {outgoing.length === 0 ? (
              <p className="text-xs text-[var(--dim)]">Nenhum pedido enviado.</p>
            ) : (
              outgoing.map((r) => (
                <div key={r.toUserId} className="p-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] flex items-center gap-2.5">
                  <span className="w-9 h-9 rounded-full bg-[var(--surface-3)] flex items-center justify-center font-bold shrink-0">
                    {r.toDisplayName.charAt(0).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold truncate">{r.toDisplayName}</p>
                    <p className="text-[11px] text-[var(--dim)] truncate">@{r.toUsername} · aguardando resposta…</p>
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
                <div key={f.userId} className="p-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] flex items-center gap-2.5">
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
                    <span className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-[var(--surface-2)] ${f.online ? "bg-[var(--accent)]" : "bg-zinc-600"}`} title={f.online ? "Online" : "Offline"} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold truncate">{f.displayName}</p>
                    <p className="text-[11px] text-[var(--dim)] truncate">
                      @{f.username} · {f.inVoice ? "🎙️ Na voz agora" : f.online ? "Online" : "Offline"}
                    </p>
                  </div>
                  <button type="button" onClick={() => onOpenPv(f)} className={`${btnPrimary} text-xs px-3 py-1.5`}>
                    💬 Conversar
                  </button>
                  {confirmingRemoveFriend === f.userId ? (
                    <span className="flex items-center gap-1">
                      <button type="button" onClick={() => onRemove(f.userId)} className="px-2.5 py-1.5 rounded-lg bg-[#3A2326] hover:bg-[#4A2C30] text-[#FF9A9E] text-xs font-semibold">
                        Remover?
                      </button>
                      <button type="button" onClick={() => onConfirmRemove(null)} className="px-2 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs">
                        Não
                      </button>
                    </span>
                  ) : (
                    <button type="button" onClick={() => onConfirmRemove(f.userId)} title="Remover amigo" aria-label={`Remover ${f.displayName} dos amigos`} className="px-2 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs">
                      ✕
                    </button>
                  )}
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
function Modal({ title, onClose, children, wide, xwide }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean; xwide?: boolean }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-6" role="dialog" aria-modal="true">
      <div className={`bg-[var(--surface-2)] border border-[var(--border)] rounded-2xl w-full ${xwide ? "max-w-4xl" : wide ? "max-w-2xl" : "max-w-md"} p-5 space-y-4 max-h-[90vh] overflow-y-auto custom-scroll shadow-2xl`}>
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-bold text-base text-[var(--text)]">{title}</h3>
          <button type="button" onClick={onClose} aria-label="Fechar" className="text-[var(--dim)] hover:text-white text-lg px-2">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

const inputCls =
  "w-full bg-[#09090b]/60 border border-[var(--border)] focus:border-[var(--border-strong)] rounded-xl px-3 py-2 text-sm text-[var(--text)] placeholder-zinc-500 outline-none";
const btnPrimary =
  "bg-[var(--accent)] text-[var(--accent-ink)] font-semibold rounded-xl px-4 py-2 text-sm hover:opacity-90 active:scale-[0.98] transition disabled:opacity-40";
const btnGhost =
  "bg-[var(--surface-2)] text-[var(--text)] border border-[var(--border)] hover:bg-[var(--surface-3)] rounded-xl px-3 py-2 text-sm transition";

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

async function copyText(text: string, notify: (m: string) => void): Promise<void> {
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

function DeveloperPortal({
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
  const stateQuery = useQuery({ queryKey: ["state", sessionToken ?? null], queryFn: () => api.getState({ token: sessionToken ?? undefined }), refetchInterval: 8000 });
  const state = stateQuery.data;

  // Prévia pública do convite por LINK (nome, ícone, nº de membros) — não
  // exige sessão e não revela nada além disso.
  const inviteQuery = useQuery({
    queryKey: ["invite", pendingInvite],
    queryFn: () => api.resolveInvite({ code: pendingInvite ?? "" }),
    enabled: Boolean(pendingInvite),
    retry: false,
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
  const [view, setView] = useState<"arena" | "sanctuary" | "voice">("arena");
  // Aba da Loja (1.0.13): Powers ou Banners Animados. Vive no App para o
  // cartão de perfil abrir a loja direto na aba de banners ("Trocar
  // banner") — antes a aba era interna da loja e sempre abria em Powers.
  const [shopTab, setShopTab] = useState<"powers" | "banners">("powers");
  const openShop = useCallback((tab: "powers" | "banners") => {
    setShopTab(tab);
    setView("sanctuary");
  }, []);
  const [modal, setModal] = useState<null | "createGroup" | "invite" | "room" | "tags">(null);
  // Configurações do sistema (estilo Discord): janela com categorias na
  // lateral esquerda (Minha Conta, Voz e Vídeo, Aparência) e o conteúdo à
  // direita. Aberta pela engrenagem ⚙️ do trilho esquerdo (e pelo nome
  // da conta). A aba lembrada na sessão é a que reabre.
  const [settingsOpen, setSettingsOpen] = useState(false);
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
  // (o menu de temas do cabeçalho foi movido para Configurações → Aparência)
  const [invitePrefill, setInvitePrefill] = useState("");
  const [editingRoomId, setEditingRoomId] = useState<string | null>(null);
  const [pvTarget, setPvTarget] = useState<Member | null>(null);
  // Painel "Gerenciar perfil e status" (1.0.15, item 5): abre ao clicar
  // no avatar/nome no painel do usuário.
  const [manageOwnOpen, setManageOwnOpen] = useState(false);
  const [stageExpanded, setStageExpanded] = useState(false);
  // Palco minimizado: a tela vira um PiP flutuante no canto do chat, e o
  // chat volta a ocupar a tela toda. Lembra? Não — é por sessão, volta ao
  // palco normal ao trocar de sala.
  const [stageMinimized, setStageMinimized] = useState(false);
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
      const v = Number(localStorage.getItem("finfo_screen_volume"));
      return Number.isFinite(v) ? Math.min(100, Math.max(0, Math.round(v))) : 100;
    } catch { return 100; }
  });
  const [screenMuted, setScreenMuted] = useState(() => {
    try { return localStorage.getItem("finfo_screen_muted") === "1"; } catch { return false; }
  });
  useEffect(() => { try { localStorage.setItem("finfo_screen_volume", String(screenVolume)); } catch { /* ignore */ } }, [screenVolume]);
  useEffect(() => { try { localStorage.setItem("finfo_screen_muted", screenMuted ? "1" : "0"); } catch { /* ignore */ } }, [screenMuted]);
  // Efeitos de Powers nos nomes (Clean 1.0.9): preferência pessoal, salva
  // neste navegador — desligado, os nomes no chat ficam limpos (sem
  // Nameglow/gradiente); os powers continuam seus, só não aparecem.
  // O seletor de cor livre do nome já existe no Estúdio de Nick.
  const [showEffects, setShowEffects] = useState(() => {
    try { return localStorage.getItem("finfo_show_effects") !== "0"; } catch { return true; }
  });
  useEffect(() => { try { localStorage.setItem("finfo_show_effects", showEffects ? "1" : "0"); } catch { /* ignore */ } }, [showEffects]);
  const stageBoxRef = useRef<HTMLDivElement | null>(null);
  const pipBoxRef = useRef<HTMLDivElement | null>(null);
  const pipVideoRef = useRef<HTMLVideoElement | null>(null);
  const [reactions, setReactions] = useState<{ id: number; emoji: string; left: number }[]>([]);
  const [chatText, setChatText] = useState("");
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
  // Seletor de smilies/powers estilo Discord (Parte 1): botão 😀 na linha
  // do input abre o popup; a aba Powers reaproveita o painel antigo.
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [emojiPickerTab, setEmojiPickerTab] = useState<"smilies" | "powers">("smilies");
  // Menu de contexto do chat (Parte 2): botão direito numa mensagem.
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; msgId: number } | null>(null);
  // Excluir grupo (Parte 3): dois passos — primeiro clique arma a
  // confirmação, o segundo exclui de verdade.
  const [confirmDeleteGroup, setConfirmDeleteGroup] = useState(false);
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
  const [notifOpen, setNotifOpen] = useState(false);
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
  const [eventsOpen, setEventsOpen] = useState(true);
  // Mensagens de usuários ignorados reveladas (1.0.6).
  const [revealedIgnored, setRevealedIgnored] = useState<Set<number>>(new Set());
  // Campos dos modais dos menus (1.0.6): inicializados ao abrir o modal.
  const [serverSettingsName, setServerSettingsName] = useState("");
  const [serverSettingsIcon, setServerSettingsIcon] = useState("🛡️");
  const [serverSettingsIconUrl, setServerSettingsIconUrl] = useState("");
  const [serverSettingsIconError, setServerSettingsIconError] = useState("");
  const [transferTargetId, setTransferTargetId] = useState("");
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
  const [noteText, setNoteText] = useState("");
  const [friendNickText, setFriendNickText] = useState("");
  const [serverNickText, setServerNickText] = useState("");
  const [pvText, setPvText] = useState("");
  const [pvError, setPvError] = useState("");
  // Task 7 — responder, reações, fixadas, busca, menções.
  const [replyTo, setReplyTo] = useState<{ id: number; senderName: string; text: string } | null>(null);
  const [reactPickerFor, setReactPickerFor] = useState<number | null>(null);
  const [pinnedOpen, setPinnedOpen] = useState(false);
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
  const [chatSearch, setChatSearch] = useState("");
  const [searchResults, setSearchResults] = useState<{ id: number; senderName: string; text: string; image: string | null; time: string; createdAt: string }[] | null>(null);
  const [highlightId, setHighlightId] = useState<number | null>(null);
  const [mentionOpen, setMentionOpen] = useState(false);
  const [mentionCandidates, setMentionCandidates] = useState<string[]>([]);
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
  const [dmListOpen, setDmListOpen] = useState(() => {
    try { const v = localStorage.getItem("finfo_dm_open"); return v === null ? true : v === "1"; } catch { return true; }
  });
  // Seções da coluna esquerda recolhíveis, com o estado lembrado (Task 3).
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
  useEffect(() => { try { localStorage.setItem("finfo_dm_open", dmListOpen ? "1" : "0"); } catch { /* ignore */ } }, [dmListOpen]);
  useEffect(() => { try { localStorage.setItem("finfo_friends_dm_open", friendsDmOpen ? "1" : "0"); } catch { /* ignore */ } }, [friendsDmOpen]);
  const [pvSeen, setPvSeen] = useState<Record<string, number>>(() => {
    try {
      return (JSON.parse(localStorage.getItem("finfo_pv_seen") ?? "{}") ?? {}) as Record<string, number>;
    } catch {
      return {};
    }
  });
  // Task 8 — popover de volume aberto (nome de exibição do participante).
  const [volumeFor, setVolumeFor] = useState<string | null>(null);
  // Task 10 — navegação estilo Discord: Amigos x grupo.
  const [navMode, setNavMode] = useState<"group" | "friends">("group");
  const [friendsTab, setFriendsTab] = useState<"all" | "online" | "pending" | "add">("all");
  const [addFriendName, setAddFriendName] = useState("");
  const [friendsError, setFriendsError] = useState("");
  const [confirmingRemoveFriend, setConfirmingRemoveFriend] = useState<string | null>(null);
  const lastTypingSentRef = useRef(0);
  const chatInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);

  const groups = state?.groups ?? [];
  const group: Group | undefined =
    groups.find((g) => g.id === activeGroupId && g.unlocked) ?? groups.find((g) => g.unlocked) ?? groups[0];
  const room: Group["rooms"][number] | undefined =
    group?.rooms.find((r) => r.id === activeRoomId) ?? group?.rooms[0];
  const self: Member | undefined = group?.members.find((m) => m.isSelf) ?? group?.members[0];
  const profile = state?.profile;
  const allowed = group && room ? canAccessRoom(group, room) : false;

  // Permissões no grupo (Partes 3 e 4): admin = quem tem a tag "Admin"
  // do grupo; editar tags = admin ou permissão concedida pelo admin.
  // Tudo calculado do estado — o servidor revalida em cada ação.
  // 1.0.13: o admin do app (state.isAppAdmin, FINFO_ADMIN_USER_ID) é
  // admin em TODOS os grupos — o bypass do servidor vale nas actions,
  // e a UI precisa mostrar os controles em vez de escondê-los.
  const selfMember = group?.members.find((m) => m.isSelf) ?? null;
  const adminTagId = group?.tags.find((t) => t.name === "Admin")?.id ?? null;
  const amAdmin = Boolean(state?.isAppAdmin) || Boolean(selfMember && adminTagId && selfMember.tagIds.includes(adminTagId));
  const canEditTags = amAdmin || Boolean(selfMember?.canEditTags);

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

  // A confirmação de excluir o grupo desarma quando o menu fecha.
  useEffect(() => {
    if (!groupMenuOpen) setConfirmDeleteGroup(false);
  }, [groupMenuOpen]);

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

  const voice = useVoice(self?.name ?? "Você", self?.pawn ?? "👑", notify, sessionToken, handleCallEndSignal);
  // Seleção do canal de voz segue a sala real (1.0.14): entrar por outro
  // caminho (barra de voz, etc.) também marca o canal como selecionado.
  useEffect(() => {
    if (voice.voiceRoomId) setSelectedVoiceRoomId(voice.voiceRoomId);
  }, [voice.voiceRoomId]);
  useEffect(() => {
    voiceRef.current = voice;
  });
  const inThisRoomVoice = Boolean(room) && voice.voiceRoomId === room?.id;
  const inOtherRoomVoice = Boolean(voice.voiceRoomId) && Boolean(room) && voice.voiceRoomId !== room?.id;
  // Sessões de compartilhamento sem voz da sala de voz atual (1.0.12):
  // Estes hooks ficam ANTES dos early returns abaixo (React #310: um
  // hook depois de um return condicional quebra a ordem dos hooks entre
  // o render de "Carregando" e o render com estado).
  // quem transmite sem entrar na voz aparece na grade da view de voz.
  // 1.0.13: a sala é a da voz, senão a assistida, senão a de texto —
  // trocar de sala de texto não muda de qual sala vêm as sessões.
  const shareRoomId = voice.voiceRoomId ?? voice.spectateRoomId ?? room?.id ?? null;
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
    const iv = window.setInterval(load, 5000);
    return () => {
      alive = false;
      window.clearInterval(iv);
    };
  }, [shareRoomId, sessionToken]);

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

  const messagesQuery = useQuery({
    queryKey: ["messages", room?.id],
    queryFn: () => api.listMessages({ roomId: room?.id ?? "", limit: 200, token: sessionToken ?? "" }),
    enabled: Boolean(room) && allowed,
    refetchInterval: 3000,
  });
  const messages = messagesQuery.data?.messages ?? [];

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
    refetchInterval: 3000,
  });
  // Mensagens fixadas da sala (Task 7).
  const pinnedQuery = useQuery({
    queryKey: ["pinned", room?.id],
    queryFn: () => api.listPinned({ roomId: room?.id ?? "", token: sessionToken ?? "" }),
    enabled: pinnedOpen && Boolean(room),
  });
  // Conversas privadas recentes (Task 6) e amigos (Task 10).
  const pvThreadsQuery = useQuery({
    queryKey: ["pv-threads"],
    queryFn: () => api.listPvThreads({}),
    refetchInterval: 5000,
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
    refetchInterval: 15000,
  });
  // Central de notificações (1.0.6): chamadas e pedidos de transmissão
  // chegam aqui; poll a cada 5s quando logado.
  const notificationsQuery = useQuery({
    queryKey: ["notifications", sessionToken],
    queryFn: () => api.listNotifications({ token: sessionToken ?? "" }),
    enabled: Boolean(sessionToken),
    refetchInterval: 5000,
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
      if (n.kind === "call" && p.callId && p.fromUserId && !shownCallIdsRef.current.has(n.id)) {
        shownCallIdsRef.current.add(n.id);
        setIncomingCall({ callId: p.callId, fromUserId: p.fromUserId, fromName: p.fromName ?? "Alguém", notificationId: n.id });
        break;
      }
    }
  }, [pendingNotifications, sessionToken]);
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
  const voiceContextRoomId = voice.voiceRoomId ?? voice.spectateRoomId ?? room?.id ?? null;
  const presenceQuery = useQuery({
    queryKey: ["voice-participants", voiceContextRoomId],
    queryFn: () => api.voiceParticipants({ roomId: voiceContextRoomId ?? "", token: sessionToken ?? "" }),
    enabled: Boolean(voiceContextRoomId) && !voice.voiceRoomId,
    refetchInterval: 3000,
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
    setClosedScreen({ peerId: sharerId, roomId: voice.voiceRoomId ?? voice.spectateRoomId ?? room.id });
    setStageMinimized(false);
    if (voice.spectating) voice.stopWatching();
  }, [voice.sharing, voice.spectating, voice.stopWatching, voice.voiceRoomId, voice.spectateRoomId, displayedRemoteScreen, remoteSharer, room]);

  // Voltar a assistir: na voz a tela já está fluindo pela conexão (o
  // palco só remonta e o vídeo/áudio voltam); fora da voz, abre a
  // conexão de espectador de novo — na sala assistida (ou na sala da
  // live fechada, se já parei de assistir), não na de texto.
  const watchScreenAgain = useCallback(() => {
    const targetRoomId = voice.voiceRoomId ?? voice.spectateRoomId ?? closedScreen?.roomId ?? room?.id;
    if (!targetRoomId) return;
    setClosedScreen(null);
    if (!voice.voiceRoomId) void voice.watchScreen(targetRoomId);
  }, [room, voice.voiceRoomId, voice.spectateRoomId, voice.watchScreen, closedScreen]);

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
    if (stageMinimized || !stageActive) setTheaterMode(null);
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

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, room?.id]);

  useEffect(() => {
    if (localVideoRef.current && voice.localScreenStream) {
      localVideoRef.current.srcObject = voice.localScreenStream;
      // Não confia só no autoPlay: ao remontar o palco (troca de aba e
      // volta) o vídeo novo pode ficar pausado — play() explícito.
      void localVideoRef.current.play().catch(() => undefined);
    }
  }, [voice.localScreenStream, stageActive, stageMinimized]);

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
  }, [displayedRemoteScreen, stageActive, stageMinimized]);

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
  }, [voice.localScreenStream, displayedRemoteScreen, voice.sharing, stageMinimized]);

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
  }, [screenVolume, screenMuted, displayedRemoteScreen, voice.applyOutputSink, voice.deafened, voice.selectedOutputId, voice.sharing, stageMinimized, stageActive]);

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
  // Tags com groupId explícito (para o modal de Config. do servidor, que
  // pode abrir para um grupo que não é o ativo).
  const createTagForMut = makeMut("createTag", {
    toast: "Tag criada!",
  });
  const toggleTagForMut = makeMut("toggleMemberTag");
  const deleteTagForMut = makeMut("deleteTag", {
    toast: "Tag apagada.",
  });
  const setTagPermissionForMut = makeMut("setTagPermission");
  // Cargos com groupId explícito (1.0.13, item 8 — gestão de cargos em
  // Config. do servidor; as actions já existiam desde a 1.0.9).
  const createRoleForMut = makeMut("createRole", {
    toast: "Cargo criado!",
  });
  const updateRoleForMut = makeMut("updateRole");
  const deleteRoleForMut = makeMut("deleteRole", {
    toast: "Cargo apagado.",
  });
  const reorderRolesForMut = makeMut("reorderRoles");
  const setRolePermissionsForMut = makeMut("setRolePermissions");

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
      const cmd = slashMatch(chatText);
      if (!cmd) throw new Error("Comando não encontrado neste grupo.");
      return api.runAppCommand({
        token: sessionToken ?? "",
        groupId: group.id,
        roomId: room.id,
        commandName: cmd.name,
        options: parseSlashArgs(chatText, cmd),
      });
    },
    onSuccess: () => {
      setChatText("");
      setSlashOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["messages", room?.id] });
    },
    onError: onErr,
  });

  const sendMessageMut = useMutation({
    mutationFn: async () => {
      if (!group || !room) throw new Error("Sala não selecionada.");
      return api.sendMessage({ groupId: group.id, roomId: room.id, text: chatText, image: chatImage, replyTo: replyTo?.id, token: sessionToken ?? "" });
    },
    onSuccess: () => {
      setChatText("");
      setChatImage(null);
      setChatImageName("");
      setReplyTo(null);
      setMentionOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["messages", room?.id] });
    },
    onError: onErr,
  });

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
    mutationFn: (args: { name: string; icon: string; tier: "standard" | "supreme" }) => api.createGroup({ ...args, token: sessionToken ?? "" }),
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
    },
    onError: onErr,
  });

  const regenInviteMut = useMutation({
    mutationFn: () => api.regenerateInvite({ groupId: group?.id ?? "", token: sessionToken ?? "" }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["state"] });
      notify(`Convite anterior revogado! Nova chave: ${res.inviteCode}`);
    },
    onError: onErr,
  });

  const supremeMut = useMutation({
    mutationFn: () => api.upgradeSupreme({ groupId: group?.id ?? "", token: sessionToken ?? "" }),
    onSuccess: (res) => {
      applyState(res.state);
      notify("👑 Grupo Supremo ativado: todos os Powers liberados neste grupo!");
    },
    onError: onErr,
  });

  const saveRoomMut = useMutation({
    mutationFn: (args: { name: string; restricted: boolean; allowedTagIds: string[] }) =>
      api.saveRoom({ groupId: group?.id ?? "", roomId: editingRoomId, ...args, token: sessionToken ?? "" }),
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

  const createTagMut = useMutation({
    mutationFn: (args: { name: string; color: "emerald" | "sky" | "amber" | "rose" | "purple" }) =>
      api.createTag({ groupId: group?.id ?? "", ...args, token: sessionToken ?? "" }),
    onSuccess: (res) => {
      applyState(res.state);
      notify("Tag criada!");
    },
    onError: onErr,
  });

  const toggleTagMut = useMutation({
    mutationFn: (args: { memberId: string; tagId: string }) => api.toggleMemberTag({ groupId: group?.id ?? "", ...args, token: sessionToken ?? "" }),
    onSuccess: (res) => applyState(res.state),
    onError: onErr,
  });

  const deleteTagMut = useMutation({
    mutationFn: (tagId: string) => api.deleteTag({ groupId: group?.id ?? "", tagId, token: sessionToken ?? "" }),
    onSuccess: (res) => {
      applyState(res.state);
      notify("Tag apagada.");
    },
    onError: onErr,
  });

  const setTagPermissionMut = useMutation({
    mutationFn: (args: { memberId: string; canEditTags: boolean }) =>
      api.setTagPermission({ groupId: group?.id ?? "", ...args, token: sessionToken ?? "" }),
    onSuccess: (res) => applyState(res.state),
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

  const deleteGroupMut = useMutation({
    mutationFn: () => api.deleteGroup({ groupId: group?.id ?? "", token: sessionToken ?? "" }),
    onSuccess: (res) => {
      applyState(res.state);
      setActiveGroupId(null);
      setActiveRoomId(null);
      setGroupMenuOpen(false);
      setConfirmDeleteGroup(false);
      notify("Grupo excluído.");
    },
    onError: onErr,
  });

  const buyMagicMut = useMutation({
    mutationFn: (magicId: string) => api.buyMagic({ magicId, token: sessionToken ?? undefined }),
    onSuccess: (res) => {
      applyState(res.state);
      notify("✨ Power adquirido e equipado!");
    },
    onError: onErr,
  });

  const buyAllMut = useMutation({
    mutationFn: () => api.buyAllPowers({ token: sessionToken ?? undefined }),
    onSuccess: (res) => {
      applyState(res.state);
      notify(`🎉 Você comprou ${res.boughtCount} powers por ${res.totalSpent.toLocaleString("pt-BR")} Coins! Agora é só usar os códigos no chat.`);
    },
    onError: onErr,
  });

  const equipMagicMut = useMutation({
    mutationFn: (magicId: string) => api.equipMagic({ magicId, token: sessionToken ?? undefined }),
    onSuccess: (res) => {
      applyState(res.state);
      notify("Power equipado!");
    },
    onError: onErr,
  });

  // Banners animados (1.0.9). O servidor manda o banner equipado em
  // profile.bannerUrl (URL direta, "banner:<id>" do catálogo, ou null sem
  // banner) e equipa via setProfileBanner — é a fonte da verdade. A
  // POSSE também vem do servidor (profile.ownedBanners, tabela
  // owned_banners); o localStorage abaixo só cobre o carregamento
  // inicial, quando o estado ainda não chegou. Os banners NÃO entram no
  // grant dos 100 primeiros (só powers).
  const [localOwnedBanners, setLocalOwnedBanners] = useState<string[]>(() => readStoredIdList("finfo_owned_banners"));
  const [localEquippedBannerId, setLocalEquippedBannerId] = useState<string | null>(() => {
    try {
      return localStorage.getItem("finfo_equipped_banner");
    } catch {
      return null;
    }
  });
  // Fonte da verdade: o servidor. Sem estado (ou sem a lista), cai para
  // o localStorage — que o servidor também alimenta a cada compra.
  const ownedBanners = profile ? (profile.ownedBanners ?? localOwnedBanners) : localOwnedBanners;
  // Valor bruto do banner equipado (URL, "banner:<id>" ou null) e o id
  // puro do catálogo, para o estado "Equipado" dos cartões da loja.
  const equippedBannerRaw = profile ? profile.bannerUrl : localEquippedBannerId;
  const equippedBannerId = bannerIdFromValue(equippedBannerRaw);

  // Compra (1.0.9): action real do servidor (buyBanner — 5.000 Coins,
  // posse por usuário em owned_banners). Enquanto COINS_PAUSED, o botão
  // nem dispara; o erro, se houver, aparece no toast padrão (onErr).
  // Exceção (1.0.11): para o admin do app o servidor concede de graça,
  // sem Coins e sem o bloqueio — o botão da loja vira "Liberado".
  // api.buyBanner é tipado pelo proxy genérico (api.ts) a partir da
  // action do servidor — sem cast.
  const buyBannerMut = useMutation({
    mutationFn: (bannerId: string) => api.buyBanner({ bannerId, token: sessionToken ?? undefined }),
    onSuccess: (res, bannerId) => {
      applyState(res.state);
      setLocalOwnedBanners((prev) => {
        const next = prev.includes(bannerId) ? prev : [...prev, bannerId];
        writeStoredIdList("finfo_owned_banners", next);
        return next;
      });
      equipBannerMut.mutate(bannerId);
      // 1.0.14: banners grátis para todos — sempre "liberado".
      notify("🖼️ Banner liberado e equipado! Ele já aparece no topo do seu perfil.");
    },
    onError: onErr,
  });

  // Equipar usa a action REAL do servidor (setProfileBanner): grava
  // "banner:<id>" em users.bannerUrl. Desde a 1.0.14 todos os banners
  // do catálogo são de todos (posse virtual); URL direta / data URL
  // continua livre.
  const equipBannerMut = useMutation({
    mutationFn: (bannerId: string) => api.setProfileBanner({ bannerUrl: `banner:${bannerId}`, token: sessionToken ?? undefined }),
    onSuccess: (res, bannerId) => {
      applyState(res.state);
      setLocalEquippedBannerId(`banner:${bannerId}`);
      try {
        localStorage.setItem("finfo_equipped_banner", `banner:${bannerId}`);
      } catch {
        /* ignore */
      }
      notify("🖼️ Banner equipado! Ele já aparece no topo do seu perfil.");
    },
    onError: onErr,
  });

  const updateNickMut = useMutation({
    mutationFn: (args: { nickCode: string; statusText: string; pawnFx: "none" | "purple" | "pink" | "blueman" | "gold" | "allpowers" | "everypower"; avatarUrl: string }) => api.updateNickStyle({ ...args, token: sessionToken ?? undefined }),
    onSuccess: (res) => {
      applyState(res.state);
      notify("🎨 Nick salvo! Seu estilo já está valendo no chat e na lista de membros.");
    },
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

  const themeMut = useMutation({
    mutationFn: (theme: "dark" | "graphite" | "nebula") => api.setTheme({ theme }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["state"] }),
    onError: onErr,
  });

  const pvQuery = useQuery({
    queryKey: ["pv", pvTarget?.id],
    queryFn: () => api.listPv({ peerId: pvTarget?.id ?? "", token: sessionToken ?? undefined }),
    enabled: Boolean(pvTarget),
    refetchInterval: 3000,
  });

  const sendPvMut = useMutation({
    mutationFn: async () => api.sendPv({ peerId: pvTarget?.id ?? "", text: pvText, image: pvImage, replyTo: pvReplyTo?.id, token: sessionToken ?? undefined }),
    onSuccess: () => {
      setPvText("");
      setPvImage(null);
      setPvImageName("");
      setPvReplyTo(null);
      void queryClient.invalidateQueries({ queryKey: ["pv", pvTarget?.id] });
      void queryClient.invalidateQueries({ queryKey: ["pv-threads"] });
    },
    onError: onErr,
  });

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
  const jumpToMessage = useCallback((id: number) => {
    setHighlightId(id);
    document.getElementById(`msg-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    window.setTimeout(() => setHighlightId((cur) => (cur === id ? null : cur)), 2500);
  }, []);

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
    if (pvTarget && last) markPvSeen(pvTarget.id, last.id);
  }, [pvTarget, pvQuery.data, markPvSeen]);

  // Abre o PV com um membro do grupo ou com um amigo (conta). Para amigos,
  // o peerId é o id da conta; o painel do PV aceita os dois.
  const openPv = useCallback((target: Member) => {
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
      return { id: peerId, name: peerName, pawn: "👤", magic: null, isSelf: false, tagIds: [], roleIds: [], highestRoleColor: null, temporary: false, userId: null, canEditTags: false, powersFree: false, bannerUrl: null, avatarUrl: null, presence: null, verificationCode: null, note: null, friendNickname: null, baseName: peerName };
    },
    [group],
  );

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
  const canEditTagsOf = useCallback((g: Group | undefined): boolean => {
    if (!g) return Boolean(state?.isAppAdmin);
    return Boolean(state?.isAppAdmin) || Boolean(g.isAdmin) || Boolean(g.members.find((m) => m.isSelf)?.canEditTags);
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
    setServerSettingsGroup(g);
    setServerSettingsTab("overview");
    setServerSettingsName(g.name);
    setServerSettingsIcon(g.icon);
    setServerSettingsIconUrl(isImageIcon(g.icon) ? g.icon : "");
    setServerSettingsIconError("");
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
    if (file.size > 5 * 1024 * 1024) {
      setServerSettingsIconError("Imagem muito grande: use uma foto ou GIF de até 5 MB.");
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
    setEventRoomId(room?.id ?? g.rooms[0]?.id ?? "");
    setEventWhen("");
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
        if (voiceRef.current?.voiceRoomId !== roomId) {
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
          if (voiceRef.current?.voiceRoomId === p.roomId) await voiceRef.current?.startShare();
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

  const powersQuery = useQuery({
    queryKey: ["powers-catalog"],
    queryFn: () => api.getPowersCatalog({}),
  });

  const selectGroup = (g: Group) => {
    setGroupMenuOpen(false);
    if (!g.unlocked) {
      setInvitePrefill(g.inviteCode);
      setModal("invite");
      notify(`O grupo "${g.name}" é privado. Valide o convite para entrar.`);
      return;
    }
    setActiveGroupId(g.id);
    setActiveRoomId(g.rooms[0]?.id ?? null);
  };

  const copyInvite = () => {
    if (!group) return;
    void navigator.clipboard?.writeText(group.inviteCode).catch(() => undefined);
    notify(`Convite copiado: ${group.inviteCode}`);
  };

  // Link de convite (estilo Discord): a origem é a do próprio app, sem
  // domínio fixo — funciona no site hospedado e no app de desktop.
  const copyInviteLink = () => {
    if (!group) return;
    const url = `${window.location.origin}/invite/${group.inviteCode}`;
    void navigator.clipboard?.writeText(url).catch(() => undefined);
    notify("Link de convite copiado");
  };

  const triggerReaction = (emoji: string) => {
    const id = Date.now() + Math.random();
    setReactions((r) => [...r, { id, emoji, left: 20 + Math.random() * 60 }]);
    window.setTimeout(() => setReactions((r) => r.filter((x) => x.id !== id)), 1500);
  };

  // Chat composer: insert a power code, or apply a # modifier to the last
  // smilie code already typed (creating (smile#mod) when there is none).
  const insertChatCode = (code: string) => {
    setChatText((t) => (t ? `${t} ${code} ` : `${code} `));
    setChatError("");
    chatInputRef.current?.focus();
  };
  const applyChatModifier = (mod: string) => {
    setChatText((t) => {
      const re = /\(([^()]*)\)/g;
      let last: RegExpExecArray | null = null;
      let m: RegExpExecArray | null;
      while ((m = re.exec(t)) !== null) last = m;
      if (!last) return t ? `${t} (smile#${mod}) ` : `(smile#${mod}) `;
      const inner = last[1] ?? "";
      if (inner.split("#").slice(1).includes(mod)) return t;
      const replaced = `(${inner}#${mod})`;
      return `${t.slice(0, last.index)}${replaced}${t.slice(last.index + last[0].length)} `;
    });
    setChatError("");
    chatInputRef.current?.focus();
  };

  // Hooks SEMPRE antes dos early returns abaixo: o React exige a mesma
  // ordem de hooks em todo render. Estes três useCallbacks ficavam depois
  // dos returns (tela de login / "Verificando..." / sem grupos) e quebravam
  // o app com o erro #310 ("Rendered more hooks than during the previous
  // render") assim que o usuário logado chegava à tela principal.
  const doChatSearch = useCallback(async () => {
    if (!room || !chatSearch.trim()) return;
    try {
      const res = await api.searchMessages({ roomId: room.id, query: chatSearch.trim(), token: sessionToken ?? "" });
      setSearchResults(res.messages);
    } catch (e) {
      onErr(e);
    }
  }, [room, chatSearch]);

  // Menções @ (Task 7): insere "@Nome " no lugar do "@..." digitado.
  const insertMention = useCallback((name: string) => {
    const pos = chatInputRef.current?.selectionStart ?? chatText.length;
    const before = chatText.slice(0, pos);
    const after = chatText.slice(pos);
    setChatText(before.replace(/@[^@]{0,40}$/, `@${name} `) + after);
    setMentionOpen(false);
    chatInputRef.current?.focus();
  }, [chatText]);

  // Anexar print (Task 1): arquivo ou Ctrl+V, com redução antes de enviar.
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
    const g = state?.groups.find((x) => x.inviteCode.toUpperCase() === (pendingInvite ?? "").toUpperCase());
    if (!g) return;
    setActiveGroupId(g.id);
    setActiveRoomId(g.rooms[0]?.id ?? null);
    clearPendingInvite();
  };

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
    const alreadyMember = state?.groups.find((g) => g.inviteCode.toUpperCase() === pendingInvite.toUpperCase());
    return (
      <div data-theme={profile?.theme ?? "dark"} className="h-screen min-w-[1180px] bg-[var(--bg)] text-[var(--text)] flex items-center justify-center p-6 overflow-y-auto">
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
      <div data-theme={profile.theme} className="h-screen min-w-[1180px] bg-[var(--bg)] text-[var(--text)] flex items-center justify-center p-6 overflow-y-auto">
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
        return { key: p.peerId, src: voiceAvatarSrc(pm?.avatarUrl ?? null, pm?.userId ?? p.userId ?? p.peerId, p.pawn), pawn: p.pawn };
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
  const voiceViewRoomId = voice.voiceRoomId ?? voice.spectateRoomId ?? room?.id ?? "";
  const voiceGridParticipants = voice.voiceRoomId
    ? voice.participants
    : (group.rooms.find((r) => r.id === voiceViewRoomId)?.voice ?? []);
  const gridShareOnly = shareSessions.filter((ss) => !voiceGridParticipants.some((pp) => pp.peerId === ss.peerId));
  // Quem está transmitindo agora (mockup Clean: "Tela do Magri ao vivo"
  // no cabeçalho da view de voz) — na voz ou só compartilhando.
  const liveSharer = voiceGridParticipants.find((pp) => pp.sharing) ?? null;
  const liveShareOnly = gridShareOnly.find((ss) => ss.kind === "screen") ?? null;

  // Powers usable in this chat: the ones the user owns — in a Supreme group,
  // every power in the catalog is active.
  const catalogPowers = powersQuery.data?.powers ?? [];
  const ownedPowerSet = new Set(state.ownedMagics);
  const usablePowers = group.isSupreme ? catalogPowers : catalogPowers.filter((p) => ownedPowerSet.has(p.id));
  const allPowersUnlocked = group.isSupreme || (state.collections.find((c) => c.id === "allpowers")?.unlocked ?? false);
  const ownedModifiers = Object.entries(MODIFIER_POWERS).filter(([, pid]) => group.isSupreme || ownedPowerSet.has(pid));
  const hatFxPawns = usablePowers.filter((p) => p.category === "Efeitos FX");
  const memberBaseNames = group.members.map((m) => baseMemberName(m.name));
  const selfBase = baseMemberName(account.displayName);

  // Linha de conversa privada (Task 6): usada na coluna de Amigos e na
  // coluna do grupo — última mensagem + indicador de mensagem nova.
  const dmThreads = pvThreadsQuery.data?.threads ?? [];

  // Lista de membros agrupada (Task 3): quem está na voz no topo, offline
  // atrás de um toggle, agrupado pela primeira tag de cada membro.
  const memberInVoice = (m: (typeof group.members)[number]) =>
    roomParticipants.some((p) => p.displayName === m.name) || (m.isSelf && inThisRoomVoice);
  const byName = (a: (typeof group.members)[number], b: (typeof group.members)[number]) => a.name.localeCompare(b.name);
  const onlineMembers = [...group.members].sort(byName).filter((m) => memberInVoice(m));
  // 1.0.12 (12b): o próprio usuário está sempre online enquanto usa o
  // app — ele nunca aparece como Offline na própria lista. Quem tem
  // Rich Presence (jogando) também está online, mesmo fora da voz.
  const availableMembers = [...group.members].sort(byName).filter((m) => !memberInVoice(m) && (m.isSelf || Boolean(m.presence)));
  const offlineMembers = [...group.members].sort(byName).filter((m) => !memberInVoice(m) && !m.isSelf && !m.presence);
  // Lista de membros por cargo (1.0.9, estilo Discord): quem está na voz no
  // topo; o resto atrás de um toggle, agrupado pelo cargo mais alto, com
  // cabeçalho de cargo + contagem. Cargo mais alto = primeiro cargo do
  // membro na ordem de group.roles (position menor = mais alto, já
  // ordenado pelo servidor). `hoist` separa por cargo: cargos com hoist
  // ganham seção própria; sem hoist, o membro cai na seção geral. Sem
  // cargos no estado (compat), agrupa pela primeira tag, como antes.
  const offlineShown = offlineOpen ?? onlineMembers.length === 0;
  const offlineGroups = (() => {
    type OfflineMember = (typeof offlineMembers)[number];
    type Section = { key: string; title: string; colorHex: string | null; members: OfflineMember[] };
    const roles = group.roles ?? [];
    const useRoles = roles.length > 0;
    const sections: Section[] = [];
    const byKey = new Map<string, Section>();
    const push = (key: string, title: string, colorHex: string | null, m: OfflineMember) => {
      let sec = byKey.get(key);
      if (!sec) {
        sec = { key, title, colorHex, members: [] };
        byKey.set(key, sec);
        sections.push(sec);
      }
      sec.members.push(m);
    };
    let generalHasRole = false;
    for (const m of offlineMembers) {
      if (useRoles) {
        const role = roles.find((r) => m.roleIds.includes(r.id)) ?? null;
        if (role && role.hoist) {
          push(`role:${role.id}`, role.name, role.color, m);
        } else {
          if (role) generalHasRole = true;
          push("general", "Geral", null, m);
        }
      } else {
        const role = highestRoleOf(m, group.tags);
        if (role) {
          push(`role:${role.id}`, role.name, memberRoleColorHex(m, group.tags), m);
        } else {
          push("general", "Sem cargo", null, m);
        }
      }
    }
    // Seções de cargo na ordem dos cargos/tags; a seção geral por último.
    const orderSource = useRoles ? roles : group.tags;
    const order = new Map<string, number>(orderSource.map((t, i) => [`role:${t.id}`, i] as [string, number]));
    sections.sort((a, b) => (a.key === "general" ? 1 : b.key === "general" ? -1 : (order.get(a.key) ?? 0) - (order.get(b.key) ?? 0)));
    // O título da seção geral depende do conteúdo (só "Sem cargo" quando
    // ninguém nela tem cargo).
    const general = sections.find((s) => s.key === "general");
    if (general) general.title = generalHasRole ? "Geral" : "Sem cargo";
    return sections;
  })();
  // Linha de membro enxuta: peão + nome + tags pequenas; ações (editar,
  // tags, PV) aparecem no hover/foco, não o tempo todo.
  const renderMemberRow = (m: (typeof group.members)[number], inVoice: boolean) => {
    const mMagic = m.isSelf ? profile.equippedMagic : m.magic;
    const mDisplay = displayNameOf(m);
    // Banner equipado do usuário: o próprio usa profile.bannerUrl (URL
    // direta ou "banner:<id>"); os outros trazem bannerUrl no loadState
    // (1.0.9, users.banner_url da conta dona da linha).
    const memberBannerId = m.isSelf
      ? (profile.bannerUrl ?? null)
      : ((m as { bannerId?: string | null }).bannerId ?? (m as { bannerUrl?: string | null }).bannerUrl ?? null);
    return (
      <div
        key={m.id}
        className="group relative px-2 py-1.5 rounded-lg hover:bg-white/5 overflow-hidden"
        onMouseEnter={(e) => scheduleHoverCard(m, e.currentTarget)}
        onMouseLeave={() => scheduleHoverClose()}
        onContextMenu={(e) => {
          e.preventDefault();
          openUserMenu(m, e.clientX, e.clientY, group.id);
        }}
      >
        {/* Banner animado do usuário (1.0.9): aparece atrás da linha no
            hover. Sem banner equipado, nada é renderizado. */}
        {memberBannerId && (
          <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none" aria-hidden="true">
            <ProfileBanner bannerId={memberBannerId} className="absolute inset-0 w-full h-full object-cover opacity-45" />
          </div>
        )}
        <div className="relative flex items-center gap-2">
        {/* Avatar redondo (1.0.15, igual ao Discord) com a bolinha de
            status sobreposta no canto inferior direito. Validado no
            Discord ao vivo: offline NÃO tem ponto; online/na voz tem
            ponto verde. Membro offline fica com o nome apagado e o
            avatar dessaturado. */}
        <span className={`relative shrink-0 ${!inVoice && !m.isSelf && !m.presence ? "grayscale" : ""}`}>
          {m.isSelf ? (
            <PawnBadge pawn={m.pawn} nickCode={profile.nickCode} pawnFx={profile.pawnFx} avatarUrl={profile.avatarUrl} userId={m.userId} round />
          ) : (
            <PawnBadge pawn={m.pawn} nickCode={(m as { nickCode?: string | null }).nickCode ?? null} pawnFx={(m as { pawnFx?: string | null }).pawnFx ?? null} avatarUrl={m.avatarUrl} userId={m.userId} round />
          )}
          {(inVoice || m.isSelf || m.presence) && (
            <span
              className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-[var(--surface)] bg-[var(--accent)]"
              title={inVoice ? "Na voz agora" : m.isSelf || m.presence ? "Online" : "Offline"}
            />
          )}
        </span>
        <div className={`min-w-0 flex-1 ${!inVoice && !m.isSelf && !m.presence ? "opacity-60" : ""}`}>
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={() => { clearHoverCard(); setProfileMember(m); }} title={`Ver perfil de ${mDisplay}`} className="min-w-0 flex-1 overflow-hidden hover:underline underline-offset-2 text-left">
              {/* Nome com tema (1.0.9): glow/cor/gradiente do nick, senão
                  classe do power equipado, senão cor do cargo mais alto. */}
              <MemberName
                user={{
                  name: mDisplay,
                  nickCode: m.isSelf ? profile.nickCode : ((m as { nickCode?: string | null }).nickCode ?? null),
                  magic: mMagic,
                  highestRoleColor: m.highestRoleColor,
                  tagColor: highestNonVipRoleColor(m, group.roles, group.tags),
                  isSupreme: group.isSupreme,
                  lifetimeActive: profile.lifetimeActive,
                  bannerUrl: memberBannerId,
                }}
                className="block text-xs font-bold truncate"
                frameClassName="w-full"
              />
            </button>
            {/* Selos inline (1.0.15, igual ao Discord): Admin/VIP ao lado
                do nome, não numa linha separada embaixo. */}
            {m.tagIds.length > 0 && (
              <span className="flex gap-1 shrink-0 overflow-hidden">
                {m.tagIds.map((tid) => {
                  const t = group.tags.find((x) => x.id === tid);
                  if (!t) return null;
                  return (
                    <span key={tid} className={`text-[9px] px-1 py-px rounded border shrink-0 ${TAG_STYLES[t.color] ?? TAG_STYLES.sky}`}>
                      {t.name}
                    </span>
                  );
                })}
              </span>
            )}
            {inVoice && (
              <span className="shrink-0 inline-flex items-center justify-center text-[var(--accent)]" title="Na voz">
                <MicIcon className="w-3 h-3" />
              </span>
            )}
          </div>
          {inVoice && (
            <p className="text-[11px] text-[#BFE97A]/90 truncate" title={`Na voz — ${stageRoomName}`}>
              Na voz — {stageRoomName}
            </p>
          )}
          {!inVoice && m.isSelf && (
            <p className="text-[11px] text-[#BFE97A]/90 truncate">Online</p>
          )}
          {m.isSelf && profile.statusText && <p className="text-[11px] text-[var(--dim)] italic truncate"><StyledStatus raw={profile.statusText} /></p>}
          {m.presence && (
            <p className="text-[11px] text-[#BFE97A]/90 truncate" title={`Jogando ${m.presence.name}`}>
              🎮 Jogando {m.presence.name}
              {m.presence.details ? ` — ${m.presence.details}` : ""}
              {m.presence.state ? ` (${m.presence.state})` : ""}
            </p>
          )}
        </div>
        <div className="flex items-center gap-0.5 shrink-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
          {m.isSelf && (
            <button type="button" onClick={() => openSettings("account")} title="Alterar nome de exibição" aria-label="Alterar seu nome de exibição" className="bg-[var(--surface-3)] border border-[var(--border)] px-1.5 py-1 rounded text-[11px] hover:bg-white/10">
              ✏️
            </button>
          )}
          <button type="button" onClick={() => setModal("tags")} title="Gerenciar Tags" aria-label={`Gerenciar tags de ${m.name}`} className="bg-[var(--surface-3)] border border-[var(--border)] px-1.5 py-1 rounded text-[11px] hover:bg-white/10">
            🏷️
          </button>
          {!m.isSelf && (
            <>
              {friendStateFor(m.userId) === "none" && (
                <button
                  type="button"
                  onClick={() => {
                    if (m.userId) sendFriendRequestByIdMut.mutate(m.userId);
                  }}
                  disabled={sendFriendRequestByIdMut.isPending}
                  title={`Adicionar ${m.name} como amigo`}
                  aria-label={`Adicionar ${m.name} como amigo`}
                  className="bg-[var(--surface-3)] border border-[var(--border)] px-1.5 py-1 rounded text-[11px] hover:bg-white/10 disabled:opacity-50"
                >
                  ➕
                </button>
              )}
              <button type="button" onClick={() => openPv(m)} title="Chat Privado (PV)" aria-label={`Chat privado com ${m.name}`} className="bg-[var(--surface-3)] border border-[var(--border)] px-1.5 py-1 rounded text-[11px] hover:bg-white/10">
                💬
              </button>
            </>
          )}
        </div>
        </div>
      </div>
    );
  };
  const renderDmThread = (t: (typeof dmThreads)[number]) => {
    const unread = t.lastId > (pvSeen[t.peerId] ?? 0);
    // Nome exibido (1.0.6): apelido de amigo quando há linha de membro
    // com ele, senão o nome do amigo/conta.
    const threadMember = groups.flatMap((g) => g.members).find((m) => m.id === t.peerId || m.userId === t.peerId) ?? null;
    const threadFriend = friendsQuery.data?.friends.find((f) => f.userId === t.peerId) ?? null;
    const threadName = threadMember ? displayNameOf(threadMember) : (threadFriend?.displayName ?? t.peerName);
    return (
      <button
        key={t.peerId}
        type="button"
        onClick={() => openPv(memberForPeer(t.peerId, t.peerName))}
        className="w-full text-left px-2.5 py-2 rounded-lg bg-[var(--surface-2)] border border-[var(--border)] hover:bg-white/5"
      >
        <span className="flex items-center gap-2">
          <span className="w-6 h-6 rounded-full bg-[var(--surface-3)] flex items-center justify-center text-xs shrink-0">💬</span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 text-xs font-bold truncate">
              {threadName}
              {unread && <span className="w-2 h-2 rounded-full bg-[var(--accent)] shrink-0" title="Mensagem nova" />}
            </span>
            <span className="block text-[11px] text-[var(--dim)] truncate">{t.lastText}</span>
          </span>
          <span className="text-[10px] text-[var(--muted)] mono shrink-0">{formatMessageTime(t.lastAt, "")}</span>
        </span>
      </button>
    );
  };

  // Botão de grupo no trilho (1.0.6): bolinha de não lido, selo de
  // silenciado e botão direito para o menu do servidor.
  const renderRailGroupButton = (g: Group) => {
    const unread = groupHasUnread(g);
    const muted = isGroupMuted(g);
    return (
      <button
        key={g.id}
        type="button"
        onClick={() => {
          setNavMode("group");
          selectGroup(g);
          setView("arena");
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          setGroupMenu({ x: e.clientX, y: e.clientY, group: g });
        }}
        title={g.name}
        aria-label={`Abrir grupo ${g.name}`}
        className={`relative w-12 h-12 rounded-2xl flex items-center justify-center text-xl transition-all hover:rounded-xl ${
          g.id === group.id ? "bg-white text-zinc-950 font-bold rounded-xl ring-2 ring-[var(--accent)]" : "bg-[var(--surface-2)] hover:bg-white/10"
        }`}
      >
        <GroupIcon icon={g.icon} imgClassName="w-9 h-9 rounded-xl object-cover" />
        {unread && <span className="absolute -left-1 top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-white ring-2 ring-black/60" title="Mensagens não lidas" />}
        {muted && <span className="absolute -bottom-0.5 -right-0.5 text-[10px] leading-none" title="Servidor silenciado">🔇</span>}
      </button>
    );
  };

  // Botão de sala de texto (1.0.6): bolinha de não lido (some em sala
  // silenciada), botão direito para o menu da sala, marcar como lida
  // ao abrir a sala.
  const renderTextRoomButton = (r: Group["rooms"][number]) => {
    const rAllowed = canAccessRoom(group, r);
    const isCurrent = r.id === room.id;
    const unread = Boolean(r.unread && !r.muted);
    return (
      <button
        key={r.id}
        type="button"
        onClick={() => {
          setActiveRoomId(r.id);
          if (r.unread) markRoomReadMut.mutate({ roomId: r.id });
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          setRoomMenu({ x: e.clientX, y: e.clientY, room: r, group });
        }}
        className={`w-full text-left px-3 py-1.5 rounded-lg text-sm flex items-center gap-2 transition ${isCurrent ? "bg-[var(--border)] text-white font-semibold" : "text-[var(--dim)] hover:bg-white/5 hover:text-white"}`}
      >
        <span className="text-[var(--dim)]">{r.restricted ? (rAllowed ? "🔓" : "🔒") : "#"}</span>
        <span className="truncate flex-1">{r.name}</span>
        {r.muted && <span className="text-[10px] shrink-0" title="Sala silenciada">🔇</span>}
        {unread && <span className="w-2 h-2 rounded-full shrink-0 bg-[var(--accent)]" title="Mensagens não lidas" />}
      </button>
    );
  };

  // Faixa de voz (1.0.12): usada no chat e na view "Voz & Tela". `labeled`
  // mostra os botões com texto (Mudo / Ensurdecer / Compartilhar tela /
  // Vídeo / Sair da voz), como no mockup Clean. O botão "Transmitir tela"
  // aparece rotulado ANTES de entrar na voz e transmite sem voz (sessão
  // de compartilhamento) quando o SFU está configurado.
  const renderVoiceBar = (vRoomId: string, labeled: boolean) => {
    const vInVoice = voice.voiceRoomId === vRoomId;
    const vParticipants = vInVoice
      ? voice.participants
      : (group.rooms.find((r) => r.id === vRoomId)?.voice ?? []);
    return (
      <>
              {/* Linked voice bar */}
              {allowed && (
                <div className="rounded-xl p-2.5 border border-[var(--border)] bg-black/40 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 flex-wrap min-w-0">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${vInVoice ? "bg-[var(--accent)] animate-pulse" : "bg-zinc-500"}`} title={vInVoice ? "Você está na voz desta sala" : "Voz desta sala"} />
                    <div className="flex items-center gap-2 flex-wrap">
                      {vParticipants.length === 0 ? (
                        <span className="text-xs text-[var(--muted)]">Ninguém na chamada ainda</span>
                      ) : (
                        vParticipants.map((p) => {
                          const isMe = p.peerId === voice.peerId;
                          const speakingNow = vInVoice && voice.speaking.has(p.peerId) && !p.muted;
                          const pMember = isMe ? null : memberForParticipant(p);
                          const pName = pMember ? displayNameOf(pMember) : p.displayName;
                          return (
                            <div
                              key={p.peerId}
                              className="relative flex items-center gap-1.5 px-2 py-1 rounded-full bg-[var(--surface-2)] border border-[var(--border)] text-xs"
                              onContextMenu={(e) => {
                                e.preventDefault();
                                if (pMember) openUserMenu(pMember, e.clientX, e.clientY, group.id);
                              }}
                            >
                              {(() => {
                                // Miniatura da voz (1.0.15): foto do membro
                                // ou própria, senão avatar padrão por id
                                // quando o peão é o fallback 👤.
                                const vSrc = voiceAvatarSrc(isMe ? profile.avatarUrl : (pMember?.avatarUrl ?? null), isMe ? account.id : (pMember?.userId ?? p.userId ?? p.peerId), p.pawn);
                                return vSrc ? (
                                  <img src={vSrc} alt="" className={`w-5 h-5 rounded-full object-cover shrink-0 ${speakingNow ? "speaking-ring" : ""}`} />
                                ) : (
                                  <span className={`w-5 h-5 rounded-full bg-[var(--surface-3)] flex items-center justify-center text-[11px] ${speakingNow ? "speaking-ring" : ""}`}>{p.pawn}</span>
                                );
                              })()}
                              <button
                                type="button"
                                onClick={() => {
                                  if (pMember) setProfileMember(pMember);
                                }}
                                title={`Ver perfil de ${pName}`}
                                className="font-medium hover:underline underline-offset-2"
                              >
                                {isMe ? "Você" : pName.split(" ")[0]}
                              </button>
                              {p.sharing && <span className="text-[10px] text-[#BFE97A]">🖥️ ao vivo</span>}
                              {/* Fechei a live só para mim: o transmissor
                                  continua ao vivo — este botão volta a
                                  assistir (na voz o palco remonta; fora
                                  dela, abre a conexão de espectador). */}
                              {p.sharing && closedScreen?.peerId === p.peerId && (
                                <button
                                  type="button"
                                  onClick={watchScreenAgain}
                                  title="Voltar a assistir à transmissão desta pessoa"
                                  aria-label="Assistir transmissão"
                                  className="px-1.5 py-0.5 rounded bg-[var(--accent)] hover:opacity-90 text-[var(--accent-ink)] text-[10px] font-bold shrink-0"
                                >
                                  ▶ Assistir transmissão
                                </button>
                              )}
                              {p.muted && (
                                <span className="shrink-0 inline-flex items-center justify-center text-rose-400" title="Microfone mutado">
                                  <MicOffIcon className="w-3 h-3" />
                                </span>
                              )}
                              {!isMe && vInVoice && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => setVolumeFor(volumeFor === p.displayName ? null : p.displayName)}
                                    title={`Volume de ${p.displayName} (0–200%)`}
                                    aria-label={`Volume de ${p.displayName}`}
                                    className="px-1 rounded hover:bg-white/10"
                                  >
                                    {(voice.peerMuted[p.displayName] ?? false) ? "🔇" : "🔊"}
                                  </button>
                                  {volumeFor === p.displayName && (
                                    <div className="absolute left-0 top-full mt-1.5 z-40 w-56 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-2)] shadow-2xl p-3">
                                      <p className="text-xs font-bold truncate">🔊 {p.displayName}</p>
                                      <p className="text-[11px] text-[var(--dim)] mt-0.5">
                                        Volume só desta pessoa: {voice.peerVolumes[p.displayName] ?? 100}% (100% = normal; até 200% amplifica).
                                      </p>
                                      <input
                                        type="range"
                                        min={0}
                                        max={200}
                                        step={5}
                                        value={voice.peerVolumes[p.displayName] ?? 100}
                                        onChange={(e) => voice.setPeerVolume(p.displayName, Number(e.target.value))}
                                        aria-label={`Volume de ${p.displayName}`}
                                        className="w-full mt-2"
                                      />
                                      <div className="flex items-center justify-between gap-2 mt-1.5">
                                        <button
                                          type="button"
                                          onClick={() => voice.togglePeerMute(p.displayName)}
                                          className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-[11px] font-semibold text-left"
                                        >
                                          {(voice.peerMuted[p.displayName] ?? false) ? "🔇 Silenciado — clicar para ouvir" : "🔊 Silenciar só esta pessoa"}
                                        </button>
                                        <button type="button" onClick={() => setVolumeFor(null)} className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-[11px] shrink-0">
                                          Fechar
                                        </button>
                                      </div>
                                    </div>
                                  )}
                                </>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                    {!vInVoice ? (
                      <>
                        <button
                          type="button"
                          onClick={() => void voice.join(vRoomId)}
                          disabled={voice.joining}
                          title="Entrar na voz desta sala — o navegador vai pedir permissão para usar o microfone"
                          className="px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:opacity-90 text-[var(--accent-ink)] font-bold text-xs flex items-center gap-1.5 transition disabled:opacity-50"
                        >
                          {voice.joining ? "🎙️ Entrando…" : "🎙️ Entrar"}
                        </button>
                        <button
                          type="button"
                          onClick={() => void voice.toggleShare(vRoomId)}
                          disabled={voice.joining}
                          title="Transmitir a tela desta sala sem entrar na voz (sessão de compartilhamento — o SFU precisa estar configurado)"
                          aria-label="Transmitir tela sem entrar na voz"
                          className="px-3 py-1.5 rounded-lg bg-[var(--surface-2)] border border-[var(--border)] hover:bg-white/10 text-[var(--text)] font-bold text-xs flex items-center gap-1.5 transition disabled:opacity-50"
                        >
                          🖥️ Transmitir tela
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={voice.toggleMute}
                          title={voice.muted ? "Microfone mutado — clique para ativar (Ctrl+M)" : "Silenciar microfone (Ctrl+M)"}
                          aria-label={voice.muted ? "Ativar microfone" : "Silenciar microfone"}
                          className={`px-2 py-1.5 rounded-lg text-xs font-medium border ${voice.muted ? "bg-rose-500/20 text-rose-300 border-rose-500/30" : "bg-[var(--surface-2)] border-[var(--border)]"}`}
                        >
                          {voice.muted ? "🔇" : "🎙️"}{labeled ? " Mudo" : ""}
                        </button>
                        <button
                          type="button"
                          onClick={voice.toggleDeafen}
                          title={voice.deafened ? "Ensurdecido — clique para voltar a ouvir" : "Ensurdecer (não ouvir ninguém)"}
                          aria-label={voice.deafened ? "Voltar a ouvir" : "Ensurdecer"}
                          className={`px-2 py-1.5 rounded-lg text-xs font-medium border ${voice.deafened ? "bg-rose-500/20 text-rose-300 border-rose-500/30" : "bg-[var(--surface-2)] border-[var(--border)]"}`}
                        >
                          {voice.deafened ? "🔕" : "🔊"}{labeled ? " Ensurdecer" : ""}
                        </button>
                        <button
                          type="button"
                          onClick={() => void voice.toggleShare(vRoomId)}
                          title={voice.sharing ? `Transmitindo tela${voice.shareQuality ? ` · ${voice.shareQuality.tier}${voice.shareQuality.rttMs != null ? ` · ${voice.shareQuality.rttMs} ms` : ""}` : ""} — clique para encerrar` : "Transmitir tela (Ctrl+Shift+S) — no navegador, escolha a tela inteira ou só a janela do jogo; no app, escolha no seletor"}
                          aria-label={voice.sharing ? "Encerrar transmissão de tela" : "Transmitir tela"}
                          className={`px-2 py-1.5 rounded-lg text-xs font-medium border ${voice.sharing ? "bg-[var(--accent)]/15 text-[#BFE97A] border-[var(--accent)]/40" : "bg-[var(--surface-2)] border-[var(--border)]"}`}
                        >
                          {labeled ? (voice.sharing ? "🖥️ Parar tela" : "🖥️ Compartilhar tela") : "🖥️"}
                        </button>
                        <button
                          type="button"
                          onClick={() => void voice.toggleVideo(vRoomId)}
                          title={voice.videoOn ? "Câmera ligada — clique para desligar" : "Ligar a câmera (vídeo pelo SFU LiveKit)"}
                          aria-label={voice.videoOn ? "Desligar câmera" : "Ligar câmera"}
                          className={`px-2 py-1.5 rounded-lg text-xs font-medium border ${voice.videoOn ? "bg-[var(--accent)]/15 text-[#BFE97A] border-[var(--accent)]/40" : "bg-[var(--surface-2)] border-[var(--border)]"}`}
                        >
                          {labeled ? (voice.videoOn ? "📹 Vídeo ligado" : "📹 Vídeo") : "📹"}
                        </button>
                        <button type="button" onClick={() => void voice.leave()} title="Sair da voz" aria-label="Sair da voz" className="px-2 py-1.5 rounded-lg bg-[#3A2326] hover:bg-[#4A2C30] text-[#FF9A9E] text-xs font-semibold">
                          {labeled ? "🚪 Sair da voz" : "🚪"}
                        </button>
                      </>
                    )}
                    {/* Activities (Fase 4): menu com as atividades dos bots
                        instalados no grupo; lançar abre o painel com iframe. */}
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setActivityMenuOpen((v) => !v)}
                        title="Atividades — abrir um app dentro do FinFo"
                        aria-label="Atividades"
                        className="px-2 py-1.5 rounded-lg text-xs font-medium border bg-[var(--surface-2)] border-[var(--border)]"
                      >
                        🎮
                      </button>
                      {activityMenuOpen && (
                        <div className="absolute right-0 top-full mt-1.5 z-40 w-72 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-2)] shadow-2xl p-2">
                          <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Atividades</p>
                          {groupActivities.length === 0 ? (
                            <p className="px-2 py-1.5 text-xs text-[var(--dim)] leading-relaxed">
                              Nenhuma atividade neste grupo. Instale o bot de uma aplicação com atividade (Portal do Desenvolvedor).
                            </p>
                          ) : (
                            groupActivities.map((a) => (
                              <button key={a.id} type="button" onClick={() => launchActivity(a)} className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-white/5">
                                <span className="block text-xs font-bold">🎮 {a.name}</span>
                                <span className="block text-[11px] text-[var(--dim)]">
                                  {a.appName}
                                  {a.description ? ` — ${a.description}` : ""}
                                </span>
                              </button>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

      </>
    );
  };

  // Palco da transmissão (1.0.12): usado no chat e na view "Voz &
  // Tela". O título mostra a sala DE VOZ ativa (stageRoomName), não a
  // sala de texto selecionada.
  const renderStage = () => {
    return (
      <>
            {/* Screen share stage (Clean 1.0.9) — compacto por padrão
                (300px), contido no centro (máx. 880px) e sem cobrir o
                chat: o chat continua usável embaixo. Minimizar docka a
                tela num PiP no canto; ⛶ abre em tela cheia. */}
            {stageActive && allowed && !stageMinimized && (
              <div ref={stageBoxRef} className={`stage-box mx-3 mt-3 w-[calc(100%-24px)] max-w-[880px] self-center rounded-xl overflow-hidden border border-[var(--border)] bg-zinc-950 shrink-0${theaterMode === "stage" ? " stage-theater" : ""}`}>
                <div className="px-3.5 py-2 border-b border-[var(--border)] flex items-center justify-between gap-2 bg-[var(--surface-2)]/80">
                  <div className="flex items-center gap-2 text-xs min-w-0">
                    <span className="px-2 py-0.5 rounded bg-[#E5484D] text-white border border-[#E5484D] font-bold shrink-0">AO VIVO</span>
                    <span className="font-semibold truncate">
                      {displayedRemoteScreen
                        ? `${sharerName(displayedRemoteScreen.peerId)} está transmitindo em "${stageRoomName}"${voice.sharing ? " · você também está transmitindo" : ""}`
                        : voice.sharing
                          ? `Você está transmitindo em "${stageRoomName}"`
                          : remoteSharer
                            ? `${remoteSharer.displayName} está transmitindo em "${stageRoomName}"`
                            : `Transmissão de tela em "${stageRoomName}"`}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-white/5 border border-[var(--border)] text-[var(--dim)] shrink-0" title={`A qualidade se ajusta sozinha à conexão: resolução, FPS e bitrate sobem ou descem conforme RTT, perda de pacotes e banda disponível${voice.sharing && voice.shareQuality ? ` — agora: ${voice.shareQuality.tier}${voice.shareQuality.rttMs ? ` · ${voice.shareQuality.rttMs} ms` : ""}` : ""}`}>
                      ⚡ Adaptativo
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button type="button" onClick={() => triggerReaction("🔥")} className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-xs" aria-label="Reagir com fogo">🔥</button>
                    <button type="button" onClick={() => triggerReaction("💎")} className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-xs" aria-label="Reagir com gema">💎</button>
                    <button type="button" onClick={() => triggerReaction("👏")} className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-xs" aria-label="Reagir com palmas">👏</button>
                    <button type="button" onClick={() => setStageMinimized(true)} className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-xs" title="Minimizar: a tela vira um mini-player flutuante no canto da janela, arrastável — o chat fica livre" aria-label="Minimizar transmissão">
                      ➖
                    </button>
                    <button type="button" onClick={() => toggleFullscreen(stageBoxRef.current, "stage")} className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-xs" title={stageFullscreen || theaterMode ? "Sair da tela cheia (Esc)" : "Tela cheia (o vídeo também abre com duplo clique)"} aria-label="Tela cheia">
                      ⛶
                    </button>
                    {/* Volume do áudio da transmissão: o slider/mudo só
                        aparece quando estou ASSISTINDO à tela de alguém —
                        transmitindo sem assistir, a minha prévia é muda. */}
                    {displayedRemoteScreen && (
                      <span className="flex items-center gap-1.5 pl-1" title="Volume do áudio da transmissão">
                        <button
                          type="button"
                          onClick={() => setScreenMuted((m) => !m)}
                          className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-xs"
                          title={screenMuted ? "Ativar o som da transmissão" : "Silenciar a transmissão"}
                          aria-label={screenMuted ? "Ativar o som da transmissão" : "Silenciar a transmissão"}
                        >
                          {screenMuted || screenVolume === 0 ? "🔇" : "🔊"}
                        </button>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={1}
                          value={screenVolume}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            setScreenVolume(v);
                            if (v > 0) setScreenMuted(false);
                          }}
                          aria-label="Volume do áudio da transmissão"
                          className="w-20 accent-[#76B900]"
                        />
                        <span className="text-[11px] text-[var(--dim)] w-9 text-right">{screenMuted ? "Mudo" : `${screenVolume}%`}</span>
                      </span>
                    )}
                    <button type="button" onClick={() => setStageExpanded((v) => !v)} className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-xs" title={stageExpanded ? "Reduzir o palco" : "Ampliar o palco"} aria-label="Ampliar ou reduzir o palco">
                      {stageExpanded ? "⤡" : "⤢"}
                    </button>
                    {/* Fechar a live SÓ para mim (só quem assiste vê): a
                        transmissão continua para os outros; para ver de
                        novo, "Assistir transmissão" na barra de voz. */}
                    {!voice.sharing && (displayedRemoteScreen || remoteSharer) && (
                      <button type="button" onClick={closeScreenForMe} className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-xs" title="Fechar só para mim — a transmissão continua para os outros" aria-label="Fechar transmissão só para mim">
                        ✕
                      </button>
                    )}
                    {voice.sharing && (
                      <button type="button" onClick={() => void voice.toggleShare()} title="Encerrar sua transmissão de tela" className="px-2 py-1 rounded bg-[#3A2326] hover:bg-[#4A2C30] text-[#FF9A9E] text-xs font-medium">
                        Encerrar Tela
                      </button>
                    )}
                    {voice.sharing && voice.isDesktop && (
                      <button type="button" onClick={() => void voice.switchShareSource()} title="Trocar a tela ou janela transmitida sem sair da voz" className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-xs font-medium">
                        ⇄ Trocar fonte
                      </button>
                    )}
                  </div>
                </div>
                {/* 1.0.7.1b: o play() do vídeo foi recusado por autoplay
                    (a tela demora a chegar e o gesto expirou) — o vídeo
                    fica preto até o próximo gesto; o botão retoma na hora. */}
                {screenBlocked && displayedRemoteScreen && (
                  <div className="px-3.5 py-2 bg-amber-500/15 border-b border-amber-500/30 flex items-center justify-center gap-2 text-xs">
                    <span className="text-amber-200">O navegador bloqueou o vídeo da transmissão.</span>
                    <button type="button" onClick={resumeScreenVideo} className="px-2 py-1 rounded bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold">
                      ▶ Ativar vídeo
                    </button>
                  </div>
                )}
                {/* Abas de transmissão (1.0.7): mais de uma pessoa transmitindo
                    — ou eu transmitindo e assistindo a outra ao mesmo tempo.
                    "Minha tela" mostra a minha prévia; cada chip mostra a
                    tela daquela pessoa no palco/PiP, com som. */}
                {(voice.sharing ? visibleRemoteScreens.length > 0 : visibleRemoteScreens.length > 1) && (
                  <div className="px-3.5 py-1.5 border-b border-[var(--border)] bg-[var(--surface-2)]/60 flex items-center gap-1.5 overflow-x-auto custom-scroll" role="tablist" aria-label="Escolher transmissão para assistir">
                    {voice.sharing && (
                      <button
                        type="button"
                        role="tab"
                        aria-selected={!displayedRemoteScreen}
                        onClick={() => voice.selectRemoteScreen(null)}
                        className={`shrink-0 px-2 py-1 rounded-lg text-xs font-medium border ${!displayedRemoteScreen ? "bg-[var(--accent)]/20 border-[var(--accent)]/40 text-[#BFE97A]" : "bg-white/5 border-[var(--border)] text-[var(--dim)] hover:text-white"}`}
                      >
                        🖥️ Minha tela
                      </button>
                    )}
                    {visibleRemoteScreens.map((s) => (
                      <button
                        key={s.peerId}
                        type="button"
                        role="tab"
                        aria-selected={displayedRemoteScreen?.peerId === s.peerId}
                        onClick={() => voice.selectRemoteScreen(s.peerId)}
                        className={`shrink-0 px-2 py-1 rounded-lg text-xs font-medium border ${displayedRemoteScreen?.peerId === s.peerId ? "bg-[var(--accent)]/20 border-[var(--accent)]/40 text-[#BFE97A]" : "bg-white/5 border-[var(--border)] text-[var(--dim)] hover:text-white"}`}
                      >
                        🖥️ {sharerName(s.peerId)}
                      </button>
                    ))}
                  </div>
                )}
                <div className={`stage-video-wrap relative w-full bg-black flex items-center justify-center overflow-hidden ${stageExpanded ? "h-[62vh]" : "h-[300px]"}`}>
                  {displayedRemoteScreen ? (
                    <video ref={remoteVideoRef} autoPlay playsInline onDoubleClick={() => toggleFullscreen(stageBoxRef.current, "stage")} className="w-full h-full object-contain" aria-label="Transmissão de tela da sala" />
                  ) : voice.sharing ? (
                    <video ref={localVideoRef} autoPlay playsInline muted onDoubleClick={() => toggleFullscreen(stageBoxRef.current, "stage")} className="w-full h-full object-contain" aria-label="Sua transmissão de tela" />
                  ) : (
                    <div className="flex flex-col items-center justify-center p-6 text-center">
                      <div className="w-12 h-12 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center text-2xl mb-2">🖥️</div>
                      <p className="text-sm font-semibold">{remoteSharer?.displayName ?? "Um membro"} iniciou uma transmissão</p>
                      {voice.spectating ? (
                        <>
                          <p className="text-xs text-[var(--dim)] mt-1">Conectando à transmissão…</p>
                          <button type="button" onClick={() => voice.stopWatching()} className="mt-3 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-[var(--border)] text-xs font-medium">
                            Parar de assistir
                          </button>
                        </>
                      ) : remoteSharer && !voice.voiceRoomId ? (
                        <>
                          <p className="text-xs text-[var(--dim)] mt-1">Assista sem entrar na voz.</p>
                          <button type="button" onClick={() => voiceContextRoomId && void voice.watchScreen(voiceContextRoomId)} className="mt-3 px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:opacity-90 text-[var(--accent-ink)] text-xs font-bold">
                            ▶ Assistir à tela
                          </button>
                        </>
                      ) : (
                        <p className="text-xs text-[var(--dim)] mt-1">Entre na voz desta sala para assistir à tela compartilhada.</p>
                      )}
                    </div>
                  )}
                  <div className="pointer-events-none absolute inset-0 overflow-hidden">
                    {reactions.map((r) => (
                      <span key={r.id} className="reaction-float absolute bottom-4 text-2xl" style={{ left: `${r.left}%` }}>
                        {r.emoji}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            )}



      </>
    );
  };

  // Eventos do grupo (1.0.12): saíram da sidebar (mockup Clean) e vivem
  // na view "Voz & Tela" — a função de criar evento continua a mesma.
  const renderEventsSection = () => {
    return (
<section className="p-2 border-t border-[var(--border)] shrink-0" aria-label="Eventos do grupo">
              <button
                type="button"
                onClick={() => setEventsOpen((v) => !v)}
                aria-expanded={eventsOpen}
                className="w-full px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)] hover:text-white flex items-center justify-between"
              >
                <span><span className="text-[9px] mr-1">{eventsOpen ? "▾" : "▸"}</span>📅 Eventos</span>
                <span>{(group.events ?? []).filter((e) => e.startsAt >= Date.now() - 60_000).length}</span>
              </button>
              {eventsOpen && (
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
                            {ev.createdByName ? ` · por ${ev.createdByName}` : ""}
                          </p>
                          {ev.description && <p className="text-[11px] text-[var(--dim)] mt-0.5 break-words">{ev.description}</p>}
                          <p className="text-[11px] text-[var(--dim)] mt-1">👥 {ev.rsvpCount} {ev.rsvpCount === 1 ? "confirmou" : "confirmaram"}</p>
                          <div className="flex gap-1 mt-1.5 flex-wrap">
                            <button
                              type="button"
                              onClick={() => rsvpEventMut.mutate({ eventId: ev.id, status: "interested" })}
                              className={`px-2 py-1 rounded-lg text-[11px] font-semibold ${ev.myRsvp === "interested" ? "bg-[var(--accent)]/15 text-[#BFE97A] border border-[var(--accent)]/40" : "bg-white/5 hover:bg-white/10"}`}
                            >
                              Tenho interesse
                            </button>
                            <button
                              type="button"
                              onClick={() => rsvpEventMut.mutate({ eventId: ev.id, status: "going" })}
                              className={`px-2 py-1 rounded-lg text-[11px] font-semibold ${ev.myRsvp === "going" ? "bg-[var(--accent)]/20 text-[#BFE97A] border border-[var(--accent)]/40" : "bg-white/5 hover:bg-white/10"}`}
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
                </div>
              )}
            </section>
    );
  };

  return (
    <ZoomContext.Provider value={group.isSupreme || ownedPowerSet.has("zoom")}>
    <div data-theme={profile.theme} className={`h-screen min-w-[1180px] flex bg-[var(--bg)] text-[var(--text)] overflow-x-auto overflow-y-hidden${showEffects ? "" : " effects-off"}`}>
      <div ref={voice.registerAudioHost} className="hidden" aria-hidden="true" />

      {/* ===== Coluna de servidores (estilo Discord) ===== */}
      <nav
        className="w-[72px] shrink-0 bg-black/40 border-r border-[var(--border)] flex flex-col items-center gap-2 py-3 overflow-y-auto custom-scroll"
        aria-label="Servidores (grupos)"
      >
        <button
          type="button"
          onClick={() => {
            setNavMode("friends");
            setView("arena");
          }}
          title="Amigos e conversas privadas"
          aria-label="Amigos"
          className={`w-12 h-12 rounded-2xl flex items-center justify-center text-xl transition-all hover:rounded-xl ${
            navMode === "friends" ? "bg-white text-zinc-950 font-bold rounded-xl ring-2 ring-[var(--accent)]" : "bg-[var(--surface-2)] hover:bg-white/10"
          }`}
        >
          👥
        </button>
        <button
          type="button"
          onClick={() => {
            setNavMode("group");
            setView("arena");
          }}
          title="FinFo"
          aria-label="FinFo — início"
          className="w-12 h-12 rounded-2xl bg-[var(--accent)] text-[var(--accent-ink)] flex items-center justify-center text-xl font-black hover:rounded-xl transition-all"
        >
          F
        </button>
        <div className="w-8 h-px bg-[var(--border-strong)]" aria-hidden="true" />
        {/* Pastas de grupos (1.0.6): blocos recolhíveis com os ícones
            dentro; grupos sem pasta ficam fora dos blocos. */}
        {(state?.folders ?? []).map((folder) => {
          const folderGroups = groups.filter((g) => folder.groupIds.includes(g.id));
          if (folderGroups.length === 0) return null;
          const open = foldersOpen[folder.id] ?? true;
          return (
            <div key={folder.id} className="flex flex-col items-center gap-1 w-full">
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
                title={`${folder.name} — ${open ? "recolher" : "expandir"} (botão direito: renomear/excluir)`}
                aria-label={`Pasta ${folder.name}`}
                aria-expanded={open}
                className="w-12 h-12 rounded-2xl bg-[var(--surface-2)] hover:bg-white/10 flex items-center justify-center text-xl transition-all"
              >
                {open ? "📂" : "📁"}
              </button>
              <span className="text-[9px] text-[var(--dim)] max-w-[60px] truncate leading-none">{folder.name}</span>
              {open && folderGroups.map((g) => renderRailGroupButton(g))}
            </div>
          );
        })}
        {groups.filter((g) => !folderOfGroup(g.id)).map((g) => renderRailGroupButton(g))}
        <button
          type="button"
          onClick={() => setModal("createGroup")}
          title="Criar grupo"
          aria-label="Criar novo grupo"
          className="w-12 h-12 rounded-full bg-[var(--surface-2)] text-[var(--accent)] text-xl hover:bg-[var(--accent)]/20 transition"
        >
          +
        </button>
        <button
          type="button"
          onClick={() => {
            setInvitePrefill("");
            setModal("invite");
          }}
          title="Entrar com convite"
          aria-label="Entrar com código de convite"
          className="w-12 h-12 rounded-full bg-[var(--surface-2)] text-xs hover:bg-white/10 transition"
        >
          🔑
        </button>
        {/* Engrenagem das Configurações do sistema no trilho, embaixo dos
            ícones — o painel inferior do usuário foi removido; a engrenagem
            é o único controle que fica (abre as Configurações). */}
        <div className="flex-1" aria-hidden="true" />
        <button
          type="button"
          onClick={() => openSettings("general")}
          title="Configurações do sistema"
          aria-label="Configurações do sistema"
          className="w-12 h-12 rounded-2xl bg-[var(--surface-2)] flex items-center justify-center text-xl hover:bg-white/10 hover:rounded-xl transition-all"
        >
          ⚙️
        </button>
      </nav>

      <div className="flex-1 flex flex-col min-w-0 min-h-0">

      {/* ===== Main (4 colunas, sem topbar — 1.0.12, mockup Clean) ===== */}
      {view === "arena" || view === "voice" ? (
        <main
          className="flex-1 grid min-h-0"
          style={{ gridTemplateColumns: navMode === "friends" || stageExpanded || !membersOpen ? "248px 1fr" : "248px 1fr 236px" }}
        >
          {/* --- Left rail: rooms + group --- */}
          <div className="flex flex-col min-h-0 bg-[var(--surface-2)] border-r border-[var(--border)] overflow-visible">
            {navMode === "friends" ? (
              <div className="px-3 py-2.5 border-b border-[var(--border)] flex items-center gap-2 shrink-0">
                <span className="text-base" aria-hidden="true">
                  👥
                </span>
                <div className="min-w-0">
                  <span className="font-bold text-sm block truncate">Amigos</span>
                  <span className="text-[11px] text-[var(--dim)] block truncate">Conversas e pedidos de amizade</span>
                </div>
              </div>
            ) : (
              <div className="px-2 py-2 border-b border-[var(--border)] shrink-0">
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setGroupMenuOpen((o) => !o);
                  }}
                  aria-label="Selecionar grupo privado"
                  className={`${btnGhost} flex items-center gap-2 font-medium w-full justify-between`}
                >
                  <GroupIcon icon={group.icon} className="text-base" imgClassName="w-6 h-6 rounded-md object-cover" />
                  <span className="max-w-[220px] truncate">{group.name}</span>
                  {group.isSupreme && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#76B900] text-[#0F1600] font-extrabold">SUPREMO</span>
                  )}
                  <span className="text-[var(--dim)]">▾</span>
                </button>
                {groupMenuOpen && (
                  <>
                    <button type="button" aria-label="Fechar menu de grupos" className="fixed inset-0 z-10 cursor-default" onClick={() => setGroupMenuOpen(false)} />
                    <div className="absolute left-0 mt-2 w-80 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] shadow-2xl p-2 z-20">
                      <div className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)] flex items-center justify-between">
                        <span>Grupos Privados</span>
                        <span>Convite Obrigatório</span>
                      </div>
                      <div className="space-y-1 max-h-72 overflow-y-auto custom-scroll my-1">
                        {groups.map((g) => (
                          <button
                            key={g.id}
                            type="button"
                            onClick={() => selectGroup(g)}
                            className={`w-full text-left px-2.5 py-2 rounded-lg text-sm flex items-center justify-between transition ${g.id === group.id ? "bg-white/10 font-semibold" : "hover:bg-white/5 text-[var(--dim)] hover:text-white"}`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <GroupIcon icon={g.icon} imgClassName="w-5 h-5 rounded object-cover" />
                              <span className="truncate">{g.name}</span>
                            </span>
                            <span className="flex items-center gap-1 shrink-0">
                              {g.isSupreme && <span>👑</span>}
                              <span>{g.unlocked ? "🔓" : "🔒"}</span>
                            </span>
                          </button>
                        ))}
                      </div>
                      <div className="pt-1.5 mt-1.5 border-t border-[var(--border)] grid grid-cols-2 gap-1.5">
                        <button type="button" onClick={() => { setGroupMenuOpen(false); setModal("createGroup"); }} className={btnPrimary}>
                          + Criar Grupo
                        </button>
                        <button type="button" onClick={() => { setGroupMenuOpen(false); setInvitePrefill(""); setModal("invite"); }} className={btnGhost}>
                          🔑 Usar Convite
                        </button>
                      </div>
                      {amAdmin && (
                        <div className="pt-1.5 mt-1.5 border-t border-[var(--border)]">
                          {confirmDeleteGroup ? (
                            <div className="space-y-1.5">
                              <p className="px-2.5 text-xs text-rose-300 font-semibold">Excluir “{group.name}” para todo mundo? Não dá para desfazer.</p>
                              <div className="grid grid-cols-2 gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => deleteGroupMut.mutate()}
                                  disabled={deleteGroupMut.isPending}
                                  className="px-3 py-2 rounded-lg bg-[#3A2326] hover:bg-[#4A2C30] text-[#FF9A9E] text-sm font-semibold disabled:opacity-50"
                                >
                                  {deleteGroupMut.isPending ? "Excluindo…" : "Sim, excluir"}
                                </button>
                                <button type="button" onClick={() => setConfirmDeleteGroup(false)} className={btnGhost}>
                                  Cancelar
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button type="button" onClick={() => setConfirmDeleteGroup(true)} className="w-full text-left px-2.5 py-2 rounded-lg text-sm text-rose-300 hover:bg-rose-500/15">
                              🗑️ Excluir grupo
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
              </div>
            )}
            {navMode === "group" && (
              <div className="px-2 pt-2 shrink-0">
                <input
                  type="text"
                  value={roomSearch}
                  onChange={(e) => setRoomSearch(e.target.value)}
                  placeholder="⌕ Buscar ou ir para…"
                  aria-label="Buscar sala"
                  className="w-full bg-[var(--surface-3)] border border-[var(--border)] rounded-lg px-2.5 py-1.5 text-[13px] text-[var(--text)] placeholder:text-[var(--dim)] outline-none focus:border-[var(--accent)]/50"
                />
              </div>
            )}
            {navMode === "group" && (
              <nav className="px-2 pt-2 shrink-0 space-y-0.5" aria-label="Navegação principal">
                <button
                  type="button"
                  onClick={() => { setNavMode("group"); setView("arena"); }}
                  className={`w-full text-left px-3 py-2 rounded-lg text-sm flex items-center gap-2 transition ${view === "arena" ? "bg-[var(--border)] text-white font-semibold" : "text-[var(--dim)] hover:bg-white/5 hover:text-white"}`}
                >
                  💬 Chat
                </button>
                <button
                  type="button"
                  onClick={() => { setNavMode("group"); setView("voice"); }}
                  className={`w-full text-left px-3 py-2 rounded-lg text-sm flex items-center gap-2 transition ${view === "voice" ? "bg-[var(--border)] text-white font-semibold" : "text-[var(--dim)] hover:bg-white/5 hover:text-white"}`}
                >
                  🎙️ Voz &amp; Tela
                </button>
                <button
                  type="button"
                  onClick={() => setView("sanctuary")}
                  className="w-full text-left px-3 py-2 rounded-lg text-sm flex items-center gap-2 transition text-[var(--dim)] hover:bg-white/5 hover:text-white"
                >
                  ⚡ Loja de Powers
                </button>
                <button
                  type="button"
                  onClick={() => setModal("tags")}
                  className="w-full text-left px-3 py-2 rounded-lg text-sm flex items-center gap-2 transition text-[var(--dim)] hover:bg-white/5 hover:text-white"
                >
                  🏷️ Tags &amp; Cargos
                </button>
                <button
                  type="button"
                  onClick={() => setDevOpen(true)}
                  className="w-full text-left px-3 py-2 rounded-lg text-sm flex items-center gap-2 transition text-[var(--dim)] hover:bg-white/5 hover:text-white"
                >
                  🧑‍💻 Desenvolvedor
                </button>
                <button
                  type="button"
                  onClick={() => { setInvitePrefill(""); setModal("invite"); }}
                  className="w-full text-left px-3 py-2 rounded-lg text-sm flex items-center gap-2 transition text-[var(--dim)] hover:bg-white/5 hover:text-white"
                >
                  🔑 Convidar
                </button>
              </nav>
            )}
            {navMode === "group" && (
            <section className="p-2 flex flex-col min-h-0 flex-1 overflow-y-auto custom-scroll" aria-label="Canais do grupo">
              {/* Canais de texto (modelo Discord): cada sala é um canal de
                  texto — clicar abre o chat da sala, como antes. */}
              <button
                type="button"
                onClick={() => setRoomsOpen((v) => !v)}
                aria-expanded={roomsOpen}
                className="w-full px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)] hover:text-white flex items-center justify-between shrink-0"
              >
                <span><span className="text-[9px] mr-1">{roomsOpen ? "▾" : "▸"}</span>Canais de texto</span>
              </button>
              {roomsOpen && (
              <div className="space-y-0.5">
                {(() => {
                  // Categorias (1.0.6): salas sem categoria ficam no topo,
                  // sem cabeçalho; cada categoria tem cabeçalho recolhível.
                  // Salas silenciadas somem quando "Ocultar canais
                  // silenciados" está ligado no grupo.
                  const hideMuted = group.mySettings?.hideMutedChannels ?? false;
                  const visible = group.rooms.filter((r) => !(hideMuted && r.muted) && (roomSearch.trim() === "" || r.name.toLowerCase().includes(roomSearch.trim().toLowerCase())));
                  const catIds = new Set((group.categories ?? []).map((c) => c.id));
                  const uncat = visible.filter((r) => !r.categoryId || !catIds.has(r.categoryId));
                  const cats = (group.categories ?? []).map((c) => ({ ...c, rooms: visible.filter((r) => r.categoryId === c.id) }));
                  // Categorias vazias TAMBÉM renderizam (cabeçalho com
                  // contador 0): sem isso, criar uma categoria não mostra
                  // nada até mover uma sala para ela — o usuário acha que
                  // a criação falhou (achado no smoke Electron 1.0.6).
                  return (
                    <>
                      {uncat.map((r) => renderTextRoomButton(r))}
                      {cats.map((c) => {
                        const open = categoriesOpen[c.id] ?? true;
                        return (
                          <div key={c.id}>
                            <button
                              type="button"
                              onClick={() => setCategoriesOpen((prev) => ({ ...prev, [c.id]: !open }))}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                if (canEditTagsOf(group)) setCategoryMenu({ x: e.clientX, y: e.clientY, groupId: group.id, categoryId: c.id, categoryName: c.name });
                              }}
                              aria-expanded={open}
                              className="w-full px-2 py-1 mt-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--dim)] hover:text-white flex items-center justify-between"
                            >
                              <span><span className="text-[9px] mr-1">{open ? "▾" : "▸"}</span>{c.name}</span>
                            </button>
                            {open && c.rooms.map((r) => renderTextRoomButton(r))}
                          </div>
                        );
                      })}
                    </>
                  );
                })()}
              </div>
              )}
              <button type="button" onClick={() => { setEditingRoomId(null); setModal("room"); }} className="mt-1.5 mb-1 w-full px-3 py-2 rounded-lg text-xs text-[var(--dim)] hover:text-white hover:bg-white/5 border border-dashed border-[var(--border)] shrink-0">
                ＋ Nova sala
              </button>
              {/* Canais de voz (modelo Discord): a mesma sala aparece como
                  canal de voz — clicar entra SÓ na voz, sem trocar o chat
                  de texto. Texto e voz são independentes: o chat continua
                  na sala de texto atual, e a voz vai para a sala clicada.
                  Embaixo de cada canal, quem está conectado nele (avatar,
                  falando, mutado, transmitindo), como no Discord. A sala
                  atual usa os participantes ao vivo; as outras usam o
                  retrato do servidor (state.rooms[].voice). */}
              <button
                type="button"
                onClick={() => setVoiceRoomsOpen((v) => !v)}
                aria-expanded={voiceRoomsOpen}
                className="w-full px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)] hover:text-white flex items-center justify-between shrink-0"
              >
                <span><span className="text-[9px] mr-1">{voiceRoomsOpen ? "▾" : "▸"}</span>Canais de voz</span>
              </button>
              {voiceRoomsOpen && (
              <div className="space-y-0.5">
                {group.rooms.map((r) => {
                  const rAllowed = canAccessRoom(group, r);
                  const isCurrentVoice = voice.voiceRoomId === r.id;
                  const occupants = isCurrentVoice ? roomParticipants : r.voice;
                  return (
                    <div key={r.id}>
                      <button
                        type="button"
                        disabled={!rAllowed}
                        onClick={() => {
                          // 1.0.14: 1 clique só SELECIONA o canal (o Allef
                          // pediu duplo clique para entrar/trocar de sala
                          // — 1 clique entrava na hora). Duplo clique
                          // (ou Enter) entra/troca.
                          setSelectedVoiceRoomId(r.id);
                        }}
                        onDoubleClick={() => {
                          setSelectedVoiceRoomId(r.id);
                          if (!isCurrentVoice) void voice.join(r.id);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !isCurrentVoice) {
                            e.preventDefault();
                            setSelectedVoiceRoomId(r.id);
                            void voice.join(r.id);
                          }
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          setRoomMenu({ x: e.clientX, y: e.clientY, room: r, group });
                        }}
                        title={rAllowed ? (isCurrentVoice ? "Você está na voz desta sala" : "Clique para selecionar • Duplo clique (ou Enter) para entrar na voz desta sala") : "Sala restrita — você não tem a Tag necessária"}
                        className={`w-full text-left px-3 py-1.5 rounded-lg text-sm flex items-center gap-2 transition ${isCurrentVoice ? "bg-[var(--border)] text-white font-semibold" : selectedVoiceRoomId === r.id ? "bg-white/5 text-white" : "text-[var(--dim)] hover:bg-white/5 hover:text-white"} ${!rAllowed ? "opacity-50" : ""}`}
                      >
                        <span>{r.restricted && !rAllowed ? "🔒" : "🔊"}</span>
                        <span className="truncate flex-1">{r.name}</span>
                        {isCurrentVoice && <span className="w-2 h-2 rounded-full bg-[var(--accent)] animate-pulse shrink-0" title="Você está aqui" />}
                        {occupants.length > 0 && (
                          <span className={`px-1.5 py-0.5 rounded-full text-[10px] shrink-0 ${isCurrentVoice ? "bg-[var(--accent)] text-[var(--accent-ink)]" : "bg-[var(--accent)]/15 text-[#BFE97A]"}`}>
                            {occupants.length}
                          </span>
                        )}
                      </button>
                      {occupants.length > 0 && (
                        <div className="ml-5 mt-0.5 space-y-0.5">
                          {occupants.map((p) => {
                            const speakingNow = isCurrentVoice && voice.speaking.has(p.peerId) && !p.muted;
                            const occMember = memberForParticipant(p);
                            const occName = occMember ? displayNameOf(occMember).split(" ")[0] : p.displayName.split(" ")[0];
                            const connState = isCurrentVoice ? voice.peerConnStates[p.peerId] : undefined;
                            return (
                              <div
                                key={p.peerId}
                                className="flex items-start gap-1.5 px-2 py-1 rounded-md text-xs text-[var(--dim)] hover:bg-white/5"
                                onContextMenu={(e) => {
                                  e.preventDefault();
                                  if (occMember) openUserMenu(occMember, e.clientX, e.clientY, group.id);
                                }}
                              >
                                {/* Avatar redondo pequeno (1.0.15, validado
                                    no Discord): com selo vermelho de mic
                                    silenciado junto ao avatar. */}
                                <span className="relative shrink-0">
                                  {(() => {
                                    // Miniatura da voz (1.0.15): foto do
                                    // membro, senão avatar padrão por id
                                    // quando o peão é o fallback 👤.
                                    const oSrc = voiceAvatarSrc(occMember?.avatarUrl ?? null, occMember?.userId ?? p.userId ?? p.peerId, p.pawn);
                                    return oSrc ? (
                                      <img src={oSrc} alt="" className={`w-5 h-5 rounded-full object-cover shrink-0 ${speakingNow ? "speaking-ring" : ""}`} />
                                    ) : (
                                      <span className={`w-5 h-5 rounded-full bg-[var(--surface-3)] flex items-center justify-center text-[11px] shrink-0 ${speakingNow ? "speaking-ring" : ""}`}>{p.pawn}</span>
                                    );
                                  })()}
                                  {p.muted && (
                                    <span className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-[#3A2326] border border-[var(--surface)] flex items-center justify-center text-rose-400" title="Microfone silenciado">
                                      <MicOffIcon className="w-2.5 h-2.5" />
                                    </span>
                                  )}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5">
                                    {/* Ponto de conexão P2P (1.0.14): verde =
                                        conectado, âmbar = conectando, vermelho =
                                        falhou — o par mudo por ICE fica visível. */}
                                    {connState && (
                                      <span
                                        title={peerConnLabel(connState)}
                                        className={`w-2 h-2 rounded-full shrink-0 ${peerConnDotClass(connState)}`}
                                      />
                                    )}
                                    <span className="truncate">{occName}</span>
                                    {p.sharing && <span title="Transmitindo tela" className="shrink-0 leading-none">🖥️</span>}
                                  </div>
                                  {/* Texto de estado embaixo do nome (1.0.15,
                                      validado no Discord): "Silenciado(a)"
                                      quando mutado. "Conectado em outro
                                      cliente" não existe no FinFo. */}
                                  {p.muted && <p className="text-[11px] text-rose-300/90 truncate">Silenciado(a)</p>}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              )}
            </section>
            )}



            {navMode === "friends" && (
              <section className="p-2 flex flex-col min-h-0 flex-1" aria-label="Amigos e conversas">
                <div className="space-y-1">
                  {(
                    [
                      ["all", "👥 Todos os amigos"],
                      ["online", "🟢 Online"],
                      ["pending", "📩 Pedidos"],
                      ["add", "➕ Adicionar amigo"],
                    ] as const
                  ).map(([tab, label]) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setFriendsTab(tab)}
                      className={`w-full text-left px-3 py-2 rounded-lg text-sm flex items-center gap-2 transition ${
                        friendsTab === tab ? "bg-[var(--border)] text-white font-semibold" : "text-[var(--dim)] hover:bg-white/5 hover:text-white"
                      }`}
                    >
                      <span className="truncate flex-1">{label}</span>
                      {tab === "pending" && (friendRequestsQuery.data?.incoming.length ?? 0) > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-[var(--accent)] text-[var(--accent-ink)] text-[10px] font-bold">
                          {friendRequestsQuery.data?.incoming.length}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setFriendsDmOpen((v) => !v)}
                  aria-expanded={friendsDmOpen}
                  className="w-full px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)] hover:text-white flex items-center justify-between mt-2"
                >
                  <span><span className="text-[9px] mr-1">{friendsDmOpen ? "▾" : "▸"}</span>Conversas</span>
                  <span>{dmThreads.length}</span>
                </button>
                {friendsDmOpen && (
                <div className="space-y-1 overflow-y-auto custom-scroll flex-1">
                  {dmThreads.length === 0 && (
                    <p className="text-[11px] text-[var(--muted)] px-2 py-1">Nenhuma conversa ainda. Adicione um amigo e toque em 💬 Conversar.</p>
                  )}
                  {dmThreads.map(renderDmThread)}
                </div>
                )}
              </section>
            )}

            {navMode === "group" && (
            <>
            {/* Conversas privadas (Task 6): recentes, com última mensagem e novas */}
            <section className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 space-y-2" aria-label="Conversas privadas">
              <button type="button" onClick={() => setDmListOpen((v) => !v)} className="w-full flex items-center justify-between" aria-expanded={dmListOpen}>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Conversas privadas</h3>
                <span className="text-[var(--dim)] text-xs">{dmListOpen ? "▾" : "▸"}</span>
              </button>
              {dmListOpen && (
                <div className="space-y-1 max-h-56 overflow-y-auto custom-scroll">
                  {(pvThreadsQuery.data?.threads ?? []).length === 0 && (
                    <p className="text-[11px] text-[var(--muted)]">Nenhuma conversa ainda. Toque em 💬 num membro ou num amigo para começar.</p>
                  )}
                  {dmThreads.map(renderDmThread)}
                </div>
              )}
            </section>
            </>
            )}


            {/* Painel "Voz conectada" (1.0.15, igual ao do Discord):
                aparece no rodapé da sidebar enquanto estou na voz, com
                a sala/grupo, o botão de desconectar e a fileira de
                transmissão — tela (Go Live) e câmera lado a lado. Os
                outros botões do Discord (atividades, soundboard) não
                existem no FinFo e não foram inventados aqui. */}
            <div className="mt-auto shrink-0 relative">
            {manageOwnOpen && (
              <ManageOwnProfilePanel
                displayName={account.displayName}
                username={account.username}
                userId={account.id}
                pawn={group?.members.find((m) => m.isSelf)?.pawn ?? "👑"}
                bannerUrl={profile.bannerUrl}
                avatarUrl={profile.avatarUrl}
                nickCode={profile.nickCode}
                pawnFx={profile.pawnFx}
                isSupreme={group?.isSupreme ?? false}
                isFounder={group?.createdBy === account.id}
                powersFree={state.powersFree}
                voiceRoomLabel={voice.voiceRoomId && voicePanelRoom ? `${voicePanelRoom.roomName} / ${voicePanelRoom.groupName}` : null}
                voiceAvatars={voicePanelAvatars}
                onOpenVoice={() => {
                  setManageOwnOpen(false);
                  setNavMode("group");
                  setView("voice");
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
            {voice.voiceRoomId && voicePanelRoom && (
              <div className="border-t border-[var(--border)] bg-[#14161A] px-3 pt-2.5 pb-2 space-y-2" aria-label="Voz conectada">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[var(--accent)] shrink-0" aria-hidden="true">📶</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold leading-tight">Voz conectada</p>
                    <p className="text-[11px] text-[var(--dim)] leading-tight truncate" title={`${voicePanelRoom.roomName} / ${voicePanelRoom.groupName}`}>
                      {voicePanelRoom.roomName} / {voicePanelRoom.groupName}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void voice.leave()}
                    title="Desconectar da voz"
                    aria-label="Desconectar da voz"
                    className="w-7 h-7 rounded-lg flex items-center justify-center text-sm shrink-0 hover:bg-white/10 text-[var(--dim)] hover:text-white"
                  >
                    📞
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => void voice.toggleVideo()}
                    title={voice.videoOn ? "Câmera ligada — clique para desligar" : "Ligar a câmera (vídeo pelo SFU LiveKit)"}
                    aria-label={voice.videoOn ? "Desligar câmera" : "Ligar câmera"}
                    className={`px-2 py-1.5 rounded-lg text-xs font-medium border ${voice.videoOn ? "bg-[var(--accent)]/15 text-[#BFE97A] border-[var(--accent)]/40" : "bg-[var(--surface-2)] border-[var(--border)] hover:bg-white/10"}`}
                  >
                    {voice.videoOn ? "📹 Vídeo ligado" : "📹 Vídeo"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void voice.toggleShare()}
                    title={voice.sharing ? `Transmitindo tela${voice.shareQuality ? ` · ${voice.shareQuality.tier}${voice.shareQuality.rttMs != null ? ` · ${voice.shareQuality.rttMs} ms` : ""}` : ""} — clique para encerrar` : "Transmitir tela (Ctrl+Shift+S) — no navegador, escolha a tela inteira ou só a janela do jogo; no app, escolha no seletor"}
                    aria-label={voice.sharing ? "Encerrar transmissão de tela" : "Transmitir tela"}
                    className={`px-2 py-1.5 rounded-lg text-xs font-medium border ${voice.sharing ? "bg-[var(--accent)]/15 text-[#BFE97A] border-[var(--accent)]/40" : "bg-[var(--surface-2)] border-[var(--border)] hover:bg-white/10"}`}
                  >
                    {voice.sharing ? "🖥️ Parar tela" : "🖥️ Compartilhar tela"}
                  </button>
                </div>
              </div>
            )}
            {/* Painel do usuário no rodapé da sidebar (mockup Clean):
                avatar + nome + Online + mic/fone/engrenagem. A engrenagem
                continua também no trilho esquerdo; mic/fone controlam a voz. */}
            <div className="border-t border-[var(--border)] px-3 py-2.5 flex items-center gap-2.5 bg-[#14161A] shrink-0">
              <button type="button" onClick={openOwnProfile} title="Ver seu perfil" aria-label="Ver seu perfil" className="relative shrink-0">
                {(() => {
                  // Sem foto, o avatar padrão determinístico do usuário
                  // (1.0.15) — nunca mais a inicial num círculo.
                  const src = resolveAvatarUrl(profile.avatarUrl) ?? defaultAvatarUrlForUser(account.id);
                  return src ? (
                    <img src={src} alt="" className="w-9 h-9 rounded-full object-cover" />
                  ) : (
                    <span className="w-9 h-9 rounded-full bg-[var(--accent)] text-[var(--accent-ink)] flex items-center justify-center text-sm font-bold">
                      {account.displayName.charAt(0).toUpperCase()}
                    </span>
                  );
                })()}
                <span className="absolute right-0 bottom-0 w-2.5 h-2.5 rounded-full bg-[var(--accent)] border-2 border-[#14161A]" title="Online" />
              </button>
              <div className="min-w-0 flex-1">
                <button type="button" onClick={openOwnProfile} title="Ver seu perfil" className="block text-[13px] font-bold truncate leading-tight hover:underline text-left max-w-full">
                  {account.displayName}
                </button>
                <span className="block text-xs text-[var(--dim)] leading-tight">{voice.voiceRoomId ? "Em voz" : "Online"}</span>
              </div>
              <div className="flex items-center gap-0.5 shrink-0">
                <button type="button" onClick={voice.toggleMute} title={voice.muted ? "Microfone mutado — clique para ativar" : "Silenciar microfone"} aria-label={voice.muted ? "Ativar microfone" : "Silenciar microfone"} className={`w-8 h-8 rounded-lg flex items-center justify-center text-sm ${voice.muted ? "bg-rose-500/20 text-rose-300" : "hover:bg-white/10 text-[var(--dim)] hover:text-white"}`}>
                  {voice.muted ? "🔇" : "🎙️"}
                </button>
                <button type="button" onClick={voice.toggleDeafen} title={voice.deafened ? "Ensurdecido — clique para voltar a ouvir" : "Ensurdecer"} aria-label={voice.deafened ? "Voltar a ouvir" : "Ensurdecer"} className={`w-8 h-8 rounded-lg flex items-center justify-center text-sm ${voice.deafened ? "bg-rose-500/20 text-rose-300" : "hover:bg-white/10 text-[var(--dim)] hover:text-white"}`}>
                  {voice.deafened ? "🔕" : "🎧"}
                </button>
                <button type="button" onClick={() => openSettings("general")} title="Configurações do sistema" aria-label="Configurações do sistema" className="w-8 h-8 rounded-lg flex items-center justify-center text-sm hover:bg-white/10 text-[var(--dim)] hover:text-white">
                  ⚙️
                </button>
              </div>
            </div>
            </div>
          </div>

          {/* --- Center: Amigos ou sala ativa --- */}
          {navMode === "friends" ? (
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
              onOpenPv={(f) => openPv({ id: f.userId, name: f.displayName, pawn: "👤", magic: null, isSelf: false, tagIds: [], roleIds: [], highestRoleColor: null, temporary: false, userId: f.userId, canEditTags: false, powersFree: false, bannerUrl: null, avatarUrl: f.avatarUrl ?? null, presence: null, verificationCode: null, note: null, friendNickname: null, baseName: f.displayName })}
            />
          ) : (
          <section className="bg-[var(--surface)] overflow-hidden flex flex-col min-h-0 relative" aria-label="Sala ativa">
            {view === "voice" ? (
              <>
                <div className="px-3.5 py-2.5 border-b border-[var(--border)] bg-white/[0.02] shrink-0 flex items-center gap-2">
                  <span className="text-base shrink-0">🔊</span>
                  <h2 className="font-bold text-[15px] truncate min-w-0">{stageRoomName}</h2>
                  <span className="text-[11px] text-[var(--dim)] shrink-0">
                    {voiceGridParticipants.length + gridShareOnly.length} na voz
                    {liveSharer
                      ? ` · Tela de ${liveSharer.displayName} ao vivo`
                      : liveShareOnly
                        ? ` · Tela de ${liveShareOnly.displayName} ao vivo`
                        : ""}
                    {voice.sharing ? " · você está transmitindo" : ""}
                    {voice.videoOn ? " · câmera ligada" : ""}
                  </span>
                  <div className="ml-auto flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setMembersOpen((v) => !v)}
                      aria-expanded={membersOpen}
                      title={membersOpen ? "Esconder membros" : "Mostrar membros"}
                      aria-label={membersOpen ? "Esconder painel de membros" : "Mostrar painel de membros"}
                      className={`px-2 py-1.5 rounded-lg border text-xs ${membersOpen ? "bg-[var(--accent)]/15 text-[#BFE97A] border-[var(--accent)]/40" : "bg-white/5 hover:bg-white/10 border-[var(--border)]"}`}
                    >
                      👥
                    </button>
                    <button
                      type="button"
                      onClick={() => { setInvitePrefill(""); setModal("invite"); }}
                      title="Convidar alguém para o grupo"
                      aria-label="Convidar para o grupo"
                      className="px-2 py-1.5 rounded-lg border text-xs bg-white/5 hover:bg-white/10 border-[var(--border)]"
                    >
                      🔑 Convidar
                    </button>
                    <button
                      type="button"
                      onClick={() => setView("arena")}
                      title="Voltar ao chat de texto"
                      aria-label="Voltar ao chat"
                      className="px-2 py-1.5 rounded-lg border text-xs bg-white/5 hover:bg-white/10 border-[var(--border)]"
                    >
                      💬 Chat
                    </button>
                  </div>
                </div>
                {!allowed ? (
                  <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                    <div className="w-14 h-14 rounded-2xl bg-white/5 border border-[var(--border)] flex items-center justify-center text-2xl mb-3">🔒</div>
                    <h3 className="text-lg font-bold">Acesso Restrito por Tag</h3>
                    <p className="text-sm text-[var(--dim)] max-w-md mt-1.5">Esta sala exige uma Tag que você não possui.</p>
                  </div>
                ) : (
                  <>
                    <div className="px-3 pt-3 shrink-0">{renderVoiceBar(voiceViewRoomId, true)}</div>
                    <div className="flex-1 overflow-y-auto custom-scroll px-3 py-3 space-y-4 min-h-0">
                      {renderStage()}
                      <section aria-label="Participantes da voz">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)] mb-2">
                          Participantes · {voiceGridParticipants.length + gridShareOnly.length}
                        </h3>
                        <div className="grid grid-cols-2 xl:grid-cols-3 gap-2">
                          {voiceGridParticipants.map((pp) => {
                            const speakingNow = voice.speaking.has(pp.peerId) && !pp.muted;
                            const cam = voice.remoteCameras.find((c) => c.peerId === pp.peerId);
                            const isMe = pp.peerId === voice.peerId;
                            const myCam = isMe && voice.videoOn ? voice.localVideoStream : null;
                            const pm = memberForParticipant(pp);
                            const pName = pm ? displayNameOf(pm) : pp.displayName;
                            const connState = isMe ? undefined : voice.peerConnStates[pp.peerId];
                            return (
                              <div
                                key={pp.peerId}
                                className={`rounded-xl border bg-black/30 p-3 ${speakingNow ? "border-[var(--accent)] speaking-ring" : "border-[var(--border)]"}`}
                              >
                                {cam || myCam ? (
                                  <video
                                    ref={(el) => {
                                      const st = cam?.stream ?? myCam;
                                      if (el && st && el.srcObject !== st) el.srcObject = st;
                                    }}
                                    autoPlay
                                    playsInline
                                    muted={Boolean(myCam)}
                                    className="w-full aspect-video bg-black object-cover rounded-lg"
                                    aria-label={`Vídeo de ${pName}`}
                                  />
                                ) : (
                                  <div className="w-full aspect-video bg-[var(--surface-3)] rounded-lg flex items-center justify-center text-3xl">
                                    {(() => {
                                      // Foto no tile grande da voz (1.0.15):
                                      // foto do membro ou própria, senão
                                      // avatar padrão por id (peão 👤).
                                      const gSrc = voiceAvatarSrc(isMe ? profile.avatarUrl : (pm?.avatarUrl ?? null), isMe ? account.id : (pm?.userId ?? pp.userId ?? pp.peerId), pp.pawn);
                                      return gSrc ? (
                                        <img src={gSrc} alt="" className="w-20 h-20 rounded-full object-cover" />
                                      ) : (
                                        pp.pawn
                                      );
                                    })()}
                                  </div>
                                )}
                                <p className="text-sm font-bold truncate mt-2">{isMe ? "Você" : pName}</p>
                                <p className="text-[11px] text-[var(--dim)] truncate">
                                  {pp.sharing ? "🖥️ Transmitindo tela" : pp.video ? "📹 Com câmera" : speakingNow ? "🎙️ Falando…" : pp.muted ? "🔇 Mutado" : "Na voz"}
                                </p>
                                {/* Conexão P2P deste participante (1.0.14). */}
                                {connState && (
                                  <p className="text-[11px] text-[var(--dim)] truncate" title={peerConnLabel(connState)}>
                                    {connState.connection === "connected"
                                      ? connState.viaRelay
                                        ? "📡 Via relay (TURN)"
                                        : "📡 Direto (P2P)"
                                      : connState.connection === "failed"
                                        ? "📡 Falhou — tentando reconectar"
                                        : "📡 Conectando…"}
                                  </p>
                                )}
                              </div>
                            );
                          })}
                          {gridShareOnly.map((ss) => {
                            const isMe = ss.peerId === voice.peerId;
                            const myCam = isMe && ss.kind === "video" ? voice.localVideoStream : null;
                            return (
                              <div key={ss.sessionId} className="rounded-xl border border-[var(--border)] bg-black/30 p-3">
                                {myCam ? (
                                  <video
                                    ref={(el) => {
                                      if (el && myCam && el.srcObject !== myCam) el.srcObject = myCam;
                                    }}
                                    autoPlay
                                    playsInline
                                    muted
                                    className="w-full aspect-video bg-black object-cover rounded-lg"
                                    aria-label="Seu vídeo"
                                  />
                                ) : (
                                  <div className="w-full aspect-video bg-[var(--surface-3)] rounded-lg flex items-center justify-center text-3xl">
                                    {ss.kind === "screen" ? "🖥️" : "📹"}
                                  </div>
                                )}
                                <p className="text-sm font-bold truncate mt-2">{isMe ? "Você" : ss.displayName}</p>
                                <p className="text-[11px] text-[var(--dim)] truncate">
                                  {ss.kind === "screen" ? "🖥️ Transmitindo sem voz" : "📹 Vídeo sem voz"}
                                </p>
                              </div>
                            );
                          })}
                          <button
                            type="button"
                            onClick={() => { setInvitePrefill(""); setModal("invite"); }}
                            className="rounded-xl border border-dashed border-[var(--border)] bg-black/20 p-3 flex flex-col items-center justify-center gap-1 hover:bg-white/5 min-h-[96px]"
                          >
                            <span className="w-10 h-10 rounded-full bg-[var(--surface-3)] flex items-center justify-center text-lg">+</span>
                            <span className="text-sm font-bold">Convidar</span>
                            <span className="mono text-[11px] text-[var(--dim)]">{group.inviteCode}</span>
                          </button>
                        </div>
                      </section>
                      {renderEventsSection()}
                    </div>
                  </>
                )}
              </>
            ) : (
              <>
            {/* Cabeçalho enxuto: nome da sala + estado da voz. Busca, fixadas
                e o resto vivem em botões de ícone / menu "···". */}
            <div className="px-3.5 py-2.5 border-b border-[var(--border)] bg-white/[0.02] space-y-2.5 shrink-0 relative">
              <div className="flex items-center gap-2">
                <span className="text-base shrink-0">{room.restricted ? (allowed ? "🔓" : "🔒") : "💬"}</span>
                <h2 className="font-bold text-[15px] truncate min-w-0">{room.name}</h2>
                {inThisRoomVoice ? (
                  <span className="flex items-center gap-1 text-[11px] text-[#76B900] font-semibold shrink-0">
                    <span className="w-2 h-2 rounded-full bg-[#76B900] animate-pulse" /> Na voz
                  </span>
                ) : (room?.voice.length ?? 0) > 0 ? (
                  <span className="text-[11px] text-[var(--dim)] shrink-0">🎙️ {room?.voice.length} na voz</span>
                ) : null}
                <div className="ml-auto flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setMembersOpen((v) => !v)}
                    aria-expanded={membersOpen}
                    title={membersOpen ? "Esconder membros" : "Mostrar membros"}
                    aria-label={membersOpen ? "Esconder painel de membros" : "Mostrar painel de membros"}
                    className={`px-2 py-1.5 rounded-lg border text-xs ${membersOpen ? "bg-[var(--accent)]/15 text-[#BFE97A] border-[var(--accent)]/40" : "bg-white/5 hover:bg-white/10 border-[var(--border)]"}`}
                  >
                    👥
                  </button>
                  <button
                    type="button"
                    onClick={() => setChatSearchOpen((v) => !v)}
                    aria-expanded={chatSearchOpen}
                    title="Buscar no chat"
                    aria-label="Buscar no chat"
                    className={`px-2 py-1.5 rounded-lg border text-xs ${chatSearchOpen ? "bg-[var(--accent)]/15 text-[#BFE97A] border-[var(--accent)]/40" : "bg-white/5 hover:bg-white/10 border-[var(--border)]"}`}
                  >
                    🔍
                  </button>
                  <button
                    type="button"
                    onClick={() => setPinnedOpen((v) => !v)}
                    aria-expanded={pinnedOpen}
                    title="Ver mensagens fixadas da sala"
                    aria-label="Ver mensagens fixadas da sala"
                    className={`px-2 py-1.5 rounded-lg border text-xs ${pinnedOpen ? "bg-[var(--accent)]/20 text-[var(--text)] border-[var(--accent)]/40" : "bg-white/5 hover:bg-white/10 border-[var(--border)]"}`}
                  >
                    📌{(pinnedQuery.data?.messages.length ?? 0) > 0 ? <span className="ml-0.5 font-bold">{pinnedQuery.data?.messages.length}</span> : ""}
                  </button>
                  {/* Central de notificações (1.0.6): sino com selo de pendentes. */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setNotifOpen((v) => !v)}
                      aria-expanded={notifOpen}
                      aria-label="Notificações"
                      title="Notificações"
                      className="relative w-9 h-9 rounded-lg bg-[var(--surface-2)] border border-[var(--border-strong)] flex items-center justify-center text-base hover:bg-white/10 transition"
                    >
                      🔔
                      {pendingNotifications.length > 0 && (
                        <span className="absolute -top-1.5 -right-1.5 min-w-5 h-5 px-1 rounded-full bg-[var(--accent)] text-[var(--accent-ink)] text-[10px] font-bold flex items-center justify-center">
                          {pendingNotifications.length}
                        </span>
                      )}
                    </button>
                    {notifOpen && (
                      <>
                        <button type="button" aria-label="Fechar notificações" className="fixed inset-0 z-40 cursor-default" onClick={() => setNotifOpen(false)} />
                        <div className="absolute right-0 top-full mt-2 z-50 w-80 rounded-xl bg-[var(--surface-2)] border border-[var(--border-strong)] shadow-2xl p-2">
                          <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Notificações</p>
                          {pendingNotifications.length === 0 ? (
                            <p className="px-2 py-2 text-xs text-[var(--dim)]">Nenhuma notificação pendente.</p>
                          ) : (
                            <div className="space-y-1 max-h-80 overflow-y-auto custom-scroll">
                              {pendingNotifications.map((n) => {
                                const p = parseNotificationPayload(n.payload);
                                const label =
                                  n.kind === "call"
                                    ? `📞 Chamada de ${p.fromName ?? "alguém"}`
                                    : n.kind === "stream-request"
                                      ? `🖥️ ${p.fromName ?? "Alguém"} pediu para você transmitir`
                                      : `🔔 ${n.kind}`;
                                return (
                                  <div key={n.id} className="px-2 py-2 rounded-lg bg-white/5 border border-[var(--border)]">
                                    <p className="text-xs font-semibold">{label}</p>
                                    <p className="text-[11px] text-[var(--dim)] mt-0.5">{formatMessageTime(typeof n.createdAt === "number" ? new Date(n.createdAt).toISOString() : (n.createdAt as string | null | undefined), "")}</p>
                                    <div className="flex gap-1.5 mt-2 flex-wrap">
                                      {n.kind === "call" && p.callId && p.fromUserId ? (
                                        <>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setNotifOpen(false);
                                              void acceptCall(p.callId as string, p.fromUserId as string, p.fromName ?? "Alguém", n.id);
                                            }}
                                            className="px-2.5 py-1 rounded-lg bg-[var(--accent)] hover:opacity-90 text-[var(--accent-ink)] text-xs font-bold"
                                          >
                                            Aceitar
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setNotifOpen(false);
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
                                              setNotifOpen(false);
                                              void acceptStreamRequest(n.id);
                                            }}
                                            className="px-2.5 py-1 rounded-lg bg-[var(--accent)] hover:opacity-90 text-[var(--accent-ink)] text-xs font-bold"
                                          >
                                            Aceitar e transmitir
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setNotifOpen(false);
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
                  <button
                    type="button"
                    onClick={() => setChatMenuOpen((v) => !v)}
                    aria-expanded={chatMenuOpen}
                    title="Opções da sala"
                    aria-label="Opções da sala"
                    className={`px-2 py-1.5 rounded-lg border text-xs ${chatMenuOpen ? "bg-white/10 border-[var(--border-strong)]" : "bg-white/5 hover:bg-white/10 border-[var(--border)]"}`}
                  >
                    ···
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
                      ✎ Editar sala
                    </button>
                    <button
                      type="button"
                      onClick={() => { setChatMenuOpen(false); setChatSearchOpen(true); }}
                      className="w-full text-left px-2.5 py-2 rounded-lg text-xs hover:bg-white/5"
                    >
                      🔍 Buscar no chat
                    </button>
                    <div className="border-t border-[var(--border)] my-1" />
                    <p className="px-2.5 py-1.5 text-[11px] text-[var(--dim)] leading-relaxed">
                      {room.restricted && room.allowedTagIds.length > 0
                        ? `🔒 Sala restrita — Tags: ${room.allowedTagIds.map((tid) => group.tags.find((t) => t.id === tid)?.name ?? tid).join(", ")}`
                        : "🔓 Acesso livre no grupo"}
                    </p>
                  </div>
                </>
              )}
              {chatSearchOpen && (
              <div className="flex items-center gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 flex-1 min-w-[220px]">
                  <span aria-hidden="true">🔍</span>
                  <input
                    value={chatSearch}
                    autoFocus
                    onChange={(e) => {
                      setChatSearch(e.target.value);
                      setSearchResults(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void doChatSearch();
                    }}
                    placeholder="Buscar no chat…"
                    aria-label="Buscar no chat"
                    className="flex-1 bg-black/40 border border-[var(--border)] rounded-lg px-2.5 py-1.5 text-xs outline-none"
                  />
                  <button type="button" onClick={() => void doChatSearch()} className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-[var(--border)] text-xs">
                    Buscar
                  </button>
                  {searchResults && (
                    <button type="button" onClick={() => { setSearchResults(null); setChatSearch(""); }} aria-label="Limpar busca" className="px-2 py-1.5 rounded-lg text-xs text-[var(--dim)] hover:text-white">
                      ✕
                    </button>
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
                        <span className="font-semibold">{r.senderName}</span>
                        <span className="text-[var(--dim)]"> · {formatMessageTime(r.createdAt, r.time)}</span>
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
                      onClick={() => void voice.join(room.id)}
                      disabled={voice.joining}
                      className="px-2.5 py-1.5 rounded bg-[#3A2326] hover:bg-[#4A2C30] text-[#FF9A9E] font-semibold disabled:opacity-50"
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

              {inOtherRoomVoice && (
                <div className="rounded-lg px-3 py-2 bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-center justify-between gap-2">
                  <span>Você está conectado na voz da sala "{otherRoomName ?? "Outra Sala"}".</span>
                  <button type="button" onClick={() => void voice.join(room.id)} className="px-2.5 py-1 rounded bg-amber-400 text-zinc-950 font-semibold hover:bg-amber-300 shrink-0">
                    Trazer Voz para esta Sala
                  </button>
                </div>
              )}
            </div>

            {renderStage()}

            {/* Locked by tag */}
            {!allowed ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                <div className="w-14 h-14 rounded-2xl bg-white/5 border border-[var(--border)] flex items-center justify-center text-2xl mb-3">🔒</div>
                <h3 className="text-lg font-bold">Acesso Restrito por Tag</h3>
                <p className="text-sm text-[var(--dim)] max-w-md mt-1.5">
                  Esta sala (tanto o chat de texto quanto a chamada de voz) exige que você possua pelo menos uma das Tags abaixo atribuída pelo Administrador do grupo:
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 my-4">
                  {room.allowedTagIds.map((tid) => {
                    const t = group.tags.find((x) => x.id === tid);
                    if (!t) return null;
                    return (
                      <span key={tid} className={`text-xs px-3 py-1 rounded-full border font-semibold ${TAG_STYLES[t.color] ?? TAG_STYLES.rose}`}>
                        🏷️ {t.name}
                      </span>
                    );
                  })}
                </div>
                <button type="button" onClick={() => setModal("tags")} className={btnPrimary}>
                  🏷️ Abrir Gerenciador de Tags (Admin)
                </button>
              </div>
            ) : (
              <>
                {pinnedOpen && (
                  <div className="shrink-0 border-b border-[var(--border)] bg-black/25 px-4 py-2 max-h-56 overflow-y-auto custom-scroll" aria-label="Mensagens fixadas">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-bold">📌 Mensagens fixadas ({pinnedQuery.data?.messages.length ?? 0})</p>
                      <button type="button" onClick={() => setPinnedOpen(false)} aria-label="Fechar fixadas" className="text-[var(--dim)] hover:text-white text-xs px-1">
                        ✕
                      </button>
                    </div>
                    {(pinnedQuery.data?.messages ?? []).length === 0 && (
                      <p className="text-xs text-[var(--dim)] py-1.5">Nenhuma mensagem fixada nesta sala. Passe o mouse sobre uma mensagem e toque em 📌.</p>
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
                        <span className="font-semibold">{pm.senderName}</span>
                        <span className="text-[var(--dim)]"> · {formatMessageTime(pm.createdAt, pm.time)}</span>
                        <span className="block text-zinc-300 truncate">{pm.text || "📷 Print"}</span>
                      </button>
                    ))}
                  </div>
                )}
                <div className="flex-1 px-5 pt-5 pb-2 space-y-0 overflow-y-auto custom-scroll min-h-0" aria-label="Mensagens da sala">
                  {messages.length === 0 && <p className="text-sm text-[var(--muted)] text-center py-6">Nenhuma mensagem ainda. Seja a primeira pessoa a falar!</p>}
                  {/* Bloqueados (1.0.6): as mensagens deles não renderizam. */}
                  {messages
                    .filter((m) => !(m.authorId && blockedIds.has(m.authorId)))
                    .map((msg, idx, arr) => {
                    const prev = arr[idx - 1];
                    const dayChanged = !prev || !sameDayIso(prev.createdAt, msg.createdAt);
                    const grouped =
                      !dayChanged &&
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
                        <div key={msg.id} className={grouped ? "" : "mt-5 first:mt-0"}>
                          {dayChanged && (
                            <div className="flex items-center gap-3 py-2" aria-label={`Mensagens de ${dayLabel(msg.createdAt)}`}>
                              <div className="flex-1 border-t border-[var(--border)]" />
                              <span className="text-[11px] font-semibold text-[var(--dim)]">{dayLabel(msg.createdAt)}</span>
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
                    return (
                      <div key={msg.id} className={grouped ? "" : "mt-5 first:mt-0"}>
                        {dayChanged && (
                          <div className="flex items-center gap-3 py-2" aria-label={`Mensagens de ${dayLabel(msg.createdAt)}`}>
                            <div className="flex-1 border-t border-[var(--border)]" />
                            <span className="text-[11px] font-semibold text-[var(--dim)]">{dayLabel(msg.createdAt)}</span>
                            <div className="flex-1 border-t border-[var(--border)]" />
                          </div>
                        )}
                        <div
                          id={`msg-${msg.id}`}
                          className={`group flex items-start gap-2.5 rounded-lg px-1.5 py-0.5 hover:bg-white/[0.03] ${highlightId === msg.id ? "bg-[var(--accent)]/15 ring-1 ring-[var(--accent)]/40" : ""} ${mentionsMe ? "bg-[var(--accent)]/10 border-l-2 border-[var(--accent)]/60" : ""}`}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            setContextMenu({ x: e.clientX, y: e.clientY, msgId: msg.id });
                          }}
                        >
                          {!grouped ? (
                            isOwn ? (
                              <PawnBadge pawn={msg.pawn} nickCode={msg.nickCode} pawnFx={profile.pawnFx} avatarUrl={profile.avatarUrl} userId={account.id} />
                            ) : (
                              <div
                                className="mt-0.5 shrink-0"
                                onContextMenu={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  if (authorMember) openUserMenu(authorMember, e.clientX, e.clientY, group.id);
                                }}
                              >
                                <PawnBadge pawn={msg.pawn} nickCode={(authorMember as { nickCode?: string | null })?.nickCode ?? null} pawnFx={(authorMember as { pawnFx?: string | null })?.pawnFx ?? null} avatarUrl={authorMember?.avatarUrl ?? null} userId={authorMember?.userId ?? msg.authorId ?? null} />
                              </div>
                            )
                          ) : (
                            <div className="w-8 shrink-0" aria-hidden="true" />
                          )}
                          <div className="min-w-0 flex-1">
                            {!grouped && (
                              <div className="flex items-center gap-2 flex-wrap">
                                {(() => {
                                  const author = group.members.find((m) => m.id === msg.senderId);
                                  // Nameplate (1.0.15): o banner equipado do autor
                                  // envolve o nome; sem banner, o nome aparece normal.
                                  const authorBanner = isOwn ? profile.bannerUrl : (authorMember?.bannerUrl ?? null);
                                  const nameEl = isOwn ? (
                                    <StyledName name={msg.senderName} nickCode={msg.nickCode} fallbackClass={magicNameClass(msg.magic, group.isSupreme, true)} className="text-[15px] font-bold" />
                                  ) : (
                                    <span className={`text-[15px] font-bold ${magicNameClass(msg.magic, group.isSupreme, true)}`}>{msg.senderName}</span>
                                  );
                                  const framedNameEl = <NameplateFrame banner={authorBanner}>{nameEl}</NameplateFrame>;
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
                                      title={`Ver perfil de ${msg.senderName}`}
                                      className="hover:underline underline-offset-2"
                                    >
                                      {framedNameEl}
                                    </button>
                                  ) : (
                                    framedNameEl
                                  );
                                })()}
                                <span className="text-[10px] text-[var(--muted)] mono">{formatMessageTime(msg.createdAt, msg.time)}</span>
                                {msg.pinned && (
                                  <span className="text-[10px]" title="Mensagem fixada">
                                    📌
                                  </span>
                                )}
                              </div>
                            )}
                            {reply && (
                              <button
                                type="button"
                                onClick={() => jumpToMessage(reply.id)}
                                className="block text-left text-[11px] text-[var(--dim)] border-l-2 border-[var(--border-strong)] pl-2 mb-0.5 hover:text-white truncate max-w-full"
                              >
                                ↩️ {reply.senderName}: {reply.text || "📷 Print"}
                              </button>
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
                                  <p className="text-[15px] leading-[1.55] text-zinc-200 break-words mt-0.5">
                                    <PowerText text={msg.text} usedPowers={msg.usedPowers} powers={powersQuery.data?.powers ?? []} memberNames={memberBaseNames} selfBaseName={selfBase} />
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
                                        className={`px-1.5 py-0.5 rounded-full border text-[11px] ${r.reactedByMe ? "bg-[var(--accent)]/20 border-[var(--accent)]/50 text-[#BFE97A]" : "bg-white/5 border-[var(--border)] hover:bg-white/10"}`}
                                      >
                                        {r.emoji} {r.count}
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </>
                            )}
                            {confirmingDeleteId === msg.id && (
                              <div className="mt-1 flex items-center gap-2 text-xs">
                                <span className="text-[var(--dim)]">Apagar esta mensagem para todo mundo?</span>
                                <button type="button" onClick={() => deleteMessageMut.mutate(msg.id)} className="px-2.5 py-1 rounded-lg bg-[#3A2326] hover:bg-[#4A2C30] text-[#FF9A9E] font-semibold">
                                  Apagar
                                </button>
                                <button type="button" onClick={() => setConfirmingDeleteId(null)} className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10">
                                  Cancelar
                                </button>
                              </div>
                            )}
                          </div>
                          <div className="flex items-start gap-0.5 shrink-0 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
                            <button
                              type="button"
                              title="Responder"
                              aria-label="Responder mensagem"
                              onClick={() => {
                                setReplyTo({ id: msg.id, senderName: msg.senderName, text: msg.text });
                                chatInputRef.current?.focus();
                              }}
                              className="px-1.5 py-1 rounded bg-white/5 hover:bg-white/10 text-xs"
                            >
                              ↩️
                            </button>
                            <button
                              type="button"
                              title="Reagir com emoji"
                              aria-label="Reagir com emoji"
                              onClick={() => setReactPickerFor(reactPickerFor === msg.id ? null : msg.id)}
                              className="px-1.5 py-1 rounded bg-white/5 hover:bg-white/10 text-xs"
                            >
                              😀
                            </button>
                            <button
                              type="button"
                              title={msg.pinned ? "Desafixar mensagem" : "Fixar mensagem"}
                              aria-label={msg.pinned ? "Desafixar mensagem" : "Fixar mensagem"}
                              onClick={() => togglePinMut.mutate(msg.id)}
                              className="px-1.5 py-1 rounded bg-white/5 hover:bg-white/10 text-xs"
                            >
                              📌
                            </button>
                            {isOwn && (
                              <>
                                <button
                                  type="button"
                                  title="Editar mensagem"
                                  aria-label="Editar mensagem"
                                  onClick={() => {
                                    setEditingMessageId(msg.id);
                                    setEditText(msg.text);
                                  }}
                                  className="px-1.5 py-1 rounded bg-white/5 hover:bg-white/10 text-xs"
                                >
                                  ✏️
                                </button>
                                <button
                                  type="button"
                                  title="Apagar mensagem"
                                  aria-label="Apagar mensagem"
                                  onClick={() => setConfirmingDeleteId(confirmingDeleteId === msg.id ? null : msg.id)}
                                  className="px-1.5 py-1 rounded bg-white/5 hover:bg-white/10 text-xs"
                                >
                                  🗑️
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                        {reactPickerFor === msg.id && (
                          <div className="flex gap-1 mt-0.5 ml-10" aria-label="Escolher reação">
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
                    );
                  })}
                  <div ref={messagesEndRef} />
                </div>
                {(typingQuery.data?.typing.length ?? 0) > 0 && (
                  <div className="px-4 py-1 text-[11px] text-[var(--dim)] italic shrink-0" aria-live="polite">
                    {typingQuery.data?.typing.map((t) => t.displayName).join(", ")} está digitando…
                  </div>
                )}

                <div className="px-4 pt-3 pb-4 shrink-0">
                  {emojiPickerOpen && (
                    <button type="button" aria-label="Fechar seletor de smilies e powers" className="fixed inset-0 z-40 cursor-default" onClick={() => setEmojiPickerOpen(false)} />
                  )}
                  {emojiPickerOpen && (
                    <div className="relative z-50 mb-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] shadow-2xl" aria-label="Smilies e Powers">
                      <div className="flex items-center gap-1 border-b border-[var(--border)] px-2 pt-2">
                        <button
                          type="button"
                          onClick={() => setEmojiPickerTab("smilies")}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold ${emojiPickerTab === "smilies" ? "bg-white/10 text-white" : "text-[var(--dim)] hover:text-white"}`}
                        >
                          😄 Smilies
                        </button>
                        <button
                          type="button"
                          onClick={() => setEmojiPickerTab("powers")}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold ${emojiPickerTab === "powers" ? "bg-[var(--accent)]/15 text-[#BFE97A]" : "text-[var(--dim)] hover:text-white"}`}
                        >
                          ⚡ Powers ({usablePowers.length})
                        </button>
                        <button type="button" onClick={() => setEmojiPickerOpen(false)} aria-label="Fechar seletor de smilies e powers" className="ml-auto px-2 py-1 text-[var(--dim)] hover:text-white text-sm">
                          ✕
                        </button>
                      </div>
                      {emojiPickerTab === "smilies" ? (
                        <div className="p-2.5">
                          <div className="flex flex-wrap gap-1.5">
                            {Object.entries(SMILIES).map(([code, emoji]) => (
                              <button
                                key={code}
                                type="button"
                                aria-label={`Inserir smilie ${code}`}
                                title={code}
                                onClick={() => {
                                  setChatText((t) => (t ? `${t} ${code} ` : `${code} `));
                                  chatInputRef.current?.focus();
                                }}
                                className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-base"
                              >
                                {emoji}
                              </button>
                            ))}
                          </div>
                          <p className="text-[11px] text-[var(--muted)] mt-2">
                            Clique para inserir o código na mensagem — digitar (smile) direto também funciona. Enter envia · Ctrl+M muta · Ctrl+Shift+S compartilha a tela
                          </p>
                        </div>
                      ) : (
                        <div className="p-2.5 space-y-2.5 max-h-80 overflow-y-auto custom-scroll" aria-label="Powers que você pode usar neste chat">
                      {usablePowers.length === 0 ? (
                        <p className="text-xs text-[var(--dim)]">Você ainda não tem powers para usar no chat. Compre na Loja de Powers (menu superior) e os códigos passam a funcionar aqui.</p>
                      ) : (
                        <>
                          <div>
                            <p className="text-[11px] font-semibold text-[var(--dim)] mb-1.5">
                              Seus powers — toque para inserir o código no chat{group.isSupreme ? " (Grupo Supremo: todos ativos)" : ""}:
                            </p>
                            <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto custom-scroll pr-1">
                              {usablePowers.map((p, idx) => (
                                <button
                                  key={p.id}
                                  type="button"
                                  aria-label={`Inserir código do power ${p.name} no chat`}
                                  title={`(${p.id})`}
                                  onClick={() => insertChatCode(`(${p.id})`)}
                                  className="flex items-center gap-1 px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-[var(--border)] text-xs"
                                >
                                  <span className={`text-sm ${POWER_ANIMS[p.id] ?? "pw-anim-bob"}`} style={{ animationDelay: `${(idx % 6) * 0.18}s` }}>{p.icon}</span>
                                  <span>{p.name}</span>
                                </button>
                              ))}
                              <button
                                type="button"
                                aria-label="Inserir smilie powers no chat"
                                title="(powers)"
                                onClick={() => insertChatCode("(powers)")}
                                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-[var(--border)] text-xs"
                              >
                                <span className="pw-anim-twinkle text-sm">⭐</span>
                                <span>Powers</span>
                              </button>
                            </div>
                          </div>
                          {ownedModifiers.length > 0 && (
                            <div>
                              <p className="text-[11px] font-semibold text-[var(--dim)] mb-1.5">Modificadores # — aplicados ao último smilie da mensagem:</p>
                              <div className="flex flex-wrap gap-1.5">
                                {ownedModifiers.map(([mod, pid]) => (
                                  <button
                                    key={mod}
                                    type="button"
                                    aria-label={`Aplicar modificador ${mod} do power ${pid} ao último smilie`}
                                    onClick={() => applyChatModifier(mod)}
                                    className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-[var(--border)] text-xs mono"
                                  >
                                    #{mod} · {pid}
                                  </button>
                                ))}
                                {(group.isSupreme || ownedPowerSet.has("light")) && (
                                  <>
                                    <button type="button" aria-label="Aplicar modificador clarear do power Light ao último smilie" onClick={() => applyChatModifier("---")} className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-[var(--border)] text-xs mono">#--- · light</button>
                                    <button type="button" aria-label="Aplicar modificador escurecer do power Light ao último smilie" onClick={() => applyChatModifier("+++")} className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-[var(--border)] text-xs mono">#+++ · light</button>
                                  </>
                                )}
                                {allPowersUnlocked && (
                                  <button type="button" aria-label="Aplicar efeito AllPowers ao último smilie" onClick={() => applyChatModifier("allpowers")} className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-[var(--border)] text-xs mono">#allpowers 🚀</button>
                                )}
                              </div>
                            </div>
                          )}
                          {(group.isSupreme || ownedPowerSet.has("hat")) && (
                            <div>
                              <p className="text-[11px] font-semibold text-[var(--dim)] mb-1.5">Chapéus e peões (Hat):</p>
                              <div className="flex flex-wrap gap-1.5">
                                {["(hat#r)", "(hat#t)", "(hat#w)"].map((code) => (
                                  <button key={code} type="button" aria-label={`Inserir código ${code} no chat`} onClick={() => insertChatCode(code)} className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-[var(--border)] text-xs mono">
                                    {code}
                                  </button>
                                ))}
                                {allPowersUnlocked && (
                                  <button type="button" aria-label="Inserir código do chapéu Ovo Dourado no chat" onClick={() => insertChatCode("(hat#e)")} className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-[var(--border)] text-xs mono">
                                    (hat#e) 🥚
                                  </button>
                                )}
                                {hatFxPawns.slice(0, 10).map((p) => (
                                  <button
                                    key={p.id}
                                    type="button"
                                    aria-label={`Inserir peão ${p.name} com Hat no chat`}
                                    onClick={() => insertChatCode(`(hat#h#${p.id})`)}
                                    className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-[var(--border)] text-xs mono"
                                  >
                                    (hat#h#{p.id})
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                          <div>
                            <p className="text-[11px] font-semibold text-[var(--dim)] mb-1.5">Combinações de smilies — estilo xat (o chapéu vai NA CABEÇA do smilie, o fundo vai ATRÁS):</p>
                            <div className="grid grid-cols-2 gap-1.5">
                              {SMILEY_COMBOS.map((combo) => {
                                const inner = combo.code.replace(/^\(|\)$/g, "");
                                const reqs = tokenRequirements(inner, new Set(catalogPowers.map((p) => p.id)));
                                const missing = reqs.filter((r) => r !== "powers" && !group.isSupreme && !ownedPowerSet.has(r));
                                return (
                                  <div key={combo.code} className="flex items-center gap-2 px-2 py-1.5 rounded-lg bg-white/5 border border-[var(--border)]">
                                    <span className="shrink-0 w-10 flex justify-center">
                                      <SmileyPreview code={combo.code} powers={catalogPowers} />
                                    </span>
                                    <span className="min-w-0 flex-1">
                                      <span className="block mono text-[11px] truncate">{combo.code}</span>
                                      <span className="block text-[10px] text-[var(--muted)] leading-tight">{combo.desc}</span>
                                      {missing.length > 0 && (
                                        <span className="block text-[10px] text-rose-300 leading-tight">
                                          Falta: {missing.map((r) => catalogPowers.find((p) => p.id === r)?.name ?? r).join(", ")}
                                        </span>
                                      )}
                                    </span>
                                    <button
                                      type="button"
                                      aria-label={`Inserir combinação ${combo.code} no chat`}
                                      onClick={() => insertChatCode(combo.code)}
                                      className="shrink-0 px-2 py-1 rounded-lg bg-[var(--accent)]/15 hover:bg-[var(--accent)]/25 border border-[var(--accent)]/30 text-[#BFE97A] text-[11px] font-semibold"
                                    >
                                      Usar
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                          <p className="text-[11px] text-[var(--muted)]">
                            Os códigos só ganham efeito nas mensagens de quem possui o power — igual ao xat. Para colocar a combinação no seu nick, use o Estúdio de Nick no topo da Loja de Powers; para códigos de mensagem, monte no Laboratório e cole aqui.
                          </p>
                        </>
                      )}
                        </div>
                      )}
                    </div>
                  )}
                  {replyTo && (
                    <div className="flex items-center gap-2 mb-2 px-1 text-xs text-[var(--dim)]">
                      <span className="truncate">
                        ↩️ Respondendo a <strong className="text-zinc-200">{replyTo.senderName}</strong>: {replyTo.text || "📷 Print"}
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
                      {slashCommands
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
                  <form
                    onSubmit={(e: FormEvent) => {
                      e.preventDefault();
                      if (!chatText.trim() && !chatImage) {
                        setChatError("Escreva uma mensagem ou anexe um print.");
                        return;
                      }
                      setChatError("");
                      // Slash command registrado: vai para o bot em vez de
                      // virar mensagem de chat (com print anexado, é chat).
                      if (!chatImage && slashMatch(chatText)) {
                        runAppCommandMut.mutate();
                        return;
                      }
                      sendMessageMut.mutate();
                    }}
                    className="flex items-center gap-1 rounded-xl bg-[var(--surface-3)] p-1.5 pl-2"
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
                      title="Anexar print (imagem)"
                      aria-label="Anexar print"
                      className="px-2 py-2 rounded-lg bg-transparent hover:bg-white/10 text-sm shrink-0"
                    >
                      📎
                    </button>
                    <input
                      ref={chatInputRef}
                      {...FIELDS.sendMessage.text}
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
                            const cands = memberBaseNames.filter((n) => n.toLowerCase().startsWith(query));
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
                        if (e.key === "Escape") {
                          setMentionOpen(false);
                          setSlashOpen(false);
                          setEmojiPickerOpen(false);
                          setReplyTo(null);
                        }
                      }}
                      type="text"
                      autoComplete="off"
                      placeholder={`Enviar mensagem em ${room.name}… (digite @ para mencionar)`}
                      aria-label="Mensagem da sala"
                      className="flex-1 bg-transparent border-0 px-2 py-2 text-[15px] outline-none min-w-0"
                    />
                    <button
                      type="button"
                      onClick={() => setEmojiPickerOpen((v) => !v)}
                      title="Smilies e Powers"
                      aria-label="Abrir seletor de smilies e powers"
                      aria-expanded={emojiPickerOpen}
                      className={`px-2 py-2 rounded-lg text-sm shrink-0 ${emojiPickerOpen ? "bg-[var(--accent)]/20" : "hover:bg-white/10"}`}
                    >
                      😀
                    </button>
                    <button type="submit" className="w-9 h-9 rounded-lg bg-[var(--accent)] hover:opacity-90 text-[var(--accent-ink)] font-extrabold flex items-center justify-center shrink-0 disabled:opacity-40" aria-label="Enviar mensagem" disabled={sendMessageMut.isPending || runAppCommandMut.isPending}>
                      ↑
                    </button>
                  </form>
                  {chatError && <p className="text-xs text-rose-300 mt-1.5">{chatError}</p>}
                </div>
              </>
            )}
              </>
            )}
          </section>
          )}

          {/* --- Right rail: members (enxuta: na voz no topo, offline atrás
              de toggle e agrupado por tag; ações só no hover/foco) --- */}
          {!stageExpanded && navMode === "group" && membersOpen && (
            <aside className="bg-[var(--surface-2)] border-l border-[var(--border)] p-3 flex flex-col min-h-0" aria-label="Membros do grupo">
              <div className="flex items-center justify-between shrink-0 px-1">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Membros ({group.members.length})</h3>
              </div>
              <div className="space-y-0.5 overflow-y-auto custom-scroll pr-1 mt-2 min-h-0">
                {onlineMembers.length > 0 && (
                  <>
                    <p className="px-2 pt-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--accent)]">Na voz · {onlineMembers.length}</p>
                    {onlineMembers.map((m) => renderMemberRow(m, true))}
                  </>
                )}
                {availableMembers.length > 0 && (
                  <>
                    <p className="px-2 pt-1 text-[10px] font-semibold uppercase tracking-wider text-[#BFE97A]">Online · {availableMembers.length}</p>
                    {availableMembers.map((m) => renderMemberRow(m, false))}
                  </>
                )}
                {offlineMembers.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setOfflineOpen((v) => !(v ?? onlineMembers.length === 0))}
                      aria-expanded={offlineShown}
                      className="w-full flex items-center justify-between px-2 pt-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--dim)] hover:text-white"
                    >
                      <span>Offline · {offlineMembers.length}</span>
                      <span>{offlineShown ? "▾" : "▸"}</span>
                    </button>
                    {offlineShown &&
                      offlineGroups.map((sec) => (
                        <div key={sec.key}>
                          <p
                            className="px-2 pt-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]"
                            style={sec.colorHex ? { color: sec.colorHex } : undefined}
                          >
                            {sec.title} · {sec.members.length}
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
      ) : (
        <PowersStore
          powers={powersQuery.data?.powers ?? []}
          sources={powersQuery.data?.sources ?? []}
          collections={state.collections}
          ownedMagics={state.ownedMagics}
          equippedMagic={profile.equippedMagic}
          coins={profile.coins}
          powersFree={state.powersFree}
          onBuy={(id) => buyMagicMut.mutate(id)}
          onEquip={(id) => equipMagicMut.mutate(id)}
          onBuyAll={() => buyAllMut.mutate()}
          buyAllPending={buyAllMut.isPending}
          onCreateSupreme={() => setModal("createGroup")}
          notify={notify}
          bannerShop={{
            ownedBanners,
            equippedBannerId,
            bannersFree: state.bannersFree,
            onBuyBanner: (id) => buyBannerMut.mutate(id),
            onEquipBanner: (id) => equipBannerMut.mutate(id),
            buyBannerPending: buyBannerMut.isPending,
            equipBannerPending: equipBannerMut.isPending,
          }}
          shopTab={shopTab}
          onShopTab={setShopTab}
          nickStudio={{
            displayName: account.displayName,
            pawn: state.groups[0]?.members.find((m) => m.isSelf)?.pawn ?? "👑",
            savedNickCode: profile.nickCode,
            savedStatus: profile.statusText,
            savedPawnFx: profile.pawnFx,
            savedAvatar: profile.avatarUrl,
            userId: account.id,
            onSave: (args) => updateNickMut.mutate(args),
            saving: updateNickMut.isPending,
          }}
        />
      )}

      </div>

      {/* ===== Private chat (PV) ===== */}
      {pvTarget && (
        <div className="fixed bottom-4 right-4 w-96 rounded-2xl bg-[var(--surface-2)] shadow-2xl z-40 overflow-hidden border border-[var(--border-strong)]">
          <div className="px-3.5 py-2.5 bg-[var(--surface)] border-b border-[var(--border)] flex items-center justify-between">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <span className="w-2 h-2 rounded-full bg-[var(--accent)] shrink-0" />
              <span className="text-xs font-bold truncate">PV: <NameplateFrame banner={pvBannerOf(pvTarget)}>{pvTarget.name}</NameplateFrame></span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button type="button" onClick={() => setPvTarget(null)} aria-label="Fechar chat privado" className="text-[var(--dim)] hover:text-white text-sm px-1">
                ✕
              </button>
            </div>
          </div>
          <div className="p-3 h-56 overflow-y-auto custom-scroll space-y-2 text-xs bg-black/40">
            {(pvQuery.data?.messages ?? []).length === 0 && (
              <div>
                <strong className="text-zinc-300">Sistema:</strong> <span className="text-[var(--dim)]">Conversa privada iniciada. As mensagens ficam salvas no servidor.</span>
              </div>
            )}
            {/* Bloqueados (1.0.6): as mensagens deles não renderizam no PV. */}
            {(pvQuery.data?.messages ?? [])
              .filter((m) => !(m.authorId && blockedIds.has(m.authorId)))
              .map((m) => {
              const isOwn = m.authorId !== null && m.authorId === account.id;
              const reply = m.reply;
              // Ignorados (1.0.6): a mensagem aparece recolhida.
              if (!m.fromSelf && m.authorId && ignoredIds.has(m.authorId) && !revealedIgnored.has(m.id)) {
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setRevealedIgnored((prevSet) => new Set(prevSet).add(m.id))}
                    className="w-full text-left rounded-lg px-1.5 py-1 bg-white/[0.03] text-[var(--dim)] hover:bg-white/[0.06]"
                  >
                    🙈 Mensagem de usuário ignorado — clique para mostrar
                  </button>
                );
              }
              return (
                <div key={m.id} className="group rounded-lg px-1.5 py-1 hover:bg-white/[0.04]">
                  <div className="flex items-center gap-1.5">
                    {m.fromSelf ? (
                      <NameplateFrame banner={profile.bannerUrl}><StyledName name="Você" nickCode={profile.nickCode} fallbackClass="text-zinc-300 font-bold" /></NameplateFrame>
                    ) : (
                      <NameplateFrame banner={pvBannerOf(pvTarget)}><strong className="text-zinc-300 truncate min-w-0">{pvTarget.name}</strong></NameplateFrame>
                    )}
                    <span className="text-[10px] text-[var(--muted)] mono shrink-0">{formatMessageTime(m.createdAt, m.time)}</span>
                    <span className="ml-auto flex gap-0.5 shrink-0 opacity-0 group-hover:opacity-100">
                      <button type="button" title="Responder" aria-label="Responder mensagem privada" onClick={() => setPvReplyTo({ id: m.id, senderName: m.fromSelf ? "Você" : (pvTarget?.name ?? "PV"), text: m.text })} className="px-1 py-0.5 rounded bg-white/5 hover:bg-white/10">
                        ↩️
                      </button>
                      <button type="button" title="Reagir com emoji" aria-label="Reagir com emoji" onClick={() => setPvReactPickerFor(pvReactPickerFor === m.id ? null : m.id)} className="px-1 py-0.5 rounded bg-white/5 hover:bg-white/10">
                        😀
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
                            className="px-1 py-0.5 rounded bg-white/5 hover:bg-white/10"
                          >
                            ✏️
                          </button>
                          <button
                            type="button"
                            title="Apagar mensagem"
                            aria-label="Apagar mensagem privada"
                            onClick={() => setPvConfirmingDeleteId(pvConfirmingDeleteId === m.id ? null : m.id)}
                            className="px-1 py-0.5 rounded bg-white/5 hover:bg-white/10"
                          >
                            🗑️
                          </button>
                        </>
                      )}
                    </span>
                  </div>
                  {reply && (
                    <p className="text-[11px] text-[var(--dim)] border-l-2 border-[var(--border-strong)] pl-2 mt-0.5 truncate">
                      ↩️ {reply.senderName}: {reply.text || "📷 Print"}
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
                        className="flex-1 bg-black/50 border border-[var(--border)] rounded-lg px-2 py-1 text-xs outline-none"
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
                        ✕
                      </button>
                    </form>
                  ) : (
                    <>
                      {m.text && (
                        <span className="text-zinc-400">
                          <PowerText text={m.text} usedPowers={m.usedPowers} powers={powersQuery.data?.powers ?? []} memberNames={[selfBase, baseMemberName(pvTarget?.name ?? "")]} selfBaseName={selfBase} />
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
                              className={`px-1.5 py-0.5 rounded-full border text-[11px] ${r.reactedByMe ? "bg-[var(--accent)]/20 border-[var(--accent)]/50 text-[#BFE97A]" : "bg-white/5 border-[var(--border)] hover:bg-white/10"}`}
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
                      <button type="button" onClick={() => deletePvMut.mutate(m.id)} className="px-2 py-0.5 rounded bg-[#3A2326] hover:bg-[#4A2C30] text-[#FF9A9E] font-semibold">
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
              );
            })}
          </div>
          {pvReplyTo && (
            <div className="px-3 pt-2 flex items-center gap-2 text-[11px] text-[var(--dim)] bg-[var(--surface)]">
              <span className="truncate">
                ↩️ Respondendo a <strong className="text-zinc-200">{pvReplyTo.senderName}</strong>: {pvReplyTo.text || "📷 Print"}
              </span>
              <button type="button" onClick={() => setPvReplyTo(null)} aria-label="Cancelar resposta" className="shrink-0 px-1 py-0.5 rounded bg-white/5 hover:bg-white/10">
                ✕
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
                ✕
              </button>
            </div>
          )}
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              if (!pvText.trim() && !pvImage) {
                setPvError("Escreva uma mensagem privada ou anexe um print.");
                return;
              }
              setPvError("");
              sendPvMut.mutate();
            }}
            className="p-2 border-t border-[var(--border)] flex gap-1.5 bg-[var(--surface)]"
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
                void (async () => {
                  try {
                    setPvImage(await processChatImage(f));
                    setPvImageName(f.name);
                  } catch (err) {
                    setPvError(err instanceof Error ? err.message : "Não consegui anexar essa imagem.");
                  }
                })();
              }}
            />
            <button type="button" onClick={() => pvImageInputRef.current?.click()} title="Anexar print" aria-label="Anexar print no PV" className="px-2 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs">
              📎
            </button>
            <input
              name="text"
              maxLength={2000}
              value={pvText}
              onChange={(e) => {
                setPvText(e.target.value);
                if (pvError) setPvError("");
              }}
              onPaste={(e) => {
                const file = Array.from(e.clipboardData.files).find((f) => f.type.startsWith("image/"));
                if (!file) return;
                e.preventDefault();
                void (async () => {
                  try {
                    setPvImage(await processChatImage(file));
                    setPvImageName(file.name || "print");
                  } catch (err) {
                    setPvError(err instanceof Error ? err.message : "Não consegui anexar essa imagem.");
                  }
                })();
              }}
              type="text"
              placeholder="Mensagem privada…"
              aria-label="Mensagem privada"
              className="flex-1 bg-black/50 border border-[var(--border)] rounded-lg px-2.5 py-1.5 text-xs outline-none"
            />
            <button type="submit" className={`${btnPrimary} text-xs px-3 py-1.5`}>
              Enviar
            </button>
          </form>
          {pvError && <p className="text-xs text-rose-300 px-3 py-1.5 bg-[var(--surface)]">{pvError}</p>}
        </div>
      )}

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

      {modal === "room" && (
        <Modal title={editingRoomId ? "Editar Sala (Texto + Voz)" : "Criar Nova Sala (Texto + Voz)"} onClose={() => setModal(null)}>
          <RoomForm
            key={editingRoomId ?? "new"}
            group={group}
            room={editingRoomId ? group.rooms.find((r) => r.id === editingRoomId) ?? null : null}
            canDelete={group.rooms.length > 1}
            onCancel={() => setModal(null)}
            onSave={(args) => saveRoomMut.mutate(args)}
            onDelete={() => deleteRoomMut.mutate()}
          />
        </Modal>
      )}

      {modal === "tags" && (
        <Modal title="🏷️ Gerenciador de Tags & Acessos (Admin)" onClose={() => setModal(null)} wide>
          <p className="text-xs text-[var(--dim)] -mt-2">Crie Tags e atribua aos membros para liberar acesso às salas restritas.</p>
          <TagManager
            group={group}
            canEdit={canEditTags}
            isAdmin={amAdmin}
            onCreate={(args) => createTagMut.mutate(args)}
            onToggle={(memberId, tagId) => toggleTagMut.mutate({ memberId, tagId })}
            onDeleteTag={(tagId) => deleteTagMut.mutate(tagId)}
            onSetTagPermission={(memberId, can) => setTagPermissionMut.mutate({ memberId, canEditTags: can })}
          />
        </Modal>
      )}

      {/* PiP flutuante (1.0.12, mockup Clean): ancorado no canto
          inferior direito da janela por padrão e arrastável pelo
          cabeçalho — nunca sobre o texto do chat. Fechar para de
          assistir; ⤢ volta ao palco; ⛶ tela cheia. */}
      {stageActive && allowed && stageMinimized && (
        <div
          ref={pipBoxRef}
          className={`pip-box fixed z-50 w-[320px] max-w-[calc(100vw-32px)] rounded-xl overflow-hidden border border-[var(--border)] bg-zinc-950 shadow-2xl${theaterMode === "pip" ? " pip-theater" : ""}`}
          style={pipPos ? { left: pipPos.x, top: pipPos.y } : { right: 16, bottom: 16 }}
        >
          <div
            className="flex items-center gap-1.5 px-2.5 py-1.5 bg-[var(--surface-2)] text-xs cursor-grab active:cursor-grabbing touch-none select-none"
            title="Arrastar para mover o mini-player"
            onPointerDown={(e) => {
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
            <span className="px-1.5 py-0.5 rounded bg-[#E5484D] text-white border border-[#E5484D] font-bold shrink-0">AO VIVO</span>
            <span className="font-semibold truncate flex-1">
              {displayedRemoteScreen ? `${sharerName(displayedRemoteScreen.peerId)} está transmitindo` : voice.sharing ? "Você está transmitindo" : remoteSharer ? `${remoteSharer.displayName} está transmitindo` : "Transmissão de tela"}
            </span>
            {voice.sharing && voice.isDesktop && (
              <button type="button" onClick={() => void voice.switchShareSource()} className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/10" title="Trocar a tela ou janela transmitida sem sair da voz" aria-label="Trocar fonte da transmissão">
                ⇄
              </button>
            )}
            <button type="button" onClick={() => toggleFullscreen(pipBoxRef.current, "pip")} className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/10" title={stageFullscreen || theaterMode ? "Sair da tela cheia (Esc)" : "Tela cheia"} aria-label="Tela cheia">
              ⛶
            </button>
            {/* No PiP só cabe o mudo (o slider fica no palco): o
                volume em si é o mesmo, lembrado. Só quando estou
                assistindo à tela de alguém — transmitindo sem
                assistir, a minha prévia é muda. */}
            {displayedRemoteScreen && (
              <button
                type="button"
                onClick={() => setScreenMuted((m) => !m)}
                className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/10"
                title={screenMuted ? "Ativar o som da transmissão" : "Silenciar a transmissão"}
                aria-label={screenMuted ? "Ativar o som da transmissão" : "Silenciar a transmissão"}
              >
                {screenMuted || screenVolume === 0 ? "🔇" : "🔊"}
              </button>
            )}
            <button type="button" onClick={() => setStageMinimized(false)} className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/10" title="Voltar ao palco" aria-label="Voltar ao palco">
              ⤢
            </button>
            <button
              type="button"
              onClick={() => {
                // Transmitindo, o ✕ só volta ao palco (o "Encerrar
                // Tela" é o que acaba a live). Assistindo, fecha a
                // live só para mim — a transmissão continua.
                if (voice.sharing) {
                  setStageMinimized(false);
                  return;
                }
                closeScreenForMe();
              }}
              className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/10"
              title={voice.sharing ? "Voltar ao palco" : "Fechar só para mim — a transmissão continua para os outros"}
              aria-label={voice.sharing ? "Voltar ao palco" : "Fechar transmissão só para mim"}
            >
              ✕
            </button>
          </div>
          {voice.sharing || displayedRemoteScreen ? (
            <video
              ref={pipVideoRef}
              autoPlay
              playsInline
              muted={voice.sharing && !displayedRemoteScreen}
              onDoubleClick={() => toggleFullscreen(pipBoxRef.current, "pip")}
              className="pip-video w-full aspect-video bg-black object-contain"
              aria-label="Transmissão de tela minimizada"
            />
          ) : (
            <div className="aspect-video bg-black flex flex-col items-center justify-center p-3 text-center">
              <p className="text-xs font-semibold">{voice.spectating ? "Conectando à transmissão…" : "Aguardando transmissão…"}</p>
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
          ownedMagics={state?.ownedMagics ?? []}
          catalog={catalogPowers}
          statusText={profileMember.isSelf ? (profile?.statusText ?? null) : null}
          nickCode={profileMember.isSelf ? (profile?.nickCode ?? null) : null}
          pawnFx={profile?.pawnFx ?? null}
          avatarUrl={profile?.avatarUrl ?? null}
          friendState={friendStateFor(profileMember.userId)}
          addFriendPending={sendFriendRequestByIdMut.isPending}
          onAddFriend={() => {
            if (profileMember.userId) sendFriendRequestByIdMut.mutate(profileMember.userId);
          }}
          onClose={() => setProfileMember(null)}
          onOpenShop={() => {
            setProfileMember(null);
            openShop("powers");
          }}
          onOpenBannerShop={() => {
            setProfileMember(null);
            openShop("banners");
          }}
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
          coins={profile.coins}
          bannerUrl={profile?.bannerUrl ?? null}
          about={profile?.about ?? null}
          voiceRoomLabel={voice.voiceRoomId && voicePanelRoom ? `${voicePanelRoom.roomName} / ${voicePanelRoom.groupName}` : null}
          onOpenVoice={() => {
            setProfileMember(null);
            setNavMode("group");
            setView("voice");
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
          statusText={hoverMember.member.isSelf ? (profile?.statusText ?? null) : null}
          nickCode={hoverMember.member.isSelf ? (profile?.nickCode ?? null) : null}
          pawnFx={profile?.pawnFx ?? null}
          avatarUrl={profile?.avatarUrl ?? null}
          onOpenShop={() => {
            clearHoverCard();
            openShop("powers");
          }}
          onOpenBannerShop={() => {
            clearHoverCard();
            openShop("banners");
          }}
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
          theme={profile.theme}
          onTheme={(t) => themeMut.mutate(t)}
          themeSaving={themeMut.isPending}
          showEffects={showEffects}
          onToggleEffects={() => setShowEffects((v) => !v)}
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
          lgpd={state?.lgpd ?? null}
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
              canMoveVoice={canEditTagsOf(menuGroup) && targetInVoice && !isSelfMenu}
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
              isAdminOrTagEditor={canEditTagsOf(g)}
              folders={(state?.folders ?? []).map((f) => ({ id: f.id, name: f.name }))}
              currentFolderId={folderOfGroup(g.id)?.id ?? null}
              onClose={close}
              onMarkRead={() => {
                markGroupReadMut.mutate({ groupId: g.id });
                notify("Grupo marcado como lido.");
                close();
              }}
              onCopyInvite={() => {
                const url = `${window.location.origin}/invite/${g.inviteCode}`;
                void navigator.clipboard?.writeText(url).catch(() => undefined);
                notify("Link de convite copiado");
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
              canManage={canEditTagsOf(rm.group)}
              categories={(rm.group.categories ?? []).map((c) => ({ id: c.id, name: c.name }))}
              onClose={close}
              onEdit={() => {
                setEditingRoomId(rm.room.id);
                setModal("room");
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
          onClose={() => setFolderMenu(null)}
          onRename={() => {
            setFolderRename({ id: folderMenu.folderId, name: folderMenu.folderName });
            setFolderName(folderMenu.folderName);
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
          <button type="button" onClick={() => void endCall(callState.callId)} className="px-3 py-1.5 rounded-lg bg-[#3A2326] hover:bg-[#4A2C30] text-[#FF9A9E] text-xs font-semibold">
            Encerrar chamada
          </button>
        </div>
      )}

      {callState?.phase === "calling" && (
        <Modal title={`📞 Chamando ${callState.targetName}…`} onClose={() => void endCall(callState.callId)}>
          <p className="text-sm text-[var(--dim)]">Aguardando {callState.targetName} atender a chamada…</p>
          <div className="flex justify-end">
            <button type="button" onClick={() => void endCall(callState.callId)} className="px-4 py-2 rounded-xl bg-[#3A2326] hover:bg-[#4A2C30] text-[#FF9A9E] text-sm font-semibold">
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
              className="px-4 py-2 rounded-xl bg-[#3A2326] hover:bg-[#4A2C30] text-[#FF9A9E] text-sm font-semibold"
            >
              Desfazer amizade
            </button>
          </div>
        </Modal>
      )}

      {serverSettingsGroup &&
        (() => {
          const g = serverSettingsGroup;
          const admin = isAdminOf(g);
          return (
            <Modal title={`⚙️ Config. do servidor — ${g.name}`} onClose={() => setServerSettingsGroup(null)} xwide>
              {/* Layout estilo Discord (1.0.14): sidebar esquerda com as
                  seções e o conteúdo à direita. Nenhuma função foi
                  removida — só reorganizada por aba. */}
              <div className="flex gap-5 items-start">
                <aside className="w-44 shrink-0 sticky top-0 space-y-1" aria-label="Seções das configurações do servidor">
                  {(
                    [
                      { id: "overview", label: "📋 Visão geral" },
                      { id: "invites", label: "🔗 Convites" },
                      { id: "roles", label: "👑 Cargos" },
                      { id: "tags", label: "🏷️ Tags" },
                      ...(admin
                        ? [
                            { id: "transfer", label: "🔄 Transferir admin" },
                            { id: "reports", label: "🚩 Denúncias" },
                            { id: "delete", label: "🗑️ Excluir grupo" },
                          ]
                        : []),
                    ] as { id: ServerSettingsTab; label: string }[]
                  ).map(({ id, label }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setServerSettingsTab(id)}
                      aria-current={serverSettingsTab === id ? "true" : undefined}
                      className={`w-full text-left px-3 py-2 rounded-lg text-sm font-medium transition ${
                        serverSettingsTab === id
                          ? "bg-white/10 text-white"
                          : id === "delete"
                            ? "text-rose-300 hover:bg-rose-500/10"
                            : "text-[var(--dim)] hover:bg-white/5 hover:text-white"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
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
                        const args: { groupId: string; name?: string; icon?: string } = { groupId: g.id };
                        if (serverSettingsName.trim() && serverSettingsName.trim() !== g.name) args.name = serverSettingsName.trim();
                        const iconToSave = serverSettingsIconUrl.trim() ? serverSettingsIconUrl.trim() : serverSettingsIcon;
                        if (iconToSave !== g.icon) args.icon = iconToSave;
                        if (args.name || args.icon) updateGroupMut.mutate(args);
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
                      onClick={() => {
                        const url = `${window.location.origin}/invite/${g.inviteCode}`;
                        void navigator.clipboard?.writeText(url).catch(() => undefined);
                        notify("Link de convite copiado");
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
                {/* Convites com expiração/uso (1.0.9): gerenciar os convites
                    ativos do grupo; o código principal continua acima. */}
                <GroupInvitesSection groupId={g.id} token={sessionToken ?? ""} notify={notify} />
                </>
                )}
                {serverSettingsTab === "tags" && (
                <section className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Tags &amp; Cargos</p>
                  <TagManager
                    group={g}
                    canEdit={canEditTagsOf(g)}
                    isAdmin={admin}
                    onCreate={(args) => createTagForMut.mutate({ groupId: g.id, ...args })}
                    onToggle={(memberId, tagId) => toggleTagForMut.mutate({ groupId: g.id, memberId, tagId })}
                    onDeleteTag={(tagId) => deleteTagForMut.mutate({ groupId: g.id, tagId })}
                    onSetTagPermission={(memberId, can) => setTagPermissionForMut.mutate({ groupId: g.id, memberId, canEditTags: can })}
                  />
                </section>
                )}
                {/* Cargos (1.0.13, item 8): criar, listar, editar,
                    excluir e reordenar os cargos do servidor. */}
                {serverSettingsTab === "roles" && (
                <section className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Cargos</p>
                  <RoleManager
                    group={g}
                    canManage={canManageRolesOf(g)}
                    onCreate={(args) => createRoleForMut.mutate({ groupId: g.id, ...args })}
                    onUpdate={(args) => updateRoleForMut.mutate({ groupId: g.id, ...args })}
                    onDelete={(roleId) => deleteRoleForMut.mutate({ groupId: g.id, roleId })}
                    onReorder={(roleIds) => reorderRolesForMut.mutate({ groupId: g.id, roleIds })}
                    onSetPermissions={(roleId, permissions) => setRolePermissionsForMut.mutate({ groupId: g.id, roleId, permissions })}
                  />
                </section>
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
                              {m.name}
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
                                  className="px-2 py-1 rounded-lg bg-[var(--accent)]/15 hover:bg-[var(--accent)]/25 text-[#BFE97A] text-[11px] font-semibold"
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
                            className="px-3 py-2 rounded-lg bg-[#3A2326] hover:bg-[#4A2C30] text-[#FF9A9E] text-sm font-semibold disabled:opacity-50"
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
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              if (!eventName.trim() || !eventWhen) return;
              const startsAt = new Date(eventWhen).getTime();
              if (Number.isNaN(startsAt)) return;
              createEventMut.mutate({
                groupId: eventModalGroup.id,
                roomId: eventRoomId || null,
                name: eventName.trim(),
                description: eventDesc.trim() || undefined,
                startsAt,
              });
              setEventModalGroup(null);
            }}
            className="space-y-3"
          >
            <div>
              <label htmlFor="event-name" className="block text-xs text-[var(--dim)] mb-1">Nome do evento</label>
              <input id="event-name" value={eventName} onChange={(e) => setEventName(e.target.value)} type="text" placeholder="Ex: Noite de jogos" className={inputCls} autoFocus />
            </div>
            <div>
              <label htmlFor="event-desc" className="block text-xs text-[var(--dim)] mb-1">Descrição (opcional)</label>
              <textarea id="event-desc" value={eventDesc} onChange={(e) => setEventDesc(e.target.value)} rows={3} placeholder="Detalhes do evento…" className={inputCls} />
            </div>
            <div>
              <label htmlFor="event-room" className="block text-xs text-[var(--dim)] mb-1">Sala</label>
              <select id="event-room" value={eventRoomId} onChange={(e) => setEventRoomId(e.target.value)} className={inputCls} aria-label="Sala do evento">
                <option value="">Sem sala específica</option>
                {eventModalGroup.rooms.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="event-when" className="block text-xs text-[var(--dim)] mb-1">Data e hora</label>
              <input id="event-when" value={eventWhen} onChange={(e) => setEventWhen(e.target.value)} type="datetime-local" className={inputCls} />
            </div>
            <div className="flex gap-2 justify-end">
              <button type="button" onClick={() => setEventModalGroup(null)} className={btnGhost}>
                Cancelar
              </button>
              <button type="submit" className={btnPrimary} disabled={createEventMut.isPending || !eventName.trim() || !eventWhen}>
                Criar evento
              </button>
            </div>
          </form>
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
              className="px-4 py-2 rounded-xl bg-[#3A2326] hover:bg-[#4A2C30] text-[#FF9A9E] text-sm font-semibold"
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
                { name: folderName.trim() },
                {
                  onSuccess: (res) => {
                    moveGroupToFolderMut.mutate({ groupId: target.id, folderId: res.folderId });
                    notify(`Pasta criada e grupo ${target.name} movido para ela.`);
                    setFolderCreateFor(null);
                  },
                },
              );
            }}
            className="space-y-3"
          >
            <input value={folderName} onChange={(e) => setFolderName(e.target.value)} type="text" placeholder="Nome da pasta" aria-label="Nome da pasta" className={inputCls} autoFocus />
            <p className="text-[11px] text-[var(--dim)]">O grupo {folderCreateFor.name} vai para a pasta nova.</p>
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
              className="px-4 py-2 rounded-xl bg-[#3A2326] hover:bg-[#4A2C30] text-[#FF9A9E] text-sm font-semibold"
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
              className="px-4 py-2 rounded-xl bg-[#3A2326] hover:bg-[#4A2C30] text-[#FF9A9E] text-sm font-semibold"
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
              className="px-4 py-2 rounded-xl bg-[#3A2326] hover:bg-[#4A2C30] text-[#FF9A9E] text-sm font-semibold"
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
          const close = () => setContextMenu(null);
          return (
            <>
              <button type="button" aria-label="Fechar menu da mensagem" className="fixed inset-0 z-40 cursor-default" onClick={close} />
              <div
                className="fixed z-50 w-56 rounded-xl bg-[var(--surface-2)] border border-[var(--border-strong)] shadow-2xl p-1.5 space-y-0.5"
                style={{ left: Math.max(8, Math.min(contextMenu.x, window.innerWidth - 232)), top: Math.max(8, Math.min(contextMenu.y, window.innerHeight - 260)) }}
                role="menu"
                aria-label="Opções da mensagem"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setReplyTo({ id: ctxMsg.id, senderName: ctxMsg.senderName, text: ctxMsg.text });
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
                  onClick={() => {
                    setReactPickerFor(ctxMsg.id);
                    close();
                  }}
                  className="w-full text-left px-3 py-2 rounded-lg text-sm hover:bg-white/10"
                >
                  😀 Reagir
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
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    togglePinMut.mutate(ctxMsg.id);
                    close();
                  }}
                  className="w-full text-left px-3 py-2 rounded-lg text-sm hover:bg-white/10"
                >
                  📌 {ctxMsg.pinned ? "Desafixar" : "Fixar"}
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
                    ➕ Adicionar {ctxMsg.senderName.split(" ")[0]} como amigo
                  </button>
                )}
                {ctxIsOwn && (
                  <>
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
                      ✏️ Editar
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setConfirmingDeleteId(ctxMsg.id);
                        close();
                      }}
                      className="w-full text-left px-3 py-2 rounded-lg text-sm text-rose-300 hover:bg-rose-500/15"
                    >
                      🗑️ Excluir
                    </button>
                  </>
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
    </ZoomContext.Provider>
  );
}

// ---------------------------------------------------------------------------
// Powers store + combination lab (xat-style powers, wiki combination rules)
// ---------------------------------------------------------------------------
type PowerItem = ApiResponse<typeof api, "getPowersCatalog">["powers"][number];
type PowerSource = ApiResponse<typeof api, "getPowersCatalog">["sources"][number];
type CollectionProgress = State["collections"][number];

const HAT_BASE = ["a", "b", "e", "f", "g", "p", "r", "t", "u", "w", "x"];
const SUPERFX_PAWNS = ["ballfx", "bitefx", "bubble", "clock", "coinfx", "energyfx", "firefx", "game21", "glitterfx", "illusion2", "magicfx", "phasefx1", "portalfx", "slimefx", "sparklefx", "starfall", "starman", "ufoscan"];
const EVERY_COLORS: { label: string; prefix: string }[] = [
  { label: "Verde", prefix: "Eh" },
  { label: "Rosa", prefix: "Ek" },
  { label: "Azul", prefix: "Eb" },
  { label: "Roxo", prefix: "Ep" },
  { label: "Dourado", prefix: "Eg" },
  { label: "Rubi", prefix: "Er" },
  { label: "Céu", prefix: "Ev" },
];
const SMILEY_MODS: { code: string; label: string; needs: string }[] = [
  { code: "r", label: "Vermelho (#r)", needs: "red" },
  { code: "g", label: "Verde (#g)", needs: "green" },
  { code: "b", label: "Azul (#b)", needs: "blue" },
  { code: "s", label: "Quadrado (#s)", needs: "square" },
  { code: "h", label: "Coração (#h)", needs: "heart" },
  { code: "m", label: "Espelhar (#m)", needs: "mirror" },
  { code: "i", label: "Inverter (#i)", needs: "invert" },
  { code: "f", label: "Fade (#f)", needs: "fade" },
  { code: "d", label: "Diamante (#d)", needs: "diamond" },
  { code: "o", label: "Octograma (#o)", needs: "octogram" },
  { code: "y", label: "Ciclo arco-íris (#y)", needs: "cycle" },
  { code: "x", label: "Hexágono (#x)", needs: "hexagon" },
  { code: "c", label: "Transparente (#c)", needs: "clear" },
];

function CodeBox({ code, notify }: { code: string; notify: (m: string) => void }) {
  return (
    <div className="flex items-center gap-2">
      <code className="mono flex-1 text-xs bg-black/50 border border-[var(--border)] rounded-lg px-3 py-2 break-all">{code}</code>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard?.writeText(code).catch(() => undefined);
          notify(`Código copiado: ${code}`);
        }}
        className={btnGhost}
        aria-label={`Copiar código ${code}`}
      >
        Copiar
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Estúdio de Nick: no xat a combinação vai DENTRO do nome —
// "Nick (glow#0#grad#...#r90#o1) (hat#Ekr)" — e aparece em toda conversa.
// Aqui o usuário monta com seletores de cor, vê a prévia ao vivo igual ao
// chat, salva no perfil e o estilo vale no chat, na lista de membros e no PV.
// O peão (bonequinho) ganha os efeitos Purple/Pink/Blueman/Gold/AllPowers/
// EveryPower, e a foto pode ser GIF animado com o power Animate.
// ---------------------------------------------------------------------------
type NickBuilderState = {
  glowOn: boolean;
  glowHex: string;
  mode: "solid" | "grad" | "flag" | "jewel";
  solidHex: string;
  gradHexes: string[];
  angle: number;
  wave: string;
  speed: string;
  flagCode: string;
  jewelHexes: string[];
  hatKind: "none" | "base" | "hats" | "egg" | "every";
  hatBase: string;
  hatHex: string;
  hatPawn: string;
  everyPrefix: string;
};

const NICK_DEFAULTS: NickBuilderState = {
  glowOn: false, glowHex: "#b45f04", mode: "grad", solidHex: "#ffd65a",
  gradHexes: ["#ff0000", "#ff9900", "#ffee00", "#33cc33", "#3399ff", "#9933ff"],
  angle: 90, wave: "#o1", speed: "#f3",
  flagCode: "br", jewelHexes: ["#81b3c2"],
  hatKind: "none", hatBase: "r", hatHex: "", hatPawn: "", everyPrefix: "Eh",
};

const FLAG_OPTIONS: { code: string; label: string }[] = [
  { code: "br", label: "Brasil (br)" },
  { code: "gb", label: "Reino Unido (gb)" },
  { code: "us", label: "EUA (us)" },
  { code: "au", label: "Austrália (au)" },
  { code: "so", label: "Somália (so)" },
  { code: "lc", label: "Santa Lúcia (lc)" },
  { code: "pt", label: "Portugal (pt)" },
  { code: "es", label: "Espanha (es)" },
  { code: "fr", label: "França (fr)" },
  { code: "de", label: "Alemanha (de)" },
  { code: "it", label: "Itália (it)" },
  { code: "ar", label: "Argentina (ar)" },
  { code: "mx", label: "México (mx)" },
  { code: "nfl", label: "NFL (nfl)" },
  { code: "x", label: "X (x)" },
];

const NICK_PRESETS: { name: string; emoji: string; desc: string; state: Partial<NickBuilderState> }[] = [
  { name: "Arco-íris em Onda", emoji: "🌈", desc: "Namegrad + Namewave", state: { mode: "grad", gradHexes: ["#ff0000", "#ff9900", "#ffee00", "#33cc33", "#3399ff", "#9933ff"], angle: 90, wave: "#o1", speed: "#f3", glowOn: false } },
  { name: "Ouro Real", emoji: "👑", desc: "Gradiente dourado + coroa", state: { mode: "grad", gradHexes: ["#fff1df", "#f9d788", "#ffd65a", "#b45f04"], angle: 90, wave: "", speed: "", glowOn: true, glowHex: "#b45f04", hatKind: "hats", hatBase: "C" } },
  { name: "Neon Cyber", emoji: "💠", desc: "Ciano e roxo em onda rápida", state: { mode: "grad", gradHexes: ["#00f3ff", "#199aaf", "#7b2ff7"], angle: 75, wave: "#o2", speed: "", glowOn: true, glowHex: "#00ffff" } },
  { name: "Rubi Carmesim", emoji: "🔥", desc: "Vermelho intenso com brilho", state: { mode: "grad", gradHexes: ["#ff4b4b", "#ff9999", "#8b0000"], angle: 50, wave: "", speed: "", glowOn: true, glowHex: "#8b0000" } },
  { name: "Gelo Azul", emoji: "❄️", desc: "Azul e branco deslizando", state: { mode: "grad", gradHexes: ["#0080ff", "#fefefe", "#0080ff"], angle: 90, wave: "#o1", speed: "", glowOn: true, glowHex: "#045fb4" } },
  { name: "Rosa Choque", emoji: "🌸", desc: "Rosa vibrante em onda veloz", state: { mode: "grad", gradHexes: ["#d791bf", "#e7bdd8", "#ff1c8e"], angle: 20, wave: "#o3", speed: "#f1", glowOn: true, glowHex: "#ff1c8e" } },
  { name: "Galáxia Roxa", emoji: "🟣", desc: "Roxo espacial com brilho", state: { mode: "grad", gradHexes: ["#7464ad", "#589ac9", "#00ffe7"], angle: 45, wave: "#o2", speed: "", glowOn: true, glowHex: "#3b005c" } },
  { name: "Ovo Dourado", emoji: "🥚", desc: "AllPowers: (hat#e) + nome ouro", state: { mode: "solid", solidHex: "#ffd700", glowOn: true, glowHex: "#000001", hatKind: "egg" } },
  { name: "Slime FX", emoji: "🟢", desc: "Peão Superfx (hat#x#slimefx)", state: { mode: "solid", solidHex: "#7cfc00", glowOn: true, glowHex: "#006400", hatKind: "base", hatBase: "x", hatPawn: "slimefx" } },
  { name: "Esmeralda EveryPower", emoji: "💚", desc: "Peão esmeralda (hat#Ehh)", state: { mode: "solid", solidHex: "#00ff7f", glowOn: true, glowHex: "#006400", hatKind: "every", everyPrefix: "Eh", hatBase: "h" } },
  { name: "Dourado Real (xat)", emoji: "🏆", desc: "Exemplo real: (glow#000001#grad#b45f04#fefeb4#fefeb4#r90#o2)", state: { mode: "grad", gradHexes: ["#b45f04", "#fefeb4", "#fefeb4"], angle: 90, wave: "#o2", speed: "", glowOn: true, glowHex: "#000001" } },
  { name: "Bandeira do Brasil", emoji: "🇧🇷", desc: "Nameflag: (glow#010101#flag#br#d#g2) — exemplo real da wiki", state: { mode: "flag", flagCode: "br", glowOn: true, glowHex: "#010101" } },
  { name: "Gema Jewel Azul", emoji: "💎", desc: "Ruby/Jewel real: (glow#0#jewel#81B3C2#r145) — nick da Marilia no xat", state: { mode: "jewel", jewelHexes: ["#81b3c2"], glowOn: false } },
  { name: "Gema Branca", emoji: "🤍", desc: "Ruby/Jewel: (glow#0#jewel#ffffff) gema branca girando", state: { mode: "jewel", jewelHexes: ["#ffffff"], glowOn: false } },
];

function toHexColor(c: string | null): string {
  if (!c) return "#ffffff";
  if (c.startsWith("#")) return c;
  const m = /rgb\((\d+),\s*(\d+),\s*(\d+)\)/.exec(c);
  if (!m) return "#ffffff";
  return `#${[m[1], m[2], m[3]].map((v) => Number(v ?? 0).toString(16).padStart(2, "0")).join("")}`;
}

function builderFromCode(code: string | null): NickBuilderState {
  const b: NickBuilderState = { ...NICK_DEFAULTS, gradHexes: [...NICK_DEFAULTS.gradHexes] };
  if (!code) return b;
  // A saved code is authoritative: wave/speed start empty and are only set
  // by what the code itself carries (no silent #f3 added on re-save).
  b.wave = "";
  b.speed = "";
  for (const match of code.matchAll(/\((glow|hat)(#[^()]*)?\)/gi)) {
    const base = (match[1] ?? "").toLowerCase();
    const parts = `${base}${match[2] ?? ""}`.split("#").map((s) => s.trim());
    if (base === "glow") {
      const glowSeg = parts[1] ?? "";
      if (glowSeg && glowSeg !== "0") { b.glowOn = true; b.glowHex = toHexColor(resolveXatColor(glowSeg)); }
      const second = (parts[2] ?? "").toLowerCase();
      if (second === "flag") {
        const third = (parts[3] ?? "").toLowerCase();
        if (third === "jewel") {
          b.mode = "jewel";
          const colors: string[] = [];
          for (const seg of parts.slice(4)) {
            const c = resolveXatColor(seg);
            if (c) colors.push(toHexColor(c));
          }
          if (colors.length > 0) b.jewelHexes = colors.slice(0, 3);
        } else {
          b.mode = "flag";
          b.flagCode = third || "br";
        }
      } else if (second === "jewel") {
        b.mode = "jewel";
        const colors: string[] = [];
        for (const seg of parts.slice(3)) {
          const s = seg.trim().toLowerCase();
          if (/^[refducg][0-9]*$/.test(s)) continue;
          const c = resolveXatColor(s);
          if (c) colors.push(toHexColor(c));
        }
        if (colors.length > 0) b.jewelHexes = colors.slice(0, 3);
      } else if (second === "grad") {
        b.mode = "grad";
        const colors: string[] = [];
        for (const seg of parts.slice(3)) {
          const s = seg.trim().toLowerCase();
          const rot = /^r(-?\d+)$/.exec(s);
          if (rot) { b.angle = Number(rot[1]); continue; }
          if (/^o[0-3]$/.test(s)) { b.wave = `#${s}`; continue; }
          if (/^f[134]$/.test(s)) { b.speed = `#${s}`; continue; }
          if (/^s\d+$/.test(s)) continue;
          const c = resolveXatColor(s);
          if (c) colors.push(toHexColor(c));
        }
        if (colors.length > 0) b.gradHexes = colors.slice(0, 6);
      } else if (second) {
        b.mode = "solid";
        b.solidHex = toHexColor(resolveXatColor(second));
      }
    } else {
      const segs = parts.slice(1);
      const first = segs[0] ?? "";
      if (first.toLowerCase() === "e") b.hatKind = "egg";
      else if (first.length === 3 && /^e/i.test(first)) { b.hatKind = "every"; b.everyPrefix = first.slice(0, 2); b.hatBase = first.slice(2) || "h"; }
      else if (/^[SCPWHOGFJ]$/.test(first)) { b.hatKind = "hats"; b.hatBase = first; }
      else if (first) { b.hatKind = "base"; b.hatBase = first; }
      for (const seg of segs.slice(1)) {
        const s = seg.trim();
        if (/^[0-9a-f]{6}$/i.test(s)) b.hatHex = `#${s.toLowerCase()}`;
        else if (s) b.hatPawn = s.toLowerCase();
      }
    }
  }
  return b;
}

function buildNickCode(b: NickBuilderState): string {
  const noHash = (h: string) => h.replace(/^#/, "").toLowerCase();
  const glowSeg = b.glowOn ? noHash(b.glowHex) : "0";
  const glowCode = b.mode === "grad"
    ? `(glow#${glowSeg}#grad${b.gradHexes.map((h) => `#${noHash(h)}`).join("")}#r${b.angle}${b.wave}${b.speed})`
    : b.mode === "flag"
      ? `(glow#${glowSeg}#flag#${b.flagCode})`
      : b.mode === "jewel"
        ? `(glow#${glowSeg}#jewel${b.jewelHexes.map((h) => `#${noHash(h)}`).join("")})`
        : `(glow#${glowSeg}#${noHash(b.solidHex)})`;
  let hatCode = "";
  if (b.hatKind === "egg") hatCode = "(hat#e)";
  else if (b.hatKind === "every") hatCode = b.hatPawn ? `(hat#${b.everyPrefix}h#${b.hatPawn})` : `(hat#${b.everyPrefix}${b.hatBase})`;
  else if (b.hatKind === "base" || b.hatKind === "hats") {
    hatCode = b.hatPawn
      ? `(hat#${b.hatBase}#${b.hatPawn})`
      : `(hat#${b.hatBase}${b.hatHex ? `#${noHash(b.hatHex)}` : ""})`;
  }
  return [glowCode, hatCode].filter(Boolean).join(" ");
}

const PAWN_FX_OPTIONS: { id: string; label: string; emoji: string; reqLabel: string }[] = [
  { id: "none", label: "Padrão", emoji: "⚪", reqLabel: "" },
  { id: "purple", label: "Purple", emoji: "🟣", reqLabel: "power Purple" },
  { id: "pink", label: "Pink", emoji: "🌸", reqLabel: "power Pink" },
  { id: "blueman", label: "Blueman", emoji: "🔵", reqLabel: "power Blueman" },
  { id: "gold", label: "Gold", emoji: "🥇", reqLabel: "power Gold" },
  { id: "allpowers", label: "AllPowers", emoji: "🚀", reqLabel: "conjunto AllPowers" },
  { id: "everypower", label: "EveryPower", emoji: "💚", reqLabel: "conjunto EveryPower" },
];

function NickStudio({
  displayName,
  pawn,
  powers,
  collections,
  ownedMagics,
  savedNickCode,
  savedStatus,
  savedPawnFx,
  savedAvatar,
  userId,
  onSave,
  saving,
  notify,
}: {
  displayName: string;
  pawn: string;
  powers: PowerItem[];
  collections: CollectionProgress[];
  ownedMagics: string[];
  savedNickCode: string | null;
  savedStatus: string | null;
  savedPawnFx: string | null;
  savedAvatar: string | null;
  /** Id da conta (1.0.15): avatar padrão determinístico na prévia quando
      não há foto — o peão genérico 👤 não aparece mais. */
  userId?: string | null;
  onSave: (args: { nickCode: string; statusText: string; pawnFx: "none" | "purple" | "pink" | "blueman" | "gold" | "allpowers" | "everypower"; avatarUrl: string }) => void;
  saving: boolean;
  notify: (m: string) => void;
}) {
  const [b, setB] = useState<NickBuilderState>(() => builderFromCode(savedNickCode));
  const savedStatusParts = parseStatus(savedStatus);
  const [status, setStatus] = useState(savedStatusParts.text);
  const [statusGlowOn, setStatusGlowOn] = useState(!!savedStatusParts.glow);
  const [statusGlowHex, setStatusGlowHex] = useState(() => toHexColor(savedStatusParts.glow));
  const [statusColorOn, setStatusColorOn] = useState(!!savedStatusParts.color);
  const [statusColorHex, setStatusColorHex] = useState(() => toHexColor(savedStatusParts.color ?? "#ffffff"));
  const [statusFx, setStatusFx] = useState(savedStatusParts.fx);
  // Status final na sintaxe do xat: TEXTO#GLOW#COR + #fx:efeito (Statusfx).
  const composedStatus = (() => {
    const base = status.trim();
    if (!base) return "";
    let out = base;
    if (statusGlowOn || statusColorOn) out += `#${statusGlowOn ? statusGlowHex.replace(/^#/, "").toLowerCase() : "0"}`;
    if (statusColorOn) out += `#${statusColorHex.replace(/^#/, "").toLowerCase()}`;
    if (statusFx) out += `#fx:${statusFx}`;
    return out;
  })();
  const [pawnFx, setPawnFx] = useState(savedPawnFx ?? "none");
  const [avatar, setAvatar] = useState(savedAvatar ?? "");
  const [avatarError, setAvatarError] = useState("");
  const patch = (p: Partial<NickBuilderState>) => setB((cur) => ({ ...cur, ...p }));

  const code = buildNickCode(b);
  const ownedSet = new Set(ownedMagics);
  const collUnlocked = (id: string) => collections.find((c) => c.id === id)?.unlocked ?? false;
  const powerName = (id: string) => powers.find((p) => p.id === id)?.name ?? id;

  // Requirements of the current combination (mirror of the server rules).
  const reqs = new Set<string>();
  reqs.add("nameglow");
  reqs.add("namecolor");
  if (b.mode === "grad") reqs.add("namegrad");
  if (b.mode === "flag") reqs.add("nameflag");
  if (b.mode === "jewel") reqs.add("ruby");
  if (b.wave || b.speed) reqs.add("namewave");
  if (b.hatKind === "base") reqs.add("hat");
  if (b.hatKind === "hats") { reqs.add("hat"); reqs.add("hats"); }
  if (b.hatPawn && ownedSet.has(b.hatPawn)) reqs.add(b.hatPawn);
  if (status.trim()) reqs.add("status");
  if (status.trim() && statusGlowOn) reqs.add("statusglow");
  if (status.trim() && statusColorOn) { reqs.add("statusglow"); reqs.add("statuscolor"); }
  if (status.trim() && statusFx) reqs.add("statusfx");
  const collReqs: string[] = [];
  if (b.hatKind === "egg") collReqs.push("allpowers");
  if (b.hatKind === "every") collReqs.push("everypower");
  if (pawnFx === "allpowers") collReqs.push("allpowers");
  if (pawnFx === "everypower") collReqs.push("everypower");
  const pawnPowerReq = pawnFx === "purple" ? "purple" : pawnFx === "pink" ? "pink" : pawnFx === "blueman" ? "blueman" : pawnFx === "gold" ? "goldpawn" : null;
  if (pawnPowerReq) reqs.add(pawnPowerReq);
  // GIF de avatar é gratuito para todos desde a 1.0.2 (o power Animate
  // não é mais exigido) — por isso não entra nos requisitos.
  const missing = [...reqs].filter((r) => !ownedSet.has(r)).map(powerName);
  for (const c of collReqs) if (!collUnlocked(c)) missing.push(c === "allpowers" ? "AllPowers (conjunto)" : "EveryPower (conjunto)");
  const canSave = missing.length === 0;

  const onAvatarFile = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) { setAvatarError("Escolha um arquivo de imagem (foto ou GIF)."); return; }
    if (file.size > 350 * 1024) { setAvatarError("Imagem muito grande: use uma foto ou GIF de até 350 KB."); return; }
    const reader = new FileReader();
    reader.onload = () => { setAvatar(typeof reader.result === "string" ? reader.result : ""); setAvatarError(""); };
    reader.onerror = () => setAvatarError("Não consegui ler esse arquivo.");
    reader.readAsDataURL(file);
  };

  const previewStyle = nickCss(parseNickCode(code));

  return (
    <section className="relative overflow-hidden bg-[var(--surface)] border border-[var(--border)] rounded-2xl" aria-label="Estúdio de Nick estilo xat">
      <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#76B900] via-[#BFE97A] to-[#76B900]" aria-hidden="true" />
      <div className="p-5 space-y-5">
        <p className="text-xs text-[var(--dim)] leading-relaxed">
          No xat, a combinação vai <strong className="text-zinc-100">dentro do seu nome</strong> e aparece em toda conversa: brilho, cor, gradiente em onda, bandeira, gema, chapéu no peão e status.
          Correção do xat: o Nameglow <strong className="text-zinc-100">não tem smilie de chat</strong> — o efeito de verdade é o código (glow) dentro do nome.
        </p>

        {/* Live preview: simula a sua linha no chat e na lista de membros */}
        <div className="grid md:grid-cols-2 gap-3">
          <div className="rounded-xl bg-black/45 border border-[var(--border)] p-4">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--muted)] mb-3">Prévia — você no chat</p>
            <div className="flex items-start gap-3">
              <PawnBadge pawn={pawn} nickCode={code} pawnFx={pawnFx === "none" ? null : pawnFx} avatarUrl={avatar || null} userId={userId} big />
              <div className="min-w-0">
                <span className={`text-lg font-bold ${previewStyle.className}`} style={previewStyle.style}>{displayName}</span>
                {status.trim() && <p className="text-xs text-[var(--dim)] italic"><StyledStatus raw={composedStatus} /></p>}
                <p className="text-sm text-zinc-300 mt-1.5">Olha essa combinação! <PowerText text="(smile#r) (hat#h#slimefx)" usedPowers={["smile", "red", "hat", "slimefx"]} powers={powers} /></p>
              </div>
            </div>
          </div>
          <div className="rounded-xl bg-black/45 border border-[var(--border)] p-4">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--muted)] mb-3">Prévia — lista de membros (lado direito)</p>
            <div className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]">
              <PawnBadge pawn={pawn} nickCode={code} pawnFx={pawnFx === "none" ? null : pawnFx} avatarUrl={avatar || null} userId={userId} />
              <div className="min-w-0">
                <span className={`text-sm font-bold ${previewStyle.className}`} style={previewStyle.style}>{displayName}</span>
                {status.trim() ? <p className="text-[11px] text-[var(--dim)] truncate"><StyledStatus raw={composedStatus} /></p> : <p className="text-[11px] text-[var(--muted)]">Sem status</p>}
              </div>
              {pawnFx !== "none" && <span className="ml-auto text-[10px] px-2 py-0.5 rounded-full bg-white/5 border border-[var(--border)] font-bold">{PAWN_FX_OPTIONS.find((o) => o.id === pawnFx)?.label}</span>}
            </div>
            <p className="text-[11px] text-[var(--muted)] mt-3 leading-relaxed">O bonequinho mostra o chapéu do Hat, a gema do EveryPower e o efeito de peão escolhido (Purple, AllPowers…). Com foto, ela substitui o emoji do peão.</p>
          </div>
        </div>

        {/* Presets */}
        <div>
          <p className="text-xs font-bold text-[var(--dim)] mb-2">⚡ Combinações prontas — toque para carregar na prévia:</p>
          <div className="flex gap-2 overflow-x-auto custom-scroll pb-1">
            {NICK_PRESETS.map((p) => (
              <button
                key={p.name}
                type="button"
                onClick={() => { patch(p.state); notify(`Combinação "${p.name}" carregada na prévia.`); }}
                className="shrink-0 w-40 text-left p-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] hover:border-amber-400/50 transition-colors"
                aria-label={`Carregar combinação pronta ${p.name}`}
              >
                <span className="power-icon-anim text-xl">{p.emoji}</span>
                <span className="block text-xs font-bold mt-1.5">{p.name}</span>
                <span className="block text-[10px] text-[var(--muted)] mt-0.5">{p.desc}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="grid md:grid-cols-2 gap-4">
          {/* Name builder */}
          <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-xl p-4 space-y-3">
            <h3 className="font-bold text-sm">✨ Nome — Nameglow · Namecolor · Namegrad · Namewave · Nameflag · Jewel</h3>
            <div className="flex items-center gap-3 flex-wrap">
              <label className="flex items-center gap-2 text-xs text-[var(--dim)]">
                <input type="checkbox" checked={b.glowOn} onChange={(e) => patch({ glowOn: e.target.checked })} aria-label="Ativar brilho Nameglow" />
                Brilho (Nameglow)
              </label>
              <input type="color" value={b.glowHex} onChange={(e) => patch({ glowHex: e.target.value, glowOn: true })} aria-label="Cor do brilho do nome" className="w-10 h-8 rounded cursor-pointer bg-transparent" />
              <div className="flex rounded-lg overflow-hidden border border-[var(--border)] flex-wrap" role="group" aria-label="Tipo de cor do nome">
                <button type="button" aria-pressed={b.mode === "solid"} onClick={() => patch({ mode: "solid" })} className={`px-3 py-1.5 text-xs font-bold ${b.mode === "solid" ? "bg-[var(--accent)] text-[var(--accent-ink)]" : "bg-black/30 text-[var(--dim)]"}`}>Cor sólida</button>
                <button type="button" aria-pressed={b.mode === "grad"} onClick={() => patch({ mode: "grad" })} className={`px-3 py-1.5 text-xs font-bold ${b.mode === "grad" ? "bg-[var(--accent)] text-[var(--accent-ink)]" : "bg-black/30 text-[var(--dim)]"}`}>Gradiente</button>
                <button type="button" aria-pressed={b.mode === "flag"} onClick={() => patch({ mode: "flag" })} className={`px-3 py-1.5 text-xs font-bold ${b.mode === "flag" ? "bg-[var(--accent)] text-[var(--accent-ink)]" : "bg-black/30 text-[var(--dim)]"}`}>🏳️ Bandeira</button>
                <button type="button" aria-pressed={b.mode === "jewel"} onClick={() => patch({ mode: "jewel" })} className={`px-3 py-1.5 text-xs font-bold ${b.mode === "jewel" ? "bg-[var(--accent)] text-[var(--accent-ink)]" : "bg-black/30 text-[var(--dim)]"}`}>💎 Gema</button>
              </div>
              {b.mode === "solid" && (
                <label className="flex items-center gap-2 text-xs text-[var(--dim)]">
                  Cor do nome
                  <input type="color" value={b.solidHex} onChange={(e) => patch({ solidHex: e.target.value })} aria-label="Cor sólida do nome" className="w-10 h-8 rounded cursor-pointer bg-transparent" />
                </label>
              )}
            </div>
            {b.mode === "grad" && (
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs text-[var(--dim)]">Cores do gradiente:</span>
                  {b.gradHexes.map((h, i) => (
                    <span key={i} className="relative inline-flex">
                      <input type="color" value={h} onChange={(e) => patch({ gradHexes: b.gradHexes.map((x, j) => (j === i ? e.target.value : x)) })} aria-label={`Cor ${i + 1} do gradiente`} className="w-9 h-8 rounded cursor-pointer bg-transparent" />
                      {b.gradHexes.length > 2 && (
                        <button type="button" onClick={() => patch({ gradHexes: b.gradHexes.filter((_, j) => j !== i) })} aria-label={`Remover cor ${i + 1} do gradiente`} className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-rose-500 text-white text-[9px] leading-none">✕</button>
                      )}
                    </span>
                  ))}
                  {b.gradHexes.length < 6 && (
                    <button type="button" onClick={() => patch({ gradHexes: [...b.gradHexes, "#ffffff"] })} className="px-2 py-1 rounded-lg bg-white/5 border border-[var(--border)] text-xs" aria-label="Adicionar cor ao gradiente">+ cor</button>
                  )}
                </div>
                <div className="h-3 rounded-full border border-[var(--border)]" style={{ backgroundImage: `linear-gradient(${b.angle}deg, ${b.gradHexes.join(", ")})` }} aria-hidden="true" />
                <div className="grid grid-cols-3 gap-2">
                  <label className="text-xs text-[var(--dim)] space-y-1">
                    <span>Giro: {b.angle}°</span>
                    <input type="range" min={0} max={180} step={5} value={b.angle} onChange={(e) => patch({ angle: Number(e.target.value) })} aria-label="Ângulo do gradiente" className="w-full" />
                  </label>
                  <label className="text-xs text-[var(--dim)] space-y-1">
                    <span>Onda (Namewave)</span>
                    <select value={b.wave} onChange={(e) => patch({ wave: e.target.value })} aria-label="Movimento Namewave" className={inputCls}>
                      <option value="">Sem onda</option>
                      <option value="#o1">Onda #o1</option>
                      <option value="#o2">Onda #o2</option>
                      <option value="#o3">Onda #o3</option>
                      <option value="#o0">Sólido #o0</option>
                    </select>
                  </label>
                  <label className="text-xs text-[var(--dim)] space-y-1">
                    <span>Velocidade</span>
                    <select value={b.speed} onChange={(e) => patch({ speed: e.target.value })} aria-label="Velocidade Namewave" className={inputCls}>
                      <option value="">Padrão</option>
                      <option value="#f1">#f1 rápida</option>
                      <option value="#f3">#f3 média</option>
                      <option value="#f4">#f4 lenta</option>
                    </select>
                  </label>
                </div>
              </div>
            )}
            {b.mode === "flag" && (
              <div className="space-y-2">
                <label className="text-xs text-[var(--dim)] space-y-1 block">
                  <span>🏳️ Nameflag — a bandeira vira a textura do nome e desliza/gira (power Nameflag, épico)</span>
                  <select value={b.flagCode} onChange={(e) => patch({ flagCode: e.target.value })} aria-label="País da bandeira do nome" className={inputCls}>
                    {FLAG_OPTIONS.map((f) => <option key={f.code} value={f.code}>{f.label}</option>)}
                  </select>
                </label>
                <p className="text-[11px] text-[var(--muted)]">Código gerado: (glow#…#flag#{b.flagCode}) — igual ao xat: (glow#010101#flag#br#d#g2).</p>
              </div>
            )}
            {b.mode === "jewel" && (
              <div className="space-y-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs text-[var(--dim)]">💎 Ruby/Jewel — cor(es) da gema facetada que gira e brilha nas letras:</span>
                  {b.jewelHexes.map((h, i) => (
                    <span key={i} className="relative inline-flex">
                      <input type="color" value={h} onChange={(e) => patch({ jewelHexes: b.jewelHexes.map((x, j) => (j === i ? e.target.value : x)) })} aria-label={`Cor ${i + 1} da gema`} className="w-9 h-8 rounded cursor-pointer bg-transparent" />
                      {b.jewelHexes.length > 1 && (
                        <button type="button" onClick={() => patch({ jewelHexes: b.jewelHexes.filter((_, j) => j !== i) })} aria-label={`Remover cor ${i + 1} da gema`} className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-rose-500 text-white text-[9px] leading-none">✕</button>
                      )}
                    </span>
                  ))}
                  {b.jewelHexes.length < 3 && (
                    <button type="button" onClick={() => patch({ jewelHexes: [...b.jewelHexes, "#ffff00"] })} className="px-2 py-1 rounded-lg bg-white/5 border border-[var(--border)] text-xs" aria-label="Adicionar cor à gema">+ cor</button>
                  )}
                </div>
                <p className="text-[11px] text-[var(--muted)]">Igual ao xat: (glow#0#jewel#81B3C2#r145). Sem EveryPower, o xat limita o verde da gema — aqui a cor é exata.</p>
              </div>
            )}
            <div className="space-y-2">
              <label className="block text-xs text-[var(--dim)] space-y-1">
                <span>💬 Status — aparece abaixo do seu nome na lista (power Status{ownedSet.has("statusglow") ? " + Statusglow" : ""}{ownedSet.has("statuscolor") ? " + Statuscolor" : ""}{ownedSet.has("statusfx") ? " + Statusfx" : ""})</span>
                <input {...FIELDS.updateNickStyle.statusText} value={status} onChange={(e) => setStatus(e.target.value)} type="text" placeholder="Ex: jogando com os amigos 🎮" aria-label="Texto de status abaixo do nome" className={inputCls} />
              </label>
              <div className="flex items-center gap-3 flex-wrap text-xs text-[var(--dim)]">
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={statusGlowOn} onChange={(e) => setStatusGlowOn(e.target.checked)} aria-label="Ativar brilho do status (Statusglow)" />
                  Brilho (Statusglow)
                  <input type="color" value={statusGlowHex} onChange={(e) => { setStatusGlowHex(e.target.value); setStatusGlowOn(true); }} aria-label="Cor do brilho do status" className="w-8 h-7 rounded cursor-pointer bg-transparent" />
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={statusColorOn} onChange={(e) => setStatusColorOn(e.target.checked)} aria-label="Ativar cor do texto do status (Statuscolor)" />
                  Cor do texto (Statuscolor)
                  <input type="color" value={statusColorHex} onChange={(e) => { setStatusColorHex(e.target.value); setStatusColorOn(true); }} aria-label="Cor do texto do status" className="w-8 h-7 rounded cursor-pointer bg-transparent" />
                </label>
                <label className="flex items-center gap-1.5">
                  <span>Efeito (Statusfx)</span>
                  <select value={statusFx} onChange={(e) => setStatusFx(e.target.value)} aria-label="Efeito animado do status (Statusfx)" className={inputCls}>
                    <option value="">Sem efeito</option>
                    <option value="scroll-left">Rolar ← Scroll Left</option>
                    <option value="bounce">Quicar (Bounce)</option>
                    <option value="shake">Sacudir (Shake)</option>
                    <option value="fade-out">Sumir (Fade-Out)</option>
                    <option value="wave">Onda (Wave)</option>
                    <option value="typing">Digitando (Typing)</option>
                  </select>
                </label>
              </div>
              <p className="text-[11px] text-[var(--muted)]">Sintaxe do xat: $status=TEXTO#GLOW#COR — ex. real: $status=(Frase Status)#B45f04#FEFCB4 (dourado).</p>
            </div>
          </div>

          {/* Pawn + hat + photo */}
          <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-xl p-4 space-y-3">
            <h3 className="font-bold text-sm">🎩 Peão e chapéu — Hat · Hats · Superfx · EveryPower</h3>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-[var(--dim)] space-y-1">
                <span>Chapéu</span>
                <select value={b.hatKind === "none" ? "none" : b.hatKind === "egg" ? "egg" : b.hatKind === "every" ? "every" : b.hatBase} onChange={(e) => {
                  const v = e.target.value;
                  if (v === "none") patch({ hatKind: "none" });
                  else if (v === "egg") patch({ hatKind: "egg" });
                  else if (v === "every") patch({ hatKind: "every" });
                  else if (/^[SCPWHOGFJ]$/.test(v)) patch({ hatKind: "hats", hatBase: v });
                  else patch({ hatKind: "base", hatBase: v });
                }} aria-label="Chapéu do peão" className={inputCls}>
                  <option value="none">Sem chapéu</option>
                  <optgroup label="Hat">
                    <option value="h">Base do peão (h)</option>
                    {HAT_BASE.filter((h) => h !== "e").map((h) => <option key={h} value={h}>Chapéu ({h})</option>)}
                  </optgroup>
                  <optgroup label="Hats">
                    {["S", "C", "P", "W", "H", "O", "G", "F", "J"].map((h) => <option key={h} value={h}>{h === "C" ? "Coroa (C)" : h === "S" ? "Óculos (S)" : h === "P" ? "Pirata (P)" : h === "O" ? "Cowboy (O)" : h === "G" ? "Formatura (G)" : `Chapéu (${h})`}</option>)}
                  </optgroup>
                  <option value="egg">🥚 Ovo Dourado — AllPowers (hat#e)</option>
                  <option value="every">💚 Peão EveryPower</option>
                </select>
              </label>
              <label className="text-xs text-[var(--dim)] space-y-1">
                <span>Peão Superfx (troca o chapéu pelo efeito)</span>
                <select value={b.hatPawn} onChange={(e) => patch({ hatPawn: e.target.value, hatKind: b.hatKind === "none" ? "base" : b.hatKind, hatBase: b.hatKind === "none" ? "h" : b.hatBase })} aria-label="Peão Superfx do chapéu" className={inputCls}>
                  <option value="">Nenhum</option>
                  {SUPERFX_PAWNS.map((pw) => <option key={pw} value={pw}>{pw}</option>)}
                </select>
              </label>
              {b.hatKind === "every" && (
                <label className="text-xs text-[var(--dim)] space-y-1">
                  <span>Cor da gema EveryPower</span>
                  <select value={b.everyPrefix} onChange={(e) => patch({ everyPrefix: e.target.value })} aria-label="Cor da gema EveryPower" className={inputCls}>
                    {EVERY_COLORS.map((c) => <option key={c.prefix} value={c.prefix}>{c.label} (hat#{c.prefix}h)</option>)}
                  </select>
                </label>
              )}
              {(b.hatKind === "base" || b.hatKind === "hats") && !b.hatPawn && (
                <label className="text-xs text-[var(--dim)] space-y-1">
                  <span>Cor do chapéu (opcional)</span>
                  <span className="flex items-center gap-2">
                    <input type="color" value={b.hatHex || "#ff0000"} onChange={(e) => patch({ hatHex: e.target.value })} aria-label="Cor do chapéu" className="w-9 h-8 rounded cursor-pointer bg-transparent" />
                    {b.hatHex && <button type="button" onClick={() => patch({ hatHex: "" })} className="text-[11px] underline" aria-label="Remover cor do chapéu">remover</button>}
                  </span>
                </label>
              )}
            </div>
            <div>
              <p className="text-xs text-[var(--dim)] mb-1.5">Efeito do bonequinho (peão):</p>
              <div className="flex flex-wrap gap-1.5">
                {PAWN_FX_OPTIONS.map((o) => {
                  const active = pawnFx === o.id;
                  const has = o.id === "none" || (o.id === "allpowers" ? collUnlocked("allpowers") : o.id === "everypower" ? collUnlocked("everypower") : ownedSet.has(o.id === "gold" ? "goldpawn" : o.id));
                  return (
                    <button
                      key={o.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setPawnFx(o.id)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs border font-semibold ${active ? "bg-[var(--accent)] text-[var(--accent-ink)] border-transparent" : "bg-black/30 border-[var(--border)] text-[var(--dim)]"}`}
                    >
                      <span className={`inline-block ${o.id === "allpowers" ? "pw-anim-rocket" : o.id === "everypower" || o.id === "pink" ? "pw-anim-heart" : o.id === "gold" ? "pw-anim-twinkle" : o.id === "purple" ? "pw-anim-pulse" : o.id === "blueman" ? "pw-anim-bob" : ""}`}>{o.emoji}</span> {o.label} {o.id !== "none" ? (has ? "✓" : "🔒") : ""}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-[var(--muted)] mt-1.5">Purple deixa o peão roxo; AllPowers põe o foguete 🚀 e o anel dourado no bonequinho da lista da direita — igual ao xat.</p>
            </div>
            <div>
              <p className="text-xs text-[var(--dim)] mb-1.5">🖼️ Sua foto — aparece no lugar do emoji do peão. Foto ou GIF animado: grátis para todo mundo! 🎞️</p>
              <div className="flex items-center gap-2 flex-wrap">
                <label className="px-3 py-2 rounded-xl bg-white/5 border border-[var(--border)] text-xs font-semibold cursor-pointer hover:bg-white/10">
                  📷 Enviar foto ou GIF
                  <input type="file" accept="image/*" className="hidden" aria-label="Enviar foto ou GIF de avatar" onChange={(e) => onAvatarFile(e.target.files?.[0])} />
                </label>
                <input {...FIELDS.updateNickStyle.avatarUrl} value={avatar.startsWith("data:") || avatar.startsWith("default:") ? "" : avatar} onChange={(e) => { setAvatar(e.target.value); setAvatarError(""); }} type="url" placeholder="…ou cole o link da imagem/GIF" aria-label="Link da foto ou GIF de avatar" className={`${inputCls} flex-1 min-w-[180px]`} />
                {avatar && (
                  <button type="button" onClick={() => setAvatar("")} className="px-2 py-1 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs" aria-label="Remover foto de avatar">Remover</button>
                )}
              </div>
              {avatar.startsWith("default:") && <p className="text-[11px] text-[#BFE97A] mt-1.5">Avatar padrão escolhido: {defaultAvatarLabel(avatar) ?? "padrão"} — dá para trocar em Minha Conta.</p>}
              {avatarError && <p className="text-[11px] text-rose-300 mt-1.5">{avatarError}</p>}
            </div>
          </div>
        </div>

        {/* Code + requirements + save */}
        <div className="space-y-2.5">
          <CodeBox code={code || "(sem código)"} notify={notify} />
          <div className="flex flex-wrap items-center gap-1.5" aria-label="Powers necessários para esta combinação">
            <span className="text-[11px] text-[var(--muted)] mr-1">Precisa de:</span>
            {[...reqs].map((r) => (
              <span key={r} className={`text-[10px] px-2 py-0.5 rounded-full border font-semibold ${ownedSet.has(r) ? "bg-[var(--accent)]/15 text-[#BFE97A] border-[var(--accent)]/30" : "bg-white/5 text-[var(--dim)] border-[var(--border)]"}`}>
                {powerName(r)} {ownedSet.has(r) ? "✓" : "✗ falta"}
              </span>
            ))}
            {collReqs.map((c) => (
              <span key={c} className={`text-[10px] px-2 py-0.5 rounded-full border font-semibold ${collUnlocked(c) ? "bg-[var(--accent)]/15 text-[#BFE97A] border-[var(--accent)]/30" : "bg-white/5 text-[var(--dim)] border-[var(--border)]"}`}>
                {c === "allpowers" ? "AllPowers" : "EveryPower"} {collUnlocked(c) ? "✓" : "✗ incompleto"}
              </span>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!canSave || saving}
              onClick={() => onSave({ nickCode: code, statusText: composedStatus, pawnFx: pawnFx as "none" | "purple" | "pink" | "blueman" | "gold" | "allpowers" | "everypower", avatarUrl: avatar.trim() })}
              className={`${btnPrimary} disabled:opacity-50 disabled:cursor-not-allowed`}
              aria-label="Salvar nick, peão e foto no perfil"
            >
              {saving ? "Salvando…" : "💾 Salvar meu nick"}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => { setB({ ...NICK_DEFAULTS, mode: "solid", gradHexes: [...NICK_DEFAULTS.gradHexes], jewelHexes: [...NICK_DEFAULTS.jewelHexes] }); setStatus(""); setStatusGlowOn(false); setStatusColorOn(false); setStatusFx(""); setPawnFx("none"); setAvatar(""); }}
              className={btnGhost}
              aria-label="Limpar a combinação do nick"
            >
              Limpar tudo
            </button>
            {!canSave && <span className="text-xs text-rose-300">Faltam: {missing.join(", ")} — compre na loja abaixo e volte aqui.</span>}
            {canSave && <span className="text-xs text-[var(--dim)]">Ao salvar, o estilo vale na hora no chat, na lista de membros e no PV.</span>}
          </div>
        </div>
      </div>
    </section>
  );
}

function PowersStore({
  powers,
  sources,
  collections,
  ownedMagics,
  equippedMagic,
  coins,
  powersFree,
  onBuy,
  onEquip,
  onBuyAll,
  buyAllPending,
  onCreateSupreme,
  notify,
  nickStudio,
  bannerShop,
  shopTab,
  onShopTab,
}: {
  powers: PowerItem[];
  sources: PowerSource[];
  collections: CollectionProgress[];
  ownedMagics: string[];
  equippedMagic: string | null;
  coins: number;
  // Conta entre as 100 primeiras: todos os powers liberados de graça.
  powersFree: boolean;
  onBuy: (id: string) => void;
  onEquip: (id: string) => void;
  onBuyAll: () => void;
  buyAllPending: boolean;
  onCreateSupreme: () => void;
  notify: (m: string) => void;
  // Aba da loja (1.0.9): Powers ou Banners Animados. Controlada pelo
  // App (1.0.13) para o cartão de perfil abrir direto nos Banners.
  shopTab: "powers" | "banners";
  onShopTab: (tab: "powers" | "banners") => void;
  nickStudio: {
    displayName: string;
    pawn: string;
    savedNickCode: string | null;
    savedStatus: string | null;
    savedPawnFx: string | null;
    savedAvatar: string | null;
    userId: string;
    onSave: (args: { nickCode: string; statusText: string; pawnFx: "none" | "purple" | "pink" | "blueman" | "gold" | "allpowers" | "everypower"; avatarUrl: string }) => void;
    saving: boolean;
  };
  /** Loja de Banners Animados (1.0.9): posse/equipado e as mutations. */
  bannerShop: {
    ownedBanners: string[];
    equippedBannerId: string | null;
    // Banners grátis para todos (1.0.14): todos os 85 liberados de graça.
    bannersFree: boolean;
    onBuyBanner: (id: string) => void;
    onEquipBanner: (id: string) => void;
    buyBannerPending: boolean;
    equipBannerPending: boolean;
  };
}) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("Todas");
  const [onlyOwned, setOnlyOwned] = useState(false);
  // Painéis pesados começam recolhidos (Task 3): um toggle abre cada um.
  // O estado é lembrado; o conteúdo fica montado (hidden) para não perder
  // o rascunho ao recolher.
  const [nickOpen, setNickOpen] = useState(() => {
    try { return localStorage.getItem("finfo_nick_open") === "1"; } catch { return false; }
  });
  const [labOpen, setLabOpen] = useState(() => {
    try { return localStorage.getItem("finfo_lab_open") === "1"; } catch { return false; }
  });
  useEffect(() => { try { localStorage.setItem("finfo_nick_open", nickOpen ? "1" : "0"); } catch { /* ignore */ } }, [nickOpen]);
  useEffect(() => { try { localStorage.setItem("finfo_lab_open", labOpen ? "1" : "0"); } catch { /* ignore */ } }, [labOpen]);

  // Hat builder
  const [hatBase, setHatBase] = useState("r");
  const [hatColor, setHatColor] = useState("");
  const [hatPawn, setHatPawn] = useState("");
  const [everyPrefix, setEveryPrefix] = useState("");
  const hatCode = hatPawn
    ? everyPrefix
      ? `(hat#${everyPrefix}h#${hatPawn})`
      : `(hat#${hatBase}#${hatPawn})`
    : everyPrefix
      ? `(hat#${everyPrefix}${hatBase})`
      : `(hat#${hatBase}${hatColor ? `#${hatColor.replace(/^#/, "")}` : ""})`;

  // Name builder
  const [glowColor, setGlowColor] = useState("0");
  const [nameColor, setNameColor] = useState("R");
  const [gradColors, setGradColors] = useState("");
  const [gradRotate, setGradRotate] = useState(false);
  const [wave, setWave] = useState("");
  const [waveSpeed, setWaveSpeed] = useState("");
  const gradList = gradColors.split(/[\s,]+/).map((c) => c.trim()).filter(Boolean).slice(0, 15);
  const nameCode = gradList.length > 0
    ? `(glow#${glowColor || "0"}#grad${gradList.map((c) => `#${c}`).join("")}${gradRotate ? "#r90" : ""}${wave}${waveSpeed})`
    : `(glow#${glowColor || "0"}#${nameColor || "R"})`;
  const gradCss = gradList.length > 0
    ? { backgroundImage: `linear-gradient(90deg, ${gradList.map((c) => (c.length <= 2 ? ({ r: "#ef4444", g: "#22c55e", b: "#3b82f6" } as Record<string, string>)[c.toLowerCase()] ?? "#f59e0b" : c.startsWith("#") ? c : `#${c}`)).join(", ")})`, WebkitBackgroundClip: "text" as const, backgroundClip: "text" as const, color: "transparent" }
    : undefined;

  // Smiley builder — camadas do xat: base (rosto) → modificadores → fundo
  // (atrás) → chapéu (na cabeça) → cor do chapéu.
  const [smileyBase, setSmileyBase] = useState("smile");
  const [mods, setMods] = useState<string[]>([]);
  const [smileyBack, setSmileyBack] = useState("");
  const [smileyHat, setSmileyHat] = useState("");
  const [smileyHatColor, setSmileyHatColor] = useState("");
  const [allPowersFx, setAllPowersFx] = useState(false);
  const [allPowersRing, setAllPowersRing] = useState(false);
  const smileyCode = `(${smileyBase}${mods.map((m) => `#${m}`).join("")}${smileyBack ? `#${smileyBack}` : ""}${smileyHat ? `#${smileyHat}` : ""}${smileyHat && smileyHatColor.trim() ? `#${smileyHatColor.trim().replace(/^#/, "")}` : ""}${allPowersFx ? "#allpowers" : ""}${allPowersFx && allPowersRing ? "#w1" : ""})`;

  // Blast calculator
  const [blastQty, setBlastQty] = useState(1);
  const blastLevel = blastQty >= 8 ? 4 : blastQty >= 4 ? 3 : blastQty >= 2 ? 2 : 1;

  const categories = ["Todas", ...Array.from(new Set(powers.map((pw) => pw.category)))];
  const filtered = powers.filter((pw) => {
    if (category !== "Todas" && pw.category !== category) return false;
    if (onlyOwned && !ownedMagics.includes(pw.id)) return false;
    if (search && !`${pw.name} ${pw.id} ${pw.desc}`.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });
  const nameOf = (id: string) => powers.find((pw) => pw.id === id)?.name ?? id;
  const ownedSet = new Set(ownedMagics);

  // Buy-all: every catalog power not owned yet, at the combined price.
  const [confirmBuyAll, setConfirmBuyAll] = useState(false);
  const missingPowers = powers.filter((pw) => !ownedSet.has(pw.id));
  const buyAllTotal = missingPowers.reduce((sum, pw) => sum + pw.price, 0);
  const buyAllMissingCoins = buyAllTotal - coins;

  return (
    <main className="flex-1 overflow-y-auto custom-scroll p-4 min-h-0">
      <div className="max-w-6xl mx-auto space-y-4">
        {/* Abas da loja (1.0.9): Powers e Banners Animados. */}
        <div className="flex gap-1.5" role="tablist" aria-label="Seções da loja">
          <button
            type="button"
            role="tab"
            aria-selected={shopTab === "powers"}
            onClick={() => onShopTab("powers")}
            className={`px-4 py-2 rounded-xl text-sm font-semibold transition ${shopTab === "powers" ? "bg-[var(--border)] text-white" : "text-[var(--dim)] hover:text-white"}`}
          >
            ⚡ Powers
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={shopTab === "banners"}
            onClick={() => onShopTab("banners")}
            className={`px-4 py-2 rounded-xl text-sm font-semibold transition ${shopTab === "banners" ? "bg-[var(--border)] text-white" : "text-[var(--dim)] hover:text-white"}`}
          >
            🖼️ Banners Animados
            {bannerShop.ownedBanners.length > 0 && <span className="ml-1.5 text-[11px] opacity-70">({bannerShop.ownedBanners.length})</span>}
          </button>
        </div>
        {shopTab === "banners" ? (
          <BannerShop
            ownedBanners={bannerShop.ownedBanners}
            equippedBannerId={bannerShop.equippedBannerId}
            coins={coins}
            coinsPaused={COINS_PAUSED}
            bannersFree={bannerShop.bannersFree}
            buyPending={bannerShop.buyBannerPending}
            equipPending={bannerShop.equipBannerPending}
            displayName={nickStudio.displayName}
            avatarUrl={nickStudio.savedAvatar}
            onBuy={bannerShop.onBuyBanner}
            onEquip={bannerShop.onEquipBanner}
          />
        ) : (
          <>
        <section className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl overflow-hidden" aria-label="Estúdio de Nick estilo xat">
          <button
            type="button"
            onClick={() => setNickOpen((v) => !v)}
            aria-expanded={nickOpen}
            className="w-full flex items-center justify-between gap-3 px-5 py-4 text-left hover:bg-white/[0.03]"
          >
            <span className="flex items-center gap-2 min-w-0">
              <span className="text-base">🎨</span>
              <span className="font-bold truncate">Estúdio de Nick <span className="text-sm font-semibold text-[#BFE97A]">estilo xat</span></span>
              {nickStudio.savedNickCode ? (
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--accent)]/15 text-[#BFE97A] border border-[var(--accent)]/30 font-bold shrink-0">✓ ativo</span>
              ) : (
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-white/5 text-[var(--dim)] border border-[var(--border)] font-bold shrink-0">sem nick salvo</span>
              )}
            </span>
            <span className="text-[var(--dim)] text-xs shrink-0">{nickOpen ? "▾ Recolher" : "▸ Abrir"}</span>
          </button>
          <div className={nickOpen ? "" : "hidden"}>
        <NickStudio
          displayName={nickStudio.displayName}
          pawn={nickStudio.pawn}
          powers={powers}
          collections={collections}
          ownedMagics={ownedMagics}
          savedNickCode={nickStudio.savedNickCode}
          savedStatus={nickStudio.savedStatus}
          savedPawnFx={nickStudio.savedPawnFx}
          savedAvatar={nickStudio.savedAvatar}
          userId={nickStudio.userId}
          onSave={nickStudio.onSave}
          saving={nickStudio.saving}
          notify={notify}
        />
          </div>
        </section>
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold">Loja de Powers FinFo</h2>
            {powersFree ? (
              <p className="text-sm mt-1 max-w-2xl">
                <strong className="text-[#BFE97A]">🎉 Liberado — primeiros 100:</strong>{" "}
                <span className="text-[var(--dim)]">sua conta está entre as 100 primeiras do FinFo — todos os {powers.length} powers são seus, de graça. Use os códigos direto no chat.</span>
              </p>
            ) : (
              <p className="text-sm text-[var(--dim)] mt-1 max-w-2xl">
                Todos os powers do xat validados na wiki oficial — {powers.length} powers no catálogo, nas mesmas categorias e com as mesmas
                regras de combinação (Hat, Nameglow/Namecolor/Namegrad/Namewave, smilies, Blast e coleções Super).{" "}
                {COINS_PAUSED ? (
                  <><strong className="text-amber-300">Coins em breve:</strong> as compras com Coins ainda não foram liberadas — as Coins serão pagas futuramente.</>
                ) : (
                  <>Compre com <strong className="text-zinc-100">Coins</strong>; powers são permanentes.</>
                )}
                {" "}Depois de comprar, use os códigos direto no chat: abra o botão <strong className="text-zinc-100">😀</strong> na barra de mensagem para inserir smilies, modificadores # e códigos Hat nas suas mensagens.
              </p>
            )}
          </div>
          <div className="flex flex-col items-end gap-2 shrink-0">
            <span className="bg-[var(--surface-3)] border border-[var(--border)] px-3 py-1.5 rounded-full text-[13px] font-bold whitespace-nowrap">
              🪙 {coins.toLocaleString("pt-BR")} Coins{powersFree ? " · Todos liberados p/ os 100 primeiros" : ""}
            </span>
            <button type="button" onClick={onCreateSupreme} className={btnPrimary}>
              👑 Criar Grupo Supremo (Todos os Powers Ativos)
            </button>
          </div>
        </div>

        {/* ===== Buy all powers ===== */}
        <section className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5" aria-label="Comprar todos os powers de uma vez">
          {powers.length === 0 ? (
            <p className="text-sm text-[var(--dim)]">Carregando o catálogo para calcular o pacote completo…</p>
          ) : missingPowers.length === 0 ? (
            <div className="flex flex-wrap items-center gap-3">
              <span className="power-icon-anim text-2xl">🎉</span>
              <div>
                <h3 className="font-bold text-base">Você já possui todos os powers!</h3>
                <p className="text-sm text-[var(--dim)]">
                  {powersFree
                    ? `Liberado — primeiros 100: os ${powers.length} powers da loja são seus, de graça — inclusive AllPowers e EveryPower completos. Use os códigos direto no chat.`
                    : `Os ${powers.length} powers da loja são seus — inclusive AllPowers e EveryPower completos. Use os códigos direto no chat.`}
                </p>
              </div>
            </div>
          ) : confirmBuyAll ? (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="font-bold text-base">Confirmar a compra de todos os powers?</h3>
                <p className="text-sm text-[var(--dim)] mt-1">
                  São <strong className="text-zinc-100">{missingPowers.length} powers</strong> por{" "}
                  <strong className="text-amber-300">{buyAllTotal.toLocaleString("pt-BR")} Coins</strong>. Seu saldo depois da compra:{" "}
                  <strong className="text-zinc-100">{(coins - buyAllTotal).toLocaleString("pt-BR")} Coins</strong>.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={buyAllPending}
                  onClick={() => {
                    setConfirmBuyAll(false);
                    onBuyAll();
                  }}
                  className={btnPrimary}
                >
                  {buyAllPending ? "Comprando…" : `✓ Confirmar compra (${buyAllTotal.toLocaleString("pt-BR")} Coins)`}
                </button>
                <button type="button" onClick={() => setConfirmBuyAll(false)} className={btnGhost}>
                  Cancelar
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="font-bold text-base">🛒 Comprar todos os powers de uma vez</h3>
                <p className="text-sm text-[var(--dim)] mt-1">
                  Faltam <strong className="text-zinc-100">{missingPowers.length} de {powers.length} powers</strong> · Total do pacote:{" "}
                  <strong className="text-amber-300">{buyAllTotal.toLocaleString("pt-BR")} Coins</strong> · Seu saldo:{" "}
                  <strong className="text-zinc-100">{coins.toLocaleString("pt-BR")} Coins</strong>
                  {buyAllMissingCoins > 0 && !COINS_PAUSED && (
                    <>
                      {" "}· <span className="text-rose-300">Faltam {buyAllMissingCoins.toLocaleString("pt-BR")} Coins para o pacote.</span>
                    </>
                  )}
                  {COINS_PAUSED && (
                    <>
                      {" "}· <span className="text-amber-300">Coins em breve — a compra com Coins ainda não foi liberada.</span>
                    </>
                  )}
                </p>
              </div>
              <button
                type="button"
                disabled={COINS_PAUSED || buyAllMissingCoins > 0}
                onClick={() => setConfirmBuyAll(true)}
                className={`${btnPrimary} shrink-0 disabled:opacity-50 disabled:cursor-not-allowed`}
                aria-label={COINS_PAUSED ? "Comprar todos os powers — Coins em breve" : `Comprar todos os ${missingPowers.length} powers restantes por ${buyAllTotal} Coins`}
                title={COINS_PAUSED ? COINS_PAUSED_LABEL : undefined}
              >
                {COINS_PAUSED ? "🛒 Comprar todos — Em breve" : `🛒 Comprar todos (${buyAllTotal.toLocaleString("pt-BR")} Coins)`}
              </button>
            </div>
          )}
        </section>

        {/* ===== Collections progress ===== */}
        <section className="grid grid-cols-2 gap-4" aria-label="Coleções e conjuntos de powers">
          {collections.map((c, idx) => {
            const missing = c.requiredIds.filter((id) => !ownedSet.has(id));
            return (
              <div key={c.id} className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-bold text-sm"><span className="power-icon-anim" style={{ animationDelay: `${idx * 0.3}s` }}>{c.icon}</span> {c.name}</h3>
                  <span className={`text-[11px] px-2 py-0.5 rounded-full border font-semibold ${c.unlocked ? "bg-[var(--accent)]/15 text-[#BFE97A] border-[var(--accent)]/30" : "bg-white/5 text-[var(--dim)] border-[var(--border)]"}`}>
                    {c.unlocked ? "✓ DESBLOQUEADA" : `${c.ownedCount}/${c.total} powers`}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-black/40 overflow-hidden" role="progressbar" aria-valuenow={c.ownedCount} aria-valuemax={c.total} aria-label={`Progresso da coleção ${c.name}`}>
                  <div className="h-full bg-[var(--accent)]" style={{ width: `${c.total ? Math.round((c.ownedCount / c.total) * 100) : 0}%` }} />
                </div>
                <p className="text-xs text-[var(--dim)] leading-relaxed">{c.desc}</p>
                {!c.unlocked && missing.length > 0 && (
                  <p className="text-[11px] text-[var(--muted)]">
                    Faltam: {missing.slice(0, 8).map(nameOf).join(", ")}{missing.length > 8 ? ` e mais ${missing.length - 8}` : ""}
                  </p>
                )}
                <div className="flex flex-wrap gap-1.5">
                  {c.examples.map((ex) => (
                    <code key={ex} className="mono text-[11px] px-2 py-0.5 rounded bg-black/40 border border-[var(--border)]">{ex}</code>
                  ))}
                </div>
              </div>
            );
          })}
        </section>

        {/* ===== Combination lab — começa recolhido (Task 3) ===== */}
        <section className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden" aria-label="Laboratório de combinações de powers">
          <button
            type="button"
            onClick={() => setLabOpen((v) => !v)}
            aria-expanded={labOpen}
            className="w-full flex items-center justify-between gap-3 px-5 py-4 text-left hover:bg-white/[0.03]"
          >
            <span className="min-w-0">
              <span className="font-bold text-base block">🧪 Laboratório de Combinações</span>
              <span className="text-xs text-[var(--dim)] block mt-0.5">Monte os códigos como no xat e copie para o nome ou as mensagens.</span>
            </span>
            <span className="text-[var(--dim)] text-xs shrink-0">{labOpen ? "▾ Recolher" : "▸ Abrir"}</span>
          </button>
          <div className={`px-5 pb-5 space-y-5 ${labOpen ? "" : "hidden"}`}>

          <div className="grid grid-cols-2 gap-4">
            {/* Hat builder */}
            <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-xl p-4 space-y-3">
              <h4 className="font-bold text-sm">🎩 Hat / Hats / Superfx / EveryPower</h4>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs text-[var(--dim)] space-y-1">
                  <span>Chapéu base (Hat)</span>
                  <select aria-label="Chapéu base" value={hatBase} onChange={(e) => setHatBase(e.target.value)} className={inputCls}>
                    {HAT_BASE.map((h) => <option key={h} value={h}>{h}</option>)}
                    {["S", "C", "P", "W", "H", "O", "G", "F", "J"].map((h) => <option key={h} value={h}>{h} (Hats)</option>)}
                  </select>
                </label>
                <label className="text-xs text-[var(--dim)] space-y-1">
                  <span>Cor do chapéu (hex, opcional)</span>
                  <input aria-label="Cor do chapéu" value={hatColor} onChange={(e) => setHatColor(e.target.value)} type="text" placeholder="ff0000" className={inputCls} />
                </label>
                <label className="text-xs text-[var(--dim)] space-y-1">
                  <span>Peão Superfx (opcional)</span>
                  <select aria-label="Peão Superfx" value={hatPawn} onChange={(e) => setHatPawn(e.target.value)} className={inputCls}>
                    <option value="">Nenhum</option>
                    {SUPERFX_PAWNS.map((pw) => <option key={pw} value={pw}>{pw}</option>)}
                  </select>
                </label>
                <label className="text-xs text-[var(--dim)] space-y-1">
                  <span>Peão EveryPower (opcional)</span>
                  <select aria-label="Cor do peão EveryPower" value={everyPrefix} onChange={(e) => setEveryPrefix(e.target.value)} className={inputCls}>
                    <option value="">Nenhum</option>
                    {EVERY_COLORS.map((c) => <option key={c.prefix} value={c.prefix}>{c.label} (hat#{c.prefix}h)</option>)}
                  </select>
                </label>
              </div>
              <CodeBox code={hatCode} notify={notify} />
              <p className="text-[11px] text-[var(--muted)]">
                Você tem: Hat {ownedSet.has("hat") ? "✓" : "✗"} · Hats {ownedSet.has("hats") ? "✓" : "✗"} · Superfx {collections.find((c) => c.id === "superfx")?.unlocked ? "✓ desbloqueada" : "parcial"} · EveryPower {collections.find((c) => c.id === "everypower")?.unlocked ? "✓" : "parcial"}. Trocar o “h” pelo chapéu combina peão + chapéu, como em (hat#x#slimefx) e (hat#Ekr).
              </p>
            </div>

            {/* Name builder */}
            <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-xl p-4 space-y-3">
              <h4 className="font-bold text-sm">✨ Nameglow / Namecolor / Namegrad / Namewave</h4>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs text-[var(--dim)] space-y-1">
                  <span>Brilho (glow) — 0 = sem brilho</span>
                  <input aria-label="Cor do brilho do nome" value={glowColor} onChange={(e) => setGlowColor(e.target.value)} type="text" placeholder="0, R, FFFFFF…" className={inputCls} />
                </label>
                <label className="text-xs text-[var(--dim)] space-y-1">
                  <span>Cor do nome (Namecolor)</span>
                  <input aria-label="Cor do nome" value={nameColor} onChange={(e) => setNameColor(e.target.value)} type="text" placeholder="R, 800080…" className={inputCls} />
                </label>
                <label className="text-xs text-[var(--dim)] space-y-1 col-span-2">
                  <span>Gradiente (Namegrad) — até 15 cores separadas por espaço, vazio = sem gradiente</span>
                  <input aria-label="Cores do gradiente do nome" value={gradColors} onChange={(e) => setGradColors(e.target.value)} type="text" placeholder="r g b" className={inputCls} />
                </label>
                <label className="flex items-center gap-2 text-xs text-[var(--dim)]">
                  <input type="checkbox" checked={gradRotate} onChange={(e) => setGradRotate(e.target.checked)} aria-label="Girar gradiente 90 graus" />
                  Girar 90° (#r90)
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <select aria-label="Movimento Namewave" value={wave} onChange={(e) => setWave(e.target.value)} className={inputCls}>
                    <option value="">Sem onda</option>
                    <option value="#o1">Onda #o1</option>
                    <option value="#o2">Onda #o2</option>
                    <option value="#o3">Onda #o3</option>
                    <option value="#o0">Sólido #o0</option>
                  </select>
                  <select aria-label="Velocidade Namewave" value={waveSpeed} onChange={(e) => setWaveSpeed(e.target.value)} className={inputCls}>
                    <option value="">Velocidade padrão</option>
                    <option value="#f1">#f1</option>
                    <option value="#f3">#f3</option>
                    <option value="#f4">#f4</option>
                  </select>
                </div>
              </div>
              <div className="text-sm">
                <span className="text-[var(--dim)] text-xs mr-2">Prévia:</span>
                <span className="font-bold" style={gradCss ?? { color: "#fafafa", textShadow: "0 0 8px rgba(245,158,11,.6)" }}>Seu Nome</span>
              </div>
              <CodeBox code={nameCode} notify={notify} />
              <p className="text-[11px] text-[var(--muted)]">
                Você tem: Nameglow {ownedSet.has("nameglow") ? "✓" : "✗"} · Namecolor {ownedSet.has("namecolor") ? "✓" : "✗"} · Namegrad {ownedSet.has("namegrad") ? "✓" : "✗"} · Namewave {ownedSet.has("namewave") ? "✓" : "✗"} · cores Red/Green/Blue/Light {["red", "green", "blue", "light"].filter((id) => ownedSet.has(id)).length}/4.
              </p>
            </div>

            {/* Smiley builder */}
            <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-xl p-4 space-y-3">
              <h4 className="font-bold text-sm">😄 Smilies e modificadores #</h4>
              <label className="text-xs text-[var(--dim)] space-y-1 block">
                <span>Smilie base (o rosto)</span>
                <select aria-label="Smilie base" value={smileyBase} onChange={(e) => setSmileyBase(e.target.value)} className={inputCls}>
                  {["smile", "d", "six", "yum", "angel", "wink", "cool", "flower", "anime"].map((sm) => <option key={sm} value={sm}>({sm})</option>)}
                </select>
              </label>
              <div className="grid grid-cols-3 gap-2">
                <label className="text-xs text-[var(--dim)] space-y-1 block">
                  <span>Fundo (atrás do rosto)</span>
                  <select aria-label="Fundo do smilie" value={smileyBack} onChange={(e) => setSmileyBack(e.target.value)} className={inputCls}>
                    <option value="">Nenhum</option>
                    <option value="flower">flower 🌸</option>
                    <option value="flame">flame 🔥</option>
                    <option value="heartburst">heartburst 💖</option>
                    <option value="glitterfx">glitterfx 🌟</option>
                    <option value="pulsefxback">pulsefxback 💓</option>
                  </select>
                </label>
                <label className="text-xs text-[var(--dim)] space-y-1 block">
                  <span>Chapéu (na cabeça)</span>
                  <select aria-label="Chapéu do smilie" value={smileyHat} onChange={(e) => setSmileyHat(e.target.value)} className={inputCls}>
                    <option value="">Nenhum</option>
                    <option value="hat">hat 🎩 (power Hat)</option>
                    <option value="dhat">dhat 🧢</option>
                    <option value="magichat">magichat 🎩✨</option>
                    <option value="halo">halo (anel)</option>
                    <option value="crown">crown 👑</option>
                    <option value="bunnyears">bunnyears 🐰</option>
                  </select>
                </label>
                <label className="text-xs text-[var(--dim)] space-y-1 block">
                  <span>Cor do chapéu (hex)</span>
                  <input aria-label="Cor do chapéu do smilie" value={smileyHatColor} onChange={(e) => setSmileyHatColor(e.target.value)} type="text" placeholder="ff0000" className={inputCls} />
                </label>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {SMILEY_MODS.map((m) => {
                  const active = mods.includes(m.code);
                  return (
                    <button
                      key={m.code}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setMods((cur) => (active ? cur.filter((x) => x !== m.code) : [...cur, m.code]))}
                      className={`px-2 py-1 rounded-lg text-[11px] border ${active ? "bg-[var(--accent)] text-[var(--accent-ink)] font-bold border-transparent" : "bg-black/30 border-[var(--border)] text-[var(--dim)]"}`}
                    >
                      {m.label} {ownedSet.has(m.needs) ? "✓" : ""}
                    </button>
                  );
                })}
                <button
                  type="button"
                  aria-pressed={allPowersFx}
                  onClick={() => setAllPowersFx((v) => !v)}
                  className={`px-2 py-1 rounded-lg text-[11px] border ${allPowersFx ? "bg-[var(--accent)] text-[var(--accent-ink)] font-bold border-transparent" : "bg-black/30 border-[var(--border)] text-[var(--dim)]"}`}
                >
                  🚀 #allpowers {collections.find((c) => c.id === "allpowers")?.unlocked ? "✓" : ""}
                </button>
                {allPowersFx && (
                  <button
                    type="button"
                    aria-pressed={allPowersRing}
                    onClick={() => setAllPowersRing((v) => !v)}
                    className={`px-2 py-1 rounded-lg text-[11px] border ${allPowersRing ? "bg-[var(--accent)] text-[var(--accent-ink)] font-bold border-transparent" : "bg-black/30 border-[var(--border)] text-[var(--dim)]"}`}
                  >
                    💍 Anel #w1 (troca o foguete)
                  </button>
                )}
              </div>
              <div className="flex items-center gap-3">
                <span className="shrink-0 w-12 flex justify-center" aria-hidden="true">
                  <SmileyPreview code={smileyCode} powers={powers} />
                </span>
                <div className="flex-1"><CodeBox code={smileyCode} notify={notify} /></div>
              </div>
              <p className="text-[11px] text-[var(--muted)]">Cada power tem seu smilie próprio, usável só por quem possui o power. Com pelo menos 1 power ativo você usa o smilie (powers).</p>
              <div className="border-t border-[var(--border)] pt-3 space-y-2">
                <p className="text-[11px] font-semibold text-[var(--dim)]">Exemplos reais de combinações do xat (xatools) — a prévia mostra o efeito completo:</p>
                <div className="space-y-1.5">
                  {SMILEY_COMBOS.map((combo) => (
                    <div key={combo.code} className="flex items-center gap-2">
                      <span className="shrink-0 w-10 flex justify-center">
                        <SmileyPreview code={combo.code} powers={powers} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block mono text-[11px] truncate">{combo.code}</span>
                        <span className="block text-[10px] text-[var(--muted)] leading-tight">{combo.desc}</span>
                      </span>
                      <button
                        type="button"
                        aria-label={`Copiar combinação ${combo.code}`}
                        onClick={() => {
                          void navigator.clipboard?.writeText(combo.code).catch(() => undefined);
                          notify(`Código copiado: ${combo.code}`);
                        }}
                        className={`${btnGhost} text-[11px] shrink-0`}
                      >
                        Copiar
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Blast calculator */}
            <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-xl p-4 space-y-3">
              <h4 className="font-bold text-sm">💥 Blast — níveis de animação</h4>
              <p className="text-xs text-[var(--dim)]">Blastban, Blastkick, Blastde e Blastpro são powers de grupo: quanto mais unidades atribuídas ao grupo, mais animações liberam.</p>
              <label className="text-xs text-[var(--dim)] space-y-1 block">
                <span>Unidades atribuídas ao grupo: {blastQty}</span>
                <input aria-label="Unidades de Blast atribuídas ao grupo" type="range" min={1} max={8} step={1} value={blastQty} onChange={(e) => setBlastQty(Number(e.target.value))} className="w-full" />
              </label>
              <div className="flex gap-1.5" aria-label={`Animação Blast desbloqueada: nível ${blastLevel}`}>
                {[1, 2, 3, 4].map((lv) => (
                  <span key={lv} className={`flex-1 text-center px-2 py-1.5 rounded-lg text-xs border ${lv <= blastLevel ? "pw-anim-pulse bg-rose-500/20 text-rose-300 border-rose-500/30 font-bold" : "bg-black/30 border-[var(--border)] text-[var(--muted)]"}`}>
                    💥 Animação {lv}
                  </span>
                ))}
              </div>
              <p className="text-[11px] text-[var(--muted)]">1 unidade = animação 1 · 2 = animação 2 · 4 = animação 3 · 8 = animação 4 (todas). No chat: <code className="mono">$blastban=3</code> escolhe a animação e <code className="mono">$blast=off</code> desativa os Blasts para você.</p>
            </div>
          </div>
          </div>
        </section>

        {/* ===== Catalog ===== */}
        <section className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 space-y-3" aria-label="Catálogo de powers">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar power pelo nome…"
              aria-label="Buscar power pelo nome"
              className={`${inputCls} flex-1 min-w-[200px]`}
            />
            <select aria-label="Filtrar por categoria" value={category} onChange={(e) => setCategory(e.target.value)} className="bg-[#09090b]/60 border border-[var(--border)] rounded-xl px-3 py-2 text-sm">
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <label className="flex items-center gap-2 text-xs text-[var(--dim)]">
              <input type="checkbox" checked={onlyOwned} onChange={(e) => setOnlyOwned(e.target.checked)} aria-label="Mostrar só os powers que eu tenho" />
              Só os meus ({ownedMagics.length})
            </label>
            <span className="text-xs text-[var(--muted)]">{filtered.length} powers</span>
          </div>
          {powers.length === 0 ? (
            <p className="text-sm text-[var(--dim)] py-6 text-center">Carregando o catálogo de powers…</p>
          ) : filtered.length === 0 ? (
            <p className="text-sm text-[var(--dim)] py-6 text-center">Nenhum power encontrado com esse filtro.</p>
          ) : (
            <div className="grid grid-cols-3 gap-4">
              {filtered.map((m, idx) => {
                const owned = ownedMagics.includes(m.id);
                const equipped = equippedMagic === m.id;
                return (
                  <div key={m.id} className="bg-[var(--surface-2)] border border-[var(--border)] rounded-xl p-4 flex flex-col justify-between gap-3">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className={`text-2xl ${POWER_ANIMS[m.id] ?? "power-icon-anim"}`} style={{ animationDelay: `${(idx % 8) * 0.16}s` }} title="Power animado">{m.icon}</span>
                        <span className="flex items-center gap-1.5">
                          {m.limited && <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/30 font-bold">LIMITADO</span>}
                          <span className="mono text-xs px-2.5 py-1 rounded-lg bg-white/5 border border-[var(--border)] text-amber-300 font-bold">
                            {owned ? "ADQUIRIDO" : `${m.price} 🪙`}
                          </span>
                        </span>
                      </div>
                      <h3 className={`font-bold text-base mt-3 ${m.previewClass}`}>{m.name}</h3>
                      <p className="text-[11px] text-[var(--accent)] font-medium">{m.category}</p>
                      <p className="text-xs text-[var(--dim)] mt-1 leading-relaxed">{m.desc}</p>
                      <p className="text-[11px] text-[var(--muted)] mt-2 leading-relaxed"><strong className="text-zinc-300">Combinação:</strong> {m.combo}</p>
                      {m.requires.length > 0 && (
                        <p className="text-[11px] mt-1.5">
                          <span className="text-[var(--muted)]">Exige: </span>
                          {m.requires.map((r) => (
                            <span key={r} className={`px-1.5 py-0.5 rounded border text-[10px] mr-1 ${ownedSet.has(r) ? "bg-[var(--accent)]/15 text-[#BFE97A] border-[var(--accent)]/30" : "bg-white/5 text-[var(--dim)] border-[var(--border)]"}`}>
                              {nameOf(r)} {ownedSet.has(r) ? "✓" : "✗"}
                            </span>
                          ))}
                        </p>
                      )}
                    </div>
                    {owned ? (
                      <button
                        type="button"
                        onClick={() => onEquip(m.id)}
                        className={`w-full py-2 rounded-xl text-xs font-bold ${equipped ? "bg-[var(--accent)]/15 text-[#BFE97A] border border-[var(--accent)]/30" : btnGhost}`}
                      >
                        {equipped ? "✓ Power Equipado" : "Equipar Power"}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onBuy(m.id)}
                        disabled={COINS_PAUSED}
                        title={COINS_PAUSED ? COINS_PAUSED_LABEL : undefined}
                        className={`${btnPrimary} w-full disabled:opacity-50 disabled:cursor-not-allowed`}
                      >
                        {COINS_PAUSED ? "Em breve — Coins" : `Comprar por ${m.price} Coins`}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {sources.length > 0 && (
            <p className="text-[11px] text-[var(--muted)] leading-relaxed">
              Catálogo validado na wiki oficial do xat:{" "}
              {sources.map((src, i) => (
                <span key={src.url}>
                  {i > 0 ? " · " : ""}
                  <a href={src.url} target="_blank" rel="noreferrer" className="underline hover:text-[var(--text)]">{src.label.replace("Wiki oficial do xat — ", "")}</a>
                </span>
              ))}
              . Preços em Coins são do FinFo; os preços da loja do xat variam com a demanda.
            </p>
          )}
        </section>
          </>
        )}
      </div>
    </main>
  );
}

// ---------------------------------------------------------------------------
// Modal forms
// ---------------------------------------------------------------------------
function CreateGroupForm({
  onCancel,
  onSubmit,
}: {
  onCancel: () => void;
  onSubmit: (args: { name: string; icon: string; tier: "standard" | "supreme" }) => void;
}) {
  const [name, setName] = useState("");
  const [icon, setIcon] = useState("🛡️");
  const [tier, setTier] = useState<"standard" | "supreme">("standard");
  const [error, setError] = useState("");
  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (!name.trim()) {
          setError("Digite um nome para o grupo.");
          return;
        }
        onSubmit({ name, icon, tier });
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
      <div className="space-y-2 pt-1">
        <label className="flex items-start gap-2.5 p-3 rounded-xl border border-[var(--border)] bg-black/30 cursor-pointer">
          <input type="radio" name="groupTier" checked={tier === "standard"} onChange={() => setTier("standard")} className="mt-0.5" />
          <span>
            <span className="block text-xs font-bold">Grupo Privado Padrão (Grátis)</span>
            <span className="block text-[11px] text-[var(--dim)]">Convite exclusivo, salas ilimitadas de texto + voz e controle de Tags.</span>
          </span>
        </label>
        <label className={`flex items-start gap-2.5 p-3 rounded-xl border border-[var(--accent)]/30 bg-[var(--accent)]/[0.06] ${COINS_PAUSED ? "opacity-60 cursor-not-allowed" : "cursor-pointer"}`}>
          <input type="radio" name="groupTier" checked={tier === "supreme"} disabled={COINS_PAUSED} onChange={() => setTier("supreme")} className="mt-0.5" />
          <span>
            <span className="block text-xs font-bold text-amber-300">👑 Grupo Supremo — Todos os Powers Ativos (2.500 Coins)</span>
            <span className="block text-[11px] text-zinc-300">
              {COINS_PAUSED ? "Em breve — as Coins ainda não foram liberadas." : "Libera todos os Powers do catálogo automaticamente dentro do grupo."}
            </span>
          </span>
        </label>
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
          {["FNF-AMIGO-77", "FNF-VIP-00"].map((c) => (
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

function RoomForm({
  group,
  room,
  canDelete,
  onCancel,
  onSave,
  onDelete,
}: {
  group: Group;
  room: Group["rooms"][number] | null;
  canDelete: boolean;
  onCancel: () => void;
  onSave: (args: { name: string; restricted: boolean; allowedTagIds: string[] }) => void;
  onDelete: () => void;
}) {
  const [name, setName] = useState(room?.name ?? "");
  const [restricted, setRestricted] = useState(room?.restricted ?? false);
  const [allowed, setAllowed] = useState<string[]>(room?.allowedTagIds ?? []);
  const [error, setError] = useState("");
  const toggleTag = (tagId: string) =>
    setAllowed((cur) => (cur.includes(tagId) ? cur.filter((t) => t !== tagId) : [...cur, tagId]));
  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (!name.trim()) {
          setError("Informe o nome da sala.");
          return;
        }
        onSave({ name, restricted, allowedTagIds: restricted ? allowed : [] });
      }}
      className="space-y-3"
    >
      <div>
        <label htmlFor="room-name" className="block text-xs text-[var(--dim)] mb-1">Nome da Sala</label>
        <input id="room-name" {...FIELDS.saveRoom.name} value={name} onChange={(e) => setName(e.target.value)} type="text" placeholder="Ex: Sala Estratégica" className={inputCls} />
        {error && <p className="text-xs text-rose-300 mt-1">{error}</p>}
      </div>
      <div className="p-3 rounded-xl border border-[var(--border)] bg-black/30 space-y-2.5">
        <label className="flex items-center justify-between cursor-pointer gap-3">
          <span>
            <span className="block text-xs font-bold">🔒 Acesso Restrito por Tags</span>
            <span className="block text-[11px] text-[var(--dim)]">Apenas membros com as Tags selecionadas entram no texto e voz.</span>
          </span>
          <input type="checkbox" checked={restricted} onChange={(e) => setRestricted(e.target.checked)} className="w-4 h-4 shrink-0" aria-label="Acesso restrito por tags" />
        </label>
        {restricted && (
          <div className="pt-2 border-t border-[var(--border)] space-y-1.5">
            <div className="text-[11px] text-[var(--dim)]">Selecione as Tags autorizadas:</div>
            <div className="flex flex-wrap gap-1.5">
              {group.tags.map((t) => (
                <label key={t.id} className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--surface-2)] border border-[var(--border)] text-xs cursor-pointer">
                  <input type="checkbox" checked={allowed.includes(t.id)} onChange={() => toggleTag(t.id)} />
                  <span>{t.name}</span>
                </label>
              ))}
              {group.tags.length === 0 && <span className="text-[11px] text-[var(--muted)]">Nenhuma Tag criada neste grupo ainda.</span>}
            </div>
          </div>
        )}
      </div>
      <div className="flex items-center justify-between pt-2">
        {room && canDelete ? (
          <button type="button" onClick={onDelete} className="px-3 py-2 rounded-xl bg-rose-500/15 text-rose-300 border border-rose-500/30 text-xs hover:bg-rose-500/25">
            Excluir Sala
          </button>
        ) : (
          <span />
        )}
        <div className="flex items-center gap-2">
          <button type="button" onClick={onCancel} className={btnGhost}>Cancelar</button>
          <button type="submit" className={btnPrimary}>Salvar Sala</button>
        </div>
      </div>
    </form>
  );
}

function TagManager({
  group,
  canEdit,
  isAdmin,
  onCreate,
  onToggle,
  onDeleteTag,
  onSetTagPermission,
}: {
  group: Group;
  // Quem pode criar/apagar/atribuir tags: admin ou permissão concedida.
  canEdit: boolean;
  isAdmin: boolean;
  onCreate: (args: { name: string; color: "emerald" | "sky" | "amber" | "rose" | "purple" }) => void;
  onToggle: (memberId: string, tagId: string) => void;
  onDeleteTag?: (tagId: string) => void;
  onSetTagPermission?: (memberId: string, can: boolean) => void;
}) {
  const [name, setName] = useState("");
  const [color, setColor] = useState<"emerald" | "sky" | "amber" | "rose" | "purple">("emerald");
  const [error, setError] = useState("");
  const [confirmDeleteTagId, setConfirmDeleteTagId] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      {canEdit ? (
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (!name.trim()) {
              setError("Digite o nome da nova Tag.");
              return;
            }
            setError("");
            onCreate({ name, color });
            setName("");
          }}
          className="p-3 rounded-xl bg-black/30 border border-[var(--border)] flex flex-wrap items-center gap-2"
        >
          <div className="flex-1 min-w-[200px]">
            <input
              {...FIELDS.createTag.name}
              value={name}
              onChange={(e) => setName(e.target.value)}
              type="text"
              placeholder="Nome da nova Tag (ex: Moderador)"
              aria-label="Nome da nova tag"
              className="w-full bg-[var(--surface-2)] border border-[var(--border)] rounded-lg px-3 py-1.5 text-xs outline-none"
            />
            {error && <p className="text-xs text-rose-300 mt-1">{error}</p>}
          </div>
          <select
            value={color}
            onChange={(e) => setColor(e.target.value as typeof color)}
            aria-label="Cor da nova tag"
            className="bg-[var(--surface-2)] border border-[var(--border)] rounded-lg px-2.5 py-1.5 text-xs outline-none"
          >
            <option value="emerald">Verde Esmeralda</option>
            <option value="sky">Azul Celeste</option>
            <option value="amber">Dourado</option>
            <option value="rose">Rubi</option>
            <option value="purple">Ametista</option>
          </select>
          <button type="submit" className={`${btnPrimary} text-xs px-3 py-1.5`}>+ Criar Tag</button>
        </form>
      ) : (
        <p className="text-xs text-[var(--dim)] p-3 rounded-xl bg-black/30 border border-[var(--border)]">
          Só o admin ou quem tem permissão pode criar ou editar tags — você pode ver as tags do grupo abaixo.
        </p>
      )}

      <div className="space-y-1.5">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Tags do grupo</p>
        <div className="flex flex-wrap gap-1.5">
          {group.tags.map((t) => (
            <span key={t.id} className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-medium ${TAG_STYLES[t.color] ?? TAG_STYLES.sky}`}>
              {t.name}
              {canEdit && t.name !== "Admin" && (
                confirmDeleteTagId === t.id ? (
                  <span className="inline-flex items-center gap-1 ml-1">
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDeleteTagId(null);
                        onDeleteTag?.(t.id);
                      }}
                      aria-label={`Confirmar apagar a tag ${t.name}`}
                      className="text-rose-300 font-bold hover:text-rose-200"
                    >
                      Apagar?
                    </button>
                    <button type="button" onClick={() => setConfirmDeleteTagId(null)} aria-label="Cancelar apagar tag" className="hover:text-white">
                      ✕
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteTagId(t.id)}
                    aria-label={`Apagar a tag ${t.name}`}
                    title="Apagar tag"
                    className="hover:text-rose-300"
                  >
                    ✕
                  </button>
                )
              )}
            </span>
          ))}
        </div>
        {canEdit && <p className="text-[11px] text-[var(--muted)]">A tag Admin nunca pode ser apagada.</p>}
      </div>

      {isAdmin && onSetTagPermission && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Permissão de editar tags (só o admin)</p>
          <p className="text-[11px] text-[var(--muted)]">Quem tem a permissão pode criar, apagar e atribuir tags — mas nunca mexer na tag Admin.</p>
          <div className="space-y-1.5">
            {group.members
              .filter((m) => !m.id.startsWith("bot-"))
              .map((m) => (
                <label key={m.id} className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-black/30 border border-[var(--border)] cursor-pointer">
                  <span className="flex items-center gap-2 min-w-0">
                    <span>{m.pawn}</span>
                    <span className="text-xs font-bold truncate">{m.name}</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={m.canEditTags}
                    onChange={(e) => onSetTagPermission(m.id, e.target.checked)}
                    aria-label={`Permitir que ${m.name} edite tags`}
                    className="w-4 h-4 shrink-0 accent-[#76B900]"
                  />
                </label>
              ))}
          </div>
        </div>
      )}

      <div className="space-y-2.5">
        {group.members.map((m) => (
          <div key={m.id} className="p-3 rounded-xl bg-black/30 border border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span>{m.pawn}</span>
              <span className="text-xs font-bold">{m.name}</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {group.tags.map((t) => {
                const active = m.tagIds.includes(t.id);
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onToggle(m.id, t.id)}
                    disabled={!canEdit}
                    aria-label={`${active ? "Remover" : "Atribuir"} tag ${t.name} de ${m.name}`}
                    title={canEdit ? undefined : "Só o admin ou quem tem permissão pode editar tags"}
                    className={`px-2.5 py-1 rounded-lg border text-xs font-medium transition ${active ? (TAG_STYLES[t.color] ?? TAG_STYLES.sky) : "bg-[var(--surface-2)] text-[var(--dim)] border-[var(--border)]"} ${canEdit ? "" : "opacity-50 cursor-not-allowed"}`}
                  >
                    {active ? "✓ " : "+ "}
                    {t.name}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Gestão de cargos (1.0.13, item 8): criar, listar, editar, excluir e
// reordenar os cargos do servidor, com permissões do modelo 1.0.9.
// As actions já existiam no servidor (createRole/updateRole/deleteRole/
// reorderRoles/setRolePermissions); aqui só faltava a interface.
// ---------------------------------------------------------------------------
const ROLE_PERMISSION_LABELS: { key: string; label: string }[] = [
  { key: "administrator", label: "Administrador — todas as permissões" },
  { key: "createInvite", label: "Criar convites" },
  { key: "manageRoles", label: "Gerenciar cargos" },
  { key: "manageChannels", label: "Gerenciar salas e categorias" },
  { key: "kick", label: "Expulsar membros" },
  { key: "moveMembers", label: "Mover membros na voz" },
  { key: "manageGroup", label: "Gerenciar o grupo" },
  { key: "editTags", label: "Editar tags (legado)" },
];

type RoleRow = Group["roles"][number];

function RoleManager({
  group,
  canManage,
  onCreate,
  onUpdate,
  onDelete,
  onReorder,
  onSetPermissions,
}: {
  group: Group;
  canManage: boolean;
  onCreate: (args: { name: string; color: string; hoist: boolean; permissions: Record<string, boolean> }) => void;
  onUpdate: (args: { roleId: string; name?: string; color?: string; hoist?: boolean }) => void;
  onDelete: (roleId: string) => void;
  onReorder: (roleIds: string[]) => void;
  onSetPermissions: (roleId: string, permissions: Record<string, boolean>) => void;
}) {
  const [name, setName] = useState("");
  const [color, setColor] = useState("#76B900");
  const [hoist, setHoist] = useState(false);
  const [permissions, setPermissions] = useState<Record<string, boolean>>({});
  const [error, setError] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editColor, setEditColor] = useState("#76B900");
  const [editHoist, setEditHoist] = useState(false);
  const [editPermissions, setEditPermissions] = useState<Record<string, boolean>>({});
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
  const iAmAdmin = myHighestPosition === null || (group.roles ?? []).some((r) => me?.roleIds.includes(r.id) && r.permissions["administrator"] === true);
  const locked = (r: RoleRow) => myHighestPosition !== null && r.position <= myHighestPosition;
  const startEdit = (r: RoleRow) => {
    setEditingId(r.id);
    setEditName(r.name);
    setEditColor(r.color);
    setEditHoist(r.hoist);
    setEditPermissions({ ...r.permissions });
    setConfirmDeleteId(null);
  };
  const move = (idx: number, dir: -1 | 1) => {
    const next = [...sorted];
    const j = idx + dir;
    if (j < 0 || j >= next.length) return;
    // Não move um cargo travado nem atravessa a trava (o servidor
    // rejeita a reordenação que mexer no topo da hierarquia).
    if (locked(next[idx]!) || locked(next[j]!)) return;
    const tmp = next[idx]!;
    next[idx] = next[j]!;
    next[j] = tmp;
    onReorder(next.map((r) => r.id));
  };
  return (
    <div className="space-y-4">
      {canManage ? (
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (!name.trim()) {
              setError("Digite o nome do novo cargo.");
              return;
            }
            if (!/^#[0-9a-fA-F]{6}$/.test(color)) {
              setError("A cor precisa ser hex (#rrggbb).");
              return;
            }
            setError("");
            onCreate({ name: name.trim(), color: color.toLowerCase(), hoist, permissions });
            setName("");
            setColor("#76B900");
            setHoist(false);
            setPermissions({});
          }}
          className="p-3 rounded-xl bg-black/30 border border-[var(--border)] space-y-2"
        >
          <div className="flex flex-wrap items-center gap-2">
            <input
              {...FIELDS.createRole.name}
              value={name}
              onChange={(e) => setName(e.target.value)}
              type="text"
              placeholder="Nome do novo cargo (ex: Moderador)"
              aria-label="Nome do novo cargo"
              className="flex-1 min-w-[180px] bg-[var(--surface-2)] border border-[var(--border)] rounded-lg px-3 py-1.5 text-xs outline-none"
            />
            <label className="flex items-center gap-1.5 text-xs text-[var(--dim)]">
              Cor
              <input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label="Cor do novo cargo" className="w-8 h-8 rounded cursor-pointer bg-transparent" />
              <span className="mono text-[11px]">{color}</span>
            </label>
            <label className="flex items-center gap-1.5 text-xs text-[var(--dim)] cursor-pointer">
              <input type="checkbox" checked={hoist} onChange={(e) => setHoist(e.target.checked)} />
              Exibir separadamente
            </label>
            <button type="submit" className={`${btnPrimary} text-xs px-3 py-1.5`}>+ Criar cargo</button>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {ROLE_PERMISSION_LABELS.map((p) => (
              <label key={p.key} className="flex items-center gap-1.5 text-xs text-[var(--dim)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={permissions[p.key] === true}
                  disabled={p.key === "administrator" && !iAmAdmin}
                  title={p.key === "administrator" && !iAmAdmin ? "Só quem tem Administrador pode criar um cargo com Administrador." : undefined}
                  onChange={(e) => setPermissions((v) => ({ ...v, [p.key]: e.target.checked }))}
                />
                {p.label}
              </label>
            ))}
          </div>
          {error && <p className="text-xs text-rose-300">{error}</p>}
        </form>
      ) : (
        <p className="text-xs text-[var(--dim)] p-3 rounded-xl bg-black/30 border border-[var(--border)]">
          Só o admin ou quem tem a permissão de gerenciar cargos pode criar ou editar cargos — você pode ver os cargos do grupo abaixo.
        </p>
      )}

      <div className="space-y-1.5">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Cargos do grupo (o de cima é o mais alto)</p>
        {sorted.map((r, idx) => {
          const isAdminRole = r.name === "Admin";
          const isLocked = locked(r);
          const editing = editingId === r.id;
          return (
            <div key={r.id} className="p-2.5 rounded-xl bg-black/30 border border-[var(--border)] space-y-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="w-3 h-3 rounded-full shrink-0" style={{ background: r.color }} aria-hidden="true" />
                <span className="text-sm font-bold" style={{ color: r.color }}>{r.name}</span>
                {r.hoist && <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/5 border border-[var(--border)] text-[var(--dim)]">exibido separadamente</span>}
                <span className="text-[11px] text-[var(--dim)]">
                  {memberCount(r.id)} {memberCount(r.id) === 1 ? "membro" : "membros"}
                </span>
                {isLocked && <span className="text-[11px] text-[var(--dim)]">🔒 acima do seu cargo</span>}
                <span className="flex-1" />
                {canManage && (
                  <span className="flex items-center gap-1">
                    <button type="button" onClick={() => move(idx, -1)} disabled={idx === 0 || isLocked || (idx > 0 && locked(sorted[idx - 1]!))} aria-label={`Subir o cargo ${r.name}`} title={isLocked ? "Você só pode gerenciar cargos abaixo do seu cargo mais alto." : "Subir na hierarquia"} className="px-1.5 py-0.5 rounded text-xs hover:bg-white/10 disabled:opacity-30">↑</button>
                    <button type="button" onClick={() => move(idx, 1)} disabled={idx === sorted.length - 1 || isLocked || (idx < sorted.length - 1 && locked(sorted[idx + 1]!))} aria-label={`Descer o cargo ${r.name}`} title={isLocked ? "Você só pode gerenciar cargos abaixo do seu cargo mais alto." : "Descer na hierarquia"} className="px-1.5 py-0.5 rounded text-xs hover:bg-white/10 disabled:opacity-30">↓</button>
                    <button type="button" onClick={() => (editing ? setEditingId(null) : startEdit(r))} disabled={isLocked} title={isLocked ? "Você só pode gerenciar cargos abaixo do seu cargo mais alto." : undefined} className="px-2 py-0.5 rounded text-xs hover:bg-white/10 disabled:opacity-30">
                      {editing ? "Fechar" : "Editar"}
                    </button>
                    {!isAdminRole && !isLocked &&
                      (confirmDeleteId === r.id ? (
                        <span className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteId(null);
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
                        <button type="button" onClick={() => setConfirmDeleteId(r.id)} aria-label={`Apagar o cargo ${r.name}`} title="Apagar cargo" className="px-1.5 py-0.5 rounded text-xs text-rose-300 hover:bg-rose-500/15">
                          🗑️
                        </button>
                      ))}
                  </span>
                )}
              </div>
              {editing && (
                <form
                  onSubmit={(e: FormEvent) => {
                    e.preventDefault();
                    if (!isAdminRole && !editName.trim()) return;
                    if (!/^#[0-9a-fA-F]{6}$/.test(editColor)) return;
                    if (!isAdminRole && editName.trim() !== r.name) onUpdate({ roleId: r.id, name: editName.trim() });
                    if (editColor.toLowerCase() !== r.color.toLowerCase()) onUpdate({ roleId: r.id, color: editColor.toLowerCase() });
                    if (editHoist !== r.hoist) onUpdate({ roleId: r.id, hoist: editHoist });
                    if (!isAdminRole) onSetPermissions(r.id, editPermissions);
                    setEditingId(null);
                  }}
                  className="pt-2 border-t border-[var(--border)] space-y-2"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      type="text"
                      maxLength={30}
                      disabled={isAdminRole}
                      title={isAdminRole ? "O cargo Admin não pode ser renomeado." : undefined}
                      aria-label="Nome do cargo"
                      className="flex-1 min-w-[160px] bg-[var(--surface-2)] border border-[var(--border)] rounded-lg px-3 py-1.5 text-xs outline-none disabled:opacity-50"
                    />
                    <label className="flex items-center gap-1.5 text-xs text-[var(--dim)]">
                      Cor
                      <input type="color" value={editColor} onChange={(e) => setEditColor(e.target.value)} aria-label="Cor do cargo" className="w-8 h-8 rounded cursor-pointer bg-transparent" />
                      <span className="mono text-[11px]">{editColor}</span>
                    </label>
                    <label className="flex items-center gap-1.5 text-xs text-[var(--dim)] cursor-pointer">
                      <input type="checkbox" checked={editHoist} onChange={(e) => setEditHoist(e.target.checked)} />
                      Exibir separadamente
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1">
                    {ROLE_PERMISSION_LABELS.map((p) => (
                      <label key={p.key} className={`flex items-center gap-1.5 text-xs ${isAdminRole ? "text-[var(--muted)]" : "text-[var(--dim)] cursor-pointer"}`}>
                        <input
                          type="checkbox"
                          checked={isAdminRole ? true : editPermissions[p.key] === true}
                          disabled={isAdminRole || (p.key === "administrator" && !iAmAdmin)}
                          title={p.key === "administrator" && !iAmAdmin ? "Só quem tem Administrador pode conceder Administrador." : undefined}
                          onChange={(e) => setEditPermissions((v) => ({ ...v, [p.key]: e.target.checked }))}
                        />
                        {p.label}
                      </label>
                    ))}
                  </div>
                  {isAdminRole && <p className="text-[11px] text-[var(--muted)]">O cargo Admin já tem todas as permissões e não pode ser renomeado nem apagado.</p>}
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setEditingId(null)} className={btnGhost}>Cancelar</button>
                    <button type="submit" className={btnPrimary}>Salvar cargo</button>
                  </div>
                </form>
              )}
            </div>
          );
        })}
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
  return /^(data:image\/|https?:\/\/|blob:)/i.test(icon.trim());
}
export function GroupIcon({ icon, className, imgClassName }: { icon: string; className?: string; imgClassName?: string }) {
  if (isImageIcon(icon)) {
    return <img src={icon} alt="" aria-hidden="true" className={imgClassName ?? "w-8 h-8 rounded-lg object-cover"} />;
  }
  return <span className={className}>{icon}</span>;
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

function GroupInvitesSection({ groupId, token, notify }: { groupId: string; token: string; notify: (msg: string) => void }) {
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
                  onClick={() => {
                    const url = `${window.location.origin}/invite/${inv.code}`;
                    void navigator.clipboard?.writeText(url).catch(() => undefined);
                    notify("Link de convite copiado");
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

// ID estável camuflado (1.0.13, item 5): texto pequeno e apagado, com
// "✓ copiado" discreto ao clicar. O ID existe e pode ser copiado, mas
// não grita na interface — estilo Discord ("Copiar ID"). `prefix` vazio
// mostra só o id (para linhas que já têm o rótulo).
function CopyId({ id, prefix }: { id: string; prefix?: string }) {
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
  pawn,
  bannerUrl,
  avatarUrl,
  nickCode,
  pawnFx,
  isSupreme,
  isFounder,
  powersFree,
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
  pawn: string;
  bannerUrl: string | null;
  avatarUrl: string | null;
  nickCode: string | null;
  pawnFx: string | null;
  isSupreme: boolean;
  isFounder: boolean;
  powersFree: boolean;
  voiceRoomLabel: string | null;
  voiceAvatars: { key: string; src: string | null; pawn: string }[];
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
  if (powersFree) seals.push({ label: "🎉 Primeiros 100", title: "Todos os powers liberados, de graça" });
  if (isSupreme) seals.push({ label: "👑 Supremo", title: "Grupo Supremo" });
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
            <div className="absolute inset-0" style={{ backgroundImage: "linear-gradient(90deg,#2E3D12,#76B900)" }} aria-hidden="true" />
          )}
        </div>
        <div className="px-4 pb-4 space-y-3">
          <div className="flex items-end -mt-8 relative">
            <span className="relative shrink-0">
              <PawnBadge pawn={pawn} nickCode={nickCode} pawnFx={pawnFx} avatarUrl={avatarUrl} userId={userId} big round />
              <span className="absolute bottom-0 right-0 w-4 h-4 rounded-full border-[3px] border-[var(--surface-2)] bg-[var(--accent)]" title="Online" />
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
                        {a.pawn}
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
  ownedMagics,
  catalog,
  statusText,
  nickCode,
  pawnFx,
  avatarUrl,
  friendState,
  addFriendPending,
  onAddFriend,
  onClose,
  onOpenShop,
  onOpenBannerShop,
  onOpenPv,
  onStartCall,
  onEditAvatar,
  coins,
  bannerUrl,
  about,
  voiceRoomLabel,
  onOpenVoice,
}: {
  member: Member;
  group: Group;
  isSelf: boolean;
  ownedMagics: string[];
  catalog: PowerItem[];
  statusText: string | null;
  nickCode: string | null;
  pawnFx: string | null;
  avatarUrl: string | null;
  /** Estado da amizade com esta pessoa ("unknown" = sem conta: bot/legado). */
  friendState: "self" | "friends" | "outgoing" | "incoming" | "none" | "unknown";
  addFriendPending: boolean;
  onAddFriend: () => void;
  onClose: () => void;
  onOpenShop: () => void;
  /** Abre a Loja direto na aba de Banners Animados (1.0.13). */
  onOpenBannerShop: () => void;
  onOpenPv: (m: Member) => void;
  /** Liga para a pessoa (chamada 1:1, startCallFlow do App). */
  onStartCall: () => void;
  /** Só para o próprio perfil: abre Minha Conta no seletor de avatar. */
  onEditAvatar: () => void;
  /** Coins da conta — só o próprio perfil mostra (o servidor ainda não
      manda Coins dos outros membros). */
  coins: number;
  /** Banner e "sobre mim" do próprio perfil (profile.bannerUrl/about). */
  bannerUrl: string | null;
  about: string | null;
  /** Sala de voz onde estou ("Sala / Grupo", 1.0.15, item 5): só o
      próprio cartão recebe — mostra a seção "Em voz". */
  voiceRoomLabel?: string | null;
  /** Abre a view "Voz & Tela" (1.0.15, item 5). */
  onOpenVoice?: () => void;
}) {
  const equipped = catalog.find((p) => p.id === member.magic) ?? null;
  const owned = ownedMagics
    .map((id) => catalog.find((p) => p.id === id))
    .filter((p): p is PowerItem => Boolean(p));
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
  const memberAbout = isSelf ? about : ((member as { about?: string | null }).about ?? null);
  const isTurbo = (member as { turbo?: boolean | null }).turbo === true;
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
            <div className="absolute inset-0" style={{ backgroundImage: "linear-gradient(90deg,#2E3D12,#76B900)" }} aria-hidden="true" />
          )}
          <button type="button" onClick={onClose} aria-label="Fechar perfil" className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/60 text-white text-sm flex items-center justify-center hover:bg-black/80">
            ✕
          </button>
        </div>
        <div className="p-5 pt-0 space-y-4">
        <div className="flex items-end justify-between gap-3 -mt-8 relative">
          <div className="relative shrink-0">
            {isSelf ? (
              <PawnBadge pawn={member.pawn} nickCode={nickCode} pawnFx={pawnFx} avatarUrl={avatarUrl} userId={member.userId} big />
            ) : (
              <PawnBadge pawn={member.pawn} nickCode={(member as { nickCode?: string | null }).nickCode ?? null} pawnFx={(member as { pawnFx?: string | null }).pawnFx ?? null} avatarUrl={member.avatarUrl} userId={member.userId} big />
            )}
            {/* Bolinha de status: verde quando há atividade (jogando);
                o servidor ainda não manda online/offline por membro. */}
            <span
              className={`absolute bottom-0 right-0 w-4 h-4 rounded-full border-[3px] border-[var(--surface-2)] ${member.presence || isSelf ? "bg-[var(--accent)]" : "bg-zinc-500"}`}
              title={member.presence ? `Jogando ${member.presence.name}` : isSelf ? "Online" : "Offline"}
            />
          </div>
          <div className="flex items-center gap-1.5 pb-1 flex-wrap justify-end">
            {isTurbo && (
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[var(--accent)]/15 text-[#BFE97A] border border-[var(--accent)]/30" title="FinFo Turbo">
                ⚡ TURBO
              </span>
            )}
            {group.isSupreme && (
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#76B900] text-[#0F1600] border border-[#76B900]" title="Grupo Supremo">
                👑 SUPREMO
              </span>
            )}
            {isSelf && (
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#76B900] text-[#0F1600] border border-[#76B900]" title="Seus Coins">
                🪙 {coins.toLocaleString("pt-BR")}
              </span>
            )}
          </div>
        </div>
        <div className="min-w-0">
          <div className="text-lg font-bold truncate">
            <MemberName
              user={{
                name: displayName,
                nickCode: isSelf ? nickCode : ((member as { nickCode?: string | null }).nickCode ?? null),
                magic: member.magic,
                highestRoleColor: member.highestRoleColor,
                tagColor: highestNonVipRoleColor(member, group.roles, group.tags),
                isSupreme: group.isSupreme,
                lifetimeActive: true,
                bannerUrl: memberBannerId,
              }}
              frameClassName="w-full"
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
          {isSelf && statusText ? (
            <p className="text-xs text-[var(--dim)] italic truncate mt-0.5">
              <StyledStatus raw={statusText} />
            </p>
          ) : member.presence ? (
            <p className="text-xs text-[#BFE97A]/90 truncate mt-0.5">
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
                Abrir Voz &amp; Tela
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
        {member.powersFree && (
          <p className="px-3 py-2 rounded-xl bg-[var(--accent)]/10 border border-[var(--accent)]/30 text-xs">
            <strong className="text-[#BFE97A]">🎉 Liberado — primeiros 100:</strong>{" "}
            <span className="text-[var(--dim)]">todos os {catalog.length} powers liberados, de graça.</span>
          </p>
        )}

        {member.tagIds.length > 0 && (
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)] mb-1.5">Cargos</p>
            <div className="flex flex-wrap gap-1.5">
              {member.tagIds.map((tid) => {
                const t = group.tags.find((x) => x.id === tid);
                if (!t) return null;
                const hex = roleColorHex(t.color);
                return (
                  <span
                    key={tid}
                    className="inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-full border font-semibold"
                    style={hex ? { color: hex, borderColor: `${hex}55`, backgroundColor: `${hex}1a` } : undefined}
                  >
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: hex ?? "#38bdf8" }} aria-hidden="true" />
                    {t.name}
                  </span>
                );
              })}
            </div>
          </div>
        )}

        {equipped && (
          <div className="p-3 rounded-xl bg-black/30 border border-[var(--border)]">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">Power equipado</p>
            <p className="text-sm mt-1">
              <span className="text-base mr-1.5">{equipped.icon}</span>
              <strong>{equipped.name}</strong>
            </p>
          </div>
        )}

        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dim)]">
            Powers ({owned.length}){group.isSupreme ? " · Grupo Supremo: todos ativos" : ""}
          </p>
          {owned.length === 0 ? (
            <p className="text-xs text-[var(--dim)] mt-2">Nenhum power ainda — visite a Loja de Powers.</p>
          ) : (
            <div className="grid grid-cols-2 gap-1.5 mt-2 max-h-56 overflow-y-auto custom-scroll pr-1">
              {owned.map((p) => (
                <div key={p.id} className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-white/5 border border-[var(--border)] min-w-0">
                  <span className="text-base shrink-0">{p.icon}</span>
                  <span className="text-xs truncate" title={p.name}>
                    {p.name}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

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
              <p className="text-xs text-center text-[#BFE97A] font-semibold py-2 rounded-lg bg-[var(--accent)]/10 border border-[var(--accent)]/30">✓ Vocês já são amigos</p>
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
            <button type="button" onClick={onOpenBannerShop} className={btnGhost} title="Escolher um banner animado para o seu perfil">
              🎞️ Trocar banner
            </button>
          )}
          <button type="button" onClick={onOpenShop} className={isSelf ? btnPrimary : btnGhost}>
            ⚡ Loja de Powers
          </button>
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
  nickCode,
  pawnFx,
  avatarUrl,
  onOpenShop,
  onOpenBannerShop,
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
  nickCode: string | null;
  pawnFx: string | null;
  avatarUrl: string | null;
  onOpenShop: () => void;
  onOpenBannerShop: () => void;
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
  const memberAbout = isSelf ? about : ((member as { about?: string | null }).about ?? null);
  const isTurbo = (member as { turbo?: boolean | null }).turbo === true;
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
          <div className="absolute inset-0" style={{ backgroundImage: "linear-gradient(90deg,#2E3D12,#76B900)" }} aria-hidden="true" />
        )}
      </div>
      <div className="p-4 pt-0 space-y-3">
        <div className="flex items-end justify-between gap-2 -mt-6 relative">
          <div className="relative shrink-0">
            {isSelf ? (
              <PawnBadge pawn={member.pawn} nickCode={nickCode} pawnFx={pawnFx} avatarUrl={avatarUrl} userId={member.userId} big />
            ) : (
              <PawnBadge pawn={member.pawn} nickCode={(member as { nickCode?: string | null }).nickCode ?? null} pawnFx={(member as { pawnFx?: string | null }).pawnFx ?? null} avatarUrl={member.avatarUrl} userId={member.userId} big />
            )}
            <span
              className={`absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full border-[3px] border-[var(--surface-2)] ${member.presence || isSelf ? "bg-[var(--accent)]" : "bg-zinc-500"}`}
              title={member.presence ? `Jogando ${member.presence.name}` : isSelf ? "Online" : "Offline"}
            />
          </div>
          <div className="flex items-center gap-1.5 pb-0.5 flex-wrap justify-end">
            {isTurbo && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[var(--accent)]/15 text-[#BFE97A] border border-[var(--accent)]/30" title="FinFo Turbo">
                ⚡ TURBO
              </span>
            )}
            {group.isSupreme && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#76B900] text-[#0F1600] border border-[#76B900]" title="Grupo Supremo">
                👑 SUPREMO
              </span>
            )}
          </div>
        </div>
        <div className="min-w-0">
          <div className="text-base font-bold truncate">
            <MemberName
              user={{
                name: displayName,
                nickCode: isSelf ? nickCode : ((member as { nickCode?: string | null }).nickCode ?? null),
                magic: member.magic,
                highestRoleColor: member.highestRoleColor,
                tagColor: highestNonVipRoleColor(member, group.roles, group.tags),
                isSupreme: group.isSupreme,
                lifetimeActive: true,
                bannerUrl: memberBannerId,
              }}
              frameClassName="w-full"
            />
          </div>
          <p className="text-[11px] text-[var(--dim)] truncate">
            @{member.baseName}
            {member.friendNickname && member.friendNickname !== member.name && ` · Nome no servidor: ${member.name}`}
          </p>
          {member.userId && (
            <div className="mt-0.5">
              <CopyId id={member.userId} />
            </div>
          )}
          {isSelf && statusText ? (
            <p className="text-[11px] text-[var(--dim)] italic truncate mt-0.5">
              <StyledStatus raw={statusText} />
            </p>
          ) : member.presence ? (
            <p className="text-[11px] text-[#BFE97A]/90 truncate mt-0.5">🎮 Jogando {member.presence.name}</p>
          ) : null}
        </div>
        {memberAbout && (
          <div className="p-2.5 rounded-xl bg-black/30 border border-[var(--border)]">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--dim)]">Sobre mim</p>
            <p className="text-[13px] mt-0.5 break-words line-clamp-3">{memberAbout}</p>
          </div>
        )}
        {member.tagIds.length > 0 && (
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--dim)] mb-1">Cargos</p>
            <div className="flex flex-wrap gap-1.5">
              {member.tagIds.map((tid) => {
                const t = group.tags.find((x) => x.id === tid);
                if (!t) return null;
                const hex = roleColorHex(t.color);
                return (
                  <span
                    key={tid}
                    className="inline-flex items-center gap-1.5 text-[10px] px-2 py-0.5 rounded-full border font-semibold"
                    style={hex ? { color: hex, borderColor: `${hex}55`, backgroundColor: `${hex}1a` } : undefined}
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
            <button type="button" onClick={onOpenBannerShop} className={btnGhost} title="Escolher um banner animado para o seu perfil">
              🎞️ Trocar banner
            </button>
          )}
          <button type="button" onClick={onOpenShop} className={isSelf ? btnPrimary : btnGhost}>
            ⚡ Loja de Powers
          </button>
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
          className="mt-0.5 accent-[#76B900]"
        />
        <span>
          Li e aceito a{" "}
          <a href="/privacidade" target="_blank" rel="noreferrer" className="text-[var(--accent)] font-semibold hover:underline">
            Política de Privacidade
          </a>
        </span>
      </label>
      <label className="flex items-start gap-2 text-xs cursor-pointer rounded-xl px-3 py-2 bg-black/30 border border-[var(--border)]">
        <input
          type="checkbox"
          checked={acceptedTerms}
          onChange={(e) => onAcceptedTerms(e.target.checked)}
          className="mt-0.5 accent-[#76B900]"
        />
        <span>
          Li e aceito os{" "}
          <a href="/termos" target="_blank" rel="noreferrer" className="text-[var(--accent)] font-semibold hover:underline">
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
            <div role="status" className="flex items-start gap-2 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-2 text-sm text-[#BFE97A]">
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
                className="w-full flex items-center justify-center gap-3 bg-white text-zinc-900 font-semibold rounded-xl px-4 py-2.5 text-sm hover:bg-zinc-100 active:scale-[0.99] transition"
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
                    <button type="button" onClick={() => setTab("register")} className="text-[var(--accent)] font-semibold hover:underline">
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
          Grupos, salas, Coins e Powers ficam salvos na sua conta, no servidor.
        </p>
        <p className="text-center text-[11px] text-[var(--dim)] mt-2">
          Seus dados ficam no FinFo — sem venda de dados e sem rastreamento de terceiros. Leia a{" "}
          <a href="/privacidade" target="_blank" rel="noreferrer" className="text-[var(--accent)] font-semibold hover:underline">
            Política de Privacidade
          </a>
          .
        </p>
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
function CaptureSourceModal({
  picker,
  onConfirm,
  onCancel,
}: {
  picker: CapturePickerState;
  onConfirm: (id: string, audio: boolean) => void;
  onCancel: () => void;
}) {
  const screens = picker.sources.filter((s) => isScreenSourceId(s.id));
  const windows = picker.sources.filter((s) => !isScreenSourceId(s.id));
  // "Somente o jogo": escolha de primeira classe entre tela inteira e só
  // a janela do game — quem assiste vê só o jogo, nada do resto da tela.
  // Detecção automática do jogo pelo processo não é possível aqui: o
  // desktopCapturer só entrega id/nome/miniatura — a lista mostra as
  // janelas pelo título e quem transmite escolhe a do jogo.
  const [shareMode, setShareMode] = useState<"screen" | "game">("screen");
  const [selectedId, setSelectedId] = useState(
    () => screens[0]?.id ?? picker.sources[0]?.id ?? "",
  );
  const [includeAudio, setIncludeAudio] = useState(true);
  const selectedIsScreen = isScreenSourceId(selectedId);

  // Trocar o modo já deixa uma fonte válida selecionada (primeira tela ou
  // primeira janela) para o confirmar não ficar sem nada.
  const pickMode = (mode: "screen" | "game") => {
    setShareMode(mode);
    if (mode === "game") {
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
    onConfirm(selectedId, selectedIsScreen && includeAudio);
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
      <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-2xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden shadow-2xl">
        <div className="px-5 pt-4 pb-3 border-b border-[var(--border)]">
          <h3 className="font-bold text-base">
            {picker.mode === "switch" ? "⇄ Trocar o que você está transmitindo" : "🖥️ Escolha o que transmitir"}
          </h3>
          <p className="text-xs text-[var(--dim)] mt-0.5">
            {picker.mode === "switch"
              ? "A transmissão atual continua até você confirmar a nova fonte — dá para trocar para só o jogo também."
              : "Tela inteira ou só a janela do jogo — só o app de desktop vê esta lista."}
          </p>
        </div>
        <div className="flex-1 min-w-0 overflow-y-auto custom-scroll p-5 space-y-5">
          {/* O que transmitir: tela inteira ou só a janela do jogo. */}
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="O que transmitir">
            <button
              type="button"
              onClick={() => pickMode("screen")}
              aria-pressed={shareMode === "screen"}
              className={`px-3 py-2.5 rounded-xl border text-left transition ${shareMode === "screen" ? "border-[var(--accent)] bg-[var(--accent)]/15 ring-1 ring-[var(--accent)]/40" : "border-[var(--border)] bg-black/30 hover:border-white/30"}`}
            >
              <span className="block text-sm font-bold">🖥️ Tela inteira</span>
              <span className="block text-[11px] text-[var(--dim)] mt-0.5">Tudo o que está no seu monitor</span>
            </button>
            <button
              type="button"
              onClick={() => pickMode("game")}
              aria-pressed={shareMode === "game"}
              className={`px-3 py-2.5 rounded-xl border text-left transition ${shareMode === "game" ? "border-[var(--accent)] bg-[var(--accent)]/15 ring-1 ring-[var(--accent)]/40" : "border-[var(--border)] bg-black/30 hover:border-white/30"}`}
            >
              <span className="block text-sm font-bold">🎮 Somente o jogo</span>
              <span className="block text-[11px] text-[var(--dim)] mt-0.5">Só a janela do game — o resto fica escondido</span>
            </button>
          </div>
          {shareMode === "screen" ? (
            screens.length > 0 ? (
              <section>
                <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)] mb-2">Telas</h4>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">{screens.map(renderSource)}</div>
              </section>
            ) : (
              <p className="text-sm text-[var(--dim)]">Nenhuma tela encontrada para transmitir.</p>
            )
          ) : windows.length > 0 ? (
            <section>
              <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)] mb-2">Janelas — escolha a do jogo</h4>
              <p className="text-xs text-[var(--dim)] mb-2">Só a janela escolhida aparece para quem assiste. Procure o jogo pelo título e pela miniatura.</p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">{windows.map(renderSource)}</div>
            </section>
          ) : (
            <p className="text-sm text-[var(--dim)]">Nenhuma janela aberta para transmitir — abra o jogo e tente de novo.</p>
          )}
          {picker.sources.length === 0 && (
            <p className="text-sm text-[var(--dim)]">Nenhuma tela ou janela encontrada para transmitir.</p>
          )}
        </div>
        <div className="px-5 py-3.5 border-t border-[var(--border)] flex items-center justify-between gap-3 flex-wrap">
          <label className={`flex items-center gap-2 text-xs select-none ${selectedIsScreen ? "cursor-pointer" : "opacity-40 cursor-not-allowed"}`}>
            <input
              type="checkbox"
              checked={includeAudio}
              disabled={!selectedIsScreen}
              onChange={(e) => setIncludeAudio(e.target.checked)}
              className="accent-[#76B900]"
            />
            🔊 Incluir o áudio do sistema
            {!selectedIsScreen && <span className="text-[var(--dim)]">(só para tela inteira)</span>}
          </label>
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
              {picker.mode === "switch" ? "Trocar fonte" : "Transmitir"}
            </button>
          </div>
        </div>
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
type SettingsTab = "general" | "account" | "voice" | "appearance" | "privacy" | "updates";

/** Abas das Config. do servidor (sidebar estilo Discord, 1.0.14). */
type ServerSettingsTab = "overview" | "invites" | "roles" | "tags" | "transfer" | "reports" | "delete";
type UpdateStatus = "idle" | "checking" | "available" | "not-available" | "downloading" | "downloaded" | "error";

function SystemSettings({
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
  showEffects,
  onToggleEffects,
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
  lgpd,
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
  /** Efeitos de Powers nos nomes (preferência pessoal, Clean 1.0.9). */
  showEffects: boolean;
  onToggleEffects: () => void;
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
  /** Salva o "sobre mim" (setProfileAbout, máx. 200 caracteres). */
  onSaveAbout: (about: string) => void;
  savingAbout: boolean;
  /** Bloco LGPD do estado (versão da política, DPO e registro de
   * consentimento da conta); null enquanto o estado carrega. */
  lgpd: State["lgpd"] | null;
}) {
  const tabs: { id: SettingsTab; label: string }[] = [
    // "Geral" só existe no app instalado — no web não há inicialização
    // com o Windows nem login persistente do app para configurar aqui.
    ...(isDesktop ? [{ id: "general" as const, label: "⚙️ Geral" }] : []),
    { id: "account", label: "👤 Minha Conta" },
    { id: "voice", label: "🎙️ Voz e Vídeo" },
    { id: "appearance", label: "🎨 Aparência" },
    { id: "privacy", label: "🔒 Privacidade" },
    { id: "updates", label: "🔄 Atualizações" },
  ];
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
  // Clean (correção 1.0.9): só o tema escuro existe — Grafite (azul) e
  // Nebula (roxo) contrariavam a proposta ("verde como único destaque").
  const themes: { id: "dark" | "graphite" | "nebula"; label: string; desc: string }[] = [
    { id: "dark", label: "🌑 Dark (Padrão)", desc: "O tema escuro clássico do FinFo." },
  ];
  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-6" role="dialog" aria-modal="true" aria-label="Configurações do sistema">
      <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-2xl w-full max-w-3xl h-[80vh] flex overflow-hidden shadow-2xl">
        <aside className="w-56 shrink-0 bg-black/30 border-r border-[var(--border)] p-3 flex flex-col gap-1 overflow-y-auto custom-scroll">
          <h3 className="font-bold text-sm px-2 pt-1 pb-3">⚙️ Configurações do sistema</h3>
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onTab(t.id)}
              aria-current={tab === t.id ? "true" : undefined}
              className={`w-full text-left px-3 py-2 rounded-lg text-sm font-medium transition ${
                tab === t.id ? "bg-white/10 text-white" : "text-[var(--dim)] hover:bg-white/5 hover:text-white"
              }`}
            >
              {t.label}
            </button>
          ))}
          <div className="flex-1" />
          <button type="button" onClick={onClose} className="w-full text-left px-3 py-2 rounded-lg text-sm text-[var(--dim)] hover:bg-white/5 hover:text-white">
            ✕ Fechar <span className="text-[11px]">(Esc)</span>
          </button>
        </aside>
        <div className="flex-1 min-w-0 overflow-y-auto custom-scroll p-5">
          {tab === "general" && (
            <div className="space-y-6">
              <div>
                <h4 className="font-bold text-base">⚙️ Geral</h4>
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
            />
          )}
          {tab === "voice" && (
            <div className="space-y-6">
              <div>
                <h4 className="font-bold text-base">🎙️ Voz e Vídeo</h4>
                <p className="text-xs text-[var(--dim)] mt-0.5">Microfone, fone de ouvido e sons da chamada. As escolhas ficam salvas neste navegador.</p>
                {voice.isDesktop && (
                  <p className="mt-2 inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[var(--accent)]/10 border border-[var(--accent)]/30 text-[11px] text-[#BFE97A] font-semibold">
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
                <button
                  type="button"
                  onClick={voice.toggleNoiseReduction}
                  aria-pressed={voice.noiseReduction}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border text-left ${
                    voice.noiseReduction ? "bg-[var(--accent)]/10 border-[var(--accent)]/30" : "bg-black/30 border-[var(--border)]"
                  }`}
                >
                  <span>
                    <span className="block text-sm font-semibold">🎧 Redução de ruído</span>
                    <span className="block text-[11px] text-[var(--dim)] mt-0.5">Corta barulho de fundo (ventilador, teclado, rua). Desligue se a sua voz ficar cortada ou robótica.</span>
                  </span>
                  <span className={`text-xs font-bold shrink-0 ${voice.noiseReduction ? "text-[#BFE97A]" : "text-[var(--dim)]"}`}>
                    {voice.noiseReduction ? "Ligada" : "Desligada"}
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
                  <span className={`text-xs font-bold shrink-0 ${voice.voiceSounds ? "text-[#BFE97A]" : "text-[var(--dim)]"}`}>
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
                <h4 className="font-bold text-base">🎨 Aparência</h4>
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
                    {theme === t.id && <span className="text-[var(--accent)] font-bold shrink-0">✓ Ativo</span>}
                  </button>
                ))}
              </div>
              <section className="space-y-3">
                <h5 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Efeitos de Powers no chat</h5>
                <button
                  type="button"
                  role="switch"
                  aria-checked={showEffects}
                  onClick={onToggleEffects}
                  className="w-full flex items-center justify-between gap-3 px-3 py-3 rounded-xl border border-[var(--border)] bg-black/30 text-left transition hover:bg-white/5"
                >
                  <span>
                    <span className="block text-sm font-semibold">✨ Efeitos de Powers</span>
                    <span className="block text-[11px] text-[var(--dim)] mt-0.5">Ligado: nomes com Nameglow, gradiente e cores. Desligado: nomes limpos, sem brilho — os powers continuam seus, só não aparecem no chat.</span>
                  </span>
                  <span className={`relative w-11 h-6 rounded-full shrink-0 transition ${showEffects ? "bg-[var(--accent)]" : "bg-white/15"}`}>
                    <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${showEffects ? "left-[22px]" : "left-0.5"}`} />
                  </span>
                </button>
              </section>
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
          {tab === "updates" && (
            <div className="space-y-6">
              <div>
                <h4 className="font-bold text-base">🔄 Atualizações</h4>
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
                        className="text-sm font-semibold px-4 py-2 rounded-xl bg-[var(--accent)]/15 hover:bg-[var(--accent)]/25 border border-[var(--accent)]/40 text-[#BFE97A]"
                      >
                        ⬇️ Baixar atualização (v{updateVersion})
                      </button>
                    )}
                    {updateStatus === "downloaded" && (
                      <button
                        type="button"
                        onClick={onQuitAndInstall}
                        className="text-sm font-semibold px-4 py-2 rounded-xl bg-[var(--accent)]/20 hover:bg-[var(--accent)]/30 border border-[var(--accent)]/40 text-[#BFE97A]"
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
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Configurações → Privacidade (LGPD): registro de consentimento, links
// para a política/termos, exportação dos próprios dados e exclusão da
// conta. O texto do que será excluído lista SÓ o que de fato é apagado
// ou anonimizado: avatar, nick, tema, Coins e powers NÃO são apagados
// aqui — nesta versão eles vivem em tabelas globais compartilhadas por
// todas as contas (profile é uma linha única; owned_magics não tem dono)
// e apagá-los afetaria outros usuários. Separá-los por usuário exige
// migração futura.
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
            <a href={`mailto:${lgpd?.dpoEmail ?? "allef.oliveira.silva@gmail.com"}`} className="text-[var(--accent)] font-semibold hover:underline">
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
            participante do privado). Avatar, nick, tema, Coins e powers não entram na exportação: nesta versão
            eles são compartilhados entre todas as contas.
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
              <li>Não apagados: avatar, nick, tema, Coins e powers — nesta versão eles são compartilhados entre todas as contas e não pertencem só a você.</li>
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
  /** Salva o "sobre mim" (setProfileAbout, máx. 200 caracteres). */
  onSaveAbout: (about: string) => void;
  savingAbout: boolean;
}) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [error, setError] = useState("");
  const [newName, setNewName] = useState(account.displayName);
  const [nameError, setNameError] = useState("");
  const [aboutText, setAboutText] = useState(about ?? "");
  const [aboutError, setAboutError] = useState("");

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
