# FinFo → arquitetura do Discord: plano de execução da migração

**Data:** 2026-12-11 · **Versão ao vivo no início do plano:** 1.0.20 · **Status:** plano aprovado pelo Allef em 2026-12-11 14:21 — executar por fases, sem derrubar a 1.0.20.

> Regra nº 1 do plano: nada de big-bang. O FinFo continua no ar em cada fase. O contrato `POST /actions` (223 actions) é congelado e não muda para o cliente durante a migração — os serviços novos entram por trás dele. A única janela de manutenção prevista é o cutover do banco (Fase 1), de minutos, agendada com o Allef.

## 1. Veredito curto

**Dá para fazer? Sim.** Nada aqui exige reescrever o FinFo do zero: o cliente React já é o mesmo modelo do Discord, a voz já é WebRTC e a tela já usa SFU (LiveKit). O que muda é o que está por trás: banco, tempo real, separação em serviços, escala de voz e infra.

**Quanto tempo, com quantas pessoas?** Com 1 desenvolvedor (eu, como agente, + o Allef aprovando e testando no PC dele): **6 a 10 meses** para o núcleo (Fases 0–4: Postgres, gateway Elixir, serviços, voz em escala). **10 a 16 meses** para a paridade completa (inclui busca/cache em escala, mobile React Native e infra multi-região). Com 2–3 devs experientes, o núcleo cai para **3 a 5 meses** e o total para **8 a 12 meses** — as fases 2, 3 e 4 têm partes paralelizáveis, mas a Fase 1 (banco) é sequencial e trava todo o resto.

**O que NÃO vale a pena copiar, mesmo com a decisão de migrar:** SFU próprio em C++ (o LiveKit já é o SFU — escrever um do zero é 12–24 meses de um time, e o Discord só fez isso porque nenhum SFU pronto atendia a escala dele); ScyllaDB antes de ter volume (o FinFo tem dezenas de mensagens por dia; ScyllaDB só se justifica a partir de milhões de mensagens/dia); 850 servidores de voz / 300 cidades (o FinFo tem 1 VPS); serviços em Rust (não existe hoje nenhum caminho quente no FinFo que justifique trocar TypeScript por Rust). Esses itens ficam como "só se a escala pedir", com gatilhos objetivos na §5.

## 2. Mapa do FinFo hoje (medido no código, 2026-12-11)

Árvore: `~/workspace/goals/tracfe-desktop-app/files/finfo-standalone/` (versão 1.0.20).

### 2.1 Tamanho do código

| Parte | Arquivos | Linhas |
|---|---|---|
| `server/src/` | 14 arquivos `.ts` | **19.576** |
| `client/src/` | 17 arquivos | **31.462** |
| `desktop-electron/` | `main.js` + `preload.js` (+ stub RNNoise) | **1.461** |
| **Total (TS/JS, sem `node_modules`/`dist`)** | | **52.122** |

Concentração (é aqui que mora o risco de qualquer migração):

- `server/src/actions.ts`: **14.549 linhas (74% do servidor)** — 223 actions RPC, 528 chamadas `db.*`, tudo no mesmo arquivo. É o monolito dentro do monolito.
- `client/src/App.tsx`: **27.609 linhas (88% do cliente)** — toda a UI num arquivo só.
- `server/src/schema.ts`: 1.233 linhas, **66 tabelas**, **35 migrações** Drizzle (0001–0035).

### 2.2 O contrato de API (é o que permite migrar sem quebrar o cliente)

- **223 actions RPC** em `POST /actions` (`{ action, args } → { data } | { error }`), cada uma com schema Zod de request/response. O cliente (`client/src/api.ts`) é um Proxy tipado sobre `typeof Actions` — ou seja, o contrato é o tipo; mudar o servidor sem mudar o contrato não quebra o cliente.
- **REST v1** (`server/src/dev-api.ts`, 941 linhas, ~16 rotas): plataforma de desenvolvedores (apps, bots, OAuth2, presence, gateway discovery). Uso pequeno hoje.
- **Webhooks** `POST /webhooks/:id/:token` (formato do Discord).
- **Rotas**: `/health`, `/privacidade`, `/termos`, `/invite/*`, `/livekit/token`, `/oauth2/*`, estático `client/dist`.

### 2.3 Banco de dados

