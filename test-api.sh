#!/usr/bin/env bash
# Bateria de testes da API standalone do FinFo (roda contra servidor local).
# Uso: ./test-api.sh [base_url]  — padrão http://127.0.0.1:3123
set -u
BASE="${1:-http://127.0.0.1:3123}"
PASS=0; FAIL=0
ok()   { PASS=$((PASS+1)); echo "PASS: $1"; }
bad()  { FAIL=$((FAIL+1)); echo "FAIL: $1 -- $2"; }
act() { # act <nome> <action> <json-args> ; devolve o corpo em $OUT
  OUT=$(curl -s -X POST "$BASE/actions" -H 'content-type: application/json' \
    -d "{\"action\":\"$2\",\"args\":$3}")
}
has() { python3 -c "import sys,json; d=json.load(sys.stdin); print(d$1)" <<<"$OUT" 2>/dev/null; }
expect_eq() { # expect_eq <nome> <json-expr> <esperado>
  local got; got=$(has "$2")
  if [ "$got" == "$3" ]; then ok "$1"; else bad "$1" "esperado [$3], veio [$got] <- $OUT"; fi
}
expect_err() { # expect_err <nome> <trecho-do-erro>
  if python3 -c "import sys,json; d=json.load(sys.stdin); sys.exit(0 if isinstance(d.get('error'),str) and '''$2''' in d['error'] else 1)" <<<"$OUT"; then ok "$1"; else bad "$1" "$OUT"; fi
}

# 1. health
OUT=$(curl -s "$BASE/health"); expect_eq "health ok" "['ok']" "True"

# 2. estado inicial: banco limpo (0 grupos, 0 coins)
act x getState '{}'
expect_eq "estado inicial: 0 grupos" "['data']['groups'].__len__()" "0"
expect_eq "estado inicial: 0 coins" "['data']['profile']['coins']" "0"
expect_eq "estado inicial: 0 powers" "['data']['ownedMagics'].__len__()" "0"

# 3. registro
act x registerAccount '{"displayName":"Allef Teste","username":"allef_teste","email":"allef@teste.com","password":"senha123"}'
TOKEN=$(has "['data']['token']")
[ -n "$TOKEN" ] && [ "$TOKEN" != "None" ] && ok "registro cria conta + token" || bad "registro" "$OUT"
expect_eq "registro: username" "['data']['account']['username']" "allef_teste"

# 4. registro duplicado rejeitado
act x registerAccount '{"displayName":"Outro","username":"allef_teste","email":"outro@teste.com","password":"senha123"}'
expect_err "registro duplicado rejeitado" "já está em uso"

# 5. sessão válida / login errado / login certo
act x getSession "{\"token\":\"$TOKEN\"}"
expect_eq "getSession devolve a conta" "['data']['account']['username']" "allef_teste"
act x loginAccount '{"identifier":"allef_teste","password":"errada"}'
expect_err "login com senha errada rejeitado" "Senha incorreta"
act x loginAccount '{"identifier":"allef@teste.com","password":"senha123"}'
TOKEN2=$(has "['data']['token']")
[ -n "$TOKEN2" ] && [ "$TOKEN2" != "None" ] && ok "login por e-mail funciona" || bad "login por e-mail" "$OUT"

# 6. criar grupo
act x createGroup '{"name":"Cidadela Teste","icon":"🛡️","tier":"standard"}'
GID=$(has "['data']['groupId']"); CODE=$(has "['data']['inviteCode']")
[ -n "$GID" ] && ok "createGroup: $GID / $CODE" || bad "createGroup" "$OUT"
case "$CODE" in FNF-*) ok "convite com prefixo FNF-";; *) bad "prefixo do convite" "$CODE";; esac
act x getState '{}'
expect_eq "estado: 1 grupo" "['data']['groups'].__len__()" "1"
RID=$(has "['data']['groups'][0]['rooms'][0]['id']")

# 7. chat: enviar + listar (com power que NÃO possui -> fica texto puro)
act x sendMessage "{\"groupId\":\"$GID\",\"roomId\":\"$RID\",\"text\":\"Olá FinFo (six#hat)\"}"
MID=$(has "['data']['message']['id']")
[ -n "$MID" ] && [ "$MID" != "None" ] && ok "sendMessage id=$MID" || bad "sendMessage" "$OUT"
expect_eq "six#hat sem o power: usedPowers vazio" "['data']['message']['usedPowers']" "[]"
act x listMessages "{\"roomId\":\"$RID\",\"limit\":200}"
expect_eq "listMessages traz 2 msgs (sistema + minha)" "['data']['messages'].__len__()" "2"
expect_eq "listMessages: texto da minha msg" "['data']['messages'][1]['text']" "Olá FinFo (six#hat)"

# 8. catálogo: 171 powers
act x getPowersCatalog '{}'
expect_eq "catálogo: 171 powers" "['data']['powers'].__len__()" "171"

# 9. comprar sem coins -> erro; +1000 coins -> compra neon (450)
act x buyMagic '{"magicId":"neon"}'
expect_err "buyMagic sem coins rejeitado" "Coins insuficientes"
act x addCoins '{"amount":1000}'
expect_eq "addCoins: 1000" "['data']['coins']" "1000"
act x buyMagic '{"magicId":"neon"}'
expect_eq "buyMagic neon: saldo 550" "['data']['state']['profile']['coins']" "550"
expect_eq "buyMagic neon: possui neon" "['data']['state']['ownedMagics'].__contains__('neon')" "True"

