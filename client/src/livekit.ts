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
// - Ordem de preferência: AV1 > VP9 > H265 > H264 > VP8 — mas só o que
//   ESTE navegador/GPU realmente codifica (a detecção é em tempo real).
//   H264 é o padrão de fato porque quase toda GPU tem encoder de hardware
//   para ele; VP8 é o último recurso (software, mais CPU).
// - O LiveKit usa SVC (VP9/AV1) ou simulcast (H264/VP8): ele publica
//   várias camadas e o SFU entrega a cada espectador a camada que cabe na
//   conexão dele. A estimativa de banda é TWCC/REMB em tempo real, e o
//   dynacast desliga camadas que ninguém está assistindo — é o que mantém
//   a transmissão leve.
// - A captura começa em 1080p30 com teto de 2,5 Mbps (a mesma escada do
//   P2P: 1080p30 → 360p10). No SFU a adaptação é feita pelo LiveKit; a
//   escada manual do P2P continua existindo como fallback.
// - Sem LiveKit configurado no servidor, nada disso roda: o cliente usa o
//   caminho P2P de antes, sem mudar nada para o usuário.
import {
  AudioPresets,
  ConnectionQuality,
  Room,
  RoomEvent,
  Track,
  VideoPresets,
  supportsAV1,
  supportsH265,
  supportsVP9,
  type LocalTrackPublication,
} from "livekit-client";

export type ScreenCodec = "av1" | "vp9" | "h265" | "h264" | "vp8";

/** Qualidade da transmissão Go Live (decisão do Allef, 2026-12-11):
 * todas as resoluções e fps liberados para todos, sem plano pago. O
 * seletor nunca oferece 4K. "source" = resolução nativa da fonte. */
export type StreamResolution = "480p" | "720p" | "1080p" | "1440p" | "source";
export type StreamFps = 15 | 30 | 60;
export type ScreenShareQuality = { resolution: StreamResolution; fps: StreamFps };

export const STREAM_QUALITY_PRESETS: Record<
  StreamResolution,
  { width: number; height: number; maxBitrate: number }
> = {
  "480p": { width: 854, height: 480, maxBitrate: 400_000 },
  "720p": { width: 1280, height: 720, maxBitrate: 1_200_000 },
  "1080p": { width: 1920, height: 1080, maxBitrate: 2_500_000 },
  "1440p": { width: 2560, height: 1440, maxBitrate: 4_000_000 },
  source: { width: 3840, height: 2160, maxBitrate: 6_000_000 },
};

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

