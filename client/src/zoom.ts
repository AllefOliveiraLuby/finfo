// Zoom da interface — Ctrl + / Ctrl - / Ctrl 0 (pedido do Allef,
// 2026-12-15), igual ao Discord/navegador.
//
// Mecanismo: propriedade CSS `zoom` no <html>. O layout do FinFo é
// quase todo em px (Tailwind com --text-* em px), então mexer só no
// font-size da raiz não escalaria a interface; `zoom` escala tudo
// (texto, painéis, ícones) como o zoom nativo do navegador.
// Suporte: Chromium/Edge/Electron sempre; Firefox 126+ também.
//
// Por que no cliente e não no Electron (webContents.setZoomFactor):
// o app de desktop carrega ESTE mesmo cliente da URL hospedada, então
// o zoom aqui vale no site e no app instalado sem precisar de .exe
// novo. O main do Electron só remove os atalhos de zoom do menu
// padrão (roles zoomIn/zoomOut/resetZoom) para não aplicar zoom duas
// vezes — ver desktop-electron/main.js.
//
// Persistência: localStorage `finfo_zoom_level` (por navegador/app,
// igual à preferência de zoom por site do Chrome). Indicador: toast
// temporário com a porcentagem, em tamanho constante (zoom inverso).

const STORAGE_KEY = "finfo_zoom_level";

/** Degraus iguais aos do Chrome. */
export const ZOOM_STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2] as const;

let current = 1;
let indicator: HTMLDivElement | null = null;
let indicatorTimer: number | undefined;

function clampToStep(value: number): number {
  let best: number = ZOOM_STEPS[0];
  for (const step of ZOOM_STEPS) {
    if (Math.abs(step - value) < Math.abs(best - value)) best = step;
  }
  return best;
}

function readStored(): number {
  try {
    const raw = Number(localStorage.getItem(STORAGE_KEY));
    if (Number.isFinite(raw) && raw > 0) return clampToStep(raw);
  } catch {
    /* armazenamento indisponível: zoom só nesta sessão */
  }
  return 1;
}

function apply(level: number, announce: boolean): void {
  current = clampToStep(level);
  document.documentElement.style.zoom = String(current);
  try {
    if (current === 1) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, String(current));
  } catch {
    /* idem */
  }
  if (announce) showIndicator();
}

function showIndicator(): void {
  if (!indicator) {
    indicator = document.createElement("div");
    indicator.setAttribute("role", "status");
    indicator.setAttribute("aria-live", "polite");
    indicator.style.cssText = [
      "position:fixed",
      "top:16px",
      "left:50%",
      "transform:translateX(-50%)",
      "z-index:2147483647",
      "padding:8px 16px",
      "border-radius:999px",
      "background:rgba(30,31,34,.92)",
      "border:1px solid #232428",
      "color:#dbdee1",
      "font:600 14px 'gg sans',system-ui,sans-serif",
      "pointer-events:none",
      "opacity:0",
      "transition:opacity .15s ease",
      "box-shadow:0 8px 24px rgba(0,0,0,.45)",
    ].join(";");
    document.body.appendChild(indicator);
  }
  indicator.textContent = `Zoom ${Math.round(current * 100)}%`;
  // Tamanho constante: compensa o zoom da raiz.
  indicator.style.zoom = String(1 / current);
  indicator.style.opacity = "1";
  window.clearTimeout(indicatorTimer);
  indicatorTimer = window.setTimeout(() => {
    if (indicator) indicator.style.opacity = "0";
  }, 1200);
}

function step(direction: 1 | -1): void {
  const idx = ZOOM_STEPS.indexOf(current as (typeof ZOOM_STEPS)[number]);
  const next = ZOOM_STEPS[Math.min(ZOOM_STEPS.length - 1, Math.max(0, idx + direction))] ?? 1;
  // Mesmo no limite, mostra o indicador (feedback de que o atalho vale).
  apply(next, true);
}

/**
 * Instala o zoom: aplica o nível salvo já (antes do primeiro paint do
 * React, para não piscar) e escuta Ctrl/Cmd +/−/0 e Ctrl+roda.
 * Chamar uma vez, no main.tsx.
 */
export function installZoom(): void {
  apply(readStored(), false);

  window.addEventListener(
    "keydown",
    (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key;
      if (key === "+" || key === "=" || e.code === "NumpadAdd") {
        e.preventDefault();
        step(1);
      } else if (key === "-" || key === "_" || e.code === "NumpadSubtract") {
        e.preventDefault();
        step(-1);
      } else if (key === "0" || e.code === "Numpad0") {
        e.preventDefault();
        apply(1, true);
      }
    },
    { capture: true },
  );

  // Ctrl+roda (e pinça de trackpad, que o Chromium entrega como
  // Ctrl+wheel): sem isto o navegador aplicaria o zoom nativo POR
  // CIMA do nosso e os dois se multiplicariam. Acumula o delta para
  // um degrau por gesto, não um por evento.
  let wheelAcc = 0;
  window.addEventListener(
    "wheel",
    (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      wheelAcc += e.deltaY;
      if (wheelAcc <= -50) {
        wheelAcc = 0;
        step(1);
      } else if (wheelAcc >= 50) {
        wheelAcc = 0;
        step(-1);
      }
    },
    { passive: false, capture: true },
  );
}
