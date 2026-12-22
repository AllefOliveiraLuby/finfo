// Catálogo de banners animados (85 GIFs, 17 franquias × 5) — GRÁTIS
// para todos, sem loja/Coins/posse (restaurado na 1.1.4 a pedido do
// Allef; o resto dos powers continua fora). GIF parado no primeiro
// quadro, anima só no hover (PausedGif, comportamento aprovado).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import gifDragonballVideo2 from "./banners/dragonball-video-2.gif";
import gifDragonballVideo from "./banners/dragonball-video.gif";
import gifMarioVideo from "./banners/mario-video.gif";
import gifMortalkombatVideo from "./banners/mortalkombat-video.gif";
import gifVideoBomberman1 from "./banners/video-bomberman-1.gif";
import gifVideoBomberman2 from "./banners/video-bomberman-2.gif";
import gifVideoBomberman3 from "./banners/video-bomberman-3.gif";
import gifVideoBomberman4 from "./banners/video-bomberman-4.gif";
import gifVideoBomberman5 from "./banners/video-bomberman-5.gif";
import gifVideoCod1 from "./banners/video-cod-1.gif";
import gifVideoCod2 from "./banners/video-cod-2.gif";
import gifVideoCod3 from "./banners/video-cod-3.gif";
import gifVideoCod4 from "./banners/video-cod-4.gif";
import gifVideoCod5 from "./banners/video-cod-5.gif";
import gifVideoCs21 from "./banners/video-cs2-1.gif";
import gifVideoCs22 from "./banners/video-cs2-2.gif";
import gifVideoCs23 from "./banners/video-cs2-3.gif";
import gifVideoCs24 from "./banners/video-cs2-4.gif";
import gifVideoCs25 from "./banners/video-cs2-5.gif";
import gifVideoDiablo41 from "./banners/video-diablo4-1.gif";
import gifVideoDiablo42 from "./banners/video-diablo4-2.gif";
import gifVideoDiablo43 from "./banners/video-diablo4-3.gif";
import gifVideoDiablo44 from "./banners/video-diablo4-4.gif";
import gifVideoDiablo45 from "./banners/video-diablo4-5.gif";
import gifVideoDota21 from "./banners/video-dota2-1.gif";
import gifVideoDota22 from "./banners/video-dota2-2.gif";
import gifVideoDota23 from "./banners/video-dota2-3.gif";
import gifVideoDota24 from "./banners/video-dota2-4.gif";
import gifVideoDota25 from "./banners/video-dota2-5.gif";
import gifVideoDragonball2 from "./banners/video-dragonball-2.gif";
import gifVideoDragonball3 from "./banners/video-dragonball-3.gif";
import gifVideoDragonball5 from "./banners/video-dragonball-5.gif";
import gifVideoGta61 from "./banners/video-gta6-1.gif";
import gifVideoGta62 from "./banners/video-gta6-2.gif";
import gifVideoGta63 from "./banners/video-gta6-3.gif";
import gifVideoGta64 from "./banners/video-gta6-4.gif";
import gifVideoGta65 from "./banners/video-gta6-5.gif";
import gifVideoLol1 from "./banners/video-lol-1.gif";
import gifVideoLol2 from "./banners/video-lol-2.gif";
import gifVideoLol3 from "./banners/video-lol-3.gif";
import gifVideoLol4 from "./banners/video-lol-4.gif";
import gifVideoLol5 from "./banners/video-lol-5.gif";
import gifVideoMario1 from "./banners/video-mario-1.gif";
import gifVideoMario2 from "./banners/video-mario-2.gif";
import gifVideoMario4 from "./banners/video-mario-4.gif";
import gifVideoMario5 from "./banners/video-mario-5.gif";
import gifVideoMonsterhunter1 from "./banners/video-monsterhunter-1.gif";
import gifVideoMonsterhunter2 from "./banners/video-monsterhunter-2.gif";
import gifVideoMonsterhunter3 from "./banners/video-monsterhunter-3.gif";
import gifVideoMonsterhunter4 from "./banners/video-monsterhunter-4.gif";
import gifVideoMonsterhunter5 from "./banners/video-monsterhunter-5.gif";
import gifVideoMortalkombat1 from "./banners/video-mortalkombat-1.gif";
import gifVideoMortalkombat3 from "./banners/video-mortalkombat-3.gif";
import gifVideoMortalkombat4 from "./banners/video-mortalkombat-4.gif";
import gifVideoMortalkombat5 from "./banners/video-mortalkombat-5.gif";
import gifVideoMuonline1 from "./banners/video-muonline-1.gif";
import gifVideoMuonline2 from "./banners/video-muonline-2.gif";
import gifVideoMuonline3 from "./banners/video-muonline-3.gif";
import gifVideoMuonline4 from "./banners/video-muonline-4.gif";
import gifVideoMuonline5 from "./banners/video-muonline-5.gif";
import gifVideoNfs1 from "./banners/video-nfs-1.gif";
import gifVideoNfs2 from "./banners/video-nfs-2.gif";
import gifVideoNfs3 from "./banners/video-nfs-3.gif";
import gifVideoNfs4 from "./banners/video-nfs-4.gif";
import gifVideoNfs5 from "./banners/video-nfs-5.gif";
import gifVideoPoe21 from "./banners/video-poe2-1.gif";
import gifVideoPoe22 from "./banners/video-poe2-2.gif";
import gifVideoPoe23 from "./banners/video-poe2-3.gif";
import gifVideoPoe24 from "./banners/video-poe2-4.gif";
import gifVideoPoe25 from "./banners/video-poe2-5.gif";
import gifVideoPokemon1 from "./banners/video-pokemon-1.gif";
import gifVideoPokemon2 from "./banners/video-pokemon-2.gif";
import gifVideoPokemon3 from "./banners/video-pokemon-3.gif";
import gifVideoPokemon4 from "./banners/video-pokemon-4.gif";
import gifVideoPokemon5 from "./banners/video-pokemon-5.gif";
import gifVideoTibia1 from "./banners/video-tibia-1.gif";
import gifVideoTibia2 from "./banners/video-tibia-2.gif";
import gifVideoTibia3 from "./banners/video-tibia-3.gif";
import gifVideoTibia4 from "./banners/video-tibia-4.gif";
import gifVideoTibia5 from "./banners/video-tibia-5.gif";
import gifVideoValorant1 from "./banners/video-valorant-1.gif";
import gifVideoValorant2 from "./banners/video-valorant-2.gif";
import gifVideoValorant3 from "./banners/video-valorant-3.gif";
import gifVideoValorant4 from "./banners/video-valorant-4.gif";
import gifVideoValorant5 from "./banners/video-valorant-5.gif";

