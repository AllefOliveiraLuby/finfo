# Fase 0 — Backup automático + observabilidade mínima

**Status:** implementado e verificado em 2026-12-11 (itens 1 e 5 da Fase 0 do
plano em `docs/arquitetura-discord-vs-finfo.md` §4). Entra na 1.0.21.

## 1. Backup automático do SQLite

### Contrato do endpoint

```
GET /admin/backup
```

- **Resposta (200):** o snapshot do SQLite como download binário
  (`Content-Type: application/octet-stream`,
  `Content-Disposition: attachment; filename="finfo-YYYYMMDDHHMMSS.db"`).
- **Headers de verificação:**
  - `X-Finfo-Backup-Sha256` — SHA-256 do arquivo (o script de fetch confere).
  - `X-Finfo-Backup-Bytes` — tamanho em bytes.
  - `X-Finfo-Backup-Created-At` — instante ISO do snapshot.
- **Erros (JSON `{ error }`):** 401 sem credencial válida, 403 sessão válida
  mas não-admin, 500 se o snapshot falhar (nunca serve cópia sem
  `integrity_check: ok`).

### Autenticação (qualquer uma das duas basta)

1. **Token dedicado (via do cron):** `Authorization: Bearer
   <FINFO_ADMIN_BACKUP_TOKEN>`. Variável de ambiente configurada na
   RTCloud; documentada em `.env.example` (sem valor). Gere com
   `openssl rand -hex 32`. Não expira, não depende de sessão.
2. **Sessão de admin:** o token de sessão do app (`Authorization: Bearer
   <token>` ou `?token=<token>`) de uma conta reconhecida por
   `appAdminUserId()` (`FINFO_ADMIN_USER_ID`). Sem
   `FINFO_ADMIN_BACKUP_TOKEN` configurado, só esta via funciona. O backup
   não renova a sessão (sem renovação deslizante aqui).

Nenhum token, senha ou segredo é registrado em log. Comparação do token
dedicado com `timingSafeEqual`.

### Consistência (WAL ligado)

O snapshot usa `Database.serialize()` do `bun:sqlite` — imagem
transacionalmente consistente do banco, incluindo o que ainda está no WAL.
`db.backup()` **não existe** neste Bun (1.4.4) — verificado na prática;
`serialize()` foi testado com escrita concorrente no WAL e devolve a
imagem correta. Nunca se copia o arquivo quente. Antes de servir, a cópia
é verificada com `PRAGMA integrity_check` num arquivo temporário
(`server/src/backup.ts`, `createBackupSnapshot()`).

### Arquivos

| Arquivo | O quê |
|---|---|
| `server/src/backup.ts` (novo) | Snapshot + auth + handler `GET /admin/backup` |
| `server/src/db.ts` | Só exports novos: `DB_PATH` e o handle cru `sqliteDb` (para o `serialize()`); sem mudança de comportamento |
| `server/src/server.ts` | Rota `GET /admin/backup` (o handler mora em `backup.ts`) |
| `scripts/backup-fetch.sh` (novo) | Fetch + verificação SHA-256 + integrity_check + rotação |
| `scripts/restore-test.sh` (novo) | Teste de restore (padrão e `--battery`) |
| `.env.example` | `FINFO_ADMIN_BACKUP_TOKEN` documentado (sem valor) |

## 2. Script de fetch + rotação (roda na VPS, fora da RTCloud)

`scripts/backup-fetch.sh` — baixa, verifica o SHA-256 do header, roda
`integrity_check` (python3, presente no Ubuntu da VPS) e guarda com
retenção de **7 diários** (`BACKUP_DIR/finfo-YYYYMMDD-HHMMSS.db`,
download atômico via temporário + `mv`). Nunca imprime o token.

Variáveis (com padrões): `FINFO_BASE_URL` (padrão
`https://finfo.rtsystems.app`), `BACKUP_DIR` (padrão `/var/backups/finfo`),
`RETENTION_DAYS` (padrão 7), token via `FINFO_BACKUP_TOKEN` ou arquivo
`FINFO_BACKUP_TOKEN_FILE` (padrão `/etc/finfo/backup-token`, modo 600).

## 3. Instalação na VPS Hostinger (cron)

A VPS já existe (LiveKit): IP `189.12.108.202`, Ubuntu 26.04, usuário
`root`. O SSH direto da VM do Muse para a VPS está bloqueado — a
instalação é feita pelo Allef no terminal web da Hostinger, como root
(mesmo padrão do `deploy/livekit-vps/install.sh`).

