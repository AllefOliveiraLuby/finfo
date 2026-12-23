// Tema e cor de destaque. A escolha é de cada aparelho (localStorage): o
// setTheme do servidor é um só para o app inteiro e mudaria a tela de todos.
// As cores de cada tema ficam em theme.css; aqui só se diz qual vale.

export type ThemeBase = "escuro" | "meia-noite" | "claro";
export interface ThemePref {
  base: ThemeBase;
  accent: string;
}

export const DEFAULT_ACCENT = "#5865f2";
export const THEMES: { id: ThemeBase; label: string; colors: { rail: string; side: string; chat: string; field: string; text: string } }[] = [
  { id: "escuro", label: "Escuro padrão", colors: { rail: "#1e1f22", side: "#2b2d31", chat: "#313338", field: "#383a40", text: "#949ba4" } },
  { id: "meia-noite", label: "Meia-noite", colors: { rail: "#000000", side: "#0a0a0c", chat: "#000000", field: "#17181b", text: "#8e949d" } },
  { id: "claro", label: "Claro", colors: { rail: "#e3e5e8", side: "#f2f3f5", chat: "#ffffff", field: "#ebedef", text: "#5c5e66" } },
];
export const ACCENTS: { label: string; color: string }[] = [
  { label: "Blurple", color: DEFAULT_ACCENT },
  { label: "Rosa neon", color: "#ff2e93" },
  { label: "Verde floresta", color: "#2d7d46" },
  { label: "Roxo meia-noite", color: "#6b3fc9" },
  { label: "Laranja pôr do sol", color: "#f2662b" },
];

export const isHexColor = (v: string): boolean => /^#[0-9a-f]{6}$/i.test(v);

/** Preto ou branco, o que tiver mais contraste em cima da cor. */
export function inkFor(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? "#111214" : "#ffffff";
}

const KEY = "finfo_tema";

export function readTheme(): ThemePref {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<ThemePref>;
    return {
      base: THEMES.find((t) => t.id === v.base)?.id ?? "escuro",
      accent: typeof v.accent === "string" && isHexColor(v.accent) ? v.accent.toLowerCase() : DEFAULT_ACCENT,
    };
  } catch {
    return { base: "escuro", accent: DEFAULT_ACCENT };
  }
}

export function applyTheme({ base, accent }: ThemePref): void {
  const root = document.documentElement;
  root.dataset.tema = base;
  root.style.setProperty("--accent", accent);
  root.style.setProperty("--accent-ink", inkFor(accent));
  const rail = THEMES.find((t) => t.id === base)?.colors.rail;
  if (rail) document.querySelector('meta[name="theme-color"]')?.setAttribute("content", rail);
}

export function saveTheme(pref: ThemePref): void {
  applyTheme(pref);
  try {
    localStorage.setItem(KEY, JSON.stringify(pref));
  } catch {
    /* armazenamento indisponível: vale só até fechar o app */
  }
}

/** Antes do primeiro desenho; outra janela aberta do app acompanha a troca. */
export function installTheme(): void {
  applyTheme(readTheme());
  window.addEventListener("storage", (e) => {
    if (e.key === KEY) applyTheme(readTheme());
  });
}
