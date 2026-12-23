// Cor do nome: cargo mais alto (estilo Discord) + nameglow restaurado
// (1.1.4, grátis para todos, sem powers/loja): brilho colorido no nome,
// com combinações básicas — cor sólida, gradiente e onda animada.
// Estilo salvo por usuário como JSON em users.name_style:
//   { glow:"#hex"|null, color:"#hex"|null, grad:["#hex",...]|null, wave:bool }
// Sem estilo salvo, vale a cor do cargo, como antes.
import { useState } from "react";
import type { CSSProperties } from "react";

export function roleColorHex(color: string | null | undefined): string | null {
  if (!color) return null;
  const c = color.trim();
  if (!c) return null;
  if (/^#[0-9a-f]{3,6}$/i.test(c)) return c;
  return null;
}

/** Cor de nome como texto: no tema claro escurece até dar para ler. */
export const nameInk = (hex: string): string => `color-mix(in srgb, ${hex} var(--name-mix), var(--heading))`;

export function highestRoleColor(
  member: { roleIds: string[] },
  roles: { id: string; color: string | null }[] | undefined | null,
): string | null {
  for (const r of roles ?? []) {
    if (member.roleIds.includes(r.id)) return r.color;
  }
  return null;
}

export interface NameStyle {
  glow: string | null;
  color: string | null;
  grad: string[] | null;
  wave: boolean;
}

const HEX = /^#[0-9a-f]{6}$/i;

export function parseNameStyle(raw: string | null | undefined): NameStyle | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<NameStyle>;
    const glow = typeof v.glow === "string" && HEX.test(v.glow) ? v.glow : null;
    const color = typeof v.color === "string" && HEX.test(v.color) ? v.color : null;
    const grad =
      Array.isArray(v.grad) && v.grad.length >= 2 && v.grad.every((c) => typeof c === "string" && HEX.test(c))
        ? v.grad.slice(0, 6)
        : null;
    if (!glow && !color && !grad) return null;
    return { glow, color, grad, wave: !!v.wave };
  } catch {
    return null;
  }
}

export function nameStyleCss(style: NameStyle | null): CSSProperties {
  if (!style) return {};
  const css: CSSProperties = {};
  if (style.grad) {
    css.backgroundImage = `linear-gradient(90deg, ${style.grad.join(", ")})`;
    if (style.wave) {
      css.backgroundSize = "200% 100%";
      css.animation = "finfoNameWave 3s linear infinite";
    }
    css.WebkitBackgroundClip = "text";
    css.backgroundClip = "text";
    css.color = "transparent";
  } else if (style.color) {
    css.color = nameInk(style.color);
  }
  if (style.glow) {
    if (style.grad) css.filter = `drop-shadow(0 0 5px ${style.glow}) drop-shadow(0 0 12px ${style.glow})`;
    else css.textShadow = `0 0 6px ${style.glow}, 0 0 14px ${style.glow}`;
  }
  return css;
}

export type MemberNameUser = {
  name: string;
  highestRoleColor?: string | null;
  roleColor?: string | null;
  tagColor?: string | null;
  nameStyle?: string | null;
};

export function MemberName({ user, className }: { user: MemberNameUser; className?: string }) {
  const roleHex = roleColorHex(user.highestRoleColor ?? user.roleColor ?? null) ?? roleColorHex(user.tagColor);
  const style: CSSProperties = { ...(roleHex ? { color: nameInk(roleHex) } : {}), ...nameStyleCss(parseNameStyle(user.nameStyle)) };
  return (
    <span className={className} style={style}>
      {user.name}
    </span>
  );
}

