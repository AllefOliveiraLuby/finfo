// Go Live via SFU (LiveKit) — tela no estilo Discord.
//
// Como funciona (o fluxo é o mesmo do Discord, só muda o servidor):
//   1. Você entra numa sala de voz e clica em "Transmitir Tela".
//   2. O navegador/app abre o seletor nativo: tela inteira, uma janela ou
//      uma aba (no app Tauri é o seletor do Windows, via WebView2).
//   3. A captura vai para o SFU LiveKit, que ENCAMINHA o vídeo para quem
//      está na sala — sem re-codificar, sem expor seu IP aos outros
//      participantes, e escala para vários espectadores (no P2P cada
//      espectador novo custa uma nova codificação/envio).
//   4. Quem está na sala assiste ao vivo no palco, com o áudio do sistema
//      junto quando o navegador permitir (Chrome/Edge/WebView2 no Windows;
//      Firefox não captura áudio do sistema).
//
// Codecs e qualidade adaptativa:
// - O codec é escolhido pelo encoder de HARDWARE da máquina
//   (mediaCapabilities.encodingInfo): AV1 só quando a GPU codifica AV1,
//   senão H264, que quase toda GPU acelera (NVENC, Quick Sync, AMF,
//   VideoToolbox). AV1/VP9 por software comem a CPU que o jogo precisa.
//   Com a "Aceleração de hardware" desligada em Voz e Vídeo, usa VP8.
// - O bitrate acompanha resolução E fps (streamBitrate): 60 fps com o
//   teto de 30 fps virava uma imagem borrada em jogo rápido.
// - H264/VP8 publicam também uma camada leve (360p): o SFU entrega essa
//   camada só a quem está com conexão ruim, e o dynacast a desliga
//   quando ninguém precisa dela.
// - Sem LiveKit configurado no servidor, nada disso roda: o cliente usa o
//   caminho P2P de antes, sem mudar nada para o usuário.
import { startKbpsFor, withVideoStartBitrate } from "./sdp";
import {
  AudioPresets,
  ConnectionQuality,
  Room,
  RoomEvent,
  Track,
  VideoPresets,
  VideoPreset,
  type AudioCaptureOptions,
  type LocalTrackPublication,
} from "livekit-client";

export type ScreenCodec = "av1" | "h264" | "vp8";

/** Qualidade da transmissão Go Live (decisão do Allef, 2026-12-11):
 * todas as resoluções e fps liberados para todos, sem plano pago. O
 * seletor nunca oferece 4K. "source" = resolução nativa da fonte. */
export type StreamResolution = "480p" | "720p" | "1080p" | "1440p" | "source";
export type StreamFps = 15 | 30 | 60;
/** O que preservar quando a conexão aperta: "motion" segura os quadros
 * por segundo (jogo, vídeo); "detail" segura a nitidez (texto, código). */
export type StreamFocus = "motion" | "detail";
export type ScreenShareQuality = { resolution: StreamResolution; fps: StreamFps; focus?: StreamFocus };

export const STREAM_QUALITY_PRESETS: Record<
  StreamResolution,
  { width: number; height: number; bitrate30: number; bitrate60: number }
> = {
  "480p": { width: 854, height: 480, bitrate30: 800_000, bitrate60: 1_400_000 },
  "720p": { width: 1280, height: 720, bitrate30: 2_500_000, bitrate60: 4_000_000 },
  "1080p": { width: 1920, height: 1080, bitrate30: 4_500_000, bitrate60: 8_000_000 },
  "1440p": { width: 2560, height: 1440, bitrate30: 8_000_000, bitrate60: 12_000_000 },
  source: { width: 3840, height: 2160, bitrate30: 10_000_000, bitrate60: 15_000_000 },
};

/** Teto de bitrate da transmissão para a qualidade escolhida. */
export function streamBitrate(q: ScreenShareQuality): number {
  const p = STREAM_QUALITY_PRESETS[q.resolution];
  return q.fps === 60 ? p.bitrate60 : p.bitrate30;
}