export type BannerCategory = "fps" | "moba" | "rpg" | "mmo" | "luta" | "corrida" | "outros";

export interface BannerFranchise {
  slug: string;
  name: string;
  genre: string;
  cat: BannerCategory;
}

export interface BannerCatalogItem {
  id: string;
  name: string;
  franchise: string;
  franchiseSlug: string;
  genre: string;
  cat: BannerCategory;
  variant: number;
  gif: string;
}

export const BANNER_FRANCHISES: BannerFranchise[] = [
  { slug: "dragonball", name: "Dragon Ball", genre: "Luta", cat: "luta" },
  { slug: "lol", name: "League of Legends", genre: "MOBA", cat: "moba" },
  { slug: "mario", name: "Mario", genre: "Plataforma", cat: "outros" },
  { slug: "bomberman", name: "Bomberman", genre: "Clássico", cat: "outros" },
  { slug: "tibia", name: "Tibia", genre: "MMORPG", cat: "mmo" },
  { slug: "cs2", name: "CS2", genre: "FPS", cat: "fps" },
  { slug: "pokemon", name: "Pokémon", genre: "RPG", cat: "rpg" },
  { slug: "muonline", name: "MU Online", genre: "MMORPG", cat: "mmo" },
  { slug: "poe2", name: "Path of Exile 2", genre: "ARPG", cat: "rpg" },
  { slug: "mortalkombat", name: "Mortal Kombat", genre: "Luta", cat: "luta" },
  { slug: "gta6", name: "GTA VI", genre: "Mundo aberto", cat: "outros" },
  { slug: "nfs", name: "Need for Speed", genre: "Corrida", cat: "corrida" },
  { slug: "monsterhunter", name: "Monster Hunter", genre: "Ação RPG", cat: "rpg" },
  { slug: "valorant", name: "Valorant", genre: "FPS", cat: "fps" },
  { slug: "dota2", name: "Dota 2", genre: "MOBA", cat: "moba" },
  { slug: "diablo4", name: "Diablo IV", genre: "ARPG", cat: "rpg" },
  { slug: "cod", name: "Call of Duty", genre: "FPS", cat: "fps" },
];