- **SQLite, arquivo único** `./data/finfo.db`, via `bun:sqlite` + Drizzle. O `bun:sqlite` aparece em **1 único import** (`server/src/db.ts`) — todo o resto fala com o banco pelo Drizzle. Isso é ótimo para a migração: o acoplamento ao SQLite é fino.
- SQLite-específico no código: **4 usos de `sql\`...`` cru** (`count(*)`, `IS NOT NULL`) e vários `like()` com `%...%` (busca de mensagens, menções, notificações) — todos portáveis para Postgres com ajuste pequeno, exceto a semântica de `LIKE` (case-insensitive no SQLite, case-sensitive no Postgres — precisa `ILIKE`).
- WAL ligado; `PRAGMA foreign_keys = ON`.
- **O banco vive dentro dos arquivos da aplicação na RTCloud** (sem volume separado; 10 GB por app) — backup é manual, no painel, antes de cada redeploy. O DB local de teste tem 241 KB; produção tem 8 membros e poucas mensagens — migração de dados é coisa de minutos.
- **Acoplamentos globais que dificultam separar serviços** (achados no código):
  - `profile`: **uma única linha global (id = 1)** — Coins, tema, lifetime. Não tem dono.
  - `ownedMagics`: **sem `userId`** — powers comprados são globais, não por usuário.
  - `ownedBanners`: por usuário (ok).
  - Nick color/glow, pawnFx e statusText: **por usuário desde a migração 0035** (1.0.19/1.0.20) — já estão no modelo certo.
  - Sessões: token opaco na tabela `sessions`, TTL 30 dias, renovação deslizante. Funciona, mas é sessão em banco — para microsserviços precisa virar token validável sem bater no banco a cada request (ou um serviço de sessão dedicado).
  - `loadState`/`getState` devolve **o estado inteiro** (perfil + grupos + membros + salas + powers) numa action só — é o acoplamento mais forte: qualquer serviço novo precisa saber montar esse estado ou o cliente precisa passar a carregar por partes.

### 2.4 Tempo real hoje — o achado mais importante

- Existe um **gateway WebSocket** no servidor (`/gateway`, `server/src/dev-gateway.ts`, 413 linhas): Hello/Identify/Heartbeat (30 s)/Resume, `broadcastToGroup`, `broadcastToApp`, `broadcastPresence`, `broadcastTyping`. Emite `MESSAGE_CREATE`, `MESSAGE_DELETE`, `PRESENCE_UPDATE`, `TYPING_START`, etc. (20 pontos de broadcast em `actions.ts`).
- **Mas o cliente NÃO conecta no gateway: 0 conexões WebSocket no `client/src`.** O tempo real do FinFo hoje é **polling**:
  - Chat/estado: `loadState` por **poll a cada 5 s**.
  - Voz: **poll de sinalização a cada 600 ms** na tabela `voiceSignals` do SQLite (offer/answer/ICE escritos e lidos no banco — o banco é o barramento de sinalização).
  - Heartbeat de voz + presença: polls separados.
- Consequência: o gateway é código morto do ponto de vista do cliente. A Fase 2 não é "trocar o gateway" — é **ligar o tempo real de verdade pela primeira vez** (e o polling continua como fallback).

### 2.5 Voz e tela hoje

- **Voz: malha P2P WebRTC** (cada par abre `RTCPeerConnection` com cada outro; `N×(N−1)/2` conexões — funciona com 8 pessoas, degrada acima de ~10–15). Sinalização via `voiceSignals` no SQLite. **TURN** embutido do LiveKit na VPS (`srv2249740.hstgr.cloud:3478`), credencial efêmera de 6 h assinada no servidor.
- **Tela: LiveKit SFU** (não P2P). O servidor FinFo só **assina tokens JWT** (`server/src/livekit.ts`, 136 linhas; token de 6 h, sala `finfo-tela-<roomId>`, `canPublish` só para o transmissor). O SFU roda na VPS Hostinger (KVM 2, 2 vCPU, 8 GB, R$ 42,99/mês, validade 2027-01-07).
- **Sem E2EE hoje.** Sem detecção de jogo/overlay. Sem regiões de voz.
- Cliente de tela: `client/src/livekit.ts` (531 linhas), `ScreenShareSession`, qualidade 480p–Fonte, 15/30/60 fps.

### 2.6 Cliente e desktop

- React 19 + Tailwind 4, build com `Bun.build` (`client/build.mjs`), 2 chunks (`index-s9qdkkad.js` + `index-drz7yqf7.js` na 1.0.20).
- Electron 44 (`desktop-electron/`): `main.js` 1.171 linhas (janela, tray, deep links `finfo://invite` e `finfo://auth`, `desktopCapturer`, auto-updater via electron-updater, IPC de clipboard/keepalive/always-on-top), `preload.js` 290 linhas. Sem app mobile.
- Dependências do servidor: `bun 1.3.10`, `drizzle-orm 0.45.2`, `livekit-client` + `livekit-server-sdk`, `react`, `zod`, `tailwindcss`. Nada de Elixir, Rust, Redis, Elasticsearch ou ScyllaDB.

