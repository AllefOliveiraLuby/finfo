// Avatares padrão do FinFo: SVGs leves empacotados no cliente (viram
// assets do build em client/dist/assets/), sem depender de link externo.
// O valor salvo no perfil é "default:<id>" — o servidor só aceita os ids
// desta lista, e o cliente resolve para a URL do asset com resolveAvatarUrl.
import gamepadUrl from "./avatars/gamepad.svg";
import crownUrl from "./avatars/crown.svg";
import robotUrl from "./avatars/robot.svg";
import skullUrl from "./avatars/skull.svg";
import dragonUrl from "./avatars/dragon.svg";
import catUrl from "./avatars/cat.svg";
import ninjaUrl from "./avatars/ninja.svg";
import starUrl from "./avatars/star.svg";
import rocketUrl from "./avatars/rocket.svg";
import ghostUrl from "./avatars/ghost.svg";

export type DefaultAvatar = { id: string; label: string; icon: string; url: string };

export const DEFAULT_AVATARS: DefaultAvatar[] = [
  { id: "gamepad", label: "Controle", icon: "🎮", url: gamepadUrl },
  { id: "crown", label: "Coroa", icon: "👑", url: crownUrl },
  { id: "robot", label: "Robô", icon: "🤖", url: robotUrl },
  { id: "skull", label: "Caveira", icon: "💀", url: skullUrl },
  { id: "dragon", label: "Dragão", icon: "🐉", url: dragonUrl },
  { id: "cat", label: "Gato", icon: "🐱", url: catUrl },
  { id: "ninja", label: "Ninja", icon: "🥷", url: ninjaUrl },
  { id: "star", label: "Estrela", icon: "⭐", url: starUrl },
  { id: "rocket", label: "Foguete", icon: "🚀", url: rocketUrl },
  { id: "ghost", label: "Fantasma", icon: "👻", url: ghostUrl },
];

export const DEFAULT_AVATAR_PREFIX = "default:";

export const DEFAULT_AVATAR_IDS: ReadonlySet<string> = new Set(DEFAULT_AVATARS.map((a) => a.id));

export function isDefaultAvatar(value: string | null | undefined): boolean {
  return (
    typeof value === "string" &&
    value.startsWith(DEFAULT_AVATAR_PREFIX) &&
    DEFAULT_AVATAR_IDS.has(value.slice(DEFAULT_AVATAR_PREFIX.length))
  );
}

export function defaultAvatarLabel(value: string | null | undefined): string | null {
  if (!isDefaultAvatar(value)) return null;
  return DEFAULT_AVATARS.find((a) => a.id === (value as string).slice(DEFAULT_AVATAR_PREFIX.length))?.label ?? null;
}

/** Converte o valor salvo no perfil para uma URL usável em <img>.
 *  "default:<id>" vira o asset empacotado; data URL e link http(s)
 *  passam direto; valor vazio ou chave desconhecida vira null. */
export function resolveAvatarUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  if (value.startsWith(DEFAULT_AVATAR_PREFIX)) {
    const found = DEFAULT_AVATARS.find((a) => a.id === value.slice(DEFAULT_AVATAR_PREFIX.length));
    return found ? found.url : null;
  }
  return value;
}

/** Avatar padrão determinístico por usuário (1.0.15): quem não tem foto
 *  exibe um dos 10 avatares padrão, sempre o mesmo para o mesmo id
 *  (hash djb2 sobre o id da conta). O usuário pode trocar depois em
 *  Minha Conta pelo AvatarPicker — isto é só o fallback visual. */
export function defaultAvatarForUser(userId: string | null | undefined): DefaultAvatar {
  let h = 5381;
  const s = userId ?? "";
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return DEFAULT_AVATARS[h % DEFAULT_AVATARS.length]!;
}

/** URL do avatar padrão determinístico por usuário (1.0.15). */
export function defaultAvatarUrlForUser(userId: string | null | undefined): string {
  return defaultAvatarForUser(userId).url;
}