/** Meta da transmissão de um peer, trocada pelo data channel do LiveKit
 * (sem migração — decisão de desenho da 1.0.20): quem transmite publica
 * quantos estão assistindo, se o último quadro está segurado (janela
 * minimizada) e se a prévia está oculta; quem assiste recebe e mostra.
 * Layout da tela de voz (1.0.20): qualidade, fonte e áudio também viajam
 * na meta, para a linha ao vivo do topo ("{nome} está ao vivo · Janela
 * do aplicativo · 720p/30fps · com áudio"). Opcionais — transmissores
 * antigos (ou o caminho P2P, sem data channel) simplesmente não mandam. */
export type ScreenMeta = {
  type: "screen-meta";
  viewers: number;
  held: boolean;
  hidePreview: boolean;
  resolution?: StreamResolution;
  fps?: StreamFps;
  sourceKind?: "window" | "screen";
  audio?: boolean;
};

// A resposta não muda durante a sessão, e a primeira consulta à GPU demora:
// feita ao entrar na sala, já está pronta quando a pessoa clica em transmitir.
const hardwareAnswers = new Map<string, Promise<boolean>>();

/** true quando a máquina codifica este formato pelo encoder da GPU. */
function encodesInHardware(contentType: string, w: number, h: number, fps: number, bitrate: number): Promise<boolean> {
  const key = [contentType, w, h, fps, bitrate].join();
  const answer = hardwareAnswers.get(key) ?? askHardware(contentType, w, h, fps, bitrate);
  hardwareAnswers.set(key, answer);
  return answer;
}

async function askHardware(contentType: string, w: number, h: number, fps: number, bitrate: number): Promise<boolean> {
  try {
    const info = await navigator.mediaCapabilities.encodingInfo({
      type: "webrtc",
      video: { contentType, width: w, height: h, framerate: fps, bitrate },
    });
    return info.supported && info.powerEfficient;
  } catch {
    return false;
  }
}

/** Codec da transmissão NESTA máquina: o melhor que a GPU acelera. */
export async function pickScreenCodec(
  target: { width: number; height: number; fps: number; bitrate: number },
  opts?: { hardware?: boolean; allowAv1?: boolean },
): Promise<ScreenCodec> {
  if (opts?.hardware === false) return "vp8";
  let mimes: string[] = [];
  try {
    mimes = (RTCRtpSender.getCapabilities("video")?.codecs ?? []).map((c) => c.mimeType.toLowerCase());
  } catch {
    return "vp8";
  }
  const { width, height, fps, bitrate } = target;
  if (
    opts?.allowAv1 !== false &&
    mimes.includes("video/av1") &&
    (await encodesInHardware("video/AV1", width, height, fps, bitrate))
  ) {
    return "av1";
  }
  return mimes.includes("video/h264") ? "h264" : "vp8";
}

export type LiveKitHealth = { configured: boolean; url: string | null };

/** Lê de GET /health se o servidor tem o SFU configurado. */
export async function fetchLiveKitHealth(): Promise<LiveKitHealth> {
  try {
    const res = await fetch("/health");
    if (!res.ok) return { configured: false, url: null };
    const data = (await res.json()) as { liveKitConfigured?: unknown; liveKitUrl?: unknown };
    return {
      configured: data.liveKitConfigured === true,
      url: typeof data.liveKitUrl === "string" ? data.liveKitUrl : null,
    };
  } catch {
    return { configured: false, url: null };
  }
}

export type ScreenEvents = {
  /** Uma tela remota começou a chegar (peerId = peerId da voz). */
  onRemoteScreen: (peerId: string, stream: MediaStream) => void;
  /** A tela remota daquele peer acabou. */
  onRemoteScreenGone: (peerId: string) => void;
  /** A câmera de alguém começou a chegar (1.0.12). */
  onRemoteCamera?: (peerId: string, stream: MediaStream) => void;
  /** A câmera daquele peer acabou. */
  onRemoteCameraGone?: (peerId: string) => void;
  /** Qualidade da conexão com o SFU (para o selo "⚡ Adaptativo"). */
  onQuality: (label: string) => void;
  /** Meta da transmissão de um peer (data channel): espectadores, hold
   * do último quadro e ocultar-prévia. */
  onScreenMeta?: (peerId: string, meta: ScreenMeta) => void;
  /** Quantos estão assistindo À MINHA transmissão agora (contagem de
   * inscritos na minha publicação de tela). */
  onScreenViewers?: (count: number) => void;
  /** A conexão com o SFU caiu sem ninguém pedir (queda de rede, sala
   * encerrada): quem chama limpa a tela/câmera que estavam no ar. */
  onDisconnected?: () => void;
};