### 2.7 Infra e operação hoje

- **RTCloud** (nuvem brasileira, plano Carbon): 1 instância, tipo Site ou API, repo `finfo/main`, deploy por ZIP manual + comando de início longo. Banco dentro da app. Sem staging, sem CI, sem observabilidade (logs no painel).
- **VPS Hostinger** só para o LiveKit.
- **Rede de segurança para a migração: bateria de API com 1.585 testes** (`test-api.sh`, servidor fresco + banco limpo) + smokes Electron/Xvfb. A bateria é o gate: nenhuma fase é dada como pronta sem 1585/0.

## 3. Componente a componente: Discord → FinFo hoje → o que mudar → complexidade → vale a pena?

Complexidade: **B** = baixa (dias), **M** = média (1–4 semanas), **A** = alta (1–3 meses), **MA** = muito alta (3+ meses ou time inteiro). Esforço em "1 dev" (agente + Allef aprovando/testando).

| # | Componente Discord | FinFo hoje | O que precisa mudar | Complexidade | Vale a pena agora? |
|---|---|---|---|---|---|
| 1 | Gateway Elixir/BEAM (1 processo por guild e por sessão; milhões de WS) | Gateway WS existe no servidor (413 linhas) mas **o cliente não conecta**; tempo real é polling (5 s chat, 600 ms voz) em cima do SQLite | Ligar o cliente no gateway; depois reescrever o gateway em Elixir (ou manter em Bun e só trocar quando o nº de conexões exigir). Inclui curva de aprendizado de Elixir/BEAM (linguagem e runtime novos para o projeto) | **A** (8–12 sem, inclui curva; 5–7 sem sem curva) | **Sim, mas em Bun primeiro.** O ganho imediato (fim do polling) não precisa de Elixir. Elixir só quando conexões simultâneas passarem de ~10 mil |
| 2 | API REST em Python (monolito) | Monolito Bun + 223 actions RPC em `POST /actions` + REST v1 (~16 rotas) | Nenhuma troca de linguagem necessária: o monolito Bun JÁ é o equivalente do monolito Python. O trabalho é só separar em serviços (Fase 3), mantendo o contrato | **M–A** (8–12 sem, Fase 3) | **Sim, depois do banco.** Não reescrever em Python — zero ganho, todo o custo |
| 3 | Serviços quentes em Rust (read states, proxy de dados, media proxy) | Não existe nada equivalente; leitura de estado é `loadState` (estado inteiro numa action) + `db.*` direto em `actions.ts` | Extrair "read states" (o que cada usuário já leu) e um proxy de dados; reescrever em Rust | **A** (6–10 sem) | **Não agora.** Não há caminho quente no FinFo (8 usuários). Fazer em TypeScript primeiro; Rust só com métrica provando gargalo |
| 4 | Mensagens em ScyllaDB (trilhões; MongoDB → Cassandra → ScyllaDB) | Mensagens na tabela `messages` do SQLite, arquivo único | Migrar para Postgres primeiro (Fase 1). ScyllaDB só depois, se o volume justificar; exige remodelar o acesso (CQL, sem joins, denormalização) | **M** p/ Postgres (3–5 sem); **MA** p/ ScyllaDB (+6–10 sem) | **Postgres sim; ScyllaDB não.** Gatilho objetivo: >1 milhão de mensagens/dia ou banco >100 GB |
| 5 | Redis (cache) | Não existe; cada `loadState` lê o banco inteiro | Cache de sessão/presença/estado quente em Redis (ou Valkey); invalidar no broadcast | **B–M** (2–4 sem) | **Sim, na Fase 5.** Barato e reversível; mas sem pressa — o banco aguenta o volume atual |
| 6 | Elasticsearch (busca) | Busca por `LIKE '%...%'` no SQLite (`searchMessages`) — lenta e sem ranking | Indexar mensagens em Elasticsearch (ou Postgres full-text search como passo intermediário, quase de graça) | **B** p/ Postgres FTS (1–2 sem); **M** p/ ES (3–5 sem) | **Postgres FTS sim; ES só depois.** ES é outro cluster para operar |
| 7 | Cassandra (read states) | `userRoomRead` / `markRoomRead` no SQLite | Junto com o item 3: read states saem do SQLite para o serviço dedicado (Postgres ou Cassandra, se um dia houver) | **M** (dentro da Fase 3) | **Não agora.** Tabela pequena, sem problema |
| 8 | SFU próprio em C++ + 850 servidores de voz + borda em 300 cidades | LiveKit SFU (open source, em Go) numa VPS única; voz P2P em malha | Escalar o LiveKit (multi-nó / LiveKit Cloud / regiões), não escrever SFU. Voz P2P vira SFU para todos (fim da malha) | **M** (4–8 sem) | **Sim, na Fase 4.** Escrever SFU próprio: **não, nunca** — é 12–24 meses de time e o LiveKit já resolve |
| 9 | DAVE (E2EE em chamadas, desde mar/2026) | Sem E2EE em voz/vídeo/tela | Ativar E2EE do LiveKit (chave compartilhada por sala) no cliente e no servidor; DAVE (MLS) só se um dia exigir o protocolo exato do Discord | **M** (2–4 sem) | **Sim, na Fase 4.** LiveKit E2EE cobre a necessidade; DAVE exato é overkill |
| 10 | Cliente React + Electron, motor de áudio nativo em C++ | React 19 + Electron 44; áudio via WebRTC do Chromium; RNNoise só como esqueleto | Nada estrutural: o cliente já é o modelo do Discord. Motor de áudio nativo (C++) só se o RNNoise em WASM (plano 1.1.0) provar não bastar | **B** (0 — já existe) | **Já está.** Não mexer |
| 11 | React Native (mobile) | Não existe; "sistema desktop, não é para celular" é regra do Allef | App novo em React Native compartilhando o contrato `/actions` e o gateway | **A** (10–16 sem) | **Só se o Allef mudar a regra.** Hoje é proibido pelo escopo; fica como Fase 6 condicional |
| 12 | Infra Google Cloud + Kubernetes, multi-região | RTCloud (1 instância) + VPS Hostinger; deploy ZIP manual; sem staging/CI/observabilidade | Containerizar (Dockerfile já existe, guardado), CI, staging, Kubernetes/GCP, multi-região — por último | **A–MA** (6–10 sem + contínuo) | **Em partes.** CI + staging sim, já na Fase 0. Kubernetes/multi-região só com escala |
| 13 | Presença (serviço dedicado, em memória, por sessão) | Presença em memória (`dev-presence.ts`, 126 linhas) + broadcast pelo gateway; funciona, mas acoplada ao monolito | Extrair para o serviço de gateway/presença na Fase 2; sem mudança de modelo | **B–M** (dentro da Fase 2) | **Sim, junto com o gateway** |
| 14 | Sharding por guild (1 processo Elixir por servidor) | Sem sharding; 1 processo Bun serve tudo | Só faz sentido com Elixir (Fase 2) e com volume; no Postgres, o equivalente é particionar por `groupId` | **A** (dentro da Fase 2/3) | **Não agora.** Shard de 8 membros é piada; gatilho: >10 mil grupos ativos |

