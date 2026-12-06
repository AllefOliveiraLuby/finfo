#!/usr/bin/env bash
# Gera o instalador Windows (.exe, NSIS) do FinFo desktop (Tauri 2).
#
# Uso:
#   ./build.sh [URL_DO_SERVIDOR]
# Ex.:
#   ./build.sh https://finfo.rtsystems.app
#
# Pré-requisitos (num PC Windows, ou via GitHub Actions — ver
# .github/workflows/desktop-release.yml):
#   - Rust estável (https://rustup.rs) + `cargo tauri` (cargo install tauri-cli --version "^2")
#   - Node.js 20+ (o build do cliente usa Bun, que vem nas dependências)
#   - WebView2 (já vem no Windows 10/11)
#
# O app é uma janela que carrega o FinFo hospedado: a URL vai para
# desktop/src-tauri/tauri.conf.json > app.windows[0].url. Sem argumento,
# usa a URL que já está na config.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CONF="$ROOT/desktop/src-tauri/tauri.conf.json"

if [ $# -ge 1 ]; then
  URL="$1"
  python3 - "$CONF" "$URL" <<'PY'
import json, sys
conf_path, url = sys.argv[1], sys.argv[2]
with open(conf_path, encoding="utf-8") as f:
    conf = json.load(f)
conf["app"]["windows"][0]["url"] = url
with open(conf_path, "w", encoding="utf-8") as f:
    json.dump(conf, f, indent=2, ensure_ascii=False)
    f.write("\n")
print(f"URL do servidor: {url}")
PY
fi

# O build do Tauri exige o frontendDist (client/dist) presente.
(cd "$ROOT" && bun install && bun run build)

# Gera o instalador. Saída:
#   desktop/src-tauri/target/release/bundle/nsis/FinFo_1.0.0_x64-setup.exe
(cd "$ROOT/desktop/src-tauri" && cargo tauri build)

echo "Instalador em: desktop/src-tauri/target/release/bundle/nsis/"
