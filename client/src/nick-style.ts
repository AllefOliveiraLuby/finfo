// Estilo de nick estilo xat — extraído de App.tsx (1.0.9, lista de membros).
//
// A MESMA lógica que o chat usa para renderizar o nome com glow/cor/
// gradiente/onda/bandeira/gema (Nameglow, Namecolor, Namegrad, Namewave,
// Nameflag, Ruby/Jewel). Não duplique: importe daqui — App.tsx
// (StyledName, Estúdio de Nick) e name-themes.tsx (MemberName) usam este
// módulo, e o trabalhador do redesign vai usá-lo no chat.
import type { CSSProperties } from "react";

// ---------------------------------------------------------------------------
// Nick estilo xat: o nome de exibição carrega a combinação —
// "Nick (glow#0#grad#...#r90#o1) (hat#Ekr)". parseNickCode transforma o
// código salvo no perfil em estilo CSS de verdade (brilho, cor sólida,
// gradiente, onda Namewave) + chapéu/peão para o avatar.
// ---------------------------------------------------------------------------
export type NickStyle = {
  glow: string | null;
  textColor: string | null;
  grad: string[] | null;
  gradAngle: number;
  wave: string;
  waveSpeed: string;
  flag: string | null;
  jewel: string[] | null;
  hatBase: string | null;
  hatColor: string | null;
  hatPawn: string | null;
  everyPrefix: string | null;
};

// Cores das bandeiras mais usadas no Nameflag (textura do nome). Países sem
// entrada usam listras genéricas; o código de 2 letras segue a wiki do xat.
export const FLAG_COLORS: Record<string, string[]> = {
  br: ["#009739", "#fedf00", "#012169"],
  gb: ["#012169", "#ffffff", "#c8102e"],
  au: ["#012169", "#ffffff", "#e4002b"],
  so: ["#4189dd", "#ffffff"],
  us: ["#b22234", "#ffffff", "#3c3b6e"],
  lc: ["#0072c6", "#fcd116", "#000000", "#ffffff"],
  pt: ["#046a38", "#da291c", "#ffe900"],
  es: ["#aa151b", "#f1bf00", "#aa151b"],
  fr: ["#0055a4", "#ffffff", "#ef4135"],
  de: ["#000000", "#dd0000", "#ffcc00"],
  it: ["#009246", "#ffffff", "#ce2b37"],
  ar: ["#74acdf", "#ffffff", "#f6b40e"],
  mx: ["#006847", "#ffffff", "#ce1126"],
  nfl: ["#013369", "#d50a0a", "#ffffff"],
  x: ["#111111", "#f43f5e", "#111111"],
};

export function resolveXatColor(token: string): string | null {
  const t = token.trim().toLowerCase();
  if (!t || t === "0") return null;
  if (/^[0-9a-f]{6}$/.test(t)) return `#${t}`;
  if (/^[0-9a-f]{3}$/.test(t)) return `#${t.split("").map((c) => c + c).join("")}`;
  // Letter mixes: r/g/b averaged, w = white, each + lightens, each - darkens.
  let r = 0, g = 0, b = 0, n = 0, plus = 0, minus = 0, has = false;
  for (const ch of t) {
    if (ch === "r") { r += 255; n += 1; has = true; }
    else if (ch === "g") { g += 255; n += 1; has = true; }
    else if (ch === "b") { b += 255; n += 1; has = true; }
    else if (ch === "w") { r += 255; g += 255; b += 255; n += 1; has = true; }
    else if (ch === "+") plus += 1;
    else if (ch === "-") minus += 1;
  }
  if (!has) return null;
  const avg = (v: number) => Math.round(v / n);
  let cr = avg(r), cg = avg(g), cb = avg(b);
  for (let i = 0; i < plus; i += 1) { cr += Math.round((255 - cr) / 3); cg += Math.round((255 - cg) / 3); cb += Math.round((255 - cb) / 3); }
  for (let i = 0; i < minus; i += 1) { cr = Math.round(cr * 0.7); cg = Math.round(cg * 0.7); cb = Math.round(cb * 0.7); }
  return `rgb(${cr}, ${cg}, ${cb})`;
}