```bash
# 1. Copiar o script (o repo já está clonado? se não, baixar só o script)
mkdir -p /opt/finfo-backup /var/backups/finfo
curl -sSL https://raw.githubusercontent.com/AllefOliveiraLuby/finfo/main/scripts/backup-fetch.sh \
  -o /opt/finfo-backup/backup-fetch.sh
chmod +x /opt/finfo-backup/backup-fetch.sh

# 2. Guardar o token dedicado (O MESMO valor de FINFO_ADMIN_BACKUP_TOKEN
#    configurado nas variáveis de ambiente da RTCloud). Nunca no chat.
printf '%s' 'COLE-O-TOKEN-AQUI' > /etc/finfo/backup-token
chmod 600 /etc/finfo/backup-token

# 3. Teste manual (tem que terminar com "[backup-fetch] OK: ...")
FINFO_BASE_URL=https://finfo.rtsystems.app /opt/finfo-backup/backup-fetch.sh
ls -l /var/backups/finfo/

# 4. Cron diário — 04:00 UTC (01:00 em Brasília), log em arquivo
(crontab -l 2>/dev/null; echo "0 4 * * * FINFO_BASE_URL=https://finfo.rtsystems.app /opt/finfo-backup/backup-fetch.sh >> /var/log/finfo-backup.log 2>&1") | crontab -
```

Linha de cron (exata):

```
0 4 * * * FINFO_BASE_URL=https://finfo.rtsystems.app /opt/finfo-backup/backup-fetch.sh >> /var/log/finfo-backup.log 2>&1
```

### Lado RTCloud (antes do primeiro fetch)

Na RTCloud, na aba de variáveis de ambiente da app, adicionar
`FINFO_ADMIN_BACKUP_TOKEN=<token gerado com openssl rand -hex 32>` e
reiniciar a app (ou republicar). Sem ela, o fetch falha com 401 — o
token de sessão do admin não serve para cron (expira em 30 dias).

## 4. Teste de restore

`scripts/restore-test.sh [backup] [porta]` — copia o backup para um DB
temporário, roda `integrity_check`, sobe o servidor contra ele e prova
`/health` (`ok: true`), `/metrics` e `getState`. Não toca no backup
original nem na produção; remove tudo ao final.

`scripts/restore-test.sh --battery [backup] [porta]` — além disso, roda
a bateria completa contra o servidor restaurado. Só é válido com backup
de banco **limpo** (a bateria exige banco vazio).

## 5. Observabilidade mínima

### Novo módulo

`server/src/observability.ts` — log estruturado, contadores em memória e
tamanho do banco, tudo num só lugar.

### Log por request do `/actions`

Uma linha JSON por request, no stdout do servidor (aparece no painel da
RTCloud):

```json
{"ts":"2026-12-11T17:32:02.361Z","level":"info","event":"action","action":"registerAccount","ms":16.63,"ok":true}
{"ts":"2026-12-11T17:32:38.498Z","level":"warn","event":"action","action":"buyMagic","ms":1.15,"ok":false}
```

Só `action`, duração em ms e ok/erro — **nunca** args, token, senha ou
segredo. Erros de validação contam como `ok: false` (é o comportamento
esperado: a bateria testa centenas de caminhos de erro de propósito —
`actions.errors` alto numa bateria não é incidente).

### `GET /metrics` (JSON, público)

Decisão: **sem auth**. Só há contadores, latências, nº de conexões e
tamanho do banco — nenhum dado de usuário, nenhuma credencial, nenhum
conteúdo. Exemplo real (após a bateria de 2026-12-11):

```json
{
  "ok": true, "service": "FinFo",
  "startedAt": "2026-12-11T17:31:53.445Z", "uptimeSeconds": 123,
  "actions": {
    "total": 1792, "errors": 311, "avgMs": 30.37,
    "byAction": {
      "getState":       { "count": 245, "errors": 0,  "avgMs": 49.96, "maxMs": 209.97 },
      "registerAccount":{ "count": 241, "errors": 5,  "avgMs": 9.8,   "maxMs": 81.2 },
      "sendMessage":   { "count": 121, "errors": 25, "avgMs": 73.59, "maxMs": 249.88 }
    }
  },
  "gateway": { "connections": 0, "openedTotal": 7, "closedTotal": 7 },
  "db": { "file": "finfo-test.db", "bytes": 7507968 },
  "backups": { "total": 1, "lastAt": "2026-12-11T17:32:25.055Z", "lastBytes": 708608 },
  "recentErrors": [{ "ts": "...", "action": "setWelcomeSettings" }]
}
```