export const BANNERS: BannerCatalogItem[] = [
  { id: "dragonball-1", name: "Goku — Instinto Superior", franchise: "Dragon Ball", franchiseSlug: "dragonball", genre: "Luta", cat: "luta", variant: 1, gif: gifDragonballVideo },
  { id: "dragonball-2", name: "Frieza — Fúria Final", franchise: "Dragon Ball", franchiseSlug: "dragonball", genre: "Luta", cat: "luta", variant: 2, gif: gifVideoDragonball2 },
  { id: "dragonball-3", name: "Gohan — Despertar", franchise: "Dragon Ball", franchiseSlug: "dragonball", genre: "Luta", cat: "luta", variant: 3, gif: gifVideoDragonball3 },
  { id: "dragonball-4", name: "Goku Kaioken — Poder Vermelho", franchise: "Dragon Ball", franchiseSlug: "dragonball", genre: "Luta", cat: "luta", variant: 4, gif: gifDragonballVideo2 },
  { id: "dragonball-5", name: "Fúria Lendária", franchise: "Dragon Ball", franchiseSlug: "dragonball", genre: "Luta", cat: "luta", variant: 5, gif: gifVideoDragonball5 },
  { id: "lol-1", name: "Zoe — Guardiã Estelar", franchise: "League of Legends", franchiseSlug: "lol", genre: "MOBA", cat: "moba", variant: 1, gif: gifVideoLol1 },
  { id: "lol-2", name: "Teemo — Dança nas Chamas", franchise: "League of Legends", franchiseSlug: "lol", genre: "MOBA", cat: "moba", variant: 2, gif: gifVideoLol2 },
  { id: "lol-3", name: "Retrato ao Pôr do Sol", franchise: "League of Legends", franchiseSlug: "lol", genre: "MOBA", cat: "moba", variant: 3, gif: gifVideoLol3 },
  { id: "lol-4", name: "Aurelion Sol — Forjador de Estrelas", franchise: "League of Legends", franchiseSlug: "lol", genre: "MOBA", cat: "moba", variant: 4, gif: gifVideoLol4 },
  { id: "lol-5", name: "Jinx — A Bala Perdida", franchise: "League of Legends", franchiseSlug: "lol", genre: "MOBA", cat: "moba", variant: 5, gif: gifVideoLol5 },
  { id: "mario-1", name: "Mario — Bola de Fogo", franchise: "Mario", franchiseSlug: "mario", genre: "Plataforma", cat: "outros", variant: 1, gif: gifVideoMario1 },
  { id: "mario-2", name: "Corrida Maluca no Kart", franchise: "Mario", franchiseSlug: "mario", genre: "Plataforma", cat: "outros", variant: 2, gif: gifVideoMario2 },
  { id: "mario-3", name: "Mario Sombrio — Olhos em Chamas", franchise: "Mario", franchiseSlug: "mario", genre: "Plataforma", cat: "outros", variant: 3, gif: gifMarioVideo },
  { id: "mario-4", name: "Bowser — Rei Koopa", franchise: "Mario", franchiseSlug: "mario", genre: "Plataforma", cat: "outros", variant: 4, gif: gifVideoMario4 },
  { id: "mario-5", name: "Peach em Cena", franchise: "Mario", franchiseSlug: "mario", genre: "Plataforma", cat: "outros", variant: 5, gif: gifVideoMario5 },
  { id: "bomberman-1", name: "Explosão Retrô", franchise: "Bomberman", franchiseSlug: "bomberman", genre: "Clássico", cat: "outros", variant: 1, gif: gifVideoBomberman1 },
  { id: "bomberman-2", name: "Bomberman — Respeito", franchise: "Bomberman", franchiseSlug: "bomberman", genre: "Clássico", cat: "outros", variant: 2, gif: gifVideoBomberman2 },
  { id: "bomberman-3", name: "Labirinto Clássico", franchise: "Bomberman", franchiseSlug: "bomberman", genre: "Clássico", cat: "outros", variant: 3, gif: gifVideoBomberman3 },
  { id: "bomberman-4", name: "Explosão Pixel", franchise: "Bomberman", franchiseSlug: "bomberman", genre: "Clássico", cat: "outros", variant: 4, gif: gifVideoBomberman4 },
  { id: "bomberman-5", name: "Bomberman — Deixa Comigo", franchise: "Bomberman", franchiseSlug: "bomberman", genre: "Clássico", cat: "outros", variant: 5, gif: gifVideoBomberman5 },
  { id: "tibia-1", name: "No Depot de Thais", franchise: "Tibia", franchiseSlug: "tibia", genre: "MMORPG", cat: "mmo", variant: 1, gif: gifVideoTibia1 },
  { id: "tibia-2", name: "Thais — Capital dos Aventureiros", franchise: "Tibia", franchiseSlug: "tibia", genre: "MMORPG", cat: "mmo", variant: 2, gif: gifVideoTibia2 },
  { id: "tibia-3", name: "Escudo 40 — Subterrâneo", franchise: "Tibia", franchiseSlug: "tibia", genre: "MMORPG", cat: "mmo", variant: 3, gif: gifVideoTibia3 },
  { id: "tibia-4", name: "Batalha no Escuro", franchise: "Tibia", franchiseSlug: "tibia", genre: "MMORPG", cat: "mmo", variant: 4, gif: gifVideoTibia4 },
  { id: "tibia-5", name: "Cidade Medieval de Tibia", franchise: "Tibia", franchiseSlug: "tibia", genre: "MMORPG", cat: "mmo", variant: 5, gif: gifVideoTibia5 },
  { id: "cs2-1", name: "Operação Laranja", franchise: "CS2", franchiseSlug: "cs2", genre: "FPS", cat: "fps", variant: 1, gif: gifVideoCs21 },
  { id: "cs2-2", name: "Dust II ao Meio-Dia", franchise: "CS2", franchiseSlug: "cs2", genre: "FPS", cat: "fps", variant: 2, gif: gifVideoCs22 },
  { id: "cs2-3", name: "Confronto em Dust II", franchise: "CS2", franchiseSlug: "cs2", genre: "FPS", cat: "fps", variant: 3, gif: gifVideoCs23 },
  { id: "cs2-4", name: "Dupla Mascarada", franchise: "CS2", franchiseSlug: "cs2", genre: "FPS", cat: "fps", variant: 4, gif: gifVideoCs24 },
  { id: "cs2-5", name: "Central Tática", franchise: "CS2", franchiseSlug: "cs2", genre: "FPS", cat: "fps", variant: 5, gif: gifVideoCs25 },
  { id: "pokemon-1", name: "Nidoking — Avanço Feroz", franchise: "Pokémon", franchiseSlug: "pokemon", genre: "RPG", cat: "rpg", variant: 1, gif: gifVideoPokemon1 },
  { id: "pokemon-2", name: "Pikachu em Ação", franchise: "Pokémon", franchiseSlug: "pokemon", genre: "RPG", cat: "rpg", variant: 2, gif: gifVideoPokemon2 },
  { id: "pokemon-3", name: "Batalha de Ginásio", franchise: "Pokémon", franchiseSlug: "pokemon", genre: "RPG", cat: "rpg", variant: 3, gif: gifVideoPokemon3 },
  { id: "pokemon-4", name: "Alola Tropical", franchise: "Pokémon", franchiseSlug: "pokemon", genre: "RPG", cat: "rpg", variant: 4, gif: gifVideoPokemon4 },
  { id: "pokemon-5", name: "Lendários de Hoenn", franchise: "Pokémon", franchiseSlug: "pokemon", genre: "RPG", cat: "rpg", variant: 5, gif: gifVideoPokemon5 },
  { id: "muonline-1", name: "Ruínas de MU", franchise: "MU Online", franchiseSlug: "muonline", genre: "MMORPG", cat: "mmo", variant: 1, gif: gifVideoMuonline1 },
  { id: "muonline-2", name: "Trono Sombrio de MU", franchise: "MU Online", franchiseSlug: "muonline", genre: "MMORPG", cat: "mmo", variant: 2, gif: gifVideoMuonline2 },
  { id: "muonline-3", name: "Asas Celestiais", franchise: "MU Online", franchiseSlug: "muonline", genre: "MMORPG", cat: "mmo", variant: 3, gif: gifVideoMuonline3 },
  { id: "muonline-4", name: "Castelo Sitiado", franchise: "MU Online", franchiseSlug: "muonline", genre: "MMORPG", cat: "mmo", variant: 4, gif: gifVideoMuonline4 },
  { id: "muonline-5", name: "Guerreiro de MU", franchise: "MU Online", franchiseSlug: "muonline", genre: "MMORPG", cat: "mmo", variant: 5, gif: gifVideoMuonline5 },
  { id: "poe2-1", name: "Exílio Sombrio", franchise: "Path of Exile 2", franchiseSlug: "poe2", genre: "ARPG", cat: "rpg", variant: 1, gif: gifVideoPoe21 },
  { id: "poe2-2", name: "Marauder — Golpe Pesado", franchise: "Path of Exile 2", franchiseSlug: "poe2", genre: "ARPG", cat: "rpg", variant: 2, gif: gifVideoPoe22 },
  { id: "poe2-3", name: "Combate Explosivo", franchise: "Path of Exile 2", franchiseSlug: "poe2", genre: "ARPG", cat: "rpg", variant: 3, gif: gifVideoPoe23 },
  { id: "poe2-4", name: "Chamas do Exílio", franchise: "Path of Exile 2", franchiseSlug: "poe2", genre: "ARPG", cat: "rpg", variant: 4, gif: gifVideoPoe24 },
  { id: "poe2-5", name: "Chefe da Arena Vermelha", franchise: "Path of Exile 2", franchiseSlug: "poe2", genre: "ARPG", cat: "rpg", variant: 5, gif: gifVideoPoe25 },
  { id: "mortalkombat-1", name: "Scorpion vs Alien", franchise: "Mortal Kombat", franchiseSlug: "mortalkombat", genre: "Luta", cat: "luta", variant: 1, gif: gifVideoMortalkombat1 },
  { id: "mortalkombat-2", name: "Scorpion — Fogo Infernal", franchise: "Mortal Kombat", franchiseSlug: "mortalkombat", genre: "Luta", cat: "luta", variant: 2, gif: gifMortalkombatVideo },
  { id: "mortalkombat-3", name: "Sub-Zero — Gelo Mortal", franchise: "Mortal Kombat", franchiseSlug: "mortalkombat", genre: "Luta", cat: "luta", variant: 3, gif: gifVideoMortalkombat3 },
  { id: "mortalkombat-4", name: "Raiden — Deus do Trovão", franchise: "Mortal Kombat", franchiseSlug: "mortalkombat", genre: "Luta", cat: "luta", variant: 4, gif: gifVideoMortalkombat4 },
  { id: "mortalkombat-5", name: "Scorpion — Pose de Guerra", franchise: "Mortal Kombat", franchiseSlug: "mortalkombat", genre: "Luta", cat: "luta", variant: 5, gif: gifVideoMortalkombat5 },
  { id: "gta6-1", name: "Pôr do Sol em Leonida", franchise: "GTA VI", franchiseSlug: "gta6", genre: "Mundo aberto", cat: "outros", variant: 1, gif: gifVideoGta61 },
  { id: "gta6-2", name: "Vice City Neon", franchise: "GTA VI", franchiseSlug: "gta6", genre: "Mundo aberto", cat: "outros", variant: 2, gif: gifVideoGta62 },
  { id: "gta6-3", name: "Lucia — Fuga Veloz", franchise: "GTA VI", franchiseSlug: "gta6", genre: "Mundo aberto", cat: "outros", variant: 3, gif: gifVideoGta63 },
  { id: "gta6-4", name: "Boulevard de Vice City", franchise: "GTA VI", franchiseSlug: "gta6", genre: "Mundo aberto", cat: "outros", variant: 4, gif: gifVideoGta64 },
  { id: "gta6-5", name: "Retrô Vice City", franchise: "GTA VI", franchiseSlug: "gta6", genre: "Mundo aberto", cat: "outros", variant: 5, gif: gifVideoGta65 },
  { id: "nfs-1", name: "Noite Neon", franchise: "Need for Speed", franchiseSlug: "nfs", genre: "Corrida", cat: "corrida", variant: 1, gif: gifVideoNfs1 },
  { id: "nfs-2", name: "Drift Urbano", franchise: "Need for Speed", franchiseSlug: "nfs", genre: "Corrida", cat: "corrida", variant: 2, gif: gifVideoNfs2 },
  { id: "nfs-3", name: "Perseguição Policial", franchise: "Need for Speed", franchiseSlug: "nfs", genre: "Corrida", cat: "corrida", variant: 3, gif: gifVideoNfs3 },
  { id: "nfs-4", name: "Amanhecer na Pista", franchise: "Need for Speed", franchiseSlug: "nfs", genre: "Corrida", cat: "corrida", variant: 4, gif: gifVideoNfs4 },
  { id: "nfs-5", name: "Underground Noturno", franchise: "Need for Speed", franchiseSlug: "nfs", genre: "Corrida", cat: "corrida", variant: 5, gif: gifVideoNfs5 },
  { id: "monsterhunter-1", name: "Caçada Selvagem", franchise: "Monster Hunter", franchiseSlug: "monsterhunter", genre: "Ação RPG", cat: "rpg", variant: 1, gif: gifVideoMonsterhunter1 },
  { id: "monsterhunter-2", name: "Dragão — De Perto", franchise: "Monster Hunter", franchiseSlug: "monsterhunter", genre: "Ação RPG", cat: "rpg", variant: 2, gif: gifVideoMonsterhunter2 },
  { id: "monsterhunter-3", name: "Floresta Ancestral", franchise: "Monster Hunter", franchiseSlug: "monsterhunter", genre: "Ação RPG", cat: "rpg", variant: 3, gif: gifVideoMonsterhunter3 },
  { id: "monsterhunter-4", name: "Monstro de Gelo", franchise: "Monster Hunter", franchiseSlug: "monsterhunter", genre: "Ação RPG", cat: "rpg", variant: 4, gif: gifVideoMonsterhunter4 },
  { id: "monsterhunter-5", name: "Dragão Ancião", franchise: "Monster Hunter", franchiseSlug: "monsterhunter", genre: "Ação RPG", cat: "rpg", variant: 5, gif: gifVideoMonsterhunter5 },
  { id: "valorant-1", name: "Protocolo Valorant", franchise: "Valorant", franchiseSlug: "valorant", genre: "FPS", cat: "fps", variant: 1, gif: gifVideoValorant1 },
  { id: "valorant-2", name: "Jett — Vento Cortante", franchise: "Valorant", franchiseSlug: "valorant", genre: "FPS", cat: "fps", variant: 2, gif: gifVideoValorant2 },
  { id: "valorant-3", name: "Disruption — Nova Era", franchise: "Valorant", franchiseSlug: "valorant", genre: "FPS", cat: "fps", variant: 3, gif: gifVideoValorant3 },
  { id: "valorant-4", name: "Duelo de Pistolas", franchise: "Valorant", franchiseSlug: "valorant", genre: "FPS", cat: "fps", variant: 4, gif: gifVideoValorant4 },
  { id: "valorant-5", name: "Dupla em Mira", franchise: "Valorant", franchiseSlug: "valorant", genre: "FPS", cat: "fps", variant: 5, gif: gifVideoValorant5 },
  { id: "dota2-1", name: "Zeus — Fúria do Olimpo", franchise: "Dota 2", franchiseSlug: "dota2", genre: "MOBA", cat: "moba", variant: 1, gif: gifVideoDota21 },
  { id: "dota2-2", name: "Confronto Ancestral", franchise: "Dota 2", franchiseSlug: "dota2", genre: "MOBA", cat: "moba", variant: 2, gif: gifVideoDota22 },
  { id: "dota2-3", name: "Tiny — Margem do Rio", franchise: "Dota 2", franchiseSlug: "dota2", genre: "MOBA", cat: "moba", variant: 3, gif: gifVideoDota23 },
  { id: "dota2-4", name: "Batalha do Roshan", franchise: "Dota 2", franchiseSlug: "dota2", genre: "MOBA", cat: "moba", variant: 4, gif: gifVideoDota24 },
  { id: "dota2-5", name: "Heróis em Confronto", franchise: "Dota 2", franchiseSlug: "dota2", genre: "MOBA", cat: "moba", variant: 5, gif: gifVideoDota25 },
  { id: "diablo4-1", name: "Lilith, Mãe de Santuário", franchise: "Diablo IV", franchiseSlug: "diablo4", genre: "ARPG", cat: "rpg", variant: 1, gif: gifVideoDiablo41 },
  { id: "diablo4-2", name: "Senhor do Ódio", franchise: "Diablo IV", franchiseSlug: "diablo4", genre: "ARPG", cat: "rpg", variant: 2, gif: gifVideoDiablo42 },
  { id: "diablo4-3", name: "Necromante Pálido", franchise: "Diablo IV", franchiseSlug: "diablo4", genre: "ARPG", cat: "rpg", variant: 3, gif: gifVideoDiablo43 },
  { id: "diablo4-4", name: "Acampamento de Santuário", franchise: "Diablo IV", franchiseSlug: "diablo4", genre: "ARPG", cat: "rpg", variant: 4, gif: gifVideoDiablo44 },
  { id: "diablo4-5", name: "Lilith — Silhueta Infernal", franchise: "Diablo IV", franchiseSlug: "diablo4", genre: "ARPG", cat: "rpg", variant: 5, gif: gifVideoDiablo45 },
  { id: "cod-1", name: "Ghost — Força-Tarefa 141", franchise: "Call of Duty", franchiseSlug: "cod", genre: "FPS", cat: "fps", variant: 1, gif: gifVideoCod1 },
  { id: "cod-2", name: "Price — Capitão em Campo", franchise: "Call of Duty", franchiseSlug: "cod", genre: "FPS", cat: "fps", variant: 2, gif: gifVideoCod2 },
  { id: "cod-3", name: "Zona de Guerra", franchise: "Call of Duty", franchiseSlug: "cod", genre: "FPS", cat: "fps", variant: 3, gif: gifVideoCod3 },
  { id: "cod-4", name: "Extração de Helicóptero", franchise: "Call of Duty", franchiseSlug: "cod", genre: "FPS", cat: "fps", variant: 4, gif: gifVideoCod4 },
  { id: "cod-5", name: "Warzone — Céu de Batalha", franchise: "Call of Duty", franchiseSlug: "cod", genre: "FPS", cat: "fps", variant: 5, gif: gifVideoCod5 },
];

