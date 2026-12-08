// Temas de nome na lista de membros e no cartão de perfil (FinFo 1.0.9).
//
// O QUE É ISTO
// O chat já renderizava o nome com os powers de nome (Nameglow, Namecolor,
// Namegrad, Namewave, Nameflag, Ruby/Jewel) através de `StyledName` em
// App.tsx. Este módulo expõe o MESMO efeito para os outros lugares onde o
// nome aparece — lista de membros e cartão de perfil — sem duplicar a
// lógica: o parsing do código de nick e o CSS vêm de `./nick-style`
// (parseNickCode/nickCss), que é o código exato que o chat usa.
//
// COMO USAR
//   import { MemberName } from "./name-themes";
//   <MemberName
//     user={{
//       name: displayName,
//       nickCode: isSelf ? profile.nickCode : null,
//       magic: member.magic,
//       highestRoleColor: member.highestRoleColor ?? null,
//       tagColor: highestRole?.color ?? null,
//       isSupreme: group.isSupreme,
//       lifetimeActive: true,
//     }}
//     className="block text-xs font-bold truncate"
//   />
//
// PRECEDÊNCIA DO NOME (a mesma do chat, do mais forte ao mais fraco):
//   1. Código de nick (nickCode) com efeito — glow/cor/gradiente/onda/
//      bandeira/gema. Hoje o servidor só manda o nickCode do próprio
//      usuário (profile.nickCode); os outros membros ainda não trazem
//      nickCode no loadState, então para eles vale o passo 2.
//   2. Power equipado (magic) — classe magic-neon/magic-gold/etc.
//   3. Cor do cargo mais alto (highestRoleColor do servidor, ou a cor da
//      primeira tag do membro) — aplicada como cor do texto.
//   4. Sem nada: cor padrão do tema.
//
// O trabalhador do redesign aplica este mesmo helper no chat (em vez de
// StyledName) — a API é só `MemberName({ user, className })`.
import type { CSSProperties } from "react";
import { nickCss, parseNickCode } from "./nick-style";
import { NameplateFrame } from "./banner-shop";

// Hex das cores de cargo. O servidor manda a cor da tag como NOME
// ("sky", "rose"... — o mesmo vocabulário de TAG_STYLES em App.tsx);
// quando o servidor passar a mandar hex direto (highestRoleColor), o hex
// é usado como está (ver roleColorHex).
export const TAG_COLOR_HEX: Record<string, string> = {
  emerald: "#34d399",
  sky: "#38bdf8",
  amber: "#fbbf24",
  rose: "#fb7185",
  purple: "#c084fc",
};

