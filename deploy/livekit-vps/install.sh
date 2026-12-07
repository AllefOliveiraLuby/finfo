#!/usr/bin/env bash
# Instalador do LiveKit (SFU) do FinFo na VPS Hostinger.
#
# Uso — colar UMA linha no terminal web da Hostinger (como root):
#   curl -sSL https://raw.githubusercontent.com/AllefOliveiraLuby/finfo/main/deploy/livekit-vps/install.sh | sudo bash
#
# Com domínio próprio (opcional — sem ele, o script tenta o hostname da VPS):
#   curl -sSL https://raw.githubusercontent.com/AllefOliveiraLuby/finfo/main/deploy/livekit-vps/install.sh | sudo bash -s live.exemplo.com
#
# O script é idempotente: pode rodar de novo sem apagar as chaves já geradas.
# Ele instala Docker, abre o firewall, baixa os arquivos do LiveKit/Caddy,
# gera as chaves da API, sobe os containers e verifica se está tudo no ar.
set -euo pipefail

REPO_BASE="https://raw.githubusercontent.com/AllefOliveiraLuby/finfo/main/deploy/livekit-vps"
INSTALL_DIR="/opt/finfo-livekit"
ENV_FILE="$INSTALL_DIR/.env"
HOSTNAME_PADRAO="srv2249740.hstgr.cloud"

log()  { echo "[finfo-livekit] $*"; }
erro() { echo "[finfo-livekit] ERRO: $*" >&2; }

trap 'erro "Falha na linha $LINENO. Corrija o que for indicado acima e rode o script de novo — ele é idempotente."' ERR

# ------------------------------------------------------------------ 0. root
if [ "$(id -u)" -ne 0 ]; then
  erro "Rode como root. No terminal da Hostinger, use: curl -sSL $REPO_BASE/install.sh | sudo bash"
  exit 1
fi

# ------------------------------------------------- 1. ferramentas básicas
log "Atualizando pacotes e instalando ferramentas básicas (curl, ufw, openssl, dig)..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq ca-certificates curl gnupg ufw openssl dnsutils

# ------------------------------------------------------------ 2. Docker
instalar_docker() {
  if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
    log "Docker já instalado: $(docker --version | head -n1)"
    return 0
  fi
  # shellcheck disable=SC1091
  . /etc/os-release
  CODINOME="${VERSION_CODENAME:-}"
  if [ -z "$CODINOME" ]; then
    erro "Não consegui identificar a versão do Ubuntu (/etc/os-release sem VERSION_CODENAME)."
    exit 1
  fi
  log "Ubuntu ${PRETTY_NAME:-$CODINOME} (codinome: $CODINOME)"
  if curl -fsSL --max-time 20 "https://download.docker.com/linux/ubuntu/dists/${CODINOME}/Release" -o /dev/null; then
    log "O repositório oficial do Docker tem release para $CODINOME — instalando docker-ce..."
    install -m 0755 -d /etc/apt/keyrings
    curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
    chmod a+r /etc/apt/keyrings/docker.asc
    echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${CODINOME} stable" > /etc/apt/sources.list.d/docker.list
    apt-get update -qq
    apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  else
    log "O repositório oficial do Docker ainda não tem release para $CODINOME — usando o pacote docker.io do Ubuntu..."
    apt-get install -y -qq docker.io docker-compose-v2
  fi
  if command -v systemctl >/dev/null 2>&1; then
    systemctl enable --now docker || true
  fi
  docker --version
}
instalar_docker
if ! docker compose version >/dev/null 2>&1; then
  erro "O plugin 'docker compose' não foi instalado. Verifique a instalação do Docker e rode o script de novo."
  exit 1
fi
log "Docker pronto: $(docker compose version)"

# ------------------------------------------------------ 3. firewall (ufw)
log "Liberando portas no firewall — 22/tcp primeiro, para nunca travar o SSH..."
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 7880/tcp
ufw allow 7881/tcp
ufw allow 3478/tcp
ufw allow 3478/udp
ufw allow 50000:50100/udp
ufw allow 50101:50200/udp
# Limpa a regra larga antiga (50000:60000), da primeira tentativa — inofensiva,
# mas não é mais necessária com a faixa curta.
ufw delete allow 50000:60000/udp 2>/dev/null || true
ufw --force enable
log "Firewall ativo:"
ufw status | sed 's/^/  /'