export const BANNER_COUNT = BANNERS.length;

/** bannerId do catálogo -> URL do GIF. */
export const BANNER_URLS: Record<string, string> = Object.fromEntries(BANNERS.map((b) => [b.id, b.gif]));

export function bannerById(bannerId: string | null | undefined): BannerCatalogItem | null {
  if (!bannerId) return null;
  return BANNERS.find((b) => b.id === bannerId) ?? null;
}

/** Resolve o banner para a URL do GIF (ou null quando não há banner):
    URL direta passa como está; "banner:<id>" e "<id>" resolvem no catálogo. */
export function bannerUrlFor(bannerId: string | null | undefined): string | null {
  if (!bannerId) return null;
  const v = bannerId.trim();
  if (!v) return null;
  if (/^(https?:\/\/|data:image\/|blob:|\/media\/)/i.test(v)) return v;
  const id = v.startsWith("banner:") ? v.slice("banner:".length) : v;
  return BANNER_URLS[id] ?? null;
}

/** Extrai o id puro do catálogo de um valor de banner ("banner:<id>" ou
    "<id>"); null quando o valor é uma URL direta ou não é do catálogo. */
export function bannerIdFromValue(value: string | null | undefined): string | null {
  if (!value) return null;
  const v = value.trim();
  if (!v) return null;
  if (/^(https?:\/\/|data:image\/|blob:|\/media\/)/i.test(v)) return null;
  const id = v.startsWith("banner:") ? v.slice("banner:".length) : v;
  return BANNER_URLS[id] ? id : null;
}