export function parseNickCode(code: string | null | undefined): NickStyle {
  const out: NickStyle = { glow: null, textColor: null, grad: null, gradAngle: 90, wave: "", waveSpeed: "", flag: null, jewel: null, hatBase: null, hatColor: null, hatPawn: null, everyPrefix: null };
  if (!code) return out;
  for (const match of code.matchAll(/\((glow|hat)(#[^()]*)?\)/gi)) {
    const base = (match[1] ?? "").toLowerCase();
    const parts = `${base}${match[2] ?? ""}`.split("#").map((s) => s.trim());
    if (base === "glow") {
      out.glow = resolveXatColor(parts[1] ?? "");
      const second = (parts[2] ?? "").toLowerCase();
      if (second === "flag") {
        // (glow#GLOW#flag#xx#efeitos) ou (glow#GLOW#flag#jewel#COR)
        const third = (parts[3] ?? "").toLowerCase();
        if (third === "jewel") {
          const colors: string[] = [];
          for (const seg of parts.slice(4)) {
            const c = resolveXatColor(seg);
            if (c) colors.push(c);
          }
          out.jewel = colors.length > 0 ? colors : ["#ffffff"];
          out.flag = "x";
        } else {
          out.flag = third || "br";
        }
      } else if (second === "jewel") {
        // Ruby/Jewel: (glow#GLOW#jewel#COR1#COR2#efeitos)
        const colors: string[] = [];
        for (const seg of parts.slice(3)) {
          const s = seg.trim().toLowerCase();
          if (/^[refducg][0-9]*$/.test(s) && !/^[0-9a-f]{3,6}$/.test(s)) continue; // efeitos, não cores
          const c = resolveXatColor(s);
          if (c) colors.push(c);
        }
        out.jewel = colors.length > 0 ? colors : ["#e11d48"];
      } else if (second === "grad") {
        const colors: string[] = [];
        for (const seg of parts.slice(3)) {
          const s = seg.trim().toLowerCase();
          const rot = /^r(-?\d+)$/.exec(s);
          if (rot) { out.gradAngle = Number(rot[1]); continue; }
          if (/^o[0-3]$/.test(s)) { out.wave = s; continue; }
          if (/^f[134]$/.test(s)) { out.waveSpeed = s; continue; }
          if (/^s\d+$/.test(s)) continue;
          const c = resolveXatColor(s);
          if (c) colors.push(c);
        }
        if (colors.length > 0) out.grad = colors;
      } else if (second) {
        out.textColor = resolveXatColor(second);
      }
    } else if (base === "hat") {
      const segs = parts.slice(1);
      const first = segs[0] ?? "";
      if (first.length === 3 && /^e/i.test(first)) {
        out.everyPrefix = first;
        out.hatBase = first.slice(2) || "h";
      } else if (first.toLowerCase() === "e") {
        out.hatBase = "e";
      } else {
        out.hatBase = first || "h";
      }
      for (const seg of segs.slice(1)) {
        const s = seg.trim();
        if (/^[0-9a-f]{6}$/i.test(s)) out.hatColor = `#${s.toLowerCase()}`;
        else if (s) out.hatPawn = s.toLowerCase();
      }
    }
  }
  return out;
}

export function nickCss(style: NickStyle): { style: CSSProperties; className: string } {
  const css: CSSProperties = {};
  let className = "";
  if (style.jewel && style.jewel.length > 0) {
    // Gema facetada: gradiente cônico repetido nas cores da gema, girando.
    const cols = style.jewel;
    const facets = [...cols, ...cols.map((c) => c), "#ffffff", ...cols].join(", ");
    css.backgroundImage = `conic-gradient(from 20deg, ${facets})`;
    className = "nick-jewel";
    if (style.glow) css.filter = `drop-shadow(0 0 5px ${style.glow}) drop-shadow(0 0 12px ${style.glow})`;
    return { style: css, className };
  }
  if (style.flag) {
    const cols = FLAG_COLORS[style.flag.toLowerCase()] ?? ["#38bdf8", "#ffffff", "#f43f5e"];
    css.backgroundImage = `linear-gradient(100deg, ${[...cols, cols[0] ?? "#fff"].join(", ")})`;
    className = "nick-flag";
    if (style.glow) css.filter = `drop-shadow(0 0 5px ${style.glow}) drop-shadow(0 0 12px ${style.glow})`;
    return { style: css, className };
  }
  if (style.grad && style.grad.length > 0) {
    const colors = style.grad.length === 1 ? [style.grad[0] ?? "#fff", style.grad[0] ?? "#fff"] : style.grad;
    // Com Namewave, o xat corta o ângulo do gradiente para −45°…+45°.
    const angle = style.wave && style.wave !== "o0" ? Math.max(-45, Math.min(45, style.gradAngle)) : style.gradAngle;
    css.backgroundImage = `linear-gradient(${angle}deg, ${colors.join(", ")})`;
    css.WebkitBackgroundClip = "text";
    css.backgroundClip = "text";
    css.color = "transparent";
    if (style.wave && style.wave !== "o0") {
      className = "nick-wave";
      css.backgroundSize = "220% 100%";
      css.animationDuration = style.waveSpeed === "f1" ? "1s" : style.waveSpeed === "f3" ? "2s" : "4s";
    }
    if (style.glow) css.filter = `drop-shadow(0 0 5px ${style.glow}) drop-shadow(0 0 12px ${style.glow})`;
  } else {
    if (style.textColor) css.color = style.textColor;
    if (style.glow) css.textShadow = `0 0 6px ${style.glow}, 0 0 14px ${style.glow}, 0 0 22px ${style.glow}`;
  }
  return { style: css, className };
}