/** Codec preferido NESTE navegador/GPU, do melhor para o mais compatível. */
export function pickScreenCodec(): ScreenCodec {
  try {
    if (supportsAV1()) return "av1";
    if (supportsVP9()) return "vp9";
    if (supportsH265()) return "h265";
  } catch {
    /* detecção indisponível: cai no H264 */
  }
  // H264 tem encoder de hardware em praticamente toda GPU (NVENC, Quick
  // Sync, AMF, VideoToolbox) — é o que não pesa na CPU.
  return "h264";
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
    const lk = new Room({
      adaptiveStream: true,
      dynacast: true,
      publishDefaults: { videoCodec: pickScreenCodec() },
    });
    lk.on(RoomEvent.TrackSubscribed, (track, pub, participant) => {
      // Câmera (1.0.12): vídeo de câmera vai para o seu próprio stream,
      // separado da tela — a grade da view de voz mostra um por pessoa.
      if (track.kind === Track.Kind.Video && pub.source === Track.Source.Camera) {
        const stream = this.remoteCameras.get(participant.identity) ?? new MediaStream();
        stream.addTrack(track.mediaStreamTrack);
        this.remoteCameras.set(participant.identity, stream);
        this.events.onRemoteCamera?.(participant.identity, stream);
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
          | { type: "screen-unwatch"; trackSid: string };
        if (!msg || typeof msg !== "object") return;
        if (msg.type === "screen-meta") {
          this.events.onScreenMeta?.(participant.identity, msg);
          return;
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
      this.room = null;
      this.roomName = null;
      this.publish = false;
      this.screenPublication = null;
      this.cameraPublication = null;
      this.remoteStreams.clear();
      this.remoteCameras.clear();
      this.pendingScreenAudio.clear();
      this.screenWatchers.clear();
    });
    await lk.connect(url, token);
    this.room = lk;
    this.roomName = room;
    this.publish = publish;
  }

  /**
   * Começa a transmitir: abre o seletor nativo de tela/janela/aba e publica
   * no SFU. Devolve o MediaStream local, para o palco mostrar a prévia.
   * O `onended` da faixa (usuário parou no seletor do sistema) é tratado por
   * quem chama, igual ao P2P. `opts.quality` escolhe a qualidade Go Live
   * (resolução/fps/bitrate) — padrão 720p/30; `opts.audio === false` desliga
   * o áudio do sistema.
   */
  async startShare(opts?: { quality?: ScreenShareQuality; audio?: boolean }): Promise<MediaStream> {
    if (!this.room) throw new Error("Sala LiveKit não conectada.");
    const codec = pickScreenCodec();
    const q = opts?.quality ?? { resolution: "720p", fps: 30 };
    const preset = STREAM_QUALITY_PRESETS[q.resolution];
    const maxBitrate = preset.maxBitrate;
    const maxFramerate = q.fps;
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
          opts?.audio === false
            ? false
            : ({
                echoCancellation: false,
                noiseSuppression: false,
                autoGainControl: false,
                channelCount: 2,
                // Igual ao Discord: exclui da captura loopback o áudio
                // produzido por esta página/app — a voz do canal (o
                // microfone de quem assiste tocando no PC de quem
                // transmite) NÃO entra na stream. Chrome 141+/
                // Electron 44 (Windows/macOS); onde não há suporte, a
                // constraint é ignorada sem quebrar a captura.
                restrictOwnAudio: true,
              } as MediaTrackConstraints),
        resolution:
          q.resolution === "source"
            ? VideoPresets.h2160
            : q.resolution === "1440p"
              ? VideoPresets.h1440
              : q.resolution === "1080p"
                ? VideoPresets.h1080
                : q.resolution === "480p"
                  ? VideoPresets.h540 // não existe h480 no livekit-client — h540 é o preset mais próximo; o teto de 400 kbps + applyConstraints (480p) limita de verdade
                  : VideoPresets.h720,
        contentHint: "motion",
      },
      {
        videoCodec: codec,
        // SVC (VP9/AV1) já manda camadas; simulcast só para H264/VP8.
        simulcast: codec === "h264" || codec === "vp8",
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
    const track = pub?.track;
    if (!track) throw new Error("Não foi possível publicar a tela no SFU.");
    return new MediaStream([track.mediaStreamTrack]);
  }

  /**
   * Troca a qualidade NO MEIO da transmissão, sem re-capturar: limita
   * a faixa de captura (`applyConstraints`) e o sender (`setParameters`
   * com teto de bitrate/fps). Sem re-captura, sem piscar o palco.
   */
  async setShareQuality(q: ScreenShareQuality): Promise<void> {
    const pub = this.screenPublication;
    const track = pub?.track;
    if (!track) return;
    const preset = STREAM_QUALITY_PRESETS[q.resolution];
    try {
      await track.mediaStreamTrack.applyConstraints({
        width: { max: preset.width },
        height: { max: preset.height },
        frameRate: { max: q.fps },
      });
    } catch {
      /* o navegador mantém a captura atual */
    }
    try {
      const sender = track.sender;
      if (sender) {
        const params = sender.getParameters();
        params.degradationPreference = "maintain-framerate";
        params.encodings = [
          {
            ...(params.encodings?.[0] ?? {}),
            maxBitrate: preset.maxBitrate,
            maxFramerate: q.fps,
          },
        ];
        await sender.setParameters(params);
      }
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
  async startVideo(): Promise<MediaStream> {
    if (!this.room) throw new Error("Sala LiveKit não conectada.");
    if (!this.publish) throw new Error("Sem permissão de publicação nesta sala.");
    const pub = await this.room.localParticipant.setCameraEnabled(
      true,
      {
        resolution: VideoPresets.h720,
        frameRate: 30,
        facingMode: "user",
      },
      {
        videoCodec: pickScreenCodec(),
        simulcast: true,
        videoEncoding: { maxBitrate: 1_700_000, maxFramerate: 30 },
      },
    );
    this.cameraPublication = pub ?? null;
    const track = pub?.track;
    if (!track) throw new Error("Não foi possível ligar a câmera no SFU.");
    return new MediaStream([track.mediaStreamTrack]);
  }

  /** Desliga a câmera, mas continua na sala. */
  async stopVideo(): Promise<void> {
    if (!this.room) return;
    try {
      await this.room.localParticipant.setCameraEnabled(false);
    } catch {
      /* já desligada */
    }
    this.cameraPublication = null;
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
