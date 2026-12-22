// Fica fora de livekit.ts para perguntar se há SFU sem carregar o SDK dele
// (632 KB), que só entra na memória em chamada ou transmissão.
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
