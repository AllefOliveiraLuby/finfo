# Deploy FinFo 1.1.0 Discord — RTCloud (aprovado por Allef 2026-12-15 11:56)

Pacote conferido: `~/workspace/finfo-discord/finfo-1.1.0-discord.zip`
- 187 arquivos, 1.912.136 bytes
- SHA256 `a935367a3f993721f48393037ffd0227ea1287fa13695e17e3ea9a9460c7b6d9`
- `unzip -t` OK; sem node_modules/client/dist/.env/.db; migração 0036 presente
- Versão 1.1.0 em package.json, package-lock.json e desktop-electron/package.json (sem .exe novo; desktop carrega site remoto)
- Typecheck+build exit 0; smoke Discord 17/17; smoke stream 13/13 (LiveKit dummy local)
- Backup prévio: `~/workspace/backups/finfo-original-1.0.25-20261215/`

## Ordem obrigatória no Chrome do Allef
1. RTCloud: publicar o ZIP acima primeiro (Commit), conferindo nome/tamanho no caminho exato.
2. DEPOIS regravar em Geral → Aplicar ambiente o comando de início longo:
   `cd node_modules/bun && node install.js && cd ../.. && npm run build && npm run start`
3. Recarregar a página e conferir o valor real salvo (placeholder cinza não vale), instância Online/No ar.
4. Abrir https://finfo.rtsystems.app — conferir bundle novo (≠ index-py0fpfmv.js da 1.0.25), login/grupo Nego intacto, sem Loja de Powers/Coins, presença/status, canal de voz abre tela direto (sem aba Voz & Tela).
5. Migração 0036 roda na subida (irreversível; backup existe).
6. Fechar janela/aba do navegador ao terminar.

Limites: voz/câmera/stream reais com Magri só no reteste do Allef; docs históricas/LGPD ainda mencionam Coins/Powers; sidebar mantém itens próprios.
