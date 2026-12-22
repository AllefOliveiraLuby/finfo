# FinFo 1.1.3 — Página pública + download (pronta, NÃO publicada)

Pedido do Allef: página para a pessoa conhecer o sistema, com opção de
download, na ideia da home do Discord.

## O que foi criado

- `client/src/landing.tsx` — landing page pt-BR estilo Discord:
  barra superior (logo, Recursos / Como funciona / Baixar, botão Entrar),
  hero blurple "Sua comunidade, do seu jeito." com CTAs **Baixar para
  Windows** e **Abrir o FinFo no navegador**, screenshot real do canal,
  grade de 6 recursos (voz RNNoise, stream ao vivo, canais, cargos,
  DM privada, perfil/foto 10 MB), seção de voz/stream com mock da grade
  AO VIVO, seção "Privado é privado" com screenshot real da DM,
  "Comece em menos de um minuto" em 3 passos, seção final de download
  e rodapé com Privacidade/Termos/Versões.
- Screenshots reais reaproveitados: `client/src/landing/canal.png`
  (PREVIA-CANAL-1.1.1) e `dm.png` (PREVIA-DM-1.1.1). A prévia antiga de
  stream não foi usada (mostrava "Tags & Cargos", já removido) — virou mock.
- Download: instalador oficial da release atual
  `https://github.com/AllefOliveiraLuby/finfo/releases/download/v1.0.23/FinFo_1.0.23_x64-setup.exe`
  — link conferido com HTTP 200 em 2026-12-15. O app de desktop carrega o
  site remoto, então abre sempre a versão mais nova do FinFo. Link para
  todas as releases também na página.

## Onde aparece (sem quebrar o app)

- Raiz `/` no navegador **sem login**: landing primeiro; "Entrar"/"Abrir
  no navegador" leva à tela de login normal.
- `/download` e `/conhecer`: landing para qualquer visitante (logado vê
  "Abrir o FinFo"); rotas servidas pelo servidor (`serveStatic`).
- **Não** aparece para: usuário logado na raiz, app de desktop
  (Electron), nem quem chegou por link de convite (convite tem prioridade).
- Meta description do `client/index.html` atualizada (saiu a menção a
  Loja de Powers/trade).

## Provas

- `bun run typecheck` exit 0; `bun run build` exit 0 (screenshots viraram
  assets do bundle).
- Servidor local (porta 3921, banco temporário): `/`, `/download`,
  `/conhecer`, `/invite/...` e `/privacidade` todos 200; health ok.
- Screenshot Full HD 1920×1080 da landing renderizada de verdade:
  `PREVIA-LANDING-1.1.3.png` (conferido visualmente, inclusive seções
  de recursos/stream/DM em captura alta).
- DOM renderizado contém hero, 2 CTAs de download com a URL do .exe e
  as seções. Servidor de teste parado ao terminar.
- ZIP da 1.1.2 em publicação **intacto** (SHA256 conferido, igual ao
  relatório da 1.1.2).

## Pacote

- Versão **1.1.3** (package.json, package-lock, desktop-electron).
- `finfo-1.1.3-discord.zip` — 168 arquivos, 2.122.460 bytes,
  SHA256 `635db84e1c1f40f9783e7fb2855367d6c39bf036292b3271d680294ab9e926ad`,
  `unzip -t` OK, sem node_modules/dist/.env/.db. Mesmo formato da 1.1.2
  (lista de arquivos dela + landing e 2 screenshots). Sem migração.

## Limites honestos

- Clique "Entrar" não exercitado em navegador real (headless sem clique);
  o caminho é o mesmo estado que já alternava convite/login.
- Instalador continua sendo o da release v1.0.23 (sem .exe novo); como o
  desktop carrega o site remoto, o conteúdo é o atual.
- Responsivo por classes Tailwind (mobile empilha), mas a prova visual
  foi em Full HD desktop, como pedido.

## Deploy (browser principal, após aprovação do Allef)

1. Publicar `finfo-1.1.3-discord.zip` na RTCloud conferindo tamanho exato
   (2.122.460 bytes) no caminho recebido.
2. Regravar o comando de início permanente e conferir o valor real após
   recarregar (memória 1 GB já).
3. Conferir: deslogado abre a landing, Entrar leva ao login, logado abre
   direto no app, `/download` mostra a página, grupo Nego intacto.
   Fechar janela/aba ao terminar.