/** Banner animado de perfil. Sem banner não renderiza nada. Com URL, o
    GIF toca só no hover (ver PausedGif); com id do catálogo ainda não cadastrado,
    mostra um gradiente (só para o efeito de hover existir). */
export function ProfileBanner({ bannerId, className }: { bannerId: string | null | undefined; className?: string }) {
  if (!bannerId) return null;
  const url = bannerUrlFor(bannerId);
  if (url) {
    return <PausedGif src={url} alt="" className={className} loading="lazy" decoding="async" />;
  }
  // Sem CSS próprio (theme.css é do trabalhador do redesign): gradiente
  // inline, só para o efeito de hover existir até a Loja cadastrar o GIF.
  return (
    <div
      aria-hidden="true"
      className={className}
      style={{ backgroundImage: "linear-gradient(120deg, #7c3aed, #db2777, #f59e0b)", backgroundSize: "200% 100%" }}
    />
  );
}

// Poster do primeiro quadro de um GIF, por URL (1.0.14). O banner fica
// PARADO por padrão e só anima no hover: GIF não pausa por CSS, então o
// primeiro quadro é desenhado num canvas e vira a imagem estática.
// `null` = a extração falhou (ex.: URL externa sem CORS deixa o canvas
// "sujo") — nesse caso o GIF anima sempre, como antes, sem quebrar nada.
const gifPosterCache = new Map<string, string | null>();