## 4. Plano de execução em fases (ordem certa, app no ar o tempo todo)

Estratégia geral: **strangler fig** — o monolito continua servindo tudo; cada fase extrai ou troca uma parte por trás do contrato `POST /actions` congelado. Nenhuma fase muda o cliente de forma incompatível. Rollback de cada fase = voltar a apontar para o componente antigo. A bateria de 1.585 testes é o gate de todas as fases: **1585/0 ou a fase não fecha**.

### Fase 0 — Preparação e segurança (1–2 semanas, 1 dev)

**Objetivo:** poder migrar sem medo de perder dado nem de ficar sem volta.

1. **Backup automático do SQLite** (hoje é manual, no painel): script diário com cópia do `finfo.db` para fora da RTCloud + teste de restore. Sem isso, nenhuma migração de banco começa.
2. **Ambiente de staging**: segunda app na RTCloud (ou VPS) com cópia do banco, onde cada fase é validada antes de ir para a produção.
3. **Congelar o contrato**: documentar as 223 actions (`finfo-api.md` já existe — completar) e travar: nenhuma action muda de assinatura durante a migração; action nova só com versão.
4. **CI mínimo**: typecheck + bateria 1585 a cada push no GitHub (hoje só há workflows de build do `.exe`).
5. **Observabilidade mínima**: log estruturado + métricas básicas (latência do `/actions`, nº de conexões, tamanho do banco) — sem isso, não dá para saber se uma fase piorou algo.