# 10. agora (six#hat) sem o power Hat continua bloqueado; com six comprado, não.
act x sendMessage "{\"groupId\":\"$GID\",\"roomId\":\"$RID\",\"text\":\"(six#hat)\"}"
expect_eq "six#hat sem Hat: vazio" "['data']['message']['usedPowers']" "[]"

# 11. Google fake DESATIVADO + /auth/google sem config = 503
act x googleSignIn '{"name":"Alguém","email":"alguem@gmail.com"}'
expect_err "googleSignIn desativado" "não está configurado"
CODE_HTTP=$(curl -s -o /tmp/finfo-g.html -w "%{http_code}" "$BASE/auth/google")
[ "$CODE_HTTP" == "503" ] && ok "/auth/google sem config = 503" || bad "/auth/google" "HTTP $CODE_HTTP"
grep -q "não configurado" /tmp/finfo-g.html && ok "/auth/google explica o que falta" || bad "/auth/google texto" "$(head -c 200 /tmp/finfo-g.html)"

# 11b. callback do Google sem code/state -> erro com motivo (não cai em branco)
LOC_CB=$(curl -s -o /dev/null -w "%{http_code} %{redirect_url}" "$BASE/auth/google/callback")
case "$LOC_CB" in
  *"302 "*google=erro"&motivo=state"*) ok "callback sem code/state -> erro+motivo=state" ;;
  *) bad "callback sem code/state" "$LOC_CB" ;;
esac
# callback com state inválido (sem cookie, sem Map) -> erro+motivo=state
LOC_CB2=$(curl -s -o /dev/null -w "%{http_code} %{redirect_url}" "$BASE/auth/google/callback?code=x&state=invalido")
case "$LOC_CB2" in
  *"302 "*google=erro"&motivo=state"*) ok "callback com state inválido -> erro+motivo=state" ;;
  *) bad "callback com state inválido" "$LOC_CB2" ;;
esac

# 12. trocar senha + login com a nova
act x changePassword "{\"token\":\"$TOKEN2\",\"currentPassword\":\"senha123\",\"newPassword\":\"nova456\"}"
expect_eq "changePassword ok" "['data']['ok']" "True"
act x loginAccount '{"identifier":"allef_teste","password":"nova456"}'
TOKEN3=$(has "['data']['token']")
[ -n "$TOKEN3" ] && [ "$TOKEN3" != "None" ] && ok "login com a nova senha" || bad "login nova senha" "$OUT"

# 13. logout invalida a sessão
act x logout "{\"token\":\"$TOKEN3\"}"
expect_eq "logout ok" "['data']['ok']" "True"
act x getSession "{\"token\":\"$TOKEN3\"}"
expect_eq "getSession após logout = null" "['data']['account']" "None"

# 14. action desconhecida -> 404
OUT=$(curl -s -w "\n%{http_code}" -X POST "$BASE/actions" -H 'content-type: application/json' -d '{"action":"naoExiste","args":{}}')
echo "$OUT" | grep -q "404" && ok "action desconhecida = 404" || bad "action desconhecida" "$OUT"

# 15. Go Live via SFU (LiveKit): /health diz se está configurado; com config,
#    /livekit/token emite JWT para a sala de tela; sem config, 503.
LK_CFG=$(curl -s "$BASE/health" | python3 -c "import sys,json; print(json.load(sys.stdin).get('liveKitConfigured'))")
if [ "$LK_CFG" == "True" ]; then
  act x loginAccount '{"identifier":"allef_teste","password":"nova456"}'
  LK_SESS=$(has "['data']['token']")
  OUT=$(curl -s -X POST "$BASE/livekit/token" -H 'content-type: application/json' -d "{\"token\":\"$LK_SESS\",\"roomId\":\"$RID\",\"peerId\":\"peer-lk-1\"}")
  echo "$OUT" | python3 -c "import sys,json; d=json.load(sys.stdin); assert d['room']=='finfo-tela-$RID' and d['identity']=='peer-lk-1' and d['token'].count('.')==2, d" \
    && ok "livekit/token emite JWT (sala finfo-tela-<room>, identity=peerId)" || bad "livekit/token" "$OUT"
  OUT=$(curl -s -X POST "$BASE/livekit/token" -H 'content-type: application/json' -d '{"token":"sessao-invalida","roomId":"x","peerId":"peer-lk-1"}')
  echo "$OUT" | grep -q "Sessão expirada" && ok "livekit/token sem sessão = 401" || bad "livekit/token 401" "$OUT"
else
  OUT=$(curl -s -w "\n%{http_code}" -X POST "$BASE/livekit/token" -H 'content-type: application/json' -d '{"token":"x","roomId":"x","peerId":"peer-1"}')
  echo "$OUT" | grep -q "503" && ok "livekit/token sem config = 503 (cai para P2P)" || bad "livekit/token 503" "$OUT"
fi

# 15. banco sem dados de demonstração: só o grupo criado
python3 - <<PYEOF
import sqlite3
c = sqlite3.connect("/tmp/finfo-test.db")
print("users:", c.execute("select count(*) from users").fetchone()[0])
print("groups:", [r[0] for r in c.execute("select name from groups")])
print("messages:", c.execute("select count(*) from messages").fetchone()[0])
row = c.execute("select coins from profile").fetchone()
print("profile coins:", row[0] if row else None)
PYEOF

echo "----------------------------------------"
echo "PASS=$PASS FAIL=$FAIL"
[ "$FAIL" -eq 0 ]
