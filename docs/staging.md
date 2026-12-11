# FinFo — Ambiente de staging (Fase 0, item 2)

**Data:** 2026-12-11 · **Status:** documento de preparação — o staging ainda NÃO existe.
Nada aqui foi executado: a criação da app no painel será feita pelo agente
principal via navegador a partir das instruções exatas da §3.

**Regra de ouro:** staging é descartável, produção é intocável. O staging
NUNCA escreve na produção: banco separado, app separada, nenhum deploy
aponta para `finfo.rtsystems.app`. A bateria de testes NUNCA roda contra
produção (§5 explica por quê e como rodar certo).

Referências: plano de migração em `docs/arquitetura-discord-vs-finfo.md`
(§4, Fase 0, item 2); produção documentada em `README.md` (seção "Deploy
your own instance (RTCloud, Brazil)") e `.env.example`; LiveKit na VPS em
`deploy/livekit-vps/README.md`.

---

## 1. Decisão: segunda app na RTCloud (recomendada)

### 1.1 Opção recomendada — (a) segunda app na RTCloud: `finfo-staging`

Criar uma segunda aplicação no mesmo painel RTCloud onde já vive a
produção, com o mesmo tipo, o mesmo repo/branch e o mesmo fluxo de deploy
por ZIP + comando de início longo.

**Por que é a melhor opção:**

1. **Paridade exata com a produção.** O staging roda no mesmo ambiente que
   a produção: mesmo proxy, mesma porta 80, mesma variável `RTCLOUD_URL`
   preenchida automaticamente, mesmo fluxo de deploy (ZIP + comando de
   início) com as mesmas armadilhas já conhecidas (o Commit apaga o comando
   de início — ver §3.4). Validar no staging valida de verdade; validar
   num ambiente diferente valida outra coisa.
2. **Zero operação nova.** Nada de systemd, Caddy, certificado TLS, DNS ou
   firewall para gerenciar. O deploy do staging é o mesmo gesto do deploy
   de produção, que o Allef e o agente principal já fizeram várias vezes.
3. **Isolamento por construção.** Cada app RTCloud tem seu próprio sistema
   de arquivos (10 GB por app) e seu próprio `data/finfo.db`. O `DB_PATH`
   do staging é o mesmo valor (`./data/finfo.db`) e mesmo assim é outro
   arquivo, noutra app — não há como o staging escrever no banco de
   produção por engano de caminho.
4. **A VPS continua dedicada ao LiveKit.** O SFU de voz/tela é o componente
   mais sensível do FinFo (voz ao vivo do Allef e do Magri passa por ele).
   Não colocar um servidor web de testes na mesma máquina elimina o risco
   de um teste no staging degradar a voz da produção.
5. **Custo marginal esperado ~US$0–10/mês** (ver §6) — a confirmar no painel
   antes de criar (§7, pergunta aberta nº 1).

**Contras honestos:**

- O preço de uma segunda app no plano Carbon **não está confirmado**: pode
  ser incluída no plano, pode ser cobrada por app, ou pode exigir upgrade
  de plano. **Não criar a app antes de confirmar o preço no painel**
  (§3, passo 0). Se o preço for proibitivo, cair para a alternativa (b).
- O deploy continua manual (ZIP + painel), igual ao da produção — o staging
  não resolve isso; CI é o item 4 da Fase 0, separado deste documento.
- A RTCloud expõe só a porta HTTP 80 por app: o staging não serve para
  testar nada que precise de portas extras (não é o caso do app FinFo —
  o SFU fica na VPS, fora da RTCloud).

### 1.2 Alternativa — (b) staging na VPS Hostinger

Rodar o servidor Bun do FinFo na VPS que já existe (KVM 2, 2 vCPU, 8 GB
RAM, 100 GB NVMe, IP `189.12.108.202`, Ubuntu 26.04 LTS, validade
2027-01-07), ao lado do LiveKit, com systemd + Caddy como proxy reverso
com TLS, e uma cópia do banco em `/opt/finfo-staging/data/finfo.db`.

**Prós:** custo marginal **US$0** (a VPS já está paga — R$ 42,99/mês);
controle total do processo (logs, restart, acesso ao arquivo do banco
para rodar a bateria direto); deploy por `rsync`/`scp` em vez de ZIP.

**Contras (por que fica como alternativa):**

- **Divergência de ambiente:** sem o proxy da RTCloud, a variável
  `RTCLOUD_URL` não existe — é preciso definir `PUBLIC_URL` manualmente
  (e se ela estiver errada, o login Google quebra com
  `redirect_uri_mismatch`). Um bug que só existe atrás do proxy da RTCloud
  não aparece no staging da VPS, e vice-versa.
- **Risco para a voz da produção:** o LiveKit divide CPU/RAM/disco com um
  servidor web de testes. Um teste de carga ou um loop no staging pode
  degradar a voz e a tela de quem está usando a produção.
- **Mais operação:** systemd, Caddy, certificado, firewall e DNS passam a
  ser responsabilidade nossa; cada deploy é um procedimento novo, diferente
  do da produção, com mais passos onde errar.
- **Acesso:** o SSH direto para a VPS está bloqueado pelo proxy de saída
  (timeout na porta 22) — deploys e manutenção passam pelo terminal web da
  Hostinger, como o `install.sh` do LiveKit.

**Esboço da alternativa (só executar se a opção (a) for inviabilizada
pelo preço):**

1. Na VPS (terminal web da Hostinger, como root): criar
   `/opt/finfo-staging`, copiar o conteúdo do ZIP de deploy para lá,
   `bun install` (ou `npm install` seguindo o mesmo fluxo da RTCloud).
2. Criar o unit systemd `/etc/systemd/system/finfo-staging.service`
   (usuário dedicado, `WorkingDirectory=/opt/finfo-staging`,
   `ExecStart=/usr/local/bin/bun ./server/src/server.ts` após o build, ou
   o mesmo comando longo da RTCloud adaptado; `Restart=on-failure`;
   `EnvironmentFile=/opt/finfo-staging/.env` com as variáveis da §3.3
   adaptadas: `PORT=3000`, `HOST=127.0.0.1`, `DB_PATH=/opt/finfo-staging/data/finfo.db`,
   `PUBLIC_URL=https://staging.finfo.rtsystems.app` — ou o domínio que o
   Allef definir — e as mesmas credenciais Google/LiveKit da §3.3).
3. Caddy como proxy reverso (`staging.<domínio> → 127.0.0.1:3000`, TLS
   automático via Let's Encrypt) e abrir `80/tcp` e `443/tcp` no `ufw`
   (o LiveKit já usa `7880/tcp`, `3478/tcp+udp`, `50000-50100/udp` —
   não mexer nessas regras).
4. Subir o banco-semente (§4) em `/opt/finfo-staging/data/finfo.db`,
   `systemctl enable --now finfo-staging`, conferir `https://<domínio>/health`.

---

## 2. O que o staging é (e o que não é)

| | Produção | Staging (opção a) |
|---|---|---|
| App RTCloud | `finfo` | `finfo-staging` |
| URL | `https://finfo.rtsystems.app` | `https://finfo-staging.rtsystems.app` (confirmar no painel — o subdomínio segue o nome da app, como na produção) |
| Repo/branch | `finfo/main` | `finfo/main` (o mesmo; o código é o mesmo, o que muda é o banco e as variáveis) |
| Banco | `./data/finfo.db` (app `finfo`) | `./data/finfo.db` (app `finfo-staging`) — arquivo diferente, cópia da produção (§4) |
| Deploy | ZIP manual + comando longo | ZIP manual + comando longo (o MESMO ZIP da produção, §3.2) |
| Google OAuth | Cliente "FinFo Web" | O MESMO cliente (§3.3) + redirect URI do staging cadastrado |
| LiveKit SFU | VPS `189.12.108.202:7880` | O MESMO SFU (§3.3) |
| Usuários | reais | os MESMOS (cópia do banco) — acesso restrito ao Allef (§4.3, LGPD) |

**O staging NÃO é:** backup da produção (o backup é o item 1 da Fase 0 —
o staging é descartável e pode ser apagado e recriado a qualquer momento);
ambiente de demonstração para terceiros (URL só para o Allef e os
agentes); nem um segundo ambiente de produção (nada aponta o app desktop
ou os usuários para ele).

---

## 3. Criação do staging — instruções exatas para o agente principal (navegador)

> Pré-requisito: o item 1 da Fase 0 (endpoint admin de backup do SQLite)
> deve estar pronto antes do passo de seed (§4). A criação da app (§3.1–
> §3.5) pode ser feita antes, com banco vazio, para validar que o staging
> sobe; o seed com dados reais vem depois, pelo §4.

### Passo 0 — Confirmar o preço ANTES de criar (bloqueante)

1. Abrir o painel da RTCloud e a tela de planos/assinatura da conta.
2. Confirmar: o plano **Carbon** permite criar uma segunda app? Há custo
   adicional por app, ou a segunda app entra no plano atual? Anotar o
   valor exato (mensal, em R$ ou US$) e em qual tela ele aparece.
3. **Se houver custo acima de ~US$10/mês ou exigência de upgrade de plano:
   PARAR e reportar ao Allef** — não criar a app; a decisão passa a ser
   dele (pagar, ou usar a alternativa (b) na VPS, §1.2).
4. Se o custo for US$0 ou até ~US$10/mês: prosseguir.

### Passo 1 — Criar a app `finfo-staging`

1. No painel RTCloud, criar uma nova aplicação com os mesmos dados da
   produção, mudando SÓ o nome:
   - **Nome da app:** `finfo-staging`
   - **Tipo:** **Site ou API** (o mesmo da produção)
   - **Repositório/branch:** `finfo/main` (o mesmo da produção)
   - Não vincular nenhum domínio próprio por enquanto; usar o subdomínio
     automático da RTCloud e anotar a URL final
     (esperado: `https://finfo-staging.rtsystems.app` — confirmar na tela
     da app; se o painel atribuir outra URL, anotar a real e usar ELA em
     todos os passos seguintes, inclusive no redirect do Google, §3.5).
2. Não subir nenhum arquivo ainda; não iniciar a app ainda.

### Passo 2 — Subir o ZIP de deploy (o mesmo da produção)

1. Usar o ZIP da publicação **1.0.20**, caminho exato no workspace:
   `~/workspace/goals/tracfe-desktop-app/files/finfo-standalone/finfo-standalone.zip`
   (33.270.093 bytes, md5 `09c4c4c2caf2611c96ec366c45f01bc9`, gerado em
   2026-12-11 16:25).
   - ⚠️ Armadilha conhecida: existem DOIS arquivos com esse nome — a cópia
     da meta (`~/workspace/goals/tracfe-desktop-app/files/finfo-standalone.zip`)
     e a cópia dentro do repo (`.../finfo-standalone/finfo-standalone.zip`).
     Hoje as duas são idênticas (mesmo md5), mas a canônica é a de dentro
     do repo: **usar sempre `.../finfo-standalone/finfo-standalone.zip`**.
     Antes de subir, conferir tamanho (33.270.093 bytes) e, se houver
     dúvida, o md5.
   - **NUNCA reconstruir o ZIP** nesta tarefa (a publicação 1.0.21 está em
     andamento em paralelo; o ZIP da 1.0.20 é o que está no ar e é o que
     o staging deve espelhar primeiro).
2. Publicar o ZIP na app `finfo-staging` pelo mesmo fluxo usado na
   produção (botão Publicar / upload do ZIP no painel).

### Passo 3 — Variáveis de ambiente (aba "Environment variables" da app)

Configurar exatamente estas variáveis na app `finfo-staging`. Valores
marcados "copiar da produção" devem ser copiados da aba de variáveis da
app `finfo` no painel — **nunca digitados de memória, nunca colados no
chat, nunca commitados no git**.

| Variável | Valor no staging | Origem / observação |
|---|---|---|
| `PORT` | `80` | Igual à produção (a RTCloud procura o site na porta 80). |
| `HOST` | `0.0.0.0` | Igual à produção (`localhost` só aceitaria conexões de dentro do container). |
| `DB_PATH` | `./data/finfo.db` | Igual à produção — mas é OUTRO arquivo, dentro da app `finfo-staging`. Nunca apontar para o banco da produção. |
| `GOOGLE_CLIENT_ID` | copiar da produção | **MESMAS credenciais** (§3.3: reutilizar). |
| `GOOGLE_CLIENT_SECRET` | copiar da produção | **MESMAS credenciais** (§3.3: reutilizar). |
| `LIVEKIT_URL` | copiar da produção | **MESMAS credenciais** (§3.3: reutilizar). |
| `LIVEKIT_API_KEY` | copiar da produção | **MESMAS credenciais** (§3.3: reutilizar). |
| `LIVEKIT_API_SECRET` | copiar da produção | **MESMAS credenciais** (§3.3: reutilizar). |
| `FINFO_ADMIN_USER_ID` | `usr-1796667564680-d18235d2` | ID estável da conta do Allef (o código casa primeiro por id, depois por nome de usuário; e-mail nunca casa). Na produção o valor atual é `allef.oliveira.s` — é a mesma conta; no staging usar o id estável para não depender do nome de usuário. |
| `PUBLIC_URL` | **não definir** | Na RTCloud a variável `RTCLOUD_URL` já é preenchida automaticamente com `https://<subdomínio>.rtsystems.app` e o servidor usa `PUBLIC_URL > RTCLOUD_URL > x-forwarded-proto`. Só definir `PUBLIC_URL` se o staging for hospedado fora da RTCloud (alternativa (b)). |

Depois de salvar as variáveis, **reiniciar o processo** da app (as
variáveis só valem após reiniciar — ver `.env.example`).

#### Por que as MESMAS credenciais de Google e LiveKit (decisão justificada)

- **Google — reutilizar o mesmo cliente OAuth ("FinFo Web", projeto
  Google Cloud "FinFo").** Criar um segundo cliente OAuth dividiria as
  contas por cliente e obrigaria a gerenciar duas telas de consentimento
  e duas listas de usuários de teste (o app OAuth está em modo de teste —
  só usuários de teste listados entram com o Google). Um mesmo cliente
  aceita vários redirect URIs; basta cadastrar o do staging (§3.5). O
  login do staging então autentica as MESMAS contas Google que a produção
  autentica — que é exatamente o que o seed com dados reais precisa.
- **LiveKit — reutilizar a mesma URL/chave/segredo (o SFU da VPS).**
  O SFU é um relay de mídia sem estado e sem dados persistidos: ele só
  recebe pacotes e os repassa; as salas são `finfo-tela-<roomId>` e os
  `roomId`s são UUIDs, então a chance de uma sala de staging colidir com
  uma de produção é desprezível. Um segundo SFU (outra VPS ou LiveKit
  Cloud) custaria dinheiro e operação para um ganho de isolamento
  praticamente nulo. Ressalva: o staging compartilha a capacidade do SFU
  com a produção — testes de Go Live no staging devem ser curtos e com
  1 sala por vez, nunca teste de carga.
- **O que NUNCA se compartilha:** o banco (`DB_PATH` aponta para o
  arquivo da app de staging) e a URL pública. Se qualquer variável de
  staging apontar para um recurso de escrita da produção, parar e corrigir
  antes de subir a app.

### Passo 4 — Comando de início (a armadilha conhecida)

1. Em **Geral** (ou a tela equivalente de configuração da app), gravar o
   comando de início EXATO — o mesmo da produção:
   `cd node_modules/bun && node install.js && cd ../.. && npm run build && npm run start`
2. **ORDEM OBRIGATÓRIA:** publicar o ZIP primeiro e SÓ DEPOIS regravar o
   comando de início — o fluxo de Commit/deploy da RTCloud **APAGA o
   comando de início salvo**. Este passo é o passo 4 por esse motivo.
3. Clicar em **Aplicar ambiente** (ou o botão equivalente).
4. **Verificar o valor real recarregando a página** — nunca confiar no
   texto do campo sem verificar: o "npm run start" visível pode ser só o
   placeholder cinza com o campo vazio (foi isso que derrubou a produção
   em 2026-12-07 12:13). O campo precisa conter o comando longo de verdade
   após o reload.
5. Em todo redeploy futuro do staging, repetir este passo 4 na mesma ordem
   (ZIP → comando → Aplicar → recarregar e conferir).

### Passo 5 — Cadastrar o redirect URI do Google (login do staging)

Sem este passo, o login com Google no staging falha com
`redirect_uri_mismatch` (a origem canônica do staging é diferente da
produção e o Google só aceita URIs cadastrados).

1. No Google Cloud Console, projeto **"FinFo"**, cliente **"FinFo Web"**,
   em "URIs de redirecionamento autorizados", ADICIONAR (sem remover o da
   produção):
   `https://finfo-staging.rtsystems.app/auth/google/callback`
   (usar a URL real atribuída pelo painel no passo 1, se for diferente).
2. Se o mesmo problema de `http` que a produção teve reaparecer (o app
   atrás do proxy enviava o callback em `http`), adicionar também a
   variante `http://finfo-staging.rtsystems.app/auth/google/callback` —
   só se o erro aparecer; primeiro tentar só com `https`.
3. Salvar e aguardar a propagação do Google (em geral minutos).
4. **Não criar um segundo cliente OAuth** — ver justificativa na §3.3.

### Passo 6 — Confirmar que está no ar

1. Abrir `https://finfo-staging.rtsystems.app/health` — tem que devolver
   JSON com `"ok": true` (e `"liveKitConfigured": true`, já que as
   variáveis do LiveKit foram copiadas).
2. Abrir `https://finfo-staging.rtsystems.app/` — a tela de login do FinFo
   tem que carregar (logo Nameglow branca, botões de login).
3. Fazer login com a conta do Allef (usuário/senha ou Google — o Google só
   funciona após o passo 5) e conferir que o grupo **Nego** aparece (após
   o seed, §4; antes do seed, o staging nasce com banco vazio — ver §4.1).
4. Conferir nos logs do painel que não há erro de `bun:sqlite`, de
   migração ou de porta.
5. Se `/health` não responder: verificar nesta ordem — (a) o comando de
   início real após reload (§3.4), (b) as variáveis salvas + restart,
   (c) os logs do painel.

---

## 4. Como popular o staging (cópia do banco de produção)

O seed do staging vem do **endpoint admin de backup (Fase 0, item 1)**,
que outro executor está criando em paralelo. A rota exata do endpoint
ainda não existe neste documento — **confirmar a rota exata no relatório
final do item 1 e anotar aqui antes de executar o seed; não inventar o
caminho**.

### 4.1 Primeiro boot: banco vazio (antes do seed)

O primeiro deploy do staging (§3) sobe com banco vazio — é o comportamento
normal: o servidor aplica as migrações Drizzle na subida e cria um
`finfo.db` limpo. Isso já basta para validar que o staging sobe, que o
`/health` responde e que o login/cadastro funciona. O seed com dados reais
é o passo seguinte, não um pré-requisito para a app existir.

### 4.2 Seed com a cópia da produção (após o item 1)

1. **Baixar o snapshot da produção** pelo endpoint admin de backup (item 1)
   — rota a confirmar no relatório dele. Baixar para um arquivo local
   (ex.: `/tmp/finfo-prod-snapshot-<data>.db`). O snapshot é uma cópia
   pontual do `finfo.db` de produção; conferir o tamanho (a produção tem
   8 membros e poucas mensagens — o arquivo é pequeno, da ordem de centenas
   de KB) e, se o endpoint fornecer, o checksum.
2. **Subir o snapshot para o staging** como `data/finfo.db` da app
   `finfo-staging`, por um destes caminhos (usar o primeiro que o painel
   oferecer; anotar qual foi usado):
   - (a) **Gerenciador de arquivos do painel RTCloud**, se existir:
     enviar o arquivo para `data/finfo.db` (sobrescrevendo o banco vazio
     do primeiro boot) e reiniciar a app;
   - (b) **ZIP de staging com o seed embutido:** montar localmente um ZIP
     igual ao de deploy mas com `data/finfo.db` = o snapshot, publicar
     esse ZIP SÓ na app `finfo-staging` e depois regravar o comando de
     início (§3.4). ⚠️ Este ZIP contém dados reais de usuários: nunca
     commitar, nunca subir ao GitHub, nunca publicar na app de produção;
     apagar o arquivo local após o deploy.
   - (c) **Endpoint de restore no próprio staging**, se o item 1 entregar
     também uma rota de restore (a confirmar no relatório dele) — preferir
     esta via se existir, por não depender do painel.
3. **Apontar o banco:** nada a mudar — o `DB_PATH` do staging já é
   `./data/finfo.db`. Reiniciar a app `finfo-staging` após a subida do
   arquivo.
4. **Verificar o seed:** na subida, o servidor aplica as migrações que
   faltarem sobre a cópia (o snapshot pode ser de uma versão anterior).
   Conferir no app: login do Allef funciona, grupo **Nego** presente com
   os 8 membros, mensagens e poderes visíveis. Conferir por contagem:
   comparar o nº de linhas por tabela do snapshot (antes) com o do staging
   (depois) — divergência indica migração com problema; reportar antes de
   validar qualquer fase.
5. **Re-seed a cada fase, se preciso:** o staging é descartável — se um
   teste sujar o banco de staging, baixar um snapshot novo e repetir esta
   seção (nunca restaurar o staging a partir dele mesmo).

### 4.3 LGPD — o banco de staging contém dados reais

- O snapshot é uma cópia integral do banco de produção: contas, e-mails,
  datas de nascimento, mensagens, chats privados. **Acesso restrito ao
  Allef** (e aos agentes operando por ele). Não compartilhar a URL do
  staging, não criar contas de teste com dados de pessoas reais, não
  expor o snapshot em links, prints ou repositórios.
- **Nunca usar o staging como backup:** o staging pode ser apagado,
  recriado ou sobrescrito a qualquer momento. O backup de verdade é o do
  item 1; se o staging sumir, o prejuízo é zero — baixa-se outro snapshot.
- O arquivo do snapshot local (`/tmp/finfo-prod-snapshot-*.db`) deve ser
  apagado após o seed. O ZIP com seed embutido (§4.2(b)) também.
- Testes automatizados que criam contas (a bateria, §5) NÃO rodam sobre o
  banco com seed — ver §5.2.

---

## 5. Rotina de validação de cada fase no staging

Toda fase da migração (Fases 1–5 do plano) só é dada como pronta depois de
passar por esta rotina. Nenhuma fase vai para a produção sem o staging
verde.

### 5.1 Passo 1 — Bateria canônica local (gate de código, banco limpo)

A bateria completa (`test-api.sh`, **1.585 testes**, gate 1585/0) roda
**localmente, contra um servidor fresco com banco limpo** — é assim que
ela é canônica (ver `TEST-REPORT.md`: servidor fresco + banco limpo,
porta 3123 ou vizinha livre, LiveKit dummy `wss://srv2249740.hstgr.cloud:7880`
com chave/segredo `teste-chave-1014`/`teste-segredo-1014`,
`FINFO_ADMIN_USER_ID=admin` SÓ no ambiente do servidor).

```bash
# servidor local com o código da fase, banco descartável, porta livre:
PORT=3123 HOST=127.0.0.1 DB_PATH=/tmp/finfo-test.db \
  LIVEKIT_URL=wss://srv2249740.hstgr.cloud:7880 \
  LIVEKIT_API_KEY=teste-chave-1014 LIVEKIT_API_SECRET=teste-segredo-1014 \
  FINFO_ADMIN_USER_ID=admin bun ./server/src/server.ts
./test-api.sh http://127.0.0.1:3123 /tmp/finfo-test.db
# esperado: PASS=1585 FAIL=0 (1586 linhas PASS: — o quirk estável de +1)
```

### 5.2 Por que a bateria NÃO roda direto contra a URL do staging

Dois motivos, ambos verificados no `test-api.sh`:

1. **Ela exige banco vazio.** O §2 da bateria afirma que o estado inicial
   tem 0 grupos, 0 Coins e 0 powers. Sobre o banco com seed da produção
   ela FALHA no §2 e, pior, **cria 100 contas filler + contas de teste e
   executa operações destrutivas** (exclusões, expiração de interações,
   limpeza de banners) — poluindo e alterando a cópia com dados reais.
2. **Ela toca o SQLite diretamente.** Cerca de 10 trechos abrem o arquivo
   do banco com `sqlite3.connect("$DB")` em Python (expirar interação,
   ler `users`, checar colunas de migração). Contra uma URL remota não há
   arquivo local para abrir: o 2º argumento (`<db>`) tem que ser o arquivo
   que o servidor sob teste está usando. Rodar
   `./test-api.sh https://finfo-staging.rtsystems.app <db-remoto>` não
   funciona como bateria completa — os trechos de acesso direto falhariam
   ou leriam o arquivo errado.

**Procedimento correto quando uma fase precisa da bateria "contra o
staging":** baixar a cópia do banco do staging, subir LOCALMENTE um
servidor com o MESMO código do ZIP deployado no staging e essa cópia como
`DB_PATH`, e rodar a bateria contra `http://127.0.0.1:<porta>` com esse
arquivo como 2º argumento. A bateria valida o código + o banco; o staging
remoto é validado pelo smoke da §5.3. E, de novo: **nunca rodar a bateria
contra a produção** — nem com URL nem com o arquivo de produção.

**Variante por fase:** se a fase precisa da bateria sobre o banco COM
seed (ex.: migração de dados da Fase 1), rodar a bateria localmente sobre
uma cópia do snapshot (nunca sobre o staging remoto nem sobre a produção)
e aceitar que os testes de estado inicial (§2 e dependentes) falhem pelo
seed — nesse caso o gate é: 0 falhas fora das explicadas pelo seed, com
cada falha documentada no relatório da fase. O gate 1585/0 limpo continua
sendo o do banco vazio (§5.1).

### 5.3 Passo 2 — Deploy da fase no staging + smoke no app

1. Publicar o ZIP da fase na app `finfo-staging` (§3.2 — o ZIP da fase,
   não o da produção) e regravar o comando de início (§3.4).
2. Re-seed se a fase exigir banco com dados reais (§4.2); se a fase for
   validada com banco limpo, pular o seed.
3. Smoke check (fazer na URL do staging, com a conta do Allef):
   - [ ] `GET /health` → `{"ok": true, "liveKitConfigured": true}`
   - [ ] Login (usuário/senha) funciona; login com Google funciona
     (após §3.5)
   - [ ] Grupo **Nego** presente, com os 8 membros e o histórico de
     mensagens visível
   - [ ] Enviar mensagem num canal de texto e ela aparece (sem reload)
   - [ ] Entrar numa sala de voz (o Allef ouve / é ouvido — teste com o
     Magri quando for teste de voz real, como no teste TURN pendente)
   - [ ] Go Live: transmitir a tela e assistir como espectador (PiP,
     tela cheia); encerrar a live e os membros voltam para a lista
     (regressão conhecida da 1.0.20 — o palco expandido escondia a lista)
   - [ ] Loja de Powers abre; banner do perfil aparece; convite
     `finfo-staging.rtsystems.app/invite/FNF-...` abre o app
   - [ ] Nada de dado sumido: contagem de grupos/mensagens/membros igual
     à do snapshot antes do deploy
4. Se o smoke falhar: a fase NÃO promove. Corrigir no código, novo ZIP,
   novo deploy no staging, novo smoke. A produção não é tocada.

### 5.4 Passo 3 — Critério para promover para a produção

A fase só promove quando TODOS estes itens estiverem verdes:

1. Bateria canônica local: **1585/0** (§5.1) — ou a variante documentada
   da §5.2, sem falhas não explicadas.
2. Staging no ar com o ZIP da fase + smoke da §5.3 **todo passado**.
3. Sem perda de dados: contagens por tabela do seed batem antes/depois
   (para fases com migração de dados, Fase 1: verificação linha a linha,
   conforme o plano).
4. Mudança visual (se houver): prévia/GIF aprovado pelo Allef antes de
   publicar — regra permanente para trabalho visual no FinFo.
5. Rollback definido por escrito no relatório da fase (ex.: voltar o
   `DB_PATH`/`DATABASE_URL` para o valor anterior; o arquivo/banco antigo
   continua intacto).

Promoção = repetir o deploy (ZIP + comando de início, §3.2/§3.4) na app
`finfo` de produção, com o backup do item 1 feito ANTES, e rodar o smoke
da §5.3 na produção logo depois. Rollback = voltar o ZIP/versão anterior
e restaurar o backup, conforme o plano da fase.

---

## 6. Custos

Valores em US$ salvo indicação; confirmar no painel antes de qualquer
compra (ver §7).

| Item | Opção recomendada (a) — 2ª app RTCloud | Alternativa (b) — VPS |
|---|---|---|
| Hospedagem do staging | **a confirmar no painel** — esperado US$0–10/mês (ver passo 0, §3). Se o plano Carbon incluir a 2ª app: **US$0**. | US$0 marginal (VPS já paga) |
| VPS Hostinger KVM 2 (LiveKit) | R$ 42,99/mês — já existe, sem mudança | R$ 42,99/mês — já existe, sem mudança |
| Google OAuth (cliente "FinFo Web") | US$0 (mesmo cliente, só +1 redirect URI) | US$0 (idem) |
| LiveKit SFU | US$0 (mesmo SFU da VPS, §3.3) | US$0 (idem) |
| Domínio / TLS do staging | US$0 (subdomínio automático `.rtsystems.app` + TLS da RTCloud) | US$0 (Caddy + Let's Encrypt; domínio a definir) |
| **Total novo por mês (só o staging)** | **~US$0–10/mês** (depende da confirmação do passo 0) | **~US$0/mês** |
| **Total da infra FinFo com staging** | plano RTCloud (Carbon) + R$ 42,99/mês + staging (US$0–10) | plano RTCloud (Carbon) + R$ 42,99/mês |

**O que mudaria o custo:**

- A RTCloud cobrar por app acima de US$10/mês ou exigir upgrade de plano
  → o staging passaria a custar mais que o previsto; decisão do Allef
  (pagar ou usar a VPS, §1.2).
- A Fase 1 (Postgres gerenciado, US$0–25/mês) e as fases seguintes têm
  custos próprios — ver a tabela da §5 do plano de migração. Este
  documento cobre SÓ o staging da Fase 0.
- Crescimento de uso do staging (testes de carga, muitas salas de Go Live)
  não muda o custo da RTCloud, mas pode pressionar a VPS compartilhada
  com o LiveKit — por isso os testes de Go Live no staging são curtos
  (§3.3).
- Validade da VPS: 2027-01-07. Na renovação, o valor pode mudar — anotar
  na época; não afeta a escolha do staging hoje.

---

## 7. Perguntas em aberto (para o Allef / agente principal)

1. **Preço da segunda app na RTCloud (bloqueante):** o plano Carbon
   permite uma segunda app? Qual o custo adicional, se houver? — a
   confirmar no painel antes de criar (passo 0, §3).
2. **Rota exata do endpoint admin de backup (item 1):** qual o caminho
   (ex.: `GET /admin/...`)? Ele também faz restore/upload, ou só download
   do snapshot? — confirmar no relatório final do executor do item 1 e
   anotar na §4.2 antes do seed.
3. **Como subir um arquivo (`data/finfo.db`) para dentro da app RTCloud:**
   existe gerenciador de arquivos no painel? Se não, o seed vai pelo ZIP
   com o banco embutido (§4.2(b)) — confirmar no painel na hora da criação.
4. **URL final do staging:** confirmar o subdomínio atribuído pelo painel
   (esperado `finfo-staging.rtsystems.app`); se for outro, atualizar §2,
   §3.5 e todos os links deste documento.
5. **Domínio do vídeo:** segue indefinido (o LiveKit hoje é acessado pelo
   hostname/IP da VPS). Não bloqueia o staging — as variáveis do LiveKit
   são copiadas da produção como estão.

---

## 8. Checklist de saída da Fase 0, item 2

- [ ] Preço da 2ª app confirmado no painel (§3, passo 0)
- [ ] App `finfo-staging` criada (tipo Site ou API, repo `finfo/main`)
- [ ] ZIP 1.0.20 publicado; comando de início longo gravado e conferido
      após reload (§3.4)
- [ ] Variáveis da §3.3 configuradas (Google e LiveKit copiados da
      produção; `FINFO_ADMIN_USER_ID` com o id estável)
- [ ] Redirect URI do staging cadastrado no Google Cloud (§3.5)
- [ ] `/health` responde `ok: true`; login funciona
- [ ] Seed com snapshot da produção aplicado (§4.2) e verificado (Nego,
      8 membros)
- [ ] Smoke da §5.3 passado no staging
- [ ] Rota do endpoint de backup (item 1) anotada na §4.2