const QUALITY_LABEL: Record<string, string> = {
  excellent: "excelente",
  good: "boa",
  poor: "fraca",
  lost: "perdida",
  unknown: "—",
};

function qualityLabel(q: ConnectionQuality): string {
  return QUALITY_LABEL[String(q)] ?? "—";
}

function degradationFor(q: ScreenShareQuality): RTCDegradationPreference {
  return q.focus === "detail" ? "maintain-resolution" : "maintain-framerate";
}

/** Uma conexão com a sala de tela do SFU (uma por sala de voz). */
export class ScreenShareSession {
  private room: Room | null = null;
  private roomName: string | null = null;
  private screenPublication: LocalTrackPublication | null = null;
  private cameraPublication: LocalTrackPublication | null = null;
  private remoteCameras = new Map<string, MediaStream>();
  private events: ScreenEvents;
  // Última meta publicada por mim (viewers/held/hidePreview): reenviada
  // quando a contagem de inscritos muda.
  private lastMeta: Omit<ScreenMeta, "type"> = { viewers: 0, held: false, hidePreview: false };
  // Quem está assistindo a cada tela (por trackSid): identidades que
  // mandaram "screen-watch" e ainda não mandaram "screen-unwatch".
  private screenWatchers = new Map<string, Set<string>>();
  // Tela remota por participante: o MESMO MediaStream carrega vídeo +
  // áudio do sistema — o <video> do palco toca os dois juntos. O áudio
  // pode chegar antes do vídeo (ordem de assinatura não é garantida),
  // então faixas de áudio órfãs esperam aqui até o vídeo chegar.
  private remoteStreams = new Map<string, MediaStream>();
  private pendingScreenAudio = new Map<string, MediaStreamTrack[]>();

  constructor(events: ScreenEvents) {
    this.events = events;
  }

  get connected(): boolean {
    return this.room !== null;
  }

  /** Se a sessão atual foi aberta com direito de publicar tela. */
  publish = false;

  // Banda com que o envio de vídeo já começou, por conexão.
  private seeded = new WeakMap<RTCPeerConnection, number>();
  private keyFrameAt = new Map<string, number>();

  /** Faz o próximo envio de vídeo começar perto do alvo, e não em 300 kbps.
   * O SDK põe esse valor na oferta, mas o servidor não o repete na resposta
   * e o Chrome só olha a resposta. Usa um campo interno do SDK: se ele mudar
   * de lugar, nada acontece e o vídeo só demora mais a ficar nítido. */
  private seedBitrate(bitrate: number): void {
    const engine = (this.room as unknown as { engine?: { pcManager?: { publisher?: { pc?: RTCPeerConnection } } } } | null)?.engine;
    const pc = engine?.pcManager?.publisher?.pc;
    if (!pc) return;
    const kbps = startKbpsFor(bitrate);
    // Só para cima: com a banda já medida, repetir recomeçaria a medição.
    if (kbps <= (this.seeded.get(pc) ?? 0)) return;
    this.seeded.set(pc, kbps);
    const original = RTCPeerConnection.prototype.setRemoteDescription as (this: RTCPeerConnection, d: RTCSessionDescriptionInit) => Promise<void>;
    pc.setRemoteDescription = (async (desc: RTCSessionDescriptionInit) => {
      const sdp = desc.sdp ?? "";
      const seededSdp = desc.type === "answer" ? withVideoStartBitrate(sdp, kbps) : sdp;
      // O áudio da tela é negociado antes: espera a resposta que tem o vídeo.
      if (seededSdp === sdp) return original.call(pc, desc);
      try {
        await original.call(pc, { type: desc.type, sdp: seededSdp });
      } catch {
        await original.call(pc, desc);
      }
      Reflect.deleteProperty(pc, "setRemoteDescription");
    }) as RTCPeerConnection["setRemoteDescription"];
  }