# ------------------------------------------------- 4. domínio do vídeo
# Descobre o IP público desta VPS (tenta 3 serviços).
ip_publico() {
  local ip url
  for url in https://ifconfig.me https://api.ipify.org https://icanhazip.com; do
    ip="$(curl -fsSL --max-time 10 "$url" 2>/dev/null | tr -d '[:space:]' || true)"
    if [[ "$ip" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
      echo "$ip"
      return 0
    fi
  done
  return 1
}

# Resolve um hostname para IPv4 usando DNS público (dig, com fallback no dns.google).
resolver_dominio() {
  local host="$1" out=""
  if command -v dig >/dev/null 2>&1; then
    out="$(dig +short @1.1.1.1 "$host" A 2>/dev/null | grep -E '^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$' || true)"
  fi
  if [ -z "$out" ]; then
    out="$(curl -fsSL --max-time 10 "https://dns.google/resolve?name=${host}&type=A" 2>/dev/null \
      | grep -oE '"data":\s*"[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+"' \
      | grep -oE '[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+' || true)"
  fi
  [ -n "$out" ] && echo "$out"
}

# Argumento > variável de ambiente > hostname da VPS.
DOMINIO="${1:-${LIVEKIT_DOMAIN:-}}"
IP_PUBLICO="$(ip_publico || true)"
if [ -z "$IP_PUBLICO" ]; then
  log "AVISO: não consegui descobrir o IP público desta VPS."
fi

if [ -z "$DOMINIO" ]; then
  log "Nenhum domínio informado — testando o hostname da VPS ($HOSTNAME_PADRAO)..."
  if [ -n "$IP_PUBLICO" ]; then
    RESOLVIDO="$(resolver_dominio "$HOSTNAME_PADRAO" || true)"
    for ip in $RESOLVIDO; do
      if [ "$ip" = "$IP_PUBLICO" ]; then
        DOMINIO="$HOSTNAME_PADRAO"
        break
      fi
    done
  fi
  if [ -z "$DOMINIO" ]; then
    cat >&2 <<EOF
[finfo-livekit] ERRO: nenhum domínio confirmado para o vídeo.
O LiveKit precisa de um domínio apontando para esta VPS para emitir o certificado TLS.
Crie um subdomínio (ex.: live.seudominio.com) com registro A apontado para o IP desta VPS: ${IP_PUBLICO:-189.12.108.202}
Depois rode de novo, informando o domínio:
  curl -sSL $REPO_BASE/install.sh | sudo bash -s live.seudominio.com
Nada foi iniciado: o Caddy não foi ligado sem um domínio válido.
EOF
    exit 1
  fi
  log "Hostname confirmado: $HOSTNAME_PADRAO resolve para o IP desta VPS ($IP_PUBLICO)."
else
  log "Domínio informado: $DOMINIO"
  # Só um aviso: o DNS pode estar propagando. Se o TLS falhar no final,
  # a verificação abaixo mostra o erro exato.
  if [ -n "$IP_PUBLICO" ]; then
    RESOLVIDO="$(resolver_dominio "$DOMINIO" || true)"
    DOMINIO_OK=0
    for ip in $RESOLVIDO; do
      if [ "$ip" = "$IP_PUBLICO" ]; then
        DOMINIO_OK=1
      fi
    done
    if [ "$DOMINIO_OK" -eq 0 ]; then
      log "AVISO: $DOMINIO ainda não resolve para o IP desta VPS ($IP_PUBLICO). O DNS pode estar propagando; se o TLS falhar no final, confira o DNS e rode o script de novo."
    fi
  fi
fi

# ------------------------------------------- 5. baixar arquivos do LiveKit
log "Baixando arquivos do LiveKit/Caddy para $INSTALL_DIR..."
mkdir -p "$INSTALL_DIR"
cd "$INSTALL_DIR"
for f in docker-compose.yml livekit.yaml Caddyfile; do
  log "Baixando $f..."
  curl -fsSL --max-time 60 "$REPO_BASE/$f" -o "$f.tmp"
  if [ ! -s "$f.tmp" ]; then
    erro "Download de $f veio vazio."
    exit 1
  fi
  mv "$f.tmp" "$f"
done
grep -q "livekit:" docker-compose.yml || { erro "docker-compose.yml baixado parece inválido."; exit 1; }
grep -q "port: 7880" livekit.yaml || { erro "livekit.yaml baixado parece inválido."; exit 1; }
grep -q "reverse_proxy" Caddyfile || { erro "Caddyfile baixado parece inválido."; exit 1; }

# --------------------------------------- 6. chaves da API (.env, só na VPS)
API_KEY=""
API_SECRET=""
if [ -f "$ENV_FILE" ]; then
  API_KEY="$(grep -E '^LIVEKIT_API_KEY=' "$ENV_FILE" | tail -n1 | cut -d= -f2- | tr -d '[:space:]"' || true)"
  API_SECRET="$(grep -E '^LIVEKIT_API_SECRET=' "$ENV_FILE" | tail -n1 | cut -d= -f2- | tr -d '[:space:]"' || true)"
  if [ -n "$API_KEY" ] && [ -n "$API_SECRET" ]; then
    log "Reaproveitando as chaves já existentes em $ENV_FILE (não foram trocadas)."
  fi
fi
[ -n "$API_KEY" ] || API_KEY="$(openssl rand -hex 16)"
[ -n "$API_SECRET" ] || API_SECRET="$(openssl rand -hex 16)"
cat > "$ENV_FILE" <<EOF
LIVEKIT_DOMAIN=$DOMINIO
LIVEKIT_API_KEY=$API_KEY
LIVEKIT_API_SECRET=$API_SECRET
EOF
chmod 600 "$ENV_FILE"
log "Chaves prontas em $ENV_FILE (permissão 600, só na VPS)."

# --------------------------------- 6b. substituir valores no livekit.yaml
# O livekit-server desta versão NÃO expande ${VAR} no arquivo de config:
# o erro era apiKey literal "${LIVEKIT_API_KEY}" e secret curto demais.
# Por isso o instalador grava os valores reais no arquivo antes de subir.
log "Substituindo os valores reais no livekit.yaml..."
sed -i "s|\${LIVEKIT_DOMAIN}|$DOMINIO|g; s|\${LIVEKIT_API_KEY}|$API_KEY|g; s|\${LIVEKIT_API_SECRET}|$API_SECRET|g" livekit.yaml
if grep -q '\${' livekit.yaml; then
  erro "livekit.yaml ainda tem placeholders \${...} sem substituir."
  exit 1
fi
log "livekit.yaml com os valores reais, sem placeholders."

# ------------------------------------------------ 7. subir LiveKit + Caddy
log "Subindo LiveKit + Caddy..."
docker compose up -d --force-recreate
sleep 5
docker compose ps
RODANDO="$(docker compose ps --filter status=running -q | wc -l)"
if [ "${RODANDO:-0}" -lt 2 ]; then
  erro "Nem todos os containers subiram (rodando: $RODANDO de 2)."
  docker compose ps
  docker compose logs --tail=40
  exit 1
fi

# ---------------------------------------------------- 8a. LiveKit na 7880
log "Verificando LiveKit na porta 7880..."
OK_LIVEKIT=0
for _ in $(seq 1 12); do
  CODIGO="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 http://127.0.0.1:7880/ 2>/dev/null || true)"
  if [ "$CODIGO" != "000" ]; then
    OK_LIVEKIT=1
    break
  fi
  sleep 5
done
if [ "$OK_LIVEKIT" -eq 0 ]; then
  erro "O LiveKit não respondeu em http://127.0.0.1:7880/ após 60s."
  docker compose ps
  docker compose logs --tail=40 livekit
  exit 1
fi
log "LiveKit respondendo na porta 7880 (HTTP $CODIGO)."

# ------------------------------------------------------- 8b. TLS no domínio
log "Verificando TLS em https://$DOMINIO (o Caddy pode levar alguns segundos para emitir o certificado)..."
OK_TLS=0
for _ in $(seq 1 36); do
  if curl -sSI --max-time 10 "https://$DOMINIO" >/dev/null 2>&1; then
    OK_TLS=1
    break
  fi
  sleep 5
done
if [ "$OK_TLS" -eq 0 ]; then
  erro "O TLS em https://$DOMINIO não completou após 3 minutos."
  erro "Detalhe da última tentativa:"
  curl -vSI --max-time 10 "https://$DOMINIO" 2>&1 | sed 's/^/  /' || true
  docker compose ps
  docker compose logs --tail=40 caddy
  erro "Causa provável: o DNS de $DOMINIO ainda não aponta para esta VPS ($IP_PUBLICO) ou a propagação não terminou. Confira o DNS e rode o script de novo."
  exit 1
fi
log "TLS válido em https://$DOMINIO."

# ------------------------------------------------------- 9. resumo final
cat <<EOF

============================================================
  FinFo LiveKit — INSTALAÇÃO CONCLUÍDA
============================================================
  Domínio:      $DOMINIO
  LIVEKIT_URL:  wss://$DOMINIO:7880

  Copie estas variáveis para a RTCloud (variáveis de ambiente
  do app FinFo). Elas também estão guardadas em $ENV_FILE:

  LIVEKIT_API_KEY=$API_KEY
  LIVEKIT_API_SECRET=$API_SECRET

  Próximos passos:
  1. Na RTCloud, adicione LIVEKIT_URL, LIVEKIT_API_KEY e
     LIVEKIT_API_SECRET e republicar o FinFo.
  2. Teste a transmissão de tela com 2 pessoas.

  Para ver o status depois:
    cd $INSTALL_DIR && docker compose ps
  Logs:
    docker compose logs -f
============================================================
EOF