**Como mantém no ar:** não toca em produção; só adiciona backup, staging e CI.
**Risco:** baixo. **Custo novo:** ~US$0–10/mês (staging pode ser a VPS que já existe).
**Critério de saída:** restore de backup testado + staging no ar + CI verde.

> **Status da Fase 0 — CONCLUÍDA 2026-12-11 (código pronto; instalação pendente).** Backup automático com endpoint `GET /admin/backup` (token dedicado `FINFO_ADMIN_BACKUP_TOKEN`) + scripts `scripts/backup-fetch.sh` / `scripts/restore-test.sh`; restore realmente testado com bateria completa 1585/0 contra o banco restaurado (Bun 1.4.4 não tem `db.backup()` — snapshot via `Database.serialize()` + `integrity_check`). Contrato congelado em `docs/finfo-actions.md` (223 actions, 709 campos, checagem 11/11). CI em `.github/workflows/ci.yml` (typecheck + build + bateria, simulação local 1585/0). Observabilidade com `GET /metrics` (público, só contadores) + log JSON por action. Detalhes em `docs/fase0-backup-observabilidade.md` e `docs/staging.md`. **Pendentes de instalação:** cron de backup na VPS (precisa do Allef no terminal web da Hostinger) + `FINFO_ADMIN_BACKUP_TOKEN` na RTCloud; criar o staging `finfo-staging` no painel (passo 0: confirmar se o plano Carbon permite 2ª app e o custo); primeira execução real do CI no GitHub. Custo novo confirmado: US$ 0/mês (backup na VPS existente; CI grátis em repo público); staging ~US$ 0–10/mês pendente de confirmação no painel.

### Fase 1 — Banco: SQLite → Postgres gerenciado (3–5 semanas, 1 dev) — TRAVA TODO O RESTO

**Objetivo:** sair do arquivo único. Sem isso, não existe microsserviço (dois serviços não podem escrever no mesmo SQLite com segurança) nem escala.

1. **Portar o schema** (66 tabelas, 35 migrações): trocar o driver Drizzle `bun-sqlite` → `postgres` (`drizzle-orm/node-postgres` ou o driver do Bun). Pontos de atenção medidos: 4 usos de `sql` cru, `LIKE` → `ILIKE` na busca, `INTEGER PRIMARY KEY AUTOINCREMENT` → `serial`/`identity`, `PRAGMA`s removidos, timestamps em ms (manter como `bigint`, não mudar o modelo).
2. **Separar o `profile` global e o `ownedMagics` global**: criar `userId` em `owned_magics` e mover Coins/tema para `users` (ou tabela `user_settings`). É a única mudança de modelo obrigatória — sem ela, os serviços não conseguem isolar dados por usuário. Migração de dados: atribuir os powers/Coins atuais ao Allef (único dono real hoje) e documentar.
3. **Migrar os dados**: banco de produção é minúsculo (8 membros) — export SQLite → import Postgres em minutos, com script de verificação linha a linha (contagem por tabela antes/depois).
4. **Cutover**: a única janela de manutenção do plano. Agendar com o Allef (madrugada, ~15–30 min): parar o app, migrar, apontar `DATABASE_URL` para o Postgres, subir, rodar a bateria contra a produção (leitura) e reabrir. Rollback: voltar `DB_PATH` para o SQLite (o arquivo continua intacto).
5. **Rodar em dual-read por 1 semana** (Postgres como escrita, SQLite como backup de leitura) e só depois aposentar o SQLite.

