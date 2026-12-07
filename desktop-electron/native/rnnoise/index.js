// Loader do addon RNNoise com degradação graciosa.
//
// O addon NÃO é construído neste pacote (decisão documentada em
// docs/finfo-voz-captura-nativas.md, Fase 0): sem o binário, `available` é
// false e o processamento de áudio continua sendo o do WebRTC (constraints
// echoCancellation/noiseSuppression/autoGainControl, já aplicadas em
// client/src/App.tsx). Nenhum chamador precisa checar existência de
// arquivo — só `available` / `getInfo()` / o erro de `processFrame()`.
"use strict";

let addon = null;
let loadError = null;
try {
  // eslint-disable-next-line global-require
  addon = require("./build/Release/rnnoise.node");
} catch (err) {
  loadError = err;
}

const available = Boolean(addon) && addon.isAvailable() === true;

module.exports = {
  /** true só quando o addon foi construído E a biblioteca está ligada. */
  available,

  /** { available, reason } — o motivo, quando indisponível. */
  getInfo() {
    if (addon) return addon.getInfo();
    return {
      available: false,
      reason: loadError
        ? `Addon não carregado: ${loadError.message}`
        : "Addon não construído (ver README.md)",
    };
  },

  /**
   * Processa um frame de áudio (Float32Array, 480 amostras = 10 ms a
   * 48 kHz) e devolve o frame limpo. Lança quando indisponível — o
   * chamador deve cair para o processamento do WebRTC.
   */
  processFrame(frame) {
    if (!available) {
      throw new Error(
        "RNNoise indisponível — usando o processamento do WebRTC (ver README.md).",
      );
    }
    return addon.processFrame(frame);
  },
};