  /** Manda um quadro completo agora, para quem acabou de começar a assistir.
   * O pedido pelo SFU espera até 1 s entre um e outro, e até lá a pessoa
   * fica com a tela preta. */
  private sendKeyFrame(trackSid: string): void {
    const pub = [this.screenPublication, this.cameraPublication, ...(this.room?.localParticipant.trackPublications.values() ?? [])].find(
      (p) => p?.trackSid === trackSid,
    );
    const sender = pub?.track?.sender;
    if (!sender || pub?.kind !== Track.Kind.Video) return;
    // Várias pessoas entrando juntas dividem o mesmo quadro.
    const wait = (this.keyFrameAt.get(trackSid) ?? 0) + 250 - Date.now();
    if (wait > 250) return;
    this.keyFrameAt.set(trackSid, Date.now() + Math.max(0, wait));
    window.setTimeout(() => {
      try {
        const params = sender.getParameters();
        const options = { encodingOptions: params.encodings.map(() => ({ keyFrame: true })) };
        const set = sender.setParameters.bind(sender) as (p: RTCRtpSendParameters, o: unknown) => Promise<void>;
        void set(params, options).catch(() => undefined);
      } catch {
        /* navegador sem a opção: vale o pedido do SFU */
      }
    }, Math.max(0, wait));
  }