/** Poster do primeiro quadro de um GIF (1.0.15, extraído do PausedGif):
    carrega o GIF numa Image fora da tela, desenha o quadro 0 num canvas
    e devolve o PNG como data URL; `null` = a extração falhou (ex.: URL
    externa sem CORS deixa o canvas "sujo") ou ainda não terminou — nesse
    caso quem usa mostra o GIF direto, sem quebrar nada. O resultado fica
    em cache por URL, então cada GIF é extraído uma só vez. */
export function useGifPoster(src: string | null | undefined): string | null {
  const [poster, setPoster] = useState<string | null>(() => (src ? (gifPosterCache.get(src) ?? null) : null));
  useEffect(() => {
    if (!src) {
      setPoster(null);
      return;
    }
    if (gifPosterCache.has(src)) {
      setPoster(gifPosterCache.get(src) ?? null);
      return;
    }
    let cancelled = false;
    const im = new Image();
    im.onload = () => {
      if (cancelled) return;
      try {
        const canvas = document.createElement("canvas");
        canvas.width = im.naturalWidth;
        canvas.height = im.naturalHeight;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("sem contexto 2d");
        // onLoad dispara com o primeiro quadro decodificado: o poster é
        // o quadro 0 do GIF.
        ctx.drawImage(im, 0, 0);
        const data = canvas.toDataURL("image/png");
        gifPosterCache.set(src, data);
        setPoster(data);
      } catch {
        // Canvas "sujo" (imagem externa sem CORS) ou outro erro: sem
        // poster — o GIF anima sempre, como antes.
        gifPosterCache.set(src, null);
      }
    };
    im.onerror = () => {
      gifPosterCache.set(src, null);
    };
    im.src = src;
    return () => {
      cancelled = true;
    };
  }, [src]);
  return poster;
}

