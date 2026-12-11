#!/usr/bin/env bash
# backup-fetch.sh — baixa o snapshot do SQLite do FinFo para fora da RTCloud.
#
# Uso (na VPS Hostinger, por cron):
#   FINFO_BACKUP_TOKEN_FILE=/etc/finfo/backup-token \
#   FINFO_BASE_URL=https://finfo.rtsystems.app \
#   /opt/finfo-backup/backup-fetch.sh
#
# - Baixa GET /admin/backup com o token dedicado FINFO_ADMIN_BACKUP_TOKEN
#   (o mesmo valor configurado como variável de ambiente na RTCloud).
# - Verifica o SHA-256 devolvido no header X-Finfo-Backup-Sha256.
# - Guarda em $BACKUP_DIR/finfo-YYYYMMDD-HHMMSS.db (download atômico via
#   arquivo temporário + mv) e apaga backups com mais de $RETENTION_DAYS dias.
# - Nunca imprime o token no log. Saída 0 = backup válido guardado.
#
# Instalação na VPS: ver docs/fase0-backup-observabilidade.md §3.
set -euo pipefail

FINFO_BASE_URL="${FINFO_BASE_URL:-https://finfo.rtsystems.app}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/finfo}"
RETENTION_DAYS="${RETENTION_DAYS:-7}"
TOKEN_FILE="${FINFO_BACKUP_TOKEN_FILE:-/etc/finfo/backup-token}"

if [ -n "${FINFO_BACKUP_TOKEN:-}" ]; then
  TOKEN="$FINFO_BACKUP_TOKEN"
elif [ -f "$TOKEN_FILE" ]; then
  TOKEN="$(tr -d ' \t\r\n' < "$TOKEN_FILE")"
else
  echo "[backup-fetch] ERRO: sem token — defina FINFO_BACKUP_TOKEN ou crie $TOKEN_FILE (modo 600)." >&2
  exit 2
fi
[ -n "$TOKEN" ] || { echo "[backup-fetch] ERRO: token vazio." >&2; exit 2; }

mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%d-%H%M%S)"
TMP="$BACKUP_DIR/.finfo-$STAMP.db.tmp"
HDR="$BACKUP_DIR/.finfo-$STAMP.headers"
FINAL="$BACKUP_DIR/finfo-$STAMP.db"
trap 'rm -f "$TMP" "$HDR"' EXIT

HTTP_CODE="$(curl -fsSL -o "$TMP" -D "$HDR" -w "%{http_code}" \
  -H "Authorization: Bearer $TOKEN" \
  "$FINFO_BASE_URL/admin/backup")"
[ "$HTTP_CODE" = "200" ] || { echo "[backup-fetch] ERRO: HTTP $HTTP_CODE ao baixar o backup." >&2; exit 1; }

EXPECTED="$(grep -i '^x-finfo-backup-sha256:' "$HDR" | tr -d '\r' | awk '{print $2}')"
[ -n "$EXPECTED" ] || { echo "[backup-fetch] ERRO: servidor não devolveu X-Finfo-Backup-Sha256." >&2; exit 1; }
ACTUAL="$(sha256sum "$TMP" | awk '{print $1}')"
[ "$ACTUAL" = "$EXPECTED" ] || { echo "[backup-fetch] ERRO: SHA-256 divergente (baixado $ACTUAL, esperado $EXPECTED)." >&2; exit 1; }

# O snapshot já passou no integrity_check do servidor; confirma que o
# arquivo baixado abre como SQLite válido antes de promover (python3 com
# o módulo sqlite3, presente no Ubuntu da VPS — sem depender do CLI sqlite3).
python3 - "$TMP" <<'PYEOF' || { echo "[backup-fetch] ERRO: integrity_check falhou no arquivo baixado." >&2; exit 1; }
import sqlite3, sys
con = sqlite3.connect(sys.argv[1])
row = con.execute("PRAGMA integrity_check").fetchone()
sys.exit(0 if row and row[0] == "ok" else 1)
PYEOF

mv "$TMP" "$FINAL"
trap - EXIT
rm -f "$HDR"
find "$BACKUP_DIR" -maxdepth 1 -name 'finfo-*.db' -type f -mtime "+$RETENTION_DAYS" -delete
COUNT="$(find "$BACKUP_DIR" -maxdepth 1 -name 'finfo-*.db' -type f | wc -l)"
SIZE="$(stat -c%s "$FINAL")"
echo "[backup-fetch] OK: $FINAL (${SIZE} bytes, sha256 ${ACTUAL:0:12}…, ${COUNT} backups retidos, retenção ${RETENTION_DAYS}d)."