  /** Entra na sala de tela (só assistir, por enquanto). */
  async join(voiceRoomId: string, sessionToken: string, peerId: string, publish = false): Promise<void> {
    if (this.room) return;
    const res = await fetch("/livekit/token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: sessionToken, roomId: voiceRoomId, peerId, publish }),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error ?? `LiveKit: HTTP ${res.status}`);
    }
    const { url, token, room } = (await res.json()) as {
      url: string;
      token: string;
      room: string;
    };
    // Sem adaptiveStream: ele mede os <video> ligados por track.attach(),
    // e o app usa as faixas direto. Sem elemento medido, o SFU entregava
    // só a camada mais leve (360p) mesmo com conexão de sobra.
    const lk = new Room({ adaptiveStream: false, dynacast: true });
    lk.on(RoomEvent.TrackSubscribed, (track, pub, participant) => {
      // Câmera (1.0.12): vídeo de câmera vai para o seu próprio stream,
      // separado da tela — a grade da view de voz mostra um por pessoa.
      if (track.kind === Track.Kind.Video && pub.source === Track.Source.Camera) {
        const stream = this.remoteCameras.get(participant.identity) ?? new MediaStream();
        stream.addTrack(track.mediaStreamTrack);
        this.remoteCameras.set(participant.identity, stream);
        this.events.onRemoteCamera?.(participant.identity, stream);
        void this.publishDataPacket({ type: "need-keyframe", trackSid: pub.trackSid });
        return;
      }
      // Vídeo da tela: cria (ou reaproveita) o stream do participante e
      // pendura nele o áudio do sistema que já tiver chegado.
      if (track.kind === Track.Kind.Video && pub.source === Track.Source.ScreenShare) {
        const stream = this.remoteStreams.get(participant.identity) ?? new MediaStream();
        stream.addTrack(track.mediaStreamTrack);
        const pending = this.pendingScreenAudio.get(participant.identity) ?? [];
        for (const t of pending) {
          try { stream.addTrack(t); } catch { /* faixa morta */ }
        }
        this.pendingScreenAudio.delete(participant.identity);
        this.remoteStreams.set(participant.identity, stream);
        this.events.onRemoteScreen(participant.identity, stream);
        // Aviso quem transmite que estou assistindo (contagem de
        // espectadores da tela dele).
        void this.publishDataPacket({ type: "screen-watch", trackSid: pub.trackSid });
        return;
      }
      // Áudio do sistema da tela (publicado junto pelo startShare com
      // audio: true): vai para o MESMO stream do vídeo, para o <video>
      // do palco tocar. Antes era ignorado — quem assistia via SFU não
      // ouvia nada da tela, mesmo com o áudio publicado.
      if (track.kind === Track.Kind.Audio && pub.source === Track.Source.ScreenShareAudio) {
        const stream = this.remoteStreams.get(participant.identity);
        if (stream) {
          try { stream.addTrack(track.mediaStreamTrack); } catch { /* faixa morta */ }
        } else {
          const pending = this.pendingScreenAudio.get(participant.identity) ?? [];
          pending.push(track.mediaStreamTrack);
          this.pendingScreenAudio.set(participant.identity, pending);
        }
      }
    });
    lk.on(RoomEvent.TrackUnsubscribed, (track, pub, participant) => {
      if (track.kind === Track.Kind.Video && pub.source === Track.Source.Camera) {
        this.remoteCameras.delete(participant.identity);
        this.events.onRemoteCameraGone?.(participant.identity);
        return;
      }
      if (track.kind === Track.Kind.Video && pub.source === Track.Source.ScreenShare) {
        this.remoteStreams.delete(participant.identity);
        this.pendingScreenAudio.delete(participant.identity);
        this.events.onRemoteScreenGone(participant.identity);
        void this.publishDataPacket({ type: "screen-unwatch", trackSid: pub.trackSid });
        return;
      }
      if (track.kind === Track.Kind.Audio && pub.source === Track.Source.ScreenShareAudio) {
        const stream = this.remoteStreams.get(participant.identity);
        if (stream) {
          try { stream.removeTrack(track.mediaStreamTrack); } catch { /* ignore */ }
        }
      }
    });
    lk.on(RoomEvent.ConnectionQualityChanged, (quality, participant) => {
      if (participant.isLocal) this.events.onQuality(qualityLabel(quality));
    });
    // Meta da transmissão (data channel): quem transmite publica
    // viewers/held/hidePreview; quem assiste recebe e mostra no palco.
    // Contagem de espectadores: quem ASSISTE avisa ("screen-watch" /
    // "screen-unwatch" com o trackSid da tela); quem transmite conta os
    // identidades distintas por trackSid. O SDK só emite
    // LocalTrackSubscribed na PRIMEIRA inscrição — não dá a contagem.
    lk.on(RoomEvent.DataReceived, (payload, participant) => {
      if (!participant || participant.isLocal) return;
      try {
        const msg = JSON.parse(new TextDecoder().decode(payload)) as
          | ScreenMeta
          | { type: "screen-watch"; trackSid: string }
          | { type: "need-keyframe"; trackSid: string }
          | { type: "screen-unwatch"; trackSid: string };
        if (!msg || typeof msg !== "object") return;
        if (msg.type === "screen-meta") {
          this.events.onScreenMeta?.(participant.identity, msg);
          return;
        }
        if (msg.type === "screen-watch" || msg.type === "need-keyframe") {
          // O SFU começa pela camada leve e sobe em seguida; a subida também
          // precisa de um quadro completo.
          this.sendKeyFrame(msg.trackSid);
          window.setTimeout(() => this.sendKeyFrame(msg.trackSid), 400);
        }
        if (msg.type === "screen-watch" || msg.type === "screen-unwatch") {
          const set = this.screenWatchers.get(msg.trackSid) ?? new Set<string>();
          if (msg.type === "screen-watch") set.add(participant.identity);
          else set.delete(participant.identity);
          this.screenWatchers.set(msg.trackSid, set);
          if (msg.trackSid === this.screenPublication?.trackSid) {
            const count = set.size;
            this.events.onScreenViewers?.(count);
            this.publishScreenMeta({ ...this.lastMeta, viewers: count });
          }
        }
      } catch {
        /* pacote de outro tipo — ignora */
      }
    });
    lk.on(RoomEvent.ParticipantDisconnected, (participant) => {
      let changed = false;
      for (const set of this.screenWatchers.values()) {
        if (set.delete(participant.identity)) changed = true;
      }
      if (changed && this.screenPublication) {
        const count = this.screenWatchers.get(this.screenPublication.trackSid)?.size ?? 0;
        this.events.onScreenViewers?.(count);
        this.publishScreenMeta({ ...this.lastMeta, viewers: count });
      }
    });
    lk.on(RoomEvent.Disconnected, () => {
      // disconnect() zera this.room antes: se ainda aponta para esta
      // sala, a queda não foi pedida por nós.
      const unexpected = this.room === lk;
      if (this.room !== null && !unexpected) return;
      this.room = null;
      this.roomName = null;
      this.publish = false;
      this.screenPublication = null;
      this.cameraPublication = null;
      this.remoteStreams.clear();
      this.remoteCameras.clear();
      this.pendingScreenAudio.clear();
      this.screenWatchers.clear();
      if (unexpected) this.events.onDisconnected?.();
    });
    await lk.connect(url, token);
    this.room = lk;
    this.roomName = room;
    this.publish = publish;
    if (publish) {
      // Deixa pronto o que a primeira transmissão precisaria esperar: a
      // conexão de envio (abre com o primeiro dado) e a consulta à GPU.
      void this.publishDataPacket({ type: "warm-up" });
      const { width, height, bitrate30 } = STREAM_QUALITY_PRESETS["720p"];
      void pickScreenCodec({ width, height, fps: 30, bitrate: bitrate30 });
    }
  }

