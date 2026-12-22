# FinFo 1.1.2 — fotos dos usuários até 10 MB (pronta, NÃO publicada)

Pedido do Allef (2026-12-15 12:40): "Coloca as fotos dos usuarios com
pelo menos 10 mb". Trabalho na cópia `~/workspace/finfo-discord`, sem
tocar no ZIP da 1.1.1 em publicação (SHA256 conferido, intacto:
`6994053af74b69c97b771de6417090c781147f7be63e60e11609f1b63cfa9985`).

## Limites antes → depois

| Foto | Antes | Agora |
|---|---|---|
| Avatar do perfil | 350 KB | **10 MB** |
| Banner do perfil | 330 KB | **10 MB** |
| Ícone/foto do grupo | 5 MB | **10 MB** |
| Avatar por servidor | 350 KB (schema) | **10 MB** |

Fora do escopo (limites próprios, inalterados): anexo/print no chat e
no PV (~2 MB), emoji do servidor (256 KB), ícone de app/bot do portal
de desenvolvedor (~330 KB).

## Como funciona

- **Cliente** (`client/src/App.tsx`): `MAX_USER_PHOTO_BYTES = 10 MiB`
  nos três seletores de arquivo (avatar, banner, ícone de grupo).
  Arquivo maior é recusado na hora com o tamanho real na mensagem:
  "Imagem muito grande (11,3 MB): use uma foto ou GIF de até 10 MB."
  Os textos de ajuda dos três campos dizem "até 10 MB".
- **GIF animado preservado**: vai inteiro, sem passar pelo canvas, nos
  três caminhos — inclusive um GIF de 9 MB.
- **Foto parada é reduzida antes de enviar** (não rejeitada): avatar e
  ícone de grupo para no máximo 512px, banner para 1024px (JPEG 0,85;
  PNG mantém transparência). Arquivo pesado (>1 MB) é recomprimido
  mesmo sem reduzir dimensões; se a recompressão sair maior que o
  original, fica o original. Se a redução falhar, envia o original —
  o servidor aceita até 10 MB, então foto válida nunca é recusada por
  causa da redução.
- **Servidor** (`server/src/actions.ts`): `MAX_USER_PHOTO_BYTES`
  exportado; o limite é medido no tamanho **binário decodificado** da
  data URL — 10 MiB exatos entram, 1 byte a mais não. Validadores de
  avatar/banner/ícone recusam com mensagem clara em pt-BR ("Foto muito
  grande: use uma foto ou GIF de até 10 MB." etc.). O teto do zod
  subiu para 16M de caracteres (data URL de 10 MiB ≈ 13,98M) com a
  mesma mensagem, para arquivo de 11–13 MB receber o erro claro em vez
  do erro cru de schema. `client/src/fields.ts` acompanhou.
- **Docs**: política/inventário LGPD e `docs/finfo-actions.md`
  atualizados de 350 KB/450000 para 10 MB/16000000.
- **Versão 1.1.2** em `package.json`, `package-lock.json` e
  `desktop-electron/package.json` (sem .exe novo; desktop carrega o
  site remoto). Sem migração de banco.

## Provas

- `bun run typecheck` exit 0; `bun run build` exit 0 (bundle contém o
  texto "até 10 MB").
- Novo `scripts/smoke-user-photos.mjs` contra servidor local com banco
  temporário: **14/14 PASS** — avatar GIF 9 MB aceito e preservado
  byte a byte no estado, 10 MB exatos aceitos, 10 MB + 1 byte / 11 MB /
  13 MB recusados com mensagem clara e avatar anterior intacto; banner
  9 MB aceito / 11 MB recusado; ícone de grupo 9 MB aceito na criação /
  11 MB recusado; avatar por servidor 9 MB aceito / 11 MB recusado;
  avatar padrão e limpar continuam funcionando.
- Regressão no mesmo servidor: smoke-discord OK, smoke-dm-privacy OK,
  smoke-roles OK. smoke-stream 10/13 — as 3 falhas são token LiveKit
  503 porque o LiveKit não está configurado no ambiente local, sem
  relação com esta mudança.
- Servidor de teste parado ao terminar; banco temporário em /tmp.

## Pacote

- `finfo-1.1.2-discord.zip` — **165 arquivos, 1.913.846 bytes,
  SHA256 `7f1c7501ea0a77997e0768cdf90b4485087dcfcb29814612555bc99df93eb039`**,
  `unzip -t` OK, sem node_modules/dist/.env/.db. Mesmo manifesto da
  1.1.1 + `scripts/smoke-user-photos.mjs`.

## Limites honestos

- Foto/GIF de 10 MB fica guardado como data URL no banco e viaja no
  estado para quem vê o perfil/grupo — GIF grande de verdade pesa na
  lista de membros e no carregamento. Foto parada não sofre disso
  (reduzida no cliente); o peso só aparece em GIF animado grande ou
  link externo. Se incomodar, o próximo passo é servir avatar/banner
  por URL própria com cache em vez de embutir no estado.
- Link http(s) de imagem continua sem limite de tamanho do arquivo
  remoto (o servidor não baixa o link para conferir) — igual a antes.
- Redução da foto parada no cliente não foi provada em navegador real
  (sem Chromium nesta VM); o caminho é o mesmo `downscalePhoto` já em
  uso no avatar/ícone, agora também no banner e com recompressão de
  arquivo pesado. Reteste visual: enviar foto >350 KB e GIF grande no
  avatar/banner após publicar.

## Deploy pendente (browser principal, após aprovação do Allef)

Publicar o ZIP 1.1.2 na RTCloud conferindo nome/tamanho no caminho
exato (1.913.846 bytes), regravar o comando de início permanente e
conferir o valor real após recarregar (memória já 1 GB). Sem migração.
Conferir: avatar/banner com foto acima de 350 KB e GIF grande entram;
arquivo acima de 10 MB recusa com a mensagem clara. Fechar
janela/aba ao terminar.
