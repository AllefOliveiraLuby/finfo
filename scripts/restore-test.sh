#!/usr/bin/env bash
# restore-test.sh — prova que um backup do FinFo restaura e serve.
#
# Uso (na máquina de dev, a partir da raiz do repo finfo-standalone):
#   ./scripts/restore-test.sh [arquivo-backup] [porta]
#   ./scripts/restore-test.sh --battery [arquivo-backup] [porta]
#
# - Sem argumento, usa o backup mais recente de $BACKUP_DIR
#   (padrão /var/backups/finfo; na dev, BACKUP_DIR=/tmp/finfo-backups).
# - Modo padrão: integrity_check + sobe o servidor contra uma cópia do
#   backup num DB temporário + GET /health (ok: true) + GET /metrics +
#   contagens de users/groups/messages do banco restaurado. NÃO altera o
#   backup original nem o banco de produção.
# - Modo --battery: além disso, roda a bateria completa (test-api.sh)
#   contra o servidor restaurado. Só é válido quando o backup veio de um
#   banco LIMPO (ex.: backup de um servidor de teste recém-criado) — um
#   backup de produção tem contas/grupos e a bateria exige banco vazio.
# - O servidor de teste sobe com LiveKit dummy + FINFO_ADMIN_USER_ID=admin
#   SÓ no ambiente do servidor (mesmo padrão canônico da bateria).
# - Saída 0 = restore provado. O DB temporário e o servidor são removidos
#   ao final (o servidor é parado; o diretório temporário é apagado).
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/finfo}"
BATTERY=0
if [ "${1:-}" = "--battery" ]; then BATTERY=1; shift; fi
BACKUP="${1:-$(ls -t "$BACKUP_DIR"/finfo-*.db 2>/dev/null | head -n 1)}"
PORT="${2:-3124}"

[ -n "$BACKUP" ] && [ -f "$BACKUP" ] || { echo "[restore-test] ERRO: backup não encontrado: ${BACKUP:-<nenhum>} (BACKUP_DIR=$BACKUP_DIR)." >&2; exit 2; }
command -v bun >/dev/null || { echo "[restore-test] ERRO: bun não encontrado no PATH." >&2; exit 2; }

WORK="$(mktemp -d /tmp/finfo-restore-test.XXXXXX)"
DB="$WORK/finfo-restored.db"
LOG="$WORK/server.log"
cp "$BACKUP" "$DB"
echo "[restore-test] Backup: $BACKUP"
echo "[restore-test] Cópia restaurada em: $DB"

# 1. Integridade do SQLite restaurado.
RESTORE_DB="$DB" bun -e '
import { Database } from "bun:sqlite";
const db = new Database(process.env.RESTORE_DB, { readonly: true });
const row = db.query("PRAGMA integrity_check").get();
if (row.integrity_check !== "ok") { console.error("integrity_check:", row.integrity_check); process.exit(1); }
const counts = {};
for (const t of ["users", "groups", "messages", "sessions"]) {
  try { counts[t] = db.query(`SELECT COUNT(*) AS n FROM ${t}`).get().n; } catch { counts[t] = "n/a"; }
}
console.log("integrity_check: ok | contagens:", JSON.stringify(counts));
' 

# 2. Sobe o servidor contra o banco restaurado.
cleanup() {
  kill "$SERVER_PID" 2>/dev/null || true
  wait "$SERVER_PID" 2>/dev/null || true
  rm -rf "$WORK"
}
trap cleanup EXIT
cd "$REPO_DIR"
DB_PATH="$DB" PORT="$PORT" HOST=127.0.0.1 \
  LIVEKIT_URL=wss://srv2249740.hstgr.cloud:7880 \
  LIVEKIT_API_KEY=teste-chave-1014 LIVEKIT_API_SECRET=teste-segredo-1014 \
  FINFO_ADMIN_USER_ID=admin \
  bun ./server/src/server.ts > "$LOG" 2>&1 &
SERVER_PID=$!

BASE="http://127.0.0.1:$PORT"
OK=0
for _ in $(seq 1 60); do
  curl -fsS "$BASE/health" >/dev/null 2>&1 && { OK=1; break; }
  sleep 0.5
done
[ "$OK" = "1" ] || { echo "[restore-test] ERRO: servidor não subiu contra o banco restaurado."; tail -n 30 "$LOG"; exit 1; }

# 3. /health tem que dizer ok: true; /metrics tem que responder.
HEALTH="$(curl -fsS "$BASE/health")"
echo "$HEALTH" | python3 -c "import sys,json; d=json.load(sys.stdin); assert d.get('ok') is True, d; print('[restore-test] /health ok: true')" \
  || { echo "[restore-test] ERRO: /health não retornou ok:true: $HEALTH"; exit 1; }
curl -fsS "$BASE/metrics" | python3 -c "import sys,json; d=json.load(sys.stdin); assert d.get('ok') is True, d; print('[restore-test] /metrics ok | db bytes:', d['db']['bytes'])"

# 4. getState anônimo responde (prova que o /actions funciona no restore).
curl -fsS -X POST "$BASE/actions" -H 'content-type: application/json' \
  -d '{"action":"getState","args":{}}' \
  | python3 -c "import sys,json; d=json.load(sys.stdin); assert 'data' in d, d; print('[restore-test] getState ok | grupos visíveis sem sessão:', len(d['data']['groups']))"

if [ "$BATTERY" = "1" ]; then
  echo "[restore-test] Rodando a bateria completa contra o servidor restaurado…"
  "$REPO_DIR/test-api.sh" "$BASE" "$DB"
fi

echo "[restore-test] OK: restore provado (backup $BACKUP serve no servidor)."