  /**
   * Começa a transmitir: abre o seletor nativo de tela/janela/aba e publica
   * no SFU. Devolve o MediaStream local, para o palco mostrar a prévia.
   * O `onended` da faixa (usuário parou no seletor do sistema) é tratado por
   * quem chama, igual ao P2P. `opts.quality` escolhe a qualidade Go Live
   * (resolução/fps/bitrate) — padrão 720p/30; `opts.audio === false` desliga
   * o áudio do sistema. O stream devolvido traz a faixa de áudio quando a
   * captura inclui som (é por ela que a interface diz "com áudio").
   */
  async startShare(opts?: { quality?: ScreenShareQuality; audio?: boolean; hardware?: boolean }): Promise<MediaStream> {
    if (!this.room) throw new Error("Sala LiveKit não conectada.");
    const q: ScreenShareQuality = opts?.quality ?? { resolution: "720p", fps: 30 };
    const preset = STREAM_QUALITY_PRESETS[q.resolution];
    const maxBitrate = streamBitrate(q);
    const maxFramerate = q.fps;
    const codec = await pickScreenCodec(
      { width: preset.width, height: preset.height, fps: q.fps, bitrate: maxBitrate },
      { hardware: opts?.hardware },
    );
    // Só cede resolução (jogo) ou quadros (texto) quando a rede aperta.
    const degradationPreference = degradationFor(q);
    // Sem o som do próprio FinFo na captura: senão os amigos ouvem a
    // própria voz de volta junto com o som do jogo. Navegadores que não
    // conhecem a opção a ignoram.
    const captureAudio: AudioCaptureOptions & { restrictOwnAudio: boolean } = {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: 2,
      restrictOwnAudio: true,
    };
    this.seedBitrate(maxBitrate);
    const pub = await this.room.localParticipant.setScreenShareEnabled(
      true,
      {
        // Áudio do sistema junto (Chrome/Edge/WebView2 no Windows). O
        // navegador pergunta junto com a escolha da tela; no Firefox o
        // áudio do sistema não é capturado.
        //
        // Qualidade do áudio da tela (1.0.13 — estava abafado): o áudio
        // do sistema NUNCA passa pelo pipeline de voz — sem AGC, sem
        // supressão de ruído e sem cancelamento de eco (esses
        // processadores são para microfone e deixam música e efeitos
        // abafados/cortados). Captura em estéreo (channelCount 2): o
        // som do jogo/vídeo chega com os dois canais.
        audio:
          opts?.audio === false ? false : captureAudio,
        resolution: { width: preset.width, height: preset.height, frameRate: q.fps },
        contentHint: q.focus ?? "motion",
      },
      {
        videoCodec: codec,
        // AV1 já manda camadas (SVC); H264/VP8 levam UMA camada leve além
        // da principal, para quem estiver com conexão ruim.
        simulcast: codec !== "av1",
        screenShareSimulcastLayers: [new VideoPreset(640, 360, 500_000, Math.min(q.fps, 30))],
        degradationPreference,
        videoEncoding: { maxBitrate, maxFramerate },
        screenShareEncoding: { maxBitrate, maxFramerate },
        // Áudio da tela em estéreo com bitrate alto (1.0.13): o preset
        // padrão do LiveKit é `music` (Opus 48 kbps, mono, com DTX —
        // feito para voz, corta música/efeitos e soa abafado). O
        // musicHighQualityStereo sobe para Opus 128 kbps em estéreo; sem
        // DTX/RED a transmissão é contínua, sem cortes entre sons.
        audioPreset: AudioPresets.musicHighQualityStereo,
        dtx: false,
        red: false,
      },
    );
    this.screenPublication = pub ?? null;
    // Quem começou a assistir antes desta linha já foi contado.
    if (this.getScreenViewers() > 0) this.events.onScreenViewers?.(this.getScreenViewers());
    const track = pub?.track;
    if (!track) throw new Error("Não foi possível publicar a tela no SFU.");
    await this.applyShareLimits(q);
    const stream = new MediaStream([track.mediaStreamTrack]);
    const audioTrack = this.room.localParticipant.getTrackPublication(Track.Source.ScreenShareAudio)?.track;
    if (audioTrack) stream.addTrack(audioTrack.mediaStreamTrack);
    return stream;
  }

