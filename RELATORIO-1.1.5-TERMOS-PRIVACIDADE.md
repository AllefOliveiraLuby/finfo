# FinFo 1.1.5 — Termos e Privacidade alinhados (preparada, NÃO publicada)

Motivo: depois da limpeza radical (1.1.0) e da volta só de banner+nameglow
(1.1.4), os documentos exibidos no app (/termos e /privacidade) ainda
descreviam Loja de Powers, Coins, Grupo Supremo, regra dos 100 primeiros e
tags — nada disso existe mais. Com a landing pública (1.1.3), quem chega
novo lia promessa de loja/moeda que o app não tem.

## O que mudou (só documentos + versão)
- `docs/lgpd-termos-uso.md` v1.1: seção 6 reescrita — "Personalização
  gratuita — sem moeda, sem loja" (banner catálogo/upload até 10 MB e
  nameglow grátis para todos; se um dia houver recurso pago, regras
  publicadas antes). Fora: Coins, Powers, Grupo Supremo, 100 primeiros,
  tags (viraram cargos). Histórico de versões atualizado.
- `docs/lgpd-politica-privacidade.md` v1.1: fora flag `powers_free`,
  Coins/powers, efeito do peão e tags; dentro banner/nameglow/presença,
  canais/categorias/cargos. Histórico atualizado.
- `server/src/lgpd.ts`: `LGPD_POLICY_VERSION` 1.0 → 1.1 (novos aceites
  carimbam 1.1; quem já aceitou NÃO é barrado de novo — o gate só pede
  aceite de quem nunca registrou).
- `package.json`: 1.1.4 → 1.1.5. Nenhuma migração, nenhuma mudança de tela.

## Provas
- grep nos dois documentos: "Coins/Powers/loja/Grupo Supremo/tags" só
  aparecem negando ("não tem moeda nem loja") ou no histórico de versões.
- `bun run typecheck` exit 0.
- ZIP montado com o mesmo conjunto de arquivos da 1.1.4 e conteúdo novo
  conferido dentro do ZIP (termos novos, versão 1.1.5, policy 1.1).

## Pacote (NÃO publicado)
- `finfo-1.1.5-discord.zip` — 256 arquivos, 33.772.739 bytes,
  SHA256 `0b03c5196551773a2bff7961d8008a9c3e5b5fddd7f6bad8e82be91892fb6b8a`,
  `testzip` OK.
- Deploy após aprovação do Allef: publicar ZIP conferindo tamanho exato,
  regravar comando de início permanente, conferir valor real, fechar
  janela. Depois conferir /termos e /privacidade no ar.
- Limite: docs internos (`finfo-actions.md`, `lgpd-inventario-dados.md`)
  ainda descrevem o sistema antigo — não são exibidos ao usuário.