/** Normaliza cor de cargo para hex: aceita "#rrggbb" ou nome ("sky"). */
export function roleColorHex(color: string | null | undefined): string | null {
  if (!color) return null;
  const c = color.trim();
  if (!c) return null;
  if (/^#[0-9a-f]{3,6}$/i.test(c)) return c;
  return TAG_COLOR_HEX[c.toLowerCase()] ?? null;
}

export type RoleTag = {
  id: string;
  name: string;
  color: string;
  /** Separar por cargo na lista (Discord: "hoist"). Vem do servidor em
      group.roles[].hoist; nas tags legadas o campo não existe. */
  hoist?: boolean | null;
};

export type MemberWithTags = {
  tagIds: string[];
  /** Cor hex do cargo mais alto, quando o servidor mandar. */
  highestRoleColor?: string | null;
  roleColor?: string | null;
};

/** Cargo mais alto do membro: a primeira tag dele na ordem de group.tags.
    Para os cargos de verdade (group.roles, já ordenados por position),
    App.tsx usa o mesmo critério direto em roles — esta função fica para
    o fallback pelas tags legadas. */
export function highestRoleOf<T extends { tagIds: string[] }>(member: T, tags: RoleTag[]): RoleTag | null {
  for (const t of tags) {
    if (member.tagIds.includes(t.id)) return t;
  }
  return null;
}

/** Id do cargo VIP universal (1.0.14, `tag-vip-<grupo>`): todo mundo tem
    VIP, então ele não pode pintar o nome — senão todos os nomes ficam
    âmbar. O selo VIP continua aparecendo; só a cor do nome o ignora. */
export function isVipRoleId(roleId: string | null | undefined): boolean {
  return !!roleId && roleId.startsWith("tag-vip-");
}

/** Cor do cargo mais alto do membro, ignorando o VIP: primeiro cargo em
    `roles` (ordem de posição, o mais alto primeiro) que o membro tem e
    não é VIP; senão, a primeira tag não-VIP. */
export function highestNonVipRoleColor(
  member: { roleIds: string[]; tagIds: string[] },
  roles: { id: string; color: string | null }[] | undefined | null,
  tags: RoleTag[] | undefined | null,
): string | null {
  for (const r of roles ?? []) {
    if (!isVipRoleId(r.id) && member.roleIds.includes(r.id)) return r.color;
  }
  for (const t of tags ?? []) {
    if (!isVipRoleId(t.id) && member.tagIds.includes(t.id)) return t.color;
  }
  return null;
}

/** Cor do nome pelo cargo mais alto: highestRoleColor/roleColor do servidor
    primeiro; senão, a cor (hex) da primeira tag do membro. */
export function memberRoleColorHex(member: MemberWithTags, tags: RoleTag[]): string | null {
  const direct = roleColorHex(member.highestRoleColor ?? member.roleColor ?? null);
  if (direct) return direct;
  const role = highestRoleOf(member, tags);
  return role ? roleColorHex(role.color) : null;
}

// Espelho de NAME_CLASSES + MAGICS.previewClass em App.tsx (classe do
// power equipado). Mantido aqui para MemberName não importar de App.tsx
// (import circular).
const MAGIC_NAME_CLASSES: Record<string, string> = {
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
  // IDs de MAGICS (App.tsx): o fallback de magicNameClass.
  gold: "magic-gold",
  crimson: "magic-crimson",
  emerald: "magic-emerald",
  voicehd: "magic-neon",
  dragon: "magic-gold",
};

/** Mesma regra de magicNameClass em App.tsx: sem power, Grupo Supremo
    doura o nome; sem lifetime e fora do Supremo, o power não colore. */
function magicNameClassOf(user: MemberNameUser): string {
  if (!user.magic) return user.isSupreme ? "magic-gold" : "";
  if (!user.lifetimeActive && !user.isSupreme) return "";
  return MAGIC_NAME_CLASSES[user.magic] ?? "";
}

export type MemberNameUser = {
  name: string;
  /** Código de nick "(glow#...)" — hoje só o próprio usuário tem. */
  nickCode?: string | null;
  /** Power equipado (member.magic). */
  magic?: string | null;
  /** Cor hex do cargo mais alto (servidor, quando existir). */
  highestRoleColor?: string | null;
  roleColor?: string | null;
  /** Nome da cor da primeira tag ("sky", "rose"...), fallback. */
  tagColor?: string | null;
  /** Banner equipado do usuário (Nameplate, 1.0.15): vira a moldura/
      fundo decorativo ao redor do nome; null sem banner. */
  bannerUrl?: string | null;
  isSupreme?: boolean;
  lifetimeActive?: boolean;
};

/** Nome com tema: glow/cor/gradiente do nick, senão classe do power
    equipado, senão cor do cargo mais alto. Mesma precedência do chat.
    Nameplate (1.0.15): o banner equipado envolve o nome nos dois
    caminhos — sem banner, o nome aparece normal. */
export function MemberName({ user, className, frameClassName }: { user: MemberNameUser; className?: string; frameClassName?: string }) {
  const st = parseNickCode(user.nickCode);
  const hasFx = !!(st.glow || st.textColor || st.grad || st.flag || st.jewel);
  if (hasFx) {
    const { style, className: fxCls } = nickCss(st);
    return (
      <NameplateFrame banner={user.bannerUrl} className={frameClassName}>
        <span className={`${fxCls} ${className ?? ""}`} style={style}>
          {user.name}
        </span>
      </NameplateFrame>
    );
  }
  const magicCls = magicNameClassOf(user);
  // A classe do power já colore o nome; a cor do cargo só entra quando não
  // há tema de nome. (No Grupo Supremo o magic vale mesmo sem lifetime.)
  const style: CSSProperties = {};
  if (!magicCls) {
    const roleHex = roleColorHex(user.highestRoleColor ?? user.roleColor ?? null) ?? roleColorHex(user.tagColor);
    if (roleHex) style.color = roleHex;
  }
  return (
    <NameplateFrame banner={user.bannerUrl} className={frameClassName}>
      <span className={`${magicCls} ${className ?? ""}`} style={style}>
        {user.name}
      </span>
    </NameplateFrame>
  );
}