  /**
   * Troca a qualidade NO MEIO da transmissão, sem re-capturar: limita
   * a faixa de captura (`applyConstraints`) e o sender (`setParameters`
   * com teto de bitrate/fps). Sem re-captura, sem piscar o palco.
   */
  async setShareQuality(q: ScreenShareQuality): Promise<void> {
    await this.applyShareLimits(q);
  }

  /** Captura e envio dentro da qualidade escolhida. Mantém TODAS as
   * camadas do sender: setParameters recusa a troca se o número de
   * encodings mudar, e a camada leve do simulcast precisa continuar. */
  private async applyShareLimits(q: ScreenShareQuality): Promise<void> {
    const track = this.screenPublication?.track;
    if (!track) return;
    const preset = STREAM_QUALITY_PRESETS[q.resolution];
    const media = track.mediaStreamTrack;
    try {
      media.contentHint = q.focus ?? "motion";
      await media.applyConstraints({
        width: { max: preset.width },
        height: { max: preset.height },
        frameRate: { max: q.fps },
      });
    } catch {
      /* o navegador mantém a captura atual */
    }
    try {
      const sender = track.sender;
      if (!sender) return;
      const params = sender.getParameters();
      if (!params.encodings?.length) return;
      // Fonte que ignora applyConstraints (monitor 4K, alguns capturers):
      // reduz no encoder, senão "720p" sairia na resolução do monitor.
      const { width = 0, height = 0 } = media.getSettings();
      const shrink = Math.max(1, width / preset.width, height / preset.height);
      const scales = params.encodings.map((e) => e.scaleResolutionDownBy ?? 1);
      const top = Math.min(...scales);
      params.degradationPreference = degradationFor(q);
      params.encodings = params.encodings.map((e, i) => {
        const isTop = (scales[i] ?? 1) === top;
        if (isTop) return { ...e, scaleResolutionDownBy: shrink, maxBitrate: streamBitrate(q), maxFramerate: q.fps };
        return { ...e, scaleResolutionDownBy: Math.max(shrink, height ? height / 360 : 2), maxFramerate: Math.min(q.fps, 30) };
      });
      await sender.setParameters(params);
    } catch {
      /* sender params são best-effort */
    }
  }