- `gateway.connections`: conexões **identificadas** no gateway
  (`gatewayConnectionCount()` em `dev-gateway.ts`); `openedTotal` /
  `closedTotal` contam todos os upgrades WS (wire em `server.ts`).
- `recentErrors`: até 20 últimos erros, só action + instante (sem mensagem
  de erro, que pode ecoar entrada do usuário).
- Contadores são **em memória**: zeram a cada reinício do processo (não
  há persistência — é o "mínimo" da Fase 0; alertas e histórico ficam
  para fases posteriores).

### Wire em `server.ts` (mínimo, sem mudar comportamento)

- `handleAction`: mede a duração com `performance.now()` e registra
  (`recordAction` + `logAction`) em todos os 4 desfechos (JSON inválido,
  action desconhecida, sucesso, erro). O `/health` **não mudou**
  (a bateria testa `ok: true`).
- Handlers `websocket.open/close`: `recordGatewayOpen/Close()`.
- Rotas novas: `GET /metrics` e `GET /admin/backup`.

## 6. Verificação executada (2026-12-11)

- `bun run typecheck`: **limpo** (servidor + cliente).
- **Bateria canônica: PASS=1585 FAIL=0** (servidor fresco + banco limpo,
  porta 3131 — a 3123 estava ocupada por um servidor de outra sessão
  paralela, não tocado; LiveKit dummy `wss://srv2249740.hstgr.cloud:7880`
  + `teste-chave-1014`/`teste-segredo-1014`, `FINFO_ADMIN_USER_ID=admin`
  só no env do servidor). Log `/tmp/finfo-fase0-battery.log`.
  Quirk estável de +1: 1587 linhas `PASS:` no log, vale o contador 1585.
- **Teste de restore com bateria completa: PASS=1585 FAIL=0** — backup de
  banco limpo (0 usuários, `integrity_check: ok`) restaurado numa cópia
  temporária, servidor subido contra ela na porta 3133, bateria completa
  contra o servidor restaurado. Log `/tmp/finfo-fase0-restore-battery.log`.
- **Teste de restore (modo padrão): OK** — `/health ok: true`, `/metrics`
  ok, `getState` ok, contagens do banco restaurado conferidas.
- **Auth do backup testada:** sem auth → 401; bearer errado → 401;
  token dedicado → 200 (SHA-256 conferido, `integrity_check: ok`);
  sessão admin (Bearer e `?token=`) → 200; sessão não-admin → 403.
- **`backup-fetch.sh` end-to-end:** OK (SHA-256 + integrity_check +
  retenção) contra o servidor de teste.

## 7. Custos

- **US$ 0/mês novo.** O fetch roda por cron na VPS Hostinger que já
  existe (KVM 2, R$ 42,99/mês); o backup ocupa disco local da VPS
  (banco de produção hoje < 1 MB; 7 diários ≈ 7 MB). A RTCloud não ganha
  custo: o endpoint é só uma rota a mais no processo existente.

## 8. O que ficou pendente (não é desta tarefa)

- **Instalar na VPS + configurar `FINFO_ADMIN_BACKUP_TOKEN` na RTCloud:**
  precisa do Allef no terminal web da Hostinger (SSH bloqueado) e da
  variável na RTCloud — ver §3. Até lá, o backup existe no código, mas
  nenhum backup de produção foi baixado ainda.
- **Primeiro backup de produção + primeiro restore de produção:** rodar
  o fetch e o restore-test após a instalação, para provar o caminho real.
- **Staging (item 2) e CI (item 4) da Fase 0:** são itens paralelos, fora
  deste escopo.
- **Alertas/histórico de métricas:** `/metrics` é instantâneo e em
  memória; não há alerta se o backup diário falhar (o log do cron em
  `/var/log/finfo-backup.log` é o único sinal hoje). Se o Allef quiser,
  o próximo passo é um check do log do cron ou um endpoint de
  "último backup" com idade.
- **Limite conhecido:** o snapshot é carregado em memória antes de
  servir (`serialize()` + `Response`). Com o banco atual (< 10 MB) é
  irrelevante; se o banco passar de ~100 MB, vale trocar por streaming
  com limpeza do temporário após o envio.