**Como mantém no ar:** staging primeiro com cópia real do banco; cutover curto e agendado; rollback imediato.
**Riscos:** perda de dado na migração (mitiga: verificação por tabela + backup); diferença de semântica SQL (mitiga: bateria 1585 cobre quase tudo); `loadState` pesado no Postgres sem índice (mitiga: índices nas chaves que já existem — hoje só 15 tabelas têm índice).
**Custo novo:** Postgres gerenciado ~US$0–25/mês no início (Supabase Pro US$25/mês; Neon a partir de ~US$19/mês; confirmar na página do fornecedor antes de comprar). Manter a RTCloud e a VPS como estão.
**Critério de saída:** 1 semana em Postgres com 1585/0 + restore testado + SQLite arquivado.

### Fase 2 — Tempo real: ligar o gateway, depois Elixir (5–7 semanas em Bun; +4–6 semanas se for para Elixir — total 8–12)

**Objetivo:** acabar com o polling e ter push de verdade. Em duas sub-fases, para não apostar tudo numa linguagem nova de uma vez.

**2a. Ligar o gateway em Bun (2–3 semanas):**
1. Cliente passa a abrir o WebSocket `/gateway` (que já existe no servidor) e a tratar `MESSAGE_CREATE`, `PRESENCE_UPDATE`, `TYPING_START` etc.
2. Polling de 5 s vira fallback (se o WS cair, volta a poll; se voltar, resume com o `Resume` do gateway).
3. Sinalização de voz sai da tabela `voiceSignals` (poll de 600 ms no banco) e passa a ir pelo gateway (mensagens efêmeras, sem persistir). A tabela fica como fallback por uma versão.

**2b. Reescrever o gateway em Elixir (4–6 semanas, inclui a curva de aprendizado):**
1. Serviço Elixir/BEAM com 1 processo por grupo e 1 por sessão (o modelo do Discord), falando o mesmo protocolo `/gateway` — o cliente não percebe a troca.
2. Service discovery simples (o gateway precisa saber onde está cada sessão; começar com 1 nó, sem cluster distribuído).
3. Cutover por flag: uma parte dos grupos vai para o gateway Elixir, o resto fica no Bun; migração gradual.

**Como mantém no ar:** gateway Bun e Elixir coexistem; o cliente tem fallback para polling; cutover por grupo.
**Riscos:** Elixir é linguagem e runtime novos para o projeto (mitiga: 2a entrega o valor sem Elixir; 2b só começa com protótipo validado em staging); sessão/presença em memória precisam de handoff no deploy (mitiga: presença é efêmera por desenho — reconecta e pronto).
**Custo novo:** ~US$0–20/mês (1 VM pequena ou Fly.io; o gateway Elixir é leve).
**Critério de saída:** polling de chat desligado para todos os grupos; latência de mensagem <1 s medida; 1585/0.

### Fase 3 — Separação em serviços (8–12 semanas, 1 dev; paralelizável com a Fase 4 a partir da metade)

**Objetivo:** quebrar o monolito de 14.549 linhas em serviços, sem mudar o contrato do cliente.

Ordem (do menor acoplamento para o maior; cada serviço sai por trás do mesmo `POST /actions`):

1. **Serviço de auth/sessões** (2–3 sem): registro, login, Google OAuth, sessões. Troca o token opaco em banco por JWT assinado (validável sem bater no banco) ou mantém o token com cache. É o primeiro porque todos os outros dependem dele.
2. **Serviço de mensagens** (2–3 sem): `sendMessage`, `listMessages`, reações, pins, threads, busca (Postgres FTS aqui). É o maior volume de actions.
3. **Serviço de presença/read states** (1–2 sem): presença em memória (já é), `markRoomRead`, `userRoomRead`. Em TypeScript — Rust só se a métrica pedir (não vai pedir tão cedo).
4. **Serviço de grupos/moderação** (2–3 sem): grupos, cargos, convites, automod, auditoria.
5. **Serviço de loja/powers** (1–2 sem): catálogo, compra, equipar. Aqui mora a dívida do `profile`/`ownedMagics` global — já resolvida na Fase 1.

Infra de apoio (junto): service discovery (começar com DNS/env vars, não com Consul/etcd), tracing mínimo, e um **API gateway fino** na frente (roteia `/actions` para o serviço certo pelo nome da action; o cliente continua chamando o mesmo endpoint).