  /**
   * Troca a faixa de vídeo publicada sem republicar (segurar o último
   * quadro, Go Live segundo plano): o sender troca a fonte e os
   * espectadores continuam na mesma publicação, sem corte. Usado pelo
   * hold do último quadro — `track` é o track do canvas (quadro
   * congelado) e, na volta, a faixa original de captura.
   */
  async replaceScreenTrack(track: MediaStreamTrack): Promise<void> {
    const pub = this.screenPublication;
    const sender = pub?.track?.sender;
    if (!sender) return;
    try {
      await sender.replaceTrack(track);
    } catch {
      /* best-effort */
    }
  }

  /** Quantos estão assistindo à MINHA transmissão agora (SFU). */
  getScreenViewers(): number {
    const sid = this.screenPublication?.trackSid;
    if (!sid) return 0;
    return this.screenWatchers.get(sid)?.size ?? 0;
  }

  /** Publica a meta da minha transmissão (viewers/held/hidePreview). */
  async publishScreenMeta(meta: Omit<ScreenMeta, "type">): Promise<void> {
    this.lastMeta = meta;
    await this.publishDataPacket({ type: "screen-meta", ...meta });
  }

  private async publishDataPacket(obj: unknown): Promise<void> {
    if (!this.room) return;
    try {
      await this.room.localParticipant.publishData(new TextEncoder().encode(JSON.stringify(obj)), { reliable: true });
    } catch {
      /* sem sala ou sem data channel — best-effort */
    }
  }

  /**
   * Liga a câmera: publica o vídeo local no SFU (mesma sala de tela,
   * mesmo token de publicação da tela). Devolve o MediaStream local
   * para a prévia. Sem SFU configurado, quem chama avisa — não há
   * caminho P2P para a câmera (o ontrack P2P não distingue vídeo de
   * câmera de vídeo de tela).
   */
  async startVideo(opts?: { hardware?: boolean }): Promise<MediaStream> {
    if (!this.room) throw new Error("Sala LiveKit não conectada.");
    if (!this.publish) throw new Error("Sem permissão de publicação nesta sala.");
    // Câmera nunca em AV1: junto com a tela, seriam dois encoders pesados.
    const codec = await pickScreenCodec(
      { width: 1280, height: 720, fps: 30, bitrate: 1_700_000 },
      { hardware: opts?.hardware, allowAv1: false },
    );
    this.seedBitrate(1_100_000);
    const pub = await this.room.localParticipant.setCameraEnabled(
      true,
      { resolution: VideoPresets.h720, frameRate: 30, facingMode: "user" },
      { videoCodec: codec, simulcast: true, videoEncoding: { maxBitrate: 1_700_000, maxFramerate: 30 } },
    );
    this.cameraPublication = pub ?? null;
    const track = pub?.track;
    if (!track) throw new Error("Não foi possível ligar a câmera no SFU.");
    return new MediaStream([track.mediaStreamTrack]);
  }

  /** Desliga a câmera, mas continua na sala. */
  async stopVideo(): Promise<void> {
    if (!this.room) return;
    // Despublica em vez de setCameraEnabled(false), que só silencia a
    // faixa: quem assiste ficava com o último quadro congelado.
    const track = this.cameraPublication?.track;
    this.cameraPublication = null;
    try {
      if (track) await this.room.localParticipant.unpublishTrack(track, true);
      else await this.room.localParticipant.setCameraEnabled(false);
    } catch {
      /* já desligada */
    }
  }

  /** Para de transmitir, mas continua na sala (para assistir aos outros). */
  async stopShare(): Promise<void> {
    if (!this.room) return;
    try {
      await this.room.localParticipant.setScreenShareEnabled(false);
    } catch {
      /* já parado */
    }
    this.screenPublication = null;
  }

  /** Sai da sala de tela do SFU. */
  async disconnect(): Promise<void> {
    if (!this.room) return;
    const lk = this.room;
    this.room = null;
    this.roomName = null;
    this.publish = false;
    this.screenPublication = null;
    this.cameraPublication = null;
    this.remoteCameras.clear();
    try {
      await lk.disconnect();
    } catch {
      /* já desconectado */
    }
  }
}