/** Moldura de Nameplate (1.0.15): o banner equipado do usuário como
    fundo decorativo ao redor do nome de exibição. Sem banner, renderiza
    só `children`, sem wrapper. Com banner, o GIF fica PARADO no primeiro
    quadro por padrão e só anima no hover do wrapper; dentro de um
    ancestral `.effects-off` (toggle pessoal de efeitos desligado) nunca
    anima. O nome vai por cima com sombra escura para legibilidade. */
export function NameplateFrame({ banner, children, className }: { banner: string | null | undefined; children: ReactNode; className?: string }) {
  const url = bannerUrlFor(banner);
  const poster = useGifPoster(url);
  const [hover, setHover] = useState(false);
  if (!url) return <>{children}</>;
  // Sem hover e sem poster, mostra o GIF; com poster pronto, o poster;
  // no hover, o GIF (a animação recomeça do início).
  const shown = hover || !poster ? url : poster;
  return (
    <span
      className={`relative inline-flex max-w-full items-center overflow-hidden rounded-md align-middle ${className ?? ""}`}
      onMouseEnter={(e) => {
        if (e.currentTarget.closest(".effects-off")) return;
        setHover(true);
      }}
      onMouseLeave={() => setHover(false)}
    >
      <img src={shown} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full object-cover pointer-events-none" />
      <span className="relative z-10 min-w-0 truncate px-1.5 py-1" style={{ textShadow: "0 1px 3px rgba(0,0,0,0.9), 0 0 6px rgba(0,0,0,0.7)" }}>
        {children}
      </span>
    </span>
  );
}