**Como mantém no ar:** um serviço por vez; o monolito continua respondendo as actions que ainda não migraram (roteamento por nome); rollback = reverter a rota.
**Riscos:** o `loadState` (estado inteiro numa action) atravessa todos os serviços — resolver com um agregador no API gateway que chama os serviços em paralelo (mitiga: cache do estado quente no Redis, Fase 5); falha em cascata entre serviços (mitiga: timeout + fallback para o monolito por 1 versão).
**Custo novo:** +US$20–50/mês (mais instâncias pequenas; ou 1 VPS maior rodando os serviços em containers).
**Critério de saída:** monolito reduzido a roteador + `loadState`; cada serviço com deploy independente; 1585/0.

### Fase 4 — Voz e mídia em escala (4–8 semanas, 1 dev)

**Objetivo:** voz que escala além de ~10 pessoas por sala e tela com qualidade global.

1. **Fim da malha P2P**: todo mundo passa a publicar no SFU (LiveKit) — voz e tela no mesmo SFU. A malha fica como fallback por 1 versão e depois sai.
2. **LiveKit multi-nó ou LiveKit Cloud**: começar com LiveKit Cloud (Build US$0 → Ship a partir de US$50/mês, 150.000 min WebRTC/mês, verificado em dez/2026) e só voltar a self-host multi-região se o custo justificar. A VPS atual vira TURN de reserva.
3. **E2EE**: ativar a E2EE do LiveKit (chave por sala, gerenciada pelo servidor FinFo) para voz, vídeo e tela. Não é o DAVE do Discord (protocolo MLS), mas entrega a mesma garantia ao usuário: nem o SFU escuta. DAVE exato fica fora do escopo — documentar como divergência consciente.
4. **Regiões de voz**: quando houver usuários fora do Brasil, rotear para o SFU mais próximo (LiveKit Cloud já tem regiões; self-host exigiria VPS por região).
5. **Qualidade adaptativa** (já existe em parte): simulcast + Dynacast no LiveKit; manter os presets aprovados (480p–Fonte, 15/30/60 fps).

**Como mantém no ar:** LiveKit Cloud e VPS coexistem por token (o servidor escolhe por sala); P2P como fallback; migração de sala em sala.
**Riscos:** regressão de voz (mitiga: teste Allef↔Magri via TURN antes e depois; a bateria não cobre mídia — smoke de voz real é obrigatório); custo por minuto (mitiga: alerta de gasto; Build cobre 5.000 min/mês grátis).
**Custo novo:** US$0–50/mês no início (LiveKit Cloud Build/Ship); a VPS de R$42,99/mês continua até a migração provar-se.
**Critério de saída:** sala de 20 pessoas com voz estável no SFU; E2EE ligado; P2P removido; smoke de voz aprovado pelo Allef.

### Fase 5 — Dados em escala: cache + busca (3–6 semanas, 1 dev) — ScyllaDB só com gatilho

1. **Redis/Valkey** (1–2 sem): cache de sessão, presença e estado quente; invalidação no broadcast do gateway. Upstash gratuito até 10 mil comandos/dia; pago a partir de ~US$10/mês (confirmar).
2. **Busca**: Postgres full-text search primeiro (1–2 sem, quase de graça). Elasticsearch só se a busca ficar lenta com volume (3–5 sem, Elastic Cloud a partir de ~US$16–30/mês para instância pequena — confirmar).
3. **ScyllaDB — NÃO nesta fase.** Gatilhos objetivos para reconsiderar: >1 milhão de mensagens/dia, ou banco de mensagens >100 GB, ou latência p99 de leitura de histórico >500 ms por 2 semanas seguidas. Se um dia chegar lá: +6–10 semanas (remodelar mensagens para CQL, denormalizar, dual-write, migração histórica). Custo: sem preço público — só orçamento (proxy gerenciado ~US$16–169/mês por nó conforme tamanho; self-hosted grátis sob licença source-available até 10 TB/50 vCPU).

**Critério de saída:** `loadState` <200 ms p95; busca <500 ms.

### Fase 6 — Mobile React Native (10–16 semanas, 1 dev) — CONDICIONAL

Só começa se o Allef mudar a regra "sistema desktop, não é para celular". Reaproveita tudo: contrato `/actions`, gateway, SFU. Trabalho: app novo (navegação, notificações push, voz em background no mobile, publicação nas lojas). **Não entra no cronograma sem decisão explícita do Allef.**

### Fase 7 — Infra de massa (6–10 semanas + contínuo) — CONDICIONAL

