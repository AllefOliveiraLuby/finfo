# FinFo 1.1.4 — Banner e nameglow de volta (grátis), resto fora

Pedido do Allef: "Volta o banner e o nameglow, o resto deixa de fora" +
onde fica a opção de trocar banners (visível).

## O que voltou (só isso)
- **Catálogo de 85 banners animados** (17 franquias × 5, GIFs originais do
  backup 1.0.25 em `client/src/banners/`), **grátis para todos**: sem loja,
  sem Coins, sem posse, sem Turbo. Clique equipa na hora (`banner:<id>`).
- Banner enviado/colado pelo usuário (até 10 MB, da 1.1.2) continua.
- Comportamento aprovado mantido: GIF **parado no primeiro quadro, anima
  só no hover** (PausedGif do backup); banner é o **fundo da linha do
  membro** (nameplate) e aparece no cartão de perfil e na DM.
- **Nameglow**: brilho colorido no nome com combinações básicas — 10
  presets (Neon roxo, Ouro real, Arco-íris em onda, Neon cyber, Rubi,
  Gelo, Rosa choque, Galáxia, Esmeralda, Branco luminoso) + cores próprias
  (brilho e/ou cor do nome). Gradiente e onda animada inclusos.
  Aparece no chat, lista de membros, cartão de perfil, DM e barra inferior.
  Sem nameglow, vale a cor do cargo (como na 1.1.x).
- **Não voltou**: Coins, loja, powers, laboratório, Turbo, Grupo Supremo,
  hats/pawn/magics/smilies.

## Onde troca (visível)
1. **Configurações (⚙️) → Conta / Perfil 🖼️✨** → seção
   "🖼️ Trocar banner do perfil (grátis)" com busca, filtro por franquia e
   grade dos 85; logo abaixo, "✨ Nameglow (grátis)".
2. **Atalho**: clicar no próprio avatar/nome na barra inferior abre o
   painel do perfil com botão **"🖼️ Trocar banner / ✨ nameglow"**.

## Técnica
- Migração `0040_users_name_style.sql`: coluna `users.name_style` (JSON
  {glow,color,grad,wave}, nullable — contas existentes sem estilo).
- Action `setNameStyle` com validação de hex no servidor; `setProfileBanner`
  aceita `banner:<id>` do catálogo. Estado expõe `nameStyle`/`bannerUrl`
  no membro, perfil e amigos (DM).
- Arquivos novos: `client/src/banner-catalog.tsx`, `client/src/banners/`
  (85 GIFs), `scripts/smoke-banner-nameglow.mjs`.

## Provas
- typecheck exit 0; build exit 0 (85 GIFs emitidos em dist/assets).
- `smoke-banner-nameglow` **10/10**: equipar catálogo, inválidos recusados,
  outro usuário vê banner+nameglow, persistência após relogar, remover.
- Regressão: smoke-discord, smoke-dm-privacy, smoke-roles OK.
- Prévias Full HD do app real (usuários de teste):
  `PREVIA-BANNER-NAMEGLOW-1.1.4.png` (chat/membros/barra) e
  `PREVIA-TROCAR-BANNER-1.1.4.png` (Configurações > Conta/Perfil).

## Pacote (NÃO publicado)
- `finfo-1.1.4-discord.zip` — 256 arquivos, 33.757.753 bytes (os 85 GIFs),
  SHA256 `e8d81d9b2f9e3623081d6071ee966991f1b389a666e4f17ab4248120f44a9616`,
  `unzip -t` OK, sem node_modules/dist/.env/.db.
- Deploy (browser principal, após aprovação): publicar ZIP conferindo o
  tamanho exato, regravar comando de início permanente e conferir valor
  real, fechar janela ao terminar. Migração 0040 roda na subida.