/** <img> de GIF que fica parado no primeiro quadro e só anima no hover
    (1.0.14). Enquanto o poster ainda não existe, mostra o GIF (nunca
    fica em branco); no hover troca para o GIF, que recomeça do quadro 0.
    Sem hover, o banner continua sempre visível — só parado.
    O hover é o do ancestral interativo mais próximo (`.group`) — e NÃO
    o do próprio <img>: o <img> pode estar com pointer-events:none
    (fundo da linha de membro, 1.0.17) ou coberto pelo conteúdo da
    linha, e aí o onMouseEnter dele nunca dispara — o GIF ficava parado
    para sempre no hover (defeito relatado pelo Allef em 2026-12-10).
    Sem ancestral `.group` (cartão de perfil, loja), escuta o próprio
    <img>, como antes. Dentro de `.effects-off` nunca anima. */
export function PausedGif({
  src,
  className,
  alt,
  loading,
  decoding,
}: {
  src: string;
  className?: string;
  alt?: string;
  loading?: "lazy" | "eager";
  decoding?: "async" | "sync" | "auto";
}) {
  const poster = useGifPoster(src);
  const [hover, setHover] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);
  useEffect(() => {
    const img = imgRef.current;
    if (!img) return;
    // Ancestral .group mais próximo = a linha da lista de membros (ou
    // outro contêiner interativo); sem ele, o próprio <img>.
    const host = img.closest(".group") ?? img;
    const on = () => {
      if (host.closest(".effects-off")) return;
      setHover(true);
    };
    const off = () => setHover(false);
    host.addEventListener("mouseenter", on);
    host.addEventListener("mouseleave", off);
    return () => {
      host.removeEventListener("mouseenter", on);
      host.removeEventListener("mouseleave", off);
    };
  }, []);
  // Sem hover e sem poster, mostra o GIF; com poster pronto, o poster;
  // no hover, o GIF (a animação recomeça do início).
  const shown = hover || !poster ? src : poster;
  return (
    <img
      ref={imgRef}
      src={shown}
      alt={alt ?? ""}
      aria-hidden={alt ? undefined : true}
      className={className}
      loading={loading}
      decoding={decoding}
    />
  );
}

/** Seletor de banners do catálogo (grátis): grade por franquia, clique
    equipa na hora ("banner:<id>"). Usado em Configurações > Perfil. */
export function BannerPicker({
  value,
  onPick,
  saving,
}: {
  value: string | null;
  onPick: (bannerValue: string) => void;
  saving?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [franchise, setFranchise] = useState<string>("all");
  const equippedId = bannerIdFromValue(value);
  const q = query.trim().toLowerCase();
  const shown = BANNERS.filter(
    (b) =>
      (franchise === "all" || b.franchiseSlug === franchise) &&
      (!q || `${b.name} ${b.franchise}`.toLowerCase().includes(q)),
  );
  return (
    <div className="space-y-2" aria-label="Catálogo de banners animados">
      <div className="flex items-center gap-2 flex-wrap">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar banner… (ex.: Pokémon, Tibia)"
          aria-label="Buscar banner"
          className="flex-1 min-w-[160px] rounded-xl bg-white/5 border border-[var(--border)] px-3 py-2 text-xs outline-none"
        />
        <select
          value={franchise}
          onChange={(e) => setFranchise(e.target.value)}
          aria-label="Filtrar por franquia"
          className="rounded-xl bg-white/5 border border-[var(--border)] px-2 py-2 text-xs"
        >
          <option value="all">Todas as franquias</option>
          {BANNER_FRANCHISES.map((f) => (
            <option key={f.slug} value={f.slug}>{f.name}</option>
          ))}
        </select>
      </div>
      <p className="text-[11px] text-[var(--dim)]">
        {BANNER_COUNT} banners animados grátis — clique para equipar. Parado na lista de membros, anima ao passar o mouse.
      </p>
      <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 max-h-72 overflow-y-auto pr-1">
        {shown.map((b) => {
          const equipped = equippedId === b.id;
          return (
            <button
              key={b.id}
              type="button"
              disabled={saving}
              onClick={() => onPick(`banner:${b.id}`)}
              aria-pressed={equipped}
              title={`${b.name} (${b.franchise})`}
              className={`group relative rounded-xl overflow-hidden border text-left ${equipped ? "border-[var(--accent)] ring-2 ring-[var(--accent)]" : "border-[var(--border)] hover:border-white/40"}`}
            >
              <PausedGif src={b.gif} alt="" className="w-full h-14 object-cover" loading="lazy" decoding="async" />
              <span className="block px-1.5 py-1 text-[10px] leading-tight truncate bg-black/40">{b.name}</span>
              {equipped && <span className="absolute top-1 right-1 text-[10px] font-bold bg-[var(--accent)] text-[var(--accent-ink)] rounded-full px-1.5 py-0.5">Equipado</span>}
            </button>
          );
        })}
        {shown.length === 0 && <p className="text-xs text-[var(--dim)] col-span-full">Nenhum banner com esse nome.</p>}
      </div>
    </div>
  );
}