Kubernetes no GCP, multi-região, observabilidade completa (tracing distribuído, alertas), testes de carga. Gatilho: >10 mil usuários simultâneos ou >1.000 grupos ativos. Custo: GKE ~US$74/mês só de gerenciamento de cluster + nós (a partir de ~US$50–100/mês por nó pequeno) — confirmar na calculadora do GCP antes de decidir. Até lá, RTCloud + VPS + serviços gerenciados bastam.

## 5. Custo de infra por fase (ordem de grandeza; confirmar na página do fornecedor antes de comprar)

| Fase | Infra nova | Custo mensal aproximado |
|---|---|---|
| Hoje | RTCloud (Carbon) + VPS Hostinger KVM 2 (R$ 42,99/mês) | ~R$ 43 + plano RTCloud |
| Fase 0 | Staging (reaproveita a VPS) + CI | ~US$ 0–10 |
| Fase 1 | Postgres gerenciado | US$ 0–25 |
| Fase 2 | 1 VM pequena p/ gateway | US$ 0–20 |
| Fase 3 | +2–3 instâncias pequenas / 1 VPS maior | +US$ 20–50 |
| Fase 4 | LiveKit Cloud (Build US$ 0 / Ship a partir de US$ 50) | US$ 0–50 |
| Fase 5 | Redis (~US$ 0–10) + busca (US$ 0–30) | US$ 0–40 |
| Fases 0–5 somadas | | **~US$ 50–200/mês** (R$ ~270–1.100/mês, câmbio a confirmar) |
| Fase 7 (massa) | GKE + multi-região + ScyllaDB | US$ 500+/mês — só com escala |

Fontes verificadas em 2026-12-11: LiveKit Cloud (Build US$ 0 com 5.000 min WebRTC/mês; Ship a partir de US$ 50/mês com 150.000 min; Scale a partir de US$ 500/mês com 1,5M min) e ScyllaDB Cloud (sem preço público; proxy gerenciado Elestio US$ 16/mês p/ 2 vCPU/4 GB/60 GB até US$ 169/mês p/ 16 vCPU/64 GB/600 GB; self-hosted grátis até 10 TB/50 vCPU sob licença source-available). Os demais valores são ordem de grandeza de mercado — confirmar antes de comprar.

## 6. Veredito final — como executar

**Como:** em 7 fases, na ordem 0 → 1 → 2 → 3 → 4 → 5 → (6 e 7 só com gatilho), técnica strangler fig por trás do contrato `POST /actions` congelado, com a bateria de 1.585 testes como gate de cada fase e rollback imediato em todas. A única janela de manutenção é o cutover do Postgres (15–30 min, agendado).

**Em quanto tempo, com quantas pessoas:**
- **Núcleo (Fases 0–4): 6 a 10 meses, 1 desenvolvedor** (eu, como agente, + Allef aprovando e testando). Com 2–3 devs: 3 a 5 meses.
- **Paridade completa (Fases 0–7, inclui mobile e infra de massa): 10 a 16 meses, 1 dev.** Com 2–3 devs: 8 a 12 meses.
- O gargalo não é código — é a **curva de Elixir/BEAM** (Fase 2b) e a **validação de voz ao vivo** (Fase 4), que só o Allef consegue confirmar no PC dele.

**O que NÃO copiar (divergências conscientes, com motivo):**
1. **SFU próprio em C++** — o LiveKit já é o SFU; escrever um é 12–24 meses de um time e não compra nada.
2. **ScyllaDB agora** — sem volume, é custo e operação à toa; Postgres aguenta até 1M mensagens/dia. Gatilho na §5.
3. **Serviços em Rust agora** — sem caminho quente, é trocar TypeScript por Rust pelo símbolo. Reavaliar com métrica.
4. **DAVE exato (MLS)** — a E2EE do LiveKit entrega a garantia ao usuário; o protocolo exato do Discord não muda nada para quem usa.
5. **Python para a API** — o monolito Bun já é o equivalente; reescrever é custo puro.
6. **850 servidores de voz / 300 cidades** — é consequência da escala do Discord, não uma decisão arquitetural que se copie. O equivalente do FinFo é LiveKit Cloud multi-região, quando houver usuário fora do Brasil.

**Primeiro passo concreto (Fase 0, esta semana):** backup automático do SQLite + staging + CI. Sem isso, a Fase 1 não começa.