export const NAMEGLOW_PRESETS: { name: string; emoji: string; style: NameStyle }[] = [
  { name: "Neon roxo", emoji: "💜", style: { glow: "#a855f7", color: "#e9d5ff", grad: null, wave: false } },
  { name: "Ouro real", emoji: "👑", style: { glow: "#b45f04", color: null, grad: ["#fff1df", "#f9d788", "#ffd65a", "#b45f04"], wave: false } },
  { name: "Arco-íris em onda", emoji: "🌈", style: { glow: null, color: null, grad: ["#ff0000", "#ff9900", "#ffee00", "#33cc33", "#3399ff", "#9933ff"], wave: true } },
  { name: "Neon cyber", emoji: "💠", style: { glow: "#00ffff", color: null, grad: ["#00f3ff", "#199aaf", "#7b2ff7"], wave: true } },
  { name: "Rubi carmesim", emoji: "🔥", style: { glow: "#8b0000", color: null, grad: ["#ff4b4b", "#ff9999", "#8b0000"], wave: false } },
  { name: "Gelo azul", emoji: "❄️", style: { glow: "#045fb4", color: null, grad: ["#0080ff", "#fefefe", "#0080ff"], wave: true } },
  { name: "Rosa choque", emoji: "🌸", style: { glow: "#ff1c8e", color: null, grad: ["#d791bf", "#e7bdd8", "#ff1c8e"], wave: true } },
  { name: "Galáxia roxa", emoji: "🟣", style: { glow: "#3b005c", color: null, grad: ["#7464ad", "#589ac9", "#00ffe7"], wave: true } },
  { name: "Esmeralda", emoji: "💚", style: { glow: "#006400", color: "#00ff7f", grad: null, wave: false } },
  { name: "Branco luminoso", emoji: "🤍", style: { glow: "#ffffff", color: "#ffffff", grad: null, wave: false } },
];

/** Editor do nameglow (Configurações > Perfil): presets + cores próprias. */
export function NameGlowEditor({
  displayName,
  value,
  onSave,
  saving,
}: {
  displayName: string;
  value: string | null;
  onSave: (nameStyleJson: string) => void;
  saving?: boolean;
}) {
  const current = parseNameStyle(value);
  const [glow, setGlow] = useState(current?.glow ?? "#a855f7");
  const [color, setColor] = useState(current?.color ?? "#ffffff");
  const [useGlow, setUseGlow] = useState(!!current?.glow);
  const [useColor, setUseColor] = useState(!!current?.color && !current?.grad);
  const draft: NameStyle = { glow: useGlow ? glow : null, color: useColor ? color : null, grad: null, wave: false };
  const save = (s: NameStyle | null) => onSave(s ? JSON.stringify(s) : "");
  return (
    <div className="space-y-2" aria-label="Nameglow do nome">
      <p className="text-xs font-semibold">✨ Nameglow (grátis) — brilho e cor do seu nome</p>
      <div className="rounded-xl border border-[var(--border)] bg-black/30 px-3 py-2">
        <span className="font-bold" style={nameStyleCss(current)}>{displayName}</span>
        <span className="text-[11px] text-[var(--dim)]"> — assim seu nome aparece no chat, membros, perfil e DM</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {NAMEGLOW_PRESETS.map((p) => (
          <button
            key={p.name}
            type="button"
            disabled={saving}
            onClick={() => save(p.style)}
            className="rounded-full border border-[var(--border)] bg-white/5 px-2.5 py-1 text-xs hover:bg-white/10"
            title={`Aplicar ${p.name}`}
          >
            {p.emoji} <span className="font-bold" style={nameStyleCss(p.style)}>{p.name}</span>
          </button>
        ))}
      </div>
      <div className="flex items-center gap-3 flex-wrap text-xs">
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={useGlow} onChange={(e) => setUseGlow(e.target.checked)} /> Brilho
          <input type="color" value={glow} onChange={(e) => { setGlow(e.target.value); setUseGlow(true); }} aria-label="Cor do brilho" className="w-8 h-6 rounded cursor-pointer bg-transparent" />
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={useColor} onChange={(e) => setUseColor(e.target.checked)} /> Cor do nome
          <input type="color" value={color} onChange={(e) => { setColor(e.target.value); setUseColor(true); }} aria-label="Cor do nome" className="w-8 h-6 rounded cursor-pointer bg-transparent" />
        </label>
        <span className="font-bold" style={nameStyleCss(draft)}>{displayName}</span>
        <button
          type="button"
          disabled={saving || (!useGlow && !useColor)}
          onClick={() => save(draft)}
          className="rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] font-semibold px-3 py-1.5 text-xs disabled:opacity-40"
        >
          {saving ? "Salvando…" : "Aplicar cores"}
        </button>
        {current && (
          <button type="button" disabled={saving} onClick={() => save(null)} className="rounded-xl bg-white/5 border border-[var(--border)] px-3 py-1.5 text-xs hover:bg-white/10">
            Remover nameglow
          </button>
        )}
      </div>
    </div>
  );
}
