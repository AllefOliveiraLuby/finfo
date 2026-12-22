// O Chrome começa todo envio de vídeo a 300 kbps e sobe aos poucos: a tela
// chegava borrada por vários segundos. O valor inicial vale quando está na
// descrição do OUTRO lado (a resposta), que é de onde o Chrome lê os
// parâmetros de envio; na oferta local ele não tem efeito.

/** Marca a banda inicial do vídeo que nós enviamos, na descrição remota. */
export function withVideoStartBitrate(sdp: string, kbps: number): string {
  return sdp
    .split(/(?=^m=)/m)
    .map((section) => {
      // sendonly do outro lado é vídeo que recebemos.
      if (!section.startsWith("m=video") || /^a=(sendonly|inactive)/m.test(section)) return section;
      const codecs = [...section.matchAll(/^a=rtpmap:(\d+) (VP8|VP9|H264|H265|AV1)\//gim)].map((m) => m[1]);
      let out = section;
      for (const pt of codecs) {
        const fmtp = new RegExp(`^(a=fmtp:${pt} [^\\r\\n]*)`, "m");
        const hint = `x-google-start-bitrate=${kbps}`;
        if (fmtp.test(out)) out = out.replace(fmtp, (line) => (line.includes("x-google-start-bitrate") ? line : `${line};${hint}`));
        else out = out.replace(new RegExp(`^(a=rtpmap:${pt} [^\\r\\n]*)(\\r?\\n)`, "m"), `$1$2a=fmtp:${pt} ${hint}$2`);
      }
      return out;
    })
    .join("");
}

/** Banda inicial para um alvo de bitrate. O teto evita estourar conexões de
 * envio modestas no primeiro segundo e picotar a voz junto; acima dele o
 * próprio navegador sobe em seguida. */
export function startKbpsFor(bitrate: number): number {
  return Math.min(2500, Math.round((bitrate * 0.9) / 1000));
}
